import { NextRequest, NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { prisma } from "@/lib/prisma";
import { authenticateRequest, hasMinRole } from "@/lib/auth";
import { createPdf, pdfHeader, drawTable, stampFooters, type Cell } from "@/lib/pdf-utils";

export const runtime = "nodejs";

const ACTION_LABELS: Record<string, string> = {
  LOGIN: "Inicio de sesión",
  ACCESS: "Acceso",
  CREAR_INVENTARIO: "Crear ítem de inventario",
  INGRESO_INVENTARIO: "Ingreso de inventario",
  PERDIDA_INVENTARIO: "Pérdida de inventario",
  REINICIO_TALLER: "Reinicio / limpieza de taller",
  ENVIO_TALLER: "Envío a taller (bodega)",
  RECEPCION_TALLER: "Recepción en taller (José)",
  ENTREGA_BODEGA: "Entrega a bodega (taller)",
  RECEPCION_BODEGA: "Recepción en bodega (Fátima)",
  TALLER_REPARADO: "Equipo reparado",
  TALLER_NO_REPARADO: "Equipo no reparado",
  TALLER_DESCARTE: "Equipo dado de baja en taller",
};

function labelAction(action: string) {
  if (ACTION_LABELS[action]) return ACTION_LABELS[action];
  return action
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function fmtDateTime(d: Date) {
  return new Date(d).toLocaleString("es-GT", {
    timeZone: "America/Guatemala",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function buildWhere(sp: URLSearchParams) {
  const userId = sp.get("userId") || undefined;
  const dateFrom = sp.get("dateFrom") || undefined;
  const dateTo = sp.get("dateTo") || undefined;
  const action = (sp.get("action") || "").trim() || undefined;
  const resource = (sp.get("resource") || "").trim() || undefined;
  const search = (sp.get("search") || "").trim() || undefined;

  const where: any = {};
  if (userId) where.userId = userId;
  if (action) where.action = { contains: action, mode: "insensitive" };
  if (resource) where.resource = { contains: resource, mode: "insensitive" };
  if (search) {
    where.OR = [
      { action: { contains: search, mode: "insensitive" } },
      { details: { contains: search, mode: "insensitive" } },
      { resource: { contains: search, mode: "insensitive" } },
      { user: { name: { contains: search, mode: "insensitive" } } },
    ];
  }
  if (dateFrom || dateTo) {
    where.createdAt = {};
    if (dateFrom) where.createdAt.gte = new Date(`${dateFrom}T00:00:00`);
    if (dateTo) where.createdAt.lte = new Date(`${dateTo}T23:59:59.999`);
  }
  return where;
}

export async function GET(request: NextRequest) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }
    if (!hasMinRole(auth.payload, "JEFE")) {
      return NextResponse.json({ success: false, error: "No autorizado" }, { status: 403 });
    }

    const sp = new URL(request.url).searchParams;
    const format = (sp.get("format") || "pdf").toLowerCase();
    const where = buildWhere(sp);
    const rows = await prisma.activity.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 5000,
      include: { user: { select: { name: true, role: true } } },
    });

    const dateFrom = sp.get("dateFrom") || "";
    const dateTo = sp.get("dateTo") || "";
    const filterBits = [
      dateFrom || dateTo ? `Período: ${dateFrom || "inicio"} a ${dateTo || "hoy"}` : "Todo el período",
      sp.get("userId") ? "Filtrado por usuario" : "",
      sp.get("search") ? `Búsqueda: "${sp.get("search")}"` : "",
    ].filter(Boolean);
    const subtitle = `${filterBits.join(" · ")} · ${rows.length} registro(s)`;
    const fileBase = `bitacora-general-${dateFrom || "inicio"}-a-${dateTo || new Date().toISOString().slice(0, 10)}`;

    if (format === "xlsx") {
      const wb = new ExcelJS.Workbook();
      wb.creator = "Live Productions GT";
      const ws = wb.addWorksheet("Bitácora general");
      ws.columns = [
        { header: "Fecha", key: "fecha", width: 20 },
        { header: "Usuario", key: "usuario", width: 24 },
        { header: "Rol", key: "rol", width: 14 },
        { header: "Acción", key: "accion", width: 28 },
        { header: "Recurso", key: "recurso", width: 16 },
        { header: "Detalles", key: "detalles", width: 70 },
      ];
      ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
      ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E40AF" } };
      ws.views = [{ state: "frozen", ySplit: 1 }];
      for (const r of rows) {
        ws.addRow({
          fecha: fmtDateTime(r.createdAt),
          usuario: r.user?.name || "-",
          rol: r.user?.role || "",
          accion: labelAction(r.action),
          recurso: r.resource || "",
          detalles: r.details || "",
        });
      }
      ws.autoFilter = { from: "A1", to: "F1" };
      const buf = await wb.xlsx.writeBuffer();
      return new NextResponse(buf as unknown as BodyInit, {
        headers: {
          "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${fileBase}.xlsx"`,
        },
      });
    }

    const { doc, done } = createPdf();
    pdfHeader(doc, "Bitácora general del sistema", subtitle);
    if (rows.length === 0) {
      doc.moveDown(0.5);
      doc.font("Helvetica").fontSize(10).fillColor("#374151").text("No hay registros en la bitácora con estos filtros.", { width: 532 });
    } else {
      const tableRows: Cell[][] = rows.map((r) => [
        { v: fmtDateTime(r.createdAt) },
        { v: r.user?.name || "—" },
        { v: labelAction(r.action), bold: true },
        { v: r.resource || "—" },
        { v: r.details || "—" },
      ]);
      drawTable(
        doc,
        [
          { w: 70, t: "Fecha" },
          { w: 78, t: "Usuario" },
          { w: 92, t: "Acción" },
          { w: 56, t: "Recurso" },
          { w: 236, t: "Detalles" },
        ],
        tableRows
      );
    }
    stampFooters(doc, "Bitácora general · Live Productions GT");
    doc.end();
    const buf = await done;
    return new NextResponse(buf as unknown as BodyInit, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${fileBase}.pdf"`,
      },
    });
  } catch (error) {
    console.error("Error en reporte de bitácora general:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}
