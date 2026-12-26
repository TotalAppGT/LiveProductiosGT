import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateRequest } from "@/lib/auth";
import { notifyApprovers } from "@/lib/approvals";
import { logBitacora } from "@/lib/bitacora";
import { DEFAULT_WAREHOUSE } from "@/lib/inventory";
import { canManageInventory } from "@/lib/inventory-access";
import { returnWorkshopToBodega } from "@/lib/workshop-return";

const OPEN_FOR_CANCEL = ["PENDIENTE", "EN_REVISION", "EN_REPARACION", "REPARADO", "NO_REPARADO", "POR_DESCARTAR"];

const STATUS_LOG_LABELS: Record<string, string> = {
  PENDIENTE: "Pendiente",
  EN_REVISION: "En revisión",
  EN_REPARACION: "En reparación",
  REPARADO: "Reparado",
  NO_REPARADO: "No reparado",
  POR_DESCARTAR: "Por descartar",
  DESCARTADO: "Descartado",
  DEVUELTO_A_BODEGA: "Devuelto a bodega",
};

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
    const manager = canManageInventory(actor);

    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const {
      status,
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
    } = body;

    const current = await prisma.workshopItem.findUnique({
      where: { id },
      include: { inventoryItem: true },
    });
    if (!current) return NextResponse.json({ success: false, error: "Registro no encontrado" }, { status: 404 });

    const data: Record<string, unknown> = {};
    const logs: { action: string; comment?: string | null; quantity?: number; status?: string | null }[] = [];

    if (diagnostic !== undefined) data.diagnostic = diagnostic;
    if (assignedToId !== undefined) data.assignedToId = assignedToId || null;
    if (notes !== undefined) data.notes = notes;
    if (Array.isArray(deliveryPhotos)) data.deliveryPhotos = deliveryPhotos;
    if (needsPart !== undefined) data.needsPart = !!needsPart;
    if (partName !== undefined) data.partName = partName || null;
    if (partStatus !== undefined) {
      data.partStatus = ["NO_REQUIERE", "PENDIENTE", "COMPRADO"].includes(partStatus) ? partStatus : "PENDIENTE";
    }
    if (partNotes !== undefined) data.partNotes = partNotes || null;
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

    const cleanComment = String(comment ?? "").trim().slice(0, 1000);
    if (cleanComment) {
      logs.push({ action: "COMENTARIO", comment: cleanComment, status: current.status });
    }

    // ---- DEVOLUCIÓN A BODEGA ----
    if (status === "DEVUELTO_A_BODEGA") {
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
      const left = Math.max(0, result.workshop.quantity - result.workshop.returnedQty);
      return NextResponse.json({
        success: true,
        data: result.workshop,
        message: result.full
          ? `Devuelto a bodega (${result.returnedQty} u).`
          : `Devolución parcial: ${result.returnedQty} u. Quedan ${left} en taller.`,
      });
    }

    // ---- REPARADO ----
    if (status === "REPARADO") {
      if (Array.isArray(receptionPhotos)) {
        data.receptionPhotos = [...(current.receptionPhotos || []), ...receptionPhotos];
      }
      if (diagnostic !== undefined) data.diagnostic = diagnostic;
      else if (!current.diagnostic) data.diagnostic = current.diagnostic;
      data.status = "REPARADO";
      data.completedAt = null;

      if (!manager) {
        const destino = toWarehouse || current.warehouse || DEFAULT_WAREHOUSE;
        const req = await prisma.approvalRequest.create({
          data: {
            type: "REINTEGRO",
            itemName: current.itemName,
            quantity: current.quantity,
            inventoryItemId: current.inventoryItemId,
            workshopItemId: current.id,
            fromWarehouse: "Taller",
            toWarehouse: destino,
            previousStatus: "EN_REPARACION",
            reason: current.diagnostic || diagnostic || "Reparación completada",
            notes: notes || cleanComment || null,
            photos: Array.isArray(receptionPhotos) ? receptionPhotos : [],
            requestedById: actor.id,
          },
        });
        await notifyApprovers({
          type: "REINTEGRO",
          itemName: current.itemName,
          quantity: current.quantity,
          requestedByName: actor.name || "Usuario",
          warehouse: destino,
          notes: current.diagnostic || diagnostic || "Reparación completada",
        });
        await logBitacora({
          type: "RECEPCION_TALLER",
          itemName: current.itemName,
          quantity: current.quantity,
          inventoryItemId: current.inventoryItemId,
          workshopItemId: current.id,
          approvalRequestId: req.id,
          userId: actor.id,
          fromWarehouse: "Taller",
          toWarehouse: destino,
          notes: `Reparado - pendiente aprobación y recepción en ${destino}`,
          photos: Array.isArray(receptionPhotos) ? receptionPhotos : [],
          toStatus: "REPARADO",
        });
        logs.push({
          action: "REPARACION",
          comment: `Reparado${cleanComment ? `: ${cleanComment}` : ""} · Pendiente aprobación de reintegro a ${destino}`,
          status: "REPARADO",
        });
      } else {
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
        });
      }

      const updated = await prisma.workshopItem.update({ where: { id }, data });
      await addWorkshopLogs(id, actor.id, logs);
      return NextResponse.json({
        success: true,
        data: updated,
        message: manager
          ? "Marcado como reparado. Ahora puedes entregarlo a bodega."
          : `Reparado. Solicitud enviada para reintegro a ${toWarehouse || DEFAULT_WAREHOUSE}.`,
      });
    }

    // ---- DESCARTAR / BAJA ----
    if (status === "DESCARTADO") {
      const reason = cleanComment || notes || diagnostic || current.diagnostic || "Descarte de taller";
      if (!manager) {
        data.status = "POR_DESCARTAR";
        const req = await prisma.approvalRequest.create({
          data: {
            type: "DESCUENTO",
            itemName: current.itemName,
            quantity: current.quantity,
            inventoryItemId: current.inventoryItemId,
            workshopItemId: current.id,
            previousStatus: current.status,
            reason,
            requestedById: actor.id,
          },
        });
        await notifyApprovers({
          type: "DESCUENTO",
          itemName: current.itemName,
          quantity: current.quantity,
          requestedByName: actor.name || "Usuario",
          notes: reason,
        });
        await logBitacora({
          type: "APROBACION",
          itemName: current.itemName,
          quantity: current.quantity,
          inventoryItemId: current.inventoryItemId,
          workshopItemId: current.id,
          approvalRequestId: req.id,
          userId: actor.id,
          notes: "Solicitud de descarte/baja",
        });
        logs.push({ action: "SOLICITUD_DESCARTE", comment: reason, status: "POR_DESCARTAR" });
        const updated = await prisma.workshopItem.update({ where: { id }, data });
        await addWorkshopLogs(id, actor.id, logs);
        return NextResponse.json({ success: true, data: updated, message: "Solicitud de descarte enviada a aprobación." });
      }

      // Descarte directo: pasa de "en taller" (repairQty) a perdido (lostQty).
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
        comment: `Dado de baja: ${reason}${moved ? ` · Inventario: ${moved} u pasan a perdidas` : ""}`,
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
        comment: `Marcado como no reparado${cleanComment ? `: ${cleanComment}` : ""}. Sigue en taller.`,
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
        notes: `Marcado como NO reparado${cleanComment ? `: ${cleanComment}` : ""}`,
        photos: Array.isArray(receptionPhotos) ? receptionPhotos : [],
        toStatus: "NO_REPARADO",
      });
      return NextResponse.json({
        success: true,
        data: updated,
        message: "Marcado como no reparado. Sigue en taller hasta repararlo o darlo de baja.",
      });
    }

    // ---- CAMBIO DE ESTADO SIMPLE (En revisión / En reparación / Pendiente) ----
    if (status !== undefined) {
      const nextStatus = String(status);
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
      const actorName = actor.name || "Usuario";
      await logBitacora({
        type: status === "REPARADO" ? "RECEPCION_TALLER" : "AJUSTE",
        itemName: item.itemName,
        quantity: item.quantity,
        inventoryItemId: item.inventoryItemId,
        workshopItemId: item.id,
        userId: actor.id,
        notes: `${actorName} cambió a "${STATUS_LOG_LABELS[status] || status}"${cleanComment ? ` · ${cleanComment}` : diagnostic ? ` · ${diagnostic}` : ""}`,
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
    if (!canManageInventory(actor)) {
      return NextResponse.json(
        { success: false, error: "Solo Dueño, Admin, Jefe o encargados de bodega/taller pueden cancelar tickets" },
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
