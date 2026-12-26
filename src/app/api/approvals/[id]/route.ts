import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateRequest } from "@/lib/auth";
import { isApprover, APPROVAL_LABELS } from "@/lib/approvals";
import { logBitacora } from "@/lib/bitacora";
import { DEFAULT_WAREHOUSE } from "@/lib/inventory";
import { sendProactiveMessage } from "@/lib/whatsapp";

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    if (!isApprover(auth.payload.role)) return NextResponse.json({ success: false, error: "Solo admin/owner puede aprobar" }, { status: 403 });

    const { id } = await params;
    const body = await request.json();
    const action = body.action as "approve" | "reject";
    if (action !== "approve" && action !== "reject") {
      return NextResponse.json({ success: false, error: "Acción inválida" }, { status: 400 });
    }

    const req = await prisma.approvalRequest.findUnique({
      where: { id },
      include: { inventoryItem: true, workshopItem: true },
    });
    if (!req) return NextResponse.json({ success: false, error: "Solicitud no encontrada" }, { status: 404 });
    if (req.status !== "PENDIENTE") {
      return NextResponse.json({ success: false, error: "La solicitud ya fue resuelta" }, { status: 400 });
    }

    const actor = await prisma.user.findUnique({ where: { id: auth.payload.userId }, select: { name: true } });
    const toWarehouse = body.toWarehouse || req.toWarehouse || DEFAULT_WAREHOUSE;
    const notes = [req.notes, body.notes].filter(Boolean).join(" · ") || null;

    if (action === "reject") {
      if (req.inventoryItemId && req.previousStatus) {
        await prisma.inventoryItem.update({
          where: { id: req.inventoryItemId },
          data: { status: req.previousStatus as never },
        }).catch(() => {});
      }
      if (req.type === "REINTEGRO") {
        await prisma.inventoryItem.update({
          where: { id: req.inventoryItemId! },
          data: { status: "EN_REPARACION", location: "Taller" },
        }).catch(() => {});
      }

      const updated = await prisma.approvalRequest.update({
        where: { id },
        data: { status: "RECHAZADA", approvedById: auth.payload.userId, resolvedAt: new Date(), notes },
      });

      await logBitacora({
        type: "RECHAZO",
        itemName: req.itemName,
        quantity: req.quantity,
        inventoryItemId: req.inventoryItemId,
        workshopItemId: req.workshopItemId,
        approvalRequestId: req.id,
        userId: auth.payload.userId,
        notes: `Rechazado: ${APPROVAL_LABELS[req.type] || req.type}${body.notes ? ` — ${body.notes}` : ""}`,
      });

      const requester = await prisma.user.findUnique({
        where: { id: req.requestedById },
        select: { phone: true, whatsappNumber: true },
      });
      const toPhone = requester?.whatsappNumber || requester?.phone;
      if (toPhone) {
        await sendProactiveMessage(
          toPhone,
          `❌ *Solicitud rechazada*\n${APPROVAL_LABELS[req.type] || req.type}: ${req.itemName} (${req.quantity} u)\nRechazó: ${actor?.name || "admin"}${body.notes ? `\nMotivo: ${body.notes}` : ""}`
        ).catch(() => {});
      }

      return NextResponse.json({ success: true, data: updated });
    }

    // APROBACIÓN
    if (req.type === "PERDIDA") {
      if (req.inventoryItemId) {
        await prisma.inventoryItem.update({ where: { id: req.inventoryItemId }, data: { status: "PERDIDO" } });
      }

      const responsibleId = body.responsibleId || req.responsibleId || req.requestedById;
      const unitValue = Number(
        body.unitValue !== undefined
          ? body.unitValue
          : req.unitValue !== null && req.unitValue !== undefined
            ? req.unitValue
            : req.inventoryItem?.unitValue ?? 0
      );
      const amount = unitValue * req.quantity;

      const charge = await prisma.internalCharge.create({
        data: {
          orderId: req.orderId,
          approvalRequestId: req.id,
          inventoryItemId: req.inventoryItemId,
          itemName: req.itemName,
          quantity: req.quantity,
          unitValue,
          amount,
          responsibleId,
          reason: req.reason,
          notes: req.notes,
          photos: req.photos,
          createdById: auth.payload.userId,
        },
      });

      await logBitacora({
        type: "PERDIDA",
        itemName: req.itemName,
        quantity: req.quantity,
        inventoryItemId: req.inventoryItemId,
        approvalRequestId: req.id,
        userId: auth.payload.userId,
        notes: `Pérdida aprobada por ${actor?.name || "admin"}${req.reason ? ` — ${req.reason}` : ""} · cargo Q${amount.toFixed(2)}`,
        toStatus: "PERDIDO",
      });

      if (charge) {
        const responsible = await prisma.user.findUnique({ where: { id: responsibleId }, select: { name: true } });
        await logBitacora({
          type: "CARGO",
          itemName: req.itemName,
          quantity: req.quantity,
          inventoryItemId: req.inventoryItemId,
          approvalRequestId: req.id,
          userId: auth.payload.userId,
          notes: `Cargo a ${responsible?.name || "responsable"}: ${req.quantity} × Q${unitValue.toFixed(2)} = Q${amount.toFixed(2)}`,
          metadata: { chargeId: charge.id },
        });
      }
    }

    if (req.type === "TALLER") {
      let workshopItemId = req.workshopItemId;
      if (req.inventoryItemId) {
        const inv = await prisma.inventoryItem.findUnique({ where: { id: req.inventoryItemId } });
        if (inv) {
          // Al aprobar el envío, las unidades salen de disponible y pasan a "en taller".
          const move = Math.min(req.quantity, inv.quantity);
          const left = inv.quantity - move;
          await prisma.inventoryItem.update({
            where: { id: inv.id },
            data: {
              quantity: left,
              repairQty: inv.repairQty + move,
              repairResponsible: "Jose Marroquin",
              status: move > 0 ? (left > 0 ? "DISPONIBLE" : "EN_REPARACION") : ((req.previousStatus as never) || inv.status),
              location: move > 0 ? (left > 0 ? inv.location : "Taller") : inv.location,
            },
          });
          if (move > 0) {
            await prisma.inventoryMovement
              .create({
                data: {
                  inventoryItemId: inv.id,
                  itemName: inv.name,
                  type: "SALIDA",
                  fromWarehouse: inv.warehouse || inv.location || DEFAULT_WAREHOUSE,
                  toWarehouse: "Taller",
                  quantity: move,
                  note: `Envío a taller aprobado: ${req.reason || "Sin detalle"}${req.notes ? ` · ${req.notes}` : ""}`,
                  userId: auth.payload.userId,
                },
              })
              .catch(() => {});
          }
        } else {
          await prisma.inventoryItem.update({
            where: { id: req.inventoryItemId },
            data: { status: "EN_REPARACION", location: "Taller" },
          });
        }
      }
      if (!workshopItemId) {
        const jose = await prisma.user.findFirst({
          where: { name: { contains: "Marroquin", mode: "insensitive" }, active: true },
          select: { id: true },
        });
        const ws = await prisma.workshopItem.create({
          data: {
            inventoryItemId: req.inventoryItemId,
            itemName: req.itemName,
            category: req.inventoryItem?.category || "OTRO",
            quantity: req.quantity,
            issue: req.reason || "Enviado a taller (aprobado)",
            status: "EN_REVISION",
            source: "SISTEMA",
            warehouse: req.fromWarehouse || DEFAULT_WAREHOUSE,
            assignedToId: jose?.id || null,
            deliveredById: req.requestedById,
            deliveredAt: new Date(),
            deliveryPhotos: req.photos || [],
            createdById: req.requestedById,
            notes: req.notes,
            logs: {
              create: {
                action: "RECEPCION_TALLER",
                comment: `Recibido en taller (aprobado por ${actor?.name || "admin"}): ${req.reason || "Sin detalle"}${req.notes ? ` · ${req.notes}` : ""}`,
                quantity: req.quantity,
                status: "EN_REVISION",
                userId: auth.payload.userId,
              },
            },
          },
        });
        workshopItemId = ws.id;
      }
      await logBitacora({
        type: "ENTREGA_TALLER",
        itemName: req.itemName,
        quantity: req.quantity,
        inventoryItemId: req.inventoryItemId,
        workshopItemId,
        approvalRequestId: req.id,
        userId: auth.payload.userId,
        fromWarehouse: req.fromWarehouse,
        toWarehouse: "Taller",
        notes: `Envío a taller aprobado por ${actor?.name || "admin"}${req.reason ? ` — ${req.reason}` : ""}`,
        toStatus: "EN_REPARACION",
        photos: req.photos || [],
      });
    }

    if (req.type === "REINTEGRO") {
      if (req.inventoryItemId) {
        await prisma.inventoryItem.update({
          where: { id: req.inventoryItemId },
          data: { status: "POR_RECIBIR", warehouse: toWarehouse, location: toWarehouse },
        });
      }
      if (req.workshopItemId) {
        await prisma.workshopItem.update({
          where: { id: req.workshopItemId },
          data: { status: "REPARADO", completedAt: new Date() },
        }).catch(() => {});
      }
      await logBitacora({
        type: "REINTEGRO",
        itemName: req.itemName,
        quantity: req.quantity,
        inventoryItemId: req.inventoryItemId,
        workshopItemId: req.workshopItemId,
        approvalRequestId: req.id,
        userId: auth.payload.userId,
        fromWarehouse: "Taller",
        toWarehouse,
        notes: `Reintegro aprobado por ${actor?.name || "admin"} — pendiente recibir en ${toWarehouse}`,
        toStatus: "POR_RECIBIR",
      });
    }

    if (req.type === "DESCUENTO") {
      const ws = req.workshopItemId
        ? await prisma.workshopItem.findUnique({ where: { id: req.workshopItemId } })
        : null;
      const remaining = ws ? Math.max(0, ws.quantity - (ws.returnedQty || 0)) : req.quantity;
      if (req.inventoryItemId) {
        const inv = await prisma.inventoryItem.findUnique({ where: { id: req.inventoryItemId } });
        if (inv) {
          // Lo descartado sale de "en taller" (repairQty) y pasa a perdido (lostQty).
          const moved = Math.min(remaining, inv.repairQty);
          const repairLeft = inv.repairQty - moved;
          const nextStatus = repairLeft > 0 && inv.quantity <= 0 ? "EN_REPARACION" : inv.quantity > 0 ? "DISPONIBLE" : "PERDIDO";
          await prisma.inventoryItem.update({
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
            await prisma.inventoryLoss
              .create({
                data: {
                  inventoryItemId: inv.id,
                  itemName: inv.name,
                  quantity: moved,
                  eventName: "Taller",
                  eventDate: new Date(),
                  reason: "Descartado en taller",
                  notes: [req.reason, req.notes].filter(Boolean).join(" · ").slice(0, 1000) || null,
                  stockBefore: inv.quantity,
                  stockAfter: inv.quantity,
                  reportedById: auth.payload.userId,
                },
              })
              .catch(() => {});
            await prisma.inventoryMovement
              .create({
                data: {
                  inventoryItemId: inv.id,
                  itemName: inv.name,
                  type: "PERDIDA",
                  fromWarehouse: "Taller",
                  toWarehouse: "Pérdida (taller)",
                  quantity: moved,
                  note: `Baja de taller aprobada: ${req.reason || "Descartado en taller"}`,
                  userId: auth.payload.userId,
                },
              })
              .catch(() => {});
          }
        } else {
          await prisma.inventoryItem.update({ where: { id: req.inventoryItemId }, data: { status: "PERDIDO" } });
        }
      }
      if (req.workshopItemId) {
        await prisma.workshopItem.update({
          where: { id: req.workshopItemId },
          data: { status: "DESCARTADO", completedAt: new Date() },
        }).catch(() => {});
        await prisma.workshopLog
          .create({
            data: {
              workshopItemId: req.workshopItemId,
              action: "DESCARTE",
              comment: `Baja aprobada por ${actor?.name || "admin"}: ${req.reason || "Descartado en taller"}`,
              status: "DESCARTADO",
              userId: auth.payload.userId,
            },
          })
          .catch(() => {});
      }
      await logBitacora({
        type: "DESCUENTO",
        itemName: req.itemName,
        quantity: req.quantity,
        inventoryItemId: req.inventoryItemId,
        workshopItemId: req.workshopItemId,
        approvalRequestId: req.id,
        userId: auth.payload.userId,
        notes: `Descarte aprobado por ${actor?.name || "admin"}`,
        toStatus: "PERDIDO",
      });
    }

    if (req.type === "TRASLADO") {
      if (req.inventoryItemId) {
        await prisma.inventoryItem.update({
          where: { id: req.inventoryItemId },
          data: { warehouse: toWarehouse, location: toWarehouse },
        });
      }
      await logBitacora({
        type: "TRASLADO",
        itemName: req.itemName,
        quantity: req.quantity,
        inventoryItemId: req.inventoryItemId,
        approvalRequestId: req.id,
        userId: auth.payload.userId,
        fromWarehouse: req.fromWarehouse,
        toWarehouse,
        notes: `Traslado aprobado por ${actor?.name || "admin"}`,
      });
    }

    const requester = await prisma.user.findUnique({
      where: { id: req.requestedById },
      select: { phone: true, whatsappNumber: true },
    });
    const toPhone = requester?.whatsappNumber || requester?.phone;
    if (toPhone) {
      const label = APPROVAL_LABELS[req.type] || req.type;
      const destino = req.type === "REINTEGRO" ? `\nBodega destino: ${toWarehouse}` : "";
      await sendProactiveMessage(
        toPhone,
        `✅ *Solicitud aprobada*\n${label}: ${req.itemName} (${req.quantity} u)${destino}\nAprobó: ${actor?.name || "admin"}`
      ).catch(() => {});
    }

    const updated = await prisma.approvalRequest.update({
      where: { id },
      data: {
        status: "APROBADA",
        approvedById: auth.payload.userId,
        resolvedAt: new Date(),
        toWarehouse,
        notes,
        unitValue: body.unitValue !== undefined ? Number(body.unitValue) : undefined,
        responsibleId: body.responsibleId || undefined,
      },
    });

    await logBitacora({
      type: "APROBACION",
      itemName: req.itemName,
      quantity: req.quantity,
      inventoryItemId: req.inventoryItemId,
      workshopItemId: req.workshopItemId,
      approvalRequestId: req.id,
      userId: auth.payload.userId,
      notes: `Aprobado: ${APPROVAL_LABELS[req.type] || req.type}`,
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (error) {
    console.error("Error approvals PUT:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}
