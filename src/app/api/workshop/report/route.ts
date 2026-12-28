import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateRequest } from "@/lib/auth";
import { canManageInventory } from "@/lib/inventory-access";
import { parseReportRange } from "@/lib/date-range";
import { createPdf, pdfHeader, kpiRow, blockTitle, drawTable, stampFooters, type Cell } from "@/lib/pdf-utils";

export const runtime = "nodejs";

const nf = (n: number) => (Number(n) || 0).toLocaleString("es-GT");

const STATUS_LABELS: Record<string, string> = {
  PENDIENTE: "Por recibir en taller",
  EN_REVISION: "En revisión",
  EN_REPARACION: "En reparación",
  REPARADO: "Reparado (listo para bodega)",
  NO_REPARADO: "No reparado",
  POR_DESCARTAR: "Por descartar",
  POR_RECIBIR_BODEGA: "Entregado a bodega · por recibir",
  DESCARTADO: "Descartado / baja",
  DEVUELTO_A_BODEGA: "Recibido en bodega",
};

const STATUS_COLORS: Record<string, string> = {
  PENDIENTE: "#0369a1",
  EN_REVISION: "#b45309",
  EN_REPARACION: "#c2410c",
  REPARADO: "#047857",
  NO_REPARADO: "#92400e",
  POR_DESCARTAR: "#b91c1c",
  POR_RECIBIR_BODEGA: "#0f766e",
  DESCARTADO: "#991b1b",
  DEVUELTO_A_BODEGA: "#1d4ed8",
};

const ACTION_LABELS: Record<string, string> = {
  ENVIO_TALLER: "Envío a taller (bodega)",
  RECEPCION_TALLER: "Recepción en taller",
  REPARACION_INICIO: "Inicio de reparación",
  REPARACION: "Reparación",
  DIAGNOSTICO: "Diagnóstico",
  COMENTARIO: "Comentario",
  ESTADO: "Cambio de estado",
  NO_REPARADO: "No reparado",
  SOLICITUD_DESCARTE: "Solicitud de descarte",
  DESCARTE: "Descarte / baja",
  ENTREGA_BODEGA: "Entrega a bodega (taller)",
  RECEPCION_BODEGA: "Recepción en bodega (Fátima)",
  DEVUELTO_A_BODEGA: "Recibido en bodega",
  ACTUALIZACION_FORMULARIO: "Actualización (formulario)",
};

const CLOSED = ["DEVUELTO_A_BODEGA", "DESCARTADO"];

