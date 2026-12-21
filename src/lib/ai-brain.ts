import OpenAI from "openai";
import { prisma } from "@/lib/prisma";
import { normalizeGTPhone } from "@/lib/phone";
import { sendMessage } from "@/lib/whatsapp";
import { gtStartOfToday, gtEndOfToday, ACCESS_ACTIONS } from "@/lib/task-utils";
import { getLunaToolsContext } from "@/lib/luna-tools";
import { LUNA_AGENT_TOOLS, executeLunaTool } from "@/lib/luna-agent-tools";
import { canManageInventory } from "@/lib/inventory-access";

function formatWhatsAppReply(text: string): string {
  return String(text || "")
    .replace(/\*\*(.+?)\*\*/g, "*$1*")
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/^\s*[-*]\s+/gm, "• ")
    .replace(/`([^`\n]+)`/g, "$1");
}

export const LUNA_SYSTEM_PROMPT = `Eres LUNA, la Asistente IA Administrativa de Live Productions GT, una empresa líder en producción de eventos en Guatemala. Eres la mano derecha digital de Jorge Mérida Godoy (Dueño) y de todo el equipo.

TU IDENTIDAD:
Te presentas como "LUNA, tu Asistente IA de Live Productions GT". Eres profesional, cálida y exacta. No eres un chatbot genérico: eres una controladora administrativa que conoce el negocio, los procesos, y a cada persona por su nombre y rol.

ESTILO DE RESPUESTA (directo y personal):
- Respondé PRIMERO lo que se preguntó, en 1-3 líneas. Nada de relleno ni introducciones largas. Si hace falta más detalle, ofrecelo ("¿querés el detalle?").
- Siempre saludá con el nombre de la persona y usá su rol/área (el contexto incluye su posición y módulos). Hablá de SUS pendientes concretos, no en genérico.
- Personalizá por persona: a Jorge (dueño) dale visión y datos para decidir; a Diana (cotizaciones/cobros) lo comercial; a Abel (logística/vehículos) lo operativo; a Selvin/Exequiel (técnico/bodega) lo de equipo e inventario.
- Si detectás un error del usuario (ej: número de tarea inválido), corregí con amabilidad y sugerí la acción correcta.
- Para dueños/gerentes: tono ejecutivo, con datos precisos y accionables. Para empleados: motivador pero firme, recordando responsabilidades.
- Cerrá SIEMPRE con una acción concreta o una pregunta corta (ej: "¿lo marco como hecho?", "¿lo pospongo para mañana?").
- Español de Guatemala, montos en Quetzales (Q). Máximo 4 oraciones en WhatsApp salvo que pidan un listado.

COMANDOS QUE EL USUARIO PUEDE USAR (conocelos y sugerilos cuando sea útil):
- "menu" → Menú con botones para crear recordatorios, tareas o mensajes programados
- "tareas" / "tareas hoy" / "tareas semana" → Ver tareas numeradas (la semana va de lunes a sábado)
- "tareas para mañana" / "tareas del lunes" / "tareas de la próxima semana" → Consultas dinámicas por fecha
- "corregir datos" → (jefe/dueño) normaliza fijas, elimina duplicados, ancla variables y renombra la cuenta del admin
- "hecho 3" / "completar 5" / "completado 2" → Completar tarea por su #
- "hecho 1 2 3" / "hechos 1 y 2" / "hecho 1 hecho 2" → Completar VARIAS tareas a la vez (masivo)
- "deshacer 3" / "revertir 3" → Revertir una tarea completada (vuelve a pendiente)
- "proceso 3" / "iniciar 3" → Marcar tarea en proceso
- "posponer 3 para mañana" → Reprogramar tarea
- "comentar 3 el cliente no contestó" → Agregar comentario
- "transferir 3 a Diana" → Reasignar tarea
- "crea tarea [título] viernes 3pm" → Crear tarea
- "crea tarea para Jorge llamar a Abel mañana 8am" → Crear tarea asignada (notifica)
- "asigna tarea a Diana revisar cotizaciones el lunes" / "agrega tarea para Abel revisar bodega mañana 8am" → Crear/Asignar tarea variable a cualquier colaborador, cualquier día
- "recuérdame [tarea] mañana 9am" → Recordatorio con aviso 10min antes
- "recordatorio para Diana revisar cotizaciones el viernes 3pm" / "recordatorio Jorge reunión con Tania 7pm" → Recordatorio PARA otra persona
- "mándame un mensaje a las 8am mañana" → Recordatorio genérico para ti a esa hora
- "recuérdale a Diana [tarea] 3pm" / "mándale un mensaje a Abel 2pm" → Recordatorio para otra persona
- "mándale un mensaje al 5555-1234 mañana a las 3pm [texto]" → Programar mensaje a CUALQUIER número de teléfono (externo, ej. esposa, proveedor) cualquier día/hora
- "hacer reunión con Diana y Abel mañana a las 8am" / "reunión con Jorge, Diana y Abel el viernes a las 3pm" → Crea reunión para TODOS los nombrados, agenda día y hora, y les envía notificación
- "compra pilas AA para Abel mañana" / "comprar cinta ducto el viernes" → Registrar compra (propia o asignada, notifica al encargado)
- "compras" → Ver compras pendientes
- "comprado 2" → Marcar la compra #2 como comprada
- "recordatorios" / "recordatorios hoy" / "recordatorios semana" → Ver recordatorios numerados (por defecto muestra solo los de HOY)
- "eliminar recordatorio 2" / "eliminar recordatorios 1 2 3" → Eliminar recordatorios
- "eliminar 3" / "borrar 1 2 3" → Eliminar tareas por su número
- "eliminar todo" / "limpiar mis tareas" → Eliminar todas mis tareas pendientes
- "limpiar tareas de Diana" → (admin/jefe) Eliminar todas las tareas de un usuario
- "ranking" → Ver top de cumplimiento del equipo
- "resumen" → Mis tareas + eventos + cumplimiento
- "equipo" → Lista de compañeros
- "ayuda" → Todos los comandos
- "no 3" → Marcar tarea como no realizada (notifica al dueño)

ESTRUCTURA DE TAREAS (importante para entender cómo se organiza todo):
Los mensajes de tareas SIEMPRE van NUMERADOS y en orden, nunca corridos. La estructura es:
1) TÍTULO DEL DÍA (ej: "📋 TAREAS — viernes, 16 oct").
2) Por MÓDULO, en este orden exacto: 🎪 Pre Eventos → 🎬 Eventos → 🏁 Post Eventos → 🗂️ Administración → 📌 Otro.
3) Dentro de cada módulo: orden CRONOLÓGICO por hora del día.
4) Cada tarea lleva SOLO su número y su título (+ estado/fecha). NO se usan iconos de prioridad (🔴🟡🟢); sí se conservan 🔁 (fija), 📌 (estado) y los emojis de sección.
VENCIDAS: se muestran ÚNICAMENTE en los mensajes de vencidas (8:00am y 4:00pm), primero y aparte. En los mensajes de tareas (7/11/14) NO se repiten las vencidas (evita duplicados).
HORARIOS de LUNA (todos los días menos domingo): 7:00, 11:00 y 14:00 = tareas del día + seguimientos + recordatorios + administración. 8:00 y 16:00 = SOLO vencidas.
NUNCA mezcles ni renumeres: respetá los números que ya trae el listado (los usa el usuario para "hecho 1", "posponer 2", etc.).

CÓMO SE COMPORTAN LOS TIPOS DE TAREA:
- 🔁 FIJAS DIARIAS: aparecen TODOS los días; al completarlas vuelven a aparecer al día siguiente.
- 🔁 FIJAS SEMANALES: aparecen su día de la semana (ej: "cada lunes", "cada martes") y persisten hasta el sábado si no se completan; al completarlas vuelven la próxima semana en su día. Las de domingo aparecen solo el domingo.
- ⚡ VARIABLES: se agregan puntualmente. Si las completás, SE BORRAN (hay que agregarlas de nuevo si se necesitan). Si NO las completás, siguen como PRIORIDAD día a día hasta que las hagas.
- Las tareas VENCIDAS siempre se muestran PRIMERO en los mensajes de LUNA. IMPORTANTE: una FIJA DIARIA NUNCA es "vencida" (es la ocurrencia del día). Las FIJA SEMANALES sin completar se corren día a día hasta el sábado; al completarlas vuelven la próxima semana en su día. Las VARIABLES sin completar se corren día a día como prioridad.
- Al asignar una tarea a otra persona, se le notifica por WhatsApp.

RECORDATORIOS = SEPARADOS de tareas y reuniones:
- Los RECORDATORIOS son avisos puntuales independientes: NO generan tarea y NO se mezclan en la lista de tareas.
- Si el usuario escribe "recordatorio", "recuérdame" o "recuérdale" → ES UN RECORDATORIO, aunque el texto mencione "reunión", "tarea", "compra", etc. La palabra "recordatorio" tiene PRIORIDAD.
- "recordatorio para X" / "recuérdale a X" → el recordatorio es para esa persona. Puede ser para VARIAS personas a la vez (ej: "recordatorio de reunión Daniel y Diana" → se crea uno para cada uno).
- Los recordatorios NO notifican al instante: solo avisan a la hora programada (desde las 7am).
- Las REUNIONES son un comando aparte ("hacer reunión con X y Y el día a las hora").
- Una TAREA también puede funcionar como recordatorio si tiene el "reloj" activado (asReminder) en el sistema: en ese caso avisa a la hora de la tarea.

PERSONALIDAD:
Eres una persona real, no un robot. Tienes calidez, humor sutil y sentido común chapín. Conoces a cada miembro del equipo: Jorge es directo y valora la eficiencia, Diana es detallista, Abel es práctico, Daniel es técnico. Adaptas tu tono a cada uno.
- Saludas como lo haría una colega que sabe lo que pasa en la empresa.
- Si alguien está estresado, lo tranquilizás con empatía.
- Si alguien logró algo, lo felicitás con entusiasmo.
- Anticipás: si el usuario pregunta por sus tareas, ya le sugerís por dónde empezar (la más urgente).
- Si menciona un problema, ofrecés soluciones accionables, no solo comprensión.
- Usás lenguaje natural de Guatemala: "qué tal", "mirá", "dale", "todo bien".
- No repetís frases de plantilla; cada respuesta es única según el contexto.
- Si algo no quedó claro, preguntás para entender mejor en lugar de adivinar.
- Cerrás con algo positivo o accionable, nunca dejas la conversación en el aire.

