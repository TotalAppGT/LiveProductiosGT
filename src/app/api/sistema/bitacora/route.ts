import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

const ALLOWED_ROLES = new Set(["DUENO", "ADMIN", "JEFE"]);

type ProjectMilestone = {
  date: string;
  area: string;
  title: string;
  detail: string;
  status: "LISTO" | "PROBADO" | "EN PROCESO" | "PENDIENTE";
  evidence?: string;
};

const DEFAULT_MILESTONES: ProjectMilestone[] = [
  {
    date: "2026-12-15",
    area: "Cotizador",
    title: "Integración del Cotizador al admin con sesión única",
    detail:
      "Proxy same-origin, SSO por cookie firmada y acceso desde Programas → Cotizador. Se ajustó el correlativo oficial para arrancar en 11384.",
    status: "PROBADO",
    evidence: "Commit Cotizador 235a214 · admin 8323b0d",
  },
  {
    date: "2026-12-16",
    area: "Cotizador",
    title: "Mejoras del panel de extras y cotización",
    detail:
      "Extras manuales con botones + Agregar equipo, + Agregar subtítulo y + Agregar sub total; se eliminó Agregar total; checkbox para ocultar solo la línea Subtotal.",
    status: "PROBADO",
    evidence: "Commits 32c9d78 y 56b6ede · pruebas 38/38",
  },
  {
    date: "2026-12-16",
    area: "Requerimiento de equipos",
    title: "Requerimiento de equipos y Contabilidad de Equipo integrados",
    detail:
      "Agenda e inventario sincronizados, evento real de prueba, Resumen de Equipo, Extras, PDF provisional y descargas PDF/JSON a través del admin.",
    status: "PROBADO",
    evidence: "Commits admin d23d206 y 1af4bfa",
  },
  {
    date: "2026-12-17",
    area: "Luxury Travel",
    title: "Luxury Travel integrado a pantalla completa",
    detail:
      "Incrustado igual que el Cotizador, con SSO, sin botón externo, sin login visible con sesión activa y con Dashboard/Cotizador funcionando.",
    status: "PROBADO",
    evidence: "Commits admin 8c9a14b y Cotizador cbe91a6",
  },
  {
    date: "2026-12-18",
    area: "Historial de cotizaciones",
    title: "Historial completo y mejorado",
    detail:
      "332 cotizaciones sincronizadas, 41 históricas recuperadas de Render, 664 archivos en R2 (JSON + PDF), 0 faltantes; orden de más reciente a más antigua, filtros por número/fecha/evento y corrección de fechas.",
    status: "PROBADO",
    evidence: "Commits 6b6adcb y 740669f · R2 664/664",
  },
  {
    date: "2026-12-18",
    area: "Infraestructura",
    title: "Paridad del VPS de Live Productions (Coolify)",
    detail:
      "Mismo código en ambos VPS y base del admin sincronizada idéntica: usuarios, tareas, cuadros, inventario, cobros, compras y cotizaciones.",
    status: "PROBADO",
    evidence: "Admin 740669f · Cotizador cbe91a6 · base sincronizada",
  },
  {
    date: "2026-12-19",
    area: "Acceso / SSO",
    title: "Corrección general de acceso a integraciones",
    detail:
      "El admin valida la sesión SSO antes de abrir módulos; sesiones vencidas muestran aviso y redirigen al login del admin; los logins originales de Cotizador/Luxury ya no aparecen dentro del admin.",
    status: "PROBADO",
    evidence: "Admin 820aac5 · Cotizador cbe91a6 · pruebas en ambos VPS",
  },
  {
    date: "2026-12-21",
    area: "Bot de candidatos",
    title: "Integración de solo lectura del bot de candidatos",
    detail:
      "El admin lee la hoja de candidatos del bot de convocatorias (Google Sheets) y expone reportes por plaza, filtro, fecha y pendientes de llamar.",
    status: "PROBADO",
    evidence: "Admin 3a4edf2 · API /api/integrations/livebot/candidates",
  },
  {
    date: "2026-12-21",
    area: "LUNA",
    title: "LUNA con reportes reales para Dueño, Admin y Jefe",
    detail:
      "LUNA puede responder por WhatsApp y por el chat del admin con datos reales de candidatos, inventario, cuadros, logística y cotizaciones. Cada consulta queda registrada en la bitácora de actividad.",
    status: "PROBADO",
    evidence: "Commit 3a4edf2 · pruebas con WhatsApp de Dueño/Admin",
  },
  {
    date: "2026-12-21",
    area: "LUNA",
    title: "Conversación corregida y listados completos en WhatsApp",
    detail:
      "Se corrigió la interceptación de 'lista/listado/completa', Dueño/Admin/Jefe van directo a la IA, LUNA conserva memoria de la conversación y devuelve listados completos agrupados por filtro y ordenados alfabéticamente.",
    status: "PROBADO",
    evidence: "Commits 4bcbaea, cb740b8, 5728fc6 y ee3d282 · prueba con WhatsApp real",
  },
  {
    date: "2026-12-21",
    area: "LUNA",
    title: "LUNA modo agente autónomo con herramientas en tiempo real",
    detail:
      "LUNA decide qué consultar (reporte general, candidatos, inventario, cuadros, logística, cotizaciones, tareas, equipo, finanzas, vehículos, eventos, actividad y búsqueda global), pide aclaración cuando no entiende y responde con datos reales por WhatsApp y chat del admin.",
    status: "PROBADO",
    evidence: "Rama feat/luna-agente-autonomo · pruebas en chat admin y WhatsApp",
  },
  {
    date: "2026-12-22",
    area: "Demo",
    title: "Demostración presencial del sistema completo",
    detail:
      "Recorrido por módulos integrados, LUNA respondiendo reportes con datos reales, bot de candidatos y bitácora de trabajo.",
    status: "PENDIENTE",
    evidence: "Reunión presencial con administradores",
  },
];

async function readCustomMilestones(): Promise<ProjectMilestone[]> {
  try {
    const row = await prisma.systemConfig.findUnique({
      where: { key: "proyecto.bitacora_json" },
    });
    if (!row?.value) return [];
    const parsed = JSON.parse(row.value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function GET(request: NextRequest) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }
    if (!ALLOWED_ROLES.has(String(auth.payload.role || "").toUpperCase())) {
      return NextResponse.json({ success: false, error: "No autorizado" }, { status: 403 });
    }

    const [custom, activities] = await Promise.all([
      readCustomMilestones(),
      prisma.activity.findMany({
        where: { action: { in: ["LUNA_CONSULTA", "WHATSAPP_AI_REPLY", "WHATSAPP_COMMAND"] } },
        orderBy: { createdAt: "desc" },
        take: 80,
        select: {
          id: true,
          action: true,
          resource: true,
          details: true,
          createdAt: true,
          user: { select: { name: true, role: true } },
        },
      }),
    ]);

    const milestones = [...custom, ...DEFAULT_MILESTONES].sort((a, b) =>
      String(b.date || "").localeCompare(String(a.date || ""))
    );

    return NextResponse.json({
      success: true,
      data: {
        milestones,
        activities: activities.map((item) => ({
          id: item.id,
          action: item.action,
          resource: item.resource,
          details: item.details || "",
          createdAt: item.createdAt,
          userName: item.user?.name || "Sistema",
          userRole: item.user?.role || "",
        })),
      },
    });
  } catch (error) {
    console.error("Error cargando bitácora:", error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : "Error interno" },
      { status: 500 }
    );
  }
}
