import { NextRequest, NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { prisma } from "@/lib/prisma";
import { authenticateRequest, hasMinRole } from "@/lib/auth";
import { WORKSHOP_FORM_KEY } from "@/lib/workshop-form";
import { matchInventoryItem, normalizeItemName } from "@/lib/workshop-match";

const TALLER_SHEET_ID = "1vNpJDK_MUVD4NypW7QnFjv0IAw812FsZuaoNIQTCVxw";
const TALLER_GID = "0";

function mapStatus(estatus: string, observacion: string, comentario = "") {
  const est = normalizeItemName(estatus);
  const obs = normalizeItemName(observacion);
  const com = normalizeItemName(comentario);
  if (obs.includes("entregado a bodega") || est.includes("entregado")) return "DEVUELTO_A_BODEGA";
  if (est.includes("pendiente")) return "PENDIENTE";
  if (est.includes("reparad")) return "REPARADO";
  if (est.includes("reparacion")) return "EN_REPARACION";
  if (est.includes("revision")) return "EN_REVISION";
  if (com.includes("obsolet")) return "POR_DESCARTAR";
  return "PENDIENTE";
}

function parseSheetDate(value: unknown): Date | null {
  const text = String(value ?? "").trim();
  if (!text) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return new Date(`${text}T12:00:00-06:00`);
  if (/^\d{5}(\.\d+)?$/.test(text)) {
    const serial = Number(text);
    const ms = Math.round((serial - 25569) * 86400000);
    const d = new Date(ms);
    if (!isNaN(d.getTime())) {
      const iso = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(
        d.getUTCDate()
      ).padStart(2, "0")}`;
      return new Date(`${iso}T12:00:00-06:00`);
    }
  }
  const dmy = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const d = new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
    return isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(text);
  return isNaN(d.getTime()) ? null : d;
}

export async function POST(request: NextRequest) {
  try {
    const auth = authenticateRequest(request);
    let userId = "";
    const formKey = request.headers.get("x-workshop-key") || "";
    if (!("error" in auth)) {
      if (!hasMinRole(auth.payload, "JEFE")) {
        return NextResponse.json({ success: false, error: "No autorizado" }, { status: 403 });
      }
      userId = auth.payload.userId;
    } else if (formKey === WORKSHOP_FORM_KEY) {
      const u = await prisma.user.findFirst({
        where: { active: true },
        orderBy: { createdAt: "asc" },
        select: { id: true },
      });
      userId = u?.id || "";
    } else {
      return NextResponse.json({ success: false, error: "No autorizado" }, { status: 401 });
    }
    if (!userId) return NextResponse.json({ success: false, error: "No hay usuario para registrar" }, { status: 400 });

    const body = await request.json().catch(() => ({}));
    const replace = body?.replace !== false;
    const sheetId = String(body?.sheetId || TALLER_SHEET_ID);
    const gid = String(body?.gid || TALLER_GID);

    const res = await fetch(`https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${gid}`, {
      cache: "no-store",
    });
    if (!res.ok) {
      return NextResponse.json({ success: false, error: `No se pudo leer la hoja de taller (${res.status})` }, { status: 400 });
    }
    const csv = await res.text();
    const wb = XLSX.read(csv, { type: "string" });
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], {
      header: 1,
      blankrows: false,
      defval: "",
    });

    const inventory = await prisma.inventoryItem.findMany({
      select: { id: true, name: true, category: true },
    });

    const now = new Date();
    const data: {
      itemName: string;
      category: string;
      issue: string;
      diagnostic: string | null;
      needsPart: boolean;
      partName: string | null;
      partStatus: string;
      partNotes: string | null;
      returnedQty: number;
      status: string;
      source: string;
      quantity: number;
      inventoryItemId: string | null;
      createdById: string;
      deliveredAt: Date;
      completedAt: Date | null;
      receptionAt: Date | null;
      deliveryPhotos: string[];
      notes: string | null;
    }[] = [];
    const unmatched: string[] = [];
    const byStatus: Record<string, number> = {};

    for (let i = 1; i < rows.length; i++) {
      const row = (rows[i] || []).map((c) => String(c ?? "").trim());
      const itemName = row[0];
      if (!itemName) continue;
      const quantity = Math.max(1, Number(row[1]) || 1);
      const estatus = row[2] || "";
      const observacion = row[3] || "";
      const problema = row[4] || "";
      const comentario = row[5] || "";
      const repuesto = row[6] || "";
      const fechaRecepcion = parseSheetDate(row[7]);
      const fechaEgreso = parseSheetDate(row[8]);
      const foto = row[9] || "";

      const status = mapStatus(estatus, observacion, comentario);
      const matched = matchInventoryItem(itemName, inventory);
      if (!matched) unmatched.push(itemName);
      const needsPart = Boolean(repuesto) || /repuesto|conseguir|comprar/i.test(comentario);
      const closed = status === "DEVUELTO_A_BODEGA";

      byStatus[status] = (byStatus[status] || 0) + 1;
      data.push({
        itemName,
        category: matched?.category || "OTRO",
        issue: problema || "Sin problema reportado",
        diagnostic: comentario || null,
        needsPart,
        partName: repuesto || null,
        partStatus: repuesto ? "PENDIENTE" : "NO_REQUIERE",
        partNotes: null,
        returnedQty: closed ? quantity : 0,
        status,
        source: "HOJA_TALLER",
        quantity,
        inventoryItemId: matched?.id || null,
        createdById: userId,
        deliveredAt: fechaRecepcion || now,
        completedAt: closed ? fechaEgreso || now : null,
        receptionAt: closed ? fechaEgreso || now : null,
        deliveryPhotos: foto ? [foto] : [],
        notes: `Hoja de taller · Estatus: ${estatus || "—"} · Observación: ${observacion || "—"}`,
      });
    }

    if (data.length === 0) {
      return NextResponse.json({ success: false, error: "La hoja de taller está vacía" }, { status: 400 });
    }

    let imported = 0;
    let removed = 0;
    if (replace) {
      // Solo reemplaza los registros importados de la hoja; los tickets
      // capturados desde el sistema (SISTEMA) no se tocan.
      const deleted = await prisma.workshopItem.deleteMany({
        where: { source: { in: ["HOJA_TALLER", "HOJA_H"] } },
      });
      removed = deleted.count;
      await prisma.workshopItem.createMany({ data });
      imported = data.length;
    } else {
      const existing = await prisma.workshopItem.findMany({ select: { itemName: true } });
      const seen = new Set(existing.map((e) => normalizeItemName(e.itemName)));
      const fresh = data.filter((d) => !seen.has(normalizeItemName(d.itemName)));
      if (fresh.length) await prisma.workshopItem.createMany({ data: fresh });
      imported = fresh.length;
    }

    return NextResponse.json({
      success: true,
      data: {
        imported,
        removed,
        totalSheet: data.length,
        byStatus,
        matched: data.filter((d) => d.inventoryItemId).length,
        unmatched: Array.from(new Set(unmatched)),
      },
    });
  } catch (error) {
    console.error("workshop import-sheet POST:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}
