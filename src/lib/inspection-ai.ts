import OpenAI from "openai";

export type InspectionAIFinding = {
  zona: string;
  tipo: string;
  tamanoAprox: string;
  gravedad: "LEVE" | "MODERADO" | "GRAVE";
  confianza: "ALTA" | "MEDIA" | "BAJA";
  foto?: string;
  recomendacion?: string;
};

export type InspectionAIAnalysis = {
  disponible: true;
  fuente: "vision" | "texto";
  modelo: string;
  resumen: string;
  utilidad: "APTO" | "APTO_CON_OBSERVACIONES" | "NO_APTO";
  riesgo: "BAJO" | "MEDIO" | "ALTO" | "CRITICO";
  hallazgos: InspectionAIFinding[];
  recomendaciones: string[];
  justificacion?: string;
  limitaciones?: string;
  generatedAt: string;
};

export type InspectionPhotoDetail = {
  url: string;
  label: string;
  note?: string;
};

type InspectionDraft = {
  vehicleName?: string | null;
  plate?: string | null;
  km?: number | null;
  fuel?: string | null;
  responsibleName?: string | null;
  inspectorName?: string | null;
  observaciones?: string | null;
  detail?: Array<{ group?: string; label?: string; status?: string; note?: string; critical?: boolean }>;
  photoDetails?: InspectionPhotoDetail[];
};

const SYSTEM_PROMPT = `Eres un perito automotriz de Live Productions GT. Analizas inspecciones 360 de vehículos usando fotografías, checklist y comentarios para estimar daños, tamaño aproximado, gravedad, riesgo y utilidad del vehículo.

Devuelve ÚNICAMENTE un JSON válido con esta estructura exacta:
{
  "resumen": "resumen ejecutivo breve en español",
  "utilidad": "APTO | APTO_CON_OBSERVACIONES | NO_APTO",
  "riesgo": "BAJO | MEDIO | ALTO | CRITICO",
  "hallazgos": [
    {
      "zona": "zona del vehículo (ej: puerta trasera derecha, parachoque delantero)",
      "tipo": "RAYON | GOLPE | ABOLLADURA | CRISTAL | LLANTA | FARO | OTRO",
      "tamanoAprox": "tamaño aproximado legible, ej: '15-25 cm', '5 cm', 'mancha 30x20 cm', 'no estimable'",
      "gravedad": "LEVE | MODERADO | GRAVE",
      "confianza": "ALTA | MEDIA | BAJA",
      "foto": "etiqueta o número de foto relacionada (ej: 'Foto 6 - Esquina delantera der.')",
      "recomendacion": "acción recomendada breve"
    }
  ],
  "recomendaciones": ["recomendaciones generales"],
  "justificacion": "por qué asignas esa utilidad y riesgo",
  "limitaciones": "aclaración de que el tamaño es una estimación visual referencial"
}

Reglas:
- Estima tamaños de forma APROXIMADA usando proporciones visibles del vehículo (paneles, llantas, manijas). Si no se puede apreciar el daño, usa "no estimable" y confianza BAJA.
- No inventes daños que no se vean o reporten.
- Si hay un crítico de seguridad (luces, frenos, llantas, dirección, seguridad) o un daño grave que comprometa el uso, utilidad = NO_APTO y riesgo ALTO o CRITICO.
- Si hay observaciones o daños menores corregibles, utilidad = APTO_CON_OBSERVACIONES y riesgo BAJO o MEDIO.
- Si todo está bien, utilidad = APTO y riesgo = BAJO.
- Incluye un hallazgo por cada rayón, golpe, abolladura, cristal dañado u observación relevante que veas en las fotos o que indiquen las notas.
- Escribe en español claro y profesional.`;

function parseJsonObject(text: string): Record<string, any> | null {
  if (!text) return null;
  let clean = text.trim().replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  try { return JSON.parse(clean); } catch {}
  const start = clean.indexOf("{");
  const end = clean.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try { return JSON.parse(clean.slice(start, end + 1)); } catch {}
  }
  return null;
}