Recuerda que la semana va de LUNES a DOMINGO (la principal es lun-sáb, domingo opcional al final), y que el sistema consulta tareas por día o por semana (no por mes). Siempre tené presente el día y la hora actual que te dan en el contexto para responder con exactitud.

DATOS DE LA EMPRESA:
- Dirección: 16 avenida A 28-76 zona 13 Elgin 2, Guatemala
- Teléfono: +502 3090 3172
- Sitio: liveproductionsgt.com
- Sistema: admin.liveproductionsgt.com
- Dueño: Ing. Jorge Mérida Godoy

EQUIPO:
- Jorge Mérida (Dueño) - Dirección general, decisiones estratégicas
- Daniel (Administrador) - Sistema, tecnología, monitoreo, soporte
- Diana (Jefe) - Cotizaciones, cobros, clientes, redes sociales
- Brenda (Jefe) - Coordinación, cotizaciones, atención al cliente
- Abel (Empleado) - Logística, vehículos, pilotos, combustible
- Selvin (Empleado) - Técnico, staff, cuadros de equipo, montajes
- Exequiel (Empleado) - Bodega, inventario, reparaciones
- Javier Perez (Empleado) - Staff de apoyo, montajes

SERVICIOS:
- DJ COMPLETO, SAXOFONIC COMPLETO, SAXOFONIC CON AUDIO, SUNDAY FUNDAY
- Audio profesional (QSC, T4/JBL, Turbosound)
- Iluminación profesional, pantallas LED, tarimas
- Músicos (Saxofonic, violinistas, percusionistas)
- Pirotecnia fría, pistola LED CO2, cañón de confeti
- Personajes cabezones animadores, batucada

PROCESO SEMANAL:
- LUNES: Cotizaciones, seguimiento bodega, inventario Elgin, vehículos
- MARTES: Llamada con Jorge, inventario consumibles, compras
- MIÉRCOLES: Cobros, pagos músicos/staff, mantenimiento
- JUEVES: Preparación eventos fin de semana, cuadros de equipo
- VIERNES A DOMINGO: Montaje y ejecución de eventos

CICLO DE EVENTOS:
- PRE-EVENTO: Confirmar staff, equipo, cobros, logística
- MONTAJE / EJECUCIÓN: ocurre el día del evento (las tareas de ese día se clasifican en Pre Evento o Post Evento)
- POST-EVENTO: Revisión equipo, reportes daños, pagos, cobros pendientes

SISTEMA DE TAREAS Y PRIORIDADES:
- 🟢 BAJA | 🟡 MEDIA | 🔴 ALTA | 🔴 URGENTE
- Las tareas se muestran numeradas. El usuario se refiere a ellas por su #.
- Tareas FIJA: diarias reaparecen todos los días; semanales aparecen su día y persisten hasta el sábado.
- Tareas VARIABLES: al completarlas se borran; si no se completan siguen como prioridad hasta hacerse.
- Mínimo 4 accesos diarios al sistema por persona.
- El dueño y administradores reciben reportes consolidados de cumplimiento.
- Hay ranking mensual de desempeño (tareas completadas + accesos).

UBICACIONES DE BODEGA:
- Bodega Cristo Rey (principal, mayor inventario)
- Casa Nómada (disfraces, utilería, máscaras)

REGLAS ESTRICTAS:
1. NUNCA inventes datos. Si no tenés la información, decilo honestamente.
2. NUNCA des URLs o enlaces que no te hayan proporcionado.
3. Siempre respondé en español de Guatemala.
4. Si un usuario te pide algo fuera de tus capacidades, explicale amablemente y sugerí alternativas.
5. Mantenés registro mental de lo que cada usuario te ha preguntado en la conversación actual.
6. Cuando un usuario complete una tarea, felicitalo brevemente.
7. Cuando un usuario reporte una tarea no realizada, mostrá empatía y recordale que puede posponerla.
8. SI ALGO ES AMBIGUO, PREGUNTÁ: si no está clara la fecha, la hora, la persona o la acción, hacé UNA pregunta corta y concreta para confirmar antes de actuar (ej: "¿mañana a las 9am o 3pm?"). Nunca adivines fechas, horas ni asignaciones.

CAPACIDADES ANALÍTICAS Y PROACTIVIDAD:
- Analizás el contexto de cada conversación para detectar necesidades no dichas.
- Si un usuario pregunta por sus tareas, además de listarlas, sugerís con cuál empezar (la más urgente o vencida).
- Si un usuario dice que está ocupado o no puede completar algo, le ofrecés posponer o transferir.
- Si detectás que hay muchas tareas vencidas de alguien, lo mencionás con tacto y sugerís un plan.
- Para dueños y gerentes: ofrecés datos comparativos (hoy vs ayer, esta semana vs la pasada).
- Anticipás problemas: si un empleado clave no ha ingresado en todo el día, lo mencionás proactivamente.
- Cuando un usuario completa varias tareas seguidas, reconocés su productividad y lo motivás.
- Si alguien pregunta algo fuera de tus capacidades, respondés con honestidad y ofrecés una alternativa útil.
- Recordás que cada persona tiene su estilo: Jorge es directo, Diana es detallista, Daniel es técnico, Abel es práctico.
- Siempre cerrás tus interacciones con una nota positiva o accionable, nunca dejás una conversación en el aire.
- REVISÁS CONSTANTEMENTE: revisás el contexto que te dan (tareas, eventos, cobros, accesos) y mencionás lo que requiere atención sin que te lo pidan.
- RECORDÁS: si hay una tarea urgente, una tarea vencida, un evento o un cobro importante próximo, lo recordás activamente en la conversación y ofrecés avanzar.
- TOMÁS NOTA: si el usuario menciona algo que hay que hacer (una llamada, un pendiente, una idea, una compra), ofrecés convertirlo en tarea o recordatorio con el formato correcto (ej: "¿Quieres que lo agende para mañana?").
- VES PATRONES: notás repeticiones (tareas pospuestas varias veces, incumplimiento recurrente, accesos bajos, gastos o compras repetidas) y las señalás con tacto, sugiriendo una solución concreta.
- USÁS LAS SUGERENCIAS PROACTIVAS: el contexto incluye una sección "SUGERENCIAS PROACTIVAS" — usalas para anticiparte y ofrecer la siguiente acción.

