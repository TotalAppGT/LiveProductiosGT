import PDFDocument from "pdfkit";
import fs from "fs";
import path from "path";

function bufFromDataUrl(u?: string | null): Buffer | null {
  try { if (!u || !u.startsWith("data:")) return null; return Buffer.from(u.split(",")[1] || "", "base64"); } catch { return null; }
}
function fmt(v: any) {
  if (!v) return "-";
  return new Date(v).toLocaleString("es-GT", { timeZone: "America/Guatemala", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export async function generateLuxuryTripPdf(trip: any): Promise<Buffer> {
  const doc = new PDFDocument({ size: "LETTER", margin: 42, autoBufferPages: true, bufferPages: true } as any);
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => { doc.on("end", () => resolve(Buffer.concat(chunks))); doc.on("error", reject); });
  const left = doc.page.margins.left; const right = doc.page.width - doc.page.margins.right; const contentW = right - left;
  const ensure = (h: number) => { if (doc.y + h > doc.page.height - doc.page.margins.bottom) doc.addPage(); };

  let logo: Buffer | null = null;
  try { const p = path.join(process.cwd(), "public", "logo.png"); if (fs.existsSync(p)) logo = fs.readFileSync(p); } catch {}
  if (logo) { try { doc.image(logo, left, doc.page.margins.top, { width: 44, height: 44 }); } catch {} }
  const tx = left + 54;
  doc.font("Helvetica-Bold").fontSize(15).fillColor("#1e40af").text("LIVE PRODUCTIONS GT", tx, doc.page.margins.top);
  doc.font("Helvetica").fontSize(9).fillColor("#444").text("Luxury VIP · Bitácora de Viaje", tx, doc.page.margins.top + 18);
  doc.font("Helvetica").fontSize(9).fillColor("#555").text(`Viaje: ${trip.code} · ${trip.plate} - ${trip.vehicleName}`, tx, doc.page.margins.top + 30);
  doc.moveTo(left, doc.page.margins.top + 52).lineTo(right, doc.page.margins.top + 52).stroke("#1e40af");
  doc.y = doc.page.margins.top + 60;

  const table = (rows: [string, string][]) => {
    const lw = 150;
    for (const [k, v] of rows) {
      doc.font("Helvetica").fontSize(9);
      const h = Math.max(13, doc.heightOfString(String(v ?? "-"), { width: contentW - lw - 6 }) + 3);
      ensure(h);
      const y = doc.y;
      doc.font("Helvetica-Bold").fontSize(9).fillColor("#333").text(k, left, y, { width: lw, lineBreak: false });
      doc.font("Helvetica").fontSize(9).fillColor("#222").text(String(v ?? "-"), left + lw, y, { width: contentW - lw });
      doc.y = y + h;
      doc.moveTo(left, y + h - 1).lineTo(right, y + h - 1).lineWidth(0.4).strokeColor("#e5e7eb").stroke();
    }
    doc.moveDown(0.5);
  };

  doc.font("Helvetica-Bold").fontSize(11).fillColor("#1e40af").text("Apertura / Salida", left, doc.y);
  doc.moveDown(0.3);
  table([
    ["Cliente", trip.clientName || "-"], ["Pax", String(trip.pax ?? "-")], ["Piloto", trip.pilotName || "-"],
    ["Vehículo", `${trip.plate} - ${trip.vehicleName}`], ["Salida", fmt(trip.startAt)], ["Km salida", `${trip.startKm} km`],
    ["Ruta", trip.route || "-"], ["Inventario", trip.inventoryOut || "-"], ["Limpieza", trip.cleaningOut || "-"],
    ["Combustible", trip.fuelOut || "-"], ["Aceite", trip.oilOut || "-"], ["Agua", trip.waterOut || "-"], ["Llantas", trip.tiresOut || "-"],
    ["Observaciones", trip.obsOut || "-"],
  ]);

  if (Array.isArray(trip.stops) && trip.stops.length) {
    doc.font("Helvetica-Bold").fontSize(11).fillColor("#1e40af").text(`Paradas (${trip.stops.length})`, left, doc.y);
    doc.moveDown(0.3);
    trip.stops.forEach((s: any) => {
      ensure(28);
      doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#111").text(`#${s.num} · ${fmt(s.at)} · ${s.place || "-"}`, left, doc.y, { width: contentW });
      const extra = [s.activity ? `Actividad: ${s.activity}` : "", s.km != null ? `${s.km} km` : "", s.notes || ""].filter(Boolean).join(" · ");
      if (extra) doc.font("Helvetica").fontSize(8).fillColor("#555").text(extra, left + 8, doc.y, { width: contentW - 8 });
      doc.moveDown(0.2);
    });
  }

  if (trip.status === "CERRADO" && trip.endAt) {
    doc.font("Helvetica-Bold").fontSize(11).fillColor("#1e40af").text("Cierre / Retorno", left, doc.y);
    doc.moveDown(0.3);
    table([
      ["Entrada", fmt(trip.endAt)], ["Km entrada", `${trip.endKm} km`], ["Km recorridos", `${trip.kmTotal ?? Math.max(0, Number(trip.endKm || 0) - Number(trip.startKm || 0))} km`],
      ["Inventario", trip.inventoryIn || "-"], ["Limpieza", trip.cleaningIn || "-"], ["Combustible", trip.fuelIn || "-"],
      ["Aceite", trip.oilIn || "-"], ["Agua", trip.waterIn || "-"], ["Llantas", trip.tiresIn || "-"], ["Observaciones", trip.obsIn || "-"],
    ]);
  }

  if (trip.signatureOut && bufFromDataUrl(trip.signatureOut)) {
    ensure(88);
    const y = doc.y;
    doc.font("Helvetica-Bold").fontSize(8).fillColor("#555").text("Firma de apertura / entrega", left, y);
    doc.rect(left, y + 11, 220, 58).stroke("#cbd5e1");
    try { doc.image(bufFromDataUrl(trip.signatureOut)!, left + 4, y + 14, { fit: [212, 52], align: "center", valign: "center" }); } catch {}
    doc.y = y + 78;
  }
  if (trip.signatureIn && bufFromDataUrl(trip.signatureIn)) {
    ensure(88);
    const y = doc.y;
    doc.font("Helvetica-Bold").fontSize(8).fillColor("#555").text("Firma de cierre / recepción del cliente", left, y);
    doc.rect(left, y + 11, 220, 58).stroke("#cbd5e1");
    try { doc.image(bufFromDataUrl(trip.signatureIn)!, left + 4, y + 14, { fit: [212, 52], align: "center", valign: "center" }); } catch {}
    doc.y = y + 78;
  }

  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const bm = doc.page.margins.bottom; doc.page.margins.bottom = 0;
    doc.font("Helvetica").fontSize(7).fillColor("#9ca3af").text("Luxury VIP · Documento generado por Live Productions GT", left, doc.page.height - 24, { width: 340, lineBreak: false });
    doc.page.margins.bottom = bm;
  }
  doc.end();
  return done;
}