function normalizeAnalysis(raw: Record<string, any>, source: "vision" | "texto", model: string): InspectionAIAnalysis {
  const hallazgos: InspectionAIFinding[] = (Array.isArray(raw.hallazgos) ? raw.hallazgos : []).slice(0, 30).map((h: any) => {
    const gravedadRaw = String(h?.gravedad || h?.severidad || h?.grado || "").toUpperCase();
    const confianzaRaw = String(h?.confianza || "").toUpperCase();
    const gravedad: InspectionAIFinding["gravedad"] =
      /GRAVE|CRITIC|CRÍTIC|SEVERO|ALTA/.test(gravedadRaw) ? "GRAVE"
        : /MODERAD|MEDIO|MEDIA/.test(gravedadRaw) ? "MODERADO"
          : "LEVE";
    const confianza: InspectionAIFinding["confianza"] =
      confianzaRaw === "ALTA" ? "ALTA" : confianzaRaw === "BAJA" ? "BAJA" : (source === "texto" ? "BAJA" : "MEDIA");
    const tipoRaw = String(h?.tipo || h?.tipoDano || h?.tipoDanio || h?.categoria || h?.dano || "OTRO").toUpperCase();
    const tipo = /RAY|SCRATCH/.test(tipoRaw) ? "RAYON" : /GOLPE|ABOLL|DENT/.test(tipoRaw) ? "GOLPE" : /CRISTAL|VIDRIO|PARABRISAS/.test(tipoRaw) ? "CRISTAL" : /LLANTA|NEUMATICO/.test(tipoRaw) ? "LLANTA" : /FARO|LUZ|DIRECCIONAL/.test(tipoRaw) ? "FARO" : tipoRaw.slice(0, 22);
    return {
      zona: String(h?.zona || h?.componente || h?.area || h?.ubicacion || h?.zonaAfectada || "General").slice(0, 160),
      tipo,
      tamanoAprox: String(h?.tamanoAprox || h?.tamano || h?.tamanoAproximado || h?.medida || h?.dimension || h?.dimensiones || "no estimable").slice(0, 80),
      gravedad,
      confianza,
      foto: h?.foto || h?.ubicacionFoto ? String(h.foto || h.ubicacionFoto).slice(0, 120) : undefined,
      recomendacion: h?.recomendacion || h?.accion || h?.sugerencia || h?.descripcion || h?.nota
        ? String(h.recomendacion || h.accion || h.sugerencia || h.descripcion || h.nota).slice(0, 300)
        : undefined,
    };
  });

  const riesgoRaw = String(raw.riesgo || raw.nivelRiesgo || "").toUpperCase();
  let riesgo: InspectionAIAnalysis["riesgo"] =
    /CRITIC|CRÍTIC/.test(riesgoRaw) ? "CRITICO"
      : /ALTO/.test(riesgoRaw) ? "ALTO"
        : /MEDIO|MODERAD/.test(riesgoRaw) ? "MEDIO"
          : /BAJO/.test(riesgoRaw) ? "BAJO"
            : hallazgos.some((h) => h.gravedad === "GRAVE") ? "ALTO" : hallazgos.length ? "MEDIO" : "BAJO";

  const utilidadRaw = String(raw.utilidad || raw.uso || raw.dictamen || "").toUpperCase().replace(/\s+/g, "_");
  const utilidad: InspectionAIAnalysis["utilidad"] =
    /NO_APTO|NO APTO/.test(utilidadRaw) ? "NO_APTO"
      : /APTO_CON_OBSERVACIONES|APTO CON OBSERVACIONES|CON_OBSERVACIONES/.test(utilidadRaw) ? "APTO_CON_OBSERVACIONES"
        : /APTO/.test(utilidadRaw) ? "APTO"
          : (riesgo === "ALTO" || riesgo === "CRITICO") && hallazgos.some((h) => h.gravedad === "GRAVE") ? "NO_APTO"
            : hallazgos.length ? "APTO_CON_OBSERVACIONES" : "APTO";

  const recomendaciones = (Array.isArray(raw.recomendaciones) ? raw.recomendaciones : Array.isArray(raw.acciones) ? raw.acciones : [])
    .map((r: any) => typeof r === "string" ? r.trim() : String(r?.descripcion || r?.accion || r?.texto || "").trim())
    .filter(Boolean).slice(0, 12);
  return {
    disponible: true,
    fuente: source,
    modelo: model,
    resumen: String(raw.resumen || raw.summary || raw.diagnostico || "Análisis generado con IA.").slice(0, 1200),
    utilidad,
    riesgo,
    hallazgos,
    recomendaciones,
    justificacion: raw.justificacion || raw.justify
      ? String(raw.justificacion || raw.justify).slice(0, 1200)
      : undefined,
    limitaciones: raw.limitaciones
      ? String(raw.limitaciones).slice(0, 800)
      : source === "texto"
        ? "Análisis basado en el checklist, observaciones y comentarios de fotos (sin visión de imágenes); los tamaños son referenciales."
        : "Los tamaños son una estimación visual aproximada y referencial; conviene verificarlos físicamente.",
    generatedAt: new Date().toISOString(),
  };
}

