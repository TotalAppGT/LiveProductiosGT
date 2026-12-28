import { createSign } from "crypto";
import { getServiceAccount } from "@/lib/google-sheets";
import { prisma } from "@/lib/prisma";

// Hoja oficial de Control de Vehículos (Live Productions GT).
export const VEHICLE_SHEET_ID = "1VySa7LbThlEyS1KDbNY05aeaAfn1ht-XuNaz4tuia4Y";
const SCOPES = ["https://www.googleapis.com/auth/spreadsheets"];

let cachedToken: { token: string; exp: number } | null = null;

const b64url = (input: Buffer | string) =>
  Buffer.from(input).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");

async function accessToken(): Promise<string | null> {
  try {
    if (process.env.VEHICLE_SHEET_SYNC === "false") return null;
    const flag = await prisma.systemConfig.findUnique({ where: { key: "vehicle_sheet_sync" } });
    if (flag?.value === "NO") return null;
  } catch {}
  if (cachedToken && cachedToken.exp > Date.now() + 60_000) return cachedToken.token;
  const sa = await getServiceAccount();
  if (!sa) return null;
  const tokenUri = sa.token_uri || "https://oauth2.googleapis.com/token";
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = b64url(
    JSON.stringify({ iss: sa.client_email, scope: SCOPES.join(" "), aud: tokenUri, iat: now, exp: now + 3600 })
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${payload}`);
  const signature = b64url(signer.sign(sa.private_key));
  const res = await fetch(tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${header}.${payload}.${signature}` }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) {
    console.error("vehicle-sheets auth:", json.error_description || json.error || res.status);
    return null;
  }
  cachedToken = { token: json.access_token, exp: Date.now() + 50 * 60 * 1000 };
  return cachedToken.token;
}

async function sheetsFetch(path: string, init?: RequestInit) {
  const token = await accessToken();
  if (!token) return null;
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${VEHICLE_SHEET_ID}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch {}
  if (!res.ok) console.error("vehicle-sheets error:", res.status, json?.error?.message || text.slice(0, 200));
  return { ok: res.ok, status: res.status, json };
}

function colLetter(index1: number): string {
  let n = index1;
  let s = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export function appBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || "https://admin.liveproductionsgt.com").replace(/\/+$/, "");
}

export function reportPdfUrl(reportId?: string | null): string {
  return reportId ? `${appBaseUrl()}/api/reports/${reportId}/pdf` : "";
}

export function gtDateTimeParts(d: Date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Guatemala",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
  const year = get("year"); const month = get("month"); const day = get("day");
  const hour = get("hour") === "24" ? "00" : get("hour"); const minute = get("minute");
  return { date: `${day}/${month}/${year}`, time: `${hour}:${minute}`, iso: `${year}${month}${day}`, compact: `${hour}${minute}${get("second") || "00"}` };
}

export function makeCode(prefix: "BT" | "BE" | "IN" | "LX", d: Date = new Date()): string {
  const p = gtDateTimeParts(d);
  const rand = Math.random().toString(36).slice(2, 5).toUpperCase();
  return `${prefix}-${p.iso}-${p.time.replace(":", "")}${p.compact.slice(4, 6)}-${rand}`;
}

export async function getSheetRows(title: string): Promise<string[][]> {
  const r = await sheetsFetch(`/values/${encodeURIComponent(title)}!A1:AZ2000?valueRenderOption=FORMATTED_VALUE`);
  return (r?.json?.values as string[][]) || [];
}

