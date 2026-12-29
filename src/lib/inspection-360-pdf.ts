import PDFDocument from "pdfkit";
import {
  FLEET,
  fleetFooters,
  fleetHeader,
  fleetKeyValue,
  fleetNote,
  fleetPhotos,
  fleetSection,
  fleetSignatures,
  fmtGtDateTime,
} from "@/lib/pdf-fleet-layout";
import { INSPECTION_PHOTO_LABELS } from "@/lib/inspection-360";

const STATUS_LABEL: Record<string, string> = { OK: "Bien", OBSERVACION: "Observación", CRITICO: "Crítico" };
const STATUS_COLOR: Record<string, string> = { OK: FLEET.green, OBSERVACION: FLEET.amber, CRITICO: FLEET.red };
const STATUS_BG: Record<string, string> = { OK: FLEET.greenSoft, OBSERVACION: FLEET.amberSoft, CRITICO: FLEET.redSoft };
const SEM_COLOR: Record<string, string> = { VERDE: FLEET.green, AMARILLO: "#d97706", ROJO: FLEET.red };
const SEM_SOFT: Record<string, string> = { VERDE: FLEET.greenSoft, AMARILLO: FLEET.amberSoft, ROJO: FLEET.redSoft };
const UTIL_LABEL: Record<string, string> = {
  APTO: "APTO PARA USO",
  APTO_CON_OBSERVACIONES: "APTO CON OBSERVACIONES",
  NO_APTO: "NO APTO",
};
const UTIL_COLOR: Record<string, string> = { APTO: FLEET.green, APTO_CON_OBSERVACIONES: FLEET.amber, NO_APTO: FLEET.red };
const UTIL_BG: Record<string, string> = { APTO: FLEET.greenSoft, APTO_CON_OBSERVACIONES: FLEET.amberSoft, NO_APTO: FLEET.redSoft };
const RISK_LABEL: Record<string, string> = { BAJO: "RIESGO BAJO", MEDIO: "RIESGO MEDIO", ALTO: "RIESGO ALTO", CRITICO: "RIESGO CRÍTICO" };
const RISK_COLOR: Record<string, string> = { BAJO: FLEET.green, MEDIO: FLEET.amber, ALTO: FLEET.red, CRITICO: "#7f1d1d" };
const RISK_BG: Record<string, string> = { BAJO: FLEET.greenSoft, MEDIO: FLEET.amberSoft, ALTO: FLEET.redSoft, CRITICO: "#fecaca" };
const GRAV_LABEL: Record<string, string> = { LEVE: "Leve", MODERADO: "Moderado", GRAVE: "Grave" };
const GRAV_COLOR: Record<string, string> = { LEVE: FLEET.green, MODERADO: FLEET.amber, GRAVE: FLEET.red };
const GRAV_BG: Record<string, string> = { LEVE: FLEET.greenSoft, MODERADO: FLEET.amberSoft, GRAVE: FLEET.redSoft };