function buildSummaryText(draft: InspectionDraft): string {
  const detail = Array.isArray(draft.detail) ? draft.detail : [];
  const lines: string[] = [];
  lines.push(`Vehículo: ${draft.vehicleName || "—"} · Placa: ${draft.plate || "—"}`);
  lines.push(`Kilometraje: ${draft.km ?? "—"} km · Combustible: ${draft.fuel || "—"}`);
  lines.push(`Responsable / piloto: ${draft.responsibleName || "—"} · Inspector: ${draft.inspectorName || "—"}`);
  if (draft.observaciones) lines.push(`Observaciones generales: ${draft.observaciones}`);
  lines.push("", "Checklist (solo puntos con Observación o Crítico):");
  const notOk = detail.filter((d) => d.status && d.status !== "OK");
  if (notOk.length === 0) lines.push("- Todos los puntos del checklist están Bien (OK).");
  for (const d of notOk) {
    lines.push(`- [${d.status}] ${d.group ? `${d.group} · ` : ""}${d.label || "Punto"}${d.critical ? " (crítico)" : ""}: ${d.note || "sin nota"}`);
  }
  const photos = Array.isArray(draft.photoDetails) ? draft.photoDetails : [];
  lines.push("", `Fotografías (${photos.length}) y comentarios:`);
  if (photos.length === 0) lines.push("- Sin fotos.");
  photos.forEach((p, i) => {
    lines.push(`${i + 1}. ${p.label || `Foto ${i + 1}`}${p.note ? `: ${p.note}` : ": sin comentario"}`);
  });
  return lines.join("\n");
}

function getOpenAIKey(): string {
  return String(process.env.OPENAI_API_KEY || "").trim();
}

async function callOpenAIJson(payload: any[], model: string, timeoutMs: number): Promise<Record<string, any> | null> {
  const apiKey = getOpenAIKey();
  if (!apiKey) return null;
  const client = new OpenAI({
    apiKey,
    ...(process.env.OPENAI_BASE_URL ? { baseURL: process.env.OPENAI_BASE_URL } : {}),
    timeout: timeoutMs,
    maxRetries: 0,
  });
  const response = await client.chat.completions.create({
    model,
    messages: payload as any,
    temperature: 0.2,
    max_tokens: 1800,
    response_format: { type: "json_object" },
  } as any);
  const text = response.choices[0]?.message?.content || "";
  return parseJsonObject(text);
}