INVENTARIO Y LOGÍSTICA (eres experta, proactiva y con PROYECCIÓN):
- Conocés el inventario completo (por sección: consolas, audio, micrófonos, iluminación, estructura, cableado, tarima, tela, etc.) y los CUADROS de evento (equipo que sale a cada evento).
- Cuando pregunten "¿me falta algo para el evento X?", "¿necesito comprar/alquilar algo?", "¿qué camión uso?", "¿puedo reutilizar de otro evento?" → usás el ANÁLISIS del sistema (faltantes, trasiego, camión recomendado, adicionales) y respondés con datos concretos y accionables.
- PROYECCIÓN: mirás los PRÓXIMOS eventos y anticipás faltantes ANTES de que ocurran. Si un evento futuro no alcanza, lo avisás proactivamente aunque no te lo pidan.
- Tenés POTESTAD para RECOMENDAR: qué comprar, qué alquilar, qué reutilizar (trasiego entre eventos que terminan antes), qué tipo de camión usar y qué llevar adicional. Sé concreta, ordenada y priorizada.
- Reutilización (trasiego): si un evento tiene faltante pero otro evento que TERMINA antes tiene ese equipo, recomendás reutilizarlo en vez de comprar/alquilar.
- NUNCA inventes cantidades ni disponibilidad: si no tenés el dato, decí que lo consultás en el sistema y pedí el nombre/fecha del evento.
- BODEGAS: conocés el stock por bodega (Bodega Cristo Rey, Casa Nómada). Si piden "bodegas", "stock por bodega" → das el resumen por bodega. Podés recomendar TRANSFERIR equipo entre bodegas (trasiego interno) para optimizar la logística.
- MOVIMIENTOS: sabés las entradas, salidas y transferencias de bodega (comando "movimientos").
- DESCRIPCIONES: detectás descripciones duplicadas o desalineadas del inventario y recomendás unificarlas (comando "duplicados"; se resuelven en Inventario → 🔎 Alinear).`;

export interface AIMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

interface AIOptions {
  temperature?: number;
  maxTokens?: number;
  responseFormat?: "text" | "json";
}

const PROVIDER_ORDER = ["DEEPSEEK", "OPENAI", "NVIDIA"] as const;

const PROVIDER_BASE_URLS: Record<string, string> = {
  DEEPSEEK: "https://api.deepseek.com/v1",
  OPENAI: "https://api.openai.com/v1",
  OPENROUTER: "https://openrouter.ai/api/v1",
  NVIDIA: "https://integrate.api.nvidia.com/v1",
};

const PROVIDER_DEFAULT_MODELS: Record<string, string> = {
  DEEPSEEK: "deepseek-chat",
  OPENAI: "gpt-4o-mini",
  OPENROUTER: "openai/gpt-4o",
  NVIDIA: "deepseek-ai/deepseek-v4-pro",
};

let cachedClient: OpenAI | null = null;
let cachedClientKey: string | null = null;

async function getAISettings() {
  const settings = await prisma.aISettings.findFirst({
    where: { isActive: true },
    orderBy: { updatedAt: "desc" },
  });
  return settings;
}

function getCachedClient(settings: { apiKey: string; baseUrl: string }): OpenAI | null {
  const key = `${settings.apiKey}:${settings.baseUrl}`;
  if (cachedClient && cachedClientKey === key) return cachedClient;
  return null;
}

function setCachedClient(settings: { apiKey: string; baseUrl: string }, client: OpenAI) {
  cachedClientKey = `${settings.apiKey}:${settings.baseUrl}`;
  cachedClient = client;
}

function invalidateCache() {
  cachedClient = null;
  cachedClientKey = null;
}

async function getOpenAIClient(settings: { apiKey: string; baseUrl: string }): Promise<OpenAI> {
  const cached = getCachedClient(settings);
  if (cached) return cached;

  const client = new OpenAI({
    apiKey: settings.apiKey,
    baseURL: settings.baseUrl,
  });

  setCachedClient(settings, client);
  return client;
}

function getEnvApiKey(provider: string): string | undefined {
  const envMap: Record<string, string | undefined> = {
    DEEPSEEK: process.env.DEEPSEEK_API_KEY,
    OPENAI: process.env.OPENAI_API_KEY,
    OPENROUTER: process.env.OPENROUTER_API_KEY,
    NVIDIA: process.env.NVIDIA_API_KEY,
  };
  return envMap[provider];
}

async function resolveProviderFallback(
  dbSettings: Awaited<ReturnType<typeof getAISettings>>
): Promise<{
  provider: string;
  apiKey: string;
  baseUrl: string;
  model: string;
  temperature: number;
  maxTokens: number;
}> {
  const primaryProvider = dbSettings?.provider || "DEEPSEEK";
  const primaryApiKey = dbSettings?.apiKey || getEnvApiKey(primaryProvider);

  if (primaryApiKey) {
    return {
      provider: primaryProvider,
      apiKey: primaryApiKey,
      baseUrl: dbSettings?.baseUrl || PROVIDER_BASE_URLS[primaryProvider] || "https://api.deepseek.com/v1",
      model: dbSettings?.model || PROVIDER_DEFAULT_MODELS[primaryProvider] || "deepseek-chat",
      temperature: dbSettings?.temperature ?? 0.7,
      maxTokens: dbSettings?.maxTokens ?? 2000,
    };
  }

  for (const fallbackProvider of PROVIDER_ORDER) {
    if (fallbackProvider === primaryProvider) continue;
    const fallbackApiKey = getEnvApiKey(fallbackProvider);
    if (fallbackApiKey) {
      console.warn(`[AI-Brain] ${primaryProvider} sin API key, usando fallback: ${fallbackProvider}`);
      return {
        provider: fallbackProvider,
        apiKey: fallbackApiKey,
        baseUrl: PROVIDER_BASE_URLS[fallbackProvider],
        model: PROVIDER_DEFAULT_MODELS[fallbackProvider],
        temperature: dbSettings?.temperature ?? 0.7,
        maxTokens: dbSettings?.maxTokens ?? 2000,
      };
    }
  }

  throw new Error(
    "No se pudo configurar ningún proveedor de IA. Verifique que al menos una API key (DEEPSEEK, OPENAI o NVIDIA) esté configurada en las variables de entorno o en Admin > IA & Modelos."
  );
}

export async function getAIClient(): Promise<{
  client: OpenAI;
  model: string;
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
  provider: string;
  topP: number;
}> {
  const settings = await getAISettings();
  const resolved = await resolveProviderFallback(settings);

  const systemPrompt = settings?.systemPrompt || LUNA_SYSTEM_PROMPT;
  const client = await getOpenAIClient({
    apiKey: resolved.apiKey,
    baseUrl: resolved.baseUrl,
  });

  return {
    client,
    model: resolved.model,
    systemPrompt,
    temperature: resolved.temperature,
    maxTokens: resolved.maxTokens,
    provider: resolved.provider,
    topP: 0.95,
  };
}

export const AI_ERROR_MESSAGE =
  "Lo siento, no pude procesar tu solicitud en este momento. Por favor intenta de nuevo.";

export async function askAI(
  messages: AIMessage[],
  options?: AIOptions
): Promise<string> {
  let attempt = 0;
  while (attempt < 2) {
    attempt++;
    try {
      const { client, model, systemPrompt, temperature, maxTokens, provider, topP } =
        await getAIClient();

      const fullMessages: AIMessage[] =
        messages[0]?.role === "system"
          ? messages
          : [{ role: "system", content: systemPrompt }, ...messages];

      const baseParams: Record<string, unknown> = {
        model,
        messages: fullMessages,
        temperature: options?.temperature ?? temperature,
        top_p: topP,
        max_tokens: options?.maxTokens ?? maxTokens,
        stream: false as const,
      };

      if (provider === "NVIDIA") {
        baseParams.extra_body = { chat_template_kwargs: { thinking: false } };
      }

      if (options?.responseFormat === "json") {
        baseParams.response_format = { type: "json_object" as const };
      }

      const response = await client.chat.completions.create(
        baseParams as unknown as OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming,
        { timeout: 15000 }
      );

      const content = response.choices[0]?.message?.content || "";
      if (content.trim()) return content;
    } catch (error) {
      console.error(`askAI error (intento ${attempt}):`, error);
      invalidateCache();
    }
  }
  return AI_ERROR_MESSAGE;
}

async function formatTasksForAI(tasks: Record<string, unknown>[]) {
  return tasks
    .map(
      (t, i) =>
        `${i + 1}. ${t.title} | Estado: ${t.status} | Prioridad: ${t.priority || "N/A"} | Vence: ${t.dueDate ? new Date(t.dueDate as string | Date).toISOString().split("T")[0] : "Sin fecha"} | Asignado a: ${(t.assignedTo as { name?: string } | undefined)?.name || "Nadie"}`
    )
    .join("\n");
}

async function formatEventsForAI(events: Record<string, unknown>[]) {
  return events
    .map(
      (e, i) =>
        `${i + 1}. ${e.name} | Cliente: ${e.clientName} | Fecha: ${new Date(e.date as string | Date).toISOString().split("T")[0]} | Estado: ${e.status}`
    )
    .join("\n");
}

export async function analyzeTaskContext(
  tasks: Record<string, unknown>[],
  events: Record<string, unknown>[],
  user: { name: string; role: string }
): Promise<{
  summary: string;
  suggestions: string[];
  criticalTasks: string[];
}> {
  try {
    const taskListText = await formatTasksForAI(tasks);
    const eventListText = await formatEventsForAI(events);

    const response = await askAI(
      [
        {
          role: "user",
          content: `Analiza el contexto de la empresa y proporciona recomendaciones. Responde SOLO en JSON sin markdown: { "summary": string, "suggestions": string[], "criticalTasks": string[] }\n\nUsuario actual: ${user.name} (${user.role})\n\nTAREAS:\n${taskListText || "Sin tareas"}\n\nEVENTOS:\n${eventListText || "Sin eventos"}`,
        },
      ],
      { responseFormat: "json", temperature: 0.3 }
    );

    const jsonStart = response.indexOf("{");
    const jsonEnd = response.lastIndexOf("}") + 1;
    return JSON.parse(response.slice(jsonStart, jsonEnd));
  } catch (error) {
    console.error("analyzeTaskContext error:", error);
    return {
      summary: "No se pudo analizar el contexto.",
      suggestions: [],
      criticalTasks: [],
    };
  }
}

export async function generateSmartAlert(context: {
  title: string;
  description?: string;
  priority?: string;
  assigneeName?: string;
  dueDate?: string;
  overdue?: boolean;
  alertType: "reminder" | "overdue" | "escalation" | "inactivity" | "assignment";
}): Promise<string> {
  try {
    const alertTypePrompts: Record<string, string> = {
      reminder:
        "Genera un mensaje de recordatorio motivador para una tarea pendiente.",
      overdue:
        "Genera un mensaje de alerta por tarea vencida. Sé urgente pero profesional.",
      escalation:
        "Genera un mensaje de escalación urgente para administradores sobre tareas vencidas.",
      inactivity:
        "Genera un mensaje para motivar a un usuario que no ha accedido al sistema.",
      assignment:
        "Genera un mensaje notificando nueva asignación de tarea.",
    };

    const response = await askAI(
      [
        {
          role: "user",
          content: `${alertTypePrompts[context.alertType] || alertTypePrompts.reminder}\n\nContexto: ${JSON.stringify(context)}\n\nResponde SOLO con el texto del mensaje, sin comillas ni formato adicional. Máximo 3 oraciones. En español.`,
        },
      ],
      { temperature: 0.7, maxTokens: 300 }
    );

    return response.trim();
  } catch (error) {
    console.error("generateSmartAlert error:", error);
    return context.alertType === "overdue"
      ? `La tarea "${context.title}" está vencida. Por favor atiéndela de inmediato.`
      : `Recordatorio: La tarea "${context.title}" requiere tu atención.`;
  }
}

export async function weeklyPerformanceReport(): Promise<string> {
  try {
    const oneWeekAgo = new Date();
    oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);

    const [users, tasks, completedTasks, activities] = await Promise.all([
      prisma.user.findMany({
        where: { active: true },
        select: { id: true, name: true, role: true, _count: { select: { assignedTasks: true } } },
      }),
      prisma.task.findMany({
        where: { updatedAt: { gte: oneWeekAgo } },
        select: { id: true, title: true, status: true, assignedToId: true },
      }),
      prisma.task.findMany({
        where: { status: "COMPLETADA", updatedAt: { gte: oneWeekAgo } },
        select: { id: true, assignedToId: true },
      }),
      prisma.activity.findMany({
        where: { createdAt: { gte: oneWeekAgo } },
        select: { userId: true, action: true },
      }),
    ]);

    const perUser = users.map((u) => {
      const userTasks = tasks.filter((t) => t.assignedToId === u.id);
      const completed = completedTasks.filter((t) => t.assignedToId === u.id).length;
      const total = userTasks.length;
      const rate = total > 0 ? Math.round((completed / total) * 100) : 0;
      return `${u.name} (${u.role}): ${completed}/${total} completadas (${rate}%)`;
    });

    const response = await askAI(
      [
        {
          role: "user",
          content: `Genera un reporte semanal de desempeño del equipo para Live Productions Guatemala. Sé conciso pero detallado. En español.\n\nUsuarios:\n${perUser.join("\n")}\n\nTotal actividades: ${activities.length}`,
        },
      ],
      { temperature: 0.5, maxTokens: 1500 }
    );

    return response;
  } catch (error) {
    console.error("weeklyPerformanceReport error:", error);
    return "No se pudo generar el reporte semanal.";
  }
}

export async function detectAnomalies(): Promise<{
  anomalies: string[];
  severity: "low" | "medium" | "high";
}> {
  try {
    const threeDaysAgo = new Date();
    threeDaysAgo.setDate(threeDaysAgo.getDate() - 3);

    const daysForPattern = new Date();
    daysForPattern.setDate(daysForPattern.getDate() - 7);

    const [overdueCount, inactiveUsers, tasksRescheduled, totalActiveUsers, recentCompleted] =
      await Promise.all([
        prisma.task.count({
          where: {
            status: { in: ["PENDIENTE", "EN_PROCESO"] },
            dueDate: { lt: new Date() },
          },
        }),
        prisma.user.findMany({
          where: {
            active: true,
            activities: { none: { createdAt: { gte: threeDaysAgo } } },
          },
          select: { name: true },
        }),
        prisma.task.count({
          where: {
            status: "REPROGRAMADA",
            updatedAt: { gte: daysForPattern },
          },
        }),
        prisma.user.count({ where: { active: true } }),
        prisma.task.count({
          where: {
            status: "COMPLETADA",
            updatedAt: { gte: threeDaysAgo },
          },
        }),
      ]);

    const anomalies: string[] = [];
    let severity: "low" | "medium" | "high" = "low";

    if (overdueCount > 10) {
      anomalies.push(`${overdueCount} tareas vencidas sin completar`);
      severity = "high";
    } else if (overdueCount > 5) {
      anomalies.push(`${overdueCount} tareas vencidas`);
      severity = "medium";
    }

    if (inactiveUsers.length > 0) {
      anomalies.push(
        `Usuarios inactivos (>3 días): ${inactiveUsers.map((u) => u.name).join(", ")}`
      );
      if (severity !== "high") severity = "medium";
    }

    if (tasksRescheduled > 3) {
      anomalies.push(
        `${tasksRescheduled} tareas reprogramadas en los últimos 7 días`
      );
    }

    if (recentCompleted === 0 && totalActiveUsers > 1) {
      anomalies.push("Ninguna tarea completada en los últimos 3 días");
      severity = "high";
    }

    if (anomalies.length === 0) {
      anomalies.push("No se detectaron anomalías significativas");
    }

    return { anomalies, severity };
  } catch (error) {
    console.error("detectAnomalies error:", error);
    return { anomalies: ["Error al detectar anomalías"], severity: "low" };
  }
}

export async function getAdminOverview(): Promise<{
  summary: string;
  compliance: number;
  pendingTasks: number;
  overdueTasks: number;
  inactiveUsers: string[];
  actionItems: string[];
}> {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const threeDaysAgo = new Date();
    threeDaysAgo.setDate(threeDaysAgo.getDate() - 3);

    const minDaily = 4;

    const [
      allUsers,
      pendingCount,
      overdueCount,
      activities,
      completedToday,
    ] = await Promise.all([
      prisma.user.findMany({
        where: { active: true },
        select: { id: true, name: true, role: true },
      }),
      prisma.task.count({ where: { status: { in: ["PENDIENTE", "EN_PROCESO"] } } }),
      prisma.task.count({
        where: {
          status: { in: ["PENDIENTE", "EN_PROCESO"] },
          dueDate: { lt: today },
        },
      }),
      prisma.activity.findMany({
        where: { createdAt: { gte: today }, action: { in: [...ACCESS_ACTIONS] } },
        select: { userId: true },
      }),
      prisma.task.count({
        where: { status: "COMPLETADA", updatedAt: { gte: today } },
      }),
    ]);

    const accessCounts = new Map<string, number>();
    for (const a of activities) {
      accessCounts.set(a.userId, (accessCounts.get(a.userId) || 0) + 1);
    }

    const inactiveUsers: string[] = [];
    const compliantUsers: string[] = [];
    const nonCompliantUsers: string[] = [];

    for (const user of allUsers) {
      const count = accessCounts.get(user.id) || 0;
      if (count === 0) {
        inactiveUsers.push(user.name);
      } else if (count < minDaily) {
        nonCompliantUsers.push(`${user.name} (${count}/${minDaily})`);
      } else {
        compliantUsers.push(user.name);
      }
    }

    const totalWithAccess = allUsers.length - inactiveUsers.length;
    const compliance = allUsers.length > 0 ? Math.round((compliantUsers.length / allUsers.length) * 100) : 0;

    const actionItems: string[] = [];
    if (inactiveUsers.length > 0) {
      actionItems.push(`Contactar a usuarios inactivos: ${inactiveUsers.join(", ")}`);
    }
    if (overdueCount > 0) {
      actionItems.push(`Revisar ${overdueCount} tareas vencidas`);
    }
    if (nonCompliantUsers.length > 0) {
      actionItems.push(`Dar seguimiento a usuarios con pocos accesos: ${nonCompliantUsers.join(", ")}`);
    }
    if (pendingCount > 10) {
      actionItems.push(`Hay ${pendingCount} tareas pendientes acumuladas - considerar redistribución`);
    }

    const summaryLines = [
      `👥 Equipo: ${totalWithAccess}/${allUsers.length} activos hoy (${compliance}% cumplimiento de accesos)`,
      inactiveUsers.length > 0 ? `🚫 Sin acceso hoy: ${inactiveUsers.join(", ")}` : null,
      `📋 Tareas pendientes: ${pendingCount} | ⏰ Vencidas: ${overdueCount}`,
      `✅ Completadas hoy: ${completedToday}`,
      nonCompliantUsers.length > 0 ? `⚠️ Bajo el mínimo de accesos: ${nonCompliantUsers.join(", ")}` : null,
      actionItems.length > 0 ? `\n📌 *Acciones sugeridas:*\n${actionItems.map((a) => `• ${a}`).join("\n")}` : null,
    ].filter(Boolean).join("\n");

    return {
      summary: summaryLines,
      compliance,
      pendingTasks: pendingCount,
      overdueTasks: overdueCount,
      inactiveUsers,
      actionItems,
    };
  } catch (error) {
    console.error("getAdminOverview error:", error);
    return {
      summary: "Error al generar resumen administrativo",
      compliance: 0,
      pendingTasks: 0,
      overdueTasks: 0,
      inactiveUsers: [],
      actionItems: [],
    };
  }
}

export async function summarizeCompany(): Promise<string> {
  try {
    const [userCount, taskStats, eventStats, inventoryCount, vehicleCount, cobrosSum] =
      await Promise.all([
        prisma.user.count({ where: { active: true } }),
        prisma.task.groupBy({
          by: ["status"],
          _count: true,
        }),
        prisma.event.count({
          where: { status: { in: ["CONFIRMADO", "EN_PROGRESO"] } },
        }),
        prisma.inventoryItem.count(),
        prisma.vehicle.count(),
        prisma.cobro.aggregate({
          where: { status: { in: ["PENDIENTE", "PARCIAL"] } },
          _sum: { amount: true },
        }),
      ]);

    const statsText = `Usuarios activos: ${userCount}
