import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateRequest } from "@/lib/auth";
import { notifyApprovers } from "@/lib/approvals";
import { logBitacora } from "@/lib/bitacora";
import { DEFAULT_WAREHOUSE } from "@/lib/inventory";

const OPEN_FOR_CANCEL = ["EN_REVISION", "EN_REPARACION", "REPARADO", "POR_DESCARTAR"];

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    const { id } = await params;
    const body = await request.json();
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
    } = body;

    const current = await prisma.workshopItem.findUnique({ where: { id } });
    if (!current) return NextResponse.json({ success: false, error: "Registro no encontrado" }, { status: 404 });

    const data: Record<string, unknown> = {};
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
    let statusLogged = false;

    // REPARADO → solicitud de REINTEGRO (admin elige/confirma bodega). NO vuelve aún.
    if (status === "REPARADO") {
      const destino = toWarehouse || DEFAULT_WAREHOUSE;
      if (Array.isArray(receptionPhotos)) data.receptionPhotos = receptionPhotos;
      data.diagnostic = diagnostic || current.diagnostic;
      data.status = "REPARADO";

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
          reason: diagnostic || "Reparación completada",
          notes: notes || null,
          photos: Array.isArray(receptionPhotos) ? receptionPhotos : [],
          requestedById: auth.payload.userId,
        },
      });

      const requester = await prisma.user.findUnique({ where: { id: auth.payload.userId }, select: { name: true } });
      await notifyApprovers({
        type: "REINTEGRO",
        itemName: current.itemName,
        quantity: current.quantity,
        requestedByName: requester?.name || "Usuario",
        warehouse: destino,
        notes: diagnostic || "Reparación completada",
      });

      await logBitacora({
        type: "RECEPCION_TALLER",
        itemName: current.itemName,
        quantity: current.quantity,
        inventoryItemId: current.inventoryItemId,
        workshopItemId: current.id,
        approvalRequestId: req.id,
        userId: auth.payload.userId,
        fromWarehouse: "Taller",
        toWarehouse: destino,
        notes: `Reparado — pendiente aprobación y recepción en ${destino}`,
        photos: Array.isArray(receptionPhotos) ? receptionPhotos : [],
        toStatus: "REPARADO",
      });

      const updated = await prisma.workshopItem.update({ where: { id }, data });
      return NextResponse.json({ success: true, data: updated, message: `Reparado. Solicitud enviada para reintegro a ${destino}.` });
    }

    // DESCARTAR → solicitud de DESCUENTO (admin).
    if (status === "DESCARTADO") {
      data.status = "POR_DESCARTAR";
      const req = await prisma.approvalRequest.create({
        data: {
          type: "DESCUENTO",
          itemName: current.itemName,
          quantity: current.quantity,
          inventoryItemId: current.inventoryItemId,
          workshopItemId: current.id,
          previousStatus: current.status,
          reason: notes || diagnostic || "Descarte de taller",
          requestedById: auth.payload.userId,
        },
      });
      const requester = await prisma.user.findUnique({ where: { id: auth.payload.userId }, select: { name: true } });
      await notifyApprovers({
        type: "DESCUENTO",
        itemName: current.itemName,
        quantity: current.quantity,
        requestedByName: requester?.name || "Usuario",
        notes: notes || "Descarte de taller",
      });
      await logBitacora({
        type: "APROBACION",
        itemName: current.itemName,
        quantity: current.quantity,
        inventoryItemId: current.inventoryItemId,
        workshopItemId: current.id,
        approvalRequestId: req.id,
        userId: auth.payload.userId,
        notes: "Solicitud de descarte/baja",
      });
      const updated = await prisma.workshopItem.update({ where: { id }, data });
      return NextResponse.json({ success: true, data: updated, message: "Solicitud de descarte enviada a aprobación." });
    }

    // Devolución a bodega: mueve a disponible SOLO las unidades que están en
    // taller, para no duplicar inventario si la hoja ya venía actualizada.
    if (status === "DEVUELTO_A_BODEGA") {
      const alreadyReturned = current.returnedQty || 0;
      const remaining = Math.max(0, current.quantity - alreadyReturned);
      if (remaining <= 0) {
        return NextResponse.json({ success: false, error: "Este registro ya fue devuelto por completo" }, { status: 400 });
      }

      const requested = Number(returnQty);
      const qty = Math.min(
        remaining,
        Math.max(1, Number.isFinite(requested) && requested > 0 ? Math.floor(requested) : remaining)
      );
      const destino = toWarehouse || DEFAULT_WAREHOUSE;
      const newReturned = alreadyReturned + qty;
      const full = newReturned >= current.quantity;

      if (Array.isArray(receptionPhotos)) data.receptionPhotos = receptionPhotos;
      data.returnedQty = newReturned;
      data.receptionAt = new Date();
      data.receivedById = receivedById || auth.payload.userId;
      data.status = full ? "DEVUELTO_A_BODEGA" : current.status;
      if (full) data.completedAt = new Date();

      if (current.inventoryItemId) {
        const inv = await prisma.inventoryItem.findUnique({ where: { id: current.inventoryItemId } });
        if (inv) {
          // Lo que realmente sigue en taller es repairQty. Si la hoja ya lo
          // pasó a disponible, move = 0 y solo se cierra el ticket.
          const move = Math.min(qty, inv.repairQty);
          await prisma.inventoryItem.update({
            where: { id: inv.id },
            data: {
              quantity: inv.quantity + move,
              repairQty: inv.repairQty - move,
              status: "DISPONIBLE",
              location: destino,
              warehouse: destino,
            },
          });
          await prisma.inventoryMovement
            .create({
              data: {
                inventoryItemId: inv.id,
                itemName: inv.name,
                type: "ENTRADA",
                fromWarehouse: "Taller",
                toWarehouse: destino,
                quantity: move,
                note: [
                  `Devolución de taller: ${qty} u (${full ? "íntegra" : "parcial"})`,
                  diagnostic || current.diagnostic ? `Diagnóstico: ${diagnostic || current.diagnostic}` : "",
                  partName || current.partName ? `Repuesto: ${partName || current.partName}` : "",
                  notes || "",
                ]
                  .filter(Boolean)
                  .join(" · "),
                userId: auth.payload.userId,
              },
            })
            .catch(() => {});
        }
      }

      if (full) {
        await prisma.approvalRequest
          .updateMany({
            where: { workshopItemId: current.id, type: "REINTEGRO", status: "PENDIENTE" },
            data: {
              status: "APROBADA",
              approvedById: auth.payload.userId,
              resolvedAt: new Date(),
              notes: `Cerrado por devolución directa a ${destino}`,
            },
          })
          .catch(() => {});
      }

      await logBitacora({
        type: "RECIBIDO",
        itemName: current.itemName,
        quantity: qty,
        inventoryItemId: current.inventoryItemId,
        workshopItemId: current.id,
        userId: auth.payload.userId,
        fromWarehouse: "Taller",
        toWarehouse: destino,
        notes: `Devolución ${full ? "íntegra" : "parcial"} a bodega (${qty} u)${diagnostic ? ` · ${diagnostic}` : ""}`,
        toStatus: "DISPONIBLE",
      });
      statusLogged = true;
    }

    if (status === "EN_REPARACION" || status === "EN_REVISION") {
      data.status = status;
      if (current.inventoryItemId) {
        await prisma.inventoryItem.update({
          where: { id: current.inventoryItemId },
          data: { status: "EN_REPARACION", location: "Taller" },
        }).catch(() => {});
      }
    }

    if (status !== undefined && data.status === undefined) data.status = status;
    const item = await prisma.workshopItem.update({ where: { id }, data });

    if (status && !statusLogged) {
      const labels: Record<string, string> = {
        EN_REVISION: "En revisión",
        EN_REPARACION: "En reparación",
        REPARADO: "Reparado",
        DESCARTADO: "Descartado",
        DEVUELTO_A_BODEGA: "Devuelto a bodega",
      };
      const actor = await prisma.user.findUnique({ where: { id: auth.payload.userId }, select: { name: true } });
      await logBitacora({
        type: status === "REPARADO" ? "RECEPCION_TALLER" : "AJUSTE",
        itemName: item.itemName,
        quantity: item.quantity,
        inventoryItemId: item.inventoryItemId,
        workshopItemId: item.id,
        userId: auth.payload.userId,
        notes: `${actor?.name || "Usuario"} cambió a "${labels[status] || status}"${diagnostic ? ` · ${diagnostic}` : ""}`,
      });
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

    const { id } = await params;
    const item = await prisma.workshopItem.findUnique({ where: { id } });
    if (!item) return NextResponse.json({ success: false, error: "Registro no encontrado" }, { status: 404 });

    if (OPEN_FOR_CANCEL.includes(item.status) && item.inventoryItemId) {
      await prisma.inventoryItem.update({
        where: { id: item.inventoryItemId },
        data: { status: "DISPONIBLE", location: "Bodega Cristo Rey" },
      }).catch(() => {});
    }

    await prisma.workshopItem.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error en workshop DELETE:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}