function fmtDate(d: Date | null | undefined) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("es-GT", {
    timeZone: "America/Guatemala",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function fmtDateTime(d: Date | null | undefined) {
  if (!d) return "—";
  return new Date(d).toLocaleString("es-GT", {
    timeZone: "America/Guatemala",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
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
        { success: false, error: "No tienes permiso para ver el reporte de taller" },
        { status: 403 }
      );
    }

    const sp = new URL(request.url).searchParams;
    const format = (sp.get("format") || "pdf").toLowerCase();
    if (format !== "pdf") {
      return NextResponse.json({ success: false, error: "Formato no soportado. Usa format=pdf" }, { status: 400 });
    }
    const range = parseReportRange(sp);
    const statusFilter = (sp.get("status") || "TODOS").toUpperCase();
    const partsOnly = statusFilter === "REPUESTOS";

    const where: Record<string, unknown> = {};
    if (partsOnly) {
      // Repuestos por comprar: tickets abiertos con repuesto pendiente.
      where.needsPart = true;
      where.partStatus = "PENDIENTE";
      where.status = { notIn: CLOSED };
    } else if (statusFilter === "ABIERTOS") {
      where.status = { notIn: CLOSED };
    } else if (statusFilter === "CERRADOS") {
      where.status = { in: CLOSED };
    }
    if (range.from || range.to) {
      const deliveredAt: { gte?: Date; lte?: Date } = {};
      if (range.from) deliveredAt.gte = range.from;
      if (range.to) deliveredAt.lte = range.to;
      where.deliveredAt = deliveredAt;
    }

    const tickets = await prisma.workshopItem.findMany({
      where,
      orderBy: { deliveredAt: "asc" },
      include: {
        inventoryItem: { select: { name: true, section: true, category: true, quantity: true, repairQty: true, lostQty: true } },
        assignedTo: { select: { name: true } },
        createdBy: { select: { name: true } },
        deliveredBy: { select: { name: true } },
        receivedBy: { select: { name: true } },
        logs: { orderBy: { createdAt: "asc" }, include: { user: { select: { name: true } } } },
      },
    });

    const openCount = tickets.filter((t) => !CLOSED.includes(t.status)).length;
    const returnedCount = tickets.filter((t) => t.status === "DEVUELTO_A_BODEGA").length;
    const discardedCount = tickets.filter((t) => t.status === "DESCARTADO").length;
    const totalUnits = tickets.reduce((sum, t) => sum + (t.quantity || 0), 0);
    const statusLabel =
      statusFilter === "ABIERTOS" ? "Solo abiertos" : statusFilter === "CERRADOS" ? "Solo cerrados" : "Todos los estados";

    // Reporte dedicado de repuestos por comprar (lista de compras del taller).
    if (partsOnly) {
      const { doc: pdoc, done: pdone } = createPdf();
      pdfHeader(
        pdoc,
        "Repuestos por comprar",
        `${range.label} · ${nf(tickets.length)} repuesto(s) pendiente(s) de compra`
      );
      kpiRow(pdoc, [
        { label: "Repuestos pendientes", value: nf(tickets.length), color: "#b91c1c" },
        { label: "Equipos en taller", value: nf(totalUnits), color: "#c2410c" },
        { label: "Con repuesto definido", value: nf(tickets.filter((t) => !!t.partName).length), color: "#1e40af" },
        { label: "Por definir", value: nf(tickets.filter((t) => !t.partName).length), color: "#7f1d1d" },
      ]);
      if (tickets.length === 0) {
        pdoc.moveDown(0.4);
        pdoc
          .font("Helvetica")
          .fontSize(10)
          .fillColor("#374151")
          .text("No hay repuestos pendientes de compra en este período.", { width: 532 });
      } else {
        blockTitle(pdoc, "Lista de compras por ítem", "#b91c1c");
        const partRows: Cell[][] = tickets.map((t) => [
          { v: t.partName || "POR DEFINIR", bold: true, color: t.partName ? "#111827" : "#b91c1c" },
          { v: `${t.itemName} · ${t.quantity} u` },
          { v: t.partNotes || "—" },
          { v: [t.issue, t.diagnostic].filter(Boolean).join(" · ") || "—" },
          { v: `${fmtDate(t.deliveredAt)} · ${t.assignedTo?.name || "Sin asignar"}` },
        ]);
        drawTable(
          pdoc,
          [
            { w: 128, t: "Repuesto a comprar" },
            { w: 140, t: "Equipo / ítem" },
            { w: 106, t: "Notas / proveedor / costo" },
            { w: 98, t: "Problema / diagnóstico" },
            { w: 60, t: "Ingreso" },
          ],
          partRows,
          { headColor: "#b91c1c" }
        );
        blockTitle(pdoc, "Detalle de cada ticket", "#1e40af");
        for (const t of tickets) {
          pdoc.x = pdoc.page.margins.left;
          pdoc
            .font("Helvetica")
            .fontSize(8.5)
            .fillColor("#374151")
            .text(
              `• ${t.itemName} (${t.quantity} u) · Repuesto: ${t.partName || "por definir"} · Estado: ${
                STATUS_LABELS[t.status] || t.status
              } · Ingreso: ${fmtDate(t.deliveredAt)} · Técnico: ${t.assignedTo?.name || "Sin asignar"}${
                t.partNotes ? ` · ${t.partNotes}` : ""
              }`,
              { width: 532 }
            );
          pdoc.moveDown(0.25);
        }
      }
      stampFooters(pdoc, `Repuestos por comprar · ${range.shortLabel} · Live Productions GT`);
      pdoc.end();
      const pbuf = await pdone;
      return new NextResponse(pbuf as unknown as BodyInit, {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="reporte-repuestos-${range.slug}.pdf"`,
        },
      });
    }

    const { doc, done } = createPdf();
    pdfHeader(doc, "Reporte de taller", `${range.label} · ${statusLabel} · ${nf(tickets.length)} ticket(s)`);
    kpiRow(doc, [
      { label: "Tickets", value: nf(tickets.length), color: "#1e40af" },
      { label: "Unidades", value: nf(totalUnits), color: "#1e40af" },
      { label: "Abiertos", value: nf(openCount), color: "#c2410c" },
      { label: "Devueltos", value: nf(returnedCount), color: "#047857" },
      { label: "Descartados", value: nf(discardedCount), color: "#b91c1c" },
    ]);

    if (tickets.length === 0) {
      doc.moveDown(0.4);
      doc
        .font("Helvetica")
        .fontSize(10)
        .fillColor("#374151")
        .text("No hay tickets de taller en este período.", { width: 532 });
      stampFooters(doc, "Reporte de taller · Live Productions GT");
      doc.end();
      const buf = await done;
      return new NextResponse(buf as unknown as BodyInit, {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="reporte-taller-${range.slug}.pdf"`,
        },
      });
    }

    const left = doc.page.margins.left;
    const contentW = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const ensure = (needed: number) => {
      if (doc.y + needed > doc.page.height - doc.page.margins.bottom) doc.addPage();
    };

    blockTitle(doc, "Detalle por ítem y bitácora", "#1e40af");

    for (const t of tickets) {
      ensure(110);
      const color = STATUS_COLORS[t.status] || "#374151";
      doc.x = left;
      blockTitle(doc, `${t.itemName} · ${t.quantity} u`, color);

      const line = (label: string, value: string, opts?: { color?: string; bold?: boolean }) => {
        const text = `${label}: ${value}`;
        doc.font("Helvetica").fontSize(8.5);
        const h = doc.heightOfString(text, { width: contentW });
        ensure(h + 3);
        doc.x = left;
        doc
          .font("Helvetica")
          .fontSize(8.5)
          .fillColor(opts?.color || "#374151")
          .text(text, left, doc.y, { width: contentW });
        doc.moveDown(0.15);
      };

      const inv = t.inventoryItem;
      line(
        "Estado",
        `${STATUS_LABELS[t.status] || t.status}${t.returnedQty ? ` · Devuelto ${t.returnedQty}/${t.quantity}` : ""}`,
        { color, bold: true }
      );
      const meta = [
        t.category ? `Categoría: ${t.category}` : "",
        inv?.section ? `Sección: ${inv.section}` : "",
        t.warehouse ? `Bodega: ${t.warehouse}` : "",
        `Ticket: ${t.source || "SISTEMA"}`,
      ]
        .filter(Boolean)
        .join(" · ");
      if (meta) line("Detalle", meta);
      line(
        "Entrega a taller",
        `${fmtDate(t.deliveredAt)} · Técnico: ${t.assignedTo?.name || "Sin asignar"} · Entregó: ${t.deliveredBy?.name || t.createdBy?.name || "—"}`
      );
      if (t.receptionAt || t.receivedBy) {
        line("Última recepción", `${fmtDate(t.receptionAt)} · Recibió: ${t.receivedBy?.name || "—"}`);
      }
      line("Problema reportado", t.issue || "—");
      if (t.diagnostic) line("Diagnóstico", t.diagnostic);
      if (t.needsPart) {
        line(
          "Repuesto",
          `${t.partName || "por definir"} · ${t.partStatus === "COMPRADO" ? "comprado" : "pendiente de compra"}${t.partNotes ? ` · ${t.partNotes}` : ""}`
        );
      }
      if (t.notes) line("Notas", t.notes);
      if (inv) {
        line(
          "Inventario actual del ítem",
          `${inv.quantity} disponible(s) · ${inv.repairQty} en taller · ${inv.lostQty} perdido(s)`
        );
      }

      // Bitácora lineal del ticket.
      const entries =
        t.logs && t.logs.length > 0
          ? t.logs
          : [
              {
                id: "legacy",
                action: "RECEPCION_TALLER",
                comment: `Registro importado. Estatus: ${STATUS_LABELS[t.status] || t.status}`,
                createdAt: t.deliveredAt,
                user: t.deliveredBy || t.createdBy || null,
              },
            ];
      doc.x = left;
      doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#111827").text(`Bitácora (${entries.length})`, left, doc.y, { width: contentW });
      doc.moveDown(0.1);
      for (const log of entries as any[]) {
        const action = ACTION_LABELS[log.action] || log.action;
        const who = log.user?.name ? ` · ${log.user.name}` : "";
        const text = `• ${fmtDateTime(log.createdAt)} · ${action}${who}${log.comment ? `: ${log.comment}` : ""}`;
        doc.font("Helvetica").fontSize(8);
        const h = doc.heightOfString(text, { width: contentW - 8 });
        ensure(h + 3);
        doc.x = left;
        doc
          .font("Helvetica")
          .fontSize(8)
          .fillColor("#4b5563")
          .text(text, left + 8, doc.y, { width: contentW - 8 });
        doc.moveDown(0.1);
      }

      ensure(16);
      doc.x = left;
      doc.moveTo(left, doc.y + 2).lineTo(left + contentW, doc.y + 2).lineWidth(0.5).strokeColor("#e5e7eb").stroke();
      doc.y += 10;
    }

    stampFooters(doc, `Reporte de taller · ${range.shortLabel} · Live Productions GT`);
    doc.end();
    const buf = await done;
    return new NextResponse(buf as unknown as BodyInit, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="reporte-taller-${range.slug}.pdf"`,
      },
    });
  } catch (error) {
    console.error("Error generando reporte de taller:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}
