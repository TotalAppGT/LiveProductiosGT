import { prisma } from "@/lib/prisma";
import { ACCESS_ACTIONS, gtStartOfToday, isTaskOverdue } from "@/lib/task-utils";
import {
  fetchLiveBotCandidates,
  filterLiveBotCandidates,
  summarizeLiveBotCandidates,
  type LiveBotCandidate,
  type LiveBotCandidateFilters,
  type LiveBotPlazaKey,
} from "@/lib/livebot-candidates";
import { compareOrders } from "@/lib/order-compare";

/**
 * Herramientas de solo lectura para el modo agente de LUNA.
 * LUNA (Dueño, Admin y Jefe) decide cuáles usar según la pregunta libre
 * del usuario; ninguna herramienta modifica datos del sistema ni del bot.
 */

export type LunaToolDefinition = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export type LunaToolResult = {
  tool: string;
  text: string;
};

const GT_TIMEZONE = "America/Guatemala";

function normalize(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function str(value: unknown): string {
  return String(value ?? "").trim();
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(parsed)));
}

function todayGT(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: GT_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function addDaysISO(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function startOfWeekISO(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const dayOfWeek = date.getUTCDay() || 7;
  return addDaysISO(isoDate, -(dayOfWeek - 1));
}

function startOfMonthISO(isoDate: string): string {
  return `${isoDate.slice(0, 7)}-01`;
}

function endOfMonthISO(isoDate: string): string {
  const [year, month] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

function parseIsoDate(value: unknown): string | null {
  const text = str(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const check = new Date(`${text}T12:00:00Z`);
  if (!Number.isFinite(check.getTime())) return null;
  return check.toISOString().slice(0, 10) === text ? text : null;
}

function isoStart(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00-06:00`);
}

function isoEnd(isoDate: string): Date {
  return new Date(`${isoDate}T23:59:59-06:00`);
}

function formatDate(value: Date | string | null | undefined): string {
  if (!value) return "sin fecha";
  const isoOnly = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = isoOnly ? new Date(`${value}T12:00:00Z`) : new Date(value);
  if (!Number.isFinite(date.getTime())) return "sin fecha";
  return new Intl.DateTimeFormat("es-GT", {
    timeZone: isoOnly ? "UTC" : GT_TIMEZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

function formatTime(value: Date | string | null | undefined): string {
  if (!value) return "sin hora";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "sin hora";
  return new Intl.DateTimeFormat("es-GT", {
    timeZone: GT_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
  }).format(date);
}

function money(value: unknown): string {
  const amount = Number(value ?? 0);
  const safe = Number.isFinite(amount) ? amount : 0;
  return `Q${safe.toLocaleString("es-GT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function trimText(value: unknown, max = 90): string {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function countMap(map: Map<string, number>): string {
  return Array.from(map)
    .sort((a, b) => b[1] - a[1])
    .map(([key, value]) => `${key}: ${value}`)
    .join(" | ");
}

function rangeFromArgs(args: Record<string, unknown>): {
  from: string | null;
  to: string | null;
  label: string;
} {
  const from = parseIsoDate(args.desde);
  const to = parseIsoDate(args.hasta);
  if (from && to) return { from, to, label: `${from} a ${to}` };
  if (from) return { from, to: from, label: from };
  if (to) return { from: to, to, label: to };
  return { from: null, to: null, label: "" };
}

function prismaDateRange(from: string | null, to: string | null): { gte?: Date; lte?: Date } | undefined {
  if (!from && !to) return undefined;
  return {
    ...(from ? { gte: isoStart(from) } : {}),
    ...(to ? { lte: isoEnd(to) } : {}),
  };
}

/* ------------------------------------------------------------------ */
/* CANDIDATOS                                                          */
/* ------------------------------------------------------------------ */

function candidateLine(candidate: LiveBotCandidate): string {
  const extras = [
    candidate.telefono ? `Tel: ${candidate.telefono}` : "",
    candidate.fecha ? `Fecha: ${formatDate(candidate.fecha)}` : "",
    candidate.zona ? `Zona: ${trimText(candidate.zona, 45)}` : "",
    candidate.hora_llamada ? `Llamar: ${candidate.hora_llamada}` : "",
    candidate.licencia ? `Lic: ${trimText(candidate.licencia, 30)}` : "",
    candidate.transporte ? `Transporte: ${trimText(candidate.transporte, 25)}` : "",
    candidate.notas ? `Notas: ${trimText(candidate.notas, 80)}` : "",
  ].filter(Boolean);
  return `• [${candidate.plazaLabel}] ${candidate.nombre || "Sin nombre"} | Filtro: ${candidate.filtro || "SIN FILTRO"} | ${extras.join(" | ")}`;
}

async function candidatesTool(args: Record<string, unknown>): Promise<string> {
  const all = await fetchLiveBotCandidates();
  const plazaRaw = normalize(str(args.plaza)).replace(/[^a-z]/g, "");
  const plazaAliases: Record<string, LiveBotPlazaKey> = {
    piloto: "piloto",
    pilotos: "piloto",
    conductor: "piloto",
    audio: "audio",
    iluminacion: "audio",
    tecnicoaudio: "audio",
    laser: "laser",
    maquinalaser: "laser",
    staff: "staff",
    carga: "staff",
    bodega: "bodega",
    mantenimiento: "bodega",
  };
  const plaza = plazaAliases[plazaRaw] || (["piloto", "audio", "laser", "staff", "bodega"].includes(plazaRaw) ? (plazaRaw as LiveBotPlazaKey) : undefined);
  const filtroRaw = normalize(str(args.filtro)).toUpperCase();
  const filtro = ["APROBADO", "REVISAR", "NO CUMPLE"].includes(filtroRaw)
    ? filtroRaw
    : filtroRaw.includes("NO CUMPLE") || filtroRaw.includes("RECHAZ")
      ? "NO CUMPLE"
      : filtroRaw.includes("APROB")
        ? "APROBADO"
        : filtroRaw.includes("REVIS")
          ? "REVISAR"
          : "";
  const from = parseIsoDate(args.desde);
  const to = parseIsoDate(args.hasta);
  const search = str(args.buscar);
  const pendingCall = args.pendientes_llamar === true;
  const agrupar = args.agrupar === true;
  const limite = clampInt(args.limite, 60, 1, 80);

  const filters: LiveBotCandidateFilters = {
    ...(plaza ? { plazas: [plaza] } : {}),
    ...(filtro ? { filtro } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(search ? { search } : {}),
    ...(pendingCall ? { pendingCall: true } : {}),
  };
  const filtered = filterLiveBotCandidates(all, filters);
  const allSummary = summarizeLiveBotCandidates(all);
  const filteredSummary = summarizeLiveBotCandidates(filtered);
  const today = todayGT();
  const todayCount = all.filter((item) => item.fecha === today).length;

  const label = [
    plaza ? `plaza: ${plaza}` : "todas las plazas",
    filtro ? `filtro: ${filtro}` : "todos los filtros",
    pendingCall ? "pendientes de llamar" : "",
    from || to ? `fechas: ${from || "inicio"} a ${to || "hoy"}` : "sin filtro de fecha",
    search ? `búsqueda: "${search}"` : "",
  ].filter(Boolean).join("; ");

  const lines = [
    `--- CANDIDATOS DEL BOT (Google Sheets, solo lectura) ---`,
    `Total general: ${allSummary.total} | Nuevos hoy (${formatDate(today)}): ${todayCount}`,
    `General por plaza: ${Object.entries(allSummary.byPlaza).map(([k, v]) => `${k}: ${v}`).join(" | ") || "sin datos"}`,
    `General por filtro: ${Object.entries(allSummary.byFiltro).map(([k, v]) => `${k}: ${v}`).join(" | ") || "sin datos"}`,
    `Consulta aplicada: ${label}`,
    `Coincidencias: ${filteredSummary.total}`,
    `Coincidencias por plaza: ${Object.entries(filteredSummary.byPlaza).map(([k, v]) => `${k}: ${v}`).join(" | ") || "ninguna"}`,
    `Coincidencias por filtro: ${Object.entries(filteredSummary.byFiltro).map(([k, v]) => `${k}: ${v}`).join(" | ") || "ninguna"}`,
  ];

  if (!filtered.length) {
    lines.push("No hay candidatos que coincidan con la consulta.");
    return lines.join("\n");
  }

  if (agrupar && !filtro) {
    const order = ["APROBADO", "REVISAR", "NO CUMPLE"];
    const sorted = [...filtered].sort((a, b) => {
      const fa = order.indexOf(a.filtro || "");
      const fb = order.indexOf(b.filtro || "");
      const oa = fa === -1 ? 99 : fa;
      const ob = fb === -1 ? 99 : fb;
      if (oa !== ob) return oa - ob;
      return a.nombre.localeCompare(b.nombre, "es");
    });
    const visible = sorted.slice(0, limite);
    const groups = new Map<string, LiveBotCandidate[]>();
    for (const candidate of visible) {
      const key = candidate.filtro || "SIN FILTRO";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(candidate);
    }
    lines.push(
      filtered.length > visible.length
        ? `LISTADO: mostrando ${visible.length} de ${filtered.length} candidatos, agrupados por filtro y ordenados alfabéticamente. Indica plaza, filtro o fechas para acotar.`
        : `LISTADO COMPLETO (${visible.length}) agrupado por filtro y ordenado alfabéticamente:`
    );
    for (const [key, group] of groups) {
      lines.push(`${key} (${group.length}):`);
      lines.push(...group.map(candidateLine));
    }
  } else {
    const visible = filtered.slice(0, limite);
    lines.push(
      filtered.length > visible.length
        ? `Mostrando ${visible.length} de ${filtered.length} candidatos (ordenados por fecha más reciente). Indica plaza, filtro o fechas para acotar.`
        : `Candidatos encontrados (${visible.length}):`
    );
    lines.push(...visible.map(candidateLine));
  }

  return lines.join("\n");
}

/* ------------------------------------------------------------------ */
/* INVENTARIO                                                          */
/* ------------------------------------------------------------------ */

async function inventoryTool(args: Record<string, unknown>): Promise<string> {
  const items = await prisma.inventoryItem.findMany({
    select: {
      name: true,
      section: true,
      category: true,
      quantity: true,
      repairQty: true,
      lostQty: true,
      status: true,
      warehouse: true,
      location: true,
      notes: true,
      unitValue: true,
      minStock: true,
    },
  });
  const search = normalize(str(args.buscar));
  const categoria = normalize(str(args.categoria));
  const bodega = normalize(str(args.bodega));
  const estado = normalize(str(args.estado));
  const soloDisponibles = args.solo_disponibles === true;
  const soloEnTaller = args.solo_en_taller === true;
  const soloPerdidos = args.solo_perdidos === true;
  const limite = clampInt(args.limite, 20, 1, 80);

  let totalUnits = 0;
  let availableUnits = 0;
  let repairUnits = 0;
  let lostUnits = 0;
  const byCategory = new Map<string, number>();
  const byWarehouse = new Map<string, number>();
  const byStatus = new Map<string, number>();
  const matches: typeof items = [];

  for (const item of items) {
    const available = Math.max(0, item.quantity - (item.repairQty || 0) - (item.lostQty || 0));
    totalUnits += item.quantity;
    availableUnits += available;
    repairUnits += item.repairQty || 0;
    lostUnits += item.lostQty || 0;
    byCategory.set(item.category, (byCategory.get(item.category) || 0) + item.quantity);
    const warehouse = item.warehouse || item.location || "N/D";
    byWarehouse.set(warehouse, (byWarehouse.get(warehouse) || 0) + item.quantity);
    byStatus.set(item.status, (byStatus.get(item.status) || 0) + item.quantity);

    if (categoria && normalize(item.category) !== categoria && !normalize(item.category).includes(categoria)) continue;
    if (bodega && !normalize(warehouse).includes(bodega)) continue;
    if (estado && normalize(item.status) !== estado && !normalize(item.status).includes(estado)) continue;
    if (soloDisponibles && (available <= 0 || ["EN_REPARACION", "PERDIDO"].includes(item.status))) continue;
    if (soloEnTaller && (item.repairQty || 0) <= 0) continue;
    if (soloPerdidos && (item.lostQty || 0) <= 0) continue;
    if (search) {
      const haystack = normalize([item.name, item.section, item.notes, item.category, warehouse].join(" "));
      if (!haystack.includes(search)) continue;
    }
    matches.push(item);
  }

  const lines = [
    `--- INVENTARIO DEL ADMIN ---`,
    `Registros: ${items.length} | Unidades totales: ${totalUnits} | Disponibles estimadas: ${availableUnits} | En reparación: ${repairUnits} | Perdidas: ${lostUnits}`,
    `Por categoría (unidades): ${countMap(byCategory)}`,
    `Por bodega/ubicación (unidades): ${countMap(byWarehouse)}`,
    `Por estado (unidades): ${countMap(byStatus)}`,
  ];

  const filtersLabel = [
    search ? `texto: "${str(args.buscar)}"` : "",
    categoria ? `categoría: ${str(args.categoria)}` : "",
    bodega ? `bodega: ${str(args.bodega)}` : "",
    estado ? `estado: ${str(args.estado)}` : "",
    soloDisponibles ? "solo disponibles" : "",
    soloEnTaller ? "solo en taller (en reparación)" : "",
    soloPerdidos ? "solo perdidos" : "",
  ].filter(Boolean).join("; ");
  if (filtersLabel) lines.push(`Filtros aplicados: ${filtersLabel}`);

  if (filtersLabel || matches.length !== items.length) {
    lines.push(`Coincidencias: ${matches.length}`);
    if (!matches.length) {
      lines.push("No hay equipos de inventario que coincidan con la consulta.");
    } else {
      const visible = matches.slice(0, limite);
      if (matches.length > visible.length) {
        lines.push(`Mostrando ${visible.length} de ${matches.length} coincidencias.`);
      }
      for (const item of visible) {
        const available = Math.max(0, item.quantity - (item.repairQty || 0) - (item.lostQty || 0));
        lines.push(
          `• ${item.name} | Cantidad: ${item.quantity} | Disponible: ${available} | Reparación: ${item.repairQty || 0} | Perdidas: ${item.lostQty || 0} | Estado: ${item.status} | Categoría: ${item.category} | Bodega: ${item.warehouse || item.location || "N/D"}${item.section ? ` | Sección: ${item.section}` : ""}${item.minStock > 0 ? ` | Stock mín.: ${item.minStock}` : ""}${item.unitValue ? ` | Valor unit.: ${money(item.unitValue)}` : ""}`
        );
      }
    }
  }
  return lines.join("\n");
}

/* ------------------------------------------------------------------ */
/* CUADROS / PEDIDOS                                                   */
/* ------------------------------------------------------------------ */

async function ordersTool(args: Record<string, unknown>): Promise<string> {
  const range = rangeFromArgs(args);
  const estado = str(args.estado).toUpperCase();
  const search = normalize(str(args.buscar));
  const limite = clampInt(args.limite, 25, 1, 80);
  const eventDate = prismaDateRange(range.from, range.to);

  const orders = await prisma.order.findMany({
    where: {
      ...(eventDate ? { eventDate } : {}),
      ...(estado ? { status: { contains: estado, mode: "insensitive" } } : {}),
    },
    orderBy: [{ eventDate: "asc" }, { orderNumber: "asc" }],
    select: {
      orderNumber: true,
      eventName: true,
      clientName: true,
      eventLocation: true,
      eventDate: true,
      status: true,
      logisticsPlan: { select: { status: true, departureAt: true, vehicleLabel: true, driverName: true } },
      _count: { select: { items: true } },
    },
  });
  const filtered = search
    ? orders.filter((order) =>
        normalize([order.eventName, order.clientName, order.eventLocation].join(" ")).includes(search)
      )
    : orders;

  const byStatus = new Map<string, number>();
  for (const order of filtered) byStatus.set(order.status, (byStatus.get(order.status) || 0) + 1);

  const lines = [
    `--- CUADROS / PEDIDOS DE EQUIPO ---`,
    range.from || range.to
      ? `Rango de evento: ${range.label}`
      : `Sin filtro de fecha (todos los cuadros registrados)`,
    `Cuadros que coinciden: ${filtered.length}${search ? ` | búsqueda: "${str(args.buscar)}"` : ""}${estado ? ` | estado: ${estado}` : ""}`,
    `Por estado: ${countMap(byStatus) || "ninguno"}`,
  ];
  if (!filtered.length) {
    lines.push("No hay cuadros que coincidan con la consulta.");
    return lines.join("\n");
  }
  const visible = filtered.slice(0, limite);
  if (filtered.length > visible.length) lines.push(`Mostrando ${visible.length} de ${filtered.length} cuadros.`);
  for (const order of visible) {
    const plan = order.logisticsPlan;
    lines.push(
      `• #${order.orderNumber} ${order.eventName} | Cliente: ${order.clientName || "N/D"} | Fecha evento: ${formatDate(order.eventDate)} | Lugar: ${order.eventLocation || "N/D"} | Estado: ${order.status} | Ítems: ${order._count.items} | Logística: ${plan ? plan.status || "con plan" : "SIN PLAN"}`
    );
  }
  return lines.join("\n");
}

/* ------------------------------------------------------------------ */
/* LOGÍSTICA                                                           */
/* ------------------------------------------------------------------ */

async function logisticsTool(args: Record<string, unknown>): Promise<string> {
  const today = todayGT();
  const range = rangeFromArgs(args);
  const from = range.from || startOfWeekISO(today);
  const to = range.to || addDaysISO(from, 6);
  const search = normalize(str(args.buscar));
  const limite = clampInt(args.limite, 20, 1, 60);
  const eventDate = prismaDateRange(from, to);

  const orders = await prisma.order.findMany({
    where: { ...(eventDate ? { eventDate } : {}) },
    orderBy: [{ eventDate: "asc" }, { orderNumber: "asc" }],
    select: {
      orderNumber: true,
      eventName: true,
      clientName: true,
      eventDate: true,
      eventLocation: true,
      status: true,
      logisticsPlan: {
        select: {
          reunionAt: true,
          departureAt: true,
          arrivalAt: true,
          montageAt: true,
          soundcheckAt: true,
          eventStartAt: true,
          eventEndAt: true,
          dismantleAt: true,
          vehicleId: true,
          vehicleLabel: true,
          driverId: true,
          driverName: true,
          staffVehicleLabel: true,
          staffDriverName: true,
          musicianVehicleLabel: true,
          musicianDriverName: true,
          questions: true,
          notes: true,
          status: true,
        },
      },
    },
  });
  const filtered = search
    ? orders.filter((order) =>
        normalize([order.eventName, order.clientName, order.eventLocation].join(" ")).includes(search)
      )
    : orders;

  let complete = 0;
  let incomplete = 0;
  let withoutPlan = 0;
  const details: string[] = [];
  for (const order of filtered) {
    const plan = order.logisticsPlan;
    const title = `#${order.orderNumber} ${order.eventName} (${formatDate(order.eventDate)})`;
    if (!plan) {
      withoutPlan += 1;
      details.push(`• ${title}: SIN PLAN DE LOGÍSTICA`);
      continue;
    }
    const missing = [
      !plan.departureAt && "hora de salida",
      !plan.montageAt && "hora de montaje",
      !plan.eventStartAt && "inicio del evento",
      !plan.eventEndAt && "fin del evento",
      !plan.dismantleAt && "desmontaje",
      !plan.vehicleId && !plan.vehicleLabel && "vehículo de equipo",
      !plan.driverId && !plan.driverName && "piloto de equipo",
    ].filter(Boolean) as string[];
    if (missing.length) {
      incomplete += 1;
      details.push(
        `• ${title}: faltan ${missing.join(", ")}${plan.vehicleLabel ? ` | Vehículo: ${plan.vehicleLabel}` : ""}${plan.driverName ? ` | Piloto: ${plan.driverName}` : ""}${plan.departureAt ? ` | Salida: ${plan.departureAt}` : ""}${plan.questions ? ` | Preguntas: ${trimText(plan.questions, 140)}` : ""}`
      );
    } else {
      complete += 1;
      details.push(
        `• ${title}: COMPLETA | Salida: ${plan.departureAt || "N/D"} | Montaje: ${plan.montageAt || "N/D"} | Vehículo: ${plan.vehicleLabel || "N/D"} | Piloto: ${plan.driverName || "N/D"}${plan.vehicleLabel ? "" : ""}`
      );
    }
  }

  const lines = [
    `--- LOGÍSTICA DE CUADROS (${range.label || `${from} a ${to}`}) ---`,
    `Cuadros en el rango: ${filtered.length} | Con logística completa: ${complete} | Incompleta: ${incomplete} | Sin plan: ${withoutPlan}`,
  ];
  if (!filtered.length) {
    lines.push("No hay cuadros en ese rango de fechas.");
    return lines.join("\n");
  }
  const visible = details.slice(0, limite);
  lines.push(...visible);
  if (details.length > visible.length) lines.push(`... y ${details.length - visible.length} cuadros más.`);
  return lines.join("\n");
}

/* ------------------------------------------------------------------ */
/* COTIZACIONES                                                        */
/* ------------------------------------------------------------------ */

async function quotesTool(args: Record<string, unknown>): Promise<string> {
  const numero = str(args.numero).replace(/[^\d]/g, "");
  const cliente = str(args.cliente);
  const range = rangeFromArgs(args);
  const limite = clampInt(args.limite, 10, 1, 40);

  const where: Record<string, unknown> = {};
  if (numero) where.quoteNumber = { contains: numero };
  if (cliente) where.clientName = { contains: cliente, mode: "insensitive" };
  if (range.from || range.to) {
    where.quoteDate = {
      ...(range.from ? { gte: range.from } : {}),
      ...(range.to ? { lte: range.to } : {}),
    };
  }

  const [total, aggregate, rows] = await Promise.all([
    prisma.cotizacion.count(),
    prisma.cotizacion.aggregate({ where: where as never, _count: { _all: true }, _sum: { total: true } }),
    prisma.cotizacion.findMany({
      where: where as never,
      orderBy: [{ quoteNumber: "desc" }],
      take: limite,
      select: {
        quoteNumber: true,
        quoteDate: true,
        eventDate: true,
        clientName: true,
        eventPlace: true,
        packageName: true,
        serviceName: true,
        total: true,
      },
    }),
  ]);

  const filtersLabel = [
    numero ? `número contiene ${numero}` : "",
    cliente ? `cliente contiene "${cliente}"` : "",
    range.from || range.to ? `fecha de cotización: ${range.label}` : "",
  ].filter(Boolean).join("; ");

  const lines = [
    `--- COTIZACIONES / HISTORIAL ---`,
    `Total en el historial: ${total}`,
    filtersLabel ? `Filtros: ${filtersLabel}` : "Sin filtros (mostrando las más recientes)",
    `Coincidencias: ${aggregate._count._all} | Suma de totales de coincidencias: ${money(aggregate._sum.total)}`,
  ];
  if (!rows.length) {
    lines.push("No se encontraron cotizaciones con esos criterios.");
    return lines.join("\n");
  }
  if (aggregate._count._all > rows.length) {
    lines.push(`Mostrando las ${rows.length} más recientes de ${aggregate._count._all} coincidencias.`);
  }
  for (const row of rows) {
    lines.push(
      `• #${row.quoteNumber} | Fecha cotización: ${row.quoteDate ? formatDate(row.quoteDate) : "sin fecha"} | Fecha evento: ${row.eventDate ? formatDate(row.eventDate) : "sin fecha"} | Cliente: ${row.clientName || "N/D"} | Lugar: ${row.eventPlace || "N/D"} | Paquete/Servicio: ${row.packageName || row.serviceName || "N/D"} | Total: ${money(row.total)}`
    );
  }
  return lines.join("\n");
}

/* ------------------------------------------------------------------ */
/* TAREAS                                                              */
/* ------------------------------------------------------------------ */

type TaskMini = {
  title: string;
  status: string;
  priority: string;
  category: string;
  dueDate: Date | null;
  type: string;
  frequency: string | null;
  dayOfWeek: string | null;
  assignedTo: { name: string } | null;
};

async function tasksTool(args: Record<string, unknown>): Promise<string> {
  const usuario = str(args.usuario);
  const estadoRaw = str(args.estado).toUpperCase();
  const estado = ["PENDIENTE", "EN_PROCESO", "COMPLETADA", "REPROGRAMADA", "CANCELADA"].includes(estadoRaw)
    ? estadoRaw
    : "";
  const prioridadRaw = str(args.prioridad).toUpperCase();
  const prioridad = ["BAJA", "MEDIA", "ALTA", "URGENTE"].includes(prioridadRaw) ? prioridadRaw : "";
  const search = str(args.buscar);
  const range = rangeFromArgs(args);
  const vencidas = args.vencidas === true;
  const limite = clampInt(args.limite, 25, 1, 80);

  const baseWhere: Record<string, unknown> = {};
  if (usuario) baseWhere.assignedTo = { name: { contains: usuario, mode: "insensitive" } };
  if (prioridad) baseWhere.priority = prioridad;
  if (search) baseWhere.title = { contains: search, mode: "insensitive" };
  const dueRange = prismaDateRange(range.from, range.to);
  if (dueRange) baseWhere.dueDate = dueRange;

  const [statusGroups, activeTasks, matchingTasks] = await Promise.all([
    prisma.task.groupBy({
      by: ["status"],
      where: baseWhere as never,
      _count: { _all: true },
    }),
    prisma.task.findMany({
      where: { ...baseWhere, status: { in: ["PENDIENTE", "EN_PROCESO"] } } as never,
      select: {
        title: true,
        status: true,
        priority: true,
        category: true,
        dueDate: true,
        type: true,
        frequency: true,
        dayOfWeek: true,
        assignedTo: { select: { name: true } },
      },
    }),
    prisma.task.findMany({
      where: { ...baseWhere, ...(estado ? { status: estado } : {}) } as never,
      orderBy: [{ dueDate: "asc" }, { priority: "desc" }],
      take: vencidas ? 3000 : limite,
      select: {
        title: true,
        status: true,
        priority: true,
        category: true,
        dueDate: true,
        type: true,
        frequency: true,
        dayOfWeek: true,
        assignedTo: { select: { name: true } },
      },
    }),
  ]);

  const statusCounts = new Map<string, number>();
  for (const group of statusGroups) statusCounts.set(String(group.status), group._count._all);

  const overdueList = (activeTasks as TaskMini[]).filter((task) => isTaskOverdue(task as never));
  overdueList.sort((a, b) => {
    const ta = a.dueDate ? new Date(a.dueDate).getTime() : 0;
    const tb = b.dueDate ? new Date(b.dueDate).getTime() : 0;
    return ta - tb;
  });

  let list: TaskMini[] = matchingTasks as TaskMini[];
  if (vencidas) {
    list = overdueList.filter((task) => {
      if (estado && task.status !== estado) return false;
      return true;
    });
  }

  const totalMatching = statusGroups.reduce((sum, group) => sum + group._count._all, 0);
  const filtersLabel = [
    usuario ? `asignadas a "${usuario}"` : "",
    estado ? `estado ${estado}` : "",
    prioridad ? `prioridad ${prioridad}` : "",
    search ? `título contiene "${search}"` : "",
    range.from || range.to ? `vence: ${range.label}` : "",
    vencidas ? "solo vencidas" : "",
  ].filter(Boolean).join("; ");

  const lines = [
    `--- TAREAS DEL SISTEMA ---`,
    `Filtros: ${filtersLabel || "sin filtros"}`,
    `Total que coincide: ${totalMatching} | ${countMap(statusCounts) || "sin tareas"}`,
    `Vencidas activas (pendientes/en proceso, según reglas del sistema): ${overdueList.length}`,
  ];

  if (!list.length) {
    lines.push(vencidas ? "No hay tareas vencidas con esos criterios." : "No hay tareas que coincidan.");
    return lines.join("\n");
  }
  const visible = list.slice(0, limite);
  lines.push(
    list.length > visible.length
      ? `Mostrando ${visible.length} de ${list.length} tareas.`
      : `Tareas (${visible.length}):`
  );
  for (const task of visible) {
    const overdue = isTaskOverdue(task as never);
    lines.push(
      `• ${task.assignedTo?.name || "Sin asignar"}: ${task.title} | Estado: ${task.status}${overdue ? " (VENCIDA)" : ""} | Prioridad: ${task.priority} | Vence: ${formatDate(task.dueDate)} | Categoría: ${task.category}${task.type === "FIJA" ? ` | Fija ${task.frequency || ""}${task.dayOfWeek ? ` ${task.dayOfWeek}` : ""}`.trimEnd() : ""}`
    );
  }
  return lines.join("\n");
}

/* ------------------------------------------------------------------ */
/* EVENTOS (módulo Eventos)                                            */
/* ------------------------------------------------------------------ */

async function eventsTool(args: Record<string, unknown>): Promise<string> {
  const range = rangeFromArgs(args);
  const estadoRaw = str(args.estado).toUpperCase();
  const estado = ["COTIZACION", "CONFIRMADO", "EN_PROGRESO", "COMPLETADO", "CANCELADO"].includes(estadoRaw)
    ? estadoRaw
    : "";
  const search = str(args.buscar);
  const limite = clampInt(args.limite, 15, 1, 50);
  const dateRange = prismaDateRange(range.from, range.to);

  const where: Record<string, unknown> = {};
  if (dateRange) where.date = dateRange;
  if (estado) where.status = estado;
  if (search) {
    where.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { clientName: { contains: search, mode: "insensitive" } },
      { location: { contains: search, mode: "insensitive" } },
    ];
  }
  const events = await prisma.event.findMany({
    where: where as never,
    orderBy: { date: "asc" },
    take: limite,
    select: {
      name: true,
      clientName: true,
      date: true,
      location: true,
      status: true,
      responsible: { select: { name: true } },
      planner: { select: { name: true } },
    },
  });
  const total = await prisma.event.count({ where: where as never });
  const lines = [
    `--- EVENTOS (módulo Eventos del admin) ---`,
    `Eventos que coinciden: ${total}${range.from || range.to ? ` | rango: ${range.label}` : ""}${estado ? ` | estado: ${estado}` : ""}${search ? ` | búsqueda: "${search}"` : ""}`,
  ];
  if (!total) {
    lines.push("No hay eventos registrados en el módulo Eventos con esos criterios. Nota: los eventos operativos con equipo y logística se manejan en Cuadros/Pedidos.");
    return lines.join("\n");
  }
  for (const event of events) {
    lines.push(
      `• ${event.name} | Cliente: ${event.clientName} | Fecha: ${formatDate(event.date)} | Lugar: ${event.location || "N/D"} | Estado: ${event.status} | Responsable: ${event.responsible?.name || event.planner?.name || "N/D"}`
    );
  }
  return lines.join("\n");
}

/* ------------------------------------------------------------------ */
/* EQUIPO / ACCESOS                                                    */
/* ------------------------------------------------------------------ */

async function teamTool(args: Record<string, unknown>): Promise<string> {
  const usuario = str(args.usuario);
  const dayStart = gtStartOfToday();
  const [users, activeTasks, accessGroups] = await Promise.all([
    prisma.user.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, role: true, position: true, whatsappNumber: true, phone: true },
    }),
    prisma.task.findMany({
      where: { status: { in: ["PENDIENTE", "EN_PROCESO"] }, assignedToId: { not: null } },
      select: {
        assignedToId: true,
        title: true,
        status: true,
        priority: true,
        category: true,
        dueDate: true,
        type: true,
        frequency: true,
        dayOfWeek: true,
        assignedTo: { select: { name: true } },
      },
    }),
    prisma.activity.groupBy({
      by: ["userId"],
      where: { createdAt: { gte: dayStart }, action: { in: [...ACCESS_ACTIONS] } },
      _count: { _all: true },
      _max: { createdAt: true },
    }),
  ]);

  const accessMap = new Map(accessGroups.map((group) => [group.userId, { count: group._count._all, last: group._max.createdAt }]));
  const pendingByUser = new Map<string, { pending: number; overdue: number }>();
  for (const task of activeTasks) {
    const key = task.assignedToId || "";
    if (!key) continue;
    const entry = pendingByUser.get(key) || { pending: 0, overdue: 0 };
    entry.pending += 1;
    if (isTaskOverdue(task as never)) entry.overdue += 1;
    pendingByUser.set(key, entry);
  }

  const search = normalize(usuario);
  const withAccess = users.filter((user) => (accessMap.get(user.id)?.count || 0) > 0).length;
  const withoutAccess = users.filter((user) => (accessMap.get(user.id)?.count || 0) === 0);
  const selected = search ? users.filter((user) => normalize(user.name).includes(search)) : users;

  const lines = [
    `--- EQUIPO Y ACCESOS (${formatDate(todayGT())}) ---`,
    `Usuarios activos: ${users.length} | Con acceso hoy: ${withAccess} | Sin acceso hoy: ${withoutAccess.length}`,
    `Sin acceso hoy: ${withoutAccess.map((user) => user.name).join(", ") || "ninguno"}`,
    usuario ? `Filtro por nombre: "${usuario}" → ${selected.length} coincidencia(s)` : "",
  ].filter(Boolean);

  if (!selected.length) {
    lines.push("No encontré usuarios con ese nombre.");
    return lines.join("\n");
  }
  for (const user of selected) {
    const access = accessMap.get(user.id);
    const pending = pendingByUser.get(user.id) || { pending: 0, overdue: 0 };
    lines.push(
      `• ${user.name} (${user.role}${user.position ? `, ${user.position}` : ""}) | Tareas pendientes: ${pending.pending}${pending.overdue ? ` (vencidas: ${pending.overdue})` : ""} | Accesos hoy: ${access?.count || 0}/4${access?.last ? ` | Último acceso: ${formatTime(access.last)}` : ""}`
    );
  }
  return lines.join("\n");
}

/* ------------------------------------------------------------------ */
/* FINANZAS: COBROS, COMPRAS, CARGOS, INGRESOS                         */
/* ------------------------------------------------------------------ */

async function financeTool(args: Record<string, unknown>): Promise<string> {
  const range = rangeFromArgs(args);
  const limite = clampInt(args.limite, 12, 1, 40);
  const todayStart = gtStartOfToday();
  const incomeRange = prismaDateRange(range.from, range.to);

  const [
    cobrosGroup,
    overdueCobros,
    pendingCobros,
    purchasesGroup,
    pendingPurchases,
    chargesGroup,
    pendingCharges,
    incomeAggregate,
  ] = await Promise.all([
    prisma.cobro.groupBy({ by: ["status"], _count: { _all: true }, _sum: { amount: true } }),
    prisma.cobro.aggregate({
      where: { status: { in: ["PENDIENTE", "PARCIAL"] }, dueDate: { lt: todayStart } },
      _count: { _all: true },
      _sum: { amount: true },
    }),
    prisma.cobro.findMany({
      where: { status: { in: ["PENDIENTE", "PARCIAL"] } },
      orderBy: [{ dueDate: "asc" }, { amount: "desc" }],
      take: limite,
      select: {
        clientName: true,
        amount: true,
        status: true,
        dueDate: true,
        invoiceNumber: true,
        event: { select: { name: true } },
        assignedTo: { select: { name: true } },
      },
    }),
    prisma.purchase.groupBy({ by: ["status"], _count: { _all: true }, _sum: { amount: true } }),
    prisma.purchase.findMany({
      where: { status: "PENDIENTE" },
      orderBy: [{ priority: "desc" }, { dueDate: "asc" }],
      take: limite,
      select: {
        title: true,
        amount: true,
        provider: true,
        category: true,
        priority: true,
        dueDate: true,
        assignedTo: { select: { name: true } },
      },
    }),
    prisma.internalCharge.groupBy({ by: ["status"], _count: { _all: true }, _sum: { amount: true } }),
    prisma.internalCharge.findMany({
      where: { status: "POR_COBRAR" },
      orderBy: { createdAt: "desc" },
      take: limite,
      select: {
        itemName: true,
        amount: true,
        responsible: { select: { name: true } },
        reason: true,
        createdAt: true,
      },
    }),
    prisma.incomeRecord.aggregate({
      where: incomeRange ? { createdAt: incomeRange } : {},
      _count: { _all: true },
      _sum: { amount: true },
    }),
  ]);

  const cobrosSummary = cobrosGroup
    .map((group) => `${group.status}: ${group._count._all} (${money(group._sum.amount)})`)
    .join(" | ");
  const purchasesSummary = purchasesGroup
    .map((group) => `${group.status}: ${group._count._all} (${money(group._sum.amount)})`)
    .join(" | ");
  const chargesSummary = chargesGroup
    .map((group) => `${group.status}: ${group._count._all} (${money(group._sum.amount)})`)
    .join(" | ");

  const lines = [
    `--- FINANZAS DEL SISTEMA (solo lectura) ---`,
    `Cobros: ${cobrosSummary || "sin registros"}`,
    `Cobros vencidos (pendientes/parciales con fecha anterior a hoy): ${overdueCobros._count._all} por ${money(overdueCobros._sum.amount)}`,
    `Compras: ${purchasesSummary || "sin registros"}`,
    `Cargos internos: ${chargesSummary || "sin registros"}`,
    `Ingresos registrados${range.from || range.to ? ` (${range.label})` : " (histórico completo)"}: ${incomeAggregate._count._all} por ${money(incomeAggregate._sum.amount)}`,
  ];

  if (pendingCobros.length) {
    lines.push(`Cobros pendientes/parciales (${pendingCobros.length} mostrados):`);
    for (const cobro of pendingCobros) {
      lines.push(
        `• ${cobro.clientName} | ${money(cobro.amount)} | ${cobro.status} | Vence: ${formatDate(cobro.dueDate)}${cobro.event?.name ? ` | Evento: ${cobro.event.name}` : ""}${cobro.assignedTo?.name ? ` | Responsable: ${cobro.assignedTo.name}` : ""}${cobro.invoiceNumber ? ` | Factura: ${cobro.invoiceNumber}` : ""}`
      );
    }
  }
  if (pendingPurchases.length) {
    lines.push(`Compras pendientes (${pendingPurchases.length} mostradas):`);
    for (const purchase of pendingPurchases) {
      lines.push(
        `• ${purchase.title} | ${purchase.amount != null ? money(purchase.amount) : "monto N/D"} | Prioridad: ${purchase.priority} | Vence: ${formatDate(purchase.dueDate)}${purchase.provider ? ` | Proveedor: ${purchase.provider}` : ""}${purchase.assignedTo?.name ? ` | Encargado: ${purchase.assignedTo.name}` : ""}`
      );
    }
  }
  if (pendingCharges.length) {
    lines.push(`Cargos internos por cobrar (${pendingCharges.length} mostrados):`);
    for (const charge of pendingCharges) {
      lines.push(
        `• ${charge.responsible?.name || "Sin responsable"}: ${charge.itemName} | ${money(charge.amount)} | ${trimText(charge.reason || "", 90)} | ${formatDate(charge.createdAt)}`
      );
    }
  }
  return lines.join("\n");
}

/* ------------------------------------------------------------------ */
/* VEHÍCULOS                                                           */
/* ------------------------------------------------------------------ */

async function vehiclesTool(): Promise<string> {
  const [vehicles, activeLogs] = await Promise.all([
    prisma.vehicle.findMany({
      orderBy: { name: "asc" },
      select: {
        name: true,
        plate: true,
        type: true,
        status: true,
        mileage: true,
        fuelLevel: true,
        insuranceExpiry: true,
        circulationExpiry: true,
        lastMaintenanceAt: true,
        assignedTo: { select: { name: true } },
      },
    }),
    prisma.vehicleLog.findMany({
      where: { status: "EN_USO" },
      orderBy: { startAt: "desc" },
      take: 20,
      select: {
        plate: true,
        vehicleType: true,
        startAt: true,
        startKm: true,
        driver: { select: { name: true } },
        vehicle: { select: { name: true } },
      },
    }),
  ]);
  const byStatus = new Map<string, number>();
  for (const vehicle of vehicles) byStatus.set(vehicle.status, (byStatus.get(vehicle.status) || 0) + 1);
  const lines = [
    `--- VEHÍCULOS ---`,
    `Total: ${vehicles.length} | Por estado: ${countMap(byStatus) || "sin vehículos"}`,
    `Viajes/uso activo (EN_USO): ${activeLogs.length}`,
  ];
  for (const vehicle of vehicles) {
    lines.push(
      `• ${vehicle.name} (${vehicle.plate}, ${vehicle.type}) | Estado: ${vehicle.status}${vehicle.assignedTo?.name ? ` | Asignado a: ${vehicle.assignedTo.name}` : ""} | Km: ${vehicle.mileage ?? "N/D"} | Combustible: ${vehicle.fuelLevel != null ? `${vehicle.fuelLevel}%` : "N/D"} | Seguro vence: ${formatDate(vehicle.insuranceExpiry)} | Circulación vence: ${formatDate(vehicle.circulationExpiry)} | Último mantenimiento: ${formatDate(vehicle.lastMaintenanceAt)}`
    );
  }
  for (const log of activeLogs) {
    lines.push(
      `• En uso: ${log.vehicle?.name || log.plate} (${log.plate}) | Conduce: ${log.driver.name} | Desde: ${formatTime(log.startAt)} | Km inicial: ${log.startKm}`
    );
  }
  return lines.join("\n");
}

/* ------------------------------------------------------------------ */
/* ACTIVIDAD / BITÁCORA                                                */
/* ------------------------------------------------------------------ */

async function activityTool(): Promise<string> {
  const [activities, inventoryEntries, lunaToday] = await Promise.all([
    prisma.activity.findMany({
      orderBy: { createdAt: "desc" },
      take: 20,
      select: {
        action: true,
        resource: true,
        details: true,
        createdAt: true,
        user: { select: { name: true } },
      },
    }),
    prisma.bitacoraEntry.findMany({
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        type: true,
        itemName: true,
        quantity: true,
        fromWarehouse: true,
        toWarehouse: true,
        createdAt: true,
        user: { select: { name: true } },
        order: { select: { orderNumber: true, eventName: true } },
      },
    }),
    prisma.activity.count({
      where: { action: "LUNA_CONSULTA", createdAt: { gte: gtStartOfToday() } },
    }),
  ]);

  const lines = [
    `--- ACTIVIDAD RECIENTE / BITÁCORA ---`,
    `Consultas de LUNA registradas hoy: ${lunaToday}`,
    `Última actividad del sistema:`,
  ];
  for (const activity of activities) {
    lines.push(
      `• ${formatTime(activity.createdAt)} | ${activity.user?.name || "Sistema"} | ${activity.action}${activity.resource ? ` (${activity.resource})` : ""}${activity.details ? `: ${trimText(activity.details, 160)}` : ""}`
    );
  }
  if (inventoryEntries.length) {
    lines.push(`Movimientos recientes de bodega/bitácora de inventario:`);
    for (const entry of inventoryEntries) {
      lines.push(
        `• ${formatDate(entry.createdAt)} | ${entry.type} | ${entry.itemName} x${entry.quantity}${entry.fromWarehouse || entry.toWarehouse ? ` | ${entry.fromWarehouse || "?"} → ${entry.toWarehouse || "?"}` : ""}${entry.order ? ` | Cuadro #${entry.order.orderNumber} ${entry.order.eventName}` : ""}${entry.user?.name ? ` | ${entry.user.name}` : ""}`
      );
    }
  }
  return lines.join("\n");
}

/* ------------------------------------------------------------------ */
/* BÚSQUEDA GLOBAL                                                     */
/* ------------------------------------------------------------------ */

async function searchTool(args: Record<string, unknown>): Promise<string> {
  const texto = str(args.texto);
  if (!texto) return "Indica qué texto o nombre querés buscar.";
  const take = 5;

  const [inventory, orders, quotes, tasks, users, events] = await Promise.all([
    prisma.inventoryItem.findMany({
      where: {
        OR: [
          { name: { contains: texto, mode: "insensitive" } },
          { section: { contains: texto, mode: "insensitive" } },
          { notes: { contains: texto, mode: "insensitive" } },
        ],
      },
      take,
      select: { name: true, quantity: true, status: true, category: true, warehouse: true, location: true },
    }),
    prisma.order.findMany({
      where: {
        OR: [
          { eventName: { contains: texto, mode: "insensitive" } },
          { clientName: { contains: texto, mode: "insensitive" } },
          { eventLocation: { contains: texto, mode: "insensitive" } },
        ],
      },
      take,
      select: { orderNumber: true, eventName: true, clientName: true, eventDate: true, status: true, eventLocation: true },
    }),
    prisma.cotizacion.findMany({
      where: {
        OR: [
          { clientName: { contains: texto, mode: "insensitive" } },
          { quoteNumber: { contains: texto } },
          { eventPlace: { contains: texto, mode: "insensitive" } },
        ],
      },
      orderBy: { quoteNumber: "desc" },
      take,
      select: { quoteNumber: true, quoteDate: true, clientName: true, eventPlace: true, total: true },
    }),
    prisma.task.findMany({
      where: { title: { contains: texto, mode: "insensitive" } },
      orderBy: { updatedAt: "desc" },
      take,
      select: { title: true, status: true, dueDate: true, priority: true, assignedTo: { select: { name: true } } },
    }),
    prisma.user.findMany({
      where: { name: { contains: texto, mode: "insensitive" } },
      take,
      select: { name: true, role: true, position: true, active: true },
    }),
    prisma.event.findMany({
      where: {
        OR: [
          { name: { contains: texto, mode: "insensitive" } },
          { clientName: { contains: texto, mode: "insensitive" } },
        ],
      },
      take,
      select: { name: true, clientName: true, date: true, status: true },
    }),
  ]);

  let candidates: LiveBotCandidate[] = [];
  try {
    const all = await fetchLiveBotCandidates();
    candidates = filterLiveBotCandidates(all, { search: texto }).slice(0, take);
  } catch {
    candidates = [];
  }

  const lines = [`--- BÚSQUEDA GLOBAL: "${texto}" ---`];
  let total = 0;

  if (candidates.length) {
    total += candidates.length;
    lines.push(`Candidatos del bot (${candidates.length}):`);
    lines.push(...candidates.map(candidateLine));
  }
  if (inventory.length) {
    total += inventory.length;
    lines.push(`Inventario (${inventory.length}):`);
    for (const item of inventory) {
      lines.push(`• ${item.name} | Cantidad: ${item.quantity} | Estado: ${item.status} | Categoría: ${item.category} | Bodega: ${item.warehouse || item.location || "N/D"}`);
    }
  }
  if (orders.length) {
    total += orders.length;
    lines.push(`Cuadros/Pedidos (${orders.length}):`);
    for (const order of orders) {
      lines.push(`• #${order.orderNumber} ${order.eventName} | Cliente: ${order.clientName || "N/D"} | Fecha: ${formatDate(order.eventDate)} | Lugar: ${order.eventLocation || "N/D"} | Estado: ${order.status}`);
    }
  }
  if (quotes.length) {
    total += quotes.length;
    lines.push(`Cotizaciones (${quotes.length}):`);
    for (const row of quotes) {
      lines.push(`• #${row.quoteNumber} | ${formatDate(row.quoteDate)} | ${row.clientName || "N/D"} | ${row.eventPlace || "N/D"} | ${money(row.total)}`);
    }
  }
  if (tasks.length) {
    total += tasks.length;
    lines.push(`Tareas (${tasks.length}):`);
    for (const task of tasks) {
      lines.push(`• ${task.assignedTo?.name || "Sin asignar"}: ${task.title} | ${task.status} | Prioridad: ${task.priority} | Vence: ${formatDate(task.dueDate)}`);
    }
  }
  if (users.length) {
    total += users.length;
    lines.push(`Usuarios (${users.length}):`);
    for (const user of users) {
      lines.push(`• ${user.name} (${user.role}${user.position ? `, ${user.position}` : ""})${user.active ? "" : " | INACTIVO"}`);
    }
  }
  if (events.length) {
    total += events.length;
    lines.push(`Eventos (${events.length}):`);
    for (const event of events) {
      lines.push(`• ${event.name} | ${event.clientName} | ${formatDate(event.date)} | ${event.status}`);
    }
  }
  if (total === 0) {
    lines.push("No se encontraron coincidencias en candidatos, inventario, cuadros, cotizaciones, tareas, usuarios ni eventos.");
  }
  return lines.join("\n");
}

/* ------------------------------------------------------------------ */
/* REPORTE GENERAL DEL SISTEMA                                         */
/* ------------------------------------------------------------------ */

async function generalReportTool(): Promise<string> {
  const today = todayGT();
  const weekStart = startOfWeekISO(today);
  const weekEnd = addDaysISO(weekStart, 6);
  const nextWeekEnd = addDaysISO(today, 7);
  const monthStart = startOfMonthISO(today);
  const todayStart = gtStartOfToday();
  const todayEnd = isoEnd(today);

  const [
    inventoryItems,
    orders,
    candidates,
    quotesTotal,
    quotesSum,
    latestQuotes,
    taskGroups,
    activeTasks,
    completedToday,
    completedWeek,
    users,
    accessGroups,
    cobrosGroup,
    cobrosPendingAgg,
    cobrosOverdueAgg,
    purchasesGroup,
    chargesGroup,
    vehiclesGroup,
    eventsUpcoming,
    workshopGroups,
    lunaToday,
  ] = await Promise.all([
    prisma.inventoryItem.findMany({
      select: { quantity: true, repairQty: true, lostQty: true, category: true, status: true, minStock: true },
    }),
    prisma.order.findMany({
      select: {
        orderNumber: true,
        eventName: true,
        eventDate: true,
        status: true,
        logisticsPlan: {
          select: {
            departureAt: true,
            montageAt: true,
            eventStartAt: true,
            eventEndAt: true,
            dismantleAt: true,
            vehicleId: true,
            vehicleLabel: true,
            driverId: true,
            driverName: true,
          },
        },
      },
    }),
    fetchLiveBotCandidates().catch(() => [] as LiveBotCandidate[]),
    prisma.cotizacion.count(),
    prisma.cotizacion.aggregate({ _sum: { total: true } }),
    prisma.cotizacion.findMany({
      orderBy: { quoteNumber: "desc" },
      take: 3,
      select: { quoteNumber: true, quoteDate: true, clientName: true, total: true },
    }),
    prisma.task.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.task.findMany({
      where: { status: { in: ["PENDIENTE", "EN_PROCESO"] } },
      select: { title: true, status: true, priority: true, category: true, dueDate: true, type: true, frequency: true, dayOfWeek: true, assignedTo: { select: { name: true } } },
    }),
    prisma.task.count({ where: { status: "COMPLETADA", updatedAt: { gte: todayStart, lte: todayEnd } } }),
    prisma.task.count({ where: { status: "COMPLETADA", updatedAt: { gte: isoStart(weekStart), lte: isoEnd(weekEnd) } } }),
    prisma.user.findMany({ where: { active: true }, select: { id: true, name: true } }),
    prisma.activity.groupBy({
      by: ["userId"],
      where: { createdAt: { gte: todayStart }, action: { in: [...ACCESS_ACTIONS] } },
      _count: { _all: true },
    }),
    prisma.cobro.groupBy({ by: ["status"], _count: { _all: true }, _sum: { amount: true } }),
    prisma.cobro.aggregate({
      where: { status: { in: ["PENDIENTE", "PARCIAL"] } },
      _count: { _all: true },
      _sum: { amount: true },
    }),
    prisma.cobro.aggregate({
      where: { status: { in: ["PENDIENTE", "PARCIAL"] }, dueDate: { lt: todayStart } },
      _count: { _all: true },
      _sum: { amount: true },
    }),
    prisma.purchase.groupBy({ by: ["status"], _count: { _all: true }, _sum: { amount: true } }),
    prisma.internalCharge.groupBy({ by: ["status"], _count: { _all: true }, _sum: { amount: true } }),
    prisma.vehicle.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.event.count({ where: { date: { gte: todayStart } } }).catch(() => 0),
    prisma.workshopItem.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.activity.count({ where: { action: "LUNA_CONSULTA", createdAt: { gte: todayStart } } }),
  ]);

  // Inventario
  let totalUnits = 0;
  let availableUnits = 0;
  let repairUnits = 0;
  let lostUnits = 0;
  const invByCategory = new Map<string, number>();
  for (const item of inventoryItems) {
    totalUnits += item.quantity;
    repairUnits += item.repairQty || 0;
    lostUnits += item.lostQty || 0;
    availableUnits += Math.max(0, item.quantity - (item.repairQty || 0) - (item.lostQty || 0));
    invByCategory.set(item.category, (invByCategory.get(item.category) || 0) + item.quantity);
  }
  let consumablesTracked = 0;
  let consumablesLow = 0;
  for (const item of inventoryItems) {
    if (item.category === "CONSUMIBLE" || (item.minStock || 0) > 0) {
      consumablesTracked += 1;
      if ((item.minStock || 0) > 0 && item.quantity <= (item.minStock || 0)) consumablesLow += 1;
    }
  }
  const workshopCounts = new Map<string, number>();
  for (const group of workshopGroups) workshopCounts.set(String(group.status), group._count._all);
  const workshopOpen = ["PENDIENTE", "EN_REVISION", "EN_REPARACION", "REPARADO", "NO_REPARADO", "POR_DESCARTAR"].reduce(
    (sum, key) => sum + (workshopCounts.get(key) || 0),
    0
  );

  // Cuadros y logística
  const ordersByStatus = new Map<string, number>();
  let ordersThisWeek = 0;
  let ordersNext7 = 0;
  let ordersWithoutPlan = 0;
  let ordersIncompletePlan = 0;
  let ordersCompletePlan = 0;
  for (const order of orders) {
    ordersByStatus.set(order.status, (ordersByStatus.get(order.status) || 0) + 1);
    if (order.eventDate) {
      const date = order.eventDate.toISOString().slice(0, 10);
      if (date >= weekStart && date <= weekEnd) ordersThisWeek += 1;
      if (date >= today && date <= nextWeekEnd) ordersNext7 += 1;
    }
    const plan = order.logisticsPlan;
    if (!plan) {
      ordersWithoutPlan += 1;
    } else {
      const missing = [
        !plan.departureAt,
        !plan.montageAt,
        !plan.eventStartAt,
        !plan.eventEndAt,
        !plan.dismantleAt,
        !(plan.vehicleId || plan.vehicleLabel),
        !(plan.driverId || plan.driverName),
      ].filter(Boolean);
      if (missing.length) ordersIncompletePlan += 1;
      else ordersCompletePlan += 1;
    }
  }

  // Candidatos
  const candidateSummary = summarizeLiveBotCandidates(candidates);
  const candidatesToday = candidates.filter((item) => item.fecha === today).length;
  const candidatesWeek = candidates.filter((item) => item.fecha >= weekStart && item.fecha <= weekEnd).length;
  const candidatesPendingCall = filterLiveBotCandidates(candidates, { pendingCall: true }).length;

  // Tareas
  const taskCounts = new Map<string, number>();
  for (const group of taskGroups) taskCounts.set(String(group.status), group._count._all);
  const overdueTasks = activeTasks.filter((task) => isTaskOverdue(task as never)).length;

  // Equipo
  const userIdsWithAccess = new Set(accessGroups.map((group) => group.userId));
  const usersWithoutAccess = users.filter((user) => !userIdsWithAccess.has(user.id));

  const cobrosSummary = cobrosGroup
    .map((group) => `${group.status}: ${group._count._all} (${money(group._sum.amount)})`)
    .join(" | ");
  const purchasesSummary = purchasesGroup
    .map((group) => `${group.status}: ${group._count._all} (${money(group._sum.amount)})`)
    .join(" | ");
  const chargesSummary = chargesGroup
    .map((group) => `${group.status}: ${group._count._all} (${money(group._sum.amount)})`)
    .join(" | ");
  const vehiclesSummary = vehiclesGroup
    .map((group) => `${group.status}: ${group._count._all}`)
    .join(" | ");

  const lines = [
    `--- REPORTE GENERAL DEL SISTEMA (${formatDate(today)}) ---`,
    ``,
    `INVENTARIO: ${inventoryItems.length} registros | ${totalUnits} unidades | disponibles estimadas: ${availableUnits} | reparación: ${repairUnits} | perdidas: ${lostUnits}`,
    `  Por categoría: ${countMap(invByCategory)}`,
    `TALLER: abiertos: ${workshopOpen} | ${countMap(workshopCounts) || "sin tickets"}`,
    `CONSUMIBLES: ${consumablesTracked} ítems rastreados | stock bajo: ${consumablesLow}`,
    ``,
    `CUADROS / PEDIDOS: ${orders.length} en total | Por estado: ${countMap(ordersByStatus) || "sin cuadros"} | Esta semana (${weekStart} a ${weekEnd}): ${ordersThisWeek} | Próximos 7 días: ${ordersNext7}`,
    `LOGÍSTICA: completos: ${ordersCompletePlan} | incompletos: ${ordersIncompletePlan} | sin plan: ${ordersWithoutPlan}`,
    ``,
    `CANDIDATOS DEL BOT: ${candidateSummary.total} en total | Nuevos hoy: ${candidatesToday} | Nuevos esta semana: ${candidatesWeek} | Pendientes de llamar: ${candidatesPendingCall}`,
    `  Por plaza: ${Object.entries(candidateSummary.byPlaza).map(([k, v]) => `${k}: ${v}`).join(" | ") || "sin datos"}`,
    `  Por filtro: ${Object.entries(candidateSummary.byFiltro).map(([k, v]) => `${k}: ${v}`).join(" | ") || "sin datos"}`,
    ``,
    `COTIZACIONES: ${quotesTotal} en historial | Monto acumulado: ${money(quotesSum._sum.total)} | Últimas: ${latestQuotes.map((row) => `#${row.quoteNumber} ${formatDate(row.quoteDate)} ${row.clientName || "N/D"} ${money(row.total)}`).join(" ; ") || "sin registros"}`,
    ``,
    `TAREAS: ${countMap(taskCounts) || "sin tareas"} | Vencidas activas: ${overdueTasks} | Completadas hoy: ${completedToday} | Completadas esta semana: ${completedWeek}`,
    `EQUIPO: ${users.length} usuarios activos | Con acceso hoy: ${userIdsWithAccess.size} | Sin acceso hoy: ${usersWithoutAccess.length}${usersWithoutAccess.length ? ` (${usersWithoutAccess.map((user) => user.name).join(", ")})` : ""}`,
    ``,
    `FINANZAS:`,
    `  Cobros: ${cobrosSummary || "sin registros"}`,
    `  Cobros pendientes/parciales: ${cobrosPendingAgg._count._all} por ${money(cobrosPendingAgg._sum.amount)} | Vencidos: ${cobrosOverdueAgg._count._all} por ${money(cobrosOverdueAgg._sum.amount)}`,
    `  Compras: ${purchasesSummary || "sin registros"}`,
    `  Cargos internos: ${chargesSummary || "sin registros"}`,
    ``,
    `VEHÍCULOS: ${vehiclesSummary || "sin vehículos"}`,
    `EVENTOS: ${eventsUpcoming} próximos en el módulo Eventos`,
    `ACTIVIDAD: ${lunaToday} consultas de LUNA registradas hoy`,
  ];
  return lines.join("\n");
}

/* ------------------------------------------------------------------ */
/* TALLER / REPARACIONES                                               */
/* ------------------------------------------------------------------ */

async function workshopTool(args: Record<string, unknown>): Promise<string> {
  const estadoRaw = str(args.estado).toUpperCase();
  const allowed = [
    "PENDIENTE",
    "EN_REVISION",
    "EN_REPARACION",
    "REPARADO",
    "NO_REPARADO",
    "POR_DESCARTAR",
    "DESCARTADO",
    "DEVUELTO_A_BODEGA",
  ];
  const estado = allowed.includes(estadoRaw) ? estadoRaw : "";
  const search = normalize(str(args.buscar));
  const soloAbiertos = args.solo_abiertos === true || (!estado && !search);
  const limite = clampInt(args.limite, 20, 1, 60);

  const where: Record<string, unknown> = {};
  if (estado) where.status = estado;
  else if (soloAbiertos) where.status = { notIn: ["DEVUELTO_A_BODEGA", "DESCARTADO"] };

  const [tickets, statusGroups, invAgg] = await Promise.all([
    prisma.workshopItem.findMany({
      where: where as never,
      orderBy: [{ updatedAt: "desc" }],
      take: 300,
      include: {
        assignedTo: { select: { name: true } },
        inventoryItem: { select: { name: true, quantity: true, repairQty: true, lostQty: true, warehouse: true } },
      },
    }),
    prisma.workshopItem.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.inventoryItem.aggregate({ _sum: { quantity: true, repairQty: true, lostQty: true } }),
  ]);

  const filtered = search
    ? tickets.filter((ticket) =>
        normalize(
          [ticket.itemName, ticket.inventoryItem?.name, ticket.issue, ticket.diagnostic, ticket.notes].join(" ")
        ).includes(search)
      )
    : tickets;

  const overall = statusGroups.map((group) => `${group.status}: ${group._count._all}`).join(" | ");
  const lines = [
    `--- TALLER / REPARACIONES ---`,
    `Inventario: ${invAgg._sum.quantity || 0} u disponibles | ${invAgg._sum.repairQty || 0} u en taller (en reparación) | ${invAgg._sum.lostQty || 0} u perdidas`,
    `Tickets por estado (todos): ${overall || "sin tickets"}`,
    `Consulta: ${estado ? `estado ${estado}` : soloAbiertos ? "solo abiertos" : "todos"}${search ? `; búsqueda: "${str(args.buscar)}"` : ""} → ${filtered.length} ticket(s)`,
  ];
  if (!filtered.length) {
    lines.push("No hay tickets de taller con esos criterios.");
    return lines.join("\n");
  }
  const groups = new Map<string, number>();
  for (const ticket of filtered) groups.set(ticket.status, (groups.get(ticket.status) || 0) + 1);
  lines.push(`En esta consulta: ${Array.from(groups).map(([key, value]) => `${key}: ${value}`).join(" | ")}`);

  const visible = filtered.slice(0, limite);
  const now = Date.now();
  for (const ticket of visible) {
    const remaining = Math.max(0, ticket.quantity - (ticket.returnedQty || 0));
    const days = ticket.deliveredAt
      ? Math.max(0, Math.floor((now - new Date(ticket.deliveredAt).getTime()) / 86400000))
      : 0;
    lines.push(
      `• ${ticket.itemName} x${remaining} (total ${ticket.quantity}, devuelto ${ticket.returnedQty || 0}) | Estado: ${ticket.status} | Técnico: ${ticket.assignedTo?.name || "Sin asignar"} | Entrega: ${formatDate(ticket.deliveredAt)} (${days} días) | Problema: ${trimText(ticket.issue, 100)}${ticket.diagnostic ? ` | Diagnóstico: ${trimText(ticket.diagnostic, 80)}` : ""}${ticket.partName ? ` | Repuesto: ${ticket.partName} (${ticket.partStatus})` : ""}${ticket.inventoryItem ? ` | Inventario: ${ticket.inventoryItem.name} (disp ${ticket.inventoryItem.quantity}, taller ${ticket.inventoryItem.repairQty})` : ""}${ticket.notes ? ` | Notas: ${trimText(ticket.notes, 100)}` : ""}`
    );
  }
  if (filtered.length > visible.length) {
    lines.push(`Mostrando ${visible.length} de ${filtered.length} tickets; filtra por estado o búsqueda para acotar.`);
  }
  return lines.join("\n");
}

/* ------------------------------------------------------------------ */
/* CONSUMIBLES Y STOCK MÍNIMO                                          */
/* ------------------------------------------------------------------ */

async function consumablesTool(args: Record<string, unknown>): Promise<string> {
  const soloBajos = args.solo_bajos === true;
  const search = normalize(str(args.buscar));
  const limite = clampInt(args.limite, 30, 1, 80);
  const items = await prisma.inventoryItem.findMany({
    where: { OR: [{ category: "CONSUMIBLE" }, { minStock: { gt: 0 } }] },
    orderBy: { name: "asc" },
    select: {
      name: true,
      section: true,
      category: true,
      quantity: true,
      repairQty: true,
      lostQty: true,
      minStock: true,
      warehouse: true,
      location: true,
    },
  });
  const filtered = search
    ? items.filter((item) => normalize([item.name, item.section, item.category].join(" ")).includes(search))
    : items;
  const low = filtered.filter((item) => item.minStock > 0 && item.quantity <= item.minStock);
  const visible = soloBajos ? low : filtered;
  const totalUnits = filtered.reduce((sum, item) => sum + item.quantity, 0);
  const lines = [
    `--- CONSUMIBLES Y STOCK MÍNIMO ---`,
    `Ítems rastreados (categoría CONSUMIBLE o con stock mínimo): ${filtered.length} | Unidades: ${totalUnits} | En stock bajo: ${low.length} | Sin mínimo configurado: ${filtered.filter((item) => item.minStock <= 0).length}`,
  ];
  if (search) lines.push(`Búsqueda: "${str(args.buscar)}"`);
  if (!visible.length) {
    lines.push(
      soloBajos
        ? "No hay consumibles por debajo o iguales al stock mínimo."
        : "No hay consumibles registrados (marca ítems como CONSUMIBLE o asígnales stock mínimo)."
    );
    return lines.join("\n");
  }
  if (visible.length > limite) lines.push(`Mostrando ${limite} de ${visible.length}.`);
  for (const item of visible.slice(0, limite)) {
    const status = item.minStock > 0 ? (item.quantity <= item.minStock ? "STOCK BAJO" : "OK") : "SIN MÍNIMO";
    lines.push(
      `• ${item.name} | Cantidad: ${item.quantity} | Mínimo: ${item.minStock || 0} | ${status} | Categoría: ${item.category} | Bodega: ${item.warehouse || item.location || "N/D"}${item.section ? ` | Sección: ${item.section}` : ""}`
    );
  }
  return lines.join("\n");
}

/* ------------------------------------------------------------------ */
/* ANÁLISIS DE CUADROS: TRASIEGOS, RENTA/COMPRA, RETORNOS              */
/* ------------------------------------------------------------------ */

async function orderAnalysisTool(args: Record<string, unknown>): Promise<string> {
  const numerosRaw = Array.isArray(args.numeros)
    ? args.numeros
    : str(args.numeros)
      ? str(args.numeros).split(/[,\s]+/)
      : [];
  const numeros = numerosRaw.map((value) => Number(value)).filter((value) => Number.isFinite(value) && value > 0);
  const range = rangeFromArgs(args);
  const dateRange = prismaDateRange(range.from, range.to);

  const orders = await prisma.order.findMany({
    where: {
      ...(numeros.length ? { orderNumber: { in: numeros } } : {}),
      ...(dateRange ? { eventDate: dateRange } : {}),
    } as never,
    orderBy: [{ eventDate: "asc" }, { orderNumber: "asc" }],
    select: { id: true, orderNumber: true, eventName: true, eventDate: true },
    take: 12,
  });
  if (!orders.length) {
    return `No encontré cuadros${numeros.length ? ` con números ${numeros.join(", ")}` : range.from || range.to ? ` en el rango ${range.label}` : ""}.`;
  }

  const data = await compareOrders(orders.map((order) => order.id));
  const lines = [`--- ANÁLISIS DE CUADROS: TRASIEGOS, RENTA/COMPRA Y RETORNOS ---`];

  if (data.mode === "pair") {
    lines.push(
      `Cuadros: #${data.source.orderNumber} ${data.source.eventName} (${formatDate(data.source.eventDate)}) → #${data.target.orderNumber} ${data.target.eventName} (${formatDate(data.target.eventDate)})`
    );
    if (data.directionWarning) lines.push(`Advertencia: ${data.directionWarning}`);
    lines.push(
      `Necesidad origen: ${data.totals.source} u | Inventario usado en destino: ${data.totals.targetFromStock} u (${data.totals.pctStockTarget}%) | Trasiego/reutilización: ${data.totals.transfer} u (${data.totals.pctTransferTarget}%) | Renta/compra: ${data.totals.targetShort} u (${data.totals.pctShortTarget}%) | Regresa a bodega: ${data.totals.returnQty} u (${data.totals.pctReturnSource}%)`
    );
    const transfers = data.rows.filter((row) => row.transfer > 0).sort((a, b) => b.transfer - a.transfer).slice(0, 20);
    if (transfers.length) {
      lines.push(`TRASIEGOS (${transfers.length} ítems):`);
      for (const row of transfers) {
        lines.push(`• ${row.transfer} × ${row.name} | ${data.source.eventName} → ${data.target.eventName}`);
      }
    } else {
      lines.push("TRASIEGOS: no se requieren traslados entre estos cuadros.");
    }
    const shorts = data.rows.filter((row) => row.targetShort > 0).sort((a, b) => b.targetShort - a.targetShort).slice(0, 15);
    if (shorts.length) {
      lines.push("FALTANTES PARA RENTA/COMPRA:");
      for (const row of shorts) lines.push(`• ${row.targetShort} × ${row.name} | Inventario en bodega: ${row.bodega}`);
    }
    const returns = data.rows.filter((row) => row.returnQty > 0).sort((a, b) => b.returnQty - a.returnQty).slice(0, 10);
    if (returns.length) {
      lines.push("REGRESAN A BODEGA (origen):");
      for (const row of returns) lines.push(`• ${row.returnQty} × ${row.name}`);
    }
  } else {
    lines.push(
      `Cuadros analizados (${data.events.length}): ${data.events.map((event) => `#${event.orderNumber} ${event.eventName} (${formatDate(event.eventDate)})`).join(" ; ")}`
    );
    lines.push(
      `Totales: necesidad ${data.totals.need} u | inventario usado ${data.totals.fromStock} u (${data.totals.pctFromStock}%) | trasiego/reutilización ${data.totals.reuse} u (${data.totals.pctReuse}%) | renta/compra ${data.totals.short} u (${data.totals.pctShort}%) | regresan a bodega ${data.totals.returnQty} u (${data.totals.pctReturn}%) | cobertura ${data.totals.coverage}%`
    );
    lines.push("RESUMEN POR CUADRO:");
    for (const event of data.events) {
      lines.push(
        `• #${event.orderNumber} ${event.eventName} | necesita ${event.need} | inventario ${event.fromStock} | trasiego ${event.reuse} | renta/compra ${event.short} | regresa ${event.returnQty} | cobertura ${event.coverage}%`
      );
    }
    const transferLines: string[] = [];
    for (const item of data.items) {
      for (const transfer of item.transfers) {
        transferLines.push(`• ${transfer.qty} × ${item.name}: cuadro #${transfer.fromOrder} → cuadro #${transfer.toOrder}`);
      }
    }
    if (transferLines.length) {
      lines.push(`TRASIEGOS (${transferLines.length} traslados):`);
      lines.push(...transferLines.slice(0, 20));
      if (transferLines.length > 20) lines.push(`... y ${transferLines.length - 20} traslados más.`);
    } else {
      lines.push("TRASIEGOS: no hay traslados/reutilización calculados para estos cuadros.");
    }
    const shorts = data.items.filter((item) => item.totalShort > 0).sort((a, b) => b.totalShort - a.totalShort).slice(0, 15);
    if (shorts.length) {
      lines.push("FALTANTES PARA RENTA/COMPRA:");
      for (const item of shorts) lines.push(`• ${item.totalShort} × ${item.name} | Inventario en bodega: ${item.bodega}`);
    } else {
      lines.push("RENTA/COMPRA: no hay faltantes; el inventario y los trasiegos cubren la necesidad.");
    }
    const returns = data.items.filter((item) => item.totalReturn > 0).sort((a, b) => b.totalReturn - a.totalReturn).slice(0, 10);
    if (returns.length) {
      lines.push("REGRESAN A BODEGA:");
      for (const item of returns) lines.push(`• ${item.totalReturn} × ${item.name}`);
    }
  }

  return lines.join("\n");
}

/* ------------------------------------------------------------------ */
/* DEFINICIONES DE HERRAMIENTAS                                        */
/* ------------------------------------------------------------------ */

export const LUNA_AGENT_TOOLS: LunaToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "reporte_general",
      description:
        "Devuelve un panorama completo y actualizado de todo el sistema Live Productions: inventario, cuadros/pedidos, logística, candidatos del bot, cotizaciones, tareas, equipo y accesos, finanzas (cobros, compras, cargos), vehículos, eventos y actividad de LUNA. Úsala cuando pidan 'reporte general', 'resumen de todo', 'cómo está el sistema', 'dame todo' o una visión ejecutiva completa.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "candidatos",
      description:
        "Consulta la hoja de candidatos del bot de convocatorias (Google Sheets, solo lectura). Filtra por plaza, filtro, fechas de registro, pendientes de llamar o búsqueda por nombre/teléfono/zona. Usa agrupar=true cuando pidan listado, lista completa, separado, agrupado, en orden o alfabético. Para listar TODOS los candidatos de hoy o de una plaza, envía las fechas/plaza correspondientes y agrupar=true.",
      parameters: {
        type: "object",
        properties: {
          plaza: {
            type: "string",
            enum: ["piloto", "audio", "laser", "staff", "bodega"],
            description: "Plaza o puesto: piloto, audio (técnico en audio/iluminación), laser (máquina láser), staff o bodega.",
          },
          filtro: {
            type: "string",
            enum: ["APROBADO", "REVISAR", "NO CUMPLE"],
            description: "Filtro inicial del candidato.",
          },
          desde: { type: "string", description: "Fecha inicial de registro del candidato en formato YYYY-MM-DD." },
          hasta: { type: "string", description: "Fecha final de registro del candidato en formato YYYY-MM-DD." },
          pendientes_llamar: { type: "boolean", description: "true para candidatos APROBADO/REVISAR que aún no tienen estado ni llamada registrada." },
          buscar: { type: "string", description: "Texto libre para buscar por nombre, teléfono, zona, notas o experiencia." },
          agrupar: { type: "boolean", description: "true para agrupar el listado por filtro (APROBADO, REVISAR, NO CUMPLE) y ordenarlo alfabéticamente." },
          limite: { type: "number", description: "Máximo de candidatos a listar (1 a 80, por defecto 60)." },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "inventario",
      description:
        "Consulta el inventario del admin: totales de unidades, disponibles, en reparación, perdidas, desglose por categoría, bodega y estado, y equipos específicos por nombre, categoría, bodega o estado. Úsala para 'cuántas consolas hay', 'qué está en reparación', 'qué equipos hay en bodega', 'stock de luces', etc.",
      parameters: {
        type: "object",
        properties: {
          buscar: { type: "string", description: "Texto para buscar en el nombre/sección/notas del equipo (ej. consola, parlante, micrófono, láser)." },
          categoria: { type: "string", description: "Categoría del inventario: AUDIO, ILUMINACION, INSTRUMENTO, CABLEADO, MOBILIARIO, HERRAMIENTA, CONSUMIBLE, OTRO." },
          bodega: { type: "string", description: "Nombre o parte del nombre de la bodega/ubicación (ej. Cristo Rey, Casa Nómada)." },
          estado: { type: "string", description: "Estado del inventario: DISPONIBLE, ASIGNADO, EN_REPARACION, PERDIDO, DANADO, PENDIENTE, POR_RECIBIR." },
          solo_disponibles: { type: "boolean", description: "true para mostrar solo equipos con unidades disponibles y que no estén en reparación o perdidos." },
          solo_en_taller: { type: "boolean", description: "true para mostrar solo equipos que tienen unidades en taller / en reparación (repairQty > 0)." },
          solo_perdidos: { type: "boolean", description: "true para mostrar solo equipos con unidades perdidas (lostQty > 0)." },
          limite: { type: "number", description: "Máximo de equipos a listar (1 a 80, por defecto 20)." },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "taller",
      description:
        "Consulta los tickets de taller y reparaciones: equipos en reparación, revisión, reparados esperando devolución, no reparados, por descartar, devueltos a bodega, técnico asignado, días en taller, problema, diagnóstico, repuestos y vínculo con inventario. También resume cuántas unidades hay en taller (repairQty) y perdidas (lostQty). Úsala para 'cómo está el taller', 'qué equipos están en reparación', 'qué falta reponer', 'qué está no reparado'.",
      parameters: {
        type: "object",
        properties: {
          estado: {
            type: "string",
            enum: ["PENDIENTE", "EN_REVISION", "EN_REPARACION", "REPARADO", "NO_REPARADO", "POR_DESCARTAR", "DESCARTADO", "DEVUELTO_A_BODEGA"],
            description: "Filtra los tickets por estado.",
          },
          buscar: { type: "string", description: "Texto para buscar por equipo, problema, diagnóstico o notas." },
          solo_abiertos: { type: "boolean", description: "true para ver solo tickets abiertos (por defecto si no se indica estado ni búsqueda)." },
          limite: { type: "number", description: "Máximo de tickets a listar (1 a 60, por defecto 20)." },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "consumibles",
      description:
        "Consulta los consumibles y su stock mínimo: ítems de categoría CONSUMIBLE o con stock mínimo configurado, unidades disponibles, mínimo, estado (STOCK BAJO / OK / SIN MÍNIMO) y bodega. Úsala para 'cómo están los consumibles', 'qué consumibles están bajos', 'qué falta comprar de limpieza/consumibles'.",
      parameters: {
        type: "object",
        properties: {
          solo_bajos: { type: "boolean", description: "true para listar solo los consumibles en stock bajo (cantidad <= mínimo)." },
          buscar: { type: "string", description: "Texto para buscar por nombre, sección o categoría." },
          limite: { type: "number", description: "Máximo de ítems a listar (1 a 80, por defecto 30)." },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "cuadros_analisis",
      description:
        "Analiza uno o varios cuadros (pedidos) comparando necesidad vs inventario: calcula inventario usado, trasiegos/reutilización entre cuadros, faltantes para renta/compra (compra/venta), equipo que regresa a bodega y cobertura. Usa números de cuadro (ej. [16,17]) o rango de fechas de evento (desde/hasta). Sin filtros analiza los últimos cuadros registrados. Úsala para 'reporte de trasiegos', 'qué hay que rentar o comprar para los cuadros', 'análisis de cuadros'.",
      parameters: {
        type: "object",
        properties: {
          numeros: {
            type: "array",
            items: { type: "number" },
            description: "Números de cuadro a analizar (ej. [16, 17]). Máximo 12.",
          },
          desde: { type: "string", description: "Fecha inicial del evento en formato YYYY-MM-DD." },
          hasta: { type: "string", description: "Fecha final del evento en formato YYYY-MM-DD." },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "cuadros",
      description:
        "Consulta los cuadros / pedidos de equipo por evento (número, evento, cliente, fecha del evento, lugar, estado, cantidad de ítems y si tiene plan de logística). Sin fechas devuelve todos los cuadros registrados; con desde/hasta filtra por fecha del evento. Úsala para 'qué cuadros hay', 'cuadros de esta semana', 'cuadros del evento X', etc.",
      parameters: {
        type: "object",
        properties: {
          desde: { type: "string", description: "Fecha inicial del evento en formato YYYY-MM-DD." },
          hasta: { type: "string", description: "Fecha final del evento en formato YYYY-MM-DD." },
          estado: { type: "string", description: "Estado del cuadro/pedido (ej. BORRADOR, ENVIADO, LISTO, DEVUELTO)." },
          buscar: { type: "string", description: "Texto para buscar por nombre de evento, cliente o lugar." },
          limite: { type: "number", description: "Máximo de cuadros a listar (1 a 80, por defecto 25)." },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "logistica",
      description:
        "Revisa la planificación logística de los cuadros: horarios de salida/montaje/evento/desmontaje, vehículo, piloto, qué planes están completos, incompletos o sin plan y qué datos faltan. Si no se envían fechas, usa la semana actual (lunes a domingo).",
      parameters: {
        type: "object",
        properties: {
          desde: { type: "string", description: "Fecha inicial del evento en formato YYYY-MM-DD." },
          hasta: { type: "string", description: "Fecha final del evento en formato YYYY-MM-DD." },
          buscar: { type: "string", description: "Texto para buscar por nombre de evento, cliente o lugar." },
          limite: { type: "number", description: "Máximo de cuadros a detallar (1 a 60, por defecto 20)." },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "cotizaciones",
      description:
        "Consulta el historial oficial de cotizaciones del Cotizador: total, suma de montos, últimas cotizaciones y búsqueda por número, cliente o rango de fecha de cotización. Úsala para 'últimas cotizaciones', 'cuánto hemos cotizado', 'busca la cotización 11347', 'cotizaciones de diciembre', 'cotizaciones del cliente X'.",
      parameters: {
        type: "object",
        properties: {
          numero: { type: "string", description: "Número o parte del número de cotización (ej. 11347)." },
          cliente: { type: "string", description: "Nombre o parte del nombre del cliente." },
          desde: { type: "string", description: "Fecha inicial de la cotización en formato YYYY-MM-DD." },
          hasta: { type: "string", description: "Fecha final de la cotización en formato YYYY-MM-DD." },
          limite: { type: "number", description: "Máximo de cotizaciones a listar (1 a 40, por defecto 10)." },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "tareas",
      description:
        "Consulta las tareas del sistema por persona, estado, prioridad, fecha de vencimiento, texto o solo vencidas. Devuelve conteos por estado, total de vencidas activas y listado. Úsala para 'tareas vencidas', 'qué tiene pendiente Diana', 'tareas urgentes', 'tareas completadas hoy', etc.",
      parameters: {
        type: "object",
        properties: {
          usuario: { type: "string", description: "Nombre o parte del nombre de la persona asignada." },
          estado: { type: "string", enum: ["PENDIENTE", "EN_PROCESO", "COMPLETADA", "REPROGRAMADA", "CANCELADA"], description: "Estado de la tarea." },
          prioridad: { type: "string", enum: ["BAJA", "MEDIA", "ALTA", "URGENTE"], description: "Prioridad de la tarea." },
          desde: { type: "string", description: "Fecha inicial de vencimiento en formato YYYY-MM-DD." },
          hasta: { type: "string", description: "Fecha final de vencimiento en formato YYYY-MM-DD." },
          vencidas: { type: "boolean", description: "true para listar solo tareas vencidas según las reglas del sistema." },
          buscar: { type: "string", description: "Texto para buscar en el título de la tarea." },
          limite: { type: "number", description: "Máximo de tareas a listar (1 a 80, por defecto 25)." },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "eventos",
      description:
        "Consulta el módulo de Eventos del admin (nombre, cliente, fecha, lugar, estado, responsable). Los eventos operativos con equipo y logística están en Cuadros/Pedidos; usa esta herramienta solo si preguntan por el módulo de Eventos o si cuadros no tiene lo que buscan.",
      parameters: {
        type: "object",
        properties: {
          desde: { type: "string", description: "Fecha inicial en formato YYYY-MM-DD." },
          hasta: { type: "string", description: "Fecha final en formato YYYY-MM-DD." },
          estado: { type: "string", enum: ["COTIZACION", "CONFIRMADO", "EN_PROGRESO", "COMPLETADO", "CANCELADO"], description: "Estado del evento." },
          buscar: { type: "string", description: "Texto para buscar por nombre, cliente o lugar." },
          limite: { type: "number", description: "Máximo de eventos a listar (1 a 50, por defecto 15)." },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "equipo",
      description:
        "Consulta el equipo y accesos: usuarios activos, cuántos entraron hoy al sistema, quiénes no han entrado, tareas pendientes y vencidas por persona y último acceso. Úsala para 'cómo va el equipo', 'quién no ha entrado hoy', 'cuántas tareas tiene Abel', 'cumplimiento del equipo', etc.",
      parameters: {
        type: "object",
        properties: {
          usuario: { type: "string", description: "Nombre o parte del nombre para ver el detalle de una persona." },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "finanzas",
      description:
        "Consulta la información financiera del admin: cobros por estado y montos, cobros vencidos, compras pendientes, cargos internos por cobrar e ingresos registrados. Úsala para 'cobros pendientes', 'quién debe', 'cuánto nos deben', 'compras pendientes', 'ingresos del mes', etc.",
      parameters: {
        type: "object",
        properties: {
          desde: { type: "string", description: "Fecha inicial para ingresos en formato YYYY-MM-DD." },
          hasta: { type: "string", description: "Fecha final para ingresos en formato YYYY-MM-DD." },
          limite: { type: "number", description: "Máximo de registros a listar por sección (1 a 40, por defecto 12)." },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: "function",
    function: {
      name: "vehiculos",
      description:
        "Consulta los vehículos: estado, asignación, kilometraje, combustible, vencimiento de seguro y circulación, último mantenimiento y viajes/uso activo. Úsala para 'estado de vehículos', 'qué vehículos están disponibles', 'quién anda usando el camión', etc.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "actividad",
      description:
        "Consulta la actividad reciente del sistema y la bitácora: últimas acciones de usuarios, consultas de LUNA registradas hoy y movimientos recientes de bodega/inventario. Úsala para 'qué actividad hay hoy', 'últimos movimientos', 'qué se ha hecho en el sistema', 'bitácora'.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "buscar",
      description:
        "Búsqueda global por texto o nombre en candidatos del bot, inventario, cuadros/pedidos, cotizaciones, tareas, usuarios y eventos. Úsala cuando el usuario mencione un nombre, cliente, evento, equipo o teléfono y no esté claro en qué módulo está, o pida 'busca todo de X'.",
      parameters: {
        type: "object",
        properties: {
          texto: { type: "string", description: "Nombre, cliente, evento, equipo, número o teléfono a buscar." },
        },
        required: ["texto"],
        additionalProperties: false,
      },
    },
  },
];

/* ------------------------------------------------------------------ */
/* EJECUTOR                                                            */
/* ------------------------------------------------------------------ */

export async function executeLunaTool(name: string, rawArgs: unknown): Promise<LunaToolResult> {
  const args =
    rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs)
      ? (rawArgs as Record<string, unknown>)
      : {};
  try {
    switch (name) {
      case "reporte_general":
        return { tool: name, text: await generalReportTool() };
      case "candidatos":
        return { tool: name, text: await candidatesTool(args) };
      case "inventario":
        return { tool: name, text: await inventoryTool(args) };
      case "taller":
        return { tool: name, text: await workshopTool(args) };
      case "consumibles":
        return { tool: name, text: await consumablesTool(args) };
      case "cuadros":
        return { tool: name, text: await ordersTool(args) };
      case "cuadros_analisis":
        return { tool: name, text: await orderAnalysisTool(args) };
      case "logistica":
        return { tool: name, text: await logisticsTool(args) };
      case "cotizaciones":
        return { tool: name, text: await quotesTool(args) };
      case "tareas":
        return { tool: name, text: await tasksTool(args) };
      case "eventos":
        return { tool: name, text: await eventsTool(args) };
      case "equipo":
        return { tool: name, text: await teamTool(args) };
      case "finanzas":
        return { tool: name, text: await financeTool(args) };
      case "vehiculos":
        return { tool: name, text: await vehiclesTool() };
      case "actividad":
        return { tool: name, text: await activityTool() };
      case "buscar":
        return { tool: name, text: await searchTool(args) };
      default:
        return { tool: name, text: `Herramienta desconocida: ${name}. Usa solo las herramientas disponibles.` };
    }
  } catch (error) {
    console.error(`Luna tool "${name}" error:`, error);
    return {
      tool: name,
      text: `No se pudo completar la consulta de ${name} en este momento (${error instanceof Error ? error.message : "error desconocido"}). Informa al usuario con honestidad y sin inventar datos.`,
    };
  }
}
