import PDFDocument from "pdfkit";
import {
  FLEET,
  durationText,
  fleetFooters,
  fleetHeader,
  fleetKeyValue,
  fleetNote,
  fleetPhotos,
  fleetSection,
  fleetSignatures,
  fmtGtDate,
  fmtGtTime,
} from "@/lib/pdf-fleet-layout";
import { VEHICLE_LOG_PHOTO_COUNT, VEHICLE_LOG_PHOTO_LABELS } from "@/lib/vehicle-photo-labels";

const START_LABELS = VEHICLE_LOG_PHOTO_LABELS;
const END_LABELS = VEHICLE_LOG_PHOTO_LABELS;

export async function generateVehicleLogPdf(log: any): Promise<Buffer> {
  const isFinal = log.status === "FINALIZADO" && !!log.endAt;
  const doc = new PDFDocument({ size: "LETTER", margin: 40, autoFirstPage: true, bufferPages: true });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => { doc.on("end", () => resolve(Buffer.concat(chunks))); doc.on("error", reject); });

  fleetHeader(doc, {
    title: isFinal ? "Bitácora de Uso de Vehículo" : "Bitácora de Uso · Salida",
    subtitle: isFinal ? "Documento completo de salida y retorno" : "Salida registrada · pendiente de regreso",
    code: log.tripCode || "SIN CÓDIGO",
    rightTitle: "Código de bitácora",
    statusText: isFinal ? "FINALIZADO" : "PENDIENTE DE REGRESO",
    statusColor: isFinal ? FLEET.green : "#d97706",
  });

  if (!isFinal) {
    fleetNote(doc, "La salida quedó registrada y el vehículo está marcado EN USO. Esta bitácora se cierra cuando el vehículo regresa: se completa el kilometraje final, las fotos de retorno y la firma de quien entrega.", {
      title: "Estado de la bitácora",
      bg: FLEET.amberSoft,
      border: "#fcd34d",
      color: FLEET.amber,
    });
  }

  // 1. Salida
  fleetSection(doc, 1, "Datos de salida");
  const salida: [string, string][] = [
    ["Vehículo / Placa", `${log.vehicleType || "—"} · ${log.plate || "—"}`],
    ["Responsable / piloto", log.responsibleName || log.driver?.name || "—"],
    ["Registró en sistema", log.driver?.name || "—"],
    ["Fecha de salida", `${fmtGtDate(log.startAt)} · ${fmtGtTime(log.startAt)}`],
    ["Kilometraje salida", `${log.startKm} km`],
    ["Combustible", log.startFuel || "—"],
    ["Aceite", log.startOil || "—"],
    ["Agua", log.startWater || "—"],
    ["Llantas", log.startTires || "—"],
    ["Destino", log.destination || "—"],
  ];
  if (log.startLat != null || log.startLng != null) salida.push(["GPS salida", `${log.startLat ?? ""}, ${log.startLng ?? ""}`]);
  fleetKeyValue(doc, salida, { columns: 2, labelW: 108 });
  if (log.startComment) {
    fleetNote(doc, log.startComment, { title: "Observaciones de salida", bg: FLEET.graySoft });
  }

  // 2. Fotos salida (8: 4 lados + 4 esquinas)
  fleetSection(doc, 2, `Fotos de salida (${VEHICLE_LOG_PHOTO_COUNT})`);
  fleetPhotos(doc, log.startPhotos || [], START_LABELS, { perRow: 4, boxH: isFinal ? 88 : 84 });

  if (isFinal) {
    // 3. Retorno
    fleetSection(doc, 3, "Datos de retorno");
    const kmRec = Math.max(0, Number(log.endKm || 0) - Number(log.startKm || 0));
    const retorno: [string, string][] = [
      ["Fecha de retorno", `${fmtGtDate(log.endAt)} · ${fmtGtTime(log.endAt)}`],
      ["Kilometraje final", `${log.endKm} km`],
      ["Kilómetros recorridos", `${kmRec} km`],
      ["Duración", durationText(log.startAt, log.endAt)],
      ["Combustible", log.endFuel || "—"],
      ["Aceite", log.endOil || "—"],
      ["Agua", log.endWater || "—"],
      ["Llantas", log.endTires || "—"],
    ];
    if (log.endLat != null || log.endLng != null) retorno.push(["GPS retorno", `${log.endLat ?? ""}, ${log.endLng ?? ""}`]);
    fleetKeyValue(doc, retorno, { columns: 2, labelW: 108 });
    const totalW = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    doc.font("Helvetica-Oblique").fontSize(7.4).fillColor(FLEET.muted).text(
      `Kilómetros recorridos calculados automáticamente: kilometraje final (${log.endKm} km) - kilometraje de salida (${log.startKm} km) = ${kmRec} km.`,
      doc.page.margins.left,
      doc.y,
      { width: totalW }
    );
    doc.y += 4;
    if (log.endComment) {
      fleetNote(doc, log.endComment, { title: "Observaciones de retorno", bg: FLEET.amberSoft, border: "#fcd34d" });
    }

    // 4. Fotos retorno (8: 4 lados + 4 esquinas)
    fleetSection(doc, 4, `Fotos de retorno (${VEHICLE_LOG_PHOTO_COUNT})`);
    fleetPhotos(doc, log.endPhotos || [], END_LABELS, { perRow: 4, boxH: 88 });

    // 5. Firmas
    fleetSection(doc, 5, "Firmas", { keepWith: 102 });
    fleetSignatures(doc, [
      { title: "Firma de quien sale (recibe el vehículo)", name: log.responsibleName || log.driver?.name || "", date: fmtGtDate(log.startAt), dataUrl: log.startSignature },
      { title: "Firma de quien regresa (entrega el vehículo)", name: log.responsibleName || log.driver?.name || "", date: fmtGtDate(log.endAt), dataUrl: log.endSignature },
    ]);
  } else {
    // 3. Firma salida + retorno pendiente
    fleetSection(doc, 3, "Firmas", { keepWith: 102 });
    fleetSignatures(doc, [
      { title: "Firma de quien sale (recibe el vehículo)", name: log.responsibleName || log.driver?.name || "", date: fmtGtDate(log.startAt), dataUrl: log.startSignature },
      { title: "Firma de quien regresa (entrega el vehículo)", pending: "Pendiente de firma al registrar el retorno" },
    ]);
  }

  fleetFooters(doc, `Live Productions GT · Control de Flota · Bitácora de Uso${log.tripCode ? ` · ${log.tripCode}` : ""}`, "Uso de vehículo");
  doc.end();
  return done;
}
