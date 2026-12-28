import PDFDocument from "pdfkit";
import fs from "fs";
import path from "path";
import { INSPECTION_PHOTO_LABELS } from "@/lib/inspection-360";

function dataUrlToBuffer(dataUrl: string): Buffer | null {
  try {
    if (!dataUrl || typeof dataUrl !== "string" || !dataUrl.startsWith("data:")) return null;
    return Buffer.from(dataUrl.split(",")[1] || "", "base64");
  } catch { return null; }
}

function fmtDateTime(value: any) {
  if (!value) return "-";
  return new Date(value).toLocaleString("es-GT", { timeZone: "America/Guatemala", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

const STATUS_LABEL: Record<string, string> = { OK: "Bien", OBSERVACION: "Observación", CRITICO: "Crítico" };
const STATUS_COLOR: Record<string, string> = { OK: "#15803d", OBSERVACION: "#b45309", CRITICO: "#b91c1c" };
const SEM_COLOR: Record<string, string> = { VERDE: "#15803d", AMARILLO: "#b45309", ROJO: "#b91c1c" };

export async function generateInspection360Pdf(insp: any): Promise<Buffer> {
  const doc = new PDFDocument({ size: "LETTER", margin: 42, autoFirstPage: true, bufferPages: true });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => { doc.on("end", () => resolve(Buffer.concat(chunks))); doc.on("error", reject); });

  const left = doc.page.margins.left;
  const right = doc.page.width - doc.page.margins.right;
  const contentW = right - left;
  const bottomLimit = () => doc.page.height - doc.page.margins.bottom;
  const ensure = (h: number) => { if (doc.y + h > bottomLimit()) doc.addPage(); };

  // Encabezado
  let logo: Buffer | null = null;
  try { const p = path.join(process.cwd(), "public", "logo.png"); if (fs.existsSync(p)) logo = fs.readFileSync(p); } catch {}
  const top = doc.page.margins.top;
  if (logo) { try { doc.image(logo, left, top, { width: 46, height: 46 }); } catch {} }
  const tx = left + 56;
  doc.font("Helvetica-Bold").fontSize(15).fillColor("#1e40af").text("LIVE PRODUCTIONS GT", tx, top);
  doc.font("Helvetica").fontSize(9).fillColor("#444444").text("Inspección 360 · Estado General del Vehículo", tx, top + 18);
  doc.font("Helvetica").fontSize(9).fillColor("#555555").text(`Vehículo: ${insp.plate} - ${insp.vehicleName} · Código: ${insp.code}`, tx, top + 30);
  doc.moveTo(left, top + 54).lineTo(right, top + 54).lineWidth(1).stroke("#1e40af");
  doc.y = top + 62;

  const semColor = SEM_COLOR[insp.semaforo] || "#b91c1c";
  const info: [string, string][] = [
    ["Fecha de inspección", fmtDateTime(insp.createdAt)],
    ["Responsable / piloto", insp.responsibleName || "-"],
    ["Inspector (sistema)", insp.inspector?.name || "-"],
    ["Kilometraje", `${insp.km} km`],
    ["Combustible", insp.fuel || "-"],
    ["Puntaje", `${insp.score}%`],
    ["Semáforo", insp.semaforo],
    ["Críticos", insp.criticos || "Ninguno"],
  ];
  if (insp.observaciones) info.push(["Observaciones", insp.observaciones]);
  if (insp.lat != null || insp.lng != null) info.push(["GPS", `${insp.lat ?? ""}, ${insp.lng ?? ""}`]);
  const labelW = 150;
  for (const [label, value] of info) {
    doc.font("Helvetica").fontSize(9);
    const h = Math.max(13, doc.heightOfString(String(value), { width: contentW - labelW - 6 }) + 3);
    ensure(h);
    const y = doc.y;
    doc.font("Helvetica-Bold").fontSize(9).fillColor("#333333").text(label, left, y, { width: labelW, lineBreak: false });
    if (label === "Semáforo") {
      doc.roundedRect(left + labelW, y - 1, 72, 13, 3).fill(semColor);
      doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#ffffff").text(String(value), left + labelW, y + 1, { width: 72, align: "center", lineBreak: false });
    } else {
      doc.font("Helvetica").fontSize(9).fillColor("#222222").text(String(value), left + labelW, y, { width: contentW - labelW });
    }
    doc.y = y + h;
    doc.moveTo(left, y + h - 1).lineTo(right, y + h - 1).lineWidth(0.4).strokeColor("#e5e7eb").stroke();
  }
  doc.moveDown(0.5);

  // Checklist
  ensure(30);
  doc.font("Helvetica-Bold").fontSize(11.5).fillColor("#1e40af").text("Checklist de inspección", left, doc.y);
  doc.moveTo(left, doc.y + 1).lineTo(right, doc.y + 1).lineWidth(1).stroke("#93c5fd").stroke();
  doc.moveDown(0.5);

  const detail: any[] = Array.isArray(insp.detail) ? insp.detail : [];
  let currentGroup = "";
  for (const item of detail) {
    ensure(20);
    const group = String(item.group || "");
    if (group && group !== currentGroup) {
      currentGroup = group;
      ensure(20);
      doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#334155").text(group.toUpperCase(), left, doc.y, { width: contentW });
      doc.moveDown(0.15);
    }
    const status = String(item.status || "OK");
    const color = STATUS_COLOR[status] || "#374151";
    const label = `• ${item.label}${item.critical ? " (crítico)" : ""}`;
    const note = item.note ? ` — ${item.note}` : "";
    doc.font("Helvetica").fontSize(8.5);
    const h = Math.max(13, doc.heightOfString(label + note, { width: contentW - 92 }) + 2);
    ensure(h);
    const y = doc.y;
    doc.font("Helvetica-Bold").fontSize(8).fillColor(color).text(STATUS_LABEL[status] || status, left, y, { width: 74, lineBreak: false });
    doc.font("Helvetica").fontSize(8.5).fillColor("#1f2937").text(label, left + 78, y, { width: contentW - 78 });
    if (note) {
      doc.font("Helvetica").fontSize(8).fillColor("#6b7280").text(note, left + 86, doc.y, { width: contentW - 86 });
    }
    doc.y = Math.max(doc.y, y + h);
    doc.moveDown(0.1);
  }

  // Fotos
  const photos: string[] = Array.isArray(insp.photos) ? insp.photos : [];
  if (photos.length) {
    ensure(40);
    doc.moveDown(0.4);
    doc.font("Helvetica-Bold").fontSize(11.5).fillColor("#1e40af").text("Fotos de la inspección", left, doc.y);
    doc.moveTo(left, doc.y + 1).lineTo(right, doc.y + 1).lineWidth(1).stroke("#93c5fd").stroke();
    doc.moveDown(0.5);
    const perRow = 3, gap = 10, labelH = 12;
    const cellW = (contentW - gap * (perRow - 1)) / perRow;
    const imgSize = Math.min(cellW, 112);
    const cellH = imgSize + labelH + 6;
    let col = 0, rowY = doc.y;
    for (let i = 0; i < photos.length; i++) {
      if (col === 0 && rowY + cellH > bottomLimit()) { doc.addPage(); rowY = doc.page.margins.top; }
      const x = left + col * (cellW + gap);
      doc.font("Helvetica").fontSize(7).fillColor("#555555").text(INSPECTION_PHOTO_LABELS[i] || `Foto ${i + 1}`, x, rowY, { width: cellW, align: "center", lineBreak: false });
      const buf = dataUrlToBuffer(photos[i]);
      const ix = x + (cellW - imgSize) / 2, iy = rowY + labelH;
      if (buf) { try { doc.image(buf, ix, iy, { fit: [imgSize, imgSize], align: "center", valign: "center" }); } catch { doc.rect(ix, iy, imgSize, imgSize).stroke("#cccccc"); } }
      else doc.rect(ix, iy, imgSize, imgSize).stroke("#cccccc");
      col++;
      if (col >= perRow) { col = 0; rowY += cellH; }
    }
    if (col !== 0) rowY += cellH;
    doc.y = rowY + 6;
  }

  // Firma
  if (insp.signature && dataUrlToBuffer(insp.signature)) {
    ensure(90);
    const y = doc.y;
    doc.font("Helvetica-Bold").fontSize(8).fillColor("#555555").text("Firma del responsable de la inspección", left, y);
    doc.rect(left, y + 11, 230, 60).lineWidth(0.6).stroke("#cbd5e1");
    try { doc.image(dataUrlToBuffer(insp.signature)!, left + 4, y + 14, { fit: [222, 54], align: "center", valign: "center" }); } catch {}
    doc.y = y + 80;
  }

  // Pie
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const bm = doc.page.margins.bottom; doc.page.margins.bottom = 0;
    const y = doc.page.height - 24;
    doc.font("Helvetica").fontSize(7).fillColor("#9ca3af");
    doc.text("Inspección 360 · Generado automáticamente por Live Productions GT", left, y, { width: 340, lineBreak: false });
    doc.text(`Página ${i - range.start + 1} de ${range.count}`, right - 120, y, { width: 120, align: "right", lineBreak: false });
    doc.page.margins.bottom = bm;
  }
  doc.end();
  return done;
}
