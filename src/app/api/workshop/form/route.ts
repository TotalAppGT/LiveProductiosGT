import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { logBitacora } from "@/lib/bitacora";
import { WORKSHOP_FORM_KEY } from "@/lib/workshop-form";
import { matchInventoryItem, normalizeItemName } from "@/lib/workshop-match";
import { returnWorkshopToBodega } from "@/lib/workshop-return";
import { DEFAULT_WAREHOUSE } from "@/lib/inventory";

const OPEN_EXCLUDED = ["DEVUELTO_A_BODEGA", "DESCARTADO"];

function mapStatus(raw: string, observation: string): string {
  const st = normalizeItemName(raw);
  const obs = normalizeItemName(observation);
  if (st.includes("entregado") || st.includes("devuelto") || obs.includes("entregado a bodega")) {
    return "DEVUELTO_A_BODEGA";
  }
  if (st.includes("obsolet") || (st.includes("pendiente") && obs.includes("obsolet"))) return "POR_DESCARTAR";
  if (st.includes("pendiente")) return "PENDIENTE";
  if (st.includes("reparad")) return "REPARADO";
  if (st.includes("reparacion")) return "EN_REPARACION";
  if (st.includes("revision")) return "EN_REVISION";
  if (obs.includes("obsolet")) return "POR_DESCARTAR";
  return "PENDIENTE";
}

function mapPartStatus(raw: string): string {
  const text = normalizeItemName(raw);
  if (text.includes("comprad") || text.includes("camino") || text.includes("listo")) return "COMPRADO";
  if (text.includes("no") && text.includes("requiere")) return "NO_REQUIERE";
  return "PENDIENTE";
}

function parseDate(value: unknown): Date | null {
  if (!value) return null;
  const text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return new Date(`${text}T12:00:00-06:00`);
  const date = new Date(text);
  return isNaN(date.getTime()) ? null : date;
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
    const notes = body?.notes ? String(body.notes) : undefined;
    const photos = Array.isArray(body?.photos)
      ? body.photos.map(String).filter(Boolean).slice(0, 4)
      : [];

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
        notes,
        photos,
        inventoryItemId: body?.inventoryItemId ? String(body.inventoryItemId) : undefined,
        returnedAt: body?.returnedAt ? String(body.returnedAt) : null,
      });
      if (!result.ok) return NextResponse.json({ success: false, error: result.error }, { status: result.status });
      return NextResponse.json({ success: true, data: result.workshop, message: `Devuelto a ${warehouse}` });
    }

    // Alta o actualización desde el formulario.
    const observation = String(body?.observation || "");
    const status = mapStatus(String(body?.status || ""), observation);
    const deliveredAt = parseDate(body?.deliveredAt || body?.receivedAt) || new Date();
    const returnedAt = parseDate(body?.returnedAt);
    const inventory = await prisma.inventoryItem.findMany({ select: { id: true, name: true, category: true } });
    const matched = matchInventoryItem(itemName, inventory);

    const data: {
      itemName: string;
      category: string;
      issue: string;
      diagnostic: string | null;
      needsPart: boolean;
      partName: string | null;
      partStatus: string;
      partNotes: string | null;
      quantity: number;
      status: string;
      source: string;
      deliveredAt: Date;
      inventoryItemId?: string;
      deliveryPhotos?: string[];
    } = {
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
      deliveredAt,
      ...(matched ? { inventoryItemId: matched.id } : {}),
      ...(photos.length ? { deliveryPhotos: photos } : {}),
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
            notes: notes || "Creado desde formulario de taller",
          },
        });

    // Alta nueva: mover unidades de disponible a taller también en el sistema.
    // La hoja de inventario se ajusta desde Apps Script; la próxima
    // sincronización confirma los mismos valores.
    if (!existing && matched && status !== "DEVUELTO_A_BODEGA") {
      const inv = await prisma.inventoryItem.findUnique({ where: { id: matched.id } });
      if (inv) {
        const move = Math.min(quantity, inv.quantity);
        const left = inv.quantity - move;
        await prisma.inventoryItem.update({
          where: { id: inv.id },
          data: {
            quantity: left,
            repairQty: inv.repairQty + move,
            repairResponsible: "Jose Marroquin",
            status: left > 0 ? "DISPONIBLE" : "EN_REPARACION",
            location: left > 0 ? inv.location : "Taller",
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
        notes,
        photos,
        returnedAt,
      });
      if (!result.ok) return NextResponse.json({ success: false, error: result.error }, { status: result.status });
      return NextResponse.json({ success: true, data: result.workshop, message: `Devuelto a ${warehouse}` });
    }

    await prisma.workshopLog
      .create({
        data: {
          workshopItemId: ticket.id,
          action: existing ? "ACTUALIZACION_FORMULARIO" : "RECEPCION_TALLER",
          comment: [
            `Formulario de taller: ${status}`,
            observation ? `Observación: ${observation}` : "",
            data.issue ? `Problema: ${data.issue}` : "",
            notes || "",
          ]
            .filter(Boolean)
            .join(" · "),
          quantity,
          status,
          userId: actorId,
        },
      })
      .catch(() => {});

    await logBitacora({
      type: existing ? "AJUSTE" : "ENTREGA_TALLER",
      itemName,
      quantity,
      inventoryItemId: matched?.id || null,
      workshopItemId: ticket.id,
      userId: actorId,
      fromWarehouse: existing ? "Taller" : "Bodega",
      toWarehouse: "Taller",
      notes: [
        `Formulario de taller: ${status}`,
        observation ? `Observación: ${observation}` : "",
        body?.issue ? `Problema: ${body.issue}` : "",
        notes || "",
      ]
        .filter(Boolean)
        .join(" · "),
      photos,
      toStatus: status,
    }).catch(() => {});

    return NextResponse.json({ success: true, data: ticket, message: "Taller actualizado" });
  } catch (error) {
    console.error("workshop form POST:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}
