import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateRequest } from "@/lib/auth";
import { canManageInventory } from "@/lib/inventory-access";
import { parseReportRange } from "@/lib/date-range";
import { createPdf, pdfHeader, kpiRow, blockTitle, drawTable, stampFooters, type Cell } from "@/lib/pdf-utils";

export const runtime = "nodejs";

const nf = (n: number) => (Number(n) || 0).toLocaleString("es-GT");

function fmtDate(d: Date | null | undefined) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("es-GT", {
    timeZone: "America/Guatemala",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export async function GET(request: NextRequest) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }
    const actor = await prisma.user.findUnique({
      where: { id: auth.payload.userId },
      select: { id: true, role: true, position: true, name: true, active: true },
    });
    if (!actor || !actor.active) {
      return NextResponse.json({ success: false, error: "Usuario no encontrado o inactivo" }, { status: 403 });
    }
    if (!canManageInventory(actor)) {
      return NextResponse.json(
        { success: false, error: "No tienes permiso para ver el reporte de pérdidas" },
        { status: 403 }
      );
    }

    const sp = new URL(request.url).searchParams;
    const format = (sp.get("format") || "pdf").toLowerCase();
    if (format !== "pdf") {
      return NextResponse.json({ success: false, error: "Formato no soportado. Usa format=pdf" }, { status: 400 });
    }
    const range = parseReportRange(sp);

    const where: Record<string, unknown> = {};
    if (range.from || range.to) {
      const createdAt: { gte?: Date; lte?: Date } = {};
      if (range.from) createdAt.gte = range.from;
      if (range.to) createdAt.lte = range.to;
      where.createdAt = createdAt;
    }

    const losses = await prisma.inventoryLoss.findMany({
      where,
      orderBy: { createdAt: "asc" },
      include: {
        order: { select: { orderNumber: true, eventName: true, clientName: true } },
        reportedBy: { select: { name: true } },
        inventoryItem: { select: { name: true, section: true, category: true, unitValue: true } },
      },
    });

    const totalUnits = losses.reduce((sum, l) => sum + (l.quantity || 0), 0);
    const totalValue = losses.reduce(
      (sum, l) => sum + (l.quantity || 0) * Number(l.inventoryItem?.unitValue || 0),
      0
    );
    const eventCount = new Set(losses.map((l) => l.orderId || l.eventName.trim().toLowerCase())).size;

    const { doc, done } = createPdf();
    pdfHeader(
      doc,
      "Reporte de pérdidas de inventario",
      `${range.label} · ${nf(losses.length)} registro(s) · ${nf(totalUnits)} unidad(es)`
    );

    kpiRow(doc, [
      { label: "Registros", value: nf(losses.length), color: "#b91c1c" },
      { label: "Unidades perdidas", value: nf(totalUnits), color: "#b91c1c" },
      { label: "Eventos / casos", value: nf(eventCount), color: "#1e40af" },
      { label: "Valor estimado", value: `Q${totalValue.toFixed(2)}`, color: "#7f1d1d" },
    ]);

    if (losses.length === 0) {
      doc.moveDown(0.4);
      doc
        .font("Helvetica")
        .fontSize(10)
        .fillColor("#374151")
        .text("No hay pérdidas registradas en este período.", { width: 532 });
      stampFooters(doc, "Reporte de pérdidas · Live Productions GT");
      doc.end();
      const buf = await done;
      return new NextResponse(buf as unknown as BodyInit, {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="reporte-perdidas-${range.slug}.pdf"`,
        },
      });
    }

    blockTitle(doc, "Detalle de pérdidas", "#b91c1c");
    const cols = [
      { w: 50, t: "Fecha" },
      { w: 108, t: "Evento" },
      { w: 122, t: "Ítem" },
      { w: 26, t: "Cant.", align: "right" as const },
      { w: 118, t: "Motivo / observaciones" },
      { w: 50, t: "Registró" },
      { w: 58, t: "Stock" },
    ];
    const rows: Cell[][] = losses.map((loss) => {
      const eventText = `${loss.eventName}${loss.order ? ` (#${loss.order.orderNumber})` : ""}`;
      const detail = [loss.reason || "", loss.notes || ""].filter(Boolean).join(" · ");
      return [
        { v: fmtDate(loss.createdAt) },
        { v: eventText },
        { v: loss.itemName },
        { v: nf(loss.quantity), bold: true, color: "#b91c1c" },
        { v: detail || "—" },
        { v: loss.reportedBy?.name || "—" },
        { v: `${loss.stockBefore} → ${loss.stockAfter}` },
      ];
    });
    drawTable(doc, cols, rows, { headColor: "#b91c1c" });

    // Resumen por ítem.
    const byItem = new Map<string, { item: string; section: string; qty: number; value: number }>();
    for (const loss of losses) {
      const key = loss.inventoryItemId || loss.itemName.toLowerCase();
      const cur =
        byItem.get(key) ||
        {
          item: loss.inventoryItem?.name || loss.itemName,
          section: loss.inventoryItem?.section || "—",
          qty: 0,
          value: 0,
        };
      cur.qty += loss.quantity || 0;
      cur.value += (loss.quantity || 0) * Number(loss.inventoryItem?.unitValue || 0);
      byItem.set(key, cur);
    }
    const summaryRows: Cell[][] = Array.from(byItem.values())
      .sort((a, b) => b.qty - a.qty || a.item.localeCompare(b.item))
      .map((row): Cell[] => [
        { v: row.item },
        { v: row.section },
        { v: nf(row.qty), bold: true },
        { v: `Q${row.value.toFixed(2)}` },
      ]);
    summaryRows.push([
      { v: "TOTAL", bold: true },
      { v: "" },
      { v: nf(totalUnits), bold: true, color: "#b91c1c" },
      { v: `Q${totalValue.toFixed(2)}`, bold: true },
    ]);

    if (doc.y > doc.page.height - doc.page.margins.bottom - 90) doc.addPage();
    blockTitle(doc, "Resumen por ítem", "#1e40af");
    drawTable(
      doc,
      [
        { w: 250, t: "Ítem" },
        { w: 122, t: "Sección" },
        { w: 70, t: "Cantidad", align: "right" },
        { w: 90, t: "Valor estimado", align: "right" },
      ],
      summaryRows
    );

    stampFooters(doc, `Reporte de pérdidas · ${range.shortLabel} · Live Productions GT`);
    doc.end();
    const buf = await done;
    return new NextResponse(buf as unknown as BodyInit, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="reporte-perdidas-${range.slug}.pdf"`,
      },
    });
  } catch (error) {
    console.error("Error generando reporte de pérdidas:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}
