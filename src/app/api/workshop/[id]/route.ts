import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateRequest } from "@/lib/auth";
import { notifyApprovers } from "@/lib/approvals";
import { logBitacora } from "@/lib/bitacora";
import { DEFAULT_WAREHOUSE } from "@/lib/inventory";
import {
  canManageWorkshop,
  isAdminRole,
  isWarehouseLead,
} from "@/lib/inventory-access";
import { returnWorkshopToBodega } from "@/lib/workshop-return";

const OPEN_FOR_CANCEL = [
  "PENDIENTE",
  "EN_REVISION",
  "EN_REPARACION",
  "REPARADO",
  "NO_REPARADO",
  "POR_DESCARTAR",
  "POR_RECIBIR_BODEGA",
];

const STATUS_LOG_LABELS: Record<string, string> = {
  PENDIENTE: "Pendiente de recepción en taller",
  EN_REVISION: "En revisión",
  EN_REPARACION: "En reparación",
  REPARADO: "Reparado",
  NO_REPARADO: "No reparado",
  POR_DESCARTAR: "Por descartar",
  POR_RECIBIR_BODEGA: "Entregado a bodega (pendiente recepción)",
  DESCARTADO: "Descartado",
  DEVUELTO_A_BODEGA: "Devuelto a bodega",
};

async function logWorkshopActivity(userId: string, action: string, workshopItemId: string, details: string) {
  await prisma.activity
    .create({ data: { userId, action, resource: "WORKSHOP", resourceId: workshopItemId, details } })
    .catch(() => {});
}

async function addWorkshopLogs(
  workshopItemId: string,
  userId: string,
  logs: { action: string; comment?: string | null; quantity?: number; status?: string | null }[]
) {
  for (const log of logs) {
    if (!log.comment && !log.action) continue;
    await prisma.workshopLog
      .create({
        data: {
          workshopItemId,
          action: log.action,
          comment: log.comment || null,
          quantity: log.quantity || 0,
          status: log.status || null,
          userId,
        },
      })
      .catch(() => {});
  }
}

