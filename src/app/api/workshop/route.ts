import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateRequest } from "@/lib/auth";
import { notifyApprovers } from "@/lib/approvals";
import { logBitacora } from "@/lib/bitacora";
import {
  canManageWorkshop,
  isWarehouseLead,
  isWorkshopTechnicianProfile,
} from "@/lib/inventory-access";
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

// Flujo dual:
//  - "envio"   (Bodega → Taller): Fatima/bodega o admin envían el equipo. El ticket
//              queda PENDIENTE de recepción en taller y el inventario ya sale de disponible.
//  - "entrada" (Taller): José/admin recibe o registra entrada directa a taller,
//              con diagnóstico, estado, repuesto, fotos, etc. Sale de disponible.
//  - "approval": usuarios sin permisos de bodega/taller siguen creando solicitud.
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
    const isBodega = isWarehouseLead(actor);
    const isTaller = canManageWorkshop(actor);
    const sharedPhotos: string[] = Array.isArray(body.photos) ? body.photos.map(String).filter(Boolean).slice(0, 6) : [];
    const assignedToInput = body.assignedToId ? String(body.assignedToId) : "";
    const sharedIssue = String(body.issue || body.problem || "").trim().slice(0, 500);
    const requestedFlow = String(body.flow || "").toLowerCase();

    if (requestedFlow === "envio" && !isBodega) {
      throw new WorkshopError("Solo bodega (Fátima) o un admin puede enviar equipo a taller", 403);
    }
    if (requestedFlow === "entrada" && !isTaller) {
      throw new WorkshopError("Solo el técnico de taller (José) o un admin puede registrar entrada a taller", 403);
    }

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
    if (rawItems.length > 50) throw new WorkshopError("Máximo 50 ítems por registro", 400);

    let flow: "envio" | "entrada" | "approval";
    if (!isBodega && !isTaller) flow = "approval";
    else if (isBodega && isTaller) flow = requestedFlow === "entrada" ? "entrada" : "envio"; // admin elige; por defecto envío desde bodega
    else if (isTaller) flow = "entrada";
    else flow = "envio";

    // ---- Flujo con aprobación (usuarios sin permisos de bodega/taller) ----
    if (flow === "approval") {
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
          photos: sharedPhotos,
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
        photos: sharedPhotos,
      });
      return NextResponse.json({
        success: true,
        data: req,
        message: "Solicitud enviada a aprobación de un admin. Al aprobarse pasa a Taller.",
      });
    }

    const isEnvio = flow === "envio";

    // ---- Registro directo (envío desde bodega o entrada/recepción en taller) ----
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
        throw new WorkshopError("Hay un ítem repetido en la lista; únelo en una sola línea", 400);
      }
      seen.add(inventoryItemId);
      const qty = Number(raw?.quantity);
      if (!Number.isInteger(qty) || qty <= 0) {
        throw new WorkshopError(`Ítem #${index + 1}: la cantidad debe ser un entero mayor a 0`, 400);
      }
      const issue = (String(raw?.issue || sharedIssue || "").trim() || "Sin problema reportado").slice(0, 500);
      const notesText = String(raw?.notes ?? body.notes ?? "").trim().slice(0, 1000);
      const receivedAt = parseGuatemalaDate(raw?.receivedAt ?? body.receivedAt);
      const linePhotos: string[] = (
        Array.isArray(raw?.photos) && raw.photos.length ? raw.photos : sharedPhotos
      )
        .map(String)
        .filter(Boolean)
        .slice(0, 4);

      if (isEnvio) {
        // Bodega solo reporta qué se envía, cantidad, por qué y observaciones.
        parsed.push({
          inventoryItemId,
          quantity: qty,
          issue,
          notes: notesText || null,
          diagnostic: null,
          needsPart: false,
          partName: null,
          partStatus: "NO_REQUIERE",
          partNotes: null,
          status: "PENDIENTE",
          receivedAt,
          photos: linePhotos,
        });
        return;
      }

      // Taller: recepción/entrada directa con todos los datos técnicos.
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

    // Solo técnicos de taller (por cargo "Taller" o José Marroquín) pueden ser asignados.
    const assignedToId = await resolveTechnicianId(assignedToInput);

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

        const logComment = isEnvio
          ? [
              `Enviado a taller por ${actor.name} (bodega): ${line.issue}`,
              line.notes || "",
              "Pendiente de recepción en taller por el técnico.",
              `Inventario: ${inv.quantity} disponibles → ${inv.quantity - line.quantity} · ${inv.repairQty + line.quantity} en taller`,
            ]
              .filter(Boolean)
              .join(" · ")
          : [
              `Recibido en taller por ${actor.name}: ${line.issue}`,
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
              .join(" · ");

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
            ...(isEnvio ? {} : { receivedById: actor.id, receptionAt: line.receivedAt }),
            logs: {
              create: {
                action: isEnvio ? "ENVIO_TALLER" : "RECEPCION_TALLER",
                comment: logComment,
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
            note: [
              isEnvio ? "Envío a taller (bodega → taller)" : "Entrada a taller",
              `: ${line.issue}`,
              line.diagnostic ? ` · Diagnóstico: ${line.diagnostic}` : "",
              line.needsPart ? ` · Repuesto: ${line.partName || "por definir"} (${line.partStatus})` : "",
              line.notes ? ` · ${line.notes}` : "",
            ].join(""),
            userId: actor.id,
          },
        });
        created.push(ticket);
      }
      return created;
    });

    for (const ticket of result) {
      await logBitacora({
        type: isEnvio ? "ENVIO_TALLER" : "RECEPCION_TALLER",
        itemName: ticket.itemName,
        quantity: ticket.quantity,
        inventoryItemId: ticket.inventoryItemId,
        workshopItemId: ticket.id,
        userId: actor.id,
        fromWarehouse: ticket.warehouse || DEFAULT_WAREHOUSE,
        toWarehouse: "Taller",
        notes: isEnvio
          ? `Enviado a taller por ${actor.name} (bodega): ${ticket.issue}${ticket.notes ? ` · ${ticket.notes}` : ""} · Pendiente de recepción en taller`
          : `Recibido en taller por ${actor.name}: ${ticket.issue}${
              ticket.diagnostic ? ` · Diagnóstico inicial: ${ticket.diagnostic}` : ""
            }${ticket.needsPart ? ` · Repuesto: ${ticket.partName || "por definir"} (${ticket.partStatus})` : ""}${
              ticket.notes ? ` · ${ticket.notes}` : ""
            }`,
        photos: ticket.deliveryPhotos || sharedPhotos,
        toStatus: ticket.status,
      }).catch(() => {});
      await prisma.activity
        .create({
          data: {
            userId: actor.id,
            action: isEnvio ? "ENVIO_TALLER" : "RECEPCION_TALLER",
            resource: "WORKSHOP",
            resourceId: ticket.id,
            details: isEnvio
              ? `Envió a taller: ${ticket.quantity} × ${ticket.itemName} · ${ticket.issue}`
              : `Recibió en taller: ${ticket.quantity} × ${ticket.itemName} · ${ticket.issue}`,
          },
        })
        .catch(() => {});
    }

    const totalUnits = result.reduce((sum, t) => sum + t.quantity, 0);
    const single = result.length === 1;
    const message = single
      ? isEnvio
        ? `"${result[0].itemName}" enviado a taller (${result[0].quantity} u). Queda pendiente de recepción por el técnico; ya no está disponible (${result[0].inventoryItem?.quantity ?? ""} disponibles · ${result[0].inventoryItem?.repairQty ?? ""} en taller).`
        : `"${result[0].itemName}" registrado en taller (${result[0].quantity} u). Inventario actualizado: disponible ${result[0].inventoryItem?.quantity ?? ""} · en taller ${result[0].inventoryItem?.repairQty ?? ""}.`
      : isEnvio
        ? `${result.length} ítems enviados a taller · ${totalUnits} unidades. Pendientes de recepción por el técnico.`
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
  const now = new Date();
  const clamp = (d: Date) => (d.getTime() > now.getTime() ? now : d);
  const text = String(value ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const date = new Date(`${text}T12:00:00.000-06:00`);
    if (Number.isFinite(date.getTime())) return clamp(date);
  }
  if (text) {
    const date = new Date(text);
    if (Number.isFinite(date.getTime())) return clamp(date);
  }
  return now;
}

// Devuelve el id de un técnico de taller válido (cargo Taller o José Marroquín).
async function resolveTechnicianId(preferred?: string | null): Promise<string> {
  if (preferred) {
    const u = await prisma.user.findUnique({
      where: { id: preferred },
      select: { id: true, active: true, position: true, name: true },
    });
    if (u && u.active && isWorkshopTechnicianProfile(u)) return u.id;
  }
  const jose = await prisma.user.findFirst({
    where: { active: true, name: { contains: "Marroquin", mode: "insensitive" } },
    select: { id: true },
  });
  if (jose) return jose.id;
  // Otros técnicos: solo si tienen en Personal un cargo que incluya "Taller".
  const candidates = await prisma.user.findMany({
    where: { active: true, position: { contains: "taller", mode: "insensitive" } },
    orderBy: { createdAt: "asc" },
    select: { id: true, position: true, name: true },
  });
  const tech = candidates.find((u) => isWorkshopTechnicianProfile(u));
  return tech?.id || "";
}