export async function generateInspection360Pdf(insp: any): Promise<Buffer> {
  const doc = new PDFDocument({ size: "LETTER", margin: 40, autoFirstPage: true, bufferPages: true });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => { doc.on("end", () => resolve(Buffer.concat(chunks))); doc.on("error", reject); });

  const left = doc.page.margins.left;
  const totalW = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const bottom = () => doc.page.height - doc.page.margins.bottom;
  const ensure = (h: number) => { if (doc.y + h > bottom()) doc.addPage(); };
  const sem = String(insp.semaforo || "ROJO").toUpperCase();
  const semColor = SEM_COLOR[sem] || FLEET.red;

  fleetHeader(doc, {
    title: "Inspección 360 · Estado General del Vehículo",
    subtitle: "Checklist de 24 puntos · Fotos ilimitadas con observaciones · Análisis IA",
    code: insp.code || "SIN CÓDIGO",
    rightTitle: "Código de inspección",
    badgeText: `SEMÁFORO ${sem}`,
    badgeColor: semColor,
  });

  // KPIs
  const kpis = [
    { label: "PUNTAJE", value: `${insp.score ?? 0}%`, color: semColor, bg: SEM_SOFT[sem] || FLEET.graySoft },
    { label: "SEMÁFORO", value: sem, color: semColor, bg: SEM_SOFT[sem] || FLEET.graySoft },
    { label: "CRÍTICOS", value: insp.criticos ? "Con críticos" : "Ninguno", color: insp.criticos ? FLEET.red : FLEET.green, bg: insp.criticos ? FLEET.redSoft : FLEET.greenSoft },
    { label: "OBSERVACIONES", value: `${Array.isArray(insp.detail) ? insp.detail.filter((d: any) => d.status === "OBSERVACION").length : 0}`, color: FLEET.amber, bg: FLEET.amberSoft },
  ];
  const gap = 10;
  const kw = (totalW - gap * 3) / 4;
  const ky = doc.y;
  kpis.forEach((k, i) => {
    const x = left + i * (kw + gap);
    doc.roundedRect(x, ky, kw, 46, 6).fill(k.bg).lineWidth(0.6).strokeColor(FLEET.border).stroke();
    doc.roundedRect(x, ky, kw, 4, 2).fill(k.color);
    doc.font("Helvetica-Bold").fontSize(6.8).fillColor(FLEET.muted).text(k.label, x + 9, ky + 11, { width: kw - 18, lineBreak: false });
    doc.font("Helvetica-Bold").fontSize(13.5).fillColor(k.color).text(k.value, x + 9, ky + 22, { width: kw - 18, lineBreak: false });
  });
  doc.y = ky + 46 + 12;

  // 1. Datos generales
  fleetSection(doc, 1, "Datos generales");
  const info: [string, string][] = [
    ["Vehículo / Placa", `${insp.vehicleName || "—"} · ${insp.plate || "—"}`],
    ["Responsable / piloto", insp.responsibleName || "—"],
    ["Inspector", insp.inspector?.name || "—"],
    ["Fecha de inspección", fmtGtDateTime(insp.createdAt)],
    ["Kilometraje", `${insp.km ?? "—"} km`],
    ["Combustible", insp.fuel || "—"],
  ];
  if (insp.lat != null || insp.lng != null) info.push(["GPS", `${insp.lat ?? ""}, ${insp.lng ?? ""}`]);
  info.push(["Puntos críticos", insp.criticos || "Ninguno"]);
  fleetKeyValue(doc, info, { columns: 2, labelW: 108 });
  if (insp.observaciones) {
    fleetNote(doc, insp.observaciones, { title: "Observaciones generales", bg: sem === "ROJO" ? FLEET.redSoft : sem === "AMARILLO" ? FLEET.amberSoft : FLEET.greenSoft, border: semColor, color: FLEET.slate });
  }

  // 2. Checklist
  fleetSection(doc, 2, "Checklist de inspección (24 puntos)");
  const detail: any[] = Array.isArray(insp.detail) ? insp.detail : [];
  const colStatus = 78;
  const colNote = 190;
  const colPoint = totalW - colStatus - colNote;
  const pad = 7;

  const drawTableHead = () => {
    ensure(30);
    const y = doc.y;
    doc.roundedRect(left, y, totalW, 18, 3).fill(FLEET.primary);
    doc.font("Helvetica-Bold").fontSize(7.5).fillColor("#ffffff");
    doc.text("ESTADO", left + 6, y + 5.5, { width: colStatus - 10, lineBreak: false });
    doc.text("PUNTO DE INSPECCIÓN", left + colStatus + 6, y + 5.5, { width: colPoint - 10, lineBreak: false });
    doc.text("OBSERVACIÓN / NOTA", left + colStatus + colPoint + 6, y + 5.5, { width: colNote - 10, lineBreak: false });
    doc.y = y + 18;
  };
  drawTableHead();

  let currentGroup = "";
  let alt = false;
  for (const item of detail) {
    const group = String(item.group || "");
    if (group && group !== currentGroup) {
      currentGroup = group;
      ensure(36);
      const y = doc.y;
      doc.rect(left, y, totalW, 16).fill("#e8f0fe");
      doc.rect(left, y, 3, 16).fill(FLEET.blue);
      doc.font("Helvetica-Bold").fontSize(8).fillColor(FLEET.primary).text(group.toUpperCase(), left + 9, y + 4.5, { width: totalW - 18, lineBreak: false });
      doc.y = y + 16;
      alt = false;
    }
    const status = String(item.status || "OK");
    const note = item.note ? String(item.note) : "—";
    const label = `${item.label}${item.critical ? "  (crítico)" : ""}`;
    doc.font("Helvetica").fontSize(8.3);
    const hPoint = doc.heightOfString(label, { width: colPoint - pad * 2 });
    doc.font("Helvetica").fontSize(7.8);
    const hNote = doc.heightOfString(note, { width: colNote - pad * 2 });
    const rowH = Math.max(19, Math.max(hPoint, hNote) + 9);
    if (doc.y + rowH > bottom()) { doc.addPage(); drawTableHead(); alt = false; }
    const y = doc.y;
    if (alt) doc.rect(left, y, totalW, rowH).fill("#f8fafc");
    doc.moveTo(left, y + rowH).lineTo(left + totalW, y + rowH).lineWidth(0.4).strokeColor(FLEET.border).stroke();
    // Estado pill
    const bc = STATUS_BG[status] || FLEET.graySoft;
    const tc = STATUS_COLOR[status] || FLEET.slate;
    doc.roundedRect(left + 5, y + (rowH - 14) / 2, colStatus - 10, 14, 7).fill(bc);
    doc.font("Helvetica-Bold").fontSize(7).fillColor(tc).text(STATUS_LABEL[status] || status, left + 5, y + (rowH - 14) / 2 + 3.5, { width: colStatus - 10, align: "center", lineBreak: false });
    // Punto
    doc.font("Helvetica-Bold").fontSize(8.2).fillColor(FLEET.dark).text(label, left + colStatus + pad, y + 5, { width: colPoint - pad * 2 });
    // Nota
    doc.font("Helvetica").fontSize(7.8).fillColor(status === "OK" ? "#94a3b8" : FLEET.slate).text(note, left + colStatus + colPoint + pad, y + 5.5, { width: colNote - pad * 2 });
    doc.y = y + rowH;
    alt = !alt;
  }
  // Bordes verticales de la tabla
  doc.moveTo(left, doc.y - 0.1).lineTo(left + totalW, doc.y - 0.1).lineWidth(0.5).strokeColor(FLEET.border).stroke();
  doc.moveDown(0.8);

  // 3. Fotos (10 base + adicionales ilimitadas, cada una con comentario opcional)
  const photosRaw: string[] = Array.isArray(insp.photos) ? insp.photos : [];
  const detailsRaw: any[] = Array.isArray(insp.photoDetails) ? insp.photoDetails.filter((p: any) => p && p.url) : [];
  const photoUrls: string[] = detailsRaw.length ? detailsRaw.map((p) => String(p.url)) : photosRaw;
  const photoLabels: string[] = detailsRaw.length
    ? detailsRaw.map((p, idx) => String(p.label || (idx < INSPECTION_PHOTO_LABELS.length ? INSPECTION_PHOTO_LABELS[idx] : `Adicional ${idx + 1 - INSPECTION_PHOTO_LABELS.length}`)))
    : photosRaw.map((_, idx) => (idx < INSPECTION_PHOTO_LABELS.length ? INSPECTION_PHOTO_LABELS[idx] : `Adicional ${idx + 1 - INSPECTION_PHOTO_LABELS.length}`));
  const photoNotes: string[] = detailsRaw.length ? detailsRaw.map((p) => String(p.note || "").trim()) : [];
  fleetSection(doc, 3, `Fotos de la inspección (${photoUrls.length})`);
  fleetPhotos(doc, photoUrls, photoLabels, { perRow: 4, boxH: 80, notes: photoNotes });
  if (photoUrls.length === 0) {
    doc.font("Helvetica-Oblique").fontSize(8.5).fillColor(FLEET.muted).text("Sin fotos registradas.");
    doc.moveDown(0.5);
  }

  // 4. Análisis con IA
  const ai: any = insp.aiAnalysis && typeof insp.aiAnalysis === "object" && insp.aiAnalysis.disponible !== false ? insp.aiAnalysis : null;
  fleetSection(doc, 4, "Análisis con IA · Daños, riesgo y utilidad del vehículo", { keepWith: 150 });
  if (!ai) {
    fleetNote(doc, "El análisis con IA no estuvo disponible al momento de generar esta inspección. El reporte incluye el checklist completo, las fotografías con sus comentarios, la firma y el semáforo de riesgo.", {
      title: "Análisis IA no disponible",
      bg: FLEET.amberSoft,
      border: "#fcd34d",
      color: FLEET.amber,
    });
  } else {
    const utilKey = ["APTO", "APTO_CON_OBSERVACIONES", "NO_APTO"].includes(String(ai.utilidad)) ? String(ai.utilidad) : "APTO_CON_OBSERVACIONES";
    const riskKey = ["BAJO", "MEDIO", "ALTO", "CRITICO"].includes(String(ai.riesgo)) ? String(ai.riesgo) : "MEDIO";
    // Tarjetas de utilidad y riesgo
    const cardGap = 12;
    const cardW = (totalW - cardGap) / 2;
    ensure(58);
    const cy = doc.y;
    [
      { label: "UTILIDAD DEL VEHÍCULO", value: UTIL_LABEL[utilKey], color: UTIL_COLOR[utilKey], bg: UTIL_BG[utilKey] },
      { label: "NIVEL DE RIESGO", value: RISK_LABEL[riskKey], color: RISK_COLOR[riskKey], bg: RISK_BG[riskKey] },
    ].forEach((c, idx) => {
      const x = left + idx * (cardW + cardGap);
      doc.roundedRect(x, cy, cardW, 44, 6).fill(c.bg).lineWidth(0.6).strokeColor(FLEET.border).stroke();
      doc.roundedRect(x, cy, 4, 44, 2).fill(c.color);
      doc.font("Helvetica-Bold").fontSize(6.8).fillColor(FLEET.muted).text(c.label, x + 12, cy + 9, { width: cardW - 20, lineBreak: false });
      doc.font("Helvetica-Bold").fontSize(11.5).fillColor(c.color).text(c.value, x + 12, cy + 21, { width: cardW - 20, lineBreak: false });
    });
    doc.y = cy + 44 + 10;

    if (ai.resumen) {
      fleetNote(doc, String(ai.resumen), {
        title: "Resumen del análisis",
        bg: riskKey === "BAJO" ? FLEET.greenSoft : riskKey === "MEDIO" ? FLEET.amberSoft : FLEET.redSoft,
        border: riskKey === "BAJO" ? "#86efac" : riskKey === "MEDIO" ? "#fcd34d" : "#fecaca",
        color: FLEET.slate,
      });
    }

    const findings: any[] = Array.isArray(ai.hallazgos) ? ai.hallazgos : [];
    if (findings.length > 0) {
      const cols = [
        { w: 152, t: "ZONA / FOTO" },
        { w: 58, t: "TIPO" },
        { w: 78, t: "TAMAÑO APROX." },
        { w: 56, t: "GRAVEDAD" },
        { w: totalW - 152 - 58 - 78 - 56, t: "RECOMENDACIÓN" },
      ];
      const head = () => {
        ensure(34);
        const y = doc.y;
        doc.rect(left, y, totalW, 17).fill(FLEET.primary);
        doc.font("Helvetica-Bold").fontSize(6.9).fillColor("#ffffff");
        let hx = left;
        cols.forEach((c) => { doc.text(c.t, hx + 5, y + 5.2, { width: c.w - 10, lineBreak: false }); hx += c.w; });
        doc.y = y + 17;
      };
      doc.font("Helvetica-Bold").fontSize(8.5).fillColor(FLEET.primary).text(`Hallazgos detectados (${findings.length})`, left, doc.y, { width: totalW });
      doc.y += 12;
      head();
      let alt = false;
      for (const h of findings) {
        const zona = String(h.zona || "General");
        const foto = h.foto ? String(h.foto) : "";
        const tipo = String(h.tipo || "OTRO");
        const tamano = String(h.tamanoAprox || "no estimable");
        const gravRaw = String(h.gravedad || "LEVE").toUpperCase();
        const grav = ["LEVE", "MODERADO", "GRAVE"].includes(gravRaw) ? gravRaw : "LEVE";
        const rec = String(h.recomendacion || "—");
        doc.font("Helvetica").fontSize(7.5);
        const hZona = doc.heightOfString(zona, { width: cols[0].w - 10 }) + (foto ? 9 : 0);
        const hTipo = doc.heightOfString(tipo, { width: cols[1].w - 10 });
        const hTam = doc.heightOfString(tamano, { width: cols[2].w - 10 });
        const hRec = doc.heightOfString(rec, { width: cols[4].w - 10 });
        const rowH = Math.max(20, Math.max(hZona, hTipo, hTam, hRec) + 9);
        if (doc.y + rowH > bottom()) { doc.addPage(); head(); alt = false; }
        const y = doc.y;
        if (alt) doc.rect(left, y, totalW, rowH).fill("#f8fafc");
        let x = left;
        // Zona / foto
        doc.font("Helvetica-Bold").fontSize(7.6).fillColor(FLEET.dark).text(zona, x + 5, y + 4.5, { width: cols[0].w - 10 });
        if (foto) doc.font("Helvetica-Oblique").fontSize(6.4).fillColor(FLEET.muted).text(foto, x + 5, y + rowH - 10.5, { width: cols[0].w - 10, lineBreak: false });
        x += cols[0].w;
        // Tipo
        doc.font("Helvetica-Bold").fontSize(7.2).fillColor(FLEET.slate).text(tipo, x + 5, y + 5, { width: cols[1].w - 10 });
        x += cols[1].w;
        // Tamaño
        doc.font("Helvetica").fontSize(7.4).fillColor(FLEET.dark).text(tamano, x + 5, y + 5, { width: cols[2].w - 10 });
        x += cols[2].w;
        // Gravedad pill
        const pillW = cols[3].w - 10;
        doc.roundedRect(x + 5, y + (rowH - 14) / 2, pillW, 14, 7).fill(GRAV_BG[grav]);
        doc.font("Helvetica-Bold").fontSize(6.5).fillColor(GRAV_COLOR[grav]).text(GRAV_LABEL[grav], x + 5, y + (rowH - 14) / 2 + 3.7, { width: pillW, align: "center", lineBreak: false });
        x += cols[3].w;
        // Recomendación
        doc.font("Helvetica").fontSize(7.3).fillColor(FLEET.slate).text(rec, x + 5, y + 5, { width: cols[4].w - 10 });
        doc.moveTo(left, y + rowH).lineTo(left + totalW, y + rowH).lineWidth(0.4).strokeColor(FLEET.border).stroke();
        doc.y = y + rowH;
        alt = !alt;
      }
      doc.moveDown(0.7);
    } else {
      paraLine("Sin hallazgos de daños relevantes detectados por la IA.");
    }

    const recs: string[] = Array.isArray(ai.recomendaciones) ? ai.recomendaciones.filter(Boolean) : [];
    if (recs.length > 0) {
      ensure(28);
      doc.font("Helvetica-Bold").fontSize(8.5).fillColor(FLEET.primary).text("Recomendaciones", left, doc.y, { width: totalW });
      doc.y += 12;
      for (const r of recs) {
        doc.font("Helvetica").fontSize(8);
        const h = doc.heightOfString(String(r), { width: totalW - 14, lineGap: 1.4 });
        ensure(h + 5);
        const y = doc.y;
        doc.circle(left + 3, y + 3.7, 1.5).fill(FLEET.blue);
        doc.font("Helvetica").fontSize(8).fillColor(FLEET.dark).text(String(r), left + 12, y, { width: totalW - 14, lineGap: 1.4 });
        doc.y = y + h + 3;
      }
      doc.y += 4;
    }

    if (ai.justificacion) {
      fleetNote(doc, String(ai.justificacion), { title: "Justificación de utilidad y riesgo", bg: FLEET.soft, border: "#bfdbfe", color: FLEET.slate });
    }
    const meta = `Análisis generado con IA (${ai.fuente === "vision" ? "visión por fotos" : "solo texto"})${ai.modelo ? ` · ${ai.modelo}` : ""}. ${ai.limitaciones || "Los tamaños son una estimación visual referencial; verificar físicamente."}`;
    doc.font("Helvetica-Oblique").fontSize(6.9).fillColor(FLEET.muted).text(meta, left, doc.y, { width: totalW, lineGap: 1.2 });
    doc.y += 12;
  }

  // 5. Firma
  fleetSection(doc, 5, "Firma del responsable", { keepWith: 102 });
  fleetSignatures(doc, [
    {
      title: "Firma del responsable de la inspección",
      name: insp.responsibleName || insp.inspector?.name || "",
      date: fmtGtDateTime(insp.createdAt),
      dataUrl: insp.signature || null,
      pending: insp.signature ? undefined : "Sin firma registrada",
    },
  ]);

  function paraLine(text: string) {
    doc.font("Helvetica").fontSize(8);
    const h = doc.heightOfString(text, { width: totalW, lineGap: 1.4 });
    ensure(h + 6);
    doc.fillColor(FLEET.slate).text(text, left, doc.y, { width: totalW, lineGap: 1.4 });
    doc.y += h + 4;
  }

  fleetFooters(doc, `Live Productions GT · Control de Flota · Inspección 360${insp.code ? ` · ${insp.code}` : ""}`, "Inspección 360");
  doc.end();
  return done;
}