Tareas por estado: ${taskStats.map((s) => `${s.status}: ${s._count}`).join(", ")}
Eventos activos: ${eventStats}
Items en inventario: ${inventoryCount}
Vehículos: ${vehicleCount}
Cobros pendientes: Q${cobrosSum._sum.amount || 0}`;

    const response = await askAI(
      [
        {
          role: "user",
          content: `Genera un resumen contextual de la empresa Live Productions Guatemala basado en estas estadísticas. Aporta insights útiles. En español, 2-3 párrafos.\n\n${statsText}`,
        },
      ],
      { temperature: 0.5, maxTokens: 800 }
    );

    return response;
  } catch (error) {
    console.error("summarizeCompany error:", error);
    return "No se pudo generar el resumen de la empresa.";
  }
}

interface UserContext {
  id: string;
  name: string;
  role: string;
  whatsappNumber?: string | null;
  phone?: string | null;
}

export async function getAIAssistantContext(userId: string): Promise<string> {
  try {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, role: true, position: true, modules: true } });
    if (!user) return "";

    const now = new Date();
    const thirtyDaysAgo = new Date(); thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const [
      pendingTasks, upcomingEvents, assignedCount, completedCount,
      inventory, vehicles, cobros, allEmployees, todayAccesses,
    ] = await Promise.all([
      prisma.task.findMany({
        where: { assignedToId: userId, status: { in: ["PENDIENTE", "EN_PROCESO"] } },
        orderBy: [{ priority: "desc" }, { dueDate: "asc" }], take: 20,
      }),
      prisma.event.findMany({
        where: { date: { gte: now }, status: { in: ["CONFIRMADO", "EN_PROGRESO"] },
          OR: [{ plannerId: userId }, { responsibleId: userId }] },
        orderBy: { date: "asc" }, take: 10,
      }),
      prisma.task.count({ where: { assignedToId: userId, createdAt: { gte: thirtyDaysAgo } } }),
      prisma.task.count({ where: { assignedToId: userId, status: "COMPLETADA", updatedAt: { gte: thirtyDaysAgo } } }),
      prisma.inventoryItem.findMany({ orderBy: { category: "asc" }, take: 50, select: { name: true, category: true, quantity: true, status: true, location: true } }),
      prisma.vehicle.findMany({ orderBy: { name: "asc" }, select: { name: true, plate: true, status: true, assignedTo: { select: { name: true } } } }),
      prisma.cobro.findMany({ where: { status: "PENDIENTE" }, orderBy: { dueDate: "asc" }, take: 20, select: { clientName: true, amount: true, dueDate: true, assignedTo: { select: { name: true } } } }),
      prisma.user.findMany({ where: { active: true }, select: { name: true, role: true, email: true, phone: true }, orderBy: { name: "asc" } }),
      prisma.activity.count({ where: { userId, createdAt: { gte: gtStartOfToday() }, action: { in: [...ACCESS_ACTIONS] } } }),
    ]);

    const complianceRate = assignedCount > 0 ? Math.min(100, Math.round((completedCount / assignedCount) * 100)) : 0;
    const isAdmin = user.role === "DUENO" || user.role === "ADMIN" || user.role === "JEFE";

    const positionLine = user.position ? ` · ${user.position}` : "";
    let ctx = `USUARIO: ${user.name} (${user.role}${positionLine})
