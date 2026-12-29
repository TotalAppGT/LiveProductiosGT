import fs from "fs";
import path from "path";

// Estilo visual compartido para los PDF de Control de Flota (bitácora, inspección 360, Luxury VIP).
export const FLEET = {
  primary: "#1e3a8a",
  blue: "#2563eb",
  soft: "#eef4ff",
  border: "#dbe3ef",
  dark: "#0f172a",
  slate: "#334155",
  muted: "#64748b",
  green: "#15803d",
  greenSoft: "#dcfce7",
  amber: "#b45309",
  amberSoft: "#fef3c7",
  red: "#b91c1c",
  redSoft: "#fee2e2",
  graySoft: "#f8fafc",
};

export function dataUrlToBuffer(dataUrl?: string | null): Buffer | null {
  try {
    if (!dataUrl || typeof dataUrl !== "string" || !dataUrl.startsWith("data:")) return null;
    const b64 = dataUrl.split(",")[1];
    if (!b64) return null;
    return Buffer.from(b64, "base64");
  } catch { return null; }
}

export function logoBuffer(): Buffer | null {
  try {
    const p = path.join(process.cwd(), "public", "logo.png");
    if (fs.existsSync(p)) return fs.readFileSync(p);
  } catch {}
  return null;
}

export function fleetHeader(
  doc: any,
  opts: {
    title: string;
    subtitle?: string;
    code?: string | null;
    rightTitle?: string;
    rightSub?: string;
    badgeText?: string;
    badgeColor?: string;
    statusText?: string;
    statusColor?: string;
  }
) {
  const left = doc.page.margins.left;
  const right = doc.page.width - doc.page.margins.right;
  const totalW = right - left;
  const y0 = doc.page.margins.top - 4;
  const h = 68;
  const grad = doc.linearGradient(left, y0, right, y0 + h);
  grad.stop(0, "#0f2557").stop(0.6, "#1e3a8a").stop(1, "#2563eb");
  doc.roundedRect(left, y0, totalW, h, 8).fill(grad);

  // Logo en recuadro blanco
  doc.roundedRect(left + 10, y0 + 10, 46, 46, 8).fill("#ffffff");
  const logo = logoBuffer();
  if (logo) {
    try { doc.image(logo, left + 14, y0 + 14, { fit: [38, 38], align: "center", valign: "center" }); } catch {}
  }

  doc.font("Helvetica-Bold").fontSize(15).fillColor("#ffffff").text("LIVE PRODUCTIONS GT", left + 66, y0 + 12, { lineBreak: false });
  doc.font("Helvetica-Bold").fontSize(10).fillColor("#bfdbfe").text(opts.title, left + 66, y0 + 31, { lineBreak: false });
  if (opts.subtitle) {
    doc.font("Helvetica").fontSize(8).fillColor("#dbeafe").text(opts.subtitle, left + 66, y0 + 45, { width: totalW - 240, lineBreak: false });
  }

  // Lado derecho: código + estado / fecha
  const rightX = right - 200;
  const rightW = 190;
  doc.font("Helvetica").fontSize(7.5).fillColor("#bfdbfe").text(opts.rightTitle || "Código", rightX, y0 + 9, { width: rightW, align: "right", lineBreak: false });
  doc.font("Helvetica-Bold").fontSize(10).fillColor("#ffffff").text(opts.code || "—", rightX, y0 + 20, { width: rightW, align: "right", lineBreak: false });
  if (opts.statusText) {
    const bw = 112;
    const bx = right - bw - 10;
    const by = y0 + 38;
    doc.roundedRect(bx, by, bw, 16, 8).fill(opts.statusColor || "#f59e0b");
    doc.font("Helvetica-Bold").fontSize(7.5).fillColor("#ffffff").text(opts.statusText.toUpperCase(), bx, by + 4, { width: bw, align: "center", lineBreak: false });
  } else if (opts.rightSub) {
    doc.font("Helvetica").fontSize(7.5).fillColor("#dbeafe").text(opts.rightSub, rightX, y0 + 42, { width: rightW, align: "right", lineBreak: false });
  } else if (opts.badgeText) {
    const bw = Math.min(140, opts.badgeText.length * 5.6 + 18);
    const bx = right - bw - 10;
    const by = y0 + 38;
    doc.roundedRect(bx, by, bw, 16, 8).fill(opts.badgeColor || "#2563eb");
    doc.font("Helvetica-Bold").fontSize(7.5).fillColor("#ffffff").text(opts.badgeText, bx, by + 4, { width: bw, align: "center", lineBreak: false });
  }
  doc.y = y0 + h + 12;
}

