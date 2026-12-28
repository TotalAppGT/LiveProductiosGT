import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateRequest } from "@/lib/auth";
import { isWarehouseLead } from "@/lib/inventory-access";
import { logBitacora } from "@/lib/bitacora";
import { categoryForSection, DEFAULT_WAREHOUSE } from "@/lib/inventory";

export const runtime = "nodejs";

const CATEGORIES = ["AUDIO", "ILUMINACION", "INSTRUMENTO", "CABLEADO", "MOBILIARIO", "HERRAMIENTA", "CONSUMIBLE", "OTRO"] as const;

function norm(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function parseNumber(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

// Ingreso de producto al inventario (Fátima / bodega / admin):
//  - mode "existente": suma cantidad a un ítem ya existente.
//  - mode "nuevo": crea el ítem con su descripción real y cantidad inicial.
// En ambos casos registra movimiento de ENTRADA, bitácora (INGRESO) y actividad.
// El ítem queda disponible de inmediato para taller, pérdidas, cuadros y reportes.
export async function POST(request: NextRequest) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const actor = await prisma.user.findUnique({
      where: { id: auth.payload.userId },
      select: { id: true, name: true, role: true, position: true, active: true },
    });
    if (!actor || !actor.active) {
      return NextResponse.json({ success: false, error: "Usuario no encontrado o inactivo" }, { status: 403 });
    }
    if (!isWarehouseLead(actor)) {
      return NextResponse.json(
        { success: false, error: "Solo bodega (Fátima) o un admin puede registrar ingresos de inventario" },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const mode = body.mode === "nuevo" ? "nuevo" : "existente";
    const qty = Number(body.quantity);
    if (!Number.isInteger(qty) || qty <= 0) {
      return NextResponse.json({ success: false, error: "La cantidad debe ser un número entero mayor a 0" }, { status: 400 });
    }
    if (qty > 100000) {
      return NextResponse.json({ success: false, error: "Cantidad demasiado alta" }, { status: 400 });
    }
    const warehouse = String(body.warehouse || DEFAULT_WAREHOUSE).trim() || DEFAULT_WAREHOUSE;
    const notes = String(body.notes || "").trim().slice(0, 1000) || null;
    const photos: string[] = Array.isArray(body.photos) ? body.photos.map(String).filter(Boolean).slice(0, 5) : [];

    if (mode === "existente") {
      const inventoryItemId = String(body.inventoryItemId || "").trim();
      if (!inventoryItemId) {
        return NextResponse.json({ success: false, error: "Selecciona el producto existente" }, { status: 400 });
      }
      const item = await prisma.inventoryItem.findUnique({ where: { id: inventoryItemId } });
      if (!item) {
        return NextResponse.json({ success: false, error: "Producto no encontrado en el inventario" }, { status: 404 });
      }
      const stockBefore = item.quantity;
      const updated = await prisma.inventoryItem.update({
        where: { id: item.id },
        data: {
          quantity: { increment: qty },
          lastCheckedAt: new Date(),
          ...(photos.length ? { photos: [...(item.photos || []), ...photos], photoUpdatedAt: new Date() } : {}),
        },
      });
      await prisma.inventoryMovement.create({
        data: {
          inventoryItemId: item.id,
          itemName: item.name,
          type: "ENTRADA",
          fromWarehouse: notes ? "Ingreso / compra" : "Ingreso de producto",
          toWarehouse: warehouse,
          quantity: qty,
          note: `Ingreso de producto: +${qty} u (stock ${stockBefore} → ${stockBefore + qty})${notes ? ` · ${notes}` : ""}`,
          userId: actor.id,
        },
      }).catch(() => {});
      await logBitacora({
        type: "INGRESO",
        itemName: item.name,
        quantity: qty,
        inventoryItemId: item.id,
        fromWarehouse: "Ingreso / compra",
        toWarehouse: warehouse,
        userId: actor.id,
        notes: `Ingreso de producto existente por ${actor.name}: +${qty} u · stock ${stockBefore} → ${stockBefore + qty}${notes ? ` · ${notes}` : ""}`,
        photos,
        metadata: { mode, stockBefore, stockAfter: stockBefore + qty },
      });
      await prisma.activity.create({
        data: {
          userId: actor.id,
          action: "INGRESO_INVENTARIO",
          resource: "INVENTORY",
          resourceId: item.id,
          details: `Ingreso de producto: +${qty} × ${item.name} (stock ${stockBefore} → ${stockBefore + qty})${notes ? ` · ${notes}` : ""}`,
        },
      }).catch(() => {});
      return NextResponse.json({
        success: true,
        data: { item: updated, stockBefore, stockAfter: stockBefore + qty, mode },
        message: `Ingreso registrado: +${qty} × ${item.name}. Stock ${stockBefore} → ${stockBefore + qty}.`,
      }, { status: 201 });
    }

    // ---- Producto nuevo ----
    const name = String(body.name || "").trim().replace(/\s+/g, " ").slice(0, 250);
    if (!name) {
      return NextResponse.json({ success: false, error: "Escribe la descripción del producto nuevo" }, { status: 400 });
    }
    const existingItems = await prisma.inventoryItem.findMany({ select: { id: true, name: true } });
    const duplicate = existingItems.find((i) => norm(i.name) === norm(name));
    if (duplicate) {
      return NextResponse.json(
        {
          success: false,
          error: `Ya existe un producto con esa descripción: "${duplicate.name}". Búscalo en "Producto existente" para sumarle cantidad.`,
        },
        { status: 409 }
      );
    }
    const section = String(body.section || "").trim().slice(0, 100) || null;
    const categoryInput = String(body.category || "").toUpperCase();
    const category = (CATEGORIES as readonly string[]).includes(categoryInput)
      ? (categoryInput as (typeof CATEGORIES)[number])
      : section
        ? categoryForSection(section)
        : "OTRO";
    const unitValue = parseNumber(body.unitValue);
    const minStock = Math.max(0, Math.floor(parseNumber(body.minStock) || 0));
    const serialNumber = String(body.serialNumber || "").trim().slice(0, 100) || null;

    const created = await prisma.inventoryItem.create({
      data: {
        name,
        section,
        category,
        quantity: qty,
        repairQty: 0,
        repairResponsible: null,
        lostQty: 0,
        minStock,
        unitValue: unitValue !== null && unitValue >= 0 ? unitValue : null,
        status: "DISPONIBLE",
        location: warehouse,
        warehouse,
        notes,
        serialNumber,
        photos,
        photoUpdatedAt: photos.length ? new Date() : null,
        lastCheckedAt: new Date(),
      },
    });
    await prisma.inventoryMovement.create({
      data: {
        inventoryItemId: created.id,
        itemName: created.name,
        type: "ENTRADA",
        fromWarehouse: "Alta de producto nuevo",
        toWarehouse: warehouse,
        quantity: qty,
        note: `Ingreso de producto nuevo: ${qty} u · ${section || "Sin sección"}${notes ? ` · ${notes}` : ""}`,
        userId: actor.id,
      },
    }).catch(() => {});
    await logBitacora({
      type: "INGRESO",
      itemName: created.name,
      quantity: qty,
      inventoryItemId: created.id,
      fromWarehouse: "Alta de producto nuevo",
      toWarehouse: warehouse,
      userId: actor.id,
      notes: `Producto nuevo registrado por ${actor.name}: ${qty} u · ${section || "Sin sección"} · ${category}${notes ? ` · ${notes}` : ""}`,
      photos,
      metadata: { mode: "nuevo", section, category, stockBefore: 0, stockAfter: qty },
    });
    await prisma.activity.create({
      data: {
        userId: actor.id,
        action: "INGRESO_INVENTARIO",
        resource: "INVENTORY",
        resourceId: created.id,
        details: `Producto nuevo en inventario: ${created.name} · ${qty} u · ${section || "Sin sección"}${notes ? ` · ${notes}` : ""}`,
      },
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      data: { item: created, stockBefore: 0, stockAfter: qty, mode },
      message: `Producto nuevo agregado: ${created.name} (${qty} u). Ya está disponible en inventario, taller, pérdidas y cuadros.`,
    }, { status: 201 });
  } catch (error) {
    console.error("Error en ingreso de inventario:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}
