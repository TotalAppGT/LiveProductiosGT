import fs from "fs";
import path from "path";
import PDFDocument from "pdfkit";

const COLORS = {
  primary: "#0f2557",
  blue: "#1e3a8a",
  accent: "#2563eb",
  soft: "#eef4ff",
  soft2: "#e8f0fe",
  border: "#dbe3ef",
  dark: "#0f172a",
  slate: "#334155",
  muted: "#64748b",
  green: "#15803d",
  greenSoft: "#dcfce7",
  amber: "#b45309",
  amberSoft: "#fef3c7",
  red: "#b91c1c",
  redSoft: "#fee2e2",
  gray: "#f8fafc",
};

const PAGE = { size: "LETTER", margin: 44, top: 64, bottom: 52 };
const CONTENT_WIDTH = 612 - PAGE.margin * 2;

function logoBuffer(): Buffer | null {
  try {
    const p = path.join(process.cwd(), "public", "logo.png");
    if (fs.existsSync(p)) return fs.readFileSync(p);
  } catch {}
  return null;
}

const PROMPT_LINES = [
  "Estás trabajando en Live Productions GT (Admin + Cotizador).",
  "",
  "Repositorio local: /Users/macuser/Proyectos/LiveProductiosGT (rama main).",
  "Antes de cambiar nada revisá pwd, git status -sb, git branch y git log --oneline -5.",
  "Leé AGENTS.md y esta guía como contexto del proyecto.",
  "",
  "Reglas:",
  "- Editá solo archivos de este repositorio.",
  "- No ejecutes la app, ni bases de datos, ni servidores locales.",
  "- No toques .env, credenciales, tokens ni llaves privadas.",
  "- No instales dependencias ni modifiques package.json sin autorización.",
  "- No hagas git init ni crees repositorios nuevos. Si el panel Git de la app falla,",
  "  es un problema del entorno: solo editá archivos dentro de la carpeta del proyecto y avisá.",
  "- No hagas commit, push, merge ni Pull Request salvo que te lo pida explícitamente.",
  "- Si no podés ver un archivo, pedime que te lo pegue antes de inventar su contenido.",
  "- Hacé cambios pequeños y enfocados; al terminar mostrame archivos cambiados, resumen y",
  "  git diff (o la lista de cambios si Git no está disponible).",
  "",
  "Tarea de esta conversación: [describir acá el cambio que se necesita].",
];