export function fleetSection(
  doc: any,
  num: string | number,
  title: string,
  opts?: { color?: string; keepWith?: number }
) {
  const color = opts?.color || FLEET.primary;
  const left = doc.page.margins.left;
  const totalW = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const bottom = doc.page.height - doc.page.margins.bottom;
  // Evita dejar el título de la sección solo al final de la página.
  if (doc.y + 29 + (opts?.keepWith || 0) > bottom) doc.addPage();
  const y = doc.y;
  doc.roundedRect(left, y, totalW, 22, 4).fill("#eef4ff");
  doc.rect(left, y + 3, 4, 16).fill(color);
  doc.circle(left + 18, y + 11, 8).fill(color);
  doc.font("Helvetica-Bold").fontSize(8).fillColor("#ffffff").text(String(num), left + 10, y + 8, { width: 16, align: "center", lineBreak: false });
  doc.font("Helvetica-Bold").fontSize(10).fillColor(color).text(title.toUpperCase(), left + 32, y + 6.5, { lineBreak: false });
  doc.y = y + 29;
}

export function fleetKeyValue(
  doc: any,
  rows: [string, string][],
  opts?: { labelW?: number; labelColor?: string; columns?: 1 | 2 }
) {
  const left = doc.page.margins.left;
  const totalW = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const bottom = doc.page.height - doc.page.margins.bottom;
  const labelW = opts?.labelW || 142;

  if (opts?.columns === 2) {
    // Dos columnas de pares etiqueta/valor (útil para datos cortos)
    const colGap = 10;
    const colW = (totalW - colGap) / 2;
    const half = Math.ceil(rows.length / 2);
    const leftRows = rows.slice(0, half);
    const rightRows = rows.slice(half);
    const maxRows = Math.max(leftRows.length, rightRows.length);
    for (let i = 0; i < maxRows; i++) {
      const l = leftRows[i];
      const r = rightRows[i];
      doc.font("Helvetica").fontSize(8.5);
      const hl = l ? Math.max(18, doc.heightOfString(String(l[1] ?? "—"), { width: colW - labelW - 8 }) + 8) : 0;
      const hr = r ? Math.max(18, doc.heightOfString(String(r[1] ?? "—"), { width: colW - labelW - 8 }) + 8) : 0;
      const h = Math.max(18, hl, hr);
      if (doc.y + h > bottom) doc.addPage();
      const y = doc.y;
      const drawCell = (row: [string, string] | undefined, x: number) => {
        if (!row) return;
        doc.rect(x, y, labelW, h).fill(FLEET.graySoft);
        doc.font("Helvetica-Bold").fontSize(8).fillColor(opts?.labelColor || FLEET.slate).text(row[0], x + 7, y + 5, { width: labelW - 12, lineBreak: false });
        doc.font("Helvetica").fontSize(8.8).fillColor(FLEET.dark).text(String(row[1] ?? "—"), x + labelW + 6, y + 5, { width: colW - labelW - 10 });
      };
      doc.rect(left, y, totalW, h).lineWidth(0.5).strokeColor(FLEET.border).stroke();
      drawCell(l, left);
      // separador vertical
      doc.moveTo(left + colW, y).lineTo(left + colW, y + h).lineWidth(0.5).strokeColor(FLEET.border).stroke();
      drawCell(r, left + colW + colGap);
      doc.y = y + h;
    }
    doc.moveDown(0.5);
    return;
  }

  for (const [label, value] of rows) {
    doc.font("Helvetica").fontSize(8.8);
    const text = String(value ?? "—");
    const h = Math.max(19, doc.heightOfString(text, { width: totalW - labelW - 14 }) + 8);
    if (doc.y + h > bottom) doc.addPage();
    const y = doc.y;
    doc.rect(left, y, totalW, h).fill("#ffffff").lineWidth(0.5).strokeColor(FLEET.border).stroke();
    doc.rect(left, y, labelW, h).fill(FLEET.graySoft);
    doc.moveTo(left + labelW, y).lineTo(left + labelW, y + h).lineWidth(0.5).strokeColor(FLEET.border).stroke();
    doc.font("Helvetica-Bold").fontSize(8.2).fillColor(FLEET.slate).text(label, left + 8, y + 5.5, { width: labelW - 12, lineBreak: false });
    doc.font("Helvetica").fontSize(8.8).fillColor(FLEET.dark).text(text, left + labelW + 8, y + 5.5, { width: totalW - labelW - 14 });
    doc.y = y + h;
  }
  doc.moveDown(0.5);
}

