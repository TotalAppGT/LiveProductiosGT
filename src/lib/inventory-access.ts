/**
 * Permisos de gestión de inventario, bodega y taller.
 * Dueño, Admin y Jefe tienen acceso completo; también los encargados de
 * bodega/taller/inventario (por ejemplo Fatima González y José Marroquín)
 * pueden gestionar desde WhatsApp y consultar reportes acotados con LUNA.
 */

export function normalizeAccessText(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

export function isAdminRole(role?: string | null): boolean {
  return ["DUENO", "ADMIN", "JEFE"].includes(String(role || "").toUpperCase());
}

export function canManageInventory(user: {
  role?: string | null;
  position?: string | null;
  name?: string | null;
}): boolean {
  if (!user) return false;
  if (isAdminRole(user.role)) return true;
  const position = normalizeAccessText(user.position);
  if (/(bodega|taller|inventario|almacen)/.test(position)) return true;
  const name = normalizeAccessText(user.name);
  if (name.includes("fatima") || name.includes("marroquin")) return true;
  return false;
}

export function isWarehouseLead(user: {
  role?: string | null;
  position?: string | null;
  name?: string | null;
}): boolean {
  if (!user) return false;
  if (isAdminRole(user.role)) return true;
  const position = normalizeAccessText(user.position);
  if (position.includes("bodega") || position.includes("inventario") || position.includes("almacen")) return true;
  const name = normalizeAccessText(user.name);
  return name.includes("fatima");
}

// Perfil de técnico de taller: se asigna por el cargo en Personal.
// Para agregar otro técnico, ponerle en su perfil el cargo "Taller" (o "Técnico de taller").
export function isWorkshopTechnicianProfile(user: {
  position?: string | null;
  name?: string | null;
}): boolean {
  if (!user) return false;
  const position = normalizeAccessText(user.position);
  // Solo personal con cargo de Taller (ej. "Taller", "Encargado de Taller",
  // "Técnico de Taller"). Otros cargos "Técnico" (audio, iluminación, etc.)
  // no se mezclan con taller. José Marroquín siempre queda reconocido.
  if (position.includes("taller")) return true;
  const name = normalizeAccessText(user.name);
  return name.includes("marroquin");
}

// Quién puede operar el lado de taller: recibir, diagnosticar, reparar,
// marcar no reparado y entregar a bodega. Es Dueño/Admin/Jefe o un técnico
// con cargo de Taller (José Marroquín).
export function canManageWorkshop(user: {
  role?: string | null;
  position?: string | null;
  name?: string | null;
}): boolean {
  if (!user) return false;
  if (isAdminRole(user.role)) return true;
  return isWorkshopTechnicianProfile(user);
}
