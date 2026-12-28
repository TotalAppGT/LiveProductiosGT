import PDFDocument from "pdfkit";
import {
  FLEET,
  durationText,
  fleetFooters,
  fleetHeader,
  fleetKeyValue,
  fleetNote,
  fleetSection,
  fleetSignatures,
  fmtGtDate,
  fmtGtDateTime,
  fmtGtTime,
} from "@/lib/pdf-fleet-layout";

export async function generateLuxuryTripPdf(trip: any): Promise<Buffer> {
  const doc = new PDFDocument({ size: "LETTER", margin: 40, autoFirstPage: true, bufferPages: true });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => { doc.on("end", () => resolve(Buffer.concat(chunks))); doc.on("error", reject); });
  const closed = trip.status === "CERRADO" && !!trip.endAt;

  fleetHeader(doc, {
    title: "Luxury VIP · Bitácora de Viaje",
    subtitle: "Servicio premium Mercedes-Benz",
    code: trip.code || "—",
    rightTitle: "Código de viaje",
    statusText: closed ? "VIAJE CERRADO" : "VIAJE EN CURSO",
    statusColor: closed ? FLEET.green : "#d97706",
  });

  fleetSection(doc, 1, "Datos del servicio");
  const general: [string, string][] = [
    ["Cliente", trip.clientName || "—"],
    ["Pasajeros (pax)", trip.pax ? String(trip.pax) : "—"],
    ["Piloto", trip.pilotName || "—"],
    ["Vehículo / Placa", `${trip.vehicleName || "—"} · ${trip.plate || "—"}`],
    ["Ruta", trip.route || "—"],
    ["Salida", `${fmtGtDate(trip.startAt)} · ${fmtGtTime(trip.startAt)}`],
    ["Km salida", `${trip.startKm} km`],
    ["Inventario / Limpieza", `Inventario: ${trip.inventoryOut || "—"} · Limpieza: ${trip.cleaningOut || "—"}`],
    ["Combustible / Aceite / Agua", `${trip.fuelOut || "—"} / ${trip.oilOut || "—"} / ${trip.waterOut || "—"}`],
    ["Llantas", trip.tiresOut || "—"],
  ];
  fleetKeyValue(doc, general, { columns: 2, labelW: 122 });
  if (trip.obsOut) fleetNote(doc, trip.obsOut, { title: "Observaciones de apertura", bg: FLEET.graySoft });

  if (Array.isArray(trip.stops) && trip.stops.length) {
    fleetSection(doc, 2, `Paradas realizadas (${trip.stops.length})`);
    const left = doc.page.margins.left;
    const totalW = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const bottom = doc.page.height - doc.page.margins.bottom;
    const cols = [{ w: 26, t: "#" }, { w: 122, t: "Lugar" }, { w: 96, t: "Fecha / hora" }, { w: 120, t: "Actividad" }, { w: 56, t: "Km" }, { w: totalW - 420, t: "Notas" }];
    const headY = doc.y;
    doc.rect(left, headY, totalW, 17).fill(FLEET.primary);
    doc.font("Helvetica-Bold").fontSize(7.3).fillColor("#ffffff");
    let hx = left;
    cols.forEach((c) => { doc.text(c.t, hx + 5, headY + 5, { width: c.w - 10, lineBreak: false }); hx += c.w; });
    doc.y = headY + 17;
    let alt = false;
    for (const s of trip.stops) {
      doc.font("Helvetica").fontSize(8);
      const place = String(s.place || "—");
      const note = String(s.notes || "—");
      const h1 = doc.heightOfString(place, { width: cols[1].w - 10 });
      const h2 = doc.heightOfString(note, { width: cols[5].w - 10 });
      const h3 = doc.heightOfString(String(s.activity || "—"), { width: cols[3].w - 10 });
      const rowH = Math.max(20, Math.max(h1, h2, h3) + 9);
      if (doc.y + rowH > bottom) { doc.addPage(); }
      const y = doc.y;
      if (alt) doc.rect(left, y, totalW, rowH).fill("#f8fafc");
      const vals = [String(s.num ?? ""), place, `${fmtGtDate(s.at)} ${fmtGtTime(s.at)}`, String(s.activity || "—"), s.km != null ? `${s.km} km` : "—", note];
      let x = left;
      vals.forEach((v, i) => {
        doc.font(i === 1 || i === 0 ? "Helvetica-Bold" : "Helvetica").fontSize(8).fillColor(i === 0 ? FLEET.blue : FLEET.dark).text(v, x + 5, y + 5, { width: cols[i].w - 10 });
        x += cols[i].w;
      });
      doc.moveTo(left, y + rowH).lineTo(left + totalW, y + rowH).lineWidth(0.4).strokeColor(FLEET.border).stroke();
      doc.y = y + rowH;
      alt = !alt;
    }
    doc.moveDown(0.8);
  }

  if (closed) {
    fleetSection(doc, 3, "Cierre del servicio");
    const kmTotal = trip.kmTotal ?? Math.max(0, Number(trip.endKm || 0) - Number(trip.startKm || 0));
    const cierre: [string, string][] = [
      ["Entrada / retorno", `${fmtGtDate(trip.endAt)} · ${fmtGtTime(trip.endAt)}`],
      ["Duración", durationText(trip.startAt, trip.endAt)],
      ["Km entrada", `${trip.endKm} km`],
      ["Km recorridos", `${kmTotal} km`],
      ["Inventario final", trip.inventoryIn || "—"],
      ["Limpieza final", trip.cleaningIn || "—"],
      ["Combustible / Aceite / Agua", `${trip.fuelIn || "—"} / ${trip.oilIn || "—"} / ${trip.waterIn || "—"}`],
      ["Llantas", trip.tiresIn || "—"],
    ];
    fleetKeyValue(doc, cierre, { columns: 2, labelW: 122 });
    if (trip.obsIn) fleetNote(doc, trip.obsIn, { title: "Observaciones de cierre", bg: FLEET.amberSoft, border: "#fcd34d" });
  }

  fleetSection(doc, closed ? 4 : 3, "Firmas", { keepWith: 102 });
  fleetSignatures(doc, [
    { title: "Firma de apertura / entrega", name: trip.clientName || trip.pilotName || "", date: fmtGtDateTime(trip.startAt), dataUrl: trip.signatureOut || null, pending: trip.signatureOut ? undefined : "Sin firma registrada" },
    closed
      ? { title: "Firma de cierre / recepción del cliente", name: trip.pilotName || trip.clientName || "", date: fmtGtDateTime(trip.endAt), dataUrl: trip.signatureIn || null, pending: trip.signatureIn ? undefined : "Sin firma registrada" }
      : { title: "Firma de cierre / recepción del cliente", pending: "Pendiente de firma al cerrar el viaje" },
  ]);

  fleetFooters(doc, `Live Productions GT · Control de Flota · Luxury VIP${trip.code ? ` · ${trip.code}` : ""}`, "Luxury VIP");
  doc.end();
  return done;
}