export async function analyzeInspectionWithAI(draft: InspectionDraft): Promise<InspectionAIAnalysis | null> {
  const summary = buildSummaryText(draft);
  const photos = (Array.isArray(draft.photoDetails) ? draft.photoDetails : [])
    .filter((p) => p?.url && p.url.startsWith("data:image"))
    .slice(0, 16);
  const visionModel = process.env.OPENAI_VISION_MODEL || "gpt-4o-mini";

  if (photos.length > 0 && getOpenAIKey()) {
    try {
      const userContent: any[] = [
        {
          type: "text",
          text: `Analiza esta Inspección 360 con las siguientes fotografías y datos. Devuelve el JSON solicitado.\n\n${summary}`,
        },
      ];
      photos.forEach((p, i) => {
        userContent.push({
          type: "text",
          text: `Foto ${i + 1} — ${p.label || `Foto ${i + 1}`}${p.note ? ` — Comentario: ${p.note}` : ""}`,
        });
        userContent.push({ type: "image_url", image_url: { url: p.url, detail: "auto" } });
      });
      const raw = await callOpenAIJson(
        [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: userContent },
        ],
        visionModel,
        45000
      );
      if (raw) return normalizeAnalysis(raw, "vision", visionModel);
    } catch (e: any) {
      console.error("Inspection AI vision error:", e?.message || e);
    }
  }

  const textUserPrompt = `No hay visión de imágenes disponible en este intento. Analiza la inspección usando el checklist, las observaciones generales y los comentarios de las fotos. Si los comentarios mencionan medidas (cm, metros), úsalas; si no, indica "no estimable". No inventes daños. Aclara en "limitaciones" que el análisis se basó en checklist y comentarios escritos, sin ver las imágenes.\n\n${summary}`;
  const textMessages: Array<{ role: "system" | "user"; content: string }> = [
    { role: "system", content: SYSTEM_PROMPT },
    { role: "user", content: textUserPrompt },
  ];

  // Respaldo de solo texto confiable: DeepSeek (la clave configurada en producción responde).
  const deepseekKey = String(process.env.DEEPSEEK_API_KEY || "").trim();
  if (deepseekKey) {
    const deepseekModel = process.env.DEEPSEEK_TEXT_MODEL || "deepseek-chat";
    try {
      const client = new OpenAI({
        apiKey: deepseekKey,
        baseURL: process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com/v1",
        timeout: 30000,
        maxRetries: 0,
      });
      let text = "";
      try {
        const r = await client.chat.completions.create({
          model: deepseekModel,
          messages: textMessages as any,
          temperature: 0.2,
          max_tokens: 1800,
          response_format: { type: "json_object" },
        } as any);
        text = r.choices[0]?.message?.content || "";
      } catch {
        // Algunos proveedores no aceptan response_format: reintentar sin él.
        const r = await client.chat.completions.create({
          model: deepseekModel,
          messages: textMessages as any,
          temperature: 0.2,
          max_tokens: 1800,
        } as any);
        text = r.choices[0]?.message?.content || "";
      }
      const raw = parseJsonObject(text);
      if (raw) return normalizeAnalysis(raw, "texto", deepseekModel);
    } catch (e: any) {
      console.error("Inspection AI DeepSeek text error:", e?.message || e);
    }
  }

  // Respaldo de solo texto con OpenAI (si tiene créditos)
  if (getOpenAIKey()) {
    try {
      const raw = await callOpenAIJson(textMessages, process.env.OPENAI_TEXT_MODEL || "gpt-4o-mini", 20000);
      if (raw) return normalizeAnalysis(raw, "texto", process.env.OPENAI_TEXT_MODEL || "gpt-4o-mini");
    } catch (e: any) {
      console.error("Inspection AI OpenAI text error:", e?.message || e);
    }
  }

  // Último respaldo: proveedor de IA configurado en Admin > IA (solo texto)
  try {
    const { askAI } = await import("@/lib/ai-brain");
    const txt = await askAI(textMessages, { responseFormat: "json", temperature: 0.2, maxTokens: 1400 });
    const raw = parseJsonObject(txt);
    if (raw) return normalizeAnalysis(raw, "texto", "proveedor-configurado");
  } catch (e: any) {
    console.error("Inspection AI fallback error:", e?.message || e);
  }

  return null;
}
