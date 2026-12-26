"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import {
  Wrench,
  Search,
  PackageCheck,
  X,
  ClipboardList,
  FileDown,
  Loader2,
  Minus,
  Plus,
  Trash2,
  CheckCircle2,
  MessageSquarePlus,
} from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/contexts/AuthContext";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { canManageInventory } from "@/lib/inventory-access";

const STATUS_LABELS: Record<string, string> = {
  PENDIENTE: "Pendiente",
  EN_REVISION: "En revisión",
  EN_REPARACION: "En reparación",
  REPARADO: "Reparado (listo para bodega)",
  NO_REPARADO: "No reparado",
  POR_DESCARTAR: "Por descartar",
  DESCARTADO: "Descartado",
  DEVUELTO_A_BODEGA: "Devuelto a bodega",
};

const STATUS_COLORS: Record<string, string> = {
  PENDIENTE: "bg-slate-100 text-slate-700",
  EN_REVISION: "bg-yellow-100 text-yellow-700",
  EN_REPARACION: "bg-orange-100 text-orange-700",
  REPARADO: "bg-emerald-100 text-emerald-700",
  NO_REPARADO: "bg-amber-100 text-amber-800",
  POR_DESCARTAR: "bg-red-100 text-red-700",
  DESCARTADO: "bg-red-100 text-red-700",
  DEVUELTO_A_BODEGA: "bg-blue-100 text-blue-700",
};

const ACTION_LABELS: Record<string, string> = {
  RECEPCION_TALLER: "Recepción en taller",
  REPARACION_INICIO: "Inicio de reparación",
  REPARACION: "Reparación",
  DIAGNOSTICO: "Diagnóstico / repuesto",
  COMENTARIO: "Comentario",
  ESTADO: "Cambio de estado",
  NO_REPARADO: "No reparado",
  SOLICITUD_DESCARTE: "Solicitud de descarte",
  DESCARTE: "Descarte / baja",
  DEVUELTO_A_BODEGA: "Entrega a bodega",
  ACTUALIZACION_FORMULARIO: "Actualización (formulario)",
};

const OPEN_STATUSES = ["PENDIENTE", "EN_REVISION", "EN_REPARACION", "REPARADO", "NO_REPARADO", "POR_DESCARTAR"];
const CLOSED_STATUSES = ["DEVUELTO_A_BODEGA", "DESCARTADO"];

type CartLine = {
  inventoryItemId: string;
  quantity: number;
  issue: string;
  diagnostic: string;
  status: string; // EN_REVISION | EN_REPARACION | REPARADO
  needsPart: boolean;
  partName: string;
  partStatus: string; // PENDIENTE | COMPRADO
  partNotes: string;
  notes: string;
  photos: string[];
};

type CommentAction = "COMENTARIO" | "REPARADO" | "NO_REPARADO" | "DESCARTADO";

const COMMENT_MODAL_CONFIG: Record<CommentAction, { title: string; hint: string; placeholder: string; button: string; requireText?: boolean }> = {
  COMENTARIO: {
    title: "Agregar comentario a la bitácora",
    hint: "El comentario queda en la bitácora lineal del ítem con la fecha y tu usuario.",
    placeholder: "Ej. se probó la fuente y quedó funcionando; falta cambiar el ventilador…",
    button: "Guardar comentario",
    requireText: true,
  },
  REPARADO: {
    title: "Marcar como reparado",
    hint: "El equipo queda listo para entregar a bodega. Luego presiona “Entregar a bodega” para devolverlo al inventario disponible.",
    placeholder: "Ej. se cambió el fusible y se probó por 2 horas…",
    button: "Marcar reparado",
  },
  NO_REPARADO: {
    title: "Marcar como no reparado",
    hint: "El equipo sigue en taller (no disponible) hasta que se repare o se dé de baja.",
    placeholder: "Ej. no hay repuesto en el mercado, el cliente no quiere gastar…",
    button: "Marcar no reparado",
  },
  DESCARTADO: {
    title: "Dar de baja (descartar)",
    hint: "Las unidades en taller pasan a pérdidas del inventario. Esta acción desconta el equipo de una vez y queda en la bitácora.",
    placeholder: "Ej. placa quemada, no es reparable…",
    button: "Dar de baja",
    requireText: true,
  },
};

function fmtDate(value?: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("es-GT", { day: "2-digit", month: "short", year: "numeric" });
}

