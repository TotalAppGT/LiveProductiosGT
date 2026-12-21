import { prisma } from "@/lib/prisma";

/**
 * Lectura de solo lectura de la hoja de candidatos del bot de convocatorias
 * (OpenClaw / LiveBot). La escritura sigue siendo exclusiva del bot mediante
 * su MCP guardar_lead; el admin solo consulta para reportes de LUNA.
 */

export type LiveBotPlazaKey = "piloto" | "audio" | "laser" | "staff" | "bodega";

export type LiveBotCandidate = {
  plaza: LiveBotPlazaKey;
  plazaLabel: string;
  pestana: string;
  fecha: string;
  estado: string;
  puesto: string;
  nombre: string;
  telefono: string;
  nacimiento: string;
  zona: string;
  transporte: string;
  disponibilidad: string;
  experiencia: string;
  papeleria: string;
  historial: string;
  condicion: string;
  consumo: string;
  hora_llamada: string;
  licencia: string;
  record: string;
  filtro: string;
  notas: string;
};

export type LiveBotCandidateFilters = {
  plazas?: LiveBotPlazaKey[];
  filtro?: string;
  from?: string;
  to?: string;
  search?: string;
  pendingCall?: boolean;
  limit?: number;
};

const TABS: Record<LiveBotPlazaKey, { tab: string; label: string }> = {
  piloto: { tab: "Piloto", label: "Piloto" },
  audio: { tab: "Tecnico en Audio", label: "Técnico en Audio/Iluminación" },
  laser: { tab: "Tecnico Maquina Laser", label: "Técnico Máquina Láser" },
  staff: { tab: "Staff", label: "Staff" },
  bodega: { tab: "Bodega/Mantenimiento", label: "Bodega/Mantenimiento" },
};

const DEFAULT_SHEET_ID = "1JTptJ9n-l1CL3cHkSsKj1MSepCxHkxbehTIb6s_xLlQ";
const CACHE_TTL_MS = 30_000;

const ALIASES: Record<string, string[]> = {
  fecha: ["fecha", "fecha de registro"],
  estado: ["estado", "status"],
  puesto: ["puesto al que aplica", "puesto", "plaza"],
  nombre: ["nombre completo", "nombre", "nombres", "candidato"],
  telefono: ["telefono", "whatsapp", "celular", "contacto"],
  nacimiento: ["fecha de nacimiento", "nacimiento"],
  zona: ["lugar de residencia / zona", "lugar de residencia", "zona", "donde vive"],
  transporte: ["transporte propio", "transporte"],
  disponibilidad: ["disponibilidad de horario", "disponibilidad"],
  experiencia: ["experiencia relevante", "experiencia"],
  papeleria: ["papeleria", "documentos", "dpi"],
  historial: ["problema con tema de robo(historial)", "problema con tema de robo", "historial"],
  condicion: ["condicion fisica para trabajo pesado", "condicion fisica"],
  consumo: ["cosumo de drogas o bebida", "consumo de drogas o bebida", "consumo"],
  hora_llamada: ["hora de llamada", "hora de la llamada"],
  licencia: ["licencia", "tipo de licencia"],
  record: ["record de transito", "record", "problemas de transito"],
  filtro: ["filtro inicial", "filtro"],
  notas: ["observaciones", "notas", "comentario"],
};

type CacheState = { at: number; rows: LiveBotCandidate[] } | null;
let cache: CacheState = null;