export function fleetPhotos(
  doc: any,
  photos: string[],
  labels: string[],
  opts?: { perRow?: number; boxH?: number; caption?: string; notes?: (string | null | undefined)[] }
) {
  const entries = (photos || [])
    .map((url, idx) => ({ url, idx }))
    .filter((e) => !!e.url);
  if (!entries.length) return;
  const perRow = opts?.perRow || 3;
  const boxH = opts?.boxH || 108;
  const gap = 12;
  const left = doc.page.margins.left;
  const totalW = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const bottom = doc.page.height - doc.page.margins.bottom;
  const cellW = (totalW - gap * (perRow - 1)) / perRow;
  const labelH = 20;
  const notes = opts?.notes || [];

  let rowY = doc.y;
  for (let start = 0; start < entries.length; start += perRow) {
    const row = entries.slice(start, start + perRow);
    // Cada fila calcula su alto según la nota más larga de sus fotos.
    let noteH = 0;
    for (const p of row) {
      const note = notes[p.idx] ? String(notes[p.idx]).trim() : "";
      if (!note) continue;
      doc.font("Helvetica-Oblique").fontSize(7);
      noteH = Math.max(noteH, doc.heightOfString(note, { width: cellW - 12, lineGap: 1 }));
    }
    const rowH = boxH + labelH + (noteH > 0 ? noteH + 7 : 0);
    if (rowY + rowH > bottom) {
      doc.addPage();
      rowY = doc.page.margins.top;
    }
    row.forEach((p, col) => {
      const x = left + col * (cellW + gap);
      const y = rowY;
      doc.roundedRect(x, y, cellW, rowH, 6).fill("#ffffff").lineWidth(0.7).strokeColor(FLEET.border).stroke();
      const buf = dataUrlToBuffer(p.url);
      const imgW = cellW - 8;
      const imgH = boxH - 8;
      if (buf) {
        try { doc.image(buf, x + 4, y + 4, { fit: [imgW, imgH], align: "center", valign: "center" }); }
        catch { doc.rect(x + 4, y + 4, imgW, imgH).lineWidth(0.5).strokeColor(FLEET.border).stroke(); }
      } else {
        doc.rect(x + 4, y + 4, imgW, imgH).lineWidth(0.5).strokeColor(FLEET.border).stroke();
      }
      doc.rect(x + 1, y + boxH, cellW - 2, labelH - 1).fill(FLEET.soft);
      const labelSize = cellW < 112 ? 6.2 : cellW < 132 ? 6.8 : 7.6;
      doc.font("Helvetica-Bold").fontSize(labelSize).fillColor(FLEET.primary).text(labels[p.idx] || `Foto ${p.idx + 1}`, x + 2, y + boxH + 6.5, { width: cellW - 4, align: "center", lineBreak: false });
      const note = notes[p.idx] ? String(notes[p.idx]).trim() : "";
      if (note) {
        doc.font("Helvetica-Oblique").fontSize(7).fillColor(FLEET.slate).text(note, x + 6, y + boxH + labelH + 3, { width: cellW - 12, lineGap: 1 });
      }
    });
    rowY += rowH + gap;
  }
  doc.y = rowY + 2;
  if (opts?.caption) {
    doc.font("Helvetica").fontSize(7).fillColor(FLEET.muted).text(opts.caption, left, doc.y, { width: totalW });
    doc.moveDown(0.4);
  }
}

