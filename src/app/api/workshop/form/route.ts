import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { WORKSHOP_FORM_KEY } from "@/lib/workshop-form";
import { matchInventoryItem, normalizeItemName } from "@/lib/workshop-match";
import { returnWorkshopToBodega } from "@/lib/workshop-return";
import { DEFAULT_WAREHOUSE } from "@/lib/inventory";

const OPEN_EXCLUDED = ["DEVUELTO_A_BODEGA", "DESCARTADO"];

function mapStatus(raw: string, observation: string): string {
  const text = normalizeItemName(`${raw} ${observation}`);
  if (text.includes("entregado a bodega") || text.includes("devuelto")) return "DEVUELTO_A_BODEGA";
  if (text.includes("reparad")) return "REPARADO";
  if (text.includes("reparacion")) return "EN_REPARACION";
  if (text.includes("descart")) return "POR_DESCARTAR";
  if (text.includes("revision")) return "EN_REVISION";
  return "EN_REVISION";
}

function mapPartStatus(raw: string): string {
  const text = normalizeItemName(raw);
  if (text.includes("comprad") || text.includes("camino") || text.includes("listo")) return "COMPRADO";
  if (text.includes("no") && text.includes("requiere")) return "NO_REQUIERE";
  return "PENDIENTE";
}

export async function POST(request: NextRequest) {
  try {
    const key = request.headers.get("x-workshop-key") || "";
    if (key !== WORKSHOP_FORM_KEY) {
      return NextResponse.json({ success: false, error: "Clave de formulario inválida" }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const action = String(body?.action || "upsert");
    const itemName = String(body?.itemName || "").trim();
    const quantity = Math.max(1, Number(body?.quantity) || 1);
    const warehouse = String(body?.toWarehouse || DEFAULT_WAREHOUSE);

    if (!itemName) return NextResponse.json({ success: false, error: "Nombre del ítem requerido" }, { status: 400 });

    let actorId = "";
    if (body?.userId) {
      const u = await prisma.user.findUnique({ where: { id: String(body.userId) }, select: { id: true } }).catch(() => null);
      if (u) actorId = u.id;
    }
    if (!actorId) {
      const u = await prisma.user.findFirst({
        where: { active: true },
        orderBy: { createdAt: "asc" },
        select: { id: true },
      });
      actorId = u?.id || "";
    }
    if (!actorId) return NextResponse.json({ success: false, error: "No hay usuario para registrar" }, { status: 400 });

    // Devolución explícita: por id o por nombre del ítem.
    if (action === "return") {
      let ticket = null;
      if (body?.workshopItemId) {
        ticket = await prisma.workshopItem.findUnique({ where: { id: String(body.workshopItemId) } });
      }
      if (!ticket) {
        ticket = await prisma.workshopItem.findFirst({
          where: {
            itemName: { equals: itemName, mode: "insensitive" },
            status: { notIn: OPEN_EXCLUDED },
          },
          orderBy: { createdAt: "desc" },
        });
      }
      if (!ticket) {
        return NextResponse.json({ success: false, error: "No hay un ticket abierto para ese ítem" }, { status: 404 });
      }
      const result = await returnWorkshopToBodega({
        workshopItemId: ticket.id,
        qty: body?.quantity,
        toWarehouse: warehouse,
        userId: String(actorId),
        notes: body?.notes ? String(body.notes) : undefined,
        inventoryItemId: body?.inventoryItemId ? String(body.inventoryItemId) : undefined,
      });
      if (!result.ok) return NextResponse.json({ success: false, error: result.error }, { status: result.status });
      return NextResponse.json({ success: true, data: result.workshop, message: `Devuelto a ${warehouse}` });
    }

    // Alta o actualización desde el formulario.
    const status = mapStatus(String(body?.status || ""), String(body?.observation || ""));
    const inventory = await prisma.inventoryItem.findMany({ select: { id: true, name: true, category: true } });
    const matched = matchInventoryItem(itemName, inventory);

    const data = {
      itemName,
      category: matched?.category || "OTRO",
      issue: String(body?.issue || body?.problem || "Sin problema reportado").trim(),
      diagnostic: body?.diagnostic ? String(body.diagnostic) : null,
      needsPart: Boolean(body?.needsPart) || Boolean(body?.partName),
      partName: body?.partName ? String(body.partName) : null,
      partStatus: body?.partName ? mapPartStatus(String(body?.partStatus || "")) : "NO_REQUIERE",
      partNotes: body?.partNotes ? String(body.partNotes) : null,
      quantity,
      status,
      source: "HOJA_TALLER",
      ...(matched ? { inventoryItemId: matched.id } : {}),
    };

    const existing = await prisma.workshopItem.findFirst({
      where: {
        itemName: { equals: itemName, mode: "insensitive" },
        status: { notIn: OPEN_EXCLUDED },
      },
      orderBy: { createdAt: "desc" },
    });

    const ticket = existing
      ? await prisma.workshopItem.update({ where: { id: existing.id }, data })
      : await prisma.workshopItem.create({
          data: {
            ...data,
            createdById: actorId,
            deliveredAt: new Date(),
            notes: "Creado desde formulario de taller",
          },
        });

    // Alta nueva: mover unidades de disponible a taller también en el sistema.
    // La hoja de inventario se ajusta desde Apps Script; la próxima
    // sincronización confirma los mismos valores.
    if (!existing && matched && status !== "DEVUELTO_A_BODEGA") {
      const inv = await prisma.inventoryItem.findUnique({ where: { id: matched.id } });
      if (inv) {
        const move = Math.min(quantity, inv.quantity);
        await prisma.inventoryItem.update({
          where: { id: inv.id },
          data: {
            quantity: inv.quantity - move,
            repairQty: inv.repairQty + move,
            status: "EN_REPARACION",
            location: "Taller",
          },
        });
        await prisma.inventoryMovement
          .create({
            data: {
              inventoryItemId: inv.id,
              itemName: inv.name,
              type: "SALIDA",
              fromWarehouse: inv.warehouse || DEFAULT_WAREHOUSE,
              toWarehouse: "Taller",
              quantity: move,
              note: `Enviado a taller desde formulario: ${itemName}${data.issue ? ` · ${data.issue}` : ""}`,
              userId: actorId,
            },
          })
          .catch(() => {});
      }
    }

    if (status === "DEVUELTO_A_BODEGA") {
      const result = await returnWorkshopToBodega({
        workshopItemId: ticket.id,
        qty: quantity,
        toWarehouse: warehouse,
        userId: actorId,
        notes: body?.notes ? String(body.notes) : undefined,
      });
      if (!result.ok) return NextResponse.json({ success: false, error: result.error }, { status: result.status });
      return NextResponse.json({ success: true, data: result.workshop, message: `Devuelto a ${warehouse}` });
    }

    return NextResponse.json({ success: true, data: ticket, message: "Taller actualizado" });
  } catch (error) {
    console.error("workshop form POST:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}
