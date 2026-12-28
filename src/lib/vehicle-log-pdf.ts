import PDFDocument from "pdfkit";
import fs from "fs";
import path from "path";

function dataUrlToBuffer(dataUrl: string): Buffer | null {
  try {
    if (!dataUrl || typeof dataUrl !== "string" || !dataUrl.startsWith("data:")) return null;
    const base64 = dataUrl.split(",")[1];
    if (!base64) return null;
    return Buffer.from(base64, "base64");
  } catch {
    return null;
  }
}

function getLogoBuffer(): Buffer | null {
  try {
    const logoPath = path.join(process.cwd(), "public", "logo.png");
    if (fs.existsSync(logoPath)) return fs.readFileSync(logoPath);
    return null;
  } catch {
    return null;
  }
}

const START_LABELS = ["Frontal", "Trasera", "Lateral izq", "Lateral der", "Tablero/KM", "Interior"];
const END_LABELS = ["Frontal", "Trasera", "Lateral izq", "Lateral der", "Tablero/KM", "Interior"];
const FUEL_LABELS = ["Tablero antes", "Bomba/Gasolinera", "Factura", "Tablero después"];

function fmtDateTime(value: any) {
  if (!value) return "-";
  return new Date(value).toLocaleString("es-GT", { timeZone: "America/Guatemala", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export async function generateVehicleLogPdf(log: any): Promise<Buffer> {
  const doc = new PDFDocument({ size: "LETTER", margin: 42, autoFirstPage: true, bufferPages: true });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const safeArray = (arr: any): string[] => (Array.isArray(arr) ? arr : []);
  const pageW = doc.page.width;
  const left = doc.page.margins.left;
  const right = pageW - doc.page.margins.right;
  const contentW = right - left;
  const bottomLimit = () => doc.page.height - doc.page.margins.bottom;

  const ensure = (h: number) => {
    if (doc.y + h > bottomLimit()) doc.addPage();
  };

  const drawInfoTable = (rows: [string, string][]) => {
    const labelW = 150;
    for (const [label, value] of rows) {
      doc.font("Helvetica").fontSize(9);
      const text = String(value ?? "-");
      const h = Math.max(13, doc.heightOfString(text, { width: contentW - labelW - 6 }) + 3);
      ensure(h);
      const y = doc.y;
      doc.font("Helvetica-Bold").fontSize(9).fillColor("#333333").text(label, left, y, { width: labelW, lineBreak: false });
      doc.font("Helvetica").fontSize(9).fillColor("#222222").text(text, left + labelW, y, { width: contentW - labelW });
      doc.y = y + h;
      doc.moveTo(left, y + h - 1).lineTo(right, y + h - 1).lineWidth(0.4).strokeColor("#e5e7eb").stroke();
    }
    doc.moveDown(0.5);
  };

  const drawSectionTitle = (title: string) => {
    ensure(40);
    doc.moveDown(0.4);
    doc.font("Helvetica-Bold").fontSize(11.5).fillColor("#1e40af").text(title, left, doc.y);
    doc.moveTo(left, doc.y + 1).lineTo(right, doc.y + 1).lineWidth(1).strokeColor("#93c5fd").stroke();
    doc.moveDown(0.5);
  };

  const drawPhotoGrid = (photos: string[], labels: string[], perRow = 3) => {
    const gap = 10;
    const labelH = 12;
    const cellW = (contentW - gap * (perRow - 1)) / perRow;
    const imgSize = Math.min(cellW, 112);
    const cellH = imgSize + labelH + 6;
    let col = 0;
    let rowY = doc.y;
    for (let i = 0; i < photos.length; i++) {
      if (col === 0) {
        if (rowY + cellH > bottomLimit()) {
          doc.addPage();
          rowY = doc.page.margins.top;
        }
      }
      const x = left + col * (cellW + gap);
      const label = labels[i] || "Foto";
      doc.font("Helvetica").fontSize(7).fillColor("#555555").text(label, x, rowY, { width: cellW, align: "center", lineBreak: false });
      const buf = dataUrlToBuffer(photos[i]);
      const imgX = x + (cellW - imgSize) / 2;
      const imgY = rowY + labelH;
      if (buf) {
        try {
          doc.image(buf, imgX, imgY, { fit: [imgSize, imgSize], align: "center", valign: "center" });
        } catch {
          doc.rect(imgX, imgY, imgSize, imgSize).lineWidth(0.5).stroke("#cccccc");
        }
      } else {
        doc.rect(imgX, imgY, imgSize, imgSize).lineWidth(0.5).stroke("#cccccc");
      }
      col++;
      if (col >= perRow) {
        col = 0;
        rowY += cellH;
      }
    }
    if (col !== 0) rowY += cellH;
    doc.y = rowY + 6;
  };

  const drawSignature = (title: string, dataUrl?: string | null) => {
    ensure(92);
    const y = doc.y;
    const boxW = 230;
    const boxH = 62;
    doc.font("Helvetica-Bold").fontSize(8).fillColor("#555555").text(title, left, y, { width: boxW });
    doc.rect(left, y + 11, boxW, boxH).lineWidth(0.6).stroke("#cbd5e1");
    const buf = dataUrlToBuffer(dataUrl || "");
    if (buf) {
      try { doc.image(buf, left + 4, y + 14, { fit: [boxW - 8, boxH - 6], align: "center", valign: "center" }); } catch {}
    } else {
      doc.font("Helvetica").fontSize(7).fillColor("#9ca3af").text("Sin firma", left, y + 38, { width: boxW, align: "center" });
    }
    doc.y = y + 11 + boxH + 10;
  };

  // ---------- Encabezado ----------
  const logo = getLogoBuffer();
  const headerTop = doc.page.margins.top;
  if (logo) {
    try { doc.image(logo, left, headerTop, { width: 46, height: 46 }); } catch {}
  }
  const textX = left + 56;
  doc.font("Helvetica-Bold").fontSize(15).fillColor("#1e40af").text("LIVE PRODUCTIONS GT", textX, headerTop);
  doc.font("Helvetica").fontSize(9).fillColor("#444444").text("Bitácora de Uso de Vehículo · Responsiva Digital", textX, headerTop + 18);
  doc.font("Helvetica").fontSize(9).fillColor("#555555").text(`Vehículo: ${log.plate} - ${log.vehicleType}${log.tripCode ? ` · Código: ${log.tripCode}` : ""}`, textX, headerTop + 30);
  doc.moveTo(left, headerTop + 54).lineTo(right, headerTop + 54).lineWidth(1).stroke("#1e40af");
  doc.y = headerTop + 62;
  doc.font("Helvetica").fontSize(9).fillColor("#333333").text(
    `Responsable: ${log.responsibleName || log.driver?.name || "-"}    ·    Registró en sistema: ${log.driver?.name || "-"}    ·    Generado: ${fmtDateTime(new Date())}`
  );
  doc.moveDown(0.5);

  // ---------- 1. Salida ----------
  drawSectionTitle("1. SALIDA DEL VEHÍCULO");
  const salida: [string, string][] = [
    ["Fecha de salida", fmtDateTime(log.startAt)],
    ["Responsable / piloto", log.responsibleName || log.driver?.name || "-"],
    ["Destino", log.destination || "-"],
    ["Kilometraje inicial", `${log.startKm} km`],
    ["Combustible", log.startFuel || "-"],
    ["Nivel de agua", log.startWater || "-"],
    ["Nivel de aceite", log.startOil || "-"],
    ["Estado de llantas", log.startTires || "-"],
  ];
  if (log.startComment) salida.push(["Observaciones", log.startComment]);
  if (log.startLat != null || log.startLng != null) salida.push(["GPS salida", `${log.startLat ?? ""}, ${log.startLng ?? ""}`]);
  drawInfoTable(salida);
  drawPhotoGrid(safeArray(log.startPhotos), START_LABELS, 3);
  drawSignature("Firma de quien recibe el vehículo (salida)", log.startSignature);

  // ---------- 2. Combustible ----------
  const fuelEntries = Array.isArray(log.fuelEntries) ? log.fuelEntries : [];
  if (fuelEntries.length > 0) {
    drawSectionTitle(`2. CARGAS DE COMBUSTIBLE (${fuelEntries.length})`);
    fuelEntries.forEach((f: any, idx: number) => {
      ensure(40);
      const rows: [string, string][] = [
        ["Carga #", String(idx + 1)],
        ["Fecha", fmtDateTime(f.createdAt)],
      ];
      if (f.kmBefore != null) rows.push(["Km antes", `${f.kmBefore} km`]);
      if (f.kmAfter != null) rows.push(["Km después", `${f.kmAfter} km`]);
      if (f.amount) rows.push(["Monto", `Q${f.amount}`]);
      drawInfoTable(rows);
      if (safeArray(f.photos).length) drawPhotoGrid(safeArray(f.photos), FUEL_LABELS, 4);
    });
  }

  // ---------- 3. Retorno ----------
  if (log.status === "FINALIZADO" && log.endAt) {
    drawSectionTitle("3. ENTRADA / RETORNO DEL VEHÍCULO");
    const retorno: [string, string][] = [
      ["Fecha de retorno", fmtDateTime(log.endAt)],
      ["Kilometraje final", `${log.endKm} km`],
      ["Recorrido total", `${Math.max(0, Number(log.endKm || 0) - Number(log.startKm || 0))} km`],
      ["Combustible", log.endFuel || "-"],
      ["Nivel de agua", log.endWater || "-"],
      ["Nivel de aceite", log.endOil || "-"],
      ["Estado de llantas", log.endTires || "-"],
    ];
    if (log.endComment) retorno.push(["Observaciones", log.endComment]);
    if (log.endLat != null || log.endLng != null) retorno.push(["GPS retorno", `${log.endLat ?? ""}, ${log.endLng ?? ""}`]);
    drawInfoTable(retorno);
    drawPhotoGrid(safeArray(log.endPhotos), END_LABELS, 3);
    drawSignature("Firma de quien entrega el vehículo (regreso)", log.endSignature);
  }

  // Pie de página con numeración
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const bm = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const y = doc.page.height - 24;
    doc.font("Helvetica").fontSize(7).fillColor("#9ca3af");
    doc.text("Documento generado automáticamente por el sistema · Live Productions GT", left, y, { width: 320, lineBreak: false });
    doc.text(`Página ${i - range.start + 1} de ${range.count}`, right - 120, y, { width: 120, align: "right", lineBreak: false });
    doc.page.margins.bottom = bm;
  }

  doc.end();
  return done;
}