export function fleetSignatures(
  doc: any,
  boxes: { title: string; name?: string; date?: string; dataUrl?: string | null; pending?: string }[]
) {
  if (!boxes.length) return;
  const left = doc.page.margins.left;
  const totalW = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const bottom = doc.page.height - doc.page.margins.bottom;
  const gap = 14;
  const perRow = Math.min(2, boxes.length);
  const cellW = (totalW - gap * (perRow - 1)) / perRow;
  const boxH = 64;
  for (let i = 0; i < boxes.length; i += perRow) {
    if (doc.y + 102 > bottom) doc.addPage();
    const rowBoxes = boxes.slice(i, i + perRow);
    const y = doc.y;
    rowBoxes.forEach((b, idx) => {
      const x = left + idx * (cellW + gap);
      doc.font("Helvetica-Bold").fontSize(8).fillColor(FLEET.slate).text(b.title.toUpperCase(), x, y, { width: cellW, lineBreak: false });
      doc.roundedRect(x, y + 12, cellW, boxH, 5).fill("#ffffff").lineWidth(0.8).strokeColor(FLEET.border).stroke();
      const buf = dataUrlToBuffer(b.dataUrl);
      if (buf) {
        try { doc.image(buf, x + 5, y + 15, { fit: [cellW - 10, boxH - 6], align: "center", valign: "center" }); } catch {}
      } else if (b.pending) {
        doc.font("Helvetica-Oblique").fontSize(8).fillColor(FLEET.muted).text(b.pending, x, y + 12 + boxH / 2 - 4, { width: cellW, align: "center" });
      }
      const caption = [b.name, b.date].filter(Boolean).join(" · ");
      if (caption) doc.font("Helvetica").fontSize(7.3).fillColor(FLEET.muted).text(caption, x, y + 12 + boxH + 4, { width: cellW, lineBreak: false });
    });
    doc.y = y + 12 + boxH + 18;
  }
}

export function fleetNote(doc: any, text: string, opts?: { bg?: string; color?: string; border?: string; title?: string }) {
  const left = doc.page.margins.left;
  const totalW = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const bottom = doc.page.height - doc.page.margins.bottom;
  doc.font("Helvetica").fontSize(8.8);
  const h = doc.heightOfString(text, { width: totalW - 20 }) + (opts?.title ? 18 : 12);
  if (doc.y + h > bottom) doc.addPage();
  const y = doc.y;
  doc.roundedRect(left, y, totalW, h, 5).fill(opts?.bg || FLEET.graySoft).lineWidth(0.7).strokeColor(opts?.border || FLEET.border).stroke();
  let ty = y + 6;
  if (opts?.title) {
    doc.font("Helvetica-Bold").fontSize(8.3).fillColor(opts?.color || FLEET.slate).text(opts.title, left + 10, ty, { width: totalW - 20, lineBreak: false });
    ty += 12;
  }
  doc.font("Helvetica").fontSize(8.8).fillColor(opts?.color || FLEET.dark).text(text, left + 10, ty, { width: totalW - 20 });
  doc.y = y + h + 8;
}

export function fleetFooters(doc: any, leftText: string, rightText?: string) {
  const range = doc.bufferedPageRange();
  const total = range.count;
  const left = doc.page.margins.left;
  const right = doc.page.width - doc.page.margins.right;
  for (let i = range.start; i < range.start + total; i++) {
    doc.switchToPage(i);
    const bm = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const y = doc.page.height - 28;
    doc.moveTo(left, y - 6).lineTo(right, y - 6).lineWidth(0.6).strokeColor(FLEET.border).stroke();
    doc.font("Helvetica").fontSize(7.2).fillColor("#94a3b8");
    doc.text(leftText, left, y, { width: 360, lineBreak: false });
    doc.text(`${rightText ? `${rightText} · ` : ""}Página ${i - range.start + 1} de ${total}`, right - 180, y, { width: 180, align: "right", lineBreak: false });
    doc.page.margins.bottom = bm;
  }
}

export function fmtGtDateTime(value: any) {
  if (!value) return "—";
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return "—";
  return d.toLocaleString("es-GT", { timeZone: "America/Guatemala", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
export function fmtGtDate(value: any) {
  if (!value) return "—";
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return "—";
  return d.toLocaleDateString("es-GT", { timeZone: "America/Guatemala", day: "2-digit", month: "2-digit", year: "numeric" });
}
export function fmtGtTime(value: any) {
  if (!value) return "—";
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return "—";
  return d.toLocaleTimeString("es-GT", { timeZone: "America/Guatemala", hour: "2-digit", minute: "2-digit" });
}
export function durationText(start: any, end: any) {
  if (!start || !end) return "—";
  const ms = new Date(end).getTime() - new Date(start).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const h = Math.floor(ms / 3600000);
  const m = Math.round((ms % 3600000) / 60000);
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}