function parseDate(value: unknown): Date | null {
  if (!value) return null;
  const now = new Date();
  const clamp = (d: Date) => (d.getTime() > now.getTime() ? now : d);
  const text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const d = new Date(`${text}T12:00:00.000-06:00`);
    if (Number.isFinite(d.getTime())) return clamp(d);
  }
  const d = new Date(text);
  return Number.isFinite(d.getTime()) ? clamp(d) : null;
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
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
    const canTaller = canManageWorkshop(actor);
    const canBodega = isWarehouseLead(actor);
    const isAdminUser = isAdminRole(actor.role);

    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const {
      status,
      initialStatus,
      diagnostic,
      assignedToId,
      notes,
      receivedById,
      receptionPhotos,
      deliveryPhotos,
      toWarehouse,
      needsPart,
      partName,
      partStatus,
      partNotes,
      returnQty,
      inventoryItemId,
      comment,
      receivedAt,
    } = body;

    const current = await prisma.workshopItem.findUnique({
      where: { id },
      include: { inventoryItem: true },
    });
    if (!current) return NextResponse.json({ success: false, error: "Registro no encontrado" }, { status: 404 });

    const data: Record<string, unknown> = {};
    const logs: { action: string; comment?: string | null; quantity?: number; status?: string | null }[] = [];

    const cleanComment = String(comment ?? "").trim().slice(0, 1000);

    // ---- RECIBIR EN TALLER (José recibe lo que envió bodega) ----
    if (status === "RECIBIR_TALLER") {
      if (!canTaller) {
        return NextResponse.json({ success: false, error: "Solo el técnico de taller (José) o un admin puede recibir en taller" }, { status: 403 });
      }
      if (current.status !== "PENDIENTE") {
        return NextResponse.json({ success: false, error: "Este ticket no está pendiente de recepción en taller" }, { status: 400 });
      }
      const nextStatusRaw = String(initialStatus || "EN_REVISION").toUpperCase();
      const nextStatus = ["EN_REVISION", "EN_REPARACION", "REPARADO"].includes(nextStatusRaw) ? nextStatusRaw : "EN_REVISION";
      const when = parseDate(receivedAt) || new Date();
      const diagText = diagnostic !== undefined ? String(diagnostic || "").trim().slice(0, 1000) : current.diagnostic || "";
      const nextNeedsPart = needsPart !== undefined ? !!needsPart : current.needsPart;
      const nextPartName = partName !== undefined ? String(partName || "").trim().slice(0, 200) : current.partName || "";
      const nextPartStatus = nextNeedsPart
        ? ["PENDIENTE", "COMPRADO"].includes(String(partStatus || "").toUpperCase())
          ? String(partStatus).toUpperCase()
          : "PENDIENTE"
        : "NO_REQUIERE";
      const nextPartNotes = needsPart !== undefined ? String(partNotes || "").trim().slice(0, 1000) : current.partNotes || "";

      const updated = await prisma.workshopItem.update({
        where: { id },
        data: {
          status: nextStatus,
          diagnostic: diagText || null,
          needsPart: nextNeedsPart,
          partName: nextNeedsPart ? nextPartName || null : null,
          partStatus: nextPartStatus as never,
          partNotes: nextNeedsPart ? nextPartNotes || null : null,
          receivedById: actor.id,
          receptionAt: when,
          notes: notes !== undefined ? String(notes || "").trim().slice(0, 1000) || null : current.notes,
        },
      });
      await addWorkshopLogs(id, actor.id, [
        {
          action: "RECEPCION_TALLER",
          comment: [
            `Recibido en taller por ${actor.name}: ${current.issue}`,
            diagText ? `Diagnóstico inicial: ${diagText}` : "",
            nextNeedsPart
              ? `Repuesto: ${nextPartName || "por definir"} (${nextPartStatus === "COMPRADO" ? "comprado / en camino" : "pendiente de comprar"})${nextPartNotes ? ` · ${nextPartNotes}` : ""}`
              : "",
            cleanComment,
          ]
            .filter(Boolean)
            .join(" · "),
          quantity: current.quantity,
          status: nextStatus,
        },
      ]);
      await logBitacora({
        type: "RECEPCION_TALLER",
        itemName: current.itemName,
        quantity: current.quantity,
        inventoryItemId: current.inventoryItemId,
        workshopItemId: current.id,
        userId: actor.id,
        fromWarehouse: "Bodega",
        toWarehouse: "Taller",
        notes: `Recibido en taller por ${actor.name}${diagText ? ` · Diagnóstico inicial: ${diagText}` : ""}${
          nextNeedsPart ? ` · Repuesto: ${nextPartName || "por definir"} (${nextPartStatus})` : ""
        }${cleanComment ? ` · ${cleanComment}` : ""}`,
        toStatus: nextStatus,
      }).catch(() => {});
      await logWorkshopActivity(
        actor.id,
        "RECEPCION_TALLER",
        id,
        `Recibió en taller: ${current.quantity} × ${current.itemName}${diagText ? ` · Diagnóstico: ${diagText}` : ""}${
          nextNeedsPart ? ` · Repuesto: ${nextPartName || "por definir"} (${nextPartStatus})` : ""
        }`
      );
      return NextResponse.json({
        success: true,
        data: updated,
        message: `Recibido en taller (${STATUS_LOG_LABELS[nextStatus] || nextStatus}).`,
      });
    }

    // ---- ENTREGAR A BODEGA (José entrega; queda pendiente de recepción de Fátima) ----
    if (status === "ENVIADO_A_BODEGA") {
      if (!canTaller) {
        return NextResponse.json({ success: false, error: "Solo el técnico de taller (José) o un admin puede entregar a bodega" }, { status: 403 });
      }
      if (!["REPARADO", "NO_REPARADO"].includes(current.status)) {
        return NextResponse.json({ success: false, error: "Primero marca el equipo como reparado o no reparado" }, { status: 400 });
      }
      data.status = "POR_RECIBIR_BODEGA";
      if (notes !== undefined) data.notes = String(notes || "").trim().slice(0, 1000) || null;
      if (Array.isArray(receptionPhotos) && receptionPhotos.length) {
        data.receptionPhotos = [...(current.receptionPhotos || []), ...receptionPhotos];
      }
      const updated = await prisma.workshopItem.update({ where: { id }, data });
      await addWorkshopLogs(id, actor.id, [
        {
          action: "ENTREGA_BODEGA",
          comment: `Entregado a bodega por ${actor.name}${cleanComment ? `: ${cleanComment}` : ""}. Pendiente de recepción por bodega (Fátima).`,
          quantity: current.quantity,
          status: "POR_RECIBIR_BODEGA",
        },
      ]);
      await logBitacora({
        type: "ENTREGA_BODEGA",
        itemName: current.itemName,
        quantity: Math.max(0, current.quantity - (current.returnedQty || 0)),
        inventoryItemId: current.inventoryItemId,
        workshopItemId: current.id,
        userId: actor.id,
        fromWarehouse: "Taller",
        toWarehouse: current.warehouse || DEFAULT_WAREHOUSE,
        notes: `Entregado a bodega por ${actor.name}${cleanComment ? ` · ${cleanComment}` : ""} · Pendiente de recepción en bodega`,
        toStatus: "POR_RECIBIR_BODEGA",
      }).catch(() => {});
      await logWorkshopActivity(
        actor.id,
        "ENTREGA_BODEGA",
        id,
        `Entregó a bodega (pendiente recepción): ${current.quantity} × ${current.itemName}${cleanComment ? ` · ${cleanComment}` : ""}`
      );
      return NextResponse.json({
        success: true,
        data: updated,
        message: "Entregado a bodega. Fátima debe confirmar la recepción para que vuelva a estar disponible.",
      });
    }

    // ---- RECIBIR EN BODEGA (Fátima/admin confirma y recién ahí vuelve a disponible) ----
    if (status === "RECIBIDO_BODEGA" || status === "DEVUELTO_A_BODEGA") {
      if (!canBodega) {
        return NextResponse.json(
          { success: false, error: "Solo bodega (Fátima) o un admin puede confirmar la recepción en bodega" },
          { status: 403 }
        );
      }
      if (Object.keys(data).length > 0) {
        await prisma.workshopItem.update({ where: { id }, data }).catch(() => {});
      }
      const result = await returnWorkshopToBodega({
        workshopItemId: id,
        qty: returnQty,
        toWarehouse: toWarehouse || current.warehouse || current.inventoryItem?.warehouse || DEFAULT_WAREHOUSE,
        userId: receivedById || actor.id,
        notes: notes || cleanComment || undefined,
        photos: Array.isArray(receptionPhotos) ? receptionPhotos : undefined,
        inventoryItemId: inventoryItemId !== undefined ? inventoryItemId : undefined,
      });
      if (!result.ok) {
        return NextResponse.json({ success: false, error: result.error }, { status: result.status });
      }
      await logWorkshopActivity(
        actor.id,
        "RECEPCION_BODEGA",
        id,
        `Recibió en bodega: ${result.returnedQty} × ${current.itemName} · ${result.warehouse}` +
          (result.full ? " · Recepción completa" : ` · Parcial (devuelto ${result.workshop.returnedQty}/${result.workshop.quantity})`)
      );
      const left = Math.max(0, result.workshop.quantity - result.workshop.returnedQty);
      return NextResponse.json({
        success: true,
        data: result.workshop,
        message: result.full
          ? `Recibido en bodega (${result.returnedQty} u). El inventario vuelve a estar disponible.`
          : `Recepción parcial en bodega: ${result.returnedQty} u. Quedan ${left} pendientes en taller.`,
      });
    }

    // A partir de aquí solo el lado de taller (José/admin) modifica diagnóstico, repuesto o estados.
    if (diagnostic !== undefined || needsPart !== undefined || partName !== undefined || partStatus !== undefined || partNotes !== undefined) {
      if (!canTaller) {
        return NextResponse.json({ success: false, error: "Solo el técnico de taller (José) o un admin puede editar diagnóstico y repuestos" }, { status: 403 });
      }
      if (diagnostic !== undefined) data.diagnostic = diagnostic;
      if (assignedToId !== undefined) data.assignedToId = assignedToId || null;
      if (Array.isArray(deliveryPhotos)) data.deliveryPhotos = deliveryPhotos;
      if (needsPart !== undefined) data.needsPart = !!needsPart;
      if (partName !== undefined) data.partName = partName || null;
      if (partStatus !== undefined) {
        data.partStatus = ["NO_REQUIERE", "PENDIENTE", "COMPRADO"].includes(partStatus) ? partStatus : "PENDIENTE";
      }
      if (partNotes !== undefined) data.partNotes = partNotes || null;
    }
    if (notes !== undefined && status === undefined) {
      if (!canTaller && !canBodega) {
        return NextResponse.json({ success: false, error: "No autorizado" }, { status: 403 });
      }
      data.notes = String(notes || "").trim().slice(0, 1000) || null;
    }
    if (inventoryItemId !== undefined) data.inventoryItemId = inventoryItemId || null;

    // Cambios de diagnóstico / repuesto → bitácora lineal.
    const diagFieldsTouched =
      diagnostic !== undefined || needsPart !== undefined || partName !== undefined || partStatus !== undefined || partNotes !== undefined;
    if (diagFieldsTouched) {
      const nextDiag = diagnostic !== undefined ? String(diagnostic || "").trim() : current.diagnostic || "";
      const nextNeeds = needsPart !== undefined ? !!needsPart : current.needsPart;
      const nextPart = partName !== undefined ? String(partName || "").trim() : current.partName || "";
      const nextPartStatus = partStatus !== undefined ? partStatus : current.partStatus;
      const nextPartNotes = partNotes !== undefined ? String(partNotes || "").trim() : current.partNotes || "";
      const changed =
        nextDiag !== (current.diagnostic || "") ||
        nextNeeds !== current.needsPart ||
        nextPart !== (current.partName || "") ||
        nextPartStatus !== current.partStatus ||
        nextPartNotes !== (current.partNotes || "");
      if (changed) {
        const parts = [
          nextDiag ? `Diagnóstico: ${nextDiag}` : "Diagnóstico actualizado",
          nextNeeds
            ? `Repuesto: ${nextPart || "por definir"} (${nextPartStatus === "COMPRADO" ? "comprado" : "pendiente de compra"})${nextPartNotes ? ` · ${nextPartNotes}` : ""}`
            : "",
        ].filter(Boolean);
        logs.push({ action: "DIAGNOSTICO", comment: parts.join(" · "), status: current.status });
      }
    }

    if (cleanComment) {
      if (!canTaller && !canBodega) {
        return NextResponse.json({ success: false, error: "No autorizado" }, { status: 403 });
      }
      logs.push({ action: "COMENTARIO", comment: cleanComment, status: current.status });
    }

    // ---- REPARADO ----
    if (status === "REPARADO") {
      if (!canTaller) {
        return NextResponse.json({ success: false, error: "Solo el técnico de taller (José) o un admin puede marcar reparado" }, { status: 403 });
      }
      if (Array.isArray(receptionPhotos)) {
        data.receptionPhotos = [...(current.receptionPhotos || []), ...receptionPhotos];
      }
      if (diagnostic !== undefined) data.diagnostic = diagnostic;
      data.status = "REPARADO";
      data.completedAt = null;

      logs.push({
        action: "REPARACION",
        comment: `Reparado${cleanComment ? `: ${cleanComment}` : ""}${notes ? ` · ${notes}` : ""} · Listo para entregar a bodega`,
        status: "REPARADO",
      });
      await logBitacora({
        type: "RECEPCION_TALLER",
        itemName: current.itemName,
        quantity: current.quantity,
        inventoryItemId: current.inventoryItemId,
        workshopItemId: current.id,
        userId: actor.id,
        fromWarehouse: "Taller",
        toWarehouse: current.warehouse || DEFAULT_WAREHOUSE,
        notes: `Reparado por ${actor.name}${cleanComment ? ` · ${cleanComment}` : ""} · Pendiente entrega a bodega`,
        photos: Array.isArray(receptionPhotos) ? receptionPhotos : [],
        toStatus: "REPARADO",
      }).catch(() => {});

      const updated = await prisma.workshopItem.update({ where: { id }, data });
      await addWorkshopLogs(id, actor.id, logs);
      await logWorkshopActivity(
        actor.id,
        "TALLER_REPARADO",
        id,
        `Marcó como reparado: ${current.quantity} × ${current.itemName}${cleanComment ? ` · ${cleanComment}` : ""}`
      );
      return NextResponse.json({
        success: true,
        data: updated,
        message: "Marcado como reparado. Ahora entrégalo a bodega para que Fátima confirme la recepción.",
      });
    }

    // ---- DESCARTAR / BAJA ----
    if (status === "DESCARTADO") {
      if (!canTaller) {
        return NextResponse.json({ success: false, error: "Solo el técnico de taller (José) o un admin puede dar de baja" }, { status: 403 });
      }
      const reason = cleanComment || notes || diagnostic || current.diagnostic || "Descarte de taller";
      const remaining = Math.max(0, current.quantity - (current.returnedQty || 0));
      const inv = current.inventoryItem;
      let moved = 0;
      if (inv && remaining > 0) {
        moved = Math.min(remaining, inv.repairQty);
        const repairLeft = inv.repairQty - moved;
        const nextStatus = repairLeft > 0 && inv.quantity <= 0 ? "EN_REPARACION" : inv.quantity > 0 ? "DISPONIBLE" : "PERDIDO";
        await prisma.$transaction(async (tx) => {
          await tx.inventoryItem.update({
            where: { id: inv.id },
            data: {
              repairQty: repairLeft,
              lostQty: { increment: moved },
              repairResponsible: repairLeft > 0 ? inv.repairResponsible : null,
              status: nextStatus as never,
              location: repairLeft > 0 ? (inv.quantity > 0 ? inv.location : "Taller") : inv.quantity > 0 ? inv.location : "Taller",
            },
          });
          if (moved > 0) {
            await tx.inventoryLoss.create({
              data: {
                inventoryItemId: inv.id,
                itemName: inv.name,
                quantity: moved,
                eventName: "Taller",
                eventDate: new Date(),
                reason: "Descartado en taller",
                notes: reason.slice(0, 1000),
                stockBefore: inv.quantity,
                stockAfter: inv.quantity,
                reportedById: actor.id,
              },
            });
            await tx.inventoryMovement.create({
              data: {
                inventoryItemId: inv.id,
                itemName: inv.name,
                type: "PERDIDA",
                fromWarehouse: "Taller",
                toWarehouse: "Pérdida (taller)",
                quantity: moved,
                note: `Baja de taller: ${reason}`,
                userId: actor.id,
              },
            });
          }
        });
      }

      data.status = "DESCARTADO";
      data.completedAt = new Date();
      data.receptionAt = current.receptionAt || new Date();
      data.receivedById = receivedById || actor.id;
      data.notes = [current.notes, `Baja: ${reason}`].filter(Boolean).join(" · ");
      if (Array.isArray(receptionPhotos) && receptionPhotos.length) {
        data.receptionPhotos = [...(current.receptionPhotos || []), ...receptionPhotos];
      }

      logs.push({
        action: "DESCARTE",
        comment: `Dado de baja: ${reason}${moved ? ` · Inventario: ${moved} u pasan a pérdidas` : ""}`,
        quantity: moved,
        status: "DESCARTADO",
      });

      const updated = await prisma.workshopItem.update({ where: { id }, data });
      await addWorkshopLogs(id, actor.id, logs);
      await logBitacora({
        type: "DESCUENTO",
        itemName: current.itemName,
        quantity: moved || remaining,
        inventoryItemId: current.inventoryItemId,
        workshopItemId: current.id,
        userId: actor.id,
        notes: `Descartado en taller por ${actor.name}: ${reason}`,
        toStatus: "DESCARTADO",
      }).catch(() => {});

      await logWorkshopActivity(
        actor.id,
        "TALLER_DESCARTE",
        id,
        `Dio de baja en taller: ${moved || remaining} × ${current.itemName} · ${reason}`
      );
      return NextResponse.json({
        success: true,
        data: updated,
        message: moved
          ? `Dado de baja. ${moved} unidad(es) pasaron de taller a pérdidas.`
          : "Dado de baja en taller. No había unidades en reparación que descontar.",
      });
    }

    // ---- NO REPARADO ----
    if (status === "NO_REPARADO") {
      if (!canTaller) {
        return NextResponse.json({ success: false, error: "Solo el técnico de taller (José) o un admin puede marcar no reparado" }, { status: 403 });
      }
      data.status = "NO_REPARADO";
      data.receptionAt = new Date();
      data.receivedById = receivedById || actor.id;
      if (Array.isArray(receptionPhotos)) {
        data.receptionPhotos = [...(current.receptionPhotos || []), ...receptionPhotos];
      }
      data.notes = [current.notes, `No reparado${cleanComment ? `: ${cleanComment}` : notes ? `: ${notes}` : ""}`]
        .filter(Boolean)
        .join(" | ");
      logs.push({
        action: "NO_REPARADO",
        comment: `Marcado como no reparado${cleanComment ? `: ${cleanComment}` : ""}. Sigue en taller hasta entregarlo a bodega o darlo de baja.`,
        status: "NO_REPARADO",
      });
      const updated = await prisma.workshopItem.update({ where: { id }, data });
      await addWorkshopLogs(id, actor.id, logs);
      await logBitacora({
        type: "NO_REPARADO",
        itemName: current.itemName,
        quantity: current.quantity,
        inventoryItemId: current.inventoryItemId,
        workshopItemId: current.id,
        userId: actor.id,
        fromWarehouse: "Taller",
        toWarehouse: "Taller",
        notes: `Marcado como NO reparado por ${actor.name}${cleanComment ? `: ${cleanComment}` : ""}`,
        photos: Array.isArray(receptionPhotos) ? receptionPhotos : [],
        toStatus: "NO_REPARADO",
      }).catch(() => {});
      await logWorkshopActivity(
        actor.id,
        "TALLER_NO_REPARADO",
        id,
        `Marcó como no reparado: ${current.quantity} × ${current.itemName}${cleanComment ? ` · ${cleanComment}` : ""}`
      );
      return NextResponse.json({
        success: true,
        data: updated,
        message: "Marcado como no reparado. Sigue en taller hasta entregarlo a bodega o darlo de baja.",
      });
    }

    // ---- CAMBIO DE ESTADO SIMPLE (En revisión / En reparación) ----
    if (status !== undefined) {
      const nextStatus = String(status);
      if (["EN_REPARACION", "EN_REVISION", "PENDIENTE"].includes(nextStatus) && !canTaller) {
        return NextResponse.json({ success: false, error: "Solo el técnico de taller (José) o un admin puede cambiar el estado de reparación" }, { status: 403 });
      }
      if (!["EN_REPARACION", "EN_REVISION", "PENDIENTE"].includes(nextStatus)) {
        return NextResponse.json({ success: false, error: `Estado no permitido: ${nextStatus}` }, { status: 400 });
      }
      data.status = nextStatus;
      if (nextStatus === "EN_REPARACION" || nextStatus === "EN_REVISION") {
        if (current.inventoryItemId && current.inventoryItem) {
          const inv = current.inventoryItem;
          await prisma.inventoryItem
            .update({
              where: { id: current.inventoryItemId },
              data: {
                status: inv.quantity > 0 ? "DISPONIBLE" : "EN_REPARACION",
                location: inv.quantity > 0 ? inv.location : "Taller",
              },
            })
            .catch(() => {});
        }
      }
      if (nextStatus !== current.status) {
        logs.push({
          action: nextStatus === "EN_REPARACION" ? "REPARACION_INICIO" : "ESTADO",
          comment: `Estado: ${STATUS_LOG_LABELS[current.status] || current.status} → ${STATUS_LOG_LABELS[nextStatus] || nextStatus}`,
          status: nextStatus,
        });
      }
    }

    if (Object.keys(data).length > 0) {
      await prisma.workshopItem.update({ where: { id }, data });
    }
    await addWorkshopLogs(id, actor.id, logs);

    const item = await prisma.workshopItem.findUniqueOrThrow({
      where: { id },
      include: {
        assignedTo: { select: { id: true, name: true } },
        createdBy: { select: { id: true, name: true } },
        deliveredBy: { select: { id: true, name: true } },
        receivedBy: { select: { id: true, name: true } },
        inventoryItem: {
          select: { id: true, name: true, section: true, category: true, warehouse: true, quantity: true, repairQty: true, lostQty: true, status: true },
        },
        logs: { orderBy: { createdAt: "asc" }, include: { user: { select: { id: true, name: true } } } },
      },
    });

    if (status && status !== current.status) {
      await logBitacora({
        type: status === "REPARADO" ? "RECEPCION_TALLER" : "AJUSTE",
        itemName: item.itemName,
        quantity: item.quantity,
        inventoryItemId: item.inventoryItemId,
        workshopItemId: item.id,
        userId: actor.id,
        notes: `${actor.name || "Usuario"} cambió a "${STATUS_LOG_LABELS[status] || status}"${cleanComment ? ` · ${cleanComment}` : diagnostic ? ` · ${diagnostic}` : ""}`,
      }).catch(() => {});
    }

    return NextResponse.json({ success: true, data: item });
  } catch (error) {
    console.error("Error en workshop PUT:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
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
    if (!isAdminRole(actor.role)) {
      return NextResponse.json(
        { success: false, error: "Solo Dueño, Admin o Jefe pueden cancelar tickets de taller" },
        { status: 403 }
      );
    }

    const { id } = await params;
    const item = await prisma.workshopItem.findUnique({ where: { id } });
    if (!item) return NextResponse.json({ success: false, error: "Registro no encontrado" }, { status: 404 });

    if (OPEN_FOR_CANCEL.includes(item.status) && item.inventoryItemId) {
      const remaining = Math.max(0, item.quantity - (item.returnedQty || 0));
      const inv = await prisma.inventoryItem.findUnique({ where: { id: item.inventoryItemId } });
      if (inv && remaining > 0) {
        const moved = Math.min(remaining, inv.repairQty);
        const repairLeft = inv.repairQty - moved;
        const nextQuantity = inv.quantity + moved;
        const restoredLocation = inv.location === "Taller" ? DEFAULT_WAREHOUSE : inv.location;
        await prisma.inventoryItem.update({
          where: { id: inv.id },
          data: {
            quantity: nextQuantity,
            repairQty: repairLeft,
            repairResponsible: repairLeft > 0 ? inv.repairResponsible : null,
            status: (repairLeft > 0 && nextQuantity <= 0 ? "EN_REPARACION" : "DISPONIBLE") as never,
            location: repairLeft > 0 ? (nextQuantity > 0 ? restoredLocation : "Taller") : restoredLocation,
          },
        });
        if (moved > 0) {
          await prisma.inventoryMovement
            .create({
              data: {
                inventoryItemId: inv.id,
                itemName: inv.name,
                type: "ENTRADA",
                fromWarehouse: "Taller",
                toWarehouse: restoredLocation,
                quantity: moved,
                note: `Ticket de taller cancelado: ${item.itemName} · ${moved} u vuelven a disponible`,
                userId: actor.id,
              },
            })
            .catch(() => {});
        }
      }
    }

    await prisma.workshopItem.delete({ where: { id } });

    await logBitacora({
      type: "AJUSTE",
      itemName: item.itemName,
      quantity: item.quantity,
      inventoryItemId: item.inventoryItemId,
      userId: actor.id,
      notes: `Ticket de taller cancelado por ${actor.name}${item.status !== "DEVUELTO_A_BODEGA" ? " · unidades disponibles restauradas" : ""}`,
    }).catch(() => {});

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error en workshop DELETE:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}