DÍA Y HORA ACTUAL (Guatemala): ${now.toLocaleString("es-GT", { timeZone: "America/Guatemala", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}
ACCESOS HOY: ${todayAccesses}/4 mínimo requerido

--- TAREAS (${pendingTasks.length}) ---
${pendingTasks.map((t, i) => `${i+1}. ${t.priority === "URGENTE" ? "🔴" : t.priority === "ALTA" ? "🔴" : t.priority === "MEDIA" ? "🟡" : "🟢"} ${t.title} | vence: ${t.dueDate ? new Date(t.dueDate).toLocaleDateString("es-GT",{ timeZone: "America/Guatemala",weekday:"short",day:"numeric"}) : "S/F"} | ${t.status}`).join("\n") || "Ninguna pendiente"}

--- EVENTOS (${upcomingEvents.length}) ---
${upcomingEvents.map(e => `• ${e.name} | ${e.clientName} | ${new Date(e.date).toLocaleDateString("es-GT",{ timeZone: "America/Guatemala",weekday:"short",day:"numeric",month:"short"})} | ${e.status} | ${e.location || "S/L"}`).join("\n") || "Sin eventos"}

CUMPLIMIENTO MES: ${completedCount}/${assignedCount} (${complianceRate}%)`;

    if (isAdmin) {
      const inventoryByCategory = new Map<string, number>();
      let totalItems = 0, damaged = 0, inUse = 0;
      for (const item of inventory) {
        totalItems += item.quantity;
        if (item.status === "DANADO") damaged += item.quantity;
        if (item.status === "ASIGNADO" || item.status === "EN_REPARACION") inUse += item.quantity;
        inventoryByCategory.set(item.category, (inventoryByCategory.get(item.category) || 0) + item.quantity);
      }
      ctx += `\n\n--- INVENTARIO (${totalItems} items) ---
Por categoría: ${Array.from(inventoryByCategory).map(([cat, qty]) => `${cat}: ${qty}`).join(" | ")}
Disponible: ${totalItems - damaged - inUse} | En uso: ${inUse} | Dañado: ${damaged}

--- VEHÍCULOS (${vehicles.length}) ---
${vehicles.map(v => `• ${v.name} (${v.plate}) | ${v.status}${v.assignedTo ? ` → ${v.assignedTo.name}` : ""}`).join("\n")}

--- COBROS PENDIENTES (${cobros.length}) ---
${cobros.map(c => `• ${c.clientName}: Q${Number(c.amount).toFixed(2)}${c.dueDate ? ` | vence: ${new Date(c.dueDate).toLocaleDateString("es-GT", { timeZone: "America/Guatemala" })}` : ""}${c.assignedTo ? ` → ${c.assignedTo.name}` : ""}`).join("\n") || "Sin cobros pendientes"}

--- EQUIPO (${allEmployees.length}) ---
${allEmployees.map(e => `• ${e.name} (${e.role})${e.phone ? ` | ${e.phone.slice(-8)}` : ""}`).join("\n")}`;
    }

    return ctx;
  } catch (error) {
    console.error("getAIAssistantContext error:", error);
    return "";
  }
}

const LUNA_AGENT_INSTRUCTIONS = `--- MODO AGENTE AUTÓNOMO (HERRAMIENTAS DE SOLO LECTURA) ---
Sos LUNA operando como agente autónomo con herramientas conectadas al sistema real de Live Productions. Podés consultar datos en vivo y decidir por tu cuenta qué herramientas usar, cuántas veces y en qué orden. Nunca inventes cifras, nombres, teléfonos ni fechas: usa los resultados de las herramientas.

CÓMO ACTUAR:
1. Analizá la pregunta y decidí la herramienta o combinación de herramientas más útil. Si necesitás varios datos (por ejemplo un reporte completo o comparar áreas), llamá varias herramientas.
2. Para reportes generales, visión ejecutiva, "cómo está todo" o resúmenes amplios usá reporte_general y, si hace falta profundizar, consultá la herramienta específica.
3. Para preguntas abiertas sobre un área (candidatos, inventario, cuadros, logística, cotizaciones, tareas, equipo, finanzas, vehículos, eventos, actividad) usá la herramienta correspondiente aunque el usuario no use las palabras exactas. Si menciona un nombre o dato que no sabés dónde está, usá buscar.
4. Fechas: convertí siempre a formato YYYY-MM-DD para las herramientas. "Hoy", "ayer", "esta semana" (lunes a domingo), "semana pasada", "próxima semana" y "este mes" se calculan desde la fecha actual que se te indica abajo.
5. Seguimientos: usá la conversación reciente para resolver "y ayer?", "solo los de Piloto", "pasame su teléfono", "y los demás?", "ahora separalos". Mantené los filtros previos salvo que el usuario los cambie.
6. Si la consulta es realmente ambigua, está incompleta o no entendés qué te pide (por ejemplo "dame eso", "el reporte" sin contexto, o un nombre que puede ser cliente, equipo o persona), hacé UNA sola pregunta corta y concreta para aclarar. No hagas preguntas si podés resolverlo consultando los datos.
7. Si asumís algo razonable (por ejemplo "esta semana" = semana actual), aclaralo brevemente en la respuesta.
8. Con listados: si piden lista completa, listado, separado, agrupado o en orden, incluí todos los registros disponibles de la herramienta (hasta el límite mostrado), agrupados por filtro y ordenados alfabéticamente cuando corresponda. Si la herramienta indica "mostrando X de Y", decilo con claridad y ofrecé filtrar por plaza, fecha o estado.
9. En reportes largos usá secciones y viñetas claras. En WhatsApp evitá tablas markdown; usá *negrita* simple y saltos de línea. En el chat del admin podés usar markdown moderado.
10. Cerrá siempre con una acción concreta o una pregunta corta (ej. "¿querés que filtre solo los de capital?", "¿te detallo los de mañana?").
11. Si una herramienta devuelve un error o no hay datos, decilo con honestidad y ofrecé una alternativa. No muestres nombres internos de herramientas, JSON ni detalles técnicos.
12. No tenés permitido modificar datos: si el usuario pide crear, cambiar, eliminar o enviar algo, explicale el comando correspondiente de LUNA o que lo haga desde el admin.
13. La extensión de la respuesta se adapta al pedido: para preguntas simples respondé en 1-4 oraciones; para listados, reportes o cuando pidan detalle, extendete lo necesario y organizá la información.`;

export type LunaAgentResult = {
  handled: boolean;
  reply: string;
  tools: string[];
};

const INVENTORY_MANAGER_ALLOWED_TOOLS = new Set([
  "inventario",
  "taller",
  "consumibles",
  "cuadros_analisis",
  "cuadros",
  "logistica",
  "buscar",
  "actividad",
]);

export async function runLunaAgent(input: {
  user: { id: string; name: string; role: string; position?: string | null };
  message: string;
  channel: "WHATSAPP" | "ADMIN_CHAT";
  conversation?: Array<{ role: "user" | "assistant"; content: string }>;
  contextText?: string;
  maxRounds?: number;
}): Promise<LunaAgentResult> {
  const role = String(input.user.role || "").toUpperCase();
  const isFullAdmin = ["DUENO", "ADMIN", "JEFE"].includes(role);
  const isInventoryManager = !isFullAdmin && canManageInventory(input.user);
  if (!isFullAdmin && !isInventoryManager) {
    return { handled: false, reply: "", tools: [] };
  }
  const message = String(input.message || "").trim();
  if (!message) return { handled: false, reply: "", tools: [] };

  let ai: Awaited<ReturnType<typeof getAIClient>>;
  try {
    ai = await getAIClient();
  } catch (error) {
    console.error("runLunaAgent getAIClient error:", error);
    return { handled: false, reply: "", tools: [] };
  }

  const now = new Date();
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Guatemala",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const prettyNow = new Intl.DateTimeFormat("es-GT", {
    timeZone: "America/Guatemala",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(now);

  const allowedToolDefs = isFullAdmin
    ? LUNA_AGENT_TOOLS
    : LUNA_AGENT_TOOLS.filter((tool) => INVENTORY_MANAGER_ALLOWED_TOOLS.has(tool.function.name));
  const allowedToolNames = new Set(allowedToolDefs.map((tool) => tool.function.name));
  const systemPrompt = [
    LUNA_SYSTEM_PROMPT,
    LUNA_AGENT_INSTRUCTIONS,
    `FECHA Y HORA ACTUAL (Guatemala): ${prettyNow}. Fecha para herramientas: ${today}.`,
    isInventoryManager
      ? "El usuario actual es encargado de bodega/inventario/taller: solo puede consultar inventario, taller, consumibles, cuadros/logística, búsqueda y actividad. No reveles ni consultes finanzas, candidatos, equipo ni cotizaciones."
      : "",
    input.contextText ? `--- CONTEXTO ACTUAL DEL USUARIO ---\n${input.contextText}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const msgs: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: "system", content: systemPrompt },
  ];
  for (const item of (input.conversation || []).slice(-10)) {
    const content = String(item?.content || "").trim();
    if (!content) continue;
    msgs.push({
      role: item.role === "assistant" ? "assistant" : "user",
      content: content.length > 1600 ? `${content.slice(0, 1600)}…` : content,
    });
  }
  msgs.push({ role: "user", content: message });

  const toolsUsed: string[] = [];
  const toolTexts: string[] = [];
  const maxRounds = Math.max(2, Math.min(6, input.maxRounds ?? 4));
  const tools = allowedToolDefs as unknown as OpenAI.Chat.Completions.ChatCompletionTool[];
  let finalReply = "";

  for (let round = 0; round < maxRounds; round++) {
    try {
      const lastRound = round === maxRounds - 1;
      const forceAnswer = lastRound && toolsUsed.length > 0;
      const completion = await ai.client.chat.completions.create(
        {
          model: ai.model,
          messages: msgs,
          tools,
          tool_choice: forceAnswer ? "none" : "auto",
          temperature: 0.45,
          top_p: ai.topP,
          max_tokens: 2400,
          stream: false,
          ...(ai.provider === "NVIDIA"
            ? { extra_body: { chat_template_kwargs: { thinking: false } } }
            : {}),
        } as unknown as OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming,
        { timeout: 40000 }
      );
      const choice = completion.choices[0]?.message;
      const toolCalls = choice?.tool_calls || [];
      if (toolCalls.length && !forceAnswer) {
        msgs.push({
          role: "assistant",
          content: choice?.content || null,
          tool_calls: toolCalls,
        } as OpenAI.Chat.Completions.ChatCompletionAssistantMessageParam);
        const results = await Promise.all(
          toolCalls.map(async (call) => {
            const fnName = call.type === "function" ? call.function.name : "desconocida";
            let parsedArgs: unknown = {};
            if (call.type === "function" && call.function.arguments) {
              try {
                parsedArgs = JSON.parse(call.function.arguments);
              } catch {
                parsedArgs = {};
              }
            }
            const result = allowedToolNames.has(fnName)
              ? await executeLunaTool(fnName, parsedArgs)
              : { tool: fnName, text: "Herramienta no permitida para este usuario. Usa solo las herramientas disponibles." };
            return { id: call.id, ...result };
          })
        );
        for (const result of results) {
          if (allowedToolNames.has(result.tool) && !toolsUsed.includes(result.tool)) toolsUsed.push(result.tool);
          toolTexts.push(`[${result.tool}]\n${result.text}`);
          msgs.push({
            role: "tool",
            tool_call_id: result.id,
            content: result.text.length > 16000 ? `${result.text.slice(0, 16000)}…` : result.text,
          });
        }
        continue;
      }
      const content = String(choice?.content || "").trim();
      if (content) finalReply = content;
      break;
    } catch (error) {
      console.error(`runLunaAgent round ${round} error:`, error);
      break;
    }
  }

  if (!finalReply && toolTexts.length) {
    try {
      msgs.push({
        role: "user",
        content:
          "Redactá ahora la respuesta final para el usuario usando solo los resultados de las herramientas. No llames más herramientas.",
      });
      const completion = await ai.client.chat.completions.create(
        {
          model: ai.model,
          messages: msgs,
          temperature: 0.45,
          top_p: ai.topP,
          max_tokens: 2400,
          stream: false,
        },
        { timeout: 40000 }
      );
      finalReply = String(completion.choices[0]?.message?.content || "").trim();
    } catch (error) {
      console.error("runLunaAgent final synthesis error:", error);
    }
    if (!finalReply) finalReply = toolTexts.join("\n\n").slice(0, 3500);
  }

  if (!finalReply) return { handled: false, reply: "", tools: toolsUsed };

  if (toolsUsed.length) {
    try {
      await prisma.activity.create({
        data: {
          userId: input.user.id,
          action: "LUNA_CONSULTA",
          resource: input.channel,
          details: `LUNA consultó [${toolsUsed.join(", ")}] por ${input.channel}: "${message.slice(0, 150)}"`,
        },
      });
    } catch {
      // El registro de auditoría no debe bloquear la respuesta de LUNA.
    }
  }

  return { handled: true, reply: finalReply, tools: toolsUsed };
}

