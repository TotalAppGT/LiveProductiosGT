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
import { INSPECTION_PHOTO_COUNT, INSPECTION_PHOTO_LABELS } from "@/lib/inspection-360";

const STATUS_LABEL: Record<string, string> = { OK: "Bien", OBSERVACION: "Observación", CRITICO: "Crítico" };
const STATUS_COLOR: Record<string, string> = { OK: FLEET.green, OBSERVACION: FLEET.amber, CRITICO: FLEET.red };
const STATUS_BG: Record<string, string> = { OK: FLEET.greenSoft, OBSERVACION: FLEET.amberSoft, CRITICO: FLEET.redSoft };
const SEM_COLOR: Record<string, string> = { VERDE: FLEET.green, AMARILLO: "#d97706", ROJO: FLEET.red };
const SEM_SOFT: Record<string, string> = { VERDE: FLEET.greenSoft, AMARILLO: FLEET.amberSoft, ROJO: FLEET.redSoft };
const SEM_DOT: Record<string, string> = { VERDE: "●", AMARILLO: "●", ROJO: "●" };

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
    subtitle: "Checklist de 24 puntos · Evidencia fotográfica",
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

  // 3. Fotos (10: 4 lados + 4 esquinas + interior + tablero/KM)
  const photos: string[] = Array.isArray(insp.photos) ? insp.photos : [];
  fleetSection(doc, 3, `Fotos de la inspección (${INSPECTION_PHOTO_COUNT})`);
  fleetPhotos(doc, photos, INSPECTION_PHOTO_LABELS, { perRow: 4, boxH: 80 });
  if (photos.length === 0) {
    doc.font("Helvetica-Oblique").fontSize(8.5).fillColor(FLEET.muted).text("Sin fotos registradas.");
    doc.moveDown(0.5);
  }

  // 4. Firma
  fleetSection(doc, 4, "Firma del responsable", { keepWith: 102 });
  fleetSignatures(doc, [
    {
      title: "Firma del responsable de la inspección",
      name: insp.responsibleName || insp.inspector?.name || "",
      date: fmtGtDateTime(insp.createdAt),
      dataUrl: insp.signature || null,
      pending: insp.signature ? undefined : "Sin firma registrada",
    },
  ]);

  fleetFooters(doc, `Live Productions GT · Control de Flota · Inspección 360${insp.code ? ` · ${insp.code}` : ""}`, "Inspección 360");
  doc.end();
  return done;
}
