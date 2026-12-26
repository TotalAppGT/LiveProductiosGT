// Rangos de fecha para reportes (hora de Guatemala, UTC-6).
// Acepta ?month=YYYY-MM  o  ?from=YYYY-MM-DD&to=YYYY-MM-DD

const MONTHS_ES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

export type ReportRange = {
  from: Date | null;
  to: Date | null;
  label: string;
  slug: string;
  shortLabel: string;
};

function parseDateOnly(value: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return { y, m, d };
}

function gtStart(y: number, m: number, d: number) {
  return new Date(`${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}T00:00:00.000-06:00`);
}

function gtEnd(y: number, m: number, d: number) {
  return new Date(`${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}T23:59:59.999-06:00`);
}

function fmtInput(d: Date) {
  // Fecha local de Guatemala en formato YYYY-MM-DD.
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Guatemala",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function parseReportRange(sp: URLSearchParams): ReportRange {
  const month = (sp.get("month") || "").trim();
  const monthMatch = /^(\d{4})-(\d{2})$/.exec(month);
  if (monthMatch) {
    const y = Number(monthMatch[1]);
    const m = Number(monthMatch[2]);
    if (m >= 1 && m <= 12) {
      const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const from = gtStart(y, m, 1);
      const to = gtEnd(y, m, lastDay);
      return {
        from,
        to,
        label: `Mes de ${MONTHS_ES[m - 1]} ${y}`,
        slug: month,
        shortLabel: `${MONTHS_ES[m - 1]} ${y}`,
      };
    }
  }

  const fromRaw = parseDateOnly((sp.get("from") || "").trim());
  const toRaw = parseDateOnly((sp.get("to") || "").trim());
  let from = fromRaw ? gtStart(fromRaw.y, fromRaw.m, fromRaw.d) : null;
  let to = toRaw ? gtEnd(toRaw.y, toRaw.m, toRaw.d) : null;

  if (from && to && from.getTime() > to.getTime()) {
    [from, to] = [gtStart(toRaw!.y, toRaw!.m, toRaw!.d), gtEnd(fromRaw!.y, fromRaw!.m, fromRaw!.d)];
  }

  if (from && to) {
    const a = fmtInput(from);
    const b = fmtInput(to);
    return {
      from,
      to,
      label: `Del ${a} al ${b}`,
      slug: `${a}_a_${b}`,
      shortLabel: `${a} – ${b}`,
    };
  }
  if (from) {
    const a = fmtInput(from);
    return { from, to: null, label: `Desde ${a}`, slug: `desde_${a}`, shortLabel: `Desde ${a}` };
  }
  if (to) {
    const b = fmtInput(to);
    return { from: null, to, label: `Hasta ${b}`, slug: `hasta_${b}`, shortLabel: `Hasta ${b}` };
  }
  return { from: null, to: null, label: "Todo el período", slug: "todo", shortLabel: "Todo el período" };
}
