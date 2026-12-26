import { prisma } from "@/lib/prisma";
import { logBitacora } from "@/lib/bitacora";
import { DEFAULT_WAREHOUSE } from "@/lib/inventory";

type ReturnResult =
  | { ok: true; workshop: any; movedQty: number; returnedQty: number; full: boolean; warehouse: string }
  | { ok: false; error: string; status: number };

// Devuelve unidades de un ticket de taller a disponible en bodega.
// Solo mueve lo que el inventario realmente tiene en reparación (repairQty),
// para no duplicar cantidades si la hoja ya venía actualizada.
export async function returnWorkshopToBodega(opts: {
  workshopItemId: string;
  qty?: number | string;
  toWarehouse?: string;
  userId: string;
  notes?: string;
  photos?: string[];
  inventoryItemId?: string | null;
  returnedAt?: string | Date | null;
}): Promise<ReturnResult> {
  const { workshopItemId, qty, toWarehouse, userId, notes, photos, inventoryItemId, returnedAt } = opts;
  const current = await prisma.workshopItem.findUnique({
    where: { id: workshopItemId },
    include: { inventoryItem: { select: { warehouse: true } } },
  });
  if (!current) return { ok: false, error: "Registro no encontrado", status: 404 };
  if (current.status === "DESCARTADO") {
    return { ok: false, error: "Este registro ya fue descartado y no puede devolverse", status: 400 };
  }

  const when = returnedAt ? new Date(returnedAt) : new Date();
  const returnDate = isNaN(when.getTime()) ? new Date() : when;

  const already = current.returnedQty || 0;
  const remaining = Math.max(0, current.quantity - already);
  if (remaining <= 0) return { ok: false, error: "Este registro ya fue devuelto por completo", status: 400 };

  const requested = Number(qty);
  const returnedQty = Math.min(
    remaining,
    Math.max(1, Number.isFinite(requested) && requested > 0 ? Math.floor(requested) : remaining)
  );
  const destino = toWarehouse || current.warehouse || current.inventoryItem?.warehouse || DEFAULT_WAREHOUSE;
  const newReturned = already + returnedQty;
  const full = newReturned >= current.quantity;

  const data: Record<string, unknown> = {
    returnedQty: newReturned,
    receptionAt: returnDate,
    receivedById: userId,
    status: full ? "DEVUELTO_A_BODEGA" : current.status,
  };
  if (full) data.completedAt = returnDate;
  if (inventoryItemId !== undefined) data.inventoryItemId = inventoryItemId || null;
  if (photos?.length) data.receptionPhotos = [...(current.receptionPhotos || []), ...photos];

  const invId = inventoryItemId !== undefined ? inventoryItemId : current.inventoryItemId;
  let movedQty = 0;

  if (invId) {
    const inv = await prisma.inventoryItem.findUnique({ where: { id: invId } });
    if (inv) {
      movedQty = Math.min(returnedQty, inv.repairQty);
      const repairLeft = inv.repairQty - movedQty;
      const nextQuantity = inv.quantity + movedQty;
      const nextStatus = repairLeft > 0 && nextQuantity <= 0 ? "EN_REPARACION" : "DISPONIBLE";
      const nextLocation = repairLeft > 0 ? (nextQuantity > 0 ? inv.location : "Taller") : destino;
      await prisma.inventoryItem.update({
        where: { id: inv.id },
        data: {
          quantity: nextQuantity,
          repairQty: repairLeft,
          repairResponsible: repairLeft > 0 ? inv.repairResponsible : null,
          status: nextStatus as never,
          location: nextLocation,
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
            quantity: movedQty,
            note: [
              `Devolución de taller: ${returnedQty} u (${full ? "íntegra" : "parcial"}) · ${current.itemName}`,
              current.diagnostic ? `Diagnóstico: ${current.diagnostic}` : "",
              current.partName ? `Repuesto: ${current.partName}` : "",
              notes || "",
            ]
              .filter(Boolean)
              .join(" · "),
            userId,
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
          approvedById: userId,
          resolvedAt: new Date(),
          notes: `Cerrado por devolución directa a ${destino}`,
        },
      })
      .catch(() => {});
  }

  const workshop = await prisma.workshopItem.update({ where: { id: current.id }, data });

  const logComment = [
    `Entregado a bodega: ${returnedQty} u · ${destino}`,
    movedQty !== returnedQty
      ? `Inventario actualizado: ${movedQty} u (el resto no estaba en reparación)`
      : "",
    notes || "",
  ]
    .filter(Boolean)
    .join(" · ");

  await prisma.workshopLog.create({
    data: {
      workshopItemId: current.id,
      action: "DEVUELTO_A_BODEGA",
      comment: logComment,
      quantity: returnedQty,
      status: workshop.status,
      userId,
    },
  }).catch(() => {});

  await logBitacora({
    type: "RECIBIDO",
    itemName: current.itemName,
    quantity: returnedQty,
    inventoryItemId: invId || null,
    workshopItemId: current.id,
    userId,
    fromWarehouse: "Taller",
    toWarehouse: destino,
    notes: `Devolución ${full ? "íntegra" : "parcial"} a bodega (${returnedQty} u)${notes ? ` · ${notes}` : ""}`,
    toStatus: "DISPONIBLE",
  });

  return { ok: true, workshop, movedQty, returnedQty, full, warehouse: destino };
}
