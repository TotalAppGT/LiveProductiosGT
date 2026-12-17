export const INTEGRATION_TEST_EMAILS = (
  process.env.INTEGRATION_TEST_EMAILS ||
  "danielmartinez.50236489582@liveproductions.gt"
)
  .split(",")
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

export const COTIZADOR_BASE_URL = (
  process.env.NEXT_PUBLIC_COTIZADOR_URL ||
  "http://ji06wwu8odrdvroozlitntma.144.202.91.4.sslip.io"
).replace(/\/$/, "");

export type IntegrationModuleKey = "cotizador" | "requerimiento" | "luxury";

// Rutas same-origin servidas por el admin (proxy hacia el Cotizador).
export const INTEGRATION_PATHS: Record<IntegrationModuleKey, string> = {
  cotizador: "/cotizador/index.html",
  requerimiento: "/cotizador/index.html#requerimiento-equipo",
  luxury: "/luxury/index.html?module=dashboard",
};

export type IntegrationModule = {
  key: IntegrationModuleKey;
  title: string;
  menuLabel: string;
  description: string;
  url: string;
  features: string[];
  embeddable: boolean;
};

export const INTEGRATION_MODULES: Record<IntegrationModuleKey, IntegrationModule> = {
  cotizador: {
    key: "cotizador",
    title: "Cotizador Live Productions",
    menuLabel: "Cotizador",
    description:
      "Cotizaciones, paquetes, precios, montajes y PDFs. Es el módulo donde se prepara la propuesta para el cliente.",
    url: `${COTIZADOR_BASE_URL}/#cotizador`,
    features: [
      "Cotizaciones con paquetes y precios",
      "Tipos de montaje y equipo",
      "Generación de PDF",
      "Historial de cotizaciones",
    ],
    embeddable: true,
  },
  requerimiento: {
    key: "requerimiento",
    title: "Requerimiento de equipos",
    menuLabel: "Requerimiento de equipos",
    description:
      "Requerimientos de equipo por evento, colaboradores, tareas y control de lo que se entrega y se devuelve.",
    url: `${COTIZADOR_BASE_URL}/#requerimiento-equipo`,
    features: [
      "Requerimiento por evento",
      "Colaboradores y tareas",
      "Control de entregas",
      "Historial de requerimientos",
    ],
    embeddable: true,
  },
  luxury: {
    key: "luxury",
    title: "Luxury Travel",
    menuLabel: "Luxury Travel",
    description:
      "División de viajes de lujo: cotizaciones, clientes y servicios premium de Live Productions.",
    url: `${COTIZADOR_BASE_URL}/luxury/?module=dashboard`,
    features: [
      "Cotizaciones Luxury",
      "Clientes y servicios premium",
      "Historial de viajes",
      "Acceso por roles",
    ],
    embeddable: false,
  },
};

export function isIntegrationTester(email?: string | null): boolean {
  return !!email && INTEGRATION_TEST_EMAILS.includes(email.trim().toLowerCase());
}