async function main() {
  const outDir = path.join(process.cwd(), "docs");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "GUIA-CODEX-DIANA.pdf");

  const doc = new PDFDocument({
    size: "LETTER",
    autoFirstPage: false,
    bufferPages: true,
    info: {
      Title: "Guía de contexto y trabajo para Codex - Live Productions GT",
      Author: "Live Productions GT",
      Subject: "Contexto del proyecto Admin + Cotizador para Codex",
    },
  });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const bottom = () => doc.page.height - doc.page.margins.bottom;
  const contentPage = () => {
    doc.addPage({ size: PAGE.size, margin: PAGE.margin });
    doc.page.margins.top = PAGE.top;
    doc.page.margins.bottom = PAGE.bottom;
    doc.y = PAGE.top;
  };
  const ensure = (h: number) => {
    if (doc.y + h > bottom()) contentPage();
  };

  function section(num: string | number, title: string) {
    ensure(72);
    const y = doc.y;
    doc.roundedRect(PAGE.margin, y, CONTENT_WIDTH, 24, 4).fill(COLORS.soft);
    doc.rect(PAGE.margin, y + 3, 4, 18).fill(COLORS.accent);
    doc.circle(PAGE.margin + 19, y + 12, 8.5).fill(COLORS.blue);
    doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#ffffff").text(String(num), PAGE.margin + 10, y + 8.5, { width: 18, align: "center", lineBreak: false });
    doc.font("Helvetica-Bold").fontSize(10.5).fillColor(COLORS.blue).text(title.toUpperCase(), PAGE.margin + 34, y + 7, { lineBreak: false });
    doc.y = y + 32;
  }

  function subheading(text: string) {
    ensure(30);
    doc.font("Helvetica-Bold").fontSize(9.8).fillColor(COLORS.primary).text(text, PAGE.margin, doc.y, { width: CONTENT_WIDTH });
    doc.y += 13;
  }

  function para(text: string, opts?: { size?: number; color?: string; gap?: number; italic?: boolean }) {
    const size = opts?.size ?? 9.1;
    const font = opts?.italic ? "Helvetica-Oblique" : "Helvetica";
    doc.font(font).fontSize(size);
    const h = doc.heightOfString(text, { width: CONTENT_WIDTH, lineGap: 1.8 });
    ensure(h + 6);
    doc.fillColor(opts?.color || COLORS.dark).text(text, PAGE.margin, doc.y, { width: CONTENT_WIDTH, lineGap: 1.8 });
    doc.y += (opts?.gap ?? 6);
  }

  function bullets(items: string[], opts?: { indent?: number; size?: number }) {
    const indent = opts?.indent ?? 12;
    const size = opts?.size ?? 9.1;
    const width = CONTENT_WIDTH - indent - 6;
    for (const item of items) {
      doc.font("Helvetica").fontSize(size);
      const h = doc.heightOfString(item, { width, lineGap: 1.8 });
      ensure(h + 4);
      const y = doc.y;
      doc.circle(PAGE.margin + 4, y + 4.2, 1.8).fill(COLORS.accent);
      doc.font("Helvetica").fontSize(size).fillColor(COLORS.dark).text(item, PAGE.margin + indent + 2, y, { width, lineGap: 1.8 });
      doc.y = y + h + 3;
    }
    doc.y += 3;
  }

  function numbered(items: string[]) {
    items.forEach((item, idx) => {
      const indent = 20;
      const width = CONTENT_WIDTH - indent - 4;
      doc.font("Helvetica").fontSize(9.1);
      const h = doc.heightOfString(item, { width, lineGap: 1.8 });
      ensure(h + 5);
      const y = doc.y;
      doc.circle(PAGE.margin + 8, y + 5, 8).fill(COLORS.soft);
      doc.font("Helvetica-Bold").fontSize(8).fillColor(COLORS.blue).text(String(idx + 1), PAGE.margin, y + 2.2, { width: 16, align: "center", lineBreak: false });
      doc.font("Helvetica").fontSize(9.1).fillColor(COLORS.dark).text(item, PAGE.margin + indent, y, { width, lineGap: 1.8 });
      doc.y = y + h + 5;
    });
    doc.y += 2;
  }

  function keyValue(rows: [string, string][], labelW = 158) {
    for (const [label, value] of rows) {
      doc.font("Helvetica").fontSize(8.9);
      const h = Math.max(20, doc.heightOfString(value, { width: CONTENT_WIDTH - labelW - 16, lineGap: 1.5 }) + 10);
      ensure(h);
      const y = doc.y;
      doc.rect(PAGE.margin, y, CONTENT_WIDTH, h).fill("#ffffff").lineWidth(0.5).strokeColor(COLORS.border).stroke();
      doc.rect(PAGE.margin, y, labelW, h).fill(COLORS.gray);
      doc.moveTo(PAGE.margin + labelW, y).lineTo(PAGE.margin + labelW, y + h).lineWidth(0.5).strokeColor(COLORS.border).stroke();
      doc.font("Helvetica-Bold").fontSize(8.1).fillColor(COLORS.slate).text(label, PAGE.margin + 8, y + 6, { width: labelW - 12, lineBreak: false });
      doc.font("Helvetica").fontSize(8.8).fillColor(COLORS.dark).text(value, PAGE.margin + labelW + 8, y + 5.5, { width: CONTENT_WIDTH - labelW - 16, lineGap: 1.5 });
      doc.y = y + h;
    }
    doc.y += 8;
  }

  function callout(title: string, text: string, kind: "info" | "warn" | "success" | "danger" = "info") {
    const palette = {
      info: { bg: COLORS.soft, border: "#bfdbfe", color: COLORS.blue },
      warn: { bg: COLORS.amberSoft, border: "#fcd34d", color: COLORS.amber },
      success: { bg: COLORS.greenSoft, border: "#86efac", color: COLORS.green },
      danger: { bg: COLORS.redSoft, border: "#fecaca", color: COLORS.red },
    }[kind];
    doc.font("Helvetica").fontSize(8.9);
    const textH = doc.heightOfString(text, { width: CONTENT_WIDTH - 24, lineGap: 1.8 });
    const h = textH + 30;
    ensure(h + 8);
    const y = doc.y;
    doc.roundedRect(PAGE.margin, y, CONTENT_WIDTH, h, 6).fill(palette.bg).lineWidth(0.7).strokeColor(palette.border).stroke();
    doc.font("Helvetica-Bold").fontSize(8.4).fillColor(palette.color).text(title, PAGE.margin + 12, y + 8, { width: CONTENT_WIDTH - 24, lineBreak: false });
    doc.font("Helvetica").fontSize(8.9).fillColor(COLORS.dark).text(text, PAGE.margin + 12, y + 20, { width: CONTENT_WIDTH - 24, lineGap: 1.8 });
    doc.y = y + h + 10;
  }

  function codeBlock(lines: string[]) {
    const text = lines.join("\n");
    const innerW = CONTENT_WIDTH - 26;
    doc.font("Courier").fontSize(7.7);
    const textH = doc.heightOfString(text, { width: innerW, lineGap: 1.5 });
    const h = textH + 20;
    ensure(h + 8);
    const y = doc.y;
    doc.roundedRect(PAGE.margin, y, CONTENT_WIDTH, h, 5).fill(COLORS.gray).lineWidth(0.7).strokeColor(COLORS.border).stroke();
    doc.rect(PAGE.margin, y + 3, 3.5, h - 6).fill(COLORS.accent);
    doc.font("Courier").fontSize(7.7).fillColor(COLORS.dark).text(text, PAGE.margin + 14, y + 10, { width: innerW, lineGap: 1.5 });
    doc.y = y + h + 10;
  }

  // ===================== COVER =====================
  doc.addPage({ size: "LETTER", margin: 0 });
  const pw = doc.page.width;
  const grad = doc.linearGradient(0, 0, pw, 350);
  grad.stop(0, "#0b1d45").stop(0.55, "#1e3a8a").stop(1, "#2563eb");
  doc.rect(0, 0, pw, 350).fill(grad);
  // decorative circles
  doc.circle(pw - 40, 45, 110).fillOpacity(0.07).fill("#ffffff").fillOpacity(1);
  doc.circle(pw - 125, 290, 80).fillOpacity(0.06).fill("#ffffff").fillOpacity(1);

  const logo = logoBuffer();
  doc.roundedRect(52, 48, 62, 62, 12).fill("#ffffff");
  if (logo) {
    try { doc.image(logo, 58, 54, { fit: [50, 50], align: "center", valign: "center" }); } catch {}
  }
  doc.font("Helvetica-Bold").fontSize(11).fillColor("#bfdbfe").text("LIVE PRODUCTIONS GT", 128, 56, { lineBreak: false });
  doc.font("Helvetica").fontSize(8.5).fillColor("#dbeafe").text("Control de Flota · Admin · Cotizador", 128, 72, { lineBreak: false });

  doc.font("Helvetica-Bold").fontSize(27).fillColor("#ffffff").text("Guía de contexto y trabajo para Codex", 52, 148, { width: pw - 104, lineGap: 1 });
  doc.font("Helvetica").fontSize(12.5).fillColor("#dbeafe").text("Admin + Cotizador · Live Productions GT", 52, 217, { lineBreak: false });
  doc.roundedRect(52, 252, 250, 26, 13).fill("#ffffff");
  doc.font("Helvetica-Bold").fontSize(8.1).fillColor(COLORS.primary).text("DOCUMENTO DE APOYO PARA EL CHAT DE CODEX", 60, 261, { width: 234, align: "center", lineBreak: false });

  // Cover info cards
  doc.y = 388;
  const cardY = 388;
  const gap = 12;
  const cw = (CONTENT_WIDTH - gap) / 2;
  const card = (x: number, y: number, w: number, label: string, value: string) => {
    doc.roundedRect(x, y, w, 62, 6).fill("#ffffff").lineWidth(0.7).strokeColor(COLORS.border).stroke();
    doc.font("Helvetica-Bold").fontSize(7.2).fillColor(COLORS.muted).text(label.toUpperCase(), x + 12, y + 11, { width: w - 24, lineBreak: false });
    doc.font("Helvetica-Bold").fontSize(10.3).fillColor(COLORS.primary).text(value, x + 12, y + 27, { width: w - 24 });
  };
  card(PAGE.margin, cardY, cw, "Preparada para", "Diana · Live Productions GT");
  card(PAGE.margin + cw + gap, cardY, cw, "Fecha", "28 de diciembre de 2026 · Versión 1.0");
  card(PAGE.margin, cardY + 74, cw, "Repositorio", "TotalAppGT/LiveProductiosGT");
  card(PAGE.margin + cw + gap, cardY + 74, cw, "Rama y referencia", "main · último commit de código: a7cc763");

  doc.roundedRect(PAGE.margin, cardY + 158, CONTENT_WIDTH, 150, 8).fill(COLORS.soft).lineWidth(0.7).strokeColor("#bfdbfe").stroke();
  doc.font("Helvetica-Bold").fontSize(10.5).fillColor(COLORS.blue).text("Cómo usar esta guía", PAGE.margin + 16, cardY + 172, { lineBreak: false });
  const steps = [
    "Abrí Codex en la Mac y adjuntá este PDF al chat (clip +, o arrastralo al cuadro de mensaje).",
    "Pegá el prompt de arranque de la página 2 y esperá que Codex confirme el repositorio.",
    "Pedile el cambio con el mayor detalle posible y revisá el diff antes de commit o push.",
  ];
  let sy = cardY + 194;
  steps.forEach((s, i) => {
    doc.circle(PAGE.margin + 27, sy + 5, 8).fill(COLORS.accent);
    doc.font("Helvetica-Bold").fontSize(8).fillColor("#ffffff").text(String(i + 1), PAGE.margin + 19, sy + 2, { width: 16, align: "center", lineBreak: false });
    doc.font("Helvetica").fontSize(8.9).fillColor(COLORS.dark).text(s, PAGE.margin + 42, sy, { width: CONTENT_WIDTH - 58, lineGap: 1.5 });
    sy += 26;
  });

  calloutFooterOnCover();
  function calloutFooterOnCover() {
    doc.roundedRect(PAGE.margin, 746, CONTENT_WIDTH, 34, 5).fill("#f8fafc").lineWidth(0.6).strokeColor(COLORS.border).stroke();
    doc.font("Helvetica-Bold").fontSize(7.6).fillColor(COLORS.slate).text("Recordatorio: la Mac solo edita código y sube a GitHub. No ejecuta la app, ni bases de datos, ni migraciones.", PAGE.margin + 12, 758, { width: CONTENT_WIDTH - 24, align: "center", lineBreak: false });
  }

  // ===================== PAGE 2: PROMPT =====================
  contentPage();
  section(1, "Prompt de arranque (copiar y pegar en el chat)");
  callout("Usalo al inicio de cada conversación", "Adjuntá este PDF al chat de Codex y pegá el siguiente texto reemplazando la última línea por la tarea concreta. Si Codex puede leer archivos del repo, también alcanza con pedirle que lea AGENTS.md y docs/GUIA-CODEX-DIANA.md.", "info");
  codeBlock(PROMPT_LINES);

  section(2, "Datos del proyecto");
  keyValue([
    ["Repositorio Admin/Cotizador", "TotalAppGT/LiveProductiosGT"],
    ["Carpeta local en la Mac de Diana", "/Users/macuser/Proyectos/LiveProductiosGT"],
    ["Rama de trabajo", "main"],
    ["Stack", "Next.js (App Router) + TypeScript + Prisma + PostgreSQL + Tailwind"],
    ["Admin en producción", "admin.liveproductionsgt.com"],
    ["Deploy", "Coolify despliega automáticamente al hacer push o merge a main"],
    ["Repo Cotizador", "LiveP-Pro/Cotizador-Live-Productions (carpeta vecina ~/Proyectos/Cotizador-Live-Productions)"],
    ["Último commit de código de referencia", "a7cc763 (28/12/2026). Verificar git log por si hay commits posteriores."],
  ]);

  // ===================== PAGE 3: RULES + MAP =====================
  section(3, "Reglas de trabajo para Codex");
  bullets([
    "Editar solo archivos de este repositorio.",
    "No ejecutar npm run dev, npm start, bases de datos, migraciones ni servidores locales.",
    "No tocar .env, credenciales, tokens ni archivos con accesos privados.",
    "Antes de modificar: revisar pwd, git status -sb, git branch y git log --oneline -5.",
    "No hacer git init ni inicializar repositorios nuevos. Si Git no responde en la app, continuar editando archivos normalmente y avisar.",
    "No hacer commit, push, merge ni Pull Request salvo pedido explícito.",
    "No instalar dependencias ni modificar package.json / package-lock.json sin autorización.",
    "Cambios pequeños y enfocados; no reformatear archivos completos ni tocar módulos ajenos.",
    "Mantener el estilo existente: TypeScript, Tailwind, componentes en src/components y APIs en src/app/api.",
    "Al terminar mostrar: archivos cambiados, resumen del cambio y git diff (o lista de cambios si Git no está disponible).",
    "Si un cambio requiere modificar prisma/schema.prisma o la base de datos, avisarlo claramente: la actualización de schema la coordina el administrador, no la Mac.",
  ]);

  section(4, "Mapa del sistema");
  keyValue([
    ["src/app/(dashboard)/", "Pantallas del Admin: Dashboard, Cotizador/Historial, Pedidos, Logística, Tareas, Personal, Inventario, Taller, Pérdidas, Vehículos/Flota, Bitácoras, Inspección 360, Luxury VIP, Reportes y Administración."],
    ["src/app/api/", "Endpoints REST con autenticación JWT. Roles: DUENO > ADMIN > JEFE > EMPLEADO."],
    ["src/lib/", "Lógica compartida: PDFs, sync con Google Sheets, inspección 360, compartir PDF, Prisma, auth y utilidades."],
    ["src/components/vehicles/", "CameraCaptureButton (cámara en vivo, sin galería) y SignaturePad (firma digital)."],
    ["prisma/schema.prisma", "Modelos: Vehicle, VehicleDriver, VehicleLog, VehicleInspection, LuxuryTrip, LuxuryStop, VehicleMaintenance, entre otros."],
    ["AGENTS.md", "Reglas automáticas que Codex lee al abrir el proyecto."],
    ["docs/", "Documentación del proyecto. Esta guía está en docs/GUIA-CODEX-DIANA.md y docs/GUIA-CODEX-DIANA.pdf."],
  ], 150);

  // ===================== FLOTA =====================
  section(5, "Flota / Vehículos (lo más reciente)");
  subheading("Rutas del módulo");
  bullets([
    "/flota — Dashboard de flota.",
    "/vehiculos — Listado, alta, edición, mantenimiento, cambio de estado y eliminación.",
    "/vehiculos/pilotos — Pilotos y choferes.",
    "/bitacora-vehiculos — Bitácora de uso (salida y regreso).",
    "/inspeccion-360 — Inspección general 360.",
    "/luxury-vip — Viajes de la flota Luxury VIP.",
  ]);

  subheading("Vehículos");
  bullets([
    "Campo fleet: GENERAL (hoja Vehiculos) o LUXURY (hoja VehiculosLuxury, usado en Luxury VIP).",
    "Estados: DISPONIBLE, EN_USO, EN_MANTENIMIENTO, FUERA_SERVICIO.",
    "Eliminar vehículo: botón visible solo para ADMIN y DUENO (el backend responde 403 a JEFE y EMPLEADO).",
    "Pide confirmación. Bloquea si el vehículo está EN_USO o tiene bitácora abierta, viaje Luxury abierto o está asignado a eventos.",
    "Conserva bitácoras, inspecciones y viajes históricos (quita el vínculo al vehículo), elimina mantenimientos del vehículo y quita la fila de la hoja Vehiculos o VehiculosLuxury.",
  ]);

  subheading("Pilotos");
  bullets([
    "Modelo VehicleDriver con vínculo opcional userId a User.",
    "Se pueden agregar desde empleados registrados o manualmente.",
    "Quitar de pilotos borra el registro de VehicleDriver sin eliminar el usuario del sistema; en la hoja Responsables marca Activo=NO.",
  ]);

  subheading("Bitácora de uso");
  bullets([
    "La salida queda abierta (EN_USO, Pendiente de regreso) hasta que el vehículo vuelve.",
    "Solo se permite un uso abierto por vehículo (la API responde 409 si se intenta abrir otro).",
    "Al volver se cierra la bitácora (FINALIZADO): kilometraje final mayor o igual al de salida, niveles, 6 fotos de retorno, firma y observaciones.",
    "Gasolina/cargas de combustible: temporalmente fuera del flujo (sin botón Registrar combustible, sin formulario de 4 fotos y sin sección de gasolina en el PDF). Se mantiene el nivel de combustible en salida y retorno.",
    "Fotos: 6 ángulos, tomadas solo con cámara en vivo (CameraCaptureButton), sin galería, con validación de calidad y opción de repetir.",
    "Firmas digitales de salida y regreso. PDF abierto (1 página) o completo (2 páginas). Compartir PDF con botón nativo (sharePdfNative), sin envío automático por WhatsApp.",
  ]);

  subheading("Inspección 360");
  bullets([
    "Inspección general del vehículo; no es una salida.",
    "Checklist de 24 puntos en 6 grupos con estado Bien, Observación o Crítico.",
    "Semáforo: cualquier crítico o score < 60 -> ROJO; observaciones o score < 85 -> AMARILLO; todo bien y score >= 85 -> VERDE.",
    "6 fotos, firma, observaciones y PDF con checklist agrupado, KPIs, fotos y firma.",
  ]);

  subheading("Luxury VIP");
  bullets([
    "Flota separada (fleet = LUXURY, Mercedes-Benz).",
    "Viaje con cliente, pax, piloto, ruta, kilómetros, inventario/limpieza, niveles, paradas, cierre y firmas.",
    "PDF de 1 página en el ejemplo actual, con tabla de paradas y cierre.",
  ]);

  subheading("PDFs de flota");
  bullets([
    "Estilo compartido en src/lib/pdf-fleet-layout.ts. Generadores: vehicle-log-pdf.ts, inspection-360-pdf.ts y luxury-trip-pdf.ts.",
    "Encabezado azul con logo y código, secciones numeradas, tablas en 2 columnas, fotos en cuadrícula 3x2, firmas en recuadros y pie con numeración de páginas.",
    "Ejemplos en el escritorio: EJEMPLO-PDF-BITACORA-USO-COMPLETA, EJEMPLO-PDF-BITACORA-SALIDA-PENDIENTE, EJEMPLO-PDF-INSPECCION-360-MEJORADO y EJEMPLO-PDF-LUXURY-VIP-MEJORADO (todos del 2026-12-28).",
  ]);

  subheading("Sincronización con Google Sheets");
  bullets([
    "Hoja oficial Control de Vehículos: ID 1VySa7LbThlEyS1KDbNY05aeaAfn1ht-XuNaz4tuia4Y. Script ID de Apps Script: 1x7Bxgqoj3SOdrH10TmBCO2bMIvWYSDgwEXOaUv64f0Y7Q1WP0s8XpXlB.",
    "Hojas espejo: Vehiculos, VehiculosLuxury, Responsables, Viajes, Bitacora, Inspeccion360, Luxury y LuxuryParadas.",
    "La app es la fuente principal; la hoja de Google se mantiene como espejo/exportación. Implementación en src/lib/vehicle-sheets.ts.",
    "Para pruebas que no deban tocar la hoja real: usar SystemConfig con clave vehicle_sheet_sync valor NO y restaurar o eliminar al terminar.",
    "No dejar filas ni datos de prueba en la hoja real.",
  ]);

  // ===================== CONTEXTO / ESTADO =====================
  section(6, "Resumen de la sesión anterior (contexto)");
  subheading("Completado");
  bullets([
    "Taller / Pérdidas / Inventario / Bitácoras: formulario completo de taller, flujo bodega (Fátima) -> taller (José) -> bodega (Fátima), técnico con cargo Taller, bitácora, repuestos y reportes PDF; pérdidas multi-ítem, ingreso de producto, bitácora general con búsqueda y reportes; Bitácora del proyecto al final del menú Control.",
    "Inventario de producción: 5443 disponible / 0 en taller / 31 perdidos; taller limpio (0 tickets, 0 bitácoras).",
    "Módulo Flota/Vehículos: rutas, modelos Prisma, cámara en vivo, firma digital, PDFs, compartir nativo, vista previa PDF, pilotos desde empleados y eliminación de piloto sin borrar usuario, sync real con la hoja y limpieza de pruebas.",
    "PDFs rediseñados: bitácora de uso (pendiente 1 página / completa 2 páginas), Inspección 360 (2 páginas), Luxury VIP (1 página).",
    "Gasolina quitada temporalmente del flujo de bitácora de uso.",
    "Bitácora de uso: salida abierta que se cierra al volver, con validación de un solo uso abierto por vehículo.",
    "Eliminar vehículos: botón solo para ADMIN/DUEÑO, confirmación, protección de historial y limpieza de hoja; probado en producción 11/11 PASS.",
    "AGENTS.md y esta guía (docs/GUIA-CODEX-DIANA.md y docs/GUIA-CODEX-DIANA.pdf).",
  ]);

  subheading("Pendiente / en curso");
  bullets([
    "Codex en la Mac de Diana: la app no detecta bien la carpeta o Git. Es un tema de entorno de la app, no del código. Mientras tanto, Codex solo edita archivos y Diana guarda/sube con GitHub Desktop, o se corrige el entorno de la app (ver sección 9).",
    "Registrar vehículos reales cuando el usuario los confirme, en Admin -> Vehículos con flota GENERAL o LUXURY.",
    "Verificar que el último commit esté desplegado en la réplica Live (VPS 144.202.91.4) además de producción (VPS 149.28.105.1).",
  ]);

  subheading("Bloqueado / decisiones de negocio");
  bullets([
    "Cutover DNS/SSL de TotalApp hacia VPS Live.",
    "Activar/migrar R2 desde el bucket temporal.",
    "Revisar sincronización Historial Admin (Cotizador 337 vs Admin 336; faltaba #11399).",
    "Cotizaciones duplicadas de Render (#11348, #11384, #11388).",
    "Permisos del link temporal de cuadros y estructura de plantillas Google Sheets de Brenda.",
  ]);

  subheading("Producción y referencias");
  keyValue([
    ["Admin producción", "admin.liveproductionsgt.com (VPS TotalApp, app Coolify uu0oijjorg9wqjqanlfzpncp)"],
    ["Réplica Live", "VPS 144.202.91.4, app Coolify dmsprywn7jeeb5lygtwcx6cd"],
    ["Cotizador oficial", "App Coolify ji06wwu8odrdvroozlitntma, commit 6237e6a"],
    ["Seguridad", "No incluir contraseñas, tokens ni credenciales en chats, documentos ni commits."],
  ], 126);

  // ===================== WORKFLOW =====================
  section(7, "Flujo seguro para hacer un cambio");
  numbered([
    "Abrir un chat nuevo de Codex dentro del proyecto, adjuntar esta guía y pegar el prompt de arranque.",
    "Describir el cambio con detalle: módulo o pantalla, comportamiento esperado, qué no cambiar y criterio de terminado.",
    "Codex revisa archivos y muestra el diff. Revisarlo antes de aceptar.",
    "Si el cambio está bien: con Git funcionando en la app, crear rama, commit y push (o PR) según indique Diana. Si el panel Git de la app falla, usar GitHub Desktop (ver sección 9) para crear rama, commit, push y PR/merge.",
    "Al llegar a main, Coolify despliega automáticamente. Verificar en producción.",
    "Si el cambio toca prisma/schema.prisma, avisar antes: requiere revisar compatibilidad y actualizar la base de datos desde el servidor, no desde la Mac.",
  ]);

  section(8, "Prompts útiles");
  subheading("Explorar sin cambiar");
  codeBlock(["Leé AGENTS.md y docs/GUIA-CODEX-DIANA.md. Revisá los archivos relacionados", "con [módulo] y explicame cómo funciona hoy. No cambies nada todavía."]);
  subheading("Cambio de UI");
  codeBlock(["En la pantalla [ruta], agregá [comportamiento]. Mantené el estilo existente.", "No cambies endpoints ni lógica de otros módulos. Al terminar mostrame", "archivos cambiados y git diff."]);
  subheading("Cambio de PDF");
  codeBlock(["Modificá el generador de PDF de [bitácora / inspección / Luxury] para [cambio].", "Mantené el estilo de src/lib/pdf-fleet-layout.ts. No toques la API ni la base", "de datos. Mostrame el diff."]);
  subheading("Si Git falla en la app");
  codeBlock(["No ejecutes git init ni comandos de Git. Solo editá los archivos necesarios", "dentro del proyecto y mostrame la lista de cambios con el contenido modificado."]);

  // ===================== TROUBLESHOOTING =====================
  section(9, "Si Codex no detecta la carpeta o Git en la Mac");
  numbered([
    "Actualizar la app: ChatGPT -> Check for Updates; reiniciar con Cmd + Q.",
    "Permisos de macOS: Configuración del Sistema -> Privacidad y seguridad -> Acceso total al disco -> activar ChatGPT. En Archivos y carpetas, permitir Documentos, Escritorio y Descargas.",
    "Abrir la carpeta correcta: en Codex, Cmd + O -> Cmd + Shift + G -> /Users/macuser/Proyectos/LiveProductiosGT -> Open. No usar New project ni crear carpetas en Documents/ChatGPT.",
    "Configuración del chat: Work in = This computer (Local), Worktree desactivado, permisos Ask for approval.",
    "Si dice not a Git repository: verificar en Terminal cd ~/Proyectos/LiveProductiosGT && git status -sb && git log --oneline -3. Si el repo está bien, es un bug de la app (sandbox/permisos de .git). No ejecutar git init.",
    "Plan B sin terminal para Diana: usar GitHub Desktop solo para guardar y subir. Instalar GitHub Desktop e iniciar sesión con la cuenta de GitHub de la empresa; File -> Add Local Repository -> /Users/macuser/Proyectos/LiveProductiosGT; crear rama (Current Branch -> New Branch); pedir el cambio a Codex; revisar archivos cambiados en GitHub Desktop; escribir resumen; Commit -> Push. Si se revisa antes de producción: Create Pull Request y merge a main.",
  ]);

  callout("Regla de oro si la app no ve Git", "Codex puede editar archivos aunque falle el panel de Git. Lo importante es que edite dentro de la carpeta correcta y que NO ejecute git init ni cree repositorios nuevos. Diana guarda y sube los cambios con GitHub Desktop.", "warn");

  // ===================== CHECKLIST =====================
  section(10, "Checklist antes de dar un cambio por terminado");
  bullets([
    "[ ] El cambio está solo en los archivos necesarios.",
    "[ ] No se tocaron .env, credenciales ni configuración privada.",
    "[ ] No se ejecutó la app ni la base de datos local.",
    "[ ] Se respetaron roles y permisos (ADMIN/DUEÑO/JEFE/EMPLEADO).",
    "[ ] Si aplica, se actualizó el PDF o el sync de hoja correspondiente.",
    "[ ] Se mostró el diff y un resumen claro.",
    "[ ] Si tocó schema Prisma, se avisó antes de commitear.",
    "[ ] Si se probó con datos temporales, se limpiaron DB y hoja real.",
  ]);

  section(11, "Soporte: actualizar el repo en la Mac");
  para("Si Daniel o soporte necesitan actualizar la Mac antes de que Diana trabaje, ejecutar en Terminal:");
  codeBlock([
    "cd ~/Proyectos/LiveProductiosGT && git pull --ff-only origin main && git log --oneline -3",
    "cd ~/Proyectos/LiveProductiosGT && git status -sb",
  ]);
  para("No ejecutar npm install ni la app. Después de actualizar, verificar que el último commit coincida con origin/main. Esta guía queda en docs/GUIA-CODEX-DIANA.pdf y docs/GUIA-CODEX-DIANA.md dentro del repositorio.");

  callout("Para empezar ahora mismo", "Adjuntá este PDF al chat de Codex, pegá el prompt de arranque de la página 2 y describí la tarea. Si Codex responde que no ve el repositorio, abrí la carpeta con Cmd + O y seguí la sección 9; no hace falta volver a crear el proyecto.", "success");

  // ===================== HEADERS / FOOTERS =====================
  const range = doc.bufferedPageRange();
  const total = range.count;
  for (let i = 1; i < total; i++) {
    doc.switchToPage(i);
    const oldTop = doc.page.margins.top;
    const oldBottom = doc.page.margins.bottom;
    doc.page.margins.top = 0;
    doc.page.margins.bottom = 0;
    const left = PAGE.margin;
    const right = doc.page.width - PAGE.margin;
    const totalW = right - left;
    doc.font("Helvetica-Bold").fontSize(7.4).fillColor(COLORS.blue).text("LIVE PRODUCTIONS GT", left, 26, { lineBreak: false });
    doc.font("Helvetica").fontSize(7.4).fillColor(COLORS.muted).text("Guía de contexto para Codex", left + 112, 26, { lineBreak: false });
    doc.font("Helvetica").fontSize(7.4).fillColor(COLORS.muted).text("Admin + Cotizador", right - 90, 26, { width: 90, align: "right", lineBreak: false });
    doc.moveTo(left, 38).lineTo(right, 38).lineWidth(0.6).strokeColor(COLORS.border).stroke();

    doc.moveTo(left, doc.page.height - 36).lineTo(right, doc.page.height - 36).lineWidth(0.6).strokeColor(COLORS.border).stroke();
    doc.font("Helvetica").fontSize(7).fillColor("#94a3b8").text("Live Productions GT · Documento interno · 28/12/2026", left, doc.page.height - 28, { lineBreak: false });
    doc.font("Helvetica").fontSize(7).fillColor("#94a3b8").text(`Página ${i + 1} de ${total}`, right - 100, doc.page.height - 28, { width: 100, align: "right", lineBreak: false });
    doc.page.margins.top = oldTop;
    doc.page.margins.bottom = oldBottom;
  }

  doc.end();
  const buffer = await done;
  fs.writeFileSync(outPath, buffer);
  console.log("WROTE", outPath, buffer.length, "bytes", "pages", total);
}

main().catch((e) => { console.error(e); process.exit(1); });
