import { prisma } from "@/lib/prisma";
import {
  fetchLiveBotCandidates,
  filterLiveBotCandidates,
  summarizeLiveBotCandidates,
  type LiveBotCandidate,
  type LiveBotCandidateFilters,
  type LiveBotPlazaKey,
} from "@/lib/livebot-candidates";

/**
 * Herramientas de solo lectura para que LUNA responda con datos reales del
 * admin y del bot de candidatos. Solo Dueño, Admin y Jefe pueden consultar.
 */

type LunaRole = "DUENO" | "ADMIN" | "JEFE" | "EMPLEADO" | string;

export type LunaToolContext = {
  context: string;
  tools: string[];
};

const ALLOWED_ROLES = new Set(["DUENO", "ADMIN", "JEFE"]);
const GT_TIMEZONE = "America/Guatemala";

function normalizeText(value: string): string {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function guatemalaDate(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: GT_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function addDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

function startOfWeek(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const dayOfWeek = date.getUTCDay() || 7;
  return addDays(isoDate, -(dayOfWeek - 1));
}

function endOfMonth(isoDate: string): string {
  const [year, month] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

function parseDateToken(value: string, defaultYear: number): string | null {
  const match = value.match(/^(\d{1,2})[/\-.](\d{1,2})(?:[/\-.](\d{2,4}))?$/);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  let year = match[3] ? Number(match[3]) : defaultYear;
  if (year < 100) year += 2000;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const check = new Date(`${iso}T12:00:00Z`);
  return Number.isFinite(check.getTime()) && check.toISOString().slice(0, 10) === iso ? iso : null;
}

function parseDateRange(query: string): { from: string | null; to: string | null; label: string } {
  const normalized = normalizeText(query);
  const today = guatemalaDate();
  const currentYear = Number(today.slice(0, 4));

  const explicitDates = [...normalized.matchAll(/\b(\d{1,2}[/\-.]\d{1,2}(?:[/\-.]\d{2,4})?)\b/g)]
    .map((match) => parseDateToken(match[1], currentYear))
    .filter((value): value is string => Boolean(value));
  if (explicitDates.length >= 2) {
    const sorted = [...explicitDates].sort();
    return { from: sorted[0], to: sorted[sorted.length - 1], label: `${sorted[0]} a ${sorted[sorted.length - 1]}` };
  }
  if (explicitDates.length === 1) {
    return { from: explicitDates[0], to: explicitDates[0], label: explicitDates[0] };
  }
  if (/\bayer\b/.test(normalized)) {
    const d = addDays(today, -1);
    return { from: d, to: d, label: "ayer" };
  }
  if (/\bmanana\b/.test(normalized)) {
    const d = addDays(today, 1);
    return { from: d, to: d, label: "mañana" };
  }
  if (/\bhoy\b/.test(normalized)) {
    return { from: today, to: today, label: "hoy" };
  }
  if (/\bsemana pasada\b/.test(normalized)) {
    const monday = addDays(startOfWeek(today), -7);
    return { from: monday, to: addDays(monday, 6), label: "semana pasada" };
  }
  if (/\bproxima semana\b|\bsiguiente semana\b/.test(normalized)) {
    const monday = addDays(startOfWeek(today), 7);
    return { from: monday, to: addDays(monday, 6), label: "próxima semana" };
  }
  if (/\beste mes\b|\bdel mes\b/.test(normalized)) {
    const first = `${today.slice(0, 7)}-01`;
    return { from: first, to: endOfMonth(today), label: "este mes" };
  }
  if (/\bproximos?\s+(?:7|siete)\s+dias\b/.test(normalized)) {
    return { from: today, to: addDays(today, 7), label: "próximos 7 días" };
  }
  if (/\bsemana\b/.test(normalized)) {
    const monday = startOfWeek(today);
    return { from: monday, to: addDays(monday, 6), label: "esta semana" };
  }
  return { from: null, to: null, label: "todas las fechas" };
}

function rangeDates(from: string | null, to: string | null): { start?: Date; end?: Date } {
  return {
    ...(from ? { start: new Date(`${from}T00:00:00-06:00`) } : {}),
    ...(to ? { end: new Date(`${to}T23:59:59-06:00`) } : {}),
  };
}

function formatGtDate(value: Date | string | null | undefined): string {
  if (!value) return "sin fecha";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "sin fecha";
  return new Intl.DateTimeFormat("es-GT", {
    timeZone: GT_TIMEZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

function shortText(value: string | null | undefined, max = 100): string {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function detectPlazas(normalized: string): LiveBotPlazaKey[] {
  const plazas: LiveBotPlazaKey[] = [];
  if (/\bpiloto|\bconductor/.test(normalized)) plazas.push("piloto");
  if (/\baudio|\biluminacion|\bsonid/.test(normalized)) plazas.push("audio");
  if (/\blaser\b|\bmaquina/.test(normalized)) plazas.push("laser");
  if (/\bstaff\b|\bcarga\b/.test(normalized)) plazas.push("staff");
  if (/\bbodega\b|\bmantenimiento\b/.test(normalized)) plazas.push("bodega");
  return plazas;
}

function detectFiltro(query: string): string {
  const normalized = normalizeText(query);
  if (/\bno cumple\b|\brechazad/.test(normalized)) return "NO CUMPLE";
  if (/\baprobad/.test(normalized)) return "APROBADO";
  if (/\brevisar\b|\brevision\b/.test(normalized)) return "REVISAR";
  return "";
}

function detectPendingCall(query: string): boolean {
  return /\bpor llamar\b|\bpendientes? de llamar\b|\bfalta(n)? llamar\b|\bsin llamar\b/.test(
    normalizeText(query)
  );
}

function detectCandidateFilters(query: string): {
  filters: LiveBotCandidateFilters;
  label: string;
} {
  const normalized = normalizeText(query);
  const plazas = detectPlazas(normalized);
  const range = parseDateRange(query);
  const filtro = detectFiltro(query);
  const pendingCall = detectPendingCall(query);
  const filters: LiveBotCandidateFilters = {
    ...(plazas.length ? { plazas } : {}),
    ...(filtro ? { filtro } : {}),
    ...(range.from ? { from: range.from } : {}),
    ...(range.to ? { to: range.to } : {}),
    ...(pendingCall ? { pendingCall: true } : {}),
  };
  const parts = [
    plazas.length ? `plaza: ${plazas.join(", ")}` : "todas las plazas",
    filtro ? `filtro: ${filtro}` : "todos los filtros",
    pendingCall ? "pendientes de llamar" : "",
    range.from || range.to ? `fechas: ${range.label}` : "sin filtro de fecha",
  ].filter(Boolean);
  return { filters, label: parts.join("; ") };
}

function renderCandidateLine(candidate: LiveBotCandidate): string {
  const extras = [
    candidate.telefono ? `Tel: ${candidate.telefono}` : "",
    candidate.fecha ? `Fecha: ${candidate.fecha}` : "",
    candidate.zona ? `Zona: ${shortText(candidate.zona, 50)}` : "",
    candidate.hora_llamada ? `Llamar: ${candidate.hora_llamada}` : "",
    candidate.notas ? `Notas: ${shortText(candidate.notas, 110)}` : "",
  ].filter(Boolean);
  return `• [${candidate.plazaLabel}] ${candidate.nombre || "Sin nombre"} | Filtro: ${candidate.filtro || "SIN FILTRO"} | ${extras.join(" | ")}`;
}

async function candidatesContext(query: string, history: string[] = []): Promise<string> {
  try {
    const all = await fetchLiveBotCandidates();
    const currentNorm = normalizeText(query);
    const priorMessages = (history || []).filter(Boolean);
    const priorCandidateQueries = priorMessages.filter((item) =>
      /\bcandidat|\bconvocatoria|\bvacante|\bplaza|\bpiloto|\bconductor|\baudio|\biluminacion|\blaser\b|\bmaquina|\bllamar\b|\baprobad|\brevisar\b|\bno cumple\b/.test(
        normalizeText(item)
      )
    );

    const currentPlazas = detectPlazas(currentNorm);
    let previousPlazas: LiveBotPlazaKey[] = [];
    let previousRange: { from: string | null; to: string | null; label: string } | null = null;
    let previousFiltro = "";
    let previousPending = false;
    for (const previousQuery of [...priorCandidateQueries].reverse()) {
      if (!previousPlazas.length) {
        const found = detectPlazas(normalizeText(previousQuery));
        if (found.length) previousPlazas = found;
      }
      if (!previousRange) {
        const parsed = parseDateRange(previousQuery);
        if (parsed.from || parsed.to) previousRange = parsed;
      }
      if (!previousFiltro) previousFiltro = detectFiltro(previousQuery);
      if (!previousPending) previousPending = detectPendingCall(previousQuery);
    }
    const currentRange = parseDateRange(query);
    const range =
      currentRange.from || currentRange.to
        ? currentRange
        : previousRange
          ? previousRange
          : currentRange;
    const asksAll = /\btodos?\b|\btodas?\b|\bgeneral\b|\bcompleta?\b/.test(currentNorm);
    let filtro = detectFiltro(query);
    if (!filtro && !asksAll) {
      filtro = previousFiltro;
    }
    const pendingCall =
      detectPendingCall(query) || (!asksAll ? previousPending : false);
    const plazas = currentPlazas.length ? currentPlazas : previousPlazas;
    const filters: LiveBotCandidateFilters = {
      ...(plazas.length ? { plazas } : {}),
      ...(filtro ? { filtro } : {}),
      ...(range.from ? { from: range.from } : {}),
      ...(range.to ? { to: range.to } : {}),
      ...(pendingCall ? { pendingCall: true } : {}),
    };
    const filtered = filterLiveBotCandidates(all, filters);
    const allSummary = summarizeLiveBotCandidates(all);
    const filteredSummary = summarizeLiveBotCandidates(filtered);

    const formatContext = normalizeText([
      ...priorMessages.slice(-2),
      query,
    ].join(" "));
    const grouped = /\bseparad|\bpor filtro|\bagrupad|\ben orden|\bordenad/.test(formatContext);
    const fullList = /\blista completa|\blistado completo|\btodos los|\btodas las|\blistado\b|\blista\b/.test(formatContext);
    const maxList = grouped || fullList ? 80 : 15;
    const list = filtered.slice(0, maxList);

    const label = [
      plazas.length ? `plaza: ${plazas.join(", ")}` : "todas las plazas",
      filtro ? `filtro: ${filtro}` : "todos los filtros",
      pendingCall ? "pendientes de llamar" : "",
      range.from || range.to ? `fechas: ${range.label}` : "sin filtro de fecha",
    ].filter(Boolean).join("; ");

    const lines = [
      `--- BOT DE CANDIDATOS (Google Sheets, solo lectura) ---`,
      `Total general registrado: ${allSummary.total}`,
      `Distribución general por plaza: ${Object.entries(allSummary.byPlaza).map(([k, v]) => `${k}: ${v}`).join(" | ") || "sin datos"}`,
      `Distribución general por filtro: ${Object.entries(allSummary.byFiltro).map(([k, v]) => `${k}: ${v}`).join(" | ") || "sin datos"}`,
      `Consulta aplicada: ${label}`,
      `Resultados con filtro: ${filteredSummary.total}`,
      `Resultados por plaza: ${Object.entries(filteredSummary.byPlaza).map(([k, v]) => `${k}: ${v}`).join(" | ") || "ninguno"}`,
      `Resultados por filtro: ${Object.entries(filteredSummary.byFiltro).map(([k, v]) => `${k}: ${v}`).join(" | ") || "ninguno"}`,
    ];

    if (!filtered.length) {
      lines.push("No hay candidatos que coincidan con la consulta.");
    } else if (grouped || fullList) {
      const order = ["APROBADO", "REVISAR", "NO CUMPLE"];
      const visibleList = filtered.slice(0, maxList);
      const groups = new Map<string, LiveBotCandidate[]>();
      for (const candidate of visibleList) {
        const key = candidate.filtro || "SIN FILTRO";
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push(candidate);
      }
      const keys = [
        ...order.filter((key) => groups.has(key)),
        ...Array.from(groups.keys()).filter((key) => !order.includes(key)).sort(),
      ];
      lines.push(
        filtered.length > visibleList.length
          ? `Mostrando los primeros ${visibleList.length} de ${filtered.length} candidatos agrupados por filtro y ordenados alfabéticamente (indique fechas o plaza para acotar más):`
          : `LISTADO COMPLETO (${filtered.length}) agrupado por filtro y ordenado alfabéticamente:`
      );
      for (const key of keys) {
        const group = (groups.get(key) || []).sort((a, b) =>
          a.nombre.localeCompare(b.nombre, "es")
        );
        lines.push(`**${key} (${group.length})**`);
        lines.push(...group.map(renderCandidateLine));
      }
    } else {
      lines.push(
        filtered.length > list.length
          ? `Mostrando los primeros ${list.length} de ${filtered.length} candidatos (ordenados por fecha más reciente):`
          : "Candidatos encontrados:"
      );
      lines.push(...list.map(renderCandidateLine));
    }
    return lines.join("\n");
  } catch (error) {
    return `--- BOT DE CANDIDATOS ---\nNo se pudo leer la hoja de candidatos en este momento (${error instanceof Error ? error.message : "error de conexión con Google Sheets"}).`;
  }
}

async function inventoryContext(query: string): Promise<string> {
  const items = await prisma.inventoryItem.findMany({
    select: {
      name: true,
      category: true,
      quantity: true,
      repairQty: true,
      lostQty: true,
      status: true,
      warehouse: true,
      location: true,
    },
  });
  const byCategory = new Map<string, number>();
  const byStatus = new Map<string, number>();
  let totalUnits = 0;
  let available = 0;
  let repair = 0;
  let lost = 0;
  for (const item of items) {
    totalUnits += item.quantity;
    repair += item.repairQty || 0;
    lost += item.lostQty || 0;
    available += Math.max(0, item.quantity - (item.repairQty || 0) - (item.lostQty || 0));
    byCategory.set(item.category, (byCategory.get(item.category) || 0) + item.quantity);
    byStatus.set(item.status, (byStatus.get(item.status) || 0) + item.quantity);
  }
  const normalizedQuery = normalizeText(query);
  const stopwords = new Set([
    "dame", "cuantas", "cuantos", "hay", "inventario", "disponible", "disponibles", "stock",
    "reporte", "resumen", "sobre", "para", "cuales", "cual", "lista", "muestrame", "tengo",
    "sistema", "actual", "total", "favor", "por", "del", "las", "los", "una", "unos", "unas",
  ]);
  const tokens = normalizedQuery
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 4 && !stopwords.has(token))
    .map((token) => token.replace(/s$/, ""));
  const matching = tokens.length
    ? items
        .filter((item) => {
          const name = normalizeText(item.name);
          return tokens.some((token) => name.includes(token));
        })
        .slice(0, 12)
    : [];
  const lines = [
    `--- INVENTARIO DEL ADMIN ---`,
    `Registros de inventario: ${items.length} | Unidades totales: ${totalUnits} | Disponibles estimadas: ${available} | En reparación: ${repair} | Perdidas: ${lost}`,
    `Por categoría (unidades): ${Array.from(byCategory).map(([k, v]) => `${k}: ${v}`).join(" | ")}`,
    `Por estado (unidades): ${Array.from(byStatus).map(([k, v]) => `${k}: ${v}`).join(" | ")}`,
  ];
  if (matching.length) {
    lines.push(`Coincidencias con la consulta:`);
    for (const item of matching) {
      lines.push(
        `• ${item.name} | Cantidad: ${item.quantity} | Reparación: ${item.repairQty || 0} | Perdidas: ${item.lostQty || 0} | Estado: ${item.status} | Categoría: ${item.category} | Bodega: ${item.warehouse || item.location || "N/D"}`
      );
    }
  }
  return lines.join("\n");
}

async function ordersContext(query: string): Promise<string> {
  const range = parseDateRange(query);
  const today = guatemalaDate();
  const from = range.from || startOfWeek(today);
  const to = range.to || addDays(from, 6);
  const { start, end } = rangeDates(from, to);
  const orders = await prisma.order.findMany({
    where: {
      ...(start || end
        ? { eventDate: { ...(start ? { gte: start } : {}), ...(end ? { lte: end } : {}) } }
        : {}),
    },
    orderBy: [{ eventDate: "asc" }, { orderNumber: "asc" }],
    select: {
      orderNumber: true,
      eventName: true,
      clientName: true,
      eventLocation: true,
      eventDate: true,
      status: true,
      _count: { select: { items: true } },
    },
    take: 200,
  });
  const lines = [
    `--- CUADROS / PEDIDOS (${range.from || range.to ? range.label : `${from} a ${to}`}) ---`,
    `Total de cuadros en el rango: ${orders.length}`,
  ];
  if (!orders.length) {
    lines.push("No hay cuadros registrados en ese rango de fechas.");
    return lines.join("\n");
  }
  const byStatus = new Map<string, number>();
  for (const order of orders) byStatus.set(order.status, (byStatus.get(order.status) || 0) + 1);
  lines.push(`Por estado: ${Array.from(byStatus).map(([k, v]) => `${k}: ${v}`).join(" | ")}`);
  for (const order of orders.slice(0, 15)) {
    lines.push(
      `• #${order.orderNumber} ${order.eventName} | Cliente: ${order.clientName || "N/D"} | Fecha: ${formatGtDate(order.eventDate)} | Lugar: ${order.eventLocation || "N/D"} | Estado: ${order.status} | Ítems: ${order._count.items}`
    );
  }
  if (orders.length > 15) lines.push(`... y ${orders.length - 15} cuadros más.`);
  return lines.join("\n");
}

async function logisticsContext(query: string): Promise<string> {
  const range = parseDateRange(query);
  const today = guatemalaDate();
  const from = range.from || startOfWeek(today);
  const to = range.to || addDays(from, 6);
  const { start, end } = rangeDates(from, to);
  const orders = await prisma.order.findMany({
    where: start || end
      ? { eventDate: { ...(start ? { gte: start } : {}), ...(end ? { lte: end } : {}) } }
      : {},
    orderBy: [{ eventDate: "asc" }, { orderNumber: "asc" }],
    select: {
      orderNumber: true,
      eventName: true,
      eventDate: true,
      eventLocation: true,
      status: true,
      logisticsPlan: {
        select: {
          departureAt: true,
          arrivalAt: true,
          montageAt: true,
          eventStartAt: true,
          eventEndAt: true,
          dismantleAt: true,
          vehicleId: true,
          vehicleLabel: true,
          driverId: true,
          driverName: true,
          questions: true,
          status: true,
        },
      },
    },
    take: 100,
  });
  let complete = 0;
  let incomplete = 0;
  let withoutPlan = 0;
  const detailLines: string[] = [];
  for (const order of orders) {
    const plan = order.logisticsPlan;
    if (!plan) {
      withoutPlan += 1;
      detailLines.push(`• #${order.orderNumber} ${order.eventName} (${formatGtDate(order.eventDate)}): SIN PLAN DE LOGÍSTICA`);
      continue;
    }
    const missing = [
      !plan.departureAt && "salida",
      !plan.montageAt && "montaje",
      !plan.eventStartAt && "inicio del evento",
      !plan.eventEndAt && "fin del evento",
      !plan.dismantleAt && "desmontaje",
      !plan.vehicleId && !plan.vehicleLabel && "vehículo de equipo",
      !plan.driverId && !plan.driverName && "piloto de equipo",
    ].filter(Boolean) as string[];
    if (missing.length) {
      incomplete += 1;
      detailLines.push(
        `• #${order.orderNumber} ${order.eventName} (${formatGtDate(order.eventDate)}): faltan ${missing.join(", ")}${plan.questions ? " | preguntas: " + shortText(plan.questions, 120) : ""}`
      );
    } else {
      complete += 1;
    }
  }
  const lines = [
    `--- LOGÍSTICA DE CUADROS (${range.from || range.to ? range.label : `${from} a ${to}`}) ---`,
    `Cuadros en el rango: ${orders.length} | Con logística completa: ${complete} | Incompleta: ${incomplete} | Sin plan: ${withoutPlan}`,
  ];
  if (!orders.length) lines.push("No hay cuadros en ese rango de fechas.");
  else lines.push(...detailLines.slice(0, 15));
  if (detailLines.length > 15) lines.push(`... y ${detailLines.length - 15} cuadros más por revisar.`);
  return lines.join("\n");
}

async function quotesContext(query: string): Promise<string> {
  const normalized = normalizeText(query);
  const numberMatch = query.match(/\b(1\d{4})\b/);
  if (numberMatch) {
    const rows = await prisma.cotizacion.findMany({
      where: { quoteNumber: { contains: numberMatch[1] } },
      orderBy: [{ quoteNumber: "desc" }],
      take: 5,
      select: {
        quoteNumber: true,
        quoteDate: true,
        clientName: true,
        eventPlace: true,
        packageName: true,
        total: true,
        quoteCode: true,
      },
    });
    return [
      `--- COTIZACIONES (búsqueda ${numberMatch[1]}) ---`,
      ...(rows.length
        ? rows.map(
            (row) =>
              `• #${row.quoteNumber} | Fecha: ${row.quoteDate || "sin fecha"} | Cliente: ${row.clientName || "N/D"} | Lugar: ${row.eventPlace || "N/D"} | Paquete: ${row.packageName || "N/D"} | Total: Q${Number(row.total || 0).toLocaleString("es-GT", { minimumFractionDigits: 2 })}`
          )
        : ["No se encontró esa cotización."]),
    ].join("\n");
  }
  const [total, latest] = await Promise.all([
    prisma.cotizacion.count(),
    prisma.cotizacion.findMany({
      orderBy: [{ quoteNumber: "desc" }],
      take: 5,
      select: {
        quoteNumber: true,
        quoteDate: true,
        clientName: true,
        packageName: true,
        total: true,
      },
    }),
  ]);
  const lines = [`--- COTIZACIONES / HISTORIAL ---`, `Total de cotizaciones en el historial: ${total}`];
  if (/\bultimas?\b|\brecientes?\b|\bultima\b/.test(normalized) || total > 0) {
    lines.push("Últimas cotizaciones:");
    for (const row of latest) {
      lines.push(
        `• #${row.quoteNumber} | Fecha: ${row.quoteDate || "sin fecha"} | Cliente: ${row.clientName || "N/D"} | Paquete: ${row.packageName || "N/D"} | Total: Q${Number(row.total || 0).toLocaleString("es-GT", { minimumFractionDigits: 2 })}`
      );
    }
  }
  return lines.join("\n");
}

async function logLunaQuery(
  userId: string,
  channel: string,
  message: string,
  tools: string[]
) {
  try {
    await prisma.activity.create({
      data: {
        userId,
        action: "LUNA_CONSULTA",
        resource: channel,
        details: `LUNA consultó [${tools.join(", ")}] por ${channel}: "${shortText(message, 150)}"`,
      },
    });
  } catch {
    // El registro de auditoría no debe bloquear la respuesta a LUNA.
  }
}

export async function getLunaToolsContext(input: {
  user: { id: string; name?: string | null; role: LunaRole };
  message: string;
  channel: "WHATSAPP" | "ADMIN_CHAT";
  history?: string[];
}): Promise<LunaToolContext> {
  if (!ALLOWED_ROLES.has(String(input.user.role || "").toUpperCase())) {
    return { context: "", tools: [] };
  }
  const message = String(input.message || "").trim();
  if (!message) return { context: "", tools: [] };
  const history = (input.history || []).map((item) => String(item || "").trim()).filter(Boolean);
  const isCandidateQuery = (text: string) =>
    /\bcandidat|\bconvocatoria|\bvacante|\bplaza|\bfiltro\b|\bpor llamar\b|\baprobad|\brevisar\b|\bpiloto|\baudio|\biluminacion|\blaser\b/.test(
      normalizeText(text)
    );
  const previousDomainQuery =
    [...history]
      .reverse()
      .find((item) =>
        isCandidateQuery(item) ||
        /\binventario\b|\bstock\b|\bexistencia|\bcuadros?\b|\bpedidos?\b|\blogistica\b|\btrasieg|\bcotizacion|\bcotizador\b|\breporte general\b|\bresumen general\b/.test(
          normalizeText(item)
        )
      ) || "";
  const normalized = normalizeText(message);
  const detectionText = isCandidateQuery(message) ||
    /\binventario\b|\bstock\b|\bexistencia|\bcuadros?\b|\bpedidos?\b|\blogistica\b|\btrasieg|\bcotizacion|\bcotizador\b|\breporte general\b|\bresumen general\b/.test(
      normalized
    )
    ? message
    : `${previousDomainQuery} ${message}`;
  const normalizedDetection = normalizeText(detectionText);
  const wantsGeneral = /\breporte general\b|\bresumen general\b|\btodo el sistema\b/.test(normalizedDetection);
  const wantsCandidates = /\bcandidat|\bconvocatoria|\bvacante|\bplaza|\bfiltro\b|\bpor llamar\b|\baprobad|\brevisar\b|\bpiloto|\baudio|\biluminacion|\blaser\b|\blistado\b|\blista completa\b/.test(normalizedDetection);
  const wantsInventory = /\binventario\b|\bstock\b|\bexistencia|\bdisponib|\bfaltante|\brepuesto|\bequipo\b|\bconsola|\bparlante|\bmicrofono|\bluces?\b/.test(normalizedDetection);
  const wantsOrders = /\bcuadros?\b|\bpedidos?\b|\bcuadro de evento\b/.test(normalizedDetection);
  const wantsLogistics = /\blogistica\b|\btrasieg|\bcamion\b|\bruta\b|\btransporte\b|\bplan de logistica\b/.test(normalizedDetection);
  const wantsQuotes = /\bcotizacion|\bhistorial de cotizaciones|\bcotizador\b/.test(normalizedDetection);

  if (wantsGeneral) {
    const [inventory, orders, logistics, candidates] = await Promise.all([
      inventoryContext(message),
      ordersContext(message),
      logisticsContext(message),
      candidatesContext(message, history),
    ]);
    const tools = ["inventario", "cuadros", "logistica", "candidatos"];
    await logLunaQuery(input.user.id, input.channel, message, tools);
    return {
      tools,
      context: `Datos reales consultados el ${guatemalaDate()} (solo lectura):\n${[inventory, orders, logistics, candidates].join("\n\n")}`,
    };
  }

  const effectiveQuery = detectionText || message;
  const tasks: Array<Promise<string>> = [];
  const tools: string[] = [];
  if (wantsInventory) {
    tools.push("inventario");
    tasks.push(inventoryContext(effectiveQuery));
  }
  if (wantsLogistics) {
    tools.push("logistica");
    tasks.push(logisticsContext(effectiveQuery));
  } else if (wantsOrders) {
    tools.push("cuadros");
    tasks.push(ordersContext(effectiveQuery));
  }
  if (wantsCandidates) {
    tools.push("candidatos");
    tasks.push(candidatesContext(message, history));
  }
  if (wantsQuotes && !wantsCandidates) {
    tools.push("cotizaciones");
    tasks.push(quotesContext(effectiveQuery));
  }
  if (!tasks.length) return { context: "", tools: [] };
  const contexts = await Promise.all(tasks);
  await logLunaQuery(input.user.id, input.channel, message, tools);
  return {
    tools,
    context: `Datos reales consultados el ${guatemalaDate()} (solo lectura):\n${contexts.join("\n\n")}`,
  };
}

export { ALLOWED_ROLES as LUNA_REPORT_ROLES };