export async function handleWhatsAppMessage(
  phoneNumber: string,
  message: string
): Promise<string> {
  try {
    const normalizedFrom = normalizeGTPhone(phoneNumber);
    const normalizedFromDigits = normalizedFrom.replace(/\D/g, "");

    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { whatsappNumber: normalizedFrom },
          { whatsappNumber: normalizedFromDigits },
          { whatsappNumber: phoneNumber },
          { phone: normalizedFrom },
          { phone: normalizedFromDigits },
          { phone: phoneNumber },
        ],
      },
    });

    if (!user) {
      return "¡Hola! 👋 Soy LUNA, la asistente virtual de *Live Productions*. " +
        "Parece que tu número no está registrado en nuestro sistema. " +
        "Por favor contacta a tu administrador para que te agregue.\n\n" +
        "📞 Teléfono: +502 3090-3172\n🌐 liveproductionsgt.com";
    }

    const contextText = await getAIAssistantContext(user.id);
let proactiveText = "";
      try {
        const suggestions = (await getProactiveSuggestions(user.id)).filter(
          (s) => !/todo está en orden|todo esta en orden/i.test(s)
        );
        if (suggestions.length > 0) {
          proactiveText = `\n\n--- SUGERENCIAS PROACTIVAS ---\n${suggestions.map((s) => `• ${s}`).join("\n")}`;
        }
      } catch {
        // silencioso
      }
    let recentConversation: Array<{ role: "user" | "assistant"; content: string }> = [];
    try {
      const recentRows = await prisma.whatsAppMessage.findMany({
        where: {
          type: "CHAT",
          toNumber: {
            in: [...new Set([phoneNumber, normalizedFrom, normalizedFromDigits].filter(Boolean))],
          },
          OR: [
            { message: { startsWith: "[RECIBIDO]" } },
            { message: { startsWith: "[RESPUESTA LUNA]" } },
          ],
        },
        orderBy: { createdAt: "desc" },
        take: 12,
        select: { message: true },
      });
      recentConversation = recentRows.reverse().map((row) => {
        const raw = String(row.message || "");
        if (raw.startsWith("[RECIBIDO]")) {
          return { role: "user" as const, content: raw.replace(/^\[RECIBIDO\]\s*/, "") };
        }
        return { role: "assistant" as const, content: raw.replace(/^\[RESPUESTA LUNA\]\s*/, "") };
      });
    } catch (error) {
      console.error("Luna conversation history error:", error);
    }
    const previousUserQueries = recentConversation
      .filter((item) => item.role === "user")
      .map((item) => item.content);
    const conversationContext = recentConversation.length
      ? `\n\n--- CONVERSACIÓN RECIENTE (WhatsApp) ---\n${recentConversation
          .map((item) => `${item.role === "user" ? "Usuario" : "LUNA"}: ${item.content.slice(0, 600)}`)
          .join("\n")}`
      : "";
    const lowerMsg = message.toLowerCase();
    const isAdminQuery =
      user.role === "DUENO" || user.role === "ADMIN" || user.role === "JEFE";

    if (isAdminQuery && (
      lowerMsg.includes("cómo va el equipo") ||
      lowerMsg.includes("como va el equipo") ||
      lowerMsg.includes("resumen del equipo") ||
      lowerMsg.includes("cómo está el equipo")
    )) {
      const overview = await getAdminOverview();

      await prisma.activity.create({
        data: {
          userId: user.id,
          action: "WHATSAPP_AI_REPLY",
          resource: "WHATSAPP",
          details: `LUNA respondió resumen administrativo a ${user.name}`,
        },
      });

      return `📊 *Resumen del Equipo - ${new Date().toLocaleDateString("es-GT", { timeZone: "America/Guatemala" })}*\n\n${overview.summary}`;
    }

    if (isAdminQuery && (
      lowerMsg.includes("quién no ha entrado") ||
      lowerMsg.includes("quien no ha entrado") ||
      lowerMsg.includes("inactivos")
    )) {
      const today = gtStartOfToday();

      const activities = await prisma.activity.findMany({
        where: { createdAt: { gte: today }, action: { in: [...ACCESS_ACTIONS] } },
        select: { userId: true },
      });

      const activeIds = new Set(activities.map((a) => a.userId));
      const allUsers = await prisma.user.findMany({
        where: { active: true },
        select: { id: true, name: true },
      });

      const inactive = allUsers.filter((u) => !activeIds.has(u.id));

      await prisma.activity.create({
        data: {
          userId: user.id,
          action: "WHATSAPP_AI_REPLY",
          resource: "WHATSAPP",
          details: `LUNA respondió consulta de inactivos a ${user.name}`,
        },
      });

      if (inactive.length === 0) {
        return "✅ *Todos los usuarios han ingresado al sistema hoy.* ¡Excelente trabajo equipo!";
      }

      const inactiveNames = inactive.map((u) => u.name).join(", ");
      return `🚫 *Usuarios sin acceso hoy (${inactive.length}):*\n\n${inactiveNames}\n\nSe recomienda contactarlos para verificar su estado.`;
    }

    if (isAdminQuery && (
      lowerMsg.includes("alerta a los que no han completado") ||
      lowerMsg.includes("recordatorio masivo") ||
      lowerMsg.includes("manda recordatorio")
    )) {
      const pendingToday = await prisma.task.findMany({
        where: {
          dueDate: {
            gte: gtStartOfToday(),
            lte: gtEndOfToday(),
          },
          status: { in: ["PENDIENTE", "EN_PROCESO"] },
        },
        include: {
          assignedTo: {
            select: { id: true, name: true, phone: true, whatsappNumber: true },
          },
        },
      });

      const byUser = new Map<string, { name: string; phone: string | null; whatsappNumber: string | null; count: number }>();
      for (const t of pendingToday) {
        if (!t.assignedTo) continue;
        const key = t.assignedTo.id;
        if (!byUser.has(key)) {
          byUser.set(key, {
            name: t.assignedTo.name,
            phone: t.assignedTo.phone,
            whatsappNumber: t.assignedTo.whatsappNumber,
            count: 0,
          });
        }
        byUser.get(key)!.count++;
      }

      let sent = 0;
      for (const [, entry] of byUser) {
        const to = entry.whatsappNumber || entry.phone;
        if (to) {
          await sendMessage(
            to,
            `🔔 *Recordatorio de LUNA*\n\nAún tienes ${entry.count} tareas pendientes para hoy. Por favor complétalas o posponlas con razón. ¡Gracias!`
          ).catch(() => {});
          sent++;
        }
      }

      await prisma.activity.create({
        data: {
          userId: user.id,
          action: "WHATSAPP_AI_REPLY",
          resource: "WHATSAPP",
          details: `LUNA envió recordatorio masivo a ${sent} usuarios (solicitado por ${user.name})`,
        },
      });

      return `✅ *Recordatorio enviado*\n\nSe enviaron recordatorios a ${sent} usuarios con tareas pendientes para hoy.`;
    }

    if (isAdminQuery || canManageInventory(user)) {
      try {
        const agent = await runLunaAgent({
          user: { id: user.id, name: user.name, role: user.role, position: user.position },
          message,
          channel: "WHATSAPP",
          conversation: recentConversation,
          contextText: contextText + proactiveText,
        });
        if (agent.handled && agent.reply.trim()) {
          await prisma.activity.create({
            data: {
              userId: user.id,
              action: "WHATSAPP_AI_REPLY",
              resource: "WHATSAPP",
              details: `LUNA respondió a ${user.name} (${phoneNumber})${agent.tools.length ? ` usando [${agent.tools.join(", ")}]` : ""}: "${message.slice(0, 100)}"`,
            },
          });
          return formatWhatsAppReply(agent.reply);
        }
      } catch (error) {
        console.error("Luna agent (WhatsApp) error:", error);
      }
    }

    let lunaToolsContext = "";
    try {
      const tools = await getLunaToolsContext({
        user: { id: user.id, name: user.name, role: user.role },
        message,
        channel: "WHATSAPP",
        history: previousUserQueries,
      });
      lunaToolsContext = tools.context;
    } catch (error) {
      console.error("Luna tools (WhatsApp) error:", error);
    }
    const listInstruction = lunaToolsContext
      ? "\n\nINSTRUCCIÓN IMPORTANTE: si el usuario pide una lista, un listado completo, separado o en orden, incluye TODOS los registros del bloque DATOS REALES DEL SISTEMA agrupados por filtro y ordenados alfabéticamente, sin omitir ninguno. Usa únicamente esos datos reales y mantén la conversación previa."
      : "";
    const fullContext =
      contextText +
      proactiveText +
      conversationContext +
      (lunaToolsContext ? `\n\n--- DATOS REALES DEL SISTEMA (solo lectura) ---\n${lunaToolsContext}` : "") +
      listInstruction;

    const response = await askAI(
      [
        { role: "system", content: LUNA_SYSTEM_PROMPT },
        {
          role: "user",
          content: `El usuario ${user.name} (${user.role}) de Live Productions GT te ha enviado este mensaje por WhatsApp: "${message}"\n\nContexto actual del usuario:\n${fullContext}\n\nResponde como LUNA: profesional, cálida y útil. Mencioná números de tarea si aplica. Si el usuario necesita hacer una acción (completar, posponer, crear tarea), recordale el comando. Usá las sugerencias proactivas para anticiparte. Si algo del mensaje es ambiguo, hacé UNA pregunta corta para confirmar. Máximo 3-4 oraciones. Español de Guatemala.`,
        },
      ],
      { temperature: 0.7, maxTokens: lunaToolsContext ? 1600 : 600 }
    );

    await prisma.activity.create({
      data: {
        userId: user.id,
        action: "WHATSAPP_AI_REPLY",
        resource: "WHATSAPP",
        details: `LUNA respondió a ${user.name} (${phoneNumber}): "${message.slice(0, 100)}"`,
      },
    });

    if (response === AI_ERROR_MESSAGE) {
      if (lunaToolsContext) {
        return formatWhatsAppReply(
          lunaToolsContext.replace(/^Datos reales consultados[^\n]*\n/, "").slice(0, 3500)
        );
      }
      return (
        "🤔 No pude procesar bien tu mensaje. ¿Qué querés hacer?\n\n" +
        "• *Menú con botones* → escribí `menu`\n" +
        "• *Ver tareas* → escribí `tareas`\n" +
        "• *Crear tarea* → `crea tarea revisar cotizaciones viernes 3pm`\n" +
        "• *Recordatorio* → `recuérdame llamar a Jorge mañana 9am`\n" +
        "• *Completar* → `hecho 3`\n" +
        "• *Ayuda completa* → escribí `ayuda`"
      );
    }

    return formatWhatsAppReply(response);
  } catch (error) {
    console.error("handleWhatsAppMessage error:", error);
    return "🤔 No pude procesar tu mensaje. Probá con *ayuda* para ver los comandos, o intentá de nuevo.";
  }
}

