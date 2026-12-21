import { prisma } from "@/lib/prisma";
import { canManageInventory, normalizeAccessText } from "@/lib/inventory-access";
import { logBitacora } from "@/lib/bitacora";
import { DEFAULT_WAREHOUSE, REPAIR_RESPONSIBLE } from "@/lib/inventory";
import { returnWorkshopToBodega } from "@/lib/workshop-return";
import { notifyApprovers } from "@/lib/approvals";
import { sendProactiveMessage } from "@/lib/whatsapp";

/**
 * Flujo de inventario y taller por WhatsApp con fotos.
 * Permite a encargados de bodega (Fatima) y taller (José), además de
 * Dueño/Admin/Jefe:
 *  - Enviar equipos a taller adjuntando foto, motivo y técnico.
 *  - Recibir equipos reparados (vuelven a bodega), no reparados o descartar.
 *  - Consultar pendientes del taller y estado de un equipo.
 *  - Gestionar consumibles: listar, consumir y definir stock mínimo.
 * Todo movimiento queda en Bitácora, InventoryMovement y Activity.
 */

export type InventoryWhatsAppUser = {
  id: string;
  name: string;
  role: string;
  position?: string | null;
  whatsappNumber?: string | null;
  phone?: string | null;
};

export type InventoryWhatsAppInput = {
  user: InventoryWhatsAppUser;
  text: string;
  photos?: string[];
  fromNumber: string;
};

const STOP_WORDS = new Set([
  "para", "por", "con", "del", "las", "los", "una", "unos", "unas", "que", "como",
  "esta", "este", "desde", "hacia", "sobre", "equipo", "equipos", "mandar", "enviar",
  "envia", "enviame", "manda", "entregar", "entrega", "entregado", "entregada",
  "devolver", "devuelve", "devuelto", "devuelta", "recibir", "recibe", "recibido",
  "recibida", "retornar", "retorno", "traer", "trae", "taller", "jose", "marroquin",
  "reparado", "reparada", "reparad", "buen", "estado", "sin", "reparar", "porque",
  "motivo", "razon", "tema", "falla", "problema", "cantidad", "unidades", "unidad",
  "favor", "dame", "hola", "consumir", "consumi", "consumo", "usar", "use", "minimo",
  "stock", "bodega", "al", "el", "la", "de", "en", "un", "x", "falta", "repuesto",
  "arreglar", "sigue", "quedo", "pendiente", "revisar",
]);

const WORKSHOP_CLOSED = ["DEVUELTO_A_BODEGA", "DESCARTADO"];

const WORKSHOP_STATUS_LABELS: Record<string, string> = {
  PENDIENTE: "Pendiente",
  EN_REVISION: "En revisión",
  EN_REPARACION: "En reparación",
  REPARADO: "Reparado (esperando devolución)",
  NO_REPARADO: "No reparado",
  POR_DESCARTAR: "Por descartar",
  DESCARTADO: "Descartado",
  DEVUELTO_A_BODEGA: "Devuelto a bodega",
};

function norm(value: unknown): string {
  return normalizeAccessText(value).replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}

function tokensOf(value: string): string[] {
  return norm(value)
    .split(" ")
    .filter((token) => token.length >= 3 && !STOP_WORDS.has(token));
}

