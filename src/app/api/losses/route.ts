import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateRequest } from "@/lib/auth";
import { canManageInventory } from "@/lib/inventory-access";
import { logBitacora } from "@/lib/bitacora";

export const runtime = "nodejs";

class LossError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const lossInclude = {
  order: { select: { id: true, orderNumber: true, clientName: true } },
  reportedBy: { select: { id: true, name: true } },
  inventoryItem: {
    select: { id: true, name: true, quantity: true, section: true, category: true, warehouse: true, location: true },
  },
} as const;

async function getInventoryActor(userId: string) {
  const actor = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, role: true, position: true, active: true },
  });
  if (!actor || !actor.active) throw new LossError("Usuario no encontrado o inactivo", 403);
  if (!canManageInventory(actor)) {
    throw new LossError("No tienes permiso para gestionar pérdidas de inventario", 403);
  }
  return actor;
}

function parseDateOnly(value: unknown): Date | null {
  const text = String(value ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(`${text}T12:00:00.000Z`);
  return Number.isFinite(date.getTime()) ? date : null;
}

export async function GET(request: NextRequest) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }
    await getInventoryActor(auth.payload.userId);

    const sp = new URL(request.url).searchParams;
    const search = (sp.get("search") || "").trim();
    const from = parseDateOnly(sp.get("from"));
    const to = parseDateOnly(sp.get("to"));
    const rawLimit = Number.parseInt(sp.get("limit") || "100", 10);
    const limit = Math.min(200, Math.max(1, Number.isFinite(rawLimit) ? rawLimit : 100));

    const filters: Record<string, unknown>[] = [];
    if (search) {
      filters.push({
        OR: [
          { itemName: { contains: search, mode: "insensitive" } },
          { eventName: { contains: search, mode: "insensitive" } },
          { reason: { contains: search, mode: "insensitive" } },
          { notes: { contains: search, mode: "insensitive" } },
        ],
      });
    }
    if (from || to) {
      const range: { gte?: Date; lte?: Date } = {};
      if (from) range.gte = new Date(`${String(sp.get("from")).trim()}T00:00:00.000Z`);
      if (to) range.lte = new Date(`${String(sp.get("to")).trim()}T23:59:59.999Z`);
      filters.push({ createdAt: range });
    }
    const where = filters.length ? { AND: filters } : {};

    const [losses, summary] = await Promise.all([
      prisma.inventoryLoss.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: limit,
        include: lossInclude,
      }),
      prisma.inventoryLoss.aggregate({
        where,
        _count: { _all: true },
        _sum: { quantity: true },
      }),
    ]);

    return NextResponse.json({
      success: true,
      data: losses,
      summary: {
        count: summary._count._all,
        totalQuantity: summary._sum.quantity || 0,
      },
    });
  } catch (error) {
    if (error instanceof LossError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error("Error listando pérdidas:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }
    const actor = await getInventoryActor(auth.payload.userId);

    const body = await request.json().catch(() => ({}));
    const rawItems = Array.isArray(body.items)
      ? body.items
      : [{ inventoryItemId: body.inventoryItemId, quantity: body.quantity }];
    if (!rawItems.length) throw new LossError("Agrega al menos un ítem a la pérdida", 400);
    if (rawItems.length > 100) throw new LossError("Máximo 100 ítems por registro", 400);

    const requested = new Map<string, number>();
    for (const raw of rawItems) {
      const id = String(raw?.inventoryItemId || "").trim();
      const qty = Number(raw?.quantity);
      if (!id) throw new LossError("Selecciona un ítem del inventario", 400);
      if (!Number.isInteger(qty) || qty <= 0) {
        throw new LossError("Cada cantidad debe ser un número entero mayor a 0", 400);
      }
      if (requested.has(id)) {
        throw new LossError("Hay un ítem repetido en la lista; únelo en una sola línea", 400);
      }
      requested.set(id, qty);
    }

    const orderId = body.orderId ? String(body.orderId).trim() : null;
    const eventNameInput = String(body.eventName || "").trim().slice(0, 200);
    const reason = String(body.reason || "").trim().slice(0, 200) || null;
    const notes = String(body.notes || "").trim().slice(0, 1000) || null;
    const eventDateInput = parseDateOnly(body.eventDate);
    if (!orderId && !eventNameInput) {
      throw new LossError("Selecciona o escribe el evento donde ocurrió la pérdida", 400);
    }

    const result = await prisma.$transaction(async (tx) => {
      const order = orderId
        ? await tx.order.findUnique({
            where: { id: orderId },
            select: { id: true, orderNumber: true, eventName: true, eventDate: true, clientName: true },
          })
        : null;
      if (orderId && !order) throw new LossError("El evento/cuadro seleccionado no existe", 404);
      const eventName = order?.eventName || eventNameInput;
      if (!eventName) throw new LossError("El nombre del evento es requerido", 400);
      const eventDate = order?.eventDate || eventDateInput;

      const items = await tx.inventoryItem.findMany({ where: { id: { in: [...requested.keys()] } } });
      const byId = new Map(items.map((item) => [item.id, item]));
      for (const [id, qty] of requested) {
        const item = byId.get(id);
        if (!item) throw new LossError("Uno de los ítems seleccionados no existe en el inventario", 404);
        if (qty > item.quantity) {
          throw new LossError(
            `Solo hay ${item.quantity} unidad(es) disponible(s) de "${item.name}". No se descontó nada.`,
            400
          );
        }
      }

      const losses = [];
      const updatedItems = [];
      for (const [id, qty] of requested) {
        const item = byId.get(id)!;
        const changed = await tx.inventoryItem.updateMany({
          where: { id: item.id, quantity: { gte: qty } },
          data: {
            quantity: { decrement: qty },
            lostQty: { increment: qty },
          },
        });
        if (changed.count === 0) {
          throw new LossError(
            `El inventario de "${item.name}" cambió mientras se guardaba. Revisa la cantidad disponible e intenta de nuevo.`,
            409
          );
        }
        const updated = await tx.inventoryItem.findUniqueOrThrow({ where: { id: item.id } });
        const loss = await tx.inventoryLoss.create({
          data: {
            inventoryItemId: item.id,
            itemName: item.name,
            quantity: qty,
            orderId: order?.id || null,
            eventName,
            eventDate,
            reason,
            notes,
            stockBefore: updated.quantity + qty,
            stockAfter: updated.quantity,
            reportedById: actor.id,
          },
          include: lossInclude,
        });
        await tx.inventoryMovement.create({
          data: {
            inventoryItemId: item.id,
            itemName: item.name,
            type: "PERDIDA",
            fromWarehouse: item.warehouse || item.location || null,
            toWarehouse: "Pérdida",
            quantity: qty,
            note: `Pérdida en evento: ${eventName}${reason ? ` · ${reason}` : ""}${notes ? ` · ${notes}` : ""}`,
            userId: actor.id,
          },
        });
        losses.push(loss);
        updatedItems.push(updated);
      }
      return { losses, updatedItems };
    });

    for (const loss of result.losses) {
      await logBitacora({
        type: "PERDIDA",
        itemName: loss.itemName,
        quantity: loss.quantity,
        inventoryItemId: loss.inventoryItemId,
        orderId: loss.orderId,
        fromWarehouse: loss.inventoryItem?.warehouse || loss.inventoryItem?.location || null,
        toWarehouse: "Pérdida",
        userId: actor.id,
        notes: `Pérdida registrada por ${actor.name} en evento "${loss.eventName}"${loss.reason ? ` · ${loss.reason}` : ""}${loss.notes ? ` · ${loss.notes}` : ""} · Inventario ${loss.stockBefore} → ${loss.stockAfter}`,
        metadata: {
          lossId: loss.id,
          eventName: loss.eventName,
          orderId: loss.orderId || "",
          stockBefore: loss.stockBefore,
          stockAfter: loss.stockAfter,
          quantity: loss.quantity,
        },
      });
    }

    const totalQuantity = result.losses.reduce((sum, loss) => sum + loss.quantity, 0);
    await prisma.activity.create({
      data: {
        userId: actor.id,
        action: "PERDIDA_INVENTARIO",
        resource: "INVENTORY",
        resourceId: result.losses[0]?.inventoryItemId || null,
        details: `Pérdidas (${result.losses.length} ítems, ${totalQuantity} u): ${result.losses.map((loss) => `${loss.quantity} × ${loss.itemName}`).join(", ")} · Evento: ${result.losses[0]?.eventName || ""}`,
      },
    }).catch(() => {});

    const single = result.losses.length === 1;
    const message = single
      ? `Pérdida registrada: ${result.losses[0].quantity} × ${result.losses[0].itemName}. Inventario actualizado: ${result.losses[0].stockBefore} → ${result.losses[0].stockAfter}.`
      : `Pérdidas registradas: ${result.losses.length} ítems · ${totalQuantity} unidades. Inventario actualizado.`;

    return NextResponse.json(
      {
        success: true,
        data: {
          losses: result.losses,
          items: result.updatedItems,
          ...(single ? { loss: result.losses[0], item: result.updatedItems[0] } : {}),
        },
        message,
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof LossError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error("Error registrando pérdida:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}
