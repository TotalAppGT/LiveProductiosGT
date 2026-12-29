// Orden oficial de fotografías de vehículos (se guardan por índice).
// Bitácora de uso: 8 fotos (4 lados + 4 esquinas).
// Inspección 360: 10 fotos (4 lados + 4 esquinas + interior + tablero/KM).
export const VEHICLE_SIDE_PHOTO_LABELS = ["Frontal", "Trasera", "Lateral izq.", "Lateral der."];
export const VEHICLE_CORNER_PHOTO_LABELS = [
  "Esquina delantera izq.",
  "Esquina delantera der.",
  "Esquina trasera izq.",
  "Esquina trasera der.",
];

export const VEHICLE_LOG_PHOTO_LABELS = [...VEHICLE_SIDE_PHOTO_LABELS, ...VEHICLE_CORNER_PHOTO_LABELS];
export const INSPECTION_PHOTO_LABELS = [...VEHICLE_LOG_PHOTO_LABELS, "Interior", "Tablero / KM"];

export const VEHICLE_LOG_PHOTO_COUNT = VEHICLE_LOG_PHOTO_LABELS.length; // 8
export const INSPECTION_PHOTO_COUNT = INSPECTION_PHOTO_LABELS.length; // 10

export const VEHICLE_LOG_PHOTO_HELP = "8 fotos obligatorias: 4 lados y 4 esquinas (solo cámara)";
export const INSPECTION_PHOTO_HELP = "10 fotos obligatorias: 4 lados, 4 esquinas, interior y tablero/KM (solo cámara)";