function fmtDateTime(value?: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString("es-GT", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

function currentMonthInput() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function todayInput() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function emptyCartLine(inventoryItemId: string): CartLine {
  return {
    inventoryItemId,
    quantity: 1,
    issue: "",
    diagnostic: "",
    status: "EN_REVISION",
    needsPart: false,
    partName: "",
    partStatus: "PENDIENTE",
    partNotes: "",
    notes: "",
    photos: [],
  };
}

function compressImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const max = 1000;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) return reject(new Error("No canvas"));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.7));
      };
      img.onerror = reject;
      img.src = reader.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export default function TallerPage() {
  const { user, token } = useAuth();
  const canManage = user
    ? canManageInventory({ role: user.role, position: user.position, name: user.name })
    : false;

  const [items, setItems] = useState<any[]>([]);
  const [inventory, setInventory] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [warehouses, setWarehouses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Registro de entrada (formulario tipo Pérdidas)
  const [invSearch, setInvSearch] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [assignedToId, setAssignedToId] = useState("");
  const [receivedDate, setReceivedDate] = useState(todayInput());
  const [intakePhotos, setIntakePhotos] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [lastResult, setLastResult] = useState<{
    message: string;
    lines: { itemName: string; quantity: number; available?: number; inWorkshop?: number }[];
  } | null>(null);

  // Filtros y búsqueda de tickets
  const [ticketSearch, setTicketSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("TODOS");
  const [closedSearch, setClosedSearch] = useState("");

  // Diagnóstico / repuesto
  const [editItem, setEditItem] = useState<any>(null);
  const [diagnosticText, setDiagnosticText] = useState("");
  const [needsPart, setNeedsPart] = useState(false);
  const [partName, setPartName] = useState("");
  const [partStatus, setPartStatus] = useState("NO_REQUIERE");
  const [partNotes, setPartNotes] = useState("");

  // Comentario / cambio de estado con comentario
  const [commentModal, setCommentModal] = useState<{ item: any; action: CommentAction } | null>(null);
  const [commentText, setCommentText] = useState("");

  // Devolución a bodega
  const [returnItem, setReturnItem] = useState<any>(null);
  const [returnQty, setReturnQty] = useState("1");
  const [returnWarehouse, setReturnWarehouse] = useState("Bodega Cristo Rey");
  const [returnNotes, setReturnNotes] = useState("");
  const [returnInventoryId, setReturnInventoryId] = useState("");
  const [receptionPhotos, setReceptionPhotos] = useState<string[]>([]);

  // Reporte PDF
  const [showReport, setShowReport] = useState(false);
  const [reportFrom, setReportFrom] = useState("");
  const [reportTo, setReportTo] = useState("");
  const [reportMonth, setReportMonth] = useState(currentMonthInput());
  const [reportStatusFilter, setReportStatusFilter] = useState("TODOS");
  const [downloadingReport, setDownloadingReport] = useState("");

  // Legacy: hoja de Google / formulario Apps Script
  const [syncingSheet, setSyncingSheet] = useState(false);
  const [showFormInfo, setShowFormInfo] = useState(false);
  const [formInfo, setFormInfo] = useState<any>(null);

  const fetchData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const [woRes, uRes, iRes, whRes] = await Promise.all([
        fetch("/api/workshop", { headers: { Authorization: `Bearer ${token}` } }),
        fetch("/api/users/list", { headers: { Authorization: `Bearer ${token}` } }),
        fetch("/api/inventory?limit=1000&thumb=1", { headers: { Authorization: `Bearer ${token}` } }),
        fetch("/api/warehouses", { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      const [woJson, uJson, iJson, whJson] = await Promise.all([woRes.json(), uRes.json(), iRes.json(), whRes.json()]);
      if (woJson.success) setItems(woJson.data || []);
      if (Array.isArray(uJson)) setUsers(uJson);
      if (iJson.success) {
        const nextInv: any[] = iJson.data || [];
        setInventory(nextInv);
        setCart((prev) =>
          prev
            .map((line) => {
              const inv = nextInv.find((i: any) => i.id === line.inventoryItemId);
              if (!inv || (inv.quantity || 0) <= 0) return null;
              return { ...line, quantity: Math.min(line.quantity, inv.quantity) };
            })
            .filter((line): line is CartLine => !!line)
        );
      }
      if (whJson.success) setWarehouses(whJson.data || []);
    } catch {
      toast.error("Error al cargar");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const jose = useMemo(() => users.find((u: any) => /marroquin/i.test(u.name || "")), [users]);

  const cartCountById = useMemo(() => {
    const map = new Map<string, number>();
    for (const line of cart) {
      map.set(line.inventoryItemId, (map.get(line.inventoryItemId) || 0) + line.quantity);
    }
    return map;
  }, [cart]);

  const filteredInventory = useMemo(() => {
    const q = invSearch.trim().toLowerCase();
    const available = inventory.filter((i: any) => (i.quantity || 0) > 0);
    const list = q
      ? available.filter((i: any) =>
          [i.name, i.section, i.warehouse].filter(Boolean).join(" ").toLowerCase().includes(q)
        )
      : [...available].sort((a: any, b: any) => String(a.name).localeCompare(String(b.name)));
    return list.slice(0, 40);
  }, [inventory, invSearch]);

  function norm(value: string) {
    return value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }

  const openItems = items.filter((i: any) => OPEN_STATUSES.includes(i.status));
  const closedItems = items.filter((i: any) => CLOSED_STATUSES.includes(i.status));

  const filteredOpen = useMemo(() => {
    const q = norm(ticketSearch.trim());
    return openItems.filter((item: any) => {
      if (statusFilter === "REPUESTOS") {
        if (!(item.needsPart && item.partStatus === "PENDIENTE")) return false;
      } else if (statusFilter !== "TODOS" && item.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = norm(
        [
          item.itemName,
          item.issue,
          item.diagnostic,
          item.partName,
          item.partNotes,
          item.notes,
          item.inventoryItem?.section,
          item.assignedTo?.name,
          ...(item.logs || []).map((l: any) => l.comment || ""),
        ]
          .filter(Boolean)
          .join(" ")
      );
      return q.split(/\s+/).every((part) => haystack.includes(part));
    });
  }, [openItems, ticketSearch, statusFilter]);

  const filteredClosed = useMemo(() => {
    const q = norm(closedSearch.trim());
    if (!q) return closedItems;
    return closedItems.filter((item: any) => {
      const haystack = norm(
        [
          item.itemName,
          item.issue,
          item.diagnostic,
          item.notes,
          ...(item.logs || []).map((l: any) => l.comment || ""),
        ]
          .filter(Boolean)
          .join(" ")
      );
      return q.split(/\s+/).every((part) => haystack.includes(part));
    });
  }, [closedItems, closedSearch]);

  function addPhotos(files: FileList | null, setter: (fn: (p: string[]) => string[]) => void) {
    if (!files || files.length === 0) return;
    Promise.all(Array.from(files).map(compressImage))
      .then((urls) => setter((prev) => [...prev, ...urls]))
      .catch(() => toast.error("No se pudo procesar la foto"));
  }

  // ---- Carrito de entrada a taller ----
  function addInvToCart(item: any) {
    const already = cartCountById.get(item.id) || 0;
    if (already >= (item.quantity || 0)) {
      toast.error(`Ya agregaste todas las unidades disponibles de "${item.name}" (${item.quantity})`);
      return;
    }
    setCart((prev) => {
      const exists = prev.find((l) => l.inventoryItemId === item.id);
      if (exists) {
        return prev.map((l) =>
          l.inventoryItemId === item.id ? { ...l, quantity: Math.min(item.quantity, l.quantity + 1) } : l
        );
      }
      return [...prev, emptyCartLine(item.id)];
    });
  }

  function updateLine(id: string, patch: Partial<CartLine>) {
    setCart((prev) => prev.map((l) => (l.inventoryItemId === id ? { ...l, ...patch } : l)));
  }

  function setLineQty(id: string, next: number) {
    const inv = inventory.find((i: any) => i.id === id);
    if (!inv) return;
    if (!Number.isFinite(next) || next <= 0) return;
    if (next > inv.quantity) {
      toast.error(`Solo hay ${inv.quantity} unidad(es) disponible(s) de "${inv.name}"`);
      next = inv.quantity;
    }
    setCart((prev) =>
      prev.map((l) => (l.inventoryItemId === id ? { ...l, quantity: Math.max(1, Math.floor(next)) } : l))
    );
  }

  function removeLine(id: string) {
    setCart((prev) => prev.filter((l) => l.inventoryItemId !== id));
  }

  async function submitIntake() {
    if (!token || saving) return;
    if (cart.length === 0) {
      toast.error("Busca y agrega al menos un ítem del inventario");
      return;
    }
    for (const line of cart) {
      const inv = inventory.find((i: any) => i.id === line.inventoryItemId);
      if (!inv) {
        toast.error("Uno de los ítems ya no existe en el inventario. Quítalo de la lista.");
        return;
      }
      if (line.quantity > inv.quantity) {
        toast.error(`Solo hay ${inv.quantity} unidad(es) disponible(s) de "${inv.name}"`);
        return;
      }
      if (!line.issue.trim()) {
        toast.error(`Escribe por qué se fue a taller "${inv.name}" (problema)`);
        return;
      }
      if (line.needsPart && !line.partName.trim()) {
        toast.error(`Escribe cuál es el repuesto que necesita "${inv.name}"`);
        return;
      }
    }
    const STATUS_SHORT: Record<string, string> = {
      EN_REVISION: "en revisión",
      EN_REPARACION: "en reparación",
      REPARADO: "reparado (listo para bodega)",
    };
    const linesText = cart
      .map((line) => {
        const inv = inventory.find((i: any) => i.id === line.inventoryItemId)!;
        return `• ${line.quantity} × ${inv.name} (disponible ${inv.quantity} → ${inv.quantity - line.quantity}) · ${
          STATUS_SHORT[line.status] || line.status
        }${line.needsPart ? ` · repuesto: ${line.partName.trim()}` : ""}`;
      })
      .join("\n");
    const ok = window.confirm(
      `¿Registrar ${cart.length} ítem(s) en taller?\n\nFecha de recepción: ${receivedDate}\n${linesText}\n\nLas unidades salen de disponible y pasan a “en taller” (no disponibles para cuadros).`
    );
    if (!ok) return;

    setSaving(true);
    setLastResult(null);
    try {
      const res = await fetch("/api/workshop", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          items: cart.map((line) => ({
            inventoryItemId: line.inventoryItemId,
            quantity: line.quantity,
            issue: line.issue.trim(),
            diagnostic: line.diagnostic.trim() || undefined,
            status: line.status,
            needsPart: line.needsPart,
            partName: line.needsPart ? line.partName.trim() : undefined,
            partStatus: line.needsPart ? line.partStatus : "NO_REQUIERE",
            partNotes: line.needsPart ? line.partNotes.trim() || undefined : undefined,
            notes: line.notes.trim() || undefined,
            receivedAt: receivedDate || undefined,
            photos: line.photos,
          })),
          assignedToId: assignedToId || jose?.id || null,
          photos: intakePhotos,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        toast.error(json?.error || "No se pudo registrar en taller");
        return;
      }
      const created: any[] = Array.isArray(json.data) ? json.data : json.data ? [json.data] : [];
      toast.success(json.message || "Registrado en taller");
      setLastResult({
        message: json.message || "Registrado en taller",
        lines: created.map((t) => ({
          itemName: t.itemName,
          quantity: t.quantity,
          available: t.inventoryItem?.quantity,
          inWorkshop: t.inventoryItem?.repairQty,
        })),
      });
      setCart([]);
      setInvSearch("");
      setIntakePhotos([]);
      setReceivedDate(todayInput());
      await fetchData();
    } catch {
      toast.error("Error de conexión al registrar en taller");
    } finally {
      setSaving(false);
    }
  }

  // ---- Acciones de tickets ----
  async function updateStatus(item: any, status: string, extra: Record<string, unknown> = {}) {
    try {
      const res = await fetch(`/api/workshop/${item.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ status, ...extra }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(json.message || `Estado: ${STATUS_LABELS[status] || status}`);
        fetchData();
        return true;
      }
      toast.error(json.error || "Error");
    } catch {
      toast.error("Error al actualizar");
    }
    return false;
  }

  function openDiagnostic(item: any) {
    setEditItem(item);
    setDiagnosticText(item.diagnostic || "");
    setNeedsPart(!!item.needsPart);
    setPartName(item.partName || "");
    setPartStatus(item.partStatus || (item.needsPart ? "PENDIENTE" : "NO_REQUIERE"));
    setPartNotes(item.partNotes || "");
  }

  async function saveDiagnostic() {
    if (!editItem) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/workshop/${editItem.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          diagnostic: diagnosticText.trim(),
          needsPart,
          partName: needsPart ? partName.trim() : "",
          partStatus: needsPart ? partStatus : "NO_REQUIERE",
          partNotes: needsPart ? partNotes.trim() : "",
        }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success("Diagnóstico y repuesto guardados");
        setEditItem(null);
        fetchData();
      } else toast.error(json.error || "Error al guardar");
    } catch {
      toast.error("Error al guardar");
    } finally {
      setSaving(false);
    }
  }

  function openCommentModal(item: any, action: CommentAction) {
    setCommentModal({ item, action });
    setCommentText("");
  }

  async function submitCommentAction() {
    if (!commentModal) return;
    const config = COMMENT_MODAL_CONFIG[commentModal.action];
    const text = commentText.trim();
    if (config.requireText && !text) {
      toast.error("Escribe el comentario");
      return;
    }
    if (commentModal.action === "DESCARTADO") {
      const ok = window.confirm(
        `¿Dar de baja "${commentModal.item.itemName}"?\n\nLas unidades en taller pasarán a pérdidas del inventario.`
      );
      if (!ok) return;
    }
    setSaving(true);
    try {
      const body: Record<string, unknown> =
        commentModal.action === "COMENTARIO"
          ? { comment: text }
          : { status: commentModal.action, comment: text || undefined };
      const res = await fetch(`/api/workshop/${commentModal.item.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(json.message || "Bitácora actualizada");
        setCommentModal(null);
        setCommentText("");
        fetchData();
      } else toast.error(json.error || "Error");
    } catch {
      toast.error("Error al guardar");
    } finally {
      setSaving(false);
    }
  }

  function openReturn(item: any) {
    const remaining = Math.max(0, (item.quantity || 0) - (item.returnedQty || 0));
    setReturnItem(item);
    setReturnQty(String(remaining || item.quantity || 1));
    setReturnWarehouse(item.warehouse || item.inventoryItem?.warehouse || "Bodega Cristo Rey");
    setReturnNotes("");
    setReturnInventoryId(item.inventoryItemId || "");
    setReceptionPhotos([]);
  }

  async function confirmReturn() {
    if (!returnItem) return;
    setSaving(true);
    try {
      const ok = await updateStatus(returnItem, "DEVUELTO_A_BODEGA", {
        returnQty: Number(returnQty) || undefined,
        toWarehouse: returnWarehouse,
        notes: returnNotes.trim() || undefined,
        inventoryItemId: returnInventoryId || null,
        receptionPhotos,
      });
      if (ok) setReturnItem(null);
    } finally {
      setSaving(false);
    }
  }

  async function deleteItem(item: any) {
    const open = OPEN_STATUSES.includes(item.status);
    if (
      !confirm(
        open
          ? "¿Cancelar este ticket de taller? Las unidades que siguen en taller vuelven a disponible."
          : "¿Eliminar este registro del historial? Esta acción no se puede deshacer."
      )
    )
      return;
    try {
      const res = await fetch(`/api/workshop/${item.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success) {
        toast.success("Ticket cancelado");
        fetchData();
      } else toast.error(json?.error || "No se pudo cancelar");
    } catch {
      toast.error("Error al cancelar");
    }
  }

  async function syncTallerSheet() {
    if (
      !confirm(
        "¿Importar la hoja de Google de taller?\n\nSolo reemplaza los registros importados de la hoja (HOJA_TALLER / HOJA_H). Los tickets capturados en el sistema NO se borran."
      )
    )
      return;
    setSyncingSheet(true);
    try {
      const res = await fetch("/api/workshop/import-sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ replace: true }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(`Hoja importada: ${json.data.imported} ítems · ${json.data.matched} vinculados`);
        fetchData();
      } else toast.error(json.error || "Error al importar");
    } catch {
      toast.error("Error al importar la hoja");
    } finally {
      setSyncingSheet(false);
    }
  }

  async function openFormInfo() {
    setShowFormInfo(true);
    if (formInfo) return;
    try {
      const res = await fetch("/api/workshop/form-key", { headers: { Authorization: `Bearer ${token}` } });
      const json = await res.json();
      if (json.success) setFormInfo(json.data);
      else toast.error(json.error || "Error");
    } catch {
      toast.error("Error al obtener el formulario");
    }
  }

  async function downloadReport(kind: "month" | "range") {
    if (!token || downloadingReport) return;
    const qs = new URLSearchParams({ format: "pdf", status: reportStatusFilter });
    if (kind === "month") {
      if (!reportMonth) {
        toast.error("Elige el mes del reporte");
        return;
      }
      qs.set("month", reportMonth);
    } else if (reportFrom || reportTo) {
      if (reportFrom) qs.set("from", reportFrom);
      if (reportTo) qs.set("to", reportTo);
    }
    setDownloadingReport(kind);
    try {
      const res = await fetch(`/api/workshop/report?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        toast.error(json?.error || "No se pudo generar el reporte");
        return;
      }
      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") || "";
      const match = /filename="?([^";]+)"?/i.exec(disposition);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = match?.[1] || "reporte-taller.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setShowReport(false);
      toast.success("Reporte PDF descargado");
    } catch {
      toast.error("Error al descargar el reporte");
    } finally {
      setDownloadingReport("");
    }
  }

  // ---- Render de bitácora de un ticket ----
  function renderLogs(item: any) {
    const logs: any[] = item.logs || [];
    return (
      <details className="mt-3 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/40">
        <summary className="cursor-pointer px-3 py-2 text-xs font-semibold text-gray-600 dark:text-gray-300 select-none">
          Bitácora ({logs.length}) · toca para ver
        </summary>
        <ul className="px-3 pb-3 space-y-2">
          {logs.map((log: any) => (
            <li key={log.id} className="text-xs text-gray-600 dark:text-gray-300 border-l-2 border-gray-200 dark:border-gray-600 pl-2">
              <span className="font-semibold text-gray-800 dark:text-gray-100">
                {ACTION_LABELS[log.action] || log.action}
              </span>
              <span className="text-gray-400">
                {" "}
                · {fmtDateTime(log.createdAt)}
                {log.user?.name ? ` · ${log.user.name}` : ""}
              </span>
              {log.comment && <p className="text-gray-600 dark:text-gray-300 break-words mt-0.5">{log.comment}</p>}
            </li>
          ))}
          {logs.length === 0 && <li className="text-xs text-gray-400">Sin movimientos registrados.</li>}
        </ul>
      </details>
    );
  }

  function renderTicket(item: any, open: boolean) {
    const inv = item.inventoryItem;
    return (
      <Card key={item.id} className="p-4">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`px-2 py-0.5 rounded text-xs font-medium ${STATUS_COLORS[item.status] || "bg-gray-100"}`}>
                {STATUS_LABELS[item.status] || item.status}
              </span>
              <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded">{item.category}</span>
              <span className="text-xs text-gray-500">Cant: {item.quantity}</span>
              {item.needsPart && item.partStatus !== "COMPRADO" && (
                <span className="text-xs bg-red-100 text-red-700 px-2 py-0.5 rounded">🧩 Falta repuesto</span>
              )}
              {item.needsPart && item.partStatus === "COMPRADO" && (
                <span className="text-xs bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded">🧩 Repuesto comprado</span>
              )}
              {(item.returnedQty || 0) > 0 && (
                <span className="text-xs bg-blue-50 text-blue-700 px-2 py-0.5 rounded">
                  📦 Devuelto: {item.returnedQty}/{item.quantity}
                </span>
              )}
              {item.approvalRequests?.length > 0 && (
                <span className="text-xs bg-amber-100 text-amber-700 px-2 py-0.5 rounded">
                  ⏳ Pendiente: {item.approvalRequests[0].type}
                </span>
              )}
            </div>
            <h3 className="font-semibold mt-2 text-lg break-words">{item.itemName}</h3>
            <p className="text-xs text-gray-500">
              {inv?.section || "—"} · {item.warehouse || inv?.warehouse || "—"}
              {inv ? ` · Disponible: ${inv.quantity} · En taller: ${inv.repairQty} · Perdidos: ${inv.lostQty}` : " · Sin ítem de inventario vinculado"}
            </p>
            <p className="text-sm text-gray-600 dark:text-gray-300 mt-1 break-words">🔴 Problema: {item.issue}</p>
            {item.diagnostic && (
              <p className="text-sm text-gray-600 dark:text-gray-300 mt-1 break-words">🔍 Diagnóstico: {item.diagnostic}</p>
            )}
            {item.needsPart && (
              <p className={`text-sm mt-1 ${item.partStatus === "COMPRADO" ? "text-emerald-700" : "text-red-700"}`}>
                🧩 Repuesto: {item.partName || "por definir"} ·{" "}
                {item.partStatus === "COMPRADO" ? "comprado" : "pendiente de compra"}
              </p>
            )}
            {item.partNotes && <p className="text-xs text-gray-500 mt-1 break-words">🧩 {item.partNotes}</p>}
            {item.notes && <p className="text-xs text-gray-500 mt-1 break-words">📝 {item.notes}</p>}
            <p className="text-xs text-gray-400 mt-2">
              👤 Técnico: {item.assignedTo?.name || "Sin asignar"} · Entrega: {fmtDate(item.deliveredAt)} (
              {item.deliveredBy?.name || "—"})
              {item.receptionAt ? ` · Recepción: ${fmtDate(item.receptionAt)} (${item.receivedBy?.name || "—"})` : ""}
            </p>
            {(item.deliveryPhotos?.length > 0 || item.receptionPhotos?.length > 0) && (
              <div className="flex gap-2 mt-2 flex-wrap">
                {[...(item.deliveryPhotos || []), ...(item.receptionPhotos || [])].map((p: string, idx: number) => (
                  <a key={idx} href={p} target="_blank" rel="noreferrer">
                    <img src={p} alt="foto" className="w-16 h-16 object-cover rounded border" />
                  </a>
                ))}
              </div>
            )}
            {renderLogs(item)}
          </div>

          {open ? (
            <div className="flex flex-col gap-2 min-w-[190px] shrink-0">
              <button
                onClick={() => openDiagnostic(item)}
                className="px-3 py-2 rounded-lg text-xs font-semibold bg-gray-100 text-gray-700 hover:bg-gray-200 min-h-[40px]"
              >
                📝 Diagnóstico / repuesto
              </button>
              <button
                onClick={() => openCommentModal(item, "COMENTARIO")}
                className="px-3 py-2 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 min-h-[40px] inline-flex items-center justify-center gap-1"
              >
                <MessageSquarePlus className="w-4 h-4" /> Comentario
              </button>

              {(item.status === "PENDIENTE" || item.status === "EN_REVISION") && (
                <button
                  onClick={() => updateStatus(item, "EN_REPARACION")}
                  className="px-3 py-3 rounded-lg text-sm font-bold bg-orange-500 text-white hover:bg-orange-600"
                >
                  🔧 Iniciar reparación
                </button>
              )}

              {(item.status === "EN_REPARACION" || item.status === "NO_REPARADO") && (
                <button
                  onClick={() => openCommentModal(item, "REPARADO")}
                  className="px-3 py-3 rounded-lg text-sm font-bold bg-green-500 text-white hover:bg-green-600"
                >
                  ✅ Marcar reparado
                </button>
              )}

              {(item.status === "EN_REVISION" || item.status === "EN_REPARACION") && (
                <button
                  onClick={() => openCommentModal(item, "NO_REPARADO")}
                  className="px-3 py-2 rounded-lg text-xs font-bold bg-amber-100 text-amber-800 hover:bg-amber-200"
                >
                  ⚠️ No reparado
                </button>
              )}

              {canManage && item.status !== "POR_DESCARTAR" && (
                <button
                  onClick={() => openReturn(item)}
                  className="px-3 py-3 rounded-lg text-sm font-bold bg-emerald-600 text-white hover:bg-emerald-700"
                >
                  📦 Entregar a bodega
                </button>
              )}

              {!canManage && (item.status === "REPARADO" || item.status === "POR_DESCARTAR") && (
                <div className="px-3 py-2 rounded-lg text-xs font-medium bg-amber-50 text-amber-700 border border-amber-200 text-center">
                  ⏳ Esperando aprobación admin
                </div>
              )}

              {(canManage || item.status === "EN_REVISION" || item.status === "EN_REPARACION") && (
                <button
                  onClick={() => openCommentModal(item, "DESCARTADO")}
                  className="px-3 py-2 rounded-lg text-xs font-bold bg-red-100 text-red-700 hover:bg-red-200"
                >
                  ❌ Descartar (baja)
                </button>
              )}

              {canManage && (
                <button
                  onClick={() => deleteItem(item)}
                  className="px-3 py-2 rounded-lg text-xs text-gray-500 hover:bg-gray-100 inline-flex items-center justify-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Cancelar ticket
                </button>
              )}
            </div>
          ) : (
            canManage && (
              <div className="shrink-0">
                <button
                  onClick={() => deleteItem(item)}
                  className="px-3 py-2 rounded-lg text-xs text-gray-500 hover:bg-gray-100"
                >
                  🗑 Eliminar registro
                </button>
              </div>
            )
          )}
        </div>
      </Card>
    );
  }

  if (loading) {
    return (
      <div className="p-8 text-center text-gray-500 flex items-center justify-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin" /> Cargando taller…
      </div>
    );
  }

  const availableForSelect = inventory.filter((i: any) => i.quantity > 0).length;

  return (
    <div className="max-w-6xl mx-auto space-y-5 pb-12">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Wrench className="w-6 h-6" /> Taller
          </h1>
          <p className="text-sm text-gray-500">
            Recepción → diagnóstico → reparación → entrega a bodega. Todo queda en bitácora y descuenta del inventario disponible.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => setShowReport(true)} leftIcon={<FileDown className="w-4 h-4" />}>
            Reporte PDF
          </Button>
          {canManage && (
            <>
              <Button variant="outline" onClick={openFormInfo}>
                📱 Formulario Google (antiguo)
              </Button>
              <Button variant="outline" onClick={syncTallerSheet} isLoading={syncingSheet}>
                📥 Importar hoja
              </Button>
            </>
          )}
        </div>
      </div>

      {lastResult && (
        <div className="rounded-xl border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-900/20 p-4 flex items-start gap-3">
          <CheckCircle2 className="h-5 w-5 text-green-600 dark:text-green-400 mt-0.5 shrink-0" />
          <div className="text-sm text-green-800 dark:text-green-200 min-w-0">
            <p className="font-semibold">{lastResult.message}</p>
            <ul className="mt-1 space-y-0.5">
              {lastResult.lines.map((line, idx) => (
                <li key={idx}>
                  {line.quantity} × {line.itemName}
                  {line.available !== undefined ? (
                    <>
                      {" "}
                      · Inventario: <strong>{line.available} disponible(s) · {line.inWorkshop ?? 0} en taller</strong>
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {canManage && (
        <Card variant="bordered">
          <div className="px-5 py-4 border-b border-gray-200 dark:border-gray-700 flex items-center gap-2">
            <span className="h-7 w-7 rounded-full bg-orange-600 text-white text-sm font-bold flex items-center justify-center">+</span>
            <h2 className="font-semibold text-gray-900 dark:text-white">Registrar entrada a taller</h2>
          </div>
          <div className="p-4 sm:p-5 space-y-5">
            {/* 1. Buscar ítem */}
            <section className="space-y-2">
              <div className="flex items-center gap-2">
                <span className="h-6 w-6 rounded-full bg-gray-900 dark:bg-gray-100 text-white dark:text-gray-900 text-xs font-bold flex items-center justify-center">1</span>
                <label htmlFor="workshopItemSearch" className="text-sm font-semibold text-gray-800 dark:text-gray-200">
                  Busca el ítem real del inventario
                </label>
              </div>
              <Input
                id="workshopItemSearch"
                leftIcon={<Search className="h-4 w-4" />}
                value={invSearch}
                onChange={(e) => setInvSearch(e.target.value)}
                placeholder="Escribe el nombre exacto: consola, bocina, par LED, cable…"
                className="h-12 text-base"
                autoComplete="off"
              />
              <div className="max-h-64 overflow-y-auto rounded-xl border border-gray-200 dark:border-gray-700 divide-y divide-gray-100 dark:divide-gray-800">
                {filteredInventory.length === 0 ? (
                  <div className="p-5 text-center text-sm text-gray-500">
                    {invSearch.trim()
                      ? "No se encontraron ítems disponibles con ese nombre. Revisa la descripción en Inventario."
                      : "No hay ítems con unidades disponibles."}
                  </div>
                ) : (
                  filteredInventory.map((inv: any) => {
                    const inCart = cartCountById.get(inv.id) || 0;
                    const remaining = Math.max(0, (inv.quantity || 0) - inCart);
                    return (
                      <button
                        key={inv.id}
                        type="button"
                        onClick={() => addInvToCart(inv)}
                        disabled={remaining <= 0}
                        className="w-full text-left px-3 py-3 hover:bg-orange-50 dark:hover:bg-orange-900/20 active:bg-orange-100 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-between gap-3 min-h-[54px]"
                      >
                        <span className="min-w-0">
                          <span className="block text-sm font-medium text-gray-900 dark:text-white break-words">{inv.name}</span>
                          <span className="block text-xs text-gray-500 dark:text-gray-400">
                            {inv.section || "Sin sección"} · {inv.warehouse || "Sin bodega"}
                            {inCart > 0 ? ` · En lista: ${inCart}` : ""}
                          </span>
                        </span>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${
                            remaining <= 0
                              ? "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300"
                              : inCart > 0
                                ? "bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300"
                                : "bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-200"
                          }`}
                        >
                          {remaining <= 0 ? "Agregado" : `${remaining} disp.`}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
              <p className="text-xs text-gray-400">
                {invSearch.trim()
                  ? `Mostrando ${filteredInventory.length} de ${availableForSelect} ítems disponibles. Toca uno para agregarlo; toca otra vez para sumar otra unidad.`
                  : `Toca un ítem para agregarlo (${availableForSelect} ítems con unidades disponibles). Escribe para filtrar.`}
              </p>
            </section>

            {/* 2. Carrito */}
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="h-6 w-6 rounded-full bg-gray-900 dark:bg-gray-100 text-white dark:text-gray-900 text-xs font-bold flex items-center justify-center">2</span>
                  <span className="text-sm font-semibold text-gray-800 dark:text-gray-200">Ítems que entran a taller</span>
                </div>
                <span className="text-xs font-medium rounded-full bg-gray-100 dark:bg-gray-700 px-2.5 py-1 text-gray-600 dark:text-gray-300">
                  {cart.length} ítem(s)
                </span>
              </div>
              {cart.length === 0 ? (
                <div className="rounded-xl border border-dashed border-gray-300 dark:border-gray-600 p-4 text-center text-sm text-gray-500">
                  Todavía no agregaste ítems. Usa el buscador de arriba.
                </div>
              ) : (
                <div className="space-y-2">
                  {cart.map((line) => {
                    const inv = inventory.find((i: any) => i.id === line.inventoryItemId);
                    if (!inv) return null;
                    return (
                      <div
                        key={line.inventoryItemId}
                        className="rounded-xl border border-orange-200 dark:border-orange-800 bg-orange-50/50 dark:bg-orange-900/10 p-3 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-sm text-gray-900 dark:text-white break-words">{inv.name}</p>
                            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                              {inv.section || "Sin sección"} · {inv.warehouse || "Sin bodega"} ·{" "}
                              <strong className="text-gray-700 dark:text-gray-300">
                                {inv.quantity} → {inv.quantity - line.quantity} disponible(s)
                              </strong>
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeLine(line.inventoryItemId)}
                            className="shrink-0 rounded-lg p-2 text-gray-500 hover:bg-white dark:hover:bg-gray-800"
                            aria-label={`Quitar ${inv.name}`}
                          >
                            <Trash2 className="h-5 w-5" />
                          </button>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setLineQty(inv.id, line.quantity - 1)}
                            disabled={line.quantity <= 1}
                            className="h-11 w-11 rounded-lg border border-gray-300 dark:border-gray-600 flex items-center justify-center disabled:opacity-40"
                            aria-label="Restar una unidad"
                          >
                            <Minus className="h-4 w-4" />
                          </button>
                          <input
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={inv.quantity}
                            value={line.quantity}
                            onChange={(e) => setLineQty(inv.id, e.target.valueAsNumber)}
                            className="h-11 w-20 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-center text-base font-bold text-gray-900 dark:text-white"
                            aria-label={`Cantidad de ${inv.name}`}
                          />
                          <button
                            type="button"
                            onClick={() => setLineQty(inv.id, line.quantity + 1)}
                            disabled={line.quantity >= inv.quantity}
                            className="h-11 w-11 rounded-lg border border-gray-300 dark:border-gray-600 flex items-center justify-center disabled:opacity-40"
                            aria-label="Sumar una unidad"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                          <span className="ml-1 text-xs text-gray-500 dark:text-gray-400">unidades a taller</span>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div>
                            <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                              ¿Por qué se fue a taller? (problema reportado) *
                            </label>
                            <textarea
                              value={line.issue}
                              onChange={(e) => updateLine(inv.id, { issue: e.target.value })}
                              placeholder="Ej: no enciende, cable roto, humedad, sensor dañado, mantenimiento…"
                              rows={2}
                              maxLength={500}
                              className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2.5 text-base text-gray-900 dark:text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                              Diagnóstico inicial (opcional)
                            </label>
                            <textarea
                              value={line.diagnostic}
                              onChange={(e) => updateLine(inv.id, { diagnostic: e.target.value })}
                              placeholder="Ej: fuente quemada, integrado dañado, falta ventilador…"
                              rows={2}
                              maxLength={1000}
                              className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2.5 text-base text-gray-900 dark:text-white"
                            />
                          </div>
                        </div>

                        <div className="grid gap-3 sm:grid-cols-2">
                          <div>
                            <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                              Estado al ingresar
                            </label>
                            <select
                              value={line.status}
                              onChange={(e) => updateLine(inv.id, { status: e.target.value })}
                              className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2.5 text-base text-gray-900 dark:text-white"
                            >
                              <option value="EN_REVISION">En revisión (hay que revisarlo)</option>
                              <option value="EN_REPARACION">En reparación (ya se está reparando)</option>
                              <option value="REPARADO">Reparado (listo para entregar a bodega)</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                              Observaciones (opcional)
                            </label>
                            <input
                              value={line.notes}
                              onChange={(e) => updateLine(inv.id, { notes: e.target.value })}
                              placeholder="Ej: entregado por…, accesorios, estado físico…"
                              maxLength={1000}
                              className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2.5 text-base text-gray-900 dark:text-white"
                            />
                          </div>
                        </div>

                        <label className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-300">
                          <input
                            type="checkbox"
                            checked={line.needsPart}
                            onChange={(e) =>
                              updateLine(inv.id, {
                                needsPart: e.target.checked,
                                partStatus: e.target.checked ? (line.partStatus === "COMPRADO" ? "COMPRADO" : "PENDIENTE") : "NO_REQUIERE",
                              })
                            }
                            className="h-4 w-4"
                          />
                          🧩 Necesita repuesto para repararse
                        </label>

                        {line.needsPart && (
                          <div className="grid gap-3 sm:grid-cols-2 rounded-lg border border-red-200 dark:border-red-800 bg-white/70 dark:bg-gray-900/30 p-3">
                            <div>
                              <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                                Repuesto a comprar *
                              </label>
                              <input
                                value={line.partName}
                                onChange={(e) => updateLine(inv.id, { partName: e.target.value })}
                                placeholder="Ej: fuente 24V, módulo LED, ventilador, potenciómetro…"
                                maxLength={200}
                                className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2.5 text-base text-gray-900 dark:text-white"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                                Estado del repuesto
                              </label>
                              <select
                                value={line.partStatus === "COMPRADO" ? "COMPRADO" : "PENDIENTE"}
                                onChange={(e) => updateLine(inv.id, { partStatus: e.target.value })}
                                className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2.5 text-base text-gray-900 dark:text-white"
                              >
                                <option value="PENDIENTE">Pendiente de comprar</option>
                                <option value="COMPRADO">Comprado / en camino</option>
                              </select>
                            </div>
                            <div className="sm:col-span-2">
                              <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                                Notas del repuesto (proveedor, costo, enlace, dónde conseguirlo)
                              </label>
                              <input
                                value={line.partNotes}
                                onChange={(e) => updateLine(inv.id, { partNotes: e.target.value })}
                                placeholder="Ej: proveedor X, Q150, pedir por encargo…"
                                maxLength={1000}
                                className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2.5 text-base text-gray-900 dark:text-white"
                              />
                            </div>
                          </div>
                        )}

                        <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white/70 dark:bg-gray-900/30 p-3">
                          <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                            Fotos del ítem (opcional)
                          </label>
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            onChange={(e) =>
                              addPhotos(e.target.files, (updater) =>
                                updateLine(inv.id, { photos: updater(line.photos) })
                              )
                            }
                            className="text-sm"
                          />
                          {line.photos.length > 0 && (
                            <div className="flex gap-2 mt-2 flex-wrap">
                              {line.photos.map((p, idx) => (
                                <div key={idx} className="relative">
                                  <img src={p} alt="ítem" className="w-16 h-16 object-cover rounded border" />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateLine(inv.id, { photos: line.photos.filter((_, i) => i !== idx) })
                                    }
                                    className="absolute -top-1 -right-1 bg-white rounded-full border p-0.5"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* 3. Entrega */}
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <span className="h-6 w-6 rounded-full bg-gray-900 dark:bg-gray-100 text-white dark:text-gray-900 text-xs font-bold flex items-center justify-center">3</span>
                <span className="text-sm font-semibold text-gray-800 dark:text-gray-200">Fecha de recepción, técnico y fotos</span>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Fecha de recepción en taller
                  </label>
                  <input
                    type="date"
                    value={receivedDate}
                    onChange={(e) => setReceivedDate(e.target.value)}
                    className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-3 text-base text-gray-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Técnico asignado</label>
                  <select
                    value={assignedToId || jose?.id || ""}
                    onChange={(e) => setAssignedToId(e.target.value)}
                    className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-3 text-base text-gray-900 dark:text-white"
                  >
                    <option value="">Sin asignar</option>
                    {users.map((u: any) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Fotos generales (opcional)</label>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={(e) => addPhotos(e.target.files, setIntakePhotos)}
                    className="text-sm"
                  />
                </div>
              </div>
              {intakePhotos.length > 0 && (
                <div className="flex gap-2 flex-wrap">
                  {intakePhotos.map((p, idx) => (
                    <div key={idx} className="relative">
                      <img src={p} alt="entrega" className="w-16 h-16 object-cover rounded border" />
                      <button
                        type="button"
                        onClick={() => setIntakePhotos((prev) => prev.filter((_, i) => i !== idx))}
                        className="absolute -top-1 -right-1 bg-white rounded-full border p-0.5"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <Button
              type="button"
              size="lg"
              className="w-full min-h-[56px] text-base font-semibold"
              onClick={submitIntake}
              isLoading={saving}
              disabled={cart.length === 0}
              leftIcon={<Wrench className="h-5 w-5" />}
            >
              {saving
                ? "Registrando…"
                : cart.length > 0
                  ? `Registrar ${cart.length} ítem(s) en taller y descontar inventario`
                  : "Registrar en taller y descontar inventario"}
            </Button>
            <p className="text-xs text-gray-500 dark:text-gray-400 text-center">
              Las unidades pasan de disponible a “en taller” (no disponibles para cuadros). Se guarda fecha de recepción, problema,
              diagnóstico, repuesto, fotos y observaciones en la bitácora con tu usuario.
            </p>
          </div>
        </Card>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <Card className="p-3">
          <p className="text-xs text-gray-500">Tickets abiertos</p>
          <p className="text-2xl font-bold">{openItems.length}</p>
        </Card>
        <Card className="p-3">
          <p className="text-xs text-gray-500">En revisión</p>
          <p className="text-2xl font-bold text-yellow-600">
            {openItems.filter((i: any) => i.status === "EN_REVISION" || i.status === "PENDIENTE").length}
          </p>
        </Card>
        <Card className="p-3">
          <p className="text-xs text-gray-500">En reparación</p>
          <p className="text-2xl font-bold text-orange-600">
            {openItems.filter((i: any) => i.status === "EN_REPARACION").length}
          </p>
        </Card>
        <Card className="p-3">
          <p className="text-xs text-gray-500">Reparados (listos)</p>
          <p className="text-2xl font-bold text-emerald-600">
            {openItems.filter((i: any) => i.status === "REPARADO").length}
          </p>
        </Card>
        <Card className="p-3">
          <p className="text-xs text-gray-500">Falta repuesto</p>
          <p className="text-2xl font-bold text-red-600">
            {openItems.filter((i: any) => i.needsPart && i.partStatus !== "COMPRADO").length}
          </p>
        </Card>
        <Card className="p-3">
          <p className="text-xs text-gray-500">Devueltos a bodega</p>
          <p className="text-2xl font-bold text-blue-600">
            {closedItems.filter((i: any) => i.status === "DEVUELTO_A_BODEGA").length}
          </p>
        </Card>
      </div>

      {/* En taller */}
      <section>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-3">
          <h2 className="font-semibold text-lg flex items-center gap-2">
            <Wrench className="w-5 h-5" /> En taller ({filteredOpen.length})
          </h2>
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                value={ticketSearch}
                onChange={(e) => setTicketSearch(e.target.value)}
                placeholder="Buscar ítem, falla, comentario…"
                className="w-full sm:w-64 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 pl-9 pr-3 py-2 text-sm text-gray-900 dark:text-white"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white"
            >
              <option value="TODOS">Todos los estados</option>
              <option value="REPUESTOS">🧩 Solo falta repuesto</option>
              <option value="EN_REVISION">En revisión</option>
              <option value="EN_REPARACION">En reparación</option>
              <option value="REPARADO">Reparado (listo)</option>
              <option value="NO_REPARADO">No reparado</option>
              <option value="POR_DESCARTAR">Por descartar</option>
            </select>
          </div>
        </div>
        <div className="grid gap-3">
          {filteredOpen.map((item: any) => renderTicket(item, true))}
          {filteredOpen.length === 0 && (
            <p className="text-center text-gray-400 py-8">
              {openItems.length === 0
                ? "No hay ítems en taller. Registra una entrada arriba cuando José reciba equipo."
                : "No hay tickets que coincidan con el filtro."}
            </p>
          )}
        </div>
      </section>

      {/* Historial */}
      <section>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-3">
          <h2 className="font-semibold text-lg flex items-center gap-2">
            <ClipboardList className="w-5 h-5" /> Historial: entregados a bodega y bajas ({filteredClosed.length})
          </h2>
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              value={closedSearch}
              onChange={(e) => setClosedSearch(e.target.value)}
              placeholder="Buscar en el historial…"
              className="w-full sm:w-64 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 pl-9 pr-3 py-2 text-sm text-gray-900 dark:text-white"
            />
          </div>
        </div>
        <div className="grid gap-3">
          {filteredClosed.map((item: any) => renderTicket(item, false))}
          {filteredClosed.length === 0 && (
            <p className="text-center text-gray-400 py-6">
              {closedItems.length === 0 ? "Aún no hay entregas ni bajas registradas." : "No hay registros que coincidan con la búsqueda."}
            </p>
          )}
        </div>
      </section>

      {/* Modal diagnóstico */}
      <Modal isOpen={!!editItem} onClose={() => setEditItem(null)} title="Diagnóstico y repuesto">
        <div className="space-y-3 p-1">
          <div className="rounded-lg bg-gray-50 border px-3 py-2 text-sm">
            <strong>{editItem?.itemName}</strong> · Cant: {editItem?.quantity}
            <p className="text-xs text-gray-500 mt-1">Problema reportado: {editItem?.issue}</p>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">¿Qué está malo? (diagnóstico)</label>
            <textarea
              value={diagnosticText}
              onChange={(e) => setDiagnosticText(e.target.value)}
              rows={3}
              className="w-full rounded-lg border px-3 py-2 text-sm"
              placeholder="Ej: no enciende, fuente quemada, conector roto, módulo con pixel dañado..."
            />
          </div>
          <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
            <input type="checkbox" checked={needsPart} onChange={(e) => setNeedsPart(e.target.checked)} />
            Necesita repuesto para repararse
          </label>
          {needsPart && (
            <>
              <Input
                label="Repuesto que se necesita"
                value={partName}
                onChange={(e) => setPartName(e.target.value)}
                placeholder="Ej: fuente de poder, módulo LED, cable, conector..."
              />
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Estado del repuesto</label>
                <select
                  value={partStatus}
                  onChange={(e) => setPartStatus(e.target.value)}
                  className="w-full rounded-lg border px-3 py-2 text-sm"
                >
                  <option value="PENDIENTE">Pendiente de comprar</option>
                  <option value="COMPRADO">Comprado / en camino</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Notas del repuesto</label>
                <textarea
                  value={partNotes}
                  onChange={(e) => setPartNotes(e.target.value)}
                  rows={2}
                  className="w-full rounded-lg border px-3 py-2 text-sm"
                  placeholder="Proveedor, costo, fecha de compra..."
                />
              </div>
            </>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setEditItem(null)}>Cancelar</Button>
            <Button onClick={saveDiagnostic} isLoading={saving}>Guardar</Button>
          </div>
        </div>
      </Modal>

      {/* Modal comentario / cambio de estado */}
      <Modal
        isOpen={!!commentModal}
        onClose={() => setCommentModal(null)}
        title={commentModal ? COMMENT_MODAL_CONFIG[commentModal.action].title : ""}
      >
        {commentModal && (
          <div className="space-y-3 p-1">
            <div className="rounded-lg bg-gray-50 border px-3 py-2 text-sm">
              <strong>{commentModal.item.itemName}</strong> · Cant: {commentModal.item.quantity}
              <p className="text-xs text-gray-500 mt-1">
                Estado actual: {STATUS_LABELS[commentModal.item.status] || commentModal.item.status} · Problema:{" "}
                {commentModal.item.issue}
              </p>
            </div>
            <p className="text-xs text-gray-600">{COMMENT_MODAL_CONFIG[commentModal.action].hint}</p>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Comentario {COMMENT_MODAL_CONFIG[commentModal.action].requireText ? "*" : "(opcional)"}
              </label>
              <textarea
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                rows={3}
                maxLength={1000}
                className="w-full rounded-lg border px-3 py-2 text-base"
                placeholder={COMMENT_MODAL_CONFIG[commentModal.action].placeholder}
                autoFocus
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setCommentModal(null)}>Cancelar</Button>
              <Button
                onClick={submitCommentAction}
                isLoading={saving}
                variant={commentModal.action === "DESCARTADO" ? "danger" : "primary"}
              >
                {COMMENT_MODAL_CONFIG[commentModal.action].button}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal devolución a bodega */}
      <Modal isOpen={!!returnItem} onClose={() => setReturnItem(null)} title="Entregar a bodega">
        <div className="space-y-3 p-1">
          <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-sm">
            <strong>{returnItem?.itemName}</strong> · En taller:{" "}
            {Math.max(0, (returnItem?.quantity || 0) - (returnItem?.returnedQty || 0))} u
            <p className="text-xs text-gray-600 mt-1">
              Las unidades entregadas pasan de “en taller” a disponible en bodega.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Cantidad a entregar"
              type="number"
              min="1"
              max={Math.max(1, (returnItem?.quantity || 0) - (returnItem?.returnedQty || 0))}
              value={returnQty}
              onChange={(e) => setReturnQty(e.target.value)}
            />
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Bodega destino</label>
              <select
                value={returnWarehouse}
                onChange={(e) => setReturnWarehouse(e.target.value)}
                className="w-full rounded-lg border px-3 py-2 text-sm"
              >
                {(warehouses.length ? warehouses.map((w: any) => w.name) : ["Bodega Cristo Rey", "Casa Nómada"]).map(
                  (name: string) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  )
                )}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Ítem de inventario a afectar</label>
            <select
              value={returnInventoryId}
              onChange={(e) => setReturnInventoryId(e.target.value)}
              className="w-full rounded-lg border px-3 py-2 text-sm"
            >
              <option value="">— Sin vincular (solo cerrar el ticket) —</option>
              {inventory.map((inv: any) => (
                <option key={inv.id} value={inv.id}>
                  {inv.name} · {inv.section || "—"} · disp. {inv.quantity} · taller {inv.repairQty || 0}
                </option>
              ))}
            </select>
            {!returnItem?.inventoryItemId && (
              <p className="text-[11px] text-amber-700 mt-1">
                Este ticket no tiene inventario vinculado. Elegí el ítem para mover las unidades a disponible.
              </p>
            )}
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Comentario de entrega (opcional)</label>
            <textarea
              value={returnNotes}
              onChange={(e) => setReturnNotes(e.target.value)}
              rows={2}
              className="w-full rounded-lg border px-3 py-2 text-sm"
              placeholder="Qué se reparó, pruebas realizadas, estado en que se entrega…"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Fotos de entrega (opcional)</label>
            <input type="file" accept="image/*" multiple onChange={(e) => addPhotos(e.target.files, setReceptionPhotos)} className="text-sm" />
            {receptionPhotos.length > 0 && (
              <div className="flex gap-2 mt-2 flex-wrap">
                {receptionPhotos.map((p, idx) => (
                  <div key={idx} className="relative">
                    <img src={p} alt="recepción" className="w-16 h-16 object-cover rounded border" />
                    <button
                      type="button"
                      onClick={() => setReceptionPhotos((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute -top-1 -right-1 bg-white rounded-full border p-0.5"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setReturnItem(null)}>Cancelar</Button>
            <Button onClick={confirmReturn} isLoading={saving}>
              <PackageCheck className="w-4 h-4 mr-1" /> Entregar a bodega
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal reporte PDF */}
      <Modal isOpen={showReport} onClose={() => setShowReport(false)} title="Reporte PDF de taller">
        <div className="space-y-4 p-1">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Estado de los tickets</label>
            <select
              value={reportStatusFilter}
              onChange={(e) => setReportStatusFilter(e.target.value)}
              className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-3 text-base text-gray-900 dark:text-white"
            >
              <option value="TODOS">Todos (abiertos y cerrados)</option>
              <option value="ABIERTOS">Solo abiertos (en taller)</option>
              <option value="CERRADOS">Solo cerrados (bodega / baja)</option>
              <option value="REPUESTOS">🧩 Solo repuestos por comprar (lista de compras)</option>
            </select>
          </div>
          <div className="rounded-xl border border-gray-200 dark:border-gray-700 p-3 space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Por mes</p>
            <div className="flex flex-wrap items-end gap-2">
              <div className="flex-1 min-w-[140px]">
                <Input
                  label="Mes"
                  type="month"
                  value={reportMonth}
                  onChange={(e) => setReportMonth(e.target.value)}
                  className="h-11 text-base"
                />
              </div>
              <Button
                variant="outline"
                onClick={() => downloadReport("month")}
                isLoading={downloadingReport === "month"}
                disabled={!!downloadingReport}
                leftIcon={<FileDown className="h-4 w-4" />}
              >
                PDF del mes
              </Button>
            </div>
          </div>
          <div className="rounded-xl border border-gray-200 dark:border-gray-700 p-3 space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Por fechas de entrega a taller</p>
            <div className="grid grid-cols-2 gap-2">
              <Input
                label="Desde"
                type="date"
                value={reportFrom}
                onChange={(e) => setReportFrom(e.target.value)}
                className="h-11 text-base"
              />
              <Input
                label="Hasta"
                type="date"
                value={reportTo}
                onChange={(e) => setReportTo(e.target.value)}
                className="h-11 text-base"
              />
            </div>
            <Button
              variant="outline"
              className="w-full"
              onClick={() => downloadReport("range")}
              isLoading={downloadingReport === "range"}
              disabled={!!downloadingReport}
              leftIcon={<FileDown className="h-4 w-4" />}
            >
              {reportFrom || reportTo ? "PDF por fechas" : "PDF de todo el período"}
            </Button>
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            El PDF incluye estado, problema, diagnóstico, repuesto, inventario actual y la bitácora completa de cada ticket.
          </p>
          <div className="flex justify-end">
            <Button variant="ghost" onClick={() => setShowReport(false)}>Cerrar</Button>
          </div>
        </div>
      </Modal>

      {/* Modal formulario legacy */}
      <Modal isOpen={showFormInfo} onClose={() => setShowFormInfo(false)} title="Formulario Google (antiguo)">
        <div className="space-y-3 text-sm">
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            Este es el formulario anterior basado en Google Apps Script / hoja de cálculo. Lo recomendado ahora es usar el
            formulario de arriba en esta pantalla, que actualiza el inventario del sistema directamente.
          </div>
          <div className="rounded-lg bg-gray-50 border p-3 space-y-2">
            <div>
              <p className="text-[11px] uppercase tracking-wide text-gray-400">URL del sistema</p>
              <code className="block text-xs break-all">{formInfo?.endpoint || "Cargando..."}</code>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wide text-gray-400">Formulario en el celular</p>
              <code className="block text-xs break-all">{formInfo?.webAppUrl || "..."}</code>
              {formInfo?.webAppUrl && (
                <button
                  onClick={() => window.open(formInfo.webAppUrl, "_blank")}
                  className="text-xs text-blue-600 hover:underline"
                >
                  Abrir formulario
                </button>
              )}
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wide text-gray-400">Clave del formulario</p>
              <div className="flex items-center gap-2">
                <code className="block text-xs">{formInfo?.key || "..."}</code>
                {formInfo?.key && (
                  <button
                    onClick={() => navigator.clipboard.writeText(formInfo.key).then(() => toast.success("Clave copiada"))}
                    className="text-xs text-blue-600 hover:underline"
                  >
                    Copiar
                  </button>
                )}
              </div>
            </div>
          </div>
          <p className="text-[11px] text-gray-500">
            Proyecto Apps Script: <code>1nr5mS4MRw1pGqVFHPMe1xKpUHtLnIyJw1LfJPX6Xt5La9FM6fz5drIoS</code>
          </p>
          <div className="flex justify-end">
            <Button onClick={() => setShowFormInfo(false)}>Cerrar</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