function norm(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function base64Url(input: Buffer | Uint8Array | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function parseSheetDate(value: unknown): string {
  const text = String(value ?? "").trim();
  if (!text) return "";
  let match = text.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (match) return `${match[3]}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`;
  match = text.match(/^(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})/);
  if (match) return `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
  return "";
}

function columnFor(headers: string[], field: string): number {
  const map = new Map<string, number>();
  headers.forEach((header, index) => {
    const key = norm(header);
    if (key) map.set(key, index);
  });
  for (const alias of ALIASES[field] || [field]) {
    const index = map.get(norm(alias));
    if (index !== undefined) return index;
  }
  return -1;
}

async function getLiveBotConfig(): Promise<{
  sa: { client_email: string; private_key: string };
  sheetId: string;
}> {
  const rows = await prisma.systemConfig.findMany({
    where: { key: { in: ["livebot.google_sa_json", "livebot.sheet_id"] } },
    select: { key: true, value: true },
  });
  const cfg = Object.fromEntries(rows.map((row) => [row.key, row.value]));
  const rawSa = cfg["livebot.google_sa_json"] || process.env.LIVEBOT_GOOGLE_SA_JSON || "";
  const sheetId =
    (cfg["livebot.sheet_id"] || process.env.LIVEBOT_SHEET_ID || DEFAULT_SHEET_ID).trim();
  if (!rawSa) throw new Error("Configuración de Google Sheets del bot de candidatos no disponible.");
  let sa: { client_email?: string; private_key?: string };
  try {
    sa = JSON.parse(rawSa);
  } catch {
    throw new Error("La credencial de Google del bot de candidatos no es válida.");
  }
  if (!sa.client_email || !sa.private_key) {
    throw new Error("La credencial de Google del bot de candidatos está incompleta.");
  }
  return { sa: { client_email: sa.client_email, private_key: sa.private_key }, sheetId };
}

async function getGoogleToken(sa: { client_email: string; private_key: string }): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64Url(
    JSON.stringify({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/spreadsheets.readonly",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    })
  );
  const pemBody = sa.private_key
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const keyBytes = Buffer.from(pemBody, "base64");
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.subtle) throw new Error("El entorno no tiene soporte criptográfico para firmar Google.");
  const key = await cryptoApi.subtle.importKey(
    "pkcs8",
    keyBytes,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await cryptoApi.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(`${header}.${claim}`)
  );
  const jwtToken = `${header}.${claim}.${base64Url(new Uint8Array(signature))}`;
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwtToken,
    }),
  });
  if (!response.ok) {
    throw new Error(`Google Sheets no autorizó la consulta (${response.status}).`);
  }
  const payload = (await response.json()) as { access_token?: string };
  if (!payload.access_token) throw new Error("Google Sheets no devolvió token de lectura.");
  return payload.access_token;
}

async function fetchSheetRows(
  token: string,
  sheetId: string,
  tab: string
): Promise<string[][]> {
  const range = encodeURIComponent(`${tab}!A1:AZ2000`);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${range}`;
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (response.status === 404) return [];
  if (!response.ok) {
    throw new Error(`No se pudo leer la pestaña "${tab}" de candidatos (${response.status}).`);
  }
  const payload = (await response.json()) as { values?: string[][] };
  return Array.isArray(payload.values) ? payload.values : [];
}

function mapRows(plaza: LiveBotPlazaKey, values: string[][]): LiveBotCandidate[] {
  const rows = values.filter((row) => row.some((cell) => String(cell ?? "").trim() !== ""));
  if (rows.length < 2) return [];
  const headers = rows[0].map((header) => String(header ?? ""));
  const columns: Record<string, number> = {};
  for (const field of Object.keys(ALIASES)) columns[field] = columnFor(headers, field);
  const meta = TABS[plaza];
  const out: LiveBotCandidate[] = [];
  for (const row of rows.slice(1)) {
    const get = (field: string) => {
      const index = columns[field];
      return index >= 0 ? String(row[index] ?? "").trim() : "";
    };
    const nombre = get("nombre");
    const telefono = get("telefono");
    if (!nombre && !telefono) continue;
    out.push({
      plaza,
      plazaLabel: meta.label,
      pestana: meta.tab,
      fecha: parseSheetDate(get("fecha")),
      estado: get("estado"),
      puesto: get("puesto"),
      nombre,
      telefono,
      nacimiento: get("nacimiento"),
      zona: get("zona"),
      transporte: get("transporte"),
      disponibilidad: get("disponibilidad"),
      experiencia: get("experiencia"),
      papeleria: get("papeleria"),
      historial: get("historial"),
      condicion: get("condicion"),
      consumo: get("consumo"),
      hora_llamada: get("hora_llamada"),
      licencia: get("licencia"),
      record: get("record"),
      filtro: (get("filtro") || (get("estado") ? "" : "REVISAR")).toUpperCase(),
      notas: get("notas"),
    });
  }
  return out;
}

export async function fetchLiveBotCandidates(options?: { force?: boolean }): Promise<LiveBotCandidate[]> {
  if (!options?.force && cache && Date.now() - cache.at < CACHE_TTL_MS) {
    return cache.rows;
  }
  const { sa, sheetId } = await getLiveBotConfig();
  const token = await getGoogleToken(sa);
  const entries = Object.entries(TABS) as Array<[LiveBotPlazaKey, { tab: string; label: string }]>;
  const all: LiveBotCandidate[] = [];
  for (const [plaza, meta] of entries) {
    const values = await fetchSheetRows(token, sheetId, meta.tab).catch(() => []);
    all.push(...mapRows(plaza, values));
  }
  cache = { at: Date.now(), rows: all };
  return all;
}

export function filterLiveBotCandidates(
  rows: LiveBotCandidate[],
  filters: LiveBotCandidateFilters = {}
): LiveBotCandidate[] {
  const plazas = filters.plazas && filters.plazas.length ? new Set(filters.plazas) : null;
  const filtro = (filters.filtro || "").trim().toUpperCase();
  const search = norm(filters.search);
  let result = rows.filter((row) => {
    if (plazas && !plazas.has(row.plaza)) return false;
    if (filtro && row.filtro !== filtro) return false;
    if (filters.from && (!row.fecha || row.fecha < filters.from)) return false;
    if (filters.to && (!row.fecha || row.fecha > filters.to)) return false;
    if (
      filters.pendingCall &&
      !(
        ["APROBADO", "REVISAR"].includes(row.filtro) &&
        !row.estado.trim()
      )
    ) {
      return false;
    }
    if (search) {
      const haystack = norm(
        [row.nombre, row.telefono, row.zona, row.notas, row.experiencia, row.plazaLabel].join(" ")
      );
      if (!haystack.includes(search)) return false;
    }
    return true;
  });
  result = result.sort((a, b) => {
    const fa = a.fecha || "";
    const fb = b.fecha || "";
    if (fa !== fb) return fb.localeCompare(fa);
    return a.nombre.localeCompare(b.nombre, "es");
  });
  const limit = filters.limit && filters.limit > 0 ? filters.limit : result.length;
  return result.slice(0, limit);
}

export function summarizeLiveBotCandidates(rows: LiveBotCandidate[]) {
  const byPlaza: Record<string, number> = {};
  const byFiltro: Record<string, number> = {};
  for (const row of rows) {
    byPlaza[row.plazaLabel] = (byPlaza[row.plazaLabel] || 0) + 1;
    const filtro = row.filtro || "SIN FILTRO";
    byFiltro[filtro] = (byFiltro[filtro] || 0) + 1;
  }
  return { total: rows.length, byPlaza, byFiltro };
}
