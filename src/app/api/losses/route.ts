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
    const rawLimit = Number.parseInt(sp.get("limit") || "100", 10);
    const limit = Math.min(200, Math.max(1, Number.isFinite(rawLimit) ? rawLimit : 100));

    const where = search
      ? {
          OR: [
            { itemName: { contains: search, mode: "insensitive" as const } },
            { eventName: { contains: search, mode: "insensitive" as const } },
            { reason: { contains: search, mode: "insensitive" as const } },
            { notes: { contains: search, mode: "insensitive" as const } },
          ],
        }
      : {};

    const [losses, summary] = await Promise.all([
      prisma.inventoryLoss.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: limit,
        include: {
          order: { select: { id: true, orderNumber: true, clientName: true } },
          reportedBy: { select: { id: true, name: true } },
          inventoryItem: {
            select: { id: true, name: true, quantity: true, section: true, category: true, warehouse: true, location: true },
          },
        },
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
    const inventoryItemId = String(body.inventoryItemId || "").trim();
    const quantity = Number(body.quantity);
    const orderId = body.orderId ? String(body.orderId).trim() : null;
    const eventNameInput = String(body.eventName || "").trim().slice(0, 200);
    const reason = String(body.reason || "").trim().slice(0, 200) || null;
    const notes = String(body.notes || "").trim().slice(0, 1000) || null;
    const eventDateInput = parseDateOnly(body.eventDate);

    if (!inventoryItemId) throw new LossError("Selecciona el ítem del inventario", 400);
    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw new LossError("La cantidad debe ser un número entero mayor a 0", 400);
    }
    if (!orderId && !eventNameInput) {
      throw new LossError("Selecciona o escribe el evento donde ocurrió la pérdida", 400);
    }

    const result = await prisma.$transaction(async (tx) => {
      const item = await tx.inventoryItem.findUnique({ where: { id: inventoryItemId } });
      if (!item) throw new LossError("Ítem de inventario no encontrado", 404);
      if (quantity > item.quantity) {
        throw new LossError(`Solo hay ${item.quantity} unidad(es) disponible(s) de "${item.name}". No se descontó nada.`, 400);
      }

      const order = orderId
        ? await tx.order.findUnique({ where: { id: orderId }, select: { id: true, orderNumber: true, eventName: true, eventDate: true, clientName: true } })
        : null;
      if (orderId && !order) throw new LossError("El evento/cuadro seleccionado no existe", 404);
      const eventName = order?.eventName || eventNameInput;
      if (!eventName) throw new LossError("El nombre del evento es requerido", 400);
      const eventDate = order?.eventDate || eventDateInput;

      const changed = await tx.inventoryItem.updateMany({
        where: { id: item.id, quantity: { gte: quantity } },
        data: {
          quantity: { decrement: quantity },
          lostQty: { increment: quantity },
        },
      });
      if (changed.count === 0) {
        throw new LossError("El inventario cambió mientras se guardaba. Revisa la cantidad disponible e intenta de nuevo.", 409);
      }

      const updated = await tx.inventoryItem.findUniqueOrThrow({ where: { id: item.id } });
      const loss = await tx.inventoryLoss.create({
        data: {
          inventoryItemId: item.id,
          itemName: item.name,
          quantity,
          orderId: order?.id || null,
          eventName,
          eventDate,
          reason,
          notes,
          stockBefore: updated.quantity + quantity,
          stockAfter: updated.quantity,
          reportedById: actor.id,
        },
        include: {
          order: { select: { id: true, orderNumber: true, clientName: true } },
          reportedBy: { select: { id: true, name: true } },
          inventoryItem: { select: { id: true, name: true, quantity: true, section: true, category: true, warehouse: true, location: true } },
        },
      });

      await tx.inventoryMovement.create({
        data: {
          inventoryItemId: item.id,
          itemName: item.name,
          type: "PERDIDA",
          fromWarehouse: item.warehouse || item.location || null,
          toWarehouse: "Pérdida",
          quantity,
          note: `Pérdida en evento: ${eventName}${reason ? ` · ${reason}` : ""}${notes ? ` · ${notes}` : ""}`,
          userId: actor.id,
        },
      });

      return { loss, updated };
    });

    await logBitacora({
      type: "PERDIDA",
      itemName: result.loss.itemName,
      quantity: result.loss.quantity,
      inventoryItemId: result.loss.inventoryItemId,
      orderId: result.loss.orderId,
      fromWarehouse: result.loss.inventoryItem?.warehouse || result.loss.inventoryItem?.location || null,
      toWarehouse: "Pérdida",
      userId: actor.id,
      notes: `Pérdida registrada por ${actor.name} en evento "${result.loss.eventName}"${result.loss.reason ? ` · ${result.loss.reason}` : ""}${result.loss.notes ? ` · ${result.loss.notes}` : ""} · Inventario ${result.loss.stockBefore} → ${result.loss.stockAfter}`,
      metadata: {
        lossId: result.loss.id,
        eventName: result.loss.eventName,
        orderId: result.loss.orderId || "",
        stockBefore: result.loss.stockBefore,
        stockAfter: result.loss.stockAfter,
        quantity: result.loss.quantity,
      },
    });

    await prisma.activity.create({
      data: {
        userId: actor.id,
        action: "PERDIDA_INVENTARIO",
        resource: "INVENTORY",
        resourceId: result.loss.inventoryItemId,
        details: `Pérdida: ${result.loss.quantity} × ${result.loss.itemName} en "${result.loss.eventName}" · inventario ${result.loss.stockBefore} → ${result.loss.stockAfter}`,
      },
    }).catch(() => {});

    return NextResponse.json(
      {
        success: true,
        data: { loss: result.loss, item: result.updated },
        message: `Pérdida registrada: ${result.loss.quantity} × ${result.loss.itemName}. Inventario actualizado: ${result.loss.stockBefore} → ${result.loss.stockAfter}.`,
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
