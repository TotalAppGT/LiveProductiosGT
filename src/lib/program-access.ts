// Acceso a los módulos de "Programas" del Admin:
// Cotizador, Historial de cotizaciones, Requerimiento de equipos, Luxury Travel
// y Bitácora del proyecto.
// Solo Dueño, Admin y Jefe pueden verlos/usarlos. Empleados (bodega, taller,
// ventas, etc.) no tienen acceso aunque tengan otros módulos asignados.

export const PROGRAM_ACCESS_ROLES = ["DUENO", "ADMIN", "JEFE"] as const;

export const PROGRAM_COOKIE_NAME = "lp_prog_session";
export const PROGRAM_COOKIE_MAX_AGE = 8 * 60 * 60; // 8 horas

export function canAccessPrograms(
  input: { role?: string | null } | string | null | undefined
): boolean {
  const role = typeof input === "string" ? input : input?.role;
  return (PROGRAM_ACCESS_ROLES as readonly string[]).includes(String(role || "").toUpperCase());
}
