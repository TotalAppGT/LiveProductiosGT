import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateRequest } from "@/lib/auth";
import { notifyApprovers } from "@/lib/approvals";
import { logBitacora } from "@/lib/bitacora";
import { canManageInventory } from "@/lib/inventory-access";
import { DEFAULT_WAREHOUSE, REPAIR_RESPONSIBLE } from "@/lib/inventory";

export const runtime = "nodejs";

class WorkshopError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const workshopInclude = {
  assignedTo: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
  deliveredBy: { select: { id: true, name: true } },
  receivedBy: { select: { id: true, name: true } },
  inventoryItem: {
    select: {
      id: true,
      name: true,
      section: true,
      category: true,
      warehouse: true,
      quantity: true,
      repairQty: true,
      lostQty: true,
      status: true,
    },
  },
  logs: {
    orderBy: { createdAt: "asc" as const },
    include: { user: { select: { id: true, name: true } } },
  },
  approvalRequests: {
    where: { status: "PENDIENTE" },
    orderBy: { createdAt: "desc" as const },
    take: 1,
    select: { id: true, type: true, status: true, toWarehouse: true },
  },
};

export async function GET(request: NextRequest) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    const items = await prisma.workshopItem.findMany({
      orderBy: [{ createdAt: "desc" }],
      include: workshopInclude,
    });

    return NextResponse.json({ success: true, data: items });
  } catch (error) {
    console.error("Error en workshop GET:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}

// Registrar entrada a taller.
// - Encargados de inventario/bodega/taller (José, Fátima, admin): registro directo y lineal.
//   Descuenta del disponible (quantity) y suma a reparación (repairQty) en la misma transacción.
// - Otros usuarios: se mantiene el flujo de solicitud con aprobación de un admin.
export async function POST(request: NextRequest) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    const actor = await prisma.user.findUnique({
      where: { id: auth.payload.userId },
      select: { id: true, name: true, role: true, position: true, active: true },
    });
    if (!actor || !actor.active) {
      return NextResponse.json({ success: false, error: "Usuario no encontrado o inactivo" }, { status: 403 });
    }

    const body = await request.json().catch(() => ({}));
    const manager = canManageInventory(actor);
    const photos: string[] = Array.isArray(body.photos) ? body.photos.map(String).filter(Boolean).slice(0, 6) : [];
    const assignedToInput = body.assignedToId ? String(body.assignedToId) : "";
    const sharedIssue = String(body.issue || body.problem || "").trim().slice(0, 500);

    const rawItems: any[] = Array.isArray(body.items) && body.items.length
      ? body.items
      : [
          {
            inventoryItemId: body.inventoryItemId,
            itemName: body.itemName,
            quantity: body.quantity,
            issue: sharedIssue,
            notes: body.notes,
          },
        ];

    if (!rawItems.length) throw new WorkshopError("Agrega al menos un ítem del inventario", 400);
    if (rawItems.length > 50) throw new WorkshopError("Máximo 50 ítems por recepción", 400);

    if (!manager) {
      // Flujo con aprobación (usuarios sin permiso de inventario).
      const first = rawItems[0];
      const issue = String(first.issue || sharedIssue || "").trim();
      if (!issue || (!first.inventoryItemId && !first.itemName)) {
        throw new WorkshopError("Ítem y problema son requeridos", 400);
      }
      let inv: { id: string; name: string; quantity: number; status: string; warehouse: string | null } | null = null;
      if (first.inventoryItemId) {
        inv = await prisma.inventoryItem.findUnique({
          where: { id: String(first.inventoryItemId) },
          select: { id: true, name: true, quantity: true, status: true, warehouse: true },
        });
        if (!inv) throw new WorkshopError("Ítem de inventario no encontrado", 404);
        const openTicket = await prisma.workshopItem.findFirst({
          where: { inventoryItemId: inv.id, status: { notIn: ["DEVUELTO_A_BODEGA", "DESCARTADO"] } },
          select: { id: true },
        });
        if (openTicket) throw new WorkshopError("Este ítem ya tiene un ticket de taller abierto", 400);
      }
      const qty = Math.max(1, Math.floor(Number(first.quantity) || inv?.quantity || 1));
      const req = await prisma.approvalRequest.create({
        data: {
          type: "TALLER",
          itemName: inv?.name || String(first.itemName),
          quantity: qty,
          inventoryItemId: inv?.id || null,
          fromWarehouse: inv?.warehouse || null,
          previousStatus: inv?.status || null,
          reason: issue,
          notes: body.notes ? String(body.notes).slice(0, 1000) : null,
          photos,
          requestedById: actor.id,
        },
      });
      if (inv) {
        await prisma.inventoryItem.update({ where: { id: inv.id }, data: { status: "PENDIENTE" } }).catch(() => {});
      }
      await notifyApprovers({
        type: "TALLER",
        itemName: req.itemName,
        quantity: req.quantity,
        requestedByName: actor.name || "Usuario",
        warehouse: req.fromWarehouse,
        notes: issue,
      });
      await logBitacora({
        type: "APROBACION",
        itemName: req.itemName,
        quantity: req.quantity,
        inventoryItemId: req.inventoryItemId,
        approvalRequestId: req.id,
        userId: actor.id,
        notes: `Solicitud de envío a taller: ${issue}`,
        photos,
      });
      return NextResponse.json({
        success: true,
        data: req,
        message: "Solicitud enviada a aprobación de un admin. Al aprobarse pasa a Taller.",
      });
    }

    // ---- Registro directo (lineal) ----
    const INITIAL_STATUSES = new Set(["EN_REVISION", "EN_REPARACION", "REPARADO"]);
    type ParsedLine = {
      inventoryItemId: string;
      quantity: number;
      issue: string;
      notes: string | null;
      diagnostic: string | null;
      needsPart: boolean;
      partName: string | null;
      partStatus: string;
      partNotes: string | null;
      status: string;
      receivedAt: Date;
      photos: string[];
    };
    const parsed: ParsedLine[] = [];
    const seen = new Set<string>();
    rawItems.forEach((raw, index) => {
      const inventoryItemId = String(raw?.inventoryItemId || "").trim();
      if (!inventoryItemId) {
        throw new WorkshopError(`Ítem #${index + 1}: selecciona un ítem real del inventario`, 400);
      }
      if (seen.has(inventoryItemId)) {
        throw new WorkshopError("Hay un ítem repetido en la recepción; únelo en una sola línea", 400);
      }
      seen.add(inventoryItemId);
      const qty = Number(raw?.quantity);
      if (!Number.isInteger(qty) || qty <= 0) {
        throw new WorkshopError(`Ítem #${index + 1}: la cantidad debe ser un entero mayor a 0`, 400);
      }
      const issue = (String(raw?.issue || sharedIssue || "").trim() || "Sin problema reportado").slice(0, 500);
      const notesText = String(raw?.notes ?? body.notes ?? "").trim().slice(0, 1000);
      const diagnostic = String(raw?.diagnostic ?? "").trim().slice(0, 1000) || null;

      const partNameRaw = String(raw?.partName ?? "").trim().slice(0, 200);
      const needsPart = raw?.needsPart !== undefined ? !!raw.needsPart : Boolean(partNameRaw);
      const partName = needsPart ? partNameRaw || null : null;
      const partStatus = !needsPart
        ? "NO_REQUIERE"
        : ["PENDIENTE", "COMPRADO"].includes(String(raw?.partStatus || "").toUpperCase())
          ? String(raw.partStatus).toUpperCase()
          : "PENDIENTE";
      if (needsPart && raw?.partName !== undefined && !partNameRaw) {
        throw new WorkshopError(`Ítem #${index + 1}: escribe cuál es el repuesto que se necesita`, 400);
      }
      const partNotes = needsPart ? String(raw?.partNotes ?? "").trim().slice(0, 1000) || null : null;

      const statusRaw = String(raw?.status || "EN_REVISION").toUpperCase();
      const status = INITIAL_STATUSES.has(statusRaw) ? statusRaw : "EN_REVISION";
      const receivedAt = parseGuatemalaDate(raw?.receivedAt);
      const linePhotos: string[] = (
        Array.isArray(raw?.photos) && raw.photos.length ? raw.photos : photos
      )
        .map(String)
        .filter(Boolean)
        .slice(0, 4);

      parsed.push({
        inventoryItemId,
        quantity: qty,
        issue,
        notes: notesText || null,
        diagnostic,
        needsPart,
        partName,
        partStatus,
        partNotes,
        status,
        receivedAt,
        photos: linePhotos,
      });
    });

    const assignedToId = assignedToInput || (await resolveTechnicianId());

    const result = await prisma.$transaction(async (tx) => {
      const inventory = await tx.inventoryItem.findMany({
        where: { id: { in: parsed.map((p) => p.inventoryItemId) } },
      });
      const byId = new Map(inventory.map((inv) => [inv.id, inv]));
      for (const line of parsed) {
        const inv = byId.get(line.inventoryItemId);
        if (!inv) throw new WorkshopError("Uno de los ítems seleccionados no existe en el inventario", 404);
        const available = inv.quantity;
        if (line.quantity > available) {
          throw new WorkshopError(
            `Solo hay ${available} unidad(es) disponible(s) de "${inv.name}". No se registró nada.`,
            400
          );
        }
      }

      const created: any[] = [];
      for (const line of parsed) {
        const inv = byId.get(line.inventoryItemId)!;
        const availableLeft = inv.quantity - line.quantity;
        const changed = await tx.inventoryItem.updateMany({
          where: { id: inv.id, quantity: { gte: line.quantity } },
          data: {
            quantity: { decrement: line.quantity },
            repairQty: { increment: line.quantity },
            repairResponsible: REPAIR_RESPONSIBLE,
            status: availableLeft > 0 ? "DISPONIBLE" : "EN_REPARACION",
            location: availableLeft > 0 ? inv.location : "Taller",
          },
        });
        if (changed.count === 0) {
          throw new WorkshopError(
            `El inventario de "${inv.name}" cambió mientras se guardaba. Revisa la cantidad disponible e intenta de nuevo.`,
            409
          );
        }

        const ticket = await tx.workshopItem.create({
          data: {
            inventoryItemId: inv.id,
            itemName: inv.name,
            category: inv.category,
            quantity: line.quantity,
            issue: line.issue,
            diagnostic: line.diagnostic,
            needsPart: line.needsPart,
            partName: line.partName,
            partStatus: line.partStatus,
            partNotes: line.partNotes,
            status: line.status,
            source: "SISTEMA",
            warehouse: inv.warehouse || DEFAULT_WAREHOUSE,
            assignedToId: assignedToId || null,
            createdById: actor.id,
            deliveredById: actor.id,
            deliveredAt: line.receivedAt,
            deliveryPhotos: line.photos,
            notes: line.notes,
            logs: {
              create: {
                action: "RECEPCION_TALLER",
                comment: [
                  `Recibido en taller: ${line.issue}`,
                  line.diagnostic ? `Diagnóstico inicial: ${line.diagnostic}` : "",
                  line.needsPart
                    ? `Repuesto: ${line.partName || "por definir"} (${
                        line.partStatus === "COMPRADO" ? "comprado / en camino" : "pendiente de comprar"
                      })${line.partNotes ? ` · ${line.partNotes}` : ""}`
                    : "",
                  line.notes || "",
                  `Inventario: ${inv.quantity} disponibles → ${inv.quantity - line.quantity} · ${inv.repairQty + line.quantity} en taller`,
                ]
                  .filter(Boolean)
                  .join(" · "),
                quantity: line.quantity,
                status: line.status,
                userId: actor.id,
                createdAt: line.receivedAt,
              },
            },
          },
          include: workshopInclude,
        });

        await tx.inventoryMovement.create({
          data: {
            inventoryItemId: inv.id,
            itemName: inv.name,
            type: "SALIDA",
            fromWarehouse: inv.warehouse || DEFAULT_WAREHOUSE,
            toWarehouse: "Taller",
            quantity: line.quantity,
            note: `Entrada a taller: ${line.issue}${line.diagnostic ? ` · Diagnóstico: ${line.diagnostic}` : ""}${
              line.needsPart ? ` · Repuesto: ${line.partName || "por definir"} (${line.partStatus})` : ""
            }${line.notes ? ` · ${line.notes}` : ""}`,
            userId: actor.id,
          },
        });
        created.push(ticket);
      }
      return created;
    });

    for (const ticket of result) {
      await logBitacora({
        type: "ENTREGA_TALLER",
        itemName: ticket.itemName,
        quantity: ticket.quantity,
        inventoryItemId: ticket.inventoryItemId,
        workshopItemId: ticket.id,
        userId: actor.id,
        fromWarehouse: ticket.warehouse || DEFAULT_WAREHOUSE,
        toWarehouse: "Taller",
        notes: `Recibido en taller por ${actor.name}: ${ticket.issue}${
          ticket.diagnostic ? ` · Diagnóstico inicial: ${ticket.diagnostic}` : ""
        }${ticket.needsPart ? ` · Repuesto: ${ticket.partName || "por definir"} (${ticket.partStatus})` : ""}${
          ticket.notes ? ` · ${ticket.notes}` : ""
        }`,
        photos: ticket.deliveryPhotos || photos,
        toStatus: ticket.status,
      }).catch(() => {});
    }

    const totalUnits = result.reduce((sum, t) => sum + t.quantity, 0);
    const single = result.length === 1;
    const message = single
      ? `"${result[0].itemName}" registrado en taller (${result[0].quantity} u). Inventario actualizado: disponible ${result[0].inventoryItem?.quantity ?? ""} · en taller ${result[0].inventoryItem?.repairQty ?? ""}.`
      : `${result.length} ítems registrados en taller · ${totalUnits} unidades. Inventario actualizado.`;

    return NextResponse.json(
      {
        success: true,
        data: single ? result[0] : result,
        ...(single ? { item: result[0] } : {}),
        message,
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof WorkshopError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error("Error en workshop POST:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}

function parseGuatemalaDate(value: unknown): Date {
  const text = String(value ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const date = new Date(`${text}T12:00:00.000-06:00`);
    if (Number.isFinite(date.getTime())) return date;
  }
  if (text) {
    const date = new Date(text);
    if (Number.isFinite(date.getTime())) return date;
  }
  return new Date();
}

async function resolveTechnicianId(): Promise<string> {
  const jose = await prisma.user.findFirst({
    where: { name: { contains: "Marroquin", mode: "insensitive" }, active: true },
    select: { id: true },
  });
  return jose?.id || "";
}