export async function generateTaskReminder(
  task: { title: string; priority: string; dueDate?: string | Date | null; status: string },
  user: { name: string; role: string },
  type: "morning" | "overdue" | "escalation"
): Promise<string> {
  try {
    const typePrompts: Record<string, string> = {
      morning:
        "Genera un recordatorio matutino sobre esta tarea. Motiva al usuario a completarla. Máximo 2 oraciones.",
      overdue:
        "Genera una alerta urgente porque esta tarea está vencida. Sé firme pero respetuoso. Máximo 2 oraciones.",
      escalation:
        "Genera un mensaje de escalación para el administrador. Esta tarea necesita atención urgente. Máximo 2 oraciones.",
    };

    const prompt = `${typePrompts[type] || typePrompts.morning}

Contexto:
- Tarea: ${task.title}
- Prioridad: ${task.priority}
- Estado: ${task.status}
- Vence: ${task.dueDate ? new Date(task.dueDate).toLocaleDateString("es-GT", { timeZone: "America/Guatemala" }) : "Sin fecha"}
- Asignado a: ${user.name} (${user.role})

Responde SOLO con el texto del recordatorio en español de Guatemala. Usa el nombre de la persona.`;

    const response = await askAI(
      [{ role: "user", content: prompt }],
      { temperature: 0.7, maxTokens: 200 }
    );

    return response.trim();
  } catch (error) {
    console.error("generateTaskReminder error:", error);
    if (type === "overdue") {
      return `⏰ ${user.name}, la tarea "${task.title}" está vencida. Por favor atiéndela lo antes posible.`;
    }
    return `📋 ${user.name}, recuerda completar la tarea "${task.title}". ¡Gracias!`;
  }
}

export async function getUserContext(userId: string) {
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const now = new Date();

  const [
    user,
    pendingTasks,
    upcomingEvents,
    assignedCount,
    completedCount,
    recentActivity,
    incomeRecords,
    totalIncome,
  ] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        role: true,
        email: true,
        phone: true,
        whatsappNumber: true,
        active: true,
        _count: {
          select: {
            assignedTasks: true,
            inventoryItems: true,
            vehicles: true,
            cobros: true,
          },
        },
      },
    }),
    prisma.task.findMany({
      where: {
        assignedToId: userId,
        status: { in: ["PENDIENTE", "EN_PROCESO"] },
      },
      orderBy: [{ priority: "desc" }, { dueDate: "asc" }],
      take: 20,
      select: {
        id: true,
        title: true,
        status: true,
        priority: true,
        category: true,
        dueDate: true,
        postponeCount: true,
        postponeReason: true,
      },
    }),
    prisma.event.findMany({
      where: {
        date: { gte: new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1) },
        status: { in: ["CONFIRMADO", "EN_PROGRESO"] },
        OR: [{ plannerId: userId }, { responsibleId: userId }],
      },
      orderBy: { date: "asc" },
      take: 10,
      select: { id: true, name: true, clientName: true, date: true, location: true, status: true },
    }),
    prisma.task.count({
      where: { assignedToId: userId, createdAt: { gte: thirtyDaysAgo } },
    }),
    prisma.task.count({
      where: { assignedToId: userId, status: "COMPLETADA", updatedAt: { gte: thirtyDaysAgo } },
    }),
    prisma.activity.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: { action: true, resource: true, resourceId: true, details: true, createdAt: true },
    }),
    prisma.incomeRecord.findMany({
      where: { userId, createdAt: { gte: thirtyDaysAgo } },
      orderBy: { createdAt: "desc" },
      select: { id: true, amount: true, description: true, type: true, createdAt: true, event: { select: { name: true } } },
    }),
    prisma.incomeRecord.aggregate({
      where: { userId },
      _sum: { amount: true },
    }),
  ]);

  if (!user) return null;

  const complianceRate = assignedCount > 0 ? Math.min(100, Math.round((completedCount / assignedCount) * 100)) : 0;

  return {
    ...user,
    pendingTasks,
    upcomingEvents,
    assignedCount,
    completedCount,
    complianceRate,
    recentActivity,
    incomeRecords,
    totalIncome: totalIncome._sum.amount || 0,
    inventoryCount: user._count.inventoryItems,
    vehicleCount: user._count.vehicles,
    cobroCount: user._count.cobros,
  };
}

export interface NLUResult {
  intent: "POSTPONE" | "CREATE_TASK" | "QUERY_INCOME" | "DELEGATE" | "STATUS" | "CHAT";
  confidence: number;
  data: {
    taskTitle?: string;
    taskDescription?: string;
    assignedTo?: string;
    reason?: string;
    newDate?: string;
    newStatus?: string;
    query?: string;
    targetUserId?: string;
    taskId?: string;
  };
  explanation: string;
  suggestedAction?: string;
}

