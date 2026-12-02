// Coincidencia aproximada entre nombres de taller y nombres de inventario.
// La hoja de taller usa nombres como "Pistola CO2 N. 2" mientras el inventario
// los tiene agregados ("Pistola de CO2"). Se comparan palabras significativas.

export type MatchableInventory = { id: string; name: string };

const STOP = new Set([
  "de", "del", "con", "para", "la", "el", "los", "las", "y", "en", "por",
  "modelo", "inventario", "taller", "n", "no", "cm", "mts", "m",
]);

export function normalizeItemName(value: string): string {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function significantTokens(value: string): string[] {
  return normalizeItemName(value)
    .split(" ")
    .filter((t) => t.length >= 3 && !STOP.has(t));
}

export function matchInventoryItem<T extends MatchableInventory>(name: string, items: T[]): T | null {
  const tokens = significantTokens(name);
  if (tokens.length === 0) return null;

  const scored: { item: T; score: number; length: number }[] = [];
  for (const item of items) {
    const target = normalizeItemName(item.name);
    let score = 0;
    for (const token of tokens) {
      if (target.includes(token)) score++;
    }
    if (score > 0) scored.push({ item, score, length: target.length });
  }
  if (scored.length === 0) return null;

  scored.sort((a, b) => b.score - a.score || a.length - b.length);
  const top = scored[0];
  const tied = scored.filter((s) => s.score === top.score && s.length === top.length);
  // Si hay empate exacto entre modelos distintos, es mejor no vincular y que
  // el usuario elija el ítem manualmente al devolver.
  if (tied.length > 1) return null;

  if (top.score >= 2) return top.item;
  // Una sola palabra larga ("semaforo", "andromeda") también sirve.
  if (tokens[0].length >= 5 && top.score === 1) return top.item;
  return null;
}