export async function appendSheetRow(title: string, values: (string | number | null | undefined)[]): Promise<boolean> {
  const clean = values.map((v) => (v === null || v === undefined ? "" : String(v)));
  const r = await sheetsFetch(`/values/${encodeURIComponent(title)}!A1:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, {
    method: "POST",
    body: JSON.stringify({ values: [clean] }),
  });
  return !!r?.ok;
}

// Busca la fila por la columna A (o `colIndex` 1-based) y actualiza celdas.
export async function upsertSheetRow(
  title: string,
  keyColumn: number,
  keyValue: string,
  valuesByColumn: Record<number, string | number | null | undefined>
): Promise<boolean> {
  const rows = await getSheetRows(title);
  const target = String(keyValue || "").trim().toLowerCase();
  if (!target) return false;
  let rowIndex = -1;
  for (let i = 1; i < rows.length; i++) {
    const cell = String(rows[i]?.[keyColumn - 1] ?? "").trim().toLowerCase();
    if (cell && cell === target) { rowIndex = i + 1; break; }
  }
  const cols = Object.keys(valuesByColumn).map(Number).filter((n) => n > 0);
  if (cols.length === 0) return false;
  if (rowIndex > 0) {
    const data = cols.map((col) => ({
      range: `${title}!${colLetter(col)}${rowIndex}`,
      values: [[valuesByColumn[col] === null || valuesByColumn[col] === undefined ? "" : String(valuesByColumn[col])]],
    }));
    const r = await sheetsFetch(`/values:batchUpdate`, {
      method: "POST",
      body: JSON.stringify({ valueInputOption: "USER_ENTERED", data }),
    });
    return !!r?.ok;
  }
  // No existe: agregar fila nueva con las columnas indicadas.
  const maxCol = Math.max(...cols);
  const row: (string | number | null | undefined)[] = [];
  for (let c = 1; c <= maxCol; c++) row.push(valuesByColumn[c] ?? "");
  return appendSheetRow(title, row);
}

function vehicleStatusSheet(status: string): string {
  const s = String(status || "").toUpperCase();
  if (s === "EN_USO") return "En uso";
  if (s === "MANTENIMIENTO" || s === "FUERA_SERVICIO") return "Mantenimiento";
  if (s === "DISPONIBLE") return "Activo";
  return status || "Activo";
}

export async function syncVehicleToSheet(vehicle: {
  plate: string; name: string; type?: string | null; brand?: string | null; model?: string | null;
  year?: number | null; mileage?: number | null; status?: string | null; fleet?: string | null;
}) {
  try {
    const title = String(vehicle.fleet || "GENERAL").toUpperCase() === "LUXURY" ? "VehiculosLuxury" : "Vehiculos";
    const plate = String(vehicle.plate || "").trim();
    if (!plate) return;
    await upsertSheetRow(title, 1, plate, {
      1: plate, 2: vehicle.name || "", 3: vehicle.type || "", 4: vehicle.brand || "", 5: vehicle.model || "",
      6: vehicle.year ?? "", 7: vehicle.mileage ?? "", 8: vehicleStatusSheet(vehicle.status || "DISPONIBLE"),
    });
  } catch (e) { console.error("syncVehicleToSheet:", e); }
}

// Al eliminar un vehículo en el Admin, se quita también la fila de la hoja espejo.
export async function removeVehicleFromSheet(vehicle: { plate: string; fleet?: string | null }) {
  try {
    const title = String(vehicle.fleet || "GENERAL").toUpperCase() === "LUXURY" ? "VehiculosLuxury" : "Vehiculos";
    const plate = String(vehicle.plate || "").trim().toLowerCase();
    if (!plate) return;
    const meta = await sheetsFetch(`?fields=sheets.properties`);
    const sheet = (meta?.json?.sheets || []).find((s: any) => s?.properties?.title === title);
    const sheetId = sheet?.properties?.sheetId;
    if (sheetId === undefined || sheetId === null) return;
    const rows = await getSheetRows(title);
    const idx = rows.findIndex((r, i) => i > 0 && String(r?.[0] ?? "").trim().toLowerCase() === plate);
    if (idx < 0) return;
    await sheetsFetch(`:batchUpdate`, {
      method: "POST",
      body: JSON.stringify({
        requests: [{
          deleteDimension: {
            range: { sheetId, dimension: "ROWS", startIndex: idx, endIndex: idx + 1 },
          },
        }],
      }),
    });
  } catch (e) { console.error("removeVehicleFromSheet:", e); }
}

export async function syncDriverToSheet(driver: { name: string; position?: string | null; phone?: string | null; active?: boolean }) {
  try {
    const name = String(driver.name || "").trim();
    if (!name) return;
    await upsertSheetRow("Responsables", 1, name, {
      1: name, 2: driver.position || "Chofer", 3: driver.phone || "", 4: driver.active === false ? "NO" : "SI",
    });
  } catch (e) { console.error("syncDriverToSheet:", e); }
}

// Al quitar un piloto, en la hoja solo se marca Activo = NO (no se borra la fila para conservar historial).
export async function updateDriverActiveInSheet(name: string, active: boolean) {
  try {
    const rows = await getSheetRows("Responsables");
    const target = String(name || "").trim().toLowerCase();
    let rowIndex = -1;
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i]?.[0] ?? "").trim().toLowerCase() === target) { rowIndex = i + 1; break; }
    }
    if (rowIndex > 0) {
      await sheetsFetch(`/values:batchUpdate`, {
        method: "POST",
        body: JSON.stringify({ valueInputOption: "USER_ENTERED", data: [{ range: `Responsables!D${rowIndex}`, values: [[active ? "SI" : "NO"]] }] }),
      });
    }
  } catch (e) { console.error("updateDriverActiveInSheet:", e); }
}

export async function appendVehicleLogStartToSheet(log: any) {
  try {
    const p = gtDateTimeParts(new Date(log.startAt || Date.now()));
    const tripCode = log.tripCode || makeCode("BT");
    const userEmail = log.driverEmail || log.driver?.email || "";
    const pdfUrl = reportPdfUrl(log.startReportId);
    await appendSheetRow("Viajes", [
      tripCode, p.date, log.plate, log.vehicleType, log.responsibleName || log.driver?.name || "", p.time, log.startKm,
      log.startFuel || "", log.destination || "", log.status === "FINALIZADO" ? "CERRADO" : "ABIERTO",
      "", "", "", "", pdfUrl, "", userEmail, log.startLat ?? "", log.startLng ?? "",
      log.startOil || "", log.startWater || "", log.startTires || "", "", "", "",
    ]);
    await appendSheetRow("Bitacora", [
      tripCode, tripCode, p.date, p.time, "SALIDA", log.plate, log.vehicleType, log.responsibleName || log.driver?.name || "",
      log.startKm, log.startFuel || "", log.destination || "", log.startComment || "", log.startLat ?? "", log.startLng ?? "",
      pdfUrl, pdfUrl, userEmail, log.startOil || "", log.startWater || "", log.startTires || "",
    ]);
  } catch (e) { console.error("appendVehicleLogStartToSheet:", e); }
}

export async function appendVehicleLogEndToSheet(log: any, endCode: string) {
  try {
    const p = gtDateTimeParts(new Date(log.endAt || Date.now()));
    const tripCode = log.tripCode || "";
    const userEmail = log.driverEmail || log.driver?.email || "";
    const pdfOut = reportPdfUrl(log.startReportId);
    const pdfIn = reportPdfUrl(log.endReportId);
    const startP = gtDateTimeParts(new Date(log.startAt || Date.now()));
    const kmRec = Math.max(0, Number(log.endKm || 0) - Number(log.startKm || 0));
    if (tripCode) {
      await upsertSheetRow("Viajes", 1, tripCode, {
        1: tripCode, 2: startP.date, 3: log.plate, 4: log.vehicleType, 5: log.responsibleName || log.driver?.name || "",
        6: startP.time, 7: log.startKm, 8: log.startFuel || "", 9: log.destination || "", 10: "CERRADO",
        11: p.time, 12: log.endKm ?? "", 13: kmRec, 14: log.endFuel || "", 15: pdfOut, 16: pdfIn,
        17: userEmail, 18: log.startLat ?? "", 19: log.startLng ?? "", 20: log.startOil || "",
        21: log.startWater || "", 22: log.startTires || "", 23: log.endOil || "", 24: log.endWater || "", 25: log.endTires || "",
      });
    }
    await appendSheetRow("Bitacora", [
      endCode, tripCode, p.date, p.time, "ENTRADA", log.plate, log.vehicleType, log.responsibleName || log.driver?.name || "",
      log.endKm ?? "", log.endFuel || "", log.destination || "", log.endComment || "", log.endLat ?? "", log.endLng ?? "",
      pdfIn, pdfIn, userEmail, log.endOil || "", log.endWater || "", log.endTires || "",
    ]);
  } catch (e) { console.error("appendVehicleLogEndToSheet:", e); }
}

export async function appendInspectionToSheet(insp: any, pdfUrl: string, userEmail: string) {
  try {
    const p = gtDateTimeParts(new Date(insp.createdAt || Date.now()));
    await appendSheetRow("Inspeccion360", [
      insp.code, p.date, p.time, insp.plate, insp.vehicleName, insp.responsibleName || "", insp.km, insp.score,
      insp.semaforo, insp.criticos || "", insp.observaciones || "", pdfUrl, pdfUrl, insp.lat ?? "", insp.lng ?? "",
      userEmail, insp.fuel || "", insp.detail ? JSON.stringify(insp.detail) : "",
    ]);
  } catch (e) { console.error("appendInspectionToSheet:", e); }
}

export async function syncLuxuryTripOpenToSheet(trip: any, signatureUrl = "") {
  try {
    const p = gtDateTimeParts(new Date(trip.startAt || Date.now()));
    await appendSheetRow("Luxury", [
      trip.code, trip.clientName || "", trip.pax ?? "", trip.pilotName || "", trip.plate, trip.vehicleName || "",
      `${p.date} ${p.time}`, trip.startKm, trip.route || "", trip.status === "CERRADO" ? "CERRADO" : "ABIERTO",
      "", "", "", trip.inventoryOut || "", trip.cleaningOut || "", reportPdfUrl(trip.startReportId), "",
      trip.createdByEmail || "", trip.startLat ?? "", trip.startLng ?? "", trip.obsOut || "",
      trip.fuelOut || "", trip.oilOut || "", trip.waterOut || "", trip.tiresOut || "", "", "", "", "",
    ]);
  } catch (e) { console.error("syncLuxuryTripOpenToSheet:", e); }
}

export async function syncLuxuryTripCloseToSheet(trip: any) {
  try {
    const p = gtDateTimeParts(new Date(trip.endAt || Date.now()));
    await upsertSheetRow("Luxury", 1, trip.code, {
      1: trip.code, 10: "CERRADO", 11: `${p.date} ${p.time}`, 12: trip.endKm ?? "", 13: trip.kmTotal ?? "",
      14: trip.inventoryIn || "", 15: trip.cleaningIn || "", 16: reportPdfUrl(trip.startReportId), 17: reportPdfUrl(trip.endReportId),
      21: trip.obsIn || trip.obsOut || "", 22: trip.fuelOut || "", 23: trip.oilOut || "", 24: trip.waterOut || "",
      25: trip.tiresOut || "", 26: trip.fuelIn || "", 27: trip.oilIn || "", 28: trip.waterIn || "", 29: trip.tiresIn || "",
    });
  } catch (e) { console.error("syncLuxuryTripCloseToSheet:", e); }
}

export async function appendLuxuryStopToSheet(trip: any, stop: any, userEmail: string) {
  try {
    const p = gtDateTimeParts(new Date(stop.at || Date.now()));
    await appendSheetRow("LuxuryParadas", [
      trip.code, stop.num, p.date, p.time, stop.place, stop.activity || "", stop.km ?? "", stop.lat ?? "", stop.lng ?? "",
      stop.notes || "", reportPdfUrl(stop.reportId), reportPdfUrl(stop.reportId), userEmail,
    ]);
  } catch (e) { console.error("appendLuxuryStopToSheet:", e); }
}
