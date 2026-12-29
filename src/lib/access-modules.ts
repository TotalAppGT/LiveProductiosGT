import type { UserRole } from "@/types";
import { canManageInventory } from "@/lib/inventory-access";

// Catálogo único de módulos/páginas que se pueden asignar desde Personal.
// El id coincide con el href sin la barra inicial (ej: /compras -> "compras").
export type AccessModuleDef = {
  id: string;
  href: string;
  label: string;
  roles?: UserRole[];
  hint?: string;
};

export type AccessModuleGroup = {
  label: string;
  items: AccessModuleDef[];
};

export const FLEET_MANAGER_ROLES: UserRole[] = ["DUENO", "ADMIN", "JEFE"];
export const PILOT_MODULE_IDS = ["bitacora-vehiculos", "inspeccion-360", "luxury-vip"];
export const FLEET_MODULE_IDS = ["flota", "vehiculos", "vehiculos/pilotos", ...PILOT_MODULE_IDS];

const MANAGER_HINT = "Solo Dueño, Admin o Jefe";

export const ACCESS_MODULE_GROUPS: AccessModuleGroup[] = [
  {
    label: "Inicio",
    items: [
      { id: "dashboard", href: "/dashboard", label: "Dashboard" },
    ],
  },
  {
    label: "Operación",
    items: [
      { id: "tareas", href: "/tareas", label: "Tareas" },
      { id: "eventos", href: "/eventos", label: "Eventos" },
      { id: "ciclo-eventos", href: "/ciclo-eventos", label: "Ciclo de Eventos" },
      { id: "pedidos", href: "/pedidos", label: "Cuadros / Pedidos" },
      { id: "operaciones", href: "/operaciones", label: "Operaciones", roles: ["DUENO", "ADMIN", "JEFE"], hint: MANAGER_HINT },
      { id: "logistica", href: "/logistica", label: "Logística", roles: ["DUENO", "ADMIN", "JEFE"], hint: MANAGER_HINT },
    ],
  },
  {
    label: "Inventario",
    items: [
      { id: "inventario", href: "/inventario", label: "Inventario" },
      { id: "taller", href: "/taller", label: "Taller" },
    ],
  },
  {
    label: "Administración",
    items: [
      { id: "cobros", href: "/cobros", label: "Cobros" },
      { id: "compras", href: "/compras", label: "Compras" },
      { id: "personal", href: "/personal", label: "Personal" },
      { id: "prestamos", href: "/prestamos", label: "Préstamos" },
      { id: "reportes", href: "/reportes", label: "Reportes" },
      { id: "cargos", href: "/cargos", label: "Cargos internos", roles: ["DUENO", "ADMIN", "JEFE"], hint: MANAGER_HINT },
      { id: "asistencia", href: "/asistencia", label: "Asistencia", roles: ["DUENO", "ADMIN", "JEFE"], hint: MANAGER_HINT },
      { id: "aprobaciones", href: "/aprobaciones", label: "Aprobaciones", roles: ["DUENO", "ADMIN", "JEFE"], hint: MANAGER_HINT },
    ],
  },
  {
    label: "Control",
    items: [
      { id: "seguimiento", href: "/seguimiento", label: "Seguimiento" },
      { id: "bitacora-inventario", href: "/bitacora-inventario", label: "Bitácora inventario y taller" },
      { id: "notas", href: "/notas", label: "Notas" },
      { id: "mapa", href: "/mapa", label: "Mapa" },
      { id: "cumplimiento", href: "/cumplimiento", label: "Cumplimiento", roles: ["DUENO", "ADMIN", "JEFE"], hint: MANAGER_HINT },
      { id: "ocupacion", href: "/ocupacion", label: "Ocupación", roles: ["DUENO", "ADMIN", "JEFE"], hint: MANAGER_HINT },
      { id: "monitoreo", href: "/monitoreo", label: "Monitoreo", roles: ["DUENO", "ADMIN", "JEFE"], hint: MANAGER_HINT },
      { id: "bitacora", href: "/bitacora", label: "Bitácora general", roles: ["DUENO", "ADMIN", "JEFE"], hint: MANAGER_HINT },
      { id: "notificaciones", href: "/notificaciones", label: "Notificaciones", roles: ["DUENO", "ADMIN", "JEFE"], hint: MANAGER_HINT },
      { id: "sistema/bitacora-proyecto", href: "/sistema/bitacora-proyecto", label: "Bitácora del proyecto", roles: ["DUENO", "ADMIN", "JEFE"], hint: MANAGER_HINT },
      { id: "admin", href: "/admin", label: "Admin", roles: ["DUENO", "ADMIN"], hint: "Solo Dueño o Admin" },
    ],
  },
];