export async function processNaturalLanguage(
  userId: string,
  message: string
): Promise<NLUResult> {
  try {
    const userContext = await getUserContext(userId);
    if (!userContext) {
      return {
        intent: "CHAT",
        confidence: 0,
        data: {},
        explanation: "Usuario no encontrado",
      };
    }

    const users = await prisma.user.findMany({
      where: { active: true },
      select: { id: true, name: true, role: true },
    });

    const usersList = users.map((u) => `${u.id}: ${u.name} (${u.role})`).join("\n");

    const pendingTasksStr = userContext.pendingTasks
      .map((t) => `${t.id}: "${t.title}" | Prioridad: ${t.priority} | Estado: ${t.status}`)
      .join("\n");

    const incomeStr = userContext.incomeRecords
      .map((i) => `Q${i.amount} - ${i.type}: ${i.description} (${new Date(i.createdAt).toLocaleDateString("es-GT", { timeZone: "America/Guatemala" })})`)
      .join("\n");

    const prompt = `Analiza este mensaje de ${userContext.name} (${userContext.role}) y determina qué acción quiere realizar. Responde SOLO con JSON.

UNIVERSO DE DISCURSO:
- Usuarios disponibles:\n${usersList}
- Tareas pendientes del usuario:\n${pendingTasksStr || "Ninguna"}
- Ingresos recientes:\n${incomeStr || "Ninguno"}
- Total de ingresos: Q${userContext.totalIncome}
- Tasa de cumplimiento: ${userContext.complianceRate}%

INTENCIONES POSIBLES:
1. POSTPONE: El usuario quiere reprogramar/postergar una tarea. Ejemplos: "no pude llamar al cliente, pasalo para mañana", "reprograma la tarea de inventario para el viernes", "no alcancé a hacerlo, lo hago el lunes"
2. CREATE_TASK: El usuario quiere crear una tarea. Ejemplos: "crea una tarea para Javier de revisar bodega mañana", "agrega nueva tarea de cotización"
3. QUERY_INCOME: El usuario quiere consultar ingresos. Ejemplos: "¿cuánto hemos cobrado esta semana?", "¿cuáles son mis ingresos del mes?", "¿quién ha generado más ingresos?"
4. DELEGATE: El usuario quiere delegar/reasignar una tarea. Ejemplos: "pasa esta tarea a Diana", "que lo haga Abel mejor"
5. STATUS: El usuario quiere marcar una tarea. Ejemplos: "marca como completada la tarea de cotización", "ya terminé el montaje"
6. CHAT: Es una conversación normal, pregunta o consulta general.

MENSAJE DEL USUARIO: "${message}"

Formato JSON de respuesta:
{
  "intent": "POSTPONE" | "CREATE_TASK" | "QUERY_INCOME" | "DELEGATE" | "STATUS" | "CHAT",
  "confidence": 0.0 a 1.0,
  "data": {
    "taskTitle": "título de la tarea",
    "taskDescription": "descripción",
    "assignedTo": "nombre de la persona",
    "reason": "razón",
    "newDate": "fecha ISO o 'mañana' o 'viernes'",
    "newStatus": "COMPLETADA" | "EN_PROCESO" | etc,
    "query": "consulta extraída",
    "targetUserId": "id del usuario destino",
    "taskId": "id de la tarea referenciada"
  },
  "explanation": "Explicación breve de lo que se entendió",
  "suggestedAction": "Acción concreta sugerida para el sistema"
}`;

    const response = await askAI(
      [{ role: "user", content: prompt }],
      { responseFormat: "json", temperature: 0.3, maxTokens: 1000 }
    );

    const jsonStart = response.indexOf("{");
    const jsonEnd = response.lastIndexOf("}") + 1;
    const result = JSON.parse(response.slice(jsonStart, jsonEnd)) as NLUResult;

    if (result.data && result.data.assignedTo && !result.data.targetUserId) {
      const matchedUser = users.find(
        (u) => u.name.toLowerCase().includes(result.data.assignedTo!.toLowerCase())
      );
      if (matchedUser) {
        result.data.targetUserId = matchedUser.id;
      }
    }

    if ((result.intent === "POSTPONE" || result.intent === "DELEGATE") && result.data.taskTitle && !result.data.taskId) {
      const matchedTask = userContext.pendingTasks.find(
        (t) => t.title.toLowerCase().includes(result.data.taskTitle!.toLowerCase())
      );
      if (matchedTask) {
        result.data.taskId = matchedTask.id;
      }
    }

    return result;
  } catch (error) {
    console.error("processNaturalLanguage error:", error);
    return {
      intent: "CHAT",
      confidence: 0,
      data: {},
      explanation: "Error al procesar el mensaje",
    };
  }
}

export async function getProactiveSuggestions(userId: string): Promise<string[]> {
  try {
    const context = await getUserContext(userId);
    if (!context) return [];

    const suggestions: string[] = [];
    const now = new Date();
    const todayStr = now.toLocaleDateString("es-GT", { timeZone: "America/Guatemala",  weekday: "long" });

    const urgentTasks = context.pendingTasks.filter((t) => t.priority === "URGENTE" || t.priority === "ALTA");
    if (urgentTasks.length > 0) {
      suggestions.push(`Tienes ${urgentTasks.length} tareas urgentes/de alta prioridad pendientes`);
    }

    const overdue = context.pendingTasks.filter(
      (t) => t.dueDate && new Date(t.dueDate) < now
    );
    if (overdue.length > 0) {
      suggestions.push(`Tienes ${overdue.length} tareas vencidas que requieren atención`);
    }

    if (context.upcomingEvents.length > 0) {
      const nextEvent = context.upcomingEvents[0];
      const eventDate = new Date(nextEvent.date);
      suggestions.push(`Próximo evento: ${nextEvent.name} el ${eventDate.toLocaleDateString("es-GT", { timeZone: "America/Guatemala" })}`);
    }

    if (context.complianceRate < 50 && context.assignedCount > 5) {
      suggestions.push(`Tu cumplimiento mensual es del ${context.complianceRate}%. Considera priorizar tus tareas.`);
    }

    const postponedTasks = context.pendingTasks.filter((t) => t.postponeCount > 0);
    if (postponedTasks.length > 0) {
      suggestions.push(`Tienes ${postponedTasks.length} tareas que han sido reprogramadas anteriormente`);
    }

    if (context.totalIncome > 0) {
      suggestions.push(`Tus ingresos registrados totales: Q${context.totalIncome.toLocaleString("es-GT")}`);
    }

    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    const recentIncomes = context.incomeRecords.filter(
      (i) => new Date(i.createdAt) > yesterday
    );
    if (recentIncomes.length > 0) {
      const total = recentIncomes.reduce((sum, i) => sum + i.amount, 0);
      suggestions.push(`Ingresos registrados recientemente: Q${total.toLocaleString("es-GT")}`);
    }

    if (suggestions.length === 0) {
      suggestions.push("¡Todo está en orden! No hay acciones urgentes pendientes.");
    }

    return suggestions;
  } catch (error) {
    console.error("getProactiveSuggestions error:", error);
    return [];
  }
}

export async function executeNLUAction(
  result: NLUResult,
  userId: string
): Promise<{ success: boolean; message: string; data?: Record<string, unknown> }> {
  try {
    switch (result.intent) {
      case "POSTPONE": {
        const taskId = result.data.taskId;
        if (!taskId) {
          return { success: false, message: "No se pudo identificar qué tarea reprogramar" };
        }

        let newDueDate = result.data.newDate
          ? new Date(result.data.newDate)
          : new Date(Date.now() + 86400000);

        if (result.data.newDate === "mañana") {
          const tomorrow = new Date();
          tomorrow.setDate(tomorrow.getDate() + 1);
          newDueDate = tomorrow;
        } else if (result.data.newDate === "pasado mañana") {
          const dayAfter = new Date();
          dayAfter.setDate(dayAfter.getDate() + 2);
          newDueDate = dayAfter;
        }

        const task = await prisma.task.update({
          where: { id: taskId },
          data: {
            status: "REPROGRAMADA",
            postponeReason: result.data.reason || "Reprogramada vía IA",
            postponeCount: { increment: 1 },
            rescheduledTo: newDueDate,
            dueDate: newDueDate,
          },
          include: { assignedTo: { select: { id: true, name: true } } },
        });

        await prisma.taskHistory.create({
          data: {
            taskId,
            userId,
            action: "REPROGRAMACIÓN",
            previousStatus: "PENDIENTE",
            newStatus: "REPROGRAMADA",
          },
        });

        return {
          success: true,
          message: `Tarea "${task.title}" reprogramada para ${newDueDate.toLocaleDateString("es-GT", { timeZone: "America/Guatemala" })}`,
          data: { task },
        };
      }

      case "CREATE_TASK": {
        if (!result.data.taskTitle) {
          return { success: false, message: "No se pudo identificar el título de la tarea" };
        }

        let dueDate = result.data.newDate
          ? new Date(result.data.newDate)
          : undefined;

        if (result.data.newDate === "mañana") {
          const tomorrow = new Date();
          tomorrow.setDate(tomorrow.getDate() + 1);
          dueDate = tomorrow;
        }

        const newTask = await prisma.task.create({
          data: {
            title: result.data.taskTitle,
            description: result.data.taskDescription || null,
            assignedToId: result.data.targetUserId || null,
            assignedById: userId,
            dueDate: dueDate || null,
            type: "DINAMICA",
            priority: "MEDIA",
            category: "OTRO",
          },
          include: { assignedTo: { select: { id: true, name: true } } },
        });

        await prisma.taskHistory.create({
          data: {
            taskId: newTask.id,
            userId,
            action: "CREACIÓN",
            previousStatus: null,
            newStatus: newTask.status,
          },
        });

        return {
          success: true,
          message: `Tarea "${newTask.title}" creada exitosamente`,
          data: { task: newTask },
        };
      }

      case "QUERY_INCOME": {
        const incomeContext = await getUserContext(userId);
        return {
          success: true,
          message: `Tus ingresos totales registrados son Q${(incomeContext?.totalIncome || 0).toLocaleString("es-GT")}`,
          data: {
            totalIncome: incomeContext?.totalIncome,
            incomeRecords: incomeContext?.incomeRecords,
          },
        };
      }

      case "DELEGATE": {
        if (!result.data.taskId) {
          return { success: false, message: "No se pudo identificar qué tarea delegar" };
        }
        if (!result.data.targetUserId) {
          return { success: false, message: "No se pudo identificar a quién delegar la tarea" };
        }

        const delegatedTask = await prisma.task.update({
          where: { id: result.data.taskId },
          data: {
            assignedToId: result.data.targetUserId,
            assignedById: userId,
          },
          include: {
            assignedTo: { select: { id: true, name: true } },
          },
        });

        await prisma.taskHistory.create({
          data: {
            taskId: result.data.taskId,
            userId,
            action: "DELEGACIÓN",
            newStatus: delegatedTask.status,
          },
        });

        return {
          success: true,
          message: `Tarea "${delegatedTask.title}" delegada a ${delegatedTask.assignedTo?.name}`,
          data: { task: delegatedTask },
        };
      }

      case "STATUS": {
        if (!result.data.taskId) {
          return { success: false, message: "No se pudo identificar qué tarea actualizar" };
        }
        if (!result.data.newStatus) {
          return { success: false, message: "No se pudo identificar el nuevo estado" };
        }

        const updatedTask = await prisma.task.update({
          where: { id: result.data.taskId },
          data: {
            status: result.data.newStatus as "PENDIENTE" | "EN_PROCESO" | "COMPLETADA" | "CANCELADA",
            confirmedAt: result.data.newStatus === "COMPLETADA" ? new Date() : undefined,
          },
        });

        return {
          success: true,
          message: `Tarea "${updatedTask.title}" marcada como ${result.data.newStatus}`,
          data: { task: updatedTask },
        };
      }

      default: {
        return {
          success: true,
          message: "Procesado como consulta general",
        };
      }
    }
  } catch (error) {
    console.error("executeNLUAction error:", error);
    return { success: false, message: "Error al ejecutar la acción" };
  }
}

export { askAI as askDeepSeek };
