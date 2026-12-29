// Checklist de Inspección 360 (estado general del vehículo).
// Compartido entre el formulario (cliente) y el API/PDF (servidor).

import { INSPECTION_PHOTO_COUNT, INSPECTION_PHOTO_LABELS } from "@/lib/vehicle-photo-labels";

export { INSPECTION_PHOTO_COUNT, INSPECTION_PHOTO_LABELS };

export type InspectionStatus = "OK" | "OBSERVACION" | "CRITICO";

export type InspectionItemDef = { key: string; label: string; critical?: boolean };
export type InspectionGroupDef = { key: string; label: string; icon: string; items: InspectionItemDef[] };

export const INSPECTION_GROUPS: InspectionGroupDef[] = [
  {
    key: "documentos",
    label: "Documentos y seguridad",
    icon: "📄",
    items: [
      { key: "documentos", label: "Tarjeta de circulación y seguro vigentes", critical: true },
      { key: "extintor", label: "Extintor vigente y con presión", critical: true },
      { key: "botiquin", label: "Botiquín, triángulos y conos" },
      { key: "repuesto", label: "Llanta de repuesto, gato y herramientas" },
    ],
  },
  {
    key: "luces",
    label: "Luces y señalización",
    icon: "💡",
    items: [
      { key: "luces_delanteras", label: "Luces delanteras (bajas y altas)", critical: true },
      { key: "luces_traseras", label: "Luces traseras y stops", critical: true },
      { key: "direccionales", label: "Direccionales y luces de emergencia", critical: true },
      { key: "claxon", label: "Claxon y luz de reversa" },
    ],
  },
  {
    key: "llantas",
    label: "Llantas y frenos",
    icon: "🛞",
    items: [
      { key: "llantas_delanteras", label: "Llantas delanteras (labrado y presión)", critical: true },
      { key: "llantas_traseras", label: "Llantas traseras (labrado y presión)", critical: true },
      { key: "frenos", label: "Frenos (funcionamiento y líquido)", critical: true },
      { key: "suspension", label: "Suspensión y dirección" },
    ],
  },
  {
    key: "mecanica",
    label: "Niveles y mecánica",
    icon: "⚙️",
    items: [
      { key: "aceite", label: "Aceite de motor" },
      { key: "refrigerante", label: "Agua / refrigerante" },
      { key: "bateria", label: "Batería (bornes y sujeción)" },
      { key: "limpiaparabrisas", label: "Limpiaparabrisas y agua" },
    ],
  },
  {
    key: "carroceria",
    label: "Carrocería y vidrios",
    icon: "🚙",
    items: [
      { key: "carroceria", label: "Carrocería (golpes, rayones, óxido)" },
      { key: "parabrisas", label: "Parabrisas y ventanas" },
      { key: "espejos", label: "Espejos retrovisores" },
      { key: "puertas", label: "Puertas, seguros y cinturones", critical: true },
    ],
  },
  {
    key: "interior",
    label: "Interior y limpieza",
    icon: "🧹",
    items: [
      { key: "tablero", label: "Tablero e instrumentos" },
      { key: "aire", label: "Aire acondicionado / calefacción" },
      { key: "tapiceria", label: "Tapicería, alfombras y limpieza" },
      { key: "accesorios", label: "Herramientas y accesorios completos" },
    ],
  },
];

export const INSPECTION_ITEMS: InspectionItemDef[] = INSPECTION_GROUPS.flatMap((g) => g.items);

export type InspectionDetailEntry = {
  key: string;
  label: string;
  group: string;
  status: InspectionStatus;
  note?: string;
  critical?: boolean;
};

export function buildDetail(values: Record<string, { status?: string; note?: string } | undefined>): InspectionDetailEntry[] {
  const out: InspectionDetailEntry[] = [];
  for (const g of INSPECTION_GROUPS) {
    for (const it of g.items) {
      const raw = values[it.key];
      const st = raw?.status === "OBSERVACION" || raw?.status === "CRITICO" ? raw.status : "OK";
      out.push({
        key: it.key,
        label: it.label,
        group: g.label,
        status: st,
        note: String(raw?.note || "").trim() || undefined,
        critical: !!it.critical,
      });
    }
  }
  return out;
}

export type InspectionEvaluation = {
  score: number;
  semaforo: "VERDE" | "AMARILLO" | "ROJO";
  criticos: string;
  total: number;
  ok: number;
  observaciones: number;
  criticosCount: number;
};

export function evaluateInspection(detail: any): InspectionEvaluation {
  const list: any[] = Array.isArray(detail) ? detail : [];
  const total = list.length || INSPECTION_ITEMS.length;
  let points = 0;
  let ok = 0;
  let observaciones = 0;
  const criticos = new Set<string>();
  for (const item of list) {
    const status = item?.status === "OBSERVACION" || item?.status === "CRITICO" ? item.status : "OK";
    if (status === "OK") { points += 1; ok++; }
    else if (status === "OBSERVACION") { points += 0.5; observaciones++; }
    if (status === "CRITICO") criticos.add(String(item?.label || item?.key || "Crítico"));
  }
  const score = Math.max(0, Math.min(100, Math.round((points / Math.max(1, total)) * 100)));
  const criticosCount = criticos.size;
  let semaforo: "VERDE" | "AMARILLO" | "ROJO";
  if (criticosCount > 0) semaforo = "ROJO";
  else if (observaciones > 0) semaforo = score < 60 ? "ROJO" : "AMARILLO";
  else semaforo = score >= 85 ? "VERDE" : "AMARILLO";
  return {
    score,
    semaforo,
    criticos: Array.from(criticos).join(", "),
    total,
    ok,
    observaciones,
    criticosCount,
  };
}