export const ACCESS_MODULE_DEFS: AccessModuleDef[] = ACCESS_MODULE_GROUPS.flatMap((g) => g.items);
export const ACCESS_MODULE_BY_ID: Record<string, AccessModuleDef> = Object.fromEntries(
  ACCESS_MODULE_DEFS.map((m) => [m.id, m])
);

// Los módulos de flota visibles en el menú (se manejan por rol/Piloto, no por checkboxes).
const FLEET_HREFS = new Set(["/flota", "/vehiculos", "/vehiculos/pilotos", "/bitacora-vehiculos", "/inspeccion-360", "/luxury-vip"]);
const PILOT_HREFS = new Set(["/bitacora-vehiculos", "/inspeccion-360", "/luxury-vip"]);

export function normalizeRole(role?: string | null): UserRole {
  const r = String(role || "").toUpperCase();
  if (r === "DUENO" || r === "ADMIN" || r === "JEFE" || r === "EMPLEADO") return r;
  return "EMPLEADO";
}

export function isManagerRole(role?: string | null): boolean {
  return FLEET_MANAGER_ROLES.includes(normalizeRole(role));
}

export function isFleetManager(role?: string | null): boolean {
  return FLEET_MANAGER_ROLES.includes(normalizeRole(role));
}

export function parseModules(modules?: string | null): string[] {
  return Array.from(
    new Set(
      String(modules || "")
        .split(",")
        .map((m) => m.trim())
        .filter(Boolean)
    )
  );
}

export function serializeModules(list: string[]): string {
  return Array.from(new Set((list || []).map((m) => String(m || "").trim()).filter(Boolean))).join(",");
}

export function isModuleAllowedForRole(moduleId: string, role?: string | null): boolean {
  const def = ACCESS_MODULE_BY_ID[moduleId];
  if (!def) return false;
  if (def.roles && !def.roles.includes(normalizeRole(role))) return false;
  return true;
}

export function allModuleIdsForRole(role?: string | null): string[] {
  return ACCESS_MODULE_DEFS.filter((m) => isModuleAllowedForRole(m.id, role)).map((m) => m.id);
}

// Permiso para una ruta/módulo del menú.
// - Dueño/Admin/Jefe ven todos los módulos de flota; el resto depende de sus checkboxes.
// - Los pilotos ven Bitácora de uso, Inspección 360 y Luxury VIP.
// - La gestión de vehículos, pilotos y dashboard de flota es solo para Dueño/Admin/Jefe.
export function canAccessModule(
  user: { role?: string | null; modules?: string | null; isPilot?: boolean | null; position?: string | null; name?: string | null } | null | undefined,
  moduleId: string
): boolean {
  if (!user) return false;
  const role = normalizeRole(user.role);
  const manager = isFleetManager(role);
  const href = "/" + moduleId.replace(/^\/+/, "");

  if (FLEET_HREFS.has(href)) {
    if (manager) return true;
    return PILOT_HREFS.has(href) && !!user.isPilot;
  }

  if (moduleId === "perdidas") {
    // Pérdidas se habilita por cargo (Bodega / Taller / Inventario / Administrador).
    return canManageInventory(user);
  }

  const def = ACCESS_MODULE_BY_ID[moduleId];
  if (def?.roles && !def.roles.includes(role)) return false;

  const modules = parseModules(user.modules);
  if (modules.length > 0) return modules.includes(moduleId);
  if (manager) return true;
  return ["dashboard", "tareas"].includes(moduleId);
}

export function moduleIdForPath(pathname: string): string | null {
  const clean = "/" + String(pathname || "").split("?")[0].replace(/^\/+/, "");
  // Coincidencia más específica primero (ej: /vehiculos/pilotos antes de /vehiculos).
  const candidates = [
    ...ACCESS_MODULE_DEFS.map((m) => m.href),
    ...Array.from(FLEET_HREFS),
    "/perdidas", // módulo especial por cargo (Bodega/Taller/Inventario/Administrador)
  ].sort((a, b) => b.length - a.length);
  for (const href of candidates) {
    if (clean === href || clean.startsWith(href + "/")) return href.replace(/^\/+/, "");
  }
  return null;
}

export function canAccessPath(
  user: { role?: string | null; modules?: string | null; isPilot?: boolean | null; position?: string | null; name?: string | null } | null | undefined,
  pathname: string
): boolean {
  if (!user) return false;
  const moduleId = moduleIdForPath(pathname);
  if (!moduleId) return true; // Rutas no catalogadas mantienen su control actual (roles/páginas).
  return canAccessModule(user, moduleId);
}
