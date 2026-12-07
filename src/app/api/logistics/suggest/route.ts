import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateRequest } from "@/lib/auth";
import { askDeepSeek } from "@/lib/deepseek";

function mondayOf(dateStr?: string | null) {
  const gtToday = new Date().toLocaleDateString("en-CA", { timeZone: "America/Guatemala" });
  const base = dateStr || gtToday;
  const [y, m, d] = base.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay() || 7;
  return new Date(dt.getTime() - (day - 1) * 86400000).toISOString().slice(0, 10);
}

function vehicleName(plan: any, vehicles: any[]) {
  const v = vehicles.find((x) => x.id === plan?.vehicleId);
  return v ? `${v.name} · ${v.plate}` : plan?.vehicleLabel || "";
}
function driverName(plan: any, staff: any[]) {
  const s = staff.find((x) => x.id === plan?.driverId);
  return s ? s.name : plan?.driverName || "";
}

type Suggestion = {
  priority: "alta" | "media" | "baja";
  question: string;
  detail: string;
  orderNumber?: number | null;
  action?: string;
};

export async function POST(request: NextRequest) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });

    const body = await request.json().catch(() => ({}));
    const from = mondayOf(body?.from);
    const start = new Date(`${from}T00:00:00-06:00`);
    const end = new Date(start.getTime() + 7 * 86400000 - 1);

    const [orders, staff, vehicles] = await Promise.all([
      prisma.order.findMany({
        where: { eventDate: { gte: start, lte: end } },
        orderBy: [{ eventDate: "asc" }, { orderNumber: "asc" }],
        select: {
          id: true,
          orderNumber: true,
          eventName: true,
          eventLocation: true,
          eventDate: true,
          contractNotes: true,
          _count: { select: { items: true } },
          logisticsPlan: true,
        },
      }),
      prisma.staffProfile.findMany({ where: { active: true }, select: { id: true, name: true, roles: true } }),
      prisma.vehicle.findMany({ select: { id: true, name: true, plate: true, seats: true, status: true } }),
    ]);

    if (orders.length === 0) {
      return NextResponse.json({
        success: true,
        data: { summary: "No hay cuadros con fecha en esta semana.", suggestions: [] },
      });
    }

    const events = orders.map((o) => {
      const p = o.logisticsPlan;
      return {
        cuadro: `#${o.orderNumber}`,
        evento: o.eventName,
        fecha: o.eventDate ? new Date(o.eventDate).toISOString().slice(0, 10) : null,
        lugar: o.eventLocation,
        items: o._count.items,
        servicios: o.contractNotes,
        plan: p
          ? {
              salida: p.departureAt,
              llegada: p.arrivalAt,
              montaje: p.montageAt,
              prueba: p.soundcheckAt,
              eventoInicio: p.eventStartAt,
              eventoFin: p.eventEndAt,
              show: p.showAt,
              showFin: p.showEndAt,
              desmontaje: p.dismantleAt,
              equipo: vehicleName(p, vehicles),
              pilotoEquipo: driverName(p, staff),
              staff: p.staffVehicleLabel,
              pilotoStaff: p.staffDriverName,
              musicos: p.musicianVehicleLabel,
              pilotoMusicos: p.musicianDriverName,
              preguntas: p.questions,
            }
          : null,
        faltantes: p
          ? [
              !p.departureAt && "salida",
              !p.eventStartAt && "inicio del evento",
              !p.eventEndAt && "fin del evento",
              !p.dismantleAt && "desmontaje",
              !p.vehicleId && !p.vehicleLabel && "vehículo de equipo",
              !p.driverId && !p.driverName && "piloto de equipo",
            ].filter(Boolean)
          : ["sin logística definida"],
      };
    });

    // Choques simples por fecha (vehículo/piloto repetido).
    const conflicts: string[] = [];
    const byDate = new Map<string, any[]>();
    for (const o of orders) {
      const key = o.eventDate ? new Date(o.eventDate).toISOString().slice(0, 10) : "sin-fecha";
      byDate.set(key, [...(byDate.get(key) || []), o]);
    }
    for (const [date, list] of byDate) {
      const v = new Map<string, string[]>();
      const d = new Map<string, string[]>();
      for (const o of list) {
        const p = o.logisticsPlan;
        if (!p) continue;
        const vn = vehicleName(p, vehicles);
        const dn = driverName(p, staff);
        if (vn) v.set(vn, [...(v.get(vn) || []), `#${o.orderNumber}`]);
        if (dn) d.set(dn, [...(d.get(dn) || []), `#${o.orderNumber}`]);
      }
      for (const [name, ids] of v) if (ids.length > 1) conflicts.push(`${date}: vehículo ${name} en ${ids.join(", ")}`);
      for (const [name, ids] of d) if (ids.length > 1) conflicts.push(`${date}: piloto ${name} en ${ids.join(", ")}`);
    }

    const context = {
      semana: { desde: from, hasta: new Date(end).toISOString().slice(0, 10) },
      eventos: events,
      choques: conflicts,
      personal: staff.map((s) => ({ nombre: s.name, roles: s.roles })),
      vehiculos: vehicles.map((v) => ({ nombre: v.name, placa: v.plate, plazas: v.seats, estado: v.status })),
    };

    const raw = await askDeepSeek(
      [
        {
          role: "user",
          content: `Analiza la semana logística de Live Productions GT y devuelve SOLO un JSON válido, sin markdown.

Formato exacto:
{"summary":"resumen breve de la semana y riesgos principales","suggestions":[{"priority":"alta|media|baja","question":"pregunta o acción concreta","detail":"por qué y qué hacer","orderNumber":3,"action":"completar|asignar|revisar|confirmar"}]}

Reglas:
- Máximo 6 sugerencias, ordenadas por prioridad.
- Cada sugerencia debe ser accionable y basada SOLO en los datos.
- Si falta un dato (piloto, vehículo, horario, desmontaje), preguntalo.
- Si hay choque de vehículo o piloto, avisalo con los números de cuadro.
- Si un cuadro no tiene logística, pedí completarla.
- No inventes nombres, horarios ni capacidades.
- Usá español de Guatemala, tono profesional y directo.
- Si no hay riesgos, sugerí confirmar el plan y avisar a los pilotos.

DATOS:
${JSON.stringify(context).slice(0, 12000)}`,
        },
      ],
      "Sos Luna, coordinadora de logística de Live Productions GT. Sos precisa, breve y no inventás datos."
    );

    const text = String(raw || "");
    const startJson = text.indexOf("{");
    const endJson = text.lastIndexOf("}");
    let parsed: any = null;
    if (startJson >= 0 && endJson > startJson) {
      try {
        parsed = JSON.parse(text.slice(startJson, endJson + 1));
      } catch {
        parsed = null;
      }
    }

    const suggestions: Suggestion[] = Array.isArray(parsed?.suggestions)
      ? parsed.suggestions.slice(0, 6).map((s: any) => ({
          priority: ["alta", "media", "baja"].includes(s?.priority) ? s.priority : "media",
          question: String(s?.question || "Revisar logística").slice(0, 180),
          detail: String(s?.detail || "").slice(0, 400),
          orderNumber:
            s?.orderNumber !== undefined && s?.orderNumber !== null && !isNaN(Number(s.orderNumber))
              ? Number(s.orderNumber)
              : null,
          action: s?.action ? String(s.action).slice(0, 30) : "revisar",
        }))
      : [];

    // Fallback determinista si la IA no devolvió JSON.
    if (suggestions.length === 0) {
      for (const o of orders) {
        const p = o.logisticsPlan;
        if (!p) {
          suggestions.push({
            priority: "alta",
            question: `¿Completamos la logística del #${o.orderNumber}?`,
            detail: "No tiene horarios ni transporte definidos.",
            orderNumber: o.orderNumber,
            action: "completar",
          });
        } else if (!p.driverName && !p.driverId) {
          suggestions.push({
            priority: "alta",
            question: `¿Quién será el piloto del #${o.orderNumber}?`,
            detail: "Falta asignar piloto de equipo.",
            orderNumber: o.orderNumber,
            action: "asignar",
          });
        }
      }
      for (const c of conflicts.slice(0, 3)) {
        suggestions.push({ priority: "alta", question: "Hay un choque de recursos", detail: c, action: "revisar" });
      }
    }

    return NextResponse.json({
      success: true,
      data: {
        summary: String(parsed?.summary || "Revisión de la semana lista.").slice(0, 500),
        suggestions: suggestions.slice(0, 6),
      },
    });
  } catch (error) {
    console.error("logistics suggest POST:", error);
    return NextResponse.json({ success: false, error: "No se pudo analizar con Luna" }, { status: 500 });
  }
}