function fmtDate(value?: Date | string | null): string {
  if (!value) return "sin fecha";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "sin fecha";
  return new Intl.DateTimeFormat("es-GT", {
    timeZone: "America/Guatemala",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

function daysSince(value?: Date | string | null): number {
  if (!value) return 0;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 0;
  return Math.max(0, Math.floor((Date.now() - date.getTime()) / (1000 * 60 * 60 * 24)));
}

function shortText(value: unknown, max = 110): string {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function photosLabel(count: number): string {
  return count > 0 ? `[${count} foto${count === 1 ? "" : "s"}]` : "sin foto";
}

function splitTrailingNote(raw: string): { baseText: string; trailingNote: string } {
  const rawText = String(raw || "");
  const commaIndex = rawText.search(/[,;]/);
  if (commaIndex <= 0) return { baseText: rawText, trailingNote: "" };
  const trailingNote = rawText
    .slice(commaIndex + 1)
    .trim()
    .replace(/^(nota|observacion|detalle)\s*:\s*/i, "")
    .trim();
  return { baseText: rawText.slice(0, commaIndex).trim(), trailingNote };
}

/* ------------------------------------------------------------------ */
/* Detección de intención                                              */
/* ------------------------------------------------------------------ */

export function isInventoryIntent(text: string): boolean {
  const raw = String(text || "").trim();
  if (!raw) return false;
  const n = norm(raw);
  if (!n) return false;

  if (/^(consumir|consumi|consumo|consumibles?|minimo|stock minimo)\b/.test(n)) return true;
  if (/^(taller)\b/.test(n)) return true;
  if (/\btaller\b/.test(n)) {
    if (/\b(enviar|envia|enviame|manda|mandar|mandale|entregar|entrega|entregado|entregada|pasar|pasa|devolver|devuelve|devuelto|devuelta|recibir|recibe|recibido|recibida|retornar|retorno|traer|trae|descartar|descarte|baja|no reparado|reparad|estado|pendientes|lista|abiertos|buscar)\b/.test(n)) {
      return true;
    }
  }
  if (/\b(entregad[oa]|enviad[oa])\b.*\b(jose|marroquin)\b/.test(n)) return true;
  if (/\b(devuelt[oa]|recibid[oa])\b.*\b(jose|marroquin|reparad|buen estado|bodega)\b/.test(n)) return true;
  if (/\b(para|a)\s+taller\b/.test(n)) return true;
  if (/^(devolver|devuelvo|recibir|recibo|retornar|traer|traigo)\b/.test(n) && /\b(jose|marroquin|reparad|buen estado|no reparado|bodega)\b/.test(n)) {
    return true;
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* Coincidencia aproximada de nombres                                  */
/* ------------------------------------------------------------------ */

type NamedRecord = { id: string; name: string };

function matchCandidates<T extends NamedRecord>(
  query: string,
  candidates: T[],
  extraPriority?: (candidate: T) => boolean
): { best: T | null; ambiguous: T[]; queryTokens: string[] } {
  const queryTokens = tokensOf(query);
  if (!queryTokens.length) return { best: null, ambiguous: [], queryTokens };
  const queryPhrase = norm(query);

  const scored = candidates
    .map((candidate) => {
      const haystack = norm(candidate.name);
      const compact = haystack.replace(/\s+/g, "");
      let matched = 0;
      let weight = 0;
      for (const token of queryTokens) {
        const base = token.replace(/s$/, "");
        if (haystack.includes(token) || compact.includes(token)) {
          matched += 1;
          weight += token.length >= 5 ? 1.6 : 1.2;
        } else if (base.length >= 3 && (haystack.includes(base) || compact.includes(base))) {
          matched += 1;
          weight += token.length >= 5 ? 1.3 : 1;
        }
      }
      const ratio = matched / queryTokens.length;
      const exactBonus = queryPhrase.length >= 4 && haystack.includes(queryPhrase) ? 0.25 : 0;
      const priorityBonus = extraPriority?.(candidate) ? 0.08 : 0;
      return {
        candidate,
        ratio,
        matched,
        score: ratio + exactBonus + priorityBonus + Math.min(0.1, weight / 100),
        length: haystack.length,
      };
    })
    .filter((entry) => entry.matched > 0 && entry.ratio >= 0.5)
    .sort((a, b) => b.score - a.score || a.length - b.length);

  if (!scored.length) return { best: null, ambiguous: [], queryTokens };
  const top = scored[0];
  const close = scored.filter(
    (entry) => entry.candidate.id !== top.candidate.id && top.score - entry.score < 0.12 && entry.ratio >= 0.5
  );
  if (close.length > 0 && top.ratio < 1 && !(queryPhrase.length >= 4 && norm(top.candidate.name).includes(queryPhrase))) {
    return { best: null, ambiguous: [top.candidate, ...close.map((entry) => entry.candidate)].slice(0, 4), queryTokens };
  }
  return { best: top.candidate, ambiguous: [], queryTokens };
}

function ambiguousList(items: NamedRecord[]): string {
  return items.map((item, index) => `${index + 1}. ${item.name}`).join("\n");
}

/* ------------------------------------------------------------------ */
/* Parseo de comandos                                                  */
/* ------------------------------------------------------------------ */

function extractQuantity(input: string): { quantity: number; rest: string } {
  let text = input.trim();
  let quantity = 1;
  const leading = text.match(/^(\d{1,3})\s*(?:x|unidades?|u)?\s+(.+)$/);
  if (leading) {
    quantity = Math.max(1, Number(leading[1]) || 1);
    text = leading[2].trim();
  } else {
    const explicit = text.match(/\b(?:cantidad|x)\s*:?\s*(\d{1,3})\b/);
    if (explicit) {
      quantity = Math.max(1, Number(explicit[1]) || 1);
      text = text.replace(explicit[0], " ").trim();
    } else {
      const units = text.match(/\b(\d{1,3})\s*(?:unidades?|u)\b/);
      if (units) {
        quantity = Math.max(1, Number(units[1]) || 1);
        text = text.replace(units[0], " ").trim();
      }
    }
  }
  return { quantity: Math.min(quantity, 100), rest: text.replace(/\s+/g, " ").trim() };
}

export function parseSendWorkshop(raw: string): {
  quantity: number;
  itemQuery: string;
  issue: string;
  technicianHint: string;
} {
  const { baseText, trailingNote } = splitTrailingNote(raw);
  let s = norm(baseText);

  s = s
    .replace(/^(taller\s+)?(enviar|envia|enviame|manda|mandar|mandale|entregar|entrega|pasar|pasa|registrar entrega de|registrar salida de)\s+/i, "")
    .replace(/^(equipo|equipos)(\s+de)?\s+/i, "")
    .replace(/\b(a|al|para|hacia)\s+taller\b/g, " ")
    .replace(/\btaller\b/g, " ")
    .replace(/\b(entregad[oa]|enviad[oa])\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  let issue = "";
  const reasonMatch = s.match(/\s(?:por|motivo|razon|porque|debido a|presenta|falla|problema)\b\s*:?\s*(.+)$/i);
  if (reasonMatch && reasonMatch.index !== undefined) {
    issue = reasonMatch[1].trim();
    s = s.slice(0, reasonMatch.index).trim();
  }

  let technicianHint = "";
  const techMatch = s.match(/\b(?:a|para|con)\s+(jose(?:\s+marroquin)?|marroquin)\b/i);
  if (techMatch && techMatch.index !== undefined) {
    technicianHint = techMatch[1];
    s = s.slice(0, techMatch.index).trim();
  }

  s = s.replace(/\b(de|del|el|la|los|las)\s*$/i, "").trim();
  const { quantity, rest } = extractQuantity(s);
  const itemQuery = rest.replace(/^(de|del)\s+/i, "").trim();
  return {
    quantity,
    itemQuery,
    issue: issue
      ? shortText(issue, 140)
      : trailingNote
        ? shortText(trailingNote, 140)
        : "Sin detalle (enviado desde WhatsApp)",
    technicianHint,
  };
}

export function parseReturnWorkshop(raw: string): {
  quantity: number;
  itemQuery: string;
  outcome: "reparado" | "no_reparado" | "descartar";
  notes: string;
} {
  const { baseText, trailingNote } = splitTrailingNote(raw);
  let s = norm(baseText);
  const lower = s;

  let outcome: "reparado" | "no_reparado" | "descartar" = "reparado";
  if (/\b(descartar|descarte|desechar|baja|obsoleto|chatarra)\b/.test(lower)) {
    outcome = "descartar";
  } else if (/\b(no\s*reparad\w*|sin\s*reparar|no\s*sirve|no\s*funciona|mal\s*estado|irreparable|para\s*repuesto)\b/.test(lower)) {
    outcome = "no_reparado";
  }

  let notes = "";
  const noteMatch = s.match(/\b(?:nota|observacion|detalle)\b\s*:?\s*(.+)$/i);
  if (noteMatch && noteMatch.index !== undefined) {
    notes = noteMatch[1].trim();
    s = s.slice(0, noteMatch.index).trim();
  } else if (trailingNote) {
    notes = trailingNote;
  }

  s = s
    .replace(/^(taller\s+)?(devolver|devuelvo|devuelta|recibir|recibo|recibi|retornar|retorno|traer|traigo|entrega|entregar|registrar devolucion de|registrar recepcion de)\s+/i, "")
    .replace(/^(equipo|equipos)(\s+de)?\s+/i, "")
    .replace(/\b(de|del|al|a|en|para)\s+(taller|bodega)\b/g, " ")
    .replace(/\btaller\b/g, " ")
    .replace(/\b(por|de)\s+(jose(?:\s+marroquin)?|marroquin)\b/g, " ")
    .replace(/\b(no\s*reparad[oa]s?|sin\s*reparar|no\s*sirve|no\s*funciona|mal\s*estado|irreparable|para\s*repuesto)\b/g, " ")
    .replace(/\b(reparad[oa]s?|en\s+buen\s+estado|buen\s+estado|funcionando|listo|ok)\b/g, " ")
    .replace(/\b(descartar|descarte|desechar|baja|obsoleto)\b/g, " ")
    .replace(/\b(devuelt[oa]s?|recibid[oa]s?)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const { quantity, rest } = extractQuantity(s);
  const itemQuery = rest.replace(/^(de|del)\s+/i, "").trim();
  return { quantity, itemQuery, outcome, notes: notes ? shortText(notes, 140) : "" };
}

/* ------------------------------------------------------------------ */
/* Utilidades de datos                                                 */
/* ------------------------------------------------------------------ */

async function getInventoryItems() {
  return prisma.inventoryItem.findMany({
    select: {
      id: true,
      name: true,
      category: true,
      quantity: true,
      repairQty: true,
      repairResponsible: true,
      lostQty: true,
      minStock: true,
      status: true,
      warehouse: true,
      location: true,
      section: true,
    },
    orderBy: { name: "asc" },
  });
}

async function findTechnician(hint?: string) {
  const h = norm(hint || "");
  const users = await prisma.user.findMany({
    where: { active: true },
    select: { id: true, name: true, position: true, whatsappNumber: true, phone: true },
  });
  const byHint = h
    ? users.find((u) => norm(u.name).includes("marroquin") || norm(u.name).includes(h) || norm(u.position).includes("taller"))
    : null;
  return byHint || users.find((u) => norm(u.name).includes("marroquin")) || users.find((u) => norm(u.position).includes("taller")) || null;
}

async function findWarehouseLead() {
  const users = await prisma.user.findMany({
    where: { active: true },
    select: { id: true, name: true, position: true, whatsappNumber: true, phone: true },
  });
  return users.find((u) => norm(u.name).includes("fatima")) || users.find((u) => norm(u.position).includes("bodega")) || null;
}

async function logWhatsAppInventoryActivity(
  userId: string,
  action: string,
  details: string,
  resource = "INVENTARIO"
) {
  try {
    await prisma.activity.create({
      data: {
        userId,
        action: "WHATSAPP_INVENTARIO",
        resource,
        details: `${action}: ${details}`,
      },
    });
  } catch {
    // no bloquear la operación por el registro de actividad
  }
}

async function notifyUser(
  target: { whatsappNumber?: string | null; phone?: string | null } | null | undefined,
  message: string
) {
  const to = target?.whatsappNumber || target?.phone;
  if (!to) return;
  await sendProactiveMessage(to, message).catch(() => {});
}

/* ------------------------------------------------------------------ */
/* Enviar a taller                                                     */
/* ------------------------------------------------------------------ */

async function sendToWorkshop(
  user: InventoryWhatsAppUser,
  raw: string,
  photos: string[]
): Promise<string> {
  const parsed = parseSendWorkshop(raw);
  if (!parsed.itemQuery) {
    return (
      "*Enviar equipo a taller*\n\n" +
      "No identifiqué el equipo. Escribí el nombre y motivo, por ejemplo:\n" +
      "`enviar a taller 1 máquina de humo a José por no calienta`\n\n" +
      "Tip: mandá primero una *foto* del equipo y luego el texto para adjuntarla."
    );
  }

  const items = await getInventoryItems();
  const match = matchCandidates(
    parsed.itemQuery,
    items.map((item) => ({
      id: item.id,
      name: item.name,
      category: item.category,
      quantity: item.quantity,
      repairQty: item.repairQty,
      warehouse: item.warehouse,
      location: item.location,
      status: item.status,
    }))
  );

  if (!match.best) {
    if (match.ambiguous.length) {
      return (
        `Encontré varios equipos parecidos a "${parsed.itemQuery}":\n\n${ambiguousList(match.ambiguous)}\n\n` +
        "Escribí el comando con el nombre más específico, por ejemplo:\n" +
        "`enviar a taller 1 " + match.ambiguous[0].name + " a José por revisión`"
      );
    }
    const fallback = matchCandidates(parsed.itemQuery, items);
    const suggestions = fallback.queryTokens.length
      ? items
          .map((item) => ({ item, tokens: tokensOf(item.name) }))
          .filter(({ tokens }) => fallback.queryTokens.some((token) => tokens.includes(token) || tokens.some((t) => t.includes(token))))
          .slice(0, 3)
          .map(({ item }) => `- ${item.name} (disp: ${item.quantity})`)
      : [];
    return (
      `No encontré "${parsed.itemQuery}" en el inventario.\n\n` +
      (suggestions.length ? `¿Será alguno de estos?\n${suggestions.join("\n")}\n\n` : "") +
      "Escribí el nombre como aparece en el inventario, por ejemplo:\n`enviar a taller 1 máquina de humo a José por no calienta`"
    );
  }

  const inv = match.best;
  if (inv.quantity <= 0) {
    return `*${inv.name}* no tiene unidades disponibles en bodega (hay ${inv.repairQty} en taller). No se puede enviar más a taller.`;
  }
  const move = Math.min(parsed.quantity, inv.quantity);
  const quantityNote = parsed.quantity > inv.quantity ? `\nSolo había ${inv.quantity} disponibles; se envió ${move}.` : "";
  const technician = await findTechnician(parsed.technicianHint);
  const technicianName = technician?.name || REPAIR_RESPONSIBLE;
  const fromWarehouse = inv.warehouse || inv.location || DEFAULT_WAREHOUSE;

  const openTicket = await prisma.workshopItem.findFirst({
    where: { inventoryItemId: inv.id, status: { notIn: WORKSHOP_CLOSED } },
    orderBy: { createdAt: "desc" },
  });

  const deliveredAt = new Date();
  const ticket = openTicket
    ? await prisma.workshopItem.update({
        where: { id: openTicket.id },
        data: {
          quantity: openTicket.quantity + move,
          status: openTicket.status === "REPARADO" ? "EN_REPARACION" : openTicket.status,
          issue: openTicket.issue || parsed.issue,
          assignedToId: technician?.id || openTicket.assignedToId,
          deliveryPhotos: [...(openTicket.deliveryPhotos || []), ...photos].slice(-12),
          notes: [
            openTicket.notes,
            `${fmtDate(deliveredAt)} ${user.name}: +${move} u a taller - ${parsed.issue}`,
          ]
            .filter(Boolean)
            .join(" | "),
        },
      })
    : await prisma.workshopItem.create({
        data: {
          itemName: inv.name,
          category: inv.category,
          issue: parsed.issue,
          quantity: move,
          status: "EN_REPARACION",
          source: "WHATSAPP",
          inventoryItemId: inv.id,
          warehouse: fromWarehouse,
          assignedToId: technician?.id || null,
          createdById: user.id,
          deliveredById: user.id,
          deliveredAt,
          deliveryPhotos: photos,
          notes: `Enviado a taller desde WhatsApp por ${user.name}`,
        },
      });

  await prisma.inventoryItem.update({
    where: { id: inv.id },
    data: {
      quantity: inv.quantity - move,
      repairQty: (inv.repairQty || 0) + move,
      repairResponsible: technicianName,
      ...(inv.quantity - move <= 0 ? { status: "EN_REPARACION", location: "Taller" } : {}),
    },
  });

  await prisma.inventoryMovement
    .create({
      data: {
        inventoryItemId: inv.id,
        itemName: inv.name,
        type: "SALIDA",
        fromWarehouse,
        toWarehouse: "Taller",
        quantity: move,
        note: `Enviado a taller por ${user.name} (WhatsApp): ${parsed.issue}`,
        userId: user.id,
      },
    })
    .catch(() => {});

  await logBitacora({
    type: "ENTREGA_TALLER",
    itemName: inv.name,
    quantity: move,
    inventoryItemId: inv.id,
    workshopItemId: ticket.id,
    fromWarehouse,
    toWarehouse: "Taller",
    userId: user.id,
    notes: `Entrega a taller por WhatsApp (${user.name}) → ${technicianName}. Motivo: ${parsed.issue}`,
    photos,
    toStatus: "EN_REPARACION",
  });

  await logWhatsAppInventoryActivity(
    user.id,
    "ENVÍO A TALLER",
    `${move} × ${inv.name} → ${technicianName} - ${parsed.issue} - ${photosLabel(photos.length)}`,
    "TALLER"
  );

  if (technician && technician.id !== user.id) {
    await notifyUser(
      technician,
      `*Equipo enviado a taller*\n\n${user.name} entregó: *${move} × ${inv.name}*\nMotivo: ${parsed.issue}\nFotos: ${photosLabel(photos.length)}\n\nQuedan ${inv.quantity - move} disponibles en bodega.`
    );
  }

  return (
    `*Enviado a taller*\n\n` +
    `${move} × *${inv.name}*\n` +
    `Técnico: ${technicianName}\n` +
    `Motivo: ${parsed.issue}\n` +
    `Fotos: ${photosLabel(photos.length)}\n` +
    `Ticket: ${ticket.id.slice(-6).toUpperCase()}\n\n` +
    `Quedan *${inv.quantity - move}* disponibles en bodega y *${(inv.repairQty || 0) + move}* en taller.${quantityNote}`
  );
}

/* ------------------------------------------------------------------ */
/* Recibir / devolver de taller                                        */
/* ------------------------------------------------------------------ */

async function getOpenTickets() {
  return prisma.workshopItem.findMany({
    where: { status: { notIn: WORKSHOP_CLOSED } },
    orderBy: { createdAt: "desc" },
    include: {
      inventoryItem: { select: { id: true, name: true, quantity: true, repairQty: true, warehouse: true, location: true } },
    },
  });
}

type TicketWithInventory = Awaited<ReturnType<typeof getOpenTickets>>[number];

async function receiveFromWorkshop(
  user: InventoryWhatsAppUser,
  raw: string,
  photos: string[]
): Promise<string> {
  const parsed = parseReturnWorkshop(raw);
  if (!parsed.itemQuery) {
    return (
      "*Recibir / devolver de taller*\n\n" +
      "No identifiqué el equipo. Ejemplos:\n" +
      "`devolver de taller 1 máquina de humo reparada`\n" +
      "`devolver de taller máquina de humo no reparado, falta repuesto`\n" +
      "`taller descartar pistola de CO2`"
    );
  }

  const tickets = await getOpenTickets();
  if (!tickets.length) {
    return "No hay tickets abiertos en taller en este momento.";
  }

  const namedTickets = tickets.map((ticket) => ({
    id: ticket.id,
    name: `${ticket.itemName} ${ticket.inventoryItem?.name || ""}`.trim(),
  }));
  const match = matchCandidates(parsed.itemQuery, namedTickets);
  if (!match.best) {
    const options = match.ambiguous.length ? match.ambiguous : namedTickets.slice(0, 5);
    return (
      `No pude identificar el ticket de taller para "${parsed.itemQuery}".\n\n` +
      `Tickets abiertos:\n${options.map((t) => `- ${t.name}`).join("\n")}\n\n` +
      "Escribí el nombre más específico, por ejemplo:\n`devolver de taller 1 " + (options[0]?.name || "equipo") + " reparado`"
    );
  }

  const ticket = tickets.find((t) => t.id === match.best!.id) as TicketWithInventory;
  const remaining = Math.max(0, ticket.quantity - (ticket.returnedQty || 0));
  const qty = Math.min(parsed.quantity, remaining);
  if (qty <= 0) return `El ticket de *${ticket.itemName}* ya fue devuelto por completo.`;

  let inv = ticket.inventoryItem;
  if (!inv) {
    const invItems = await getInventoryItems();
    const invMatch = matchCandidates(
      ticket.itemName,
      invItems.map((item) => ({ id: item.id, name: item.name }))
    );
    if (invMatch.best) {
      inv = invItems.find((item) => item.id === invMatch.best!.id) || null;
    }
  }
  const linkedInventoryId = ticket.inventoryItemId || inv?.id || null;
  const destino = inv?.warehouse || inv?.location || DEFAULT_WAREHOUSE;

  if (parsed.outcome === "descartar") {
    const existingApproval = await prisma.approvalRequest.findFirst({
      where: { workshopItemId: ticket.id, type: "DESCUENTO", status: "PENDIENTE" },
    });
    const notes = [
      ticket.notes,
      `${fmtDate(new Date())} ${user.name}: solicitud de descarte por WhatsApp${parsed.notes ? ` - ${parsed.notes}` : ""}`,
    ]
      .filter(Boolean)
      .join(" | ");
    await prisma.workshopItem.update({
      where: { id: ticket.id },
      data: {
        status: "POR_DESCARTAR",
        receptionPhotos: [...(ticket.receptionPhotos || []), ...photos].slice(-12),
        notes,
        receivedById: user.id,
        receptionAt: new Date(),
        ...(linkedInventoryId && !ticket.inventoryItemId ? { inventoryItemId: linkedInventoryId } : {}),
      },
    });
    if (!existingApproval) {
      const approval = await prisma.approvalRequest.create({
        data: {
          type: "DESCUENTO",
          itemName: ticket.itemName,
          quantity: qty,
          inventoryItemId: linkedInventoryId,
          workshopItemId: ticket.id,
          previousStatus: ticket.status,
          reason: parsed.notes || ticket.issue || "Descarte desde WhatsApp",
          notes: parsed.notes || null,
          photos,
          requestedById: user.id,
        },
      });
      await notifyApprovers({
        type: "DESCUENTO",
        itemName: ticket.itemName,
        quantity: qty,
        requestedByName: user.name,
        notes: parsed.notes || "Descarte desde WhatsApp",
      }).catch(() => {});
      await logBitacora({
        type: "APROBACION",
        itemName: ticket.itemName,
        quantity: qty,
        inventoryItemId: linkedInventoryId,
        workshopItemId: ticket.id,
        approvalRequestId: approval.id,
        userId: user.id,
        notes: `Solicitud de descarte/baja desde WhatsApp (${user.name})${parsed.notes ? `: ${parsed.notes}` : ""}`,
        photos,
      });
    }
    await logWhatsAppInventoryActivity(user.id, "TALLER DESCARTE", `${qty} × ${ticket.itemName} - ${parsed.notes || "sin nota"}`, "TALLER");
    return (
      `*Solicitud de descarte enviada*\n\n` +
      `${qty} × ${ticket.itemName}\n` +
      `Solicita: ${user.name}\n` +
      (parsed.notes ? `Nota: ${parsed.notes}\n` : "") +
      `Fotos: ${photosLabel(photos.length)}\n\n` +
      "Un administrador debe aprobarlo en *Aprobaciones*."
    );
  }

  if (parsed.outcome === "no_reparado") {
    const notes = [
      ticket.notes,
      `${fmtDate(new Date())} ${user.name}: NO REPARADO${parsed.notes ? ` - ${parsed.notes}` : ""}`,
    ]
      .filter(Boolean)
      .join(" | ");
    await prisma.workshopItem.update({
      where: { id: ticket.id },
      data: {
        status: "NO_REPARADO",
        receptionPhotos: [...(ticket.receptionPhotos || []), ...photos].slice(-12),
        notes,
        receivedById: user.id,
        receptionAt: new Date(),
        ...(linkedInventoryId && !ticket.inventoryItemId ? { inventoryItemId: linkedInventoryId } : {}),
      },
    });
    await logBitacora({
      type: "NO_REPARADO",
      itemName: ticket.itemName,
      quantity: qty,
      inventoryItemId: linkedInventoryId,
      workshopItemId: ticket.id,
      userId: user.id,
      fromWarehouse: "Taller",
      toWarehouse: "Taller",
      notes: `Equipo NO reparado (${user.name})${parsed.notes ? `: ${parsed.notes}` : ""}. Sigue contando como en taller.`,
      photos,
      toStatus: "NO_REPARADO",
    });
    await logWhatsAppInventoryActivity(user.id, "TALLER NO REPARADO", `${qty} × ${ticket.itemName} - ${parsed.notes || "sin nota"}`, "TALLER");
    const repairTotal = inv?.repairQty ?? 0;
    return (
      `*Registrado como NO reparado*\n\n` +
      `${qty} × ${ticket.itemName}\n` +
      `Registra: ${user.name}\n` +
      (parsed.notes ? `Nota: ${parsed.notes}\n` : "") +
      `Fotos: ${photosLabel(photos.length)}\n\n` +
      `Sigue contando como *en taller* (${repairTotal} en reparación).\n` +
      `Si luego lo reparan: *devolver de taller ${qty} ${ticket.itemName} reparado*\n` +
      `Si se va a dar de baja: *taller descartar ${ticket.itemName}*`
    );
  }

  const result = await returnWorkshopToBodega({
    workshopItemId: ticket.id,
    qty,
    toWarehouse: destino,
    userId: user.id,
    notes: `Devuelto desde WhatsApp por ${user.name}${parsed.notes ? ` - ${parsed.notes}` : ""}`,
    photos,
    inventoryItemId: linkedInventoryId,
    returnedAt: new Date(),
  });
  if (!result.ok) {
    return `No se pudo recibir de taller: ${result.error}`;
  }
  await logWhatsAppInventoryActivity(
    user.id,
    "RECEPCIÓN DE TALLER",
    `${result.returnedQty} × ${ticket.itemName} → ${result.warehouse}${result.full ? "" : " (parcial)"} - ${photosLabel(photos.length)}`,
    "TALLER"
  );
  const lead = await findWarehouseLead();
  if (lead && lead.id !== user.id) {
    await notifyUser(
      lead,
      `*Recibido de taller*\n\n${user.name} devolvió: *${result.returnedQty} × ${ticket.itemName}*\nBodega: ${result.warehouse}\nFotos: ${photosLabel(photos.length)}\n\n${result.full ? "Ticket cerrado." : "Devolución parcial."}`
    );
  }
  const remainingInWorkshop = Math.max(0, result.workshop.quantity - result.workshop.returnedQty);
  return (
    `*Recibido de taller*\n\n` +
    `${result.returnedQty} × *${ticket.itemName}* (reparado)\n` +
    `Bodega: ${result.warehouse}\n` +
    `Recibe: ${user.name}\n` +
    `Fotos: ${photosLabel(photos.length)}\n\n` +
    (result.full
      ? "Ticket cerrado y unidades devueltas al inventario disponible."
      : `Devolución parcial. Quedan *${remainingInWorkshop}* en taller.`)
  );
}

/* ------------------------------------------------------------------ */
/* Consultas de taller                                                 */
/* ------------------------------------------------------------------ */

async function workshopSummary(mode: "open" | "repaired" | "search", query: string) {
  if (mode === "search") {
    const qTokens = tokensOf(query);
    if (!qTokens.length) return "Escribí el equipo a buscar. Ej: `taller estado maquina de humo`.";
    const tickets = await prisma.workshopItem.findMany({
      orderBy: { createdAt: "desc" },
      take: 300,
      include: {
        assignedTo: { select: { name: true } },
        inventoryItem: { select: { name: true, quantity: true, repairQty: true } },
      },
    });
    const scored = tickets
      .map((ticket) => {
        const hay = norm(`${ticket.itemName} ${ticket.inventoryItem?.name || ""}`);
        const matched = qTokens.filter((t) => hay.includes(t) || hay.includes(t.replace(/s$/, ""))).length;
        return { ticket, matched };
      })
      .filter((x) => x.matched > 0)
      .sort((a, b) => b.matched - a.matched)
      .slice(0, 3);
    if (!scored.length) return `No encontré tickets de taller para "${query}".`;
    const lines = ["*Tickets de taller encontrados*", ""];
    for (const { ticket } of scored) {
      lines.push(
        `- *${ticket.itemName}* — ${WORKSHOP_STATUS_LABELS[ticket.status] || ticket.status}\n` +
          `  Cant: ${ticket.quantity} | Devuelto: ${ticket.returnedQty || 0} | Técnico: ${ticket.assignedTo?.name || "Sin asignar"}\n` +
          `  Problema: ${shortText(ticket.issue, 100)}${ticket.diagnostic ? ` | Diagnóstico: ${shortText(ticket.diagnostic, 80)}` : ""}\n` +
          `  Entrega: ${fmtDate(ticket.deliveredAt)} (${daysSince(ticket.deliveredAt)} días) | Fotos: ${(ticket.deliveryPhotos || []).length + (ticket.receptionPhotos || []).length}\n` +
          (ticket.notes ? `  Notas: ${shortText(ticket.notes, 120)}\n` : "")
      );
    }
    return lines.join("\n").trim();
  }

  const tickets = mode === "repaired"
    ? await prisma.workshopItem.findMany({
        where: { status: { in: ["REPARADO", "NO_REPARADO"] } },
        orderBy: { updatedAt: "desc" },
        take: 30,
        include: { assignedTo: { select: { name: true } } },
      })
    : await getOpenTickets();

  if (!tickets.length) {
    return mode === "repaired"
      ? "No hay equipos reparados ni no reparados esperando devolución a bodega."
      : "No hay equipos pendientes en taller.";
  }

  const counts = new Map<string, number>();
  for (const ticket of tickets) counts.set(ticket.status, (counts.get(ticket.status) || 0) + 1);
  const invTotals = await prisma.inventoryItem.aggregate({
    _sum: { repairQty: true, lostQty: true, quantity: true },
  });

  const lines = [
    mode === "repaired" ? "*Taller - reparados / no reparados*" : "*Taller - pendientes*",
    `Tickets: ${tickets.length} | ${Array.from(counts).map(([k, v]) => `${WORKSHOP_STATUS_LABELS[k] || k}: ${v}`).join(" | ")}`,
    `Inventario: ${invTotals._sum.repairQty || 0} u en taller | ${invTotals._sum.lostQty || 0} perdidas | ${invTotals._sum.quantity || 0} disponibles`,
    "",
  ];
  for (const ticket of tickets.slice(0, 15)) {
    const tech = "assignedTo" in ticket && ticket.assignedTo ? ` | Técnico: ${ticket.assignedTo.name}` : "";
    lines.push(
      `- *${ticket.itemName}* x${Math.max(0, ticket.quantity - (ticket.returnedQty || 0))} — ${WORKSHOP_STATUS_LABELS[ticket.status] || ticket.status}${tech} | ${daysSince(ticket.deliveredAt)} días\n  Motivo: ${shortText(ticket.issue, 90)}${ticket.partName ? ` | Repuesto: ${ticket.partName} (${ticket.partStatus})` : ""}`
    );
  }
  if (tickets.length > 15) lines.push(`... y ${tickets.length - 15} tickets más.`);
  lines.push("", "Comandos: *devolver de taller [cantidad] [equipo] reparado* · *devolver de taller [equipo] no reparado*");
  return lines.join("\n");
}

/* ------------------------------------------------------------------ */
/* Consumibles y stock mínimo                                          */
/* ------------------------------------------------------------------ */

async function consumablesReport(soloBajos: boolean): Promise<string> {
  const items = await prisma.inventoryItem.findMany({
    where: { OR: [{ category: "CONSUMIBLE" }, { minStock: { gt: 0 } }] },
    orderBy: { name: "asc" },
    select: { id: true, name: true, section: true, quantity: true, repairQty: true, lostQty: true, minStock: true, warehouse: true },
  });
  if (!items.length) {
    return (
      "*Consumibles*\n\nTodavía no hay ítems marcados como consumibles ni con stock mínimo.\n" +
      "Configurá el mínimo de un ítem así: *minimo [equipo] [cantidad]* (ej: `minimo cinta ducto 3`)."
    );
  }
  const low = items.filter((item) => item.minStock > 0 && item.quantity <= item.minStock);
  const visible = soloBajos ? low : items;
  const totalUnits = items.reduce((sum, item) => sum + item.quantity, 0);
  const lines = [
    soloBajos ? "*Consumibles en stock bajo*" : "*Consumibles y stock mínimo*",
    `Ítems: ${items.length} | Unidades: ${totalUnits} | Stock bajo: ${low.length} | Sin mínimo configurado: ${items.filter((i) => i.minStock <= 0).length}`,
    "",
  ];
  if (!visible.length) {
    lines.push(soloBajos ? "Ningún consumible está por debajo del stock mínimo." : "No hay consumibles registrados.");
  } else {
    for (const item of visible.slice(0, 30)) {
      const badge =
        item.minStock > 0
          ? item.quantity <= item.minStock
            ? `BAJO (mín ${item.minStock})`
            : `OK (mín ${item.minStock})`
          : "sin mínimo";
      lines.push(`- ${item.name} — *${item.quantity}* u [${badge}]${item.section ? ` · ${item.section}` : ""}`);
    }
    if (visible.length > 30) lines.push(`... y ${visible.length - 30} más.`);
  }
  lines.push("", "Comandos: *consumir [cantidad] [equipo]* · *minimo [equipo] [cantidad]*");
  return lines.join("\n");
}

async function consumeItem(user: InventoryWhatsAppUser, raw: string, photos: string[]): Promise<string> {
  let s = norm(raw).replace(/^(consumir|consumi|consumo|usar|use)\s+/i, "");
  let note = "";
  const noteMatch = s.match(/\b(?:nota|para|evento|detalle)\b\s*:?\s*(.+)$/i);
  if (noteMatch && noteMatch.index !== undefined) {
    note = noteMatch[1].trim();
    s = s.slice(0, noteMatch.index).trim();
  }
  const { quantity, rest } = extractQuantity(s);
  const itemQuery = rest.trim();
  if (!itemQuery) {
    return "Escribí qué consumible y cuánto: *consumir 2 cinta ducto* o *consumir 1 espuma limpiadora*.";
  }
  const items = await getInventoryItems();
  const match = matchCandidates(
    itemQuery,
    items.map((item) => ({ id: item.id, name: item.name })),
    (candidate) => {
      const original = items.find((i) => i.id === candidate.id);
      return !!original && (original.category === "CONSUMIBLE" || original.minStock > 0);
    }
  );
  if (!match.best) {
    if (match.ambiguous.length) {
      return `Encontré varios consumibles parecidos:\n\n${ambiguousList(match.ambiguous)}\n\nEscribí el nombre más específico.`;
    }
    return `No encontré "${itemQuery}" en el inventario.`;
  }
  const inv = items.find((i) => i.id === match.best!.id)!;
  if (inv.quantity < quantity) {
    return `Solo hay *${inv.quantity}* unidades disponibles de *${inv.name}*. No se descontó nada.`;
  }
  const newQty = inv.quantity - quantity;
  await prisma.inventoryItem.update({ where: { id: inv.id }, data: { quantity: newQty } });
  const fromWarehouse = inv.warehouse || inv.location || DEFAULT_WAREHOUSE;
  await prisma.inventoryMovement
    .create({
      data: {
        inventoryItemId: inv.id,
        itemName: inv.name,
        type: "SALIDA",
        fromWarehouse,
        toWarehouse: "Consumo",
        quantity,
        note: `Consumo registrado por ${user.name} (WhatsApp)${note ? `: ${note}` : ""}`,
        userId: user.id,
      },
    })
    .catch(() => {});
  await logBitacora({
    type: "CONSUMO",
    itemName: inv.name,
    quantity,
    inventoryItemId: inv.id,
    fromWarehouse,
    toWarehouse: "Consumo",
    userId: user.id,
    notes: `Consumo por ${user.name}${note ? `: ${note}` : ""}`,
    photos,
  });
  await logWhatsAppInventoryActivity(user.id, "CONSUMO", `${quantity} × ${inv.name}${note ? ` - ${note}` : ""} - ${photosLabel(photos.length)}`);
  const low = inv.minStock > 0 && newQty <= inv.minStock;
  const notTracked = inv.category !== "CONSUMIBLE" && inv.minStock <= 0;
  return (
    `*Consumo registrado*\n\n` +
    `${quantity} × *${inv.name}*\n` +
    `Quedan *${newQty}* unidades\n` +
    (note ? `Nota: ${note}\n` : "") +
    (photos.length ? `Fotos: ${photosLabel(photos.length)}\n` : "") +
    (inv.minStock > 0 ? `Stock mínimo: ${inv.minStock}\n` : "") +
    (low ? `\n*Quedó en stock bajo o igual al mínimo (${inv.minStock}).*` : "") +
    (notTracked ? `\nEste ítem aún no está marcado como consumible; podés fijarle mínimo con: *minimo ${inv.name} 3*` : "")
  ).trim();
}

async function setMinimum(user: InventoryWhatsAppUser, raw: string): Promise<string> {
  const s = norm(raw).replace(/^(stock\s+minimo|minimo)\s+/i, "").trim();
  const match = s.match(/^(.*?)\s+(\d{1,4})$/);
  if (!match) {
    return "Escribí el equipo y el stock mínimo. Ej: *minimo cinta ducto 3* o *minimo vasos 50*.";
  }
  const itemQuery = match[1].trim();
  const minStock = Math.max(0, Number(match[2]) || 0);
  const items = await getInventoryItems();
  const result = matchCandidates(itemQuery, items.map((item) => ({ id: item.id, name: item.name })));
  if (!result.best) {
    if (result.ambiguous.length) {
      return `Encontré varios ítems parecidos:\n\n${ambiguousList(result.ambiguous)}\n\nEscribí el nombre más específico.`;
    }
    return `No encontré "${itemQuery}" en el inventario.`;
  }
  const inv = items.find((i) => i.id === result.best!.id)!;
  await prisma.inventoryItem.update({ where: { id: inv.id }, data: { minStock } });
  await logBitacora({
    type: "AJUSTE",
    itemName: inv.name,
    quantity: inv.quantity,
    inventoryItemId: inv.id,
    userId: user.id,
    notes: `Stock mínimo actualizado a ${minStock} por ${user.name} (WhatsApp)`,
  });
  await logWhatsAppInventoryActivity(user.id, "STOCK MÍNIMO", `${inv.name} → ${minStock}`);
  const low = minStock > 0 && inv.quantity <= minStock;
  return (
    `*Stock mínimo actualizado*\n\n${inv.name}\nMínimo: *${minStock}*\nActual: *${inv.quantity}* u\n` +
    (low ? `\nEstá en stock bajo o igual al mínimo.` : "") +
    (minStock > 0 ? `\n\nSe incluirá en los reportes de consumibles y en *consumibles bajos*.` : "")
  );
}

/* ------------------------------------------------------------------ */
/* Punto de entrada                                                    */
/* ------------------------------------------------------------------ */

export async function handleInventoryWhatsApp(input: InventoryWhatsAppInput): Promise<string | null> {
  const { user, text, fromNumber } = input;
  const photos = (input.photos || []).filter(Boolean).slice(0, 6);
  if (!canManageInventory(user)) {
    return "El control de inventario y taller por WhatsApp está disponible para bodega, taller y administración.";
  }
  const raw = String(text || "").trim();
  if (!raw) return null;
  const n = norm(raw);

  // Taller: enviar
  const sendIntent =
    (/\btaller\b/.test(n) &&
      /\b(enviar|envia|enviame|manda|mandar|mandale|entregar|entrega|entregado|entregada|pasar|pasa)\b/.test(n) &&
      !/\b(devolver|devuelve|devuelto|devuelta|recibir|recibe|recibido|recibida|retornar|retorno|traer|trae)\b/.test(n)) ||
    /\b(entregad[oa]|enviad[oa])\b.*\b(jose|marroquin)\b/.test(n) ||
    /^(enviar|envia|manda|mandar|entregar|entrega|pasar|pasa)\s+(a\s+)?(taller|jose|marroquin)\b/.test(n);
  if (sendIntent) {
    return sendToWorkshop(user, raw, photos);
  }

  // Taller: recibir / devolver / descartar
  const returnIntent =
    (/\btaller\b/.test(n) &&
      /\b(devolver|devuelve|devuelto|devuelta|recibir|recibe|recibido|recibida|retornar|retorno|traer|trae|descartar|descarte)\b/.test(n) &&
      !/\b(enviar|envia|manda|mandar|entregar|entrega|pasar)\b/.test(n)) ||
    /\b(devuelt[oa]|recibid[oa])\b.*\b(jose|marroquin|reparad|buen estado|bodega|no reparado)\b/.test(n) ||
    /^(devolver|devuelvo|recibir|recibo|retornar|traer|traigo)\b/.test(n);
  if (returnIntent) {
    if (/^taller\s+(?:descartar|descarte)\b/.test(n)) {
      return receiveFromWorkshop(user, `${raw} descartar`, photos);
    }
    if (/^taller\s+no\s+reparad[oa]\b/.test(n)) {
      return receiveFromWorkshop(user, `${raw} no reparado`, photos);
    }
    return receiveFromWorkshop(user, raw, photos);
  }

  // Taller: consultas rápidas
  if (/^taller(\s+(pendientes|lista|abiertos))?$/.test(n)) {
    return workshopSummary("open", "");
  }
  if (/^taller\s+(reparados?|no\s*reparados?)$/.test(n)) {
    return workshopSummary("repaired", "");
  }
  if (/^taller\s+(estado|buscar|ver)\b/.test(n)) {
    const q = raw.replace(/^taller\s+(estado|buscar|ver)\s*/i, "").trim();
    return workshopSummary("search", q || "todos");
  }

  // Consumibles
  if (/^consumibles?\s+(bajos?|bajo|stock\s+bajo)$/.test(n) || n === "stock minimo" || n === "stock bajo") {
    return consumablesReport(true);
  }
  if (/^consumibles?\b/.test(n)) {
    return consumablesReport(false);
  }
  if (/^(consumir|consumi|consumo|usar|use)\b/.test(n)) {
    return consumeItem(user, raw, photos);
  }
  if (/^(minimo|stock minimo)\b/.test(n)) {
    return setMinimum(user, raw);
  }

  return null;
}

export function inventoryWhatsAppHelp(user: InventoryWhatsAppUser): string {
  if (!canManageInventory(user)) return "";
  return (
    "*Inventario y taller por WhatsApp*\n\n" +
    "Podés mandar una *foto* primero y luego el texto; la foto queda como evidencia.\n\n" +
    "*Enviar a taller:*\n`enviar a taller 1 máquina de humo a José por no calienta`\n\n" +
    "*Recibir de taller:*\n`devolver de taller 1 máquina de humo reparada`\n" +
    "`devolver de taller máquina de humo no reparado, falta repuesto`\n\n" +
    "*Dar de baja:*\n`taller descartar pistola de CO2`\n\n" +
    "*Consultar:*\n`taller pendientes` · `taller estado máquina de humo`\n\n" +
    "*Consumibles:*\n`consumibles` · `consumibles bajos` · `consumir 2 cinta ducto` · `minimo cinta ducto 3`\n\n" +
    "También podés preguntarle a LUNA: _¿cuántas máquinas de humo hay disponibles?_, _¿cómo está el taller?_, _dame los consumibles bajos_."
  );
}
