"use client";

import { useState, useEffect, useCallback } from "react";
import { Package, Plus, Search, Check, Camera, Trash2, ClipboardList, ArrowRightLeft, PackageCheck, RefreshCw } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/contexts/AuthContext";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";

const CATEGORIES = ["AUDIO", "ILUMINACION", "INSTRUMENTO", "CABLEADO", "MOBILIARIO", "HERRAMIENTA", "OTRO"];
const CATEGORY_LABELS: Record<string, string> = {
  AUDIO: "Audio", ILUMINACION: "Iluminación", INSTRUMENTO: "Instrumento",
  CABLEADO: "Cableado", MOBILIARIO: "Mobiliario", HERRAMIENTA: "Herramienta", OTRO: "Otro",
};

const STATUS_LABELS: Record<string, string> = {
  BORRADOR: "Borrador", PREPARANDO: "Preparando", LISTO: "Listo",
  EN_EVENTO: "En evento", DEVUELTO: "Devuelto", POR_RECIBIR: "Por recibir",
};

function weekRangeOf(dateStr: string) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay() || 7;
  const from = new Date(dt.getTime() - (day - 1) * 86400000).toISOString().slice(0, 10);
  const to = new Date(dt.getTime() + (7 - day) * 86400000).toISOString().slice(0, 10);
  return { from, to };
}

function reportDateLabel(dateStr: string) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("es-GT", {
    timeZone: "UTC", weekday: "short", day: "2-digit", month: "short", year: "numeric",
  });
}

function addDays(dateStr: string, days: number) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) + days * 86400000).toISOString().slice(0, 10);
}

function weekLabelOf(start: string) {
  const end = addDays(start, 6);
  const fmt = (s: string) => {
    const [y, m, d] = s.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("es-GT", {
      timeZone: "UTC", day: "2-digit", month: "short",
    });
  };
  const [y] = start.split("-");
  return `${fmt(start)} – ${fmt(end)} ${y}`;
}

// Nombre visible del cuadro: el cliente o el nombre del evento, sin el número
// interno de la orden.
function orderDisplayName(o: any) {
  const name = String(o?.eventName || "").trim();
  const afterDash = name.split(/\s+[—–]\s+/).pop()?.trim();
  return (String(o?.clientName || "").trim() || afterDash || name || "Cuadro").trim();
}

// Semana ISO (lunes a domingo) para el selector nativo.
function isoWeekValue(dateStr: string) {
  const d = new Date(dateStr + "T00:00:00Z");
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const first = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round((d.getTime() - first.getTime()) / 86400000 / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

function mondayFromIsoWeek(value: string) {
  const [y, w] = value.split("-W").map(Number);
  const jan4 = new Date(Date.UTC(y, 0, 4));
  const day = (jan4.getUTCDay() + 6) % 7;
  const monday = new Date(jan4.getTime() - day * 86400000 + (w - 1) * 7 * 86400000);
  return monday.toISOString().slice(0, 10);
}

export default function PedidosPage() {
  const { user, token } = useAuth();
  const [orders, setOrders] = useState<any[]>([]);
  const [reportDate, setReportDate] = useState(() => new Date().toLocaleDateString("en-CA", { timeZone: "America/Guatemala" }));
  const [weekStart, setWeekStart] = useState(() =>
    weekRangeOf(new Date().toLocaleDateString("en-CA", { timeZone: "America/Guatemala" })).from
  );
  const [singleReportId, setSingleReportId] = useState("");
  const reportDateOptions = (() => {
    const map = new Map<string, { date: string; count: number }>();
    for (const o of orders) {
      if (!o.eventDate) continue;
      const d = new Date(o.eventDate).toLocaleDateString("en-CA", { timeZone: "America/Guatemala" });
      const rec = map.get(d) || { date: d, count: 0 };
      rec.count++;
      map.set(d, rec);
    }
    return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
  })();
  const [templates, setTemplates] = useState<any[]>([]);
  const [inventory, setInventory] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [selectedOrder, setSelectedOrder] = useState<any | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  // Si la fecha actual no tiene cuadros, usar la primera fecha con cuadros.
  useEffect(() => {
    if (reportDateOptions.length === 0) return;
    if (!reportDateOptions.some((o) => o.date === reportDate)) {
      setReportDate(reportDateOptions[0].date);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders]);

  // Cuadro por defecto para el reporte individual.
  useEffect(() => {
    if (orders.length === 0) return;
    if (!orders.some((o) => o.id === singleReportId)) setSingleReportId(orders[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders]);

  // Create form
  const [eventName, setEventName] = useState("");
  const [clientName, setClientName] = useState("");
  const [eventLocation, setEventLocation] = useState("");
  const [guestCount, setGuestCount] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [eventEndDate, setEventEndDate] = useState("");
  const [contractNotes, setContractNotes] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("AUDIO");
  const [selectedItems, setSelectedItems] = useState<any[]>([]);
  const [creating, setCreating] = useState(false);
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const [tab, setTab] = useState<"cuadros" | "plantillas">("cuadros");
  const [showUpload, setShowUpload] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [showBulk, setShowBulk] = useState(false);
  const [bulkFile, setBulkFile] = useState<File | null>(null);
  const [bulkPreview, setBulkPreview] = useState<any | null>(null);
  const [bulkLoading, setBulkLoading] = useState(false);
  const [bulkFrom, setBulkFrom] = useState("");
  const [bulkTo, setBulkTo] = useState("");
  const [bulkReplace, setBulkReplace] = useState(true);
  const [bulkSource, setBulkSource] = useState<"file" | "google">("file");
  const [syncing, setSyncing] = useState(false);
  const [uploadItems, setUploadItems] = useState<any[] | null>(null);
  const [uploadDiscrepancies, setUploadDiscrepancies] = useState<any[]>([]);
  const [uploadEvent, setUploadEvent] = useState({ eventName: "", clientName: "", eventLocation: "", eventDate: "" });
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareSource, setCompareSource] = useState("auto");
  const [compareTarget, setCompareTarget] = useState("auto");
  const [compareData, setCompareData] = useState<any | null>(null);
  const [showCompare, setShowCompare] = useState(false);
  const [compareLoading, setCompareLoading] = useState(false);
  const [sheetLoading, setSheetLoading] = useState(false);
  const [newSheetLoading, setNewSheetLoading] = useState(false);
  const [compactSheetLoading, setCompactSheetLoading] = useState(false);
  const [purchasesLoading, setPurchasesLoading] = useState(false);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [compactPdfLoading, setCompactPdfLoading] = useState(false);

  const fetchData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const [oRes, tRes, iRes] = await Promise.all([
        fetch("/api/orders", { headers: { Authorization: `Bearer ${token}` } }),
        fetch("/api/templates", { headers: { Authorization: `Bearer ${token}` } }),
        fetch("/api/inventory", { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      const oJson = await oRes.json();
      const tJson = await tRes.json();
      const iJson = await iRes.json();
      if (oJson.success) setOrders(oJson.data);
      if (tJson.success) setTemplates(tJson.data);
      if (iJson.success) setInventory(iJson.data);
    } catch {
      toast.error("Error al cargar");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => { fetchData(); }, [fetchData]);

  async function createOrder() {
    if (!eventName.trim()) return toast.error("Nombre del evento requerido");
    if (selectedItems.length === 0) return toast.error("Añade al menos un item");
    setCreating(true);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          eventName, items: selectedItems,
          clientName, eventLocation, guestCount, eventDate, eventEndDate, contractNotes,
        }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(`Cuadro #${json.data.orderNumber} creado`);
        setShowCreate(false);
        setEventName("");
        setClientName("");
        setEventLocation("");
        setGuestCount("");
        setEventDate("");
        setEventEndDate("");
        setContractNotes("");
        setSelectedItems([]);
        fetchData();
      } else toast.error(json.error || "Error");
    } catch {
      toast.error("Error al crear");
    } finally {
      setCreating(false);
    }
  }

  async function saveTemplate() {
    if (selectedItems.length === 0) return toast.error("Añade items al cuadro primero");
    const name = prompt("Nombre del cuadro (ej: Boda completa, Montaje sonido, Bautizo):");
    if (!name) return;
    try {
      const res = await fetch("/api/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name, items: selectedItems }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success("Cuadro guardado");
        fetchData();
      } else toast.error(json.error || "Error");
    } catch {
      toast.error("Error al guardar cuadro");
    }
  }

  function loadTemplate(templateId: string) {
    if (!templateId) return;
    const t = templates.find((x) => x.id === templateId);
    if (!t) return;
    const items = (t.items || []).map((it: any) => ({
      name: it.name,
      category: it.category,
      quantity: it.quantity || 1,
      inventoryItemId: it.inventoryItemId || null,
    }));
    setSelectedItems(items);
    toast.success(`Cuadro "${t.name}" cargado`);
  }

  async function downloadReport(path: string, filename: string) {
    try {
      toast.loading("Generando reporte…", { id: "rep" });
      const res = await fetch(path, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) {
        let msg = "Error al generar el reporte";
        try { const j = await res.json(); msg = j.error || msg; } catch { /* sin JSON */ }
        toast.error(msg, { id: "rep" });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success("Reporte descargado", { id: "rep" });
    } catch {
      toast.error("Error al descargar", { id: "rep" });
    }
  }

  function comparePayload(idsArg?: string[]) {
    const ids = idsArg && idsArg.length > 0 ? idsArg : compareIds;
    const source = compareSource === "auto" || ids.includes(compareSource) ? compareSource : "auto";
    const target = compareTarget === "auto" || compareTarget === "largest" || ids.includes(compareTarget) ? compareTarget : "auto";
    return {
      ids,
      ...(source !== "auto" ? { sourceId: source } : {}),
      ...(target === "largest" ? { targetMode: "largest" } : target !== "auto" ? { targetId: target } : {}),
    };
  }

  async function openCompare(idsArg?: string[]) {
    const ids = idsArg && idsArg.length > 0 ? idsArg : compareIds;
    if (ids.length < 1) return toast.error("Seleccioná al menos 1 cuadro");
    setCompareLoading(true);
    try {
      const res = await fetch("/api/orders/compare", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(comparePayload(ids)) });
      const json = await res.json();
      if (json.success) {
        setCompareIds(ids);
        setCompareData(json.data);
        setShowCompare(true);
      }
      else toast.error(json.error || "Error");
    } catch {
      toast.error("Error al comparar");
    } finally {
      setCompareLoading(false);
    }
  }

  async function evaluateSingle() {
    if (!singleReportId) return toast.error("Elegí un cuadro");
    await openCompare([singleReportId]);
  }

  async function purchasesSingle() {
    if (!singleReportId) return toast.error("Elegí un cuadro");
    setPurchasesLoading(true);
    try {
      const res = await fetch("/api/orders/compare/purchases-sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ids: [singleReportId] }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(`Compras / renta de este cuadro actualizado (${json.data.tabName || "hoja"})`);
        if (json.data.url) window.open(json.data.url, "_blank");
      } else toast.error(json.error || "Error al crear compras");
    } catch {
      toast.error("Error al crear compras");
    } finally {
      setPurchasesLoading(false);
    }
  }

  async function downloadCompare() {
    if (compareIds.length < 1) return;
    try {
      const res = await fetch("/api/orders/compare/report", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(comparePayload()) });
      if (!res.ok) { toast.error("Error al generar el Excel"); return; }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `comparativa-${compareData?.source?.orderNumber || ""}-${compareData?.target?.orderNumber || ""}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Error al descargar");
    }
  }

  async function openSheets() {
    if (compareIds.length < 1) return;
    // Abrir la pestaña en el clic (antes del await) evita el bloqueo de pop-ups.
    const win = window.open("", "_blank");
    setSheetLoading(true);
    try {
      const res = await fetch("/api/orders/compare/sheet", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(comparePayload()) });
      const json = await res.json();
      if (json.success && json.data?.url) {
        toast.success("Reporte creado en Google Sheets");
        if (win) win.location.href = json.data.url;
        else toast.error("La hoja se actualizó, pero el navegador bloqueó la ventana. Permití ventanas emergentes.");
      } else {
        win?.close();
        toast.error(json.error || "Error al crear el Sheet");
      }
    } catch {
      win?.close();
      toast.error("Error al crear el Sheet");
    } finally {
      setSheetLoading(false);
    }
  }

  async function openNewSheet() {
    if (compareIds.length < 1) return;
    const win = window.open("", "_blank");
    setNewSheetLoading(true);
    try {
      const res = await fetch("/api/orders/compare/sheet/new", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(comparePayload()),
      });
      const json = await res.json();
      if (json.success && json.data?.url) {
        toast.success(`Hoja creada: ${json.data.tabName || "Trasiego"}`);
        if (win) win.location.href = json.data.url;
        else toast.error("La hoja se creó, pero el navegador bloqueó la ventana. Permití ventanas emergentes.");
      } else {
        win?.close();
        toast.error(json.error || "Error al crear la hoja");
      }
    } catch {
      win?.close();
      toast.error("Error al crear la hoja");
    } finally {
      setNewSheetLoading(false);
    }
  }

  async function openCompactSheet() {
    if (compareIds.length < 1) return;
    const win = window.open("", "_blank");
    setCompactSheetLoading(true);
    try {
      const res = await fetch("/api/orders/compare/sheet/compact", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(comparePayload()),
      });
      const json = await res.json();
      if (json.success && json.data?.url) {
        toast.success(`Hoja compacta actualizada: ${json.data.tabName || "Compacto"}`);
        if (win) win.location.href = json.data.url;
        else toast.error("La hoja se creó, pero el navegador bloqueó la ventana. Permití ventanas emergentes.");
      } else {
        win?.close();
        toast.error(json.error || "Error al crear la hoja compacta");
      }
    } catch {
      win?.close();
      toast.error("Error al crear la hoja compacta");
    } finally {
      setCompactSheetLoading(false);
    }
  }

  async function openPurchasesSheets() {
    if (compareIds.length < 1) return;
    const win = window.open("", "_blank");
    setPurchasesLoading(true);
    try {
      const res = await fetch("/api/orders/compare/purchases-sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(comparePayload()),
      });
      const json = await res.json();
      if (json.success && json.data?.url) {
        toast.success(`Compras / renta actualizado (${json.data.tabName || "hoja"})`);
        if (win) win.location.href = json.data.url;
        else toast.error("La hoja se actualizó, pero el navegador bloqueó la ventana. Permití ventanas emergentes.");
      } else {
        win?.close();
        toast.error(json.error || "Error al crear compras");
      }
    } catch {
      win?.close();
      toast.error("Error al crear compras");
    } finally {
      setPurchasesLoading(false);
    }
  }

  async function downloadComparePdf() {
    if (compareIds.length < 1) return;
    setPdfLoading(true);
    try {
      const res = await fetch("/api/orders/compare/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(comparePayload()),
      });
      if (!res.ok) { toast.error("Error al generar el PDF"); return; }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = compareData?.mode === "multi" ? `trasiego-${compareIds.length}-cuadros.pdf` : `trasiego-${compareData?.source?.orderNumber || ""}-${compareData?.target?.orderNumber || ""}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Error al generar el PDF");
    } finally {
      setPdfLoading(false);
    }
  }

  async function downloadCompactPdf() {
    if (compareIds.length < 1) return;
    setCompactPdfLoading(true);
    try {
      const res = await fetch("/api/orders/compare/pdf-compact", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(comparePayload()),
      });
      if (!res.ok) { toast.error("Error al generar el PDF compacto"); return; }
      const disposition = res.headers.get("content-disposition") || "";
      const utf8 = disposition.match(/filename\*=UTF-8''([^;]+)/i);
      const plain = disposition.match(/filename="?([^";]+)"?/i);
      const filename = utf8 ? decodeURIComponent(utf8[1]) : plain ? plain[1] : "trasiego.pdf";
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Error al generar el PDF compacto");
    } finally {
      setCompactPdfLoading(false);
    }
  }

  async function previewBulk(file: File) {
    setBulkLoading(true);
    setBulkPreview(null);
    setBulkFile(null);
    setBulkSource("file");
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("mode", "preview");
      fd.append("replace", bulkReplace ? "1" : "0");
      if (bulkFrom) fd.append("from", bulkFrom);
      if (bulkTo) fd.append("to", bulkTo);
      const res = await fetch("/api/orders/import-sheets", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: fd });
      const json = await res.json();
      if (json.success) {
        setBulkPreview(json.data);
        setBulkFile(file);
      } else toast.error(json.error || "Error");
    } catch {
      toast.error("Error al leer el Excel");
    } finally {
      setBulkLoading(false);
    }
  }

  async function previewBulkGoogle() {
    setBulkLoading(true);
    setBulkPreview(null);
    setBulkFile(null);
    setBulkSource("google");
    try {
      const res = await fetch("/api/orders/import-sheets", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ source: "google", mode: "preview", replace: bulkReplace, from: bulkFrom || undefined, to: bulkTo || undefined }),
      });
      const json = await res.json();
      if (json.success) setBulkPreview(json.data);
      else toast.error(json.error || "Error");
    } catch {
      toast.error("Error al leer Google Sheets");
    } finally {
      setBulkLoading(false);
    }
  }

  async function syncCuadros() {
    if (syncing) return;
    setSyncing(true);
    // El botón rápido respeta el alcance actual: desde el cuadro más antiguo
    // cargado. Así no vuelve a traer eventos viejos que ya se quitaron.
    const earliest = orders
      .map((o) =>
        o.eventDate
          ? new Date(o.eventDate).toLocaleDateString("en-CA", { timeZone: "America/Guatemala" })
          : ""
      )
      .filter(Boolean)
      .sort()[0];
    const scope = earliest ? { from: earliest } : {};
    try {
      const preview = await fetch("/api/orders/import-sheets", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ source: "google", mode: "preview", replace: true, ...scope }),
      });
      const pj = await preview.json();
      if (!pj.success) {
        toast.error(pj.error || "Error al leer Google Sheets");
        return;
      }
      const res = await fetch("/api/orders/import-sheets", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ source: "google", mode: "apply", replace: true, ...scope }),
      });
      const json = await res.json();
      if (!json.success) {
        toast.error(json.error || "Error al sincronizar cuadros");
        return;
      }
      const d = json.data;
      toast.success(
        `${d.created} nuevos, ${d.updated} actualizados, ${d.deleted} eliminados` +
          `${d.skipped ? `, ${d.skipped} omitidos` : ""}` +
          `${json.data.unmatched?.length ? ` · ${json.data.unmatched.length} sin coincidencia` : ""}`
      );
      fetchData();
    } catch {
      toast.error("Error al sincronizar cuadros");
    } finally {
      setSyncing(false);
    }
  }

  async function applyBulk() {
    if (bulkSource === "google") {
      if (!bulkPreview) return;
      setBulkLoading(true);
      try {
        const res = await fetch("/api/orders/import-sheets", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ source: "google", mode: "apply", replace: bulkReplace, from: bulkFrom || undefined, to: bulkTo || undefined }),
        });
        const json = await res.json();
        if (json.success) {
          const d = json.data;
          toast.success(`${d.created} nuevos, ${d.updated} actualizados, ${d.deleted} eliminados${d.skipped ? `, ${d.skipped} omitidos` : ""}${json.data.unmatched?.length ? ` · ${json.data.unmatched.length} sin coincidencia` : ""}`);
          setShowBulk(false);
          setBulkPreview(null);
          setBulkSource("file");
          fetchData();
        } else toast.error(json.error || "Error");
      } catch {
        toast.error("Error al sincronizar cuadros");
      } finally {
        setBulkLoading(false);
      }
      return;
    }
    if (!bulkFile) return;
    setBulkLoading(true);
    try {
      const fd = new FormData();
      fd.append("file", bulkFile);
      fd.append("mode", "apply");
      fd.append("replace", bulkReplace ? "1" : "0");
      if (bulkFrom) fd.append("from", bulkFrom);
      if (bulkTo) fd.append("to", bulkTo);
      const res = await fetch("/api/orders/import-sheets", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: fd });
      const json = await res.json();
      if (json.success) {
        const d = json.data;
        toast.success(`${d.created} nuevos, ${d.updated} actualizados, ${d.deleted} eliminados${d.skipped ? `, ${d.skipped} omitidos` : ""}${json.data.unmatched?.length ? ` · ${json.data.unmatched.length} sin coincidencia` : ""}`);
        setShowBulk(false);
        setBulkPreview(null);
        setBulkFile(null);
        fetchData();
      } else toast.error(json.error || "Error");
    } catch {
      toast.error("Error al importar cuadros");
    } finally {
      setBulkLoading(false);
    }
  }

  async function doUpload(file: File) {
    setUploading(true);
    setUploadItems(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/orders/import", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: fd });
      const json = await res.json();
      if (json.success) {
        setUploadItems(json.data.items);
        setUploadDiscrepancies(json.data.discrepancies);
        toast.success(`${json.data.total} ítems detectados (${json.data.discrepancies.length} con discrepancia)`);
      } else toast.error(json.error || "Error");
    } catch {
      toast.error("Error al subir el cuadro");
    } finally {
      setUploading(false);
    }
  }

  async function createFromUpload() {
    if (!uploadEvent.eventName.trim()) return toast.error("Nombre del evento requerido");
    if (!uploadItems || uploadItems.length === 0) return toast.error("Sin ítems para cargar");
    setCreating(true);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          eventName: uploadEvent.eventName,
          clientName: uploadEvent.clientName,
          eventLocation: uploadEvent.eventLocation,
          eventDate: uploadEvent.eventDate,
          items: uploadItems.map((i) => ({ name: i.matchedName || i.name, quantity: i.quantity, inventoryItemId: i.inventoryItemId, category: "OTRO" })),
        }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(`Cuadro #${json.data.orderNumber} creado desde archivo`);
        setShowUpload(false);
        setUploadItems(null);
        setUploadDiscrepancies([]);
        setUploadEvent({ eventName: "", clientName: "", eventLocation: "", eventDate: "" });
        fetchData();
      } else toast.error(json.error || "Error");
    } catch {
      toast.error("Error al crear");
    } finally {
      setCreating(false);
    }
  }

  async function deleteTemplate(id: string) {
    if (!confirm("¿Eliminar esta plantilla?")) return;
    await fetch(`/api/templates/${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
    fetchData();
  }

  async function deleteOrder(id: string, orderNumber: number) {
    if (!confirm(`¿Eliminar el cuadro #${orderNumber}? Esta acción no se puede deshacer.`)) return;
    const res = await fetch(`/api/orders/${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
    const json = await res.json().catch(() => ({ success: false }));
    if (json.success) { toast.success("Cuadro eliminado"); fetchData(); }
    else toast.error(json.error || "Error al eliminar");
  }

  function useTemplate(t: any) {
    setSelectedItems((t.items || []).map((it: any) => ({ name: it.name, category: it.category, quantity: it.quantity || 1, inventoryItemId: it.inventoryItemId || null })));
    setShowCreate(true);
  }

  async function uploadTemplate(file: File) {
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/orders/import", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: fd });
      const json = await res.json();
      if (!json.success) return toast.error(json.error || "Error");
      const name = prompt(`Nombre de la plantilla (${json.data.total} ítems detectados):`);
      if (!name) return;
      const tItems = json.data.items.map((i: any) => ({ name: i.matchedName || i.name, quantity: i.quantity, category: "OTRO", inventoryItemId: i.inventoryItemId }));
      const t = await fetch("/api/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name, items: tItems }),
      });
      const tj = await t.json();
      if (tj.success) { toast.success("Plantilla guardada"); fetchData(); }
      else toast.error(tj.error || "Error");
    } catch {
      toast.error("Error al subir la plantilla");
    }
  }

  const filteredOrders = orders.filter((o) =>
    !search || String(o.orderNumber).includes(search) || o.eventName.toLowerCase().includes(search.toLowerCase())
  );

  const sortedOrders = [...filteredOrders].sort((a, b) => {
    const da = a.eventDate ? new Date(a.eventDate).getTime() : Number.POSITIVE_INFINITY;
    const db = b.eventDate ? new Date(b.eventDate).getTime() : Number.POSITIVE_INFINITY;
    return da - db || (a.orderNumber || 0) - (b.orderNumber || 0);
  });
  const weekEnd = addDays(weekStart, 6);
  const weekOrders = sortedOrders.filter((o) => {
    if (!o.eventDate) return false;
    const d = new Date(o.eventDate).toLocaleDateString("en-CA", { timeZone: "America/Guatemala" });
    return d >= weekStart && d <= weekEnd;
  });
  const dayGroups: { key: string; label: string; orders: typeof sortedOrders }[] = [];
  const groupIndex = new Map<string, number>();
  for (const o of weekOrders) {
    const key = o.eventDate ? new Date(o.eventDate).toISOString().slice(0, 10) : "sin-fecha";
    let idx = groupIndex.get(key);
    if (idx === undefined) {
      const raw = o.eventDate
        ? new Date(o.eventDate).toLocaleDateString("es-GT", {
            timeZone: "America/Guatemala",
            weekday: "long",
            day: "2-digit",
            month: "long",
            year: "numeric",
          })
        : "Sin fecha";
      idx = dayGroups.length;
      dayGroups.push({
        key,
        label: raw.charAt(0).toUpperCase() + raw.slice(1),
        orders: [],
      });
      groupIndex.set(key, idx);
    }
    dayGroups[idx].orders.push(o);
  }

  const compareSourceValue =
    compareSource === "auto" || compareIds.includes(compareSource) ? compareSource : "auto";
  const compareTargetValue =
    compareTarget === "auto" || compareTarget === "largest" || compareIds.includes(compareTarget)
      ? compareTarget
      : "auto";
  const compareDirectionInvalid =
    compareSourceValue !== "auto" &&
    compareTargetValue !== "auto" &&
    compareTargetValue !== "largest" &&
    compareSourceValue === compareTargetValue;
  const selectedDaysLabel = Array.from(
    new Set(
      compareIds.flatMap((id) => {
        const o = orders.find((x) => x.id === id);
        if (!o?.eventDate) return ["sin fecha"];
        const d = new Date(o.eventDate);
        return isNaN(d.getTime())
          ? ["sin fecha"]
          : [d.toLocaleDateString("es-GT", { timeZone: "America/Guatemala", day: "2-digit", month: "2-digit" })];
      })
    )
  ).join(", ");

  if (loading) return <div className="p-8 text-center text-gray-500">Cargando...</div>;

  const singleOrder = orders.find((o) => o.id === singleReportId) || null;

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Package className="w-6 h-6" /> Cuadros de Evento
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          {reportDateOptions.length > 0 ? (
            <select
              value={reportDateOptions.some((o) => o.date === reportDate) ? reportDate : reportDateOptions[0].date}
              onChange={(e) => setReportDate(e.target.value)}
              className="rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-2 text-sm text-gray-900 dark:text-white"
              title="Fecha del reporte (solo fechas con cuadros)"
            >
              {reportDateOptions.map((o) => (
                <option key={o.date} value={o.date}>
                  {reportDateLabel(o.date)} · {o.count} evento(s)
                </option>
              ))}
            </select>
          ) : (
            <input
              type="date"
              value={reportDate}
              onChange={(e) => setReportDate(e.target.value)}
              className="rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-2 text-sm text-gray-900 dark:text-white"
              title="Fecha del reporte"
            />
          )}
          <Button variant="outline" size="sm" onClick={() => downloadReport(`/api/orders/report?format=xlsx&date=${reportDate}&t=${Date.now()}`, `cuadros-${reportDate}.xlsx`)}>
            📊 Día
          </Button>
          <Button variant="outline" size="sm" onClick={() => downloadReport(`/api/orders/report?format=pdf&date=${reportDate}&t=${Date.now()}`, `cuadros-${reportDate}.pdf`)}>
            📄 Día
          </Button>
          <Button variant="outline" size="sm" onClick={() => { const w = weekRangeOf(reportDate); return downloadReport(`/api/orders/report?format=xlsx&from=${w.from}&to=${w.to}&t=${Date.now()}`, `cuadros-semana-${w.from}.xlsx`); }}>
            📊 Semana
          </Button>
          <Button variant="outline" size="sm" onClick={() => { const w = weekRangeOf(reportDate); return downloadReport(`/api/orders/report?format=pdf&from=${w.from}&to=${w.to}&t=${Date.now()}`, `cuadros-semana-${w.from}.pdf`); }}>
            📄 Semana
          </Button>
          <Button variant="ghost" size="sm" onClick={() => downloadReport(`/api/orders/report?format=xlsx&t=${Date.now()}`, "reporte-general-cuadros.xlsx")}>
            📊 Todo
          </Button>
          <Button variant="outline" onClick={() => downloadReport("/api/orders/template", "plantilla-cuadros.xlsx")}>
            ⬇️ Plantilla Excel
          </Button>
          <Button
            variant="outline"
            onClick={syncCuadros}
            isLoading={syncing}
            disabled={syncing}
            title="Actualiza desde la fecha del cuadro más antiguo cargado"
          >
            <RefreshCw className="w-4 h-4 mr-1" /> Actualizar cuadros
          </Button>
          <Button variant="outline" onClick={() => setShowBulk(true)}>
            ⬆️ Importar / Sincronizar cuadros
          </Button>
          <Button variant="outline" onClick={() => setShowUpload(true)}>
            ⬆️ Subir cuadro
          </Button>
          <Button onClick={() => setShowCreate(true)}>
            <Plus className="w-4 h-4 mr-1" /> Nuevo Cuadro
          </Button>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-800 dark:bg-emerald-900/20">
        <span className="text-sm font-medium text-emerald-900 dark:text-emerald-100">Reporte de un solo cuadro:</span>
        <select
          value={singleReportId}
          onChange={(e) => setSingleReportId(e.target.value)}
          className="min-w-[240px] rounded-lg border border-emerald-300 bg-white px-2 py-1.5 text-xs text-gray-900 dark:border-emerald-700 dark:bg-gray-800 dark:text-white"
        >
          <option value="">Elegí un cuadro</option>
          {orders.map((o) => (
            <option key={o.id} value={o.id}>
              {orderDisplayName(o)}{o.eventDate ? ` · ${new Date(o.eventDate).toLocaleDateString("es-GT", { timeZone: "America/Guatemala", day: "2-digit", month: "2-digit" })}` : ""}
            </option>
          ))}
        </select>
        <Button
          variant="outline"
          size="sm"
          disabled={!singleReportId}
          onClick={() => downloadReport(`/api/orders/report?format=xlsx&ids=${singleReportId}&t=${Date.now()}`, `cuadro-${singleOrder?.orderNumber || "informe"}.xlsx`)}
        >
          📊 Excel
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={!singleReportId}
          onClick={() => downloadReport(`/api/orders/report?format=pdf&ids=${singleReportId}&t=${Date.now()}`, `cuadro-${singleOrder?.orderNumber || "informe"}.pdf`)}
        >
          📄 PDF
        </Button>
        <Button variant="outline" size="sm" disabled={!singleReportId} onClick={evaluateSingle} isLoading={compareLoading}>
          👁 Ver y evaluar
        </Button>
        <Button variant="outline" size="sm" disabled={!singleReportId} onClick={purchasesSingle} isLoading={purchasesLoading}>
          🛒 Compras / Renta
        </Button>
        <span className="text-[11px] text-emerald-700 dark:text-emerald-300">
          Necesidades, trasiego y compras solo de este cuadro.
        </span>
      </div>

      <div className="flex gap-1 mb-4 bg-gray-100 dark:bg-gray-800 rounded-lg p-1 w-fit">
        <button onClick={() => setTab("cuadros")} className={`px-4 py-2 rounded-md text-sm font-medium ${tab === "cuadros" ? "bg-white dark:bg-gray-700 shadow" : "text-gray-600 dark:text-gray-300"}`}>📋 Cuadros</button>
        <button onClick={() => setTab("plantillas")} className={`px-4 py-2 rounded-md text-sm font-medium ${tab === "plantillas" ? "bg-white dark:bg-gray-700 shadow" : "text-gray-600 dark:text-gray-300"}`}>📁 Plantillas ({templates.length})</button>
      </div>

      {tab === "cuadros" && (<>
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 bg-white p-3 shadow-sm dark:border-gray-800 dark:bg-gray-900">
        <button
          type="button"
          onClick={() => setWeekStart(addDays(weekStart, -7))}
          className="rounded-lg border px-3 py-1.5 text-sm font-semibold text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
          title="Semana anterior"
        >
          ‹
        </button>
        <input
          type="week"
          value={isoWeekValue(weekStart)}
          onChange={(e) => { if (e.target.value) setWeekStart(mondayFromIsoWeek(e.target.value)); }}
          className="rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-white"
          title="Elegir semana"
        />
        <span className="text-sm font-semibold text-gray-900 dark:text-white">{weekLabelOf(weekStart)}</span>
        <button
          type="button"
          onClick={() => setWeekStart(addDays(weekStart, 7))}
          className="rounded-lg border px-3 py-1.5 text-sm font-semibold text-gray-600 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
          title="Semana siguiente"
        >
          ›
        </button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setWeekStart(weekRangeOf(new Date().toLocaleDateString("en-CA", { timeZone: "America/Guatemala" })).from)}
        >
          Esta semana
        </Button>
        <span className="ml-auto text-xs text-gray-500">
          {weekOrders.length} cuadro{weekOrders.length === 1 ? "" : "s"} en la semana
        </span>
      </div>
      {compareIds.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 dark:border-blue-800 dark:bg-blue-900/20">
          <span className="text-sm text-blue-800 dark:text-blue-200">
            {compareIds.length === 1
              ? `1 cuadro seleccionado${selectedDaysLabel ? ` · Día: ${selectedDaysLabel}` : ""} — evaluación individual de necesidades, trasiego y compras.`
              : `${compareIds.length} cuadros seleccionados${selectedDaysLabel ? ` · Días: ${selectedDaysLabel}` : ""}. Elegí 1 o más; podés fijar Desde y Hacia.`}
          </span>
          {compareIds.length >= 2 && (
            <select
              value={compareSourceValue}
              onChange={(e) => setCompareSource(e.target.value)}
              className="rounded-lg border border-blue-300 bg-white px-2 py-1.5 text-xs text-gray-900 dark:border-blue-700 dark:bg-gray-800 dark:text-white"
              title="Origen del trasiego"
            >
              <option value="auto">Desde: automático</option>
              {compareIds.map((id) => {
                const o = orders.find((x) => x.id === id);
                return o ? (
                  <option key={id} value={id}>
                    Desde: {orderDisplayName(o)}
                  </option>
                ) : null;
              })}
            </select>
          )}
          {compareIds.length >= 2 && (
            <select
              value={compareTargetValue}
              onChange={(e) => setCompareTarget(e.target.value)}
              className="rounded-lg border border-blue-300 bg-white px-2 py-1.5 text-xs text-gray-900 dark:border-blue-700 dark:bg-gray-800 dark:text-white"
              title="Destino del trasiego"
            >
              <option value="auto">Destino: automático (por fecha)</option>
              <option value="largest">Destino: evento más grande</option>
              {compareIds.map((id) => {
                const o = orders.find((x) => x.id === id);
                return o ? (
                  <option key={id} value={id}>
                    Destino: {orderDisplayName(o)}
                  </option>
                ) : null;
              })}
            </select>
          )}
          <Button size="sm" onClick={() => openCompare()} isLoading={compareLoading} disabled={compareIds.length < 1 || compareDirectionInvalid}>Comparar / Trasiego</Button>
          <Button size="sm" variant="ghost" onClick={() => { setCompareIds([]); setCompareSource("auto"); setCompareTarget("auto"); }}>Limpiar</Button>
        </div>
      )}
      <div className="mb-4 flex gap-2">
        <Input
          placeholder="Buscar por # o evento"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          leftIcon={<Search className="h-4 w-4" />}
        />
      </div>

      <div className="space-y-6">
        {dayGroups.map((group) => (
          <section key={group.key}>
            <div className="mb-2 flex items-center justify-between rounded-lg bg-blue-600 px-3 py-2 text-white shadow-sm">
              <h2 className="text-sm font-semibold">{group.label}</h2>
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-medium">
                  {group.orders.length} cuadro{group.orders.length === 1 ? "" : "s"}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const ids = group.orders.map((o) => o.id);
                    const all = ids.length === compareIds.length && ids.every((id) => compareIds.includes(id));
                    setCompareIds(all ? [] : ids);
                    setCompareSource("auto");
                    setCompareTarget("auto");
                    setCompareData(null);
                  }}
                  className="rounded-md bg-white/20 px-2 py-1 text-[11px] font-medium hover:bg-white/30"
                  title="Analizar solo los cuadros de este día"
                >
                  Solo este día
                </button>
              </div>
            </div>
            <div className="grid gap-3">
        {group.orders.map((o) => (
          <Card key={o.id} className="p-4 cursor-pointer hover:border-blue-400" onClick={() => setSelectedOrder(o)}>
            <div className="flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={compareIds.includes(o.id)}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => {
                      e.stopPropagation();
                      if (e.target.checked) {
                        
                        setCompareIds((prev) => [...prev, o.id]);
                      } else {
                        setCompareIds((prev) => prev.filter((id) => id !== o.id));
                        if (compareTarget === o.id) setCompareTarget("auto");
                        if (compareSource === o.id) setCompareSource("auto");
                      }
                    }}
                    className="h-4 w-4 shrink-0 cursor-pointer"
                    title="Seleccionar para comparar / trasiego"
                  />
                  <h3 className="truncate font-semibold text-gray-900 dark:text-white">{orderDisplayName(o)}</h3>
                  <span className={`px-2 py-0.5 rounded text-xs font-medium ${
                    o.status === "LISTO" ? "bg-green-100 text-green-700" :
                    o.status === "POR_RECIBIR" ? "bg-amber-100 text-amber-700" :
                    o.status === "DEVUELTO" ? "bg-gray-100 text-gray-600" :
                    o.status === "BORRADOR" ? "bg-yellow-100 text-yellow-700" :
                    "bg-blue-100 text-blue-700"
                  }`}>
                    {STATUS_LABELS[o.status] || o.status}
                  </span>
                </div>
                <p className="text-xs text-gray-400">
                  {o.eventDate ? new Date(o.eventDate).toLocaleDateString("es-GT", { timeZone: "America/Guatemala", day: "2-digit", month: "short", year: "numeric" }) + " · " : ""}
                  {o.items?.length || 0} items · Creado por {o.createdBy?.name}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <ClipboardList className="w-5 h-5 text-gray-400" />
                <button
                  onClick={(e) => { e.stopPropagation(); deleteOrder(o.id, o.orderNumber); }}
                  className="p-1.5 rounded-lg text-red-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20"
                  title="Eliminar cuadro"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          </Card>
        ))}
            </div>
          </section>
        ))}
        {weekOrders.length === 0 && (
          <p className="text-center text-gray-400 py-8">No hay cuadros en esta semana. Probá con otra semana o actualizá los cuadros.</p>
        )}
      </div>
      </>)}

      {tab === "plantillas" && (
        <div className="grid gap-3">
          <div className="flex justify-end">
            <label className="text-sm bg-blue-600 text-white px-3 py-1.5 rounded-lg cursor-pointer">
              ⬆️ Subir Excel como plantilla
              <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => e.target.files?.[0] && uploadTemplate(e.target.files[0])} />
            </label>
          </div>
          {templates.length === 0 && (
            <p className="text-center text-gray-400 py-8">No hay plantillas. Guardá un cuadro como plantilla desde "Nuevo Cuadro" (💾 Guardar Cuadro).</p>
          )}
          {templates.map((t: any) => (
            <Card key={t.id} className="p-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-semibold">{t.name}</h3>
                  <p className="text-xs text-gray-400">{(t.items || []).length} ítems</p>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => useTemplate(t)}>Usar</Button>
                  <Button variant="ghost" size="sm" onClick={() => deleteTemplate(t.id)}>🗑️</Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal isOpen={showUpload} onClose={() => setShowUpload(false)} title="Subir cuadro realizado" size="lg">
        <div className="space-y-4 p-1">
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Subí un Excel/CSV del cuadro (sección + cantidad + ítem). El sistema lo compara con el inventario y marca las <b>discrepancias</b> de descripción.
          </p>
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={(e) => e.target.files?.[0] && doUpload(e.target.files[0])}
            className="w-full text-sm rounded-lg border border-gray-300 dark:border-gray-600 p-2"
          />
          {uploading && <p className="text-xs text-gray-400">Procesando…</p>}
          {uploadItems && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <Input label="Evento" value={uploadEvent.eventName} onChange={(e) => setUploadEvent({ ...uploadEvent, eventName: e.target.value })} />
                <Input label="Cliente" value={uploadEvent.clientName} onChange={(e) => setUploadEvent({ ...uploadEvent, clientName: e.target.value })} />
                <Input label="Lugar" value={uploadEvent.eventLocation} onChange={(e) => setUploadEvent({ ...uploadEvent, eventLocation: e.target.value })} />
                <Input label="Fecha" type="date" value={uploadEvent.eventDate} onChange={(e) => setUploadEvent({ ...uploadEvent, eventDate: e.target.value })} />
              </div>
              <div className="text-xs">
                <p className="font-medium">{uploadItems.length} ítems · <span className="text-red-600">{uploadDiscrepancies.length} discrepancias</span></p>
                <div className="max-h-56 overflow-y-auto border border-gray-200 dark:border-gray-700 rounded-lg mt-1 divide-y divide-gray-100 dark:divide-gray-800">
                  {uploadItems.map((it, i) => (
                    <div key={i} className="flex items-center justify-between px-2 py-1">
                      <span className="truncate">{it.quantity}× {it.name}</span>
                      <span className={`shrink-0 ml-2 text-[10px] ${it.matchType === "exact" ? "text-green-600" : it.matchType === "partial" ? "text-yellow-600" : "text-red-600"}`}>
                        {it.matchType === "exact" ? "✓" : it.matchType === "partial" ? `~ ${it.matchedName}` : "✗ sin match"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setShowUpload(false)}>Cerrar</Button>
                <Button onClick={createFromUpload} isLoading={creating}>Crear cuadro</Button>
              </div>
            </>
          )}
        </div>
      </Modal>

      <Modal
        isOpen={showBulk}
        onClose={() => {
          setShowBulk(false);
          setBulkPreview(null);
          setBulkFile(null);
        }}
        title="Importar / sincronizar cuadros"
        size="lg"
      >
        <div className="space-y-4 p-1">
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Subí el Excel tal como lo exportás de Sheets o cargá directo desde la <b>hoja fija de cuadros</b>. Detecta las hojas con <b>Fecha del evento</b> y <b>CUADRO DE MONTAJE</b> (Cantidad | Ítem). Con la opción de sincronizar, la hoja manda: agrega cuadros nuevos, actualiza los cambios y elimina los cuadros o ítems que ya no estén en la hoja.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Desde (opcional)"
              type="date"
              value={bulkFrom}
              onChange={(e) => { setBulkFrom(e.target.value); setBulkPreview(null); setBulkFile(null); }}
            />
            <Input
              label="Hasta (opcional)"
              type="date"
              value={bulkTo}
              onChange={(e) => { setBulkTo(e.target.value); setBulkPreview(null); setBulkFile(null); }}
            />
          </div>

          <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200">
            <input
              type="checkbox"
              checked={bulkReplace}
              onChange={(e) => { setBulkReplace(e.target.checked); setBulkPreview(null); setBulkFile(null); }}
            />
            Sincronizar con la hoja: actualizar existentes y quitar los que ya no estén
          </label>

          <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 dark:border-blue-800 dark:bg-blue-900/20">
            <p className="text-xs text-blue-800 dark:text-blue-200 mb-2">
              Modo espejo: la hoja es la fuente de verdad. Agrega, actualiza ítems/cantidades y elimina cuadros que ya no estén. Respeta <b>Desde/Hasta</b> si los usás. El botón rápido <b>Actualizar cuadros</b> usa como Desde la fecha del cuadro más antiguo cargado. Los cuadros en operación o con historial no se eliminan solos.
            </p>
            <Button variant="outline" size="sm" onClick={previewBulkGoogle} isLoading={bulkLoading}>
              Cargar desde Google Sheets
            </Button>
          </div>

          <input
            key={`${bulkFrom}-${bulkTo}-${bulkReplace}`}
            type="file"
            accept=".xlsx,.xls"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) previewBulk(f); }}
            className="w-full text-sm rounded-lg border border-gray-300 dark:border-gray-600 p-2"
          />

          {bulkLoading && <p className="text-xs text-gray-400">Procesando…</p>}

          {bulkPreview && (
            <>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600 dark:text-gray-300">
                <span><b>{bulkPreview.totals.events}</b> eventos</span>
                <span><b>{bulkPreview.totals.items}</b> ítems</span>
                <span><b>{bulkPreview.totals.matched}</b> con inventario</span>
                <span className={bulkPreview.totals.unmatched ? "text-red-600" : "text-green-600"}><b>{bulkPreview.totals.unmatched}</b> sin coincidencia</span>
                <span><b>{bulkPreview.totals.create}</b> nuevos · <b>{bulkPreview.totals.update}</b> actualizar{bulkPreview.totals.delete ? ` · ${bulkPreview.totals.delete} eliminar` : ""}{bulkPreview.totals.skip ? ` · ${bulkPreview.totals.skip} omitir` : ""}</span>
              </div>

              <div className="max-h-64 overflow-auto border border-gray-200 dark:border-gray-700 rounded-lg">
                <table className="w-full text-xs">
                  <thead className="bg-gray-50 dark:bg-gray-800 sticky top-0">
                    <tr>
                      <th className="text-left px-2 py-1.5">Fecha</th>
                      <th className="text-left px-2 py-1.5">Cliente</th>
                      <th className="text-right px-2 py-1.5">Ítems</th>
                      <th className="text-right px-2 py-1.5">Match</th>
                      <th className="text-left px-2 py-1.5">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                    {bulkPreview.events.map((e: any, i: number) => (
                      <tr key={i}>
                        <td className="px-2 py-1.5 whitespace-nowrap">{e.date}</td>
                        <td className="px-2 py-1.5 truncate max-w-[180px]">{e.client}</td>
                        <td className="px-2 py-1.5 text-right">{e.items}</td>
                        <td className={`px-2 py-1.5 text-right ${e.matched < e.items ? "text-red-600" : "text-green-600"}`}>{e.matched}/{e.items}</td>
                        <td className="px-2 py-1.5">
                          {e.action === "update" ? (
                            <span className="text-blue-600">Actualizar #{e.existingOrderNumber}</span>
                          ) : e.action === "skip" ? (
                            <span className="text-amber-600">Omitir #{e.existingOrderNumber} ({e.existingStatus})</span>
                          ) : (
                            <span className="text-green-600">Nuevo</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {(bulkPreview.removals || []).length > 0 && (
                <details className="text-xs" open>
                  <summary className="cursor-pointer text-amber-600 font-medium">
                    Ver {bulkPreview.removals.length} cuadro(s) que ya no están en la hoja
                  </summary>
                  <div className="mt-1 space-y-1">
                    {bulkPreview.removals.map((r: any) => (
                      <div key={r.id} className="flex items-center justify-between gap-2 border border-gray-200 dark:border-gray-700 rounded-lg px-2 py-1.5">
                        <span className="truncate">#{r.orderNumber} {r.eventName}</span>
                        <span className={r.action === "delete" ? "text-red-600 whitespace-nowrap" : "text-amber-600 whitespace-nowrap"}>
                          {r.action === "delete" ? "Eliminar" : `Conservar: ${r.reason}`}
                        </span>
                      </div>
                    ))}
                  </div>
                </details>
              )}

              {bulkPreview.unmatched.length > 0 && (
                <details className="text-xs">
                  <summary className="cursor-pointer text-red-600 font-medium">
                    Ver {bulkPreview.unmatched.length} ítems sin coincidencia en inventario
                  </summary>
                  <div className="mt-1 max-h-40 overflow-auto border border-gray-200 dark:border-gray-700 rounded-lg p-2 space-y-0.5">
                    {bulkPreview.unmatched.map((name: string, i: number) => (
                      <div key={i} className="truncate">{name}</div>
                    ))}
                  </div>
                </details>
              )}

              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => { setShowBulk(false); setBulkPreview(null); setBulkFile(null); }}>
                  Cancelar
                </Button>
                <Button onClick={applyBulk} isLoading={bulkLoading} disabled={bulkSource === "google" ? !bulkPreview : !bulkFile}>
                  Importar / Actualizar
                </Button>
              </div>
            </>
          )}
        </div>
      </Modal>

      {/* Modal crear pedido */}
      <Modal isOpen={showCreate} onClose={() => setShowCreate(false)} title="Nuevo Cuadro de Evento" size="lg">
        <div className="space-y-4 p-1">
          <Input label="Nombre del evento" value={eventName} onChange={(e) => setEventName(e.target.value)} placeholder="Ej: Boda Pérez - Sábado" />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Cliente" value={clientName} onChange={(e) => setClientName(e.target.value)} placeholder="Nombre del cliente" />
            <Input label="Lugar" value={eventLocation} onChange={(e) => setEventLocation(e.target.value)} placeholder="Lugar del evento" />
            <Input label="Fecha" type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
            <Input label="Fecha fin (opcional)" type="date" value={eventEndDate} onChange={(e) => setEventEndDate(e.target.value)} />
            <Input label="Invitados" type="number" value={guestCount} onChange={(e) => setGuestCount(e.target.value)} placeholder="150" />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Equipo contratado / notas</label>
            <textarea value={contractNotes} onChange={(e) => setContractNotes(e.target.value)} rows={2} className="w-full rounded-lg border px-3 py-2 text-sm" placeholder="Ej: Dj completo, audio ceremonia, pista de baile 5x5..." />
          </div>

          {templates.length > 0 && (
            <div>
              <label className="block text-sm font-medium mb-1">📁 Cargar cuadro guardado</label>
              <select
                onChange={(e) => loadTemplate(e.target.value)}
                className="w-full rounded-lg border px-3 py-2 text-sm"
                defaultValue=""
              >
                <option value="">Seleccionar cuadro...</option>
                {templates.map((t: any) => (
                  <option key={t.id} value={t.id}>{t.name} ({(t.items || []).length} items)</option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-sm font-medium mb-1">Selecciona categoría para ver items</label>
            <select value={selectedCategory} onChange={(e) => setSelectedCategory(e.target.value)} className="w-full rounded-lg border px-3 py-2 text-sm">
              {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
            </select>
          </div>

          <div className="border rounded-lg p-3 max-h-60 overflow-y-auto">
            <p className="text-sm font-medium mb-2">Items de {CATEGORY_LABELS[selectedCategory]}:</p>
            {inventory.filter((i) => i.category === selectedCategory).map((item) => (
              <label key={item.id} className="flex items-center justify-between py-1.5 border-b last:border-0 cursor-pointer">
                <span className="text-sm">{item.name} <span className="text-xs text-gray-400">(disp: {item.quantity})</span></span>
                <input
                  type="checkbox"
                  checked={selectedItems.some((s) => s.inventoryItemId === item.id)}
                  onChange={() => {
                    if (selectedItems.some((s) => s.inventoryItemId === item.id)) {
                      setSelectedItems(selectedItems.filter((s) => s.inventoryItemId !== item.id));
                    } else {
                      setSelectedItems([...selectedItems, { name: item.name, category: item.category, quantity: 1, inventoryItemId: item.id }]);
                    }
                  }}
                />
              </label>
            ))}
            {inventory.filter((i) => i.category === selectedCategory).length === 0 && (
              <p className="text-sm text-gray-400">No hay items en esta categoría.</p>
            )}
          </div>

          {selectedItems.length > 0 && (
            <div className="border rounded-lg p-3">
              <p className="text-sm font-medium mb-2">Items seleccionados ({selectedItems.length}):</p>
              {selectedItems.map((item, idx) => (
                <div key={idx} className="flex items-center justify-between py-1 text-sm">
                  <span>{item.name}</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="1"
                      value={item.quantity}
                      onChange={(e) => {
                        const qty = parseInt(e.target.value) || 1;
                        setSelectedItems(selectedItems.map((s, i) => i === idx ? { ...s, quantity: qty } : s));
                      }}
                      className="w-16 rounded border px-2 py-0.5 text-sm"
                    />
                    <button onClick={() => setSelectedItems(selectedItems.filter((_, i) => i !== idx))} className="text-red-500">✕</button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={saveTemplate}>💾 Guardar Cuadro</Button>
            <Button variant="ghost" onClick={() => setShowCreate(false)}>Cancelar</Button>
            <Button onClick={createOrder} isLoading={creating}>Crear Pedido</Button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={showCompare} onClose={() => setShowCompare(false)} title="Comparativa / Trasiego entre cuadros" size="3xl">
        {compareData ? (
          <div className="space-y-4">
            {compareData.mode === "multi" ? (
              <>
                <div className="text-sm text-gray-700 dark:text-gray-200">
                  <b>
                    {compareData.events.length === 1
                      ? `#${compareData.events[0].orderNumber} ${compareData.events[0].eventName}`
                      : `${compareData.events.length} cuadros seleccionados`}
                  </b>
                  <span className="text-xs text-gray-500"> · análisis de inventario, trasiego y renta/compra</span>
                </div>
                {compareData.events.length > 1 && (
                  <p className="text-xs font-medium text-blue-700 dark:text-blue-300">
                    Origen: #{compareData.source.orderNumber} {compareData.source.eventName} · Destino: #{compareData.target.orderNumber} {compareData.target.eventName}
                  </p>
                )}
                {compareData.directionWarning && (
                  <p className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200">
                    {compareData.directionWarning}
                  </p>
                )}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
                  <div className="rounded-lg border p-2"><p className="text-gray-500">Necesita</p><p className="text-lg font-bold">{compareData.totals.need} u</p></div>
                  <div className="rounded-lg border p-2"><p className="text-gray-500">Inventario</p><p className="text-lg font-bold">{compareData.totals.fromStock} u</p><p className="text-[10px] text-gray-500">{compareData.totals.pctFromStock}%</p></div>
                  <div className="rounded-lg border p-2"><p className="text-gray-500">Trasiego</p><p className="text-lg font-bold">{compareData.totals.reuse} u</p><p className="text-[10px] text-gray-500">{compareData.totals.pctReuse}%</p></div>
                  <div className="rounded-lg border p-2"><p className="text-gray-500">Renta / compra</p><p className="text-lg font-bold">{compareData.totals.short} u</p><p className="text-[10px] text-gray-500">{compareData.totals.pctShort}%</p></div>
                  <div className="rounded-lg border p-2"><p className="text-gray-500">Regresa</p><p className="text-lg font-bold">{compareData.totals.returnQty} u</p></div>
                  <div className="rounded-lg border p-2"><p className="text-gray-500">Cobertura</p><p className="text-lg font-bold">{compareData.totals.coverage}%</p></div>
                </div>
                <div className="max-h-64 overflow-auto border border-gray-200 dark:border-gray-700 rounded-lg">
                  <table className="w-full text-xs">
                    <thead className="bg-gray-50 dark:bg-gray-800 sticky top-0">
                      <tr>
                        <th className="text-left px-2 py-1.5">#</th>
                        <th className="text-left px-2 py-1.5">Cuadro</th>
                        <th className="text-left px-2 py-1.5">Fecha</th>
                        <th className="text-right px-2 py-1.5">Necesita</th>
                        <th className="text-right px-2 py-1.5">Inventario</th>
                        <th className="text-right px-2 py-1.5">Trasiego</th>
                        <th className="text-right px-2 py-1.5">Renta/Compra</th>
                        <th className="text-right px-2 py-1.5">Regresa</th>
                        <th className="text-right px-2 py-1.5">Cubre</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                      {compareData.events.map((e: any) => (
                        <tr key={e.id}>
                          <td className="px-2 py-1.5">#{e.orderNumber}</td>
                          <td className="px-2 py-1.5 truncate max-w-[220px]">{e.eventName}</td>
                          <td className="px-2 py-1.5 whitespace-nowrap">{e.eventDate || ""}</td>
                          <td className="px-2 py-1.5 text-right">{e.need}</td>
                          <td className="px-2 py-1.5 text-right">{e.fromStock}</td>
                          <td className="px-2 py-1.5 text-right">{e.reuse}</td>
                          <td className="px-2 py-1.5 text-right text-red-600">{e.short}</td>
                          <td className="px-2 py-1.5 text-right">{e.returnQty}</td>
                          <td className="px-2 py-1.5 text-right">{e.coverage}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <>
                <div className="text-sm text-gray-700 dark:text-gray-200">
                  <b>#{compareData.source.orderNumber} {compareData.source.eventName}</b> ({compareData.source.eventDate})
                  <span className="mx-2">→</span>
                  <b>#{compareData.target.orderNumber} {compareData.target.eventName}</b> ({compareData.target.eventDate})
                  {compareData.target.montageDate && <span className="text-xs text-gray-500"> · traslado {compareData.target.montageDate}</span>}
                </div>
                {compareData.directionWarning && (
                  <p className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200">
                    {compareData.directionWarning}
                  </p>
                )}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
                  <div className="rounded-lg border p-2"><p className="text-gray-500">Origen</p><p className="text-lg font-bold">{compareData.totals.source} u</p></div>
                  <div className="rounded-lg border p-2"><p className="text-gray-500">Destino</p><p className="text-lg font-bold">{compareData.totals.target} u</p></div>
                  <div className="rounded-lg border p-2"><p className="text-gray-500">Trasiego</p><p className="text-lg font-bold">{compareData.totals.transfer} u</p><p className="text-[10px] text-gray-500">{compareData.totals.pctTransferSource}% origen / {compareData.totals.pctTransferTarget}% destino</p></div>
                  <div className="rounded-lg border p-2"><p className="text-gray-500">Bodega destino</p><p className="text-lg font-bold">{compareData.totals.targetFromStock} u</p><p className="text-[10px] text-gray-500">{compareData.totals.pctStockTarget}%</p></div>
                  <div className="rounded-lg border p-2"><p className="text-gray-500">Faltante destino</p><p className="text-lg font-bold">{compareData.totals.targetShort} u</p><p className="text-[10px] text-gray-500">{compareData.totals.pctShortTarget}%</p></div>
                  <div className="rounded-lg border p-2"><p className="text-gray-500">Regresa origen</p><p className="text-lg font-bold">{compareData.totals.returnQty} u</p></div>
                </div>
              </>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setShowCompare(false)}>Cerrar</Button>
              <Button variant="outline" onClick={openSheets} isLoading={sheetLoading}>Abrir en Google Sheets</Button>
              <Button variant="outline" onClick={openCompactSheet} isLoading={compactSheetLoading}>Abrir compacto en Sheets</Button>
              <Button variant="outline" onClick={openNewSheet} isLoading={newSheetLoading}>Nueva hoja (fecha)</Button>
              <Button variant="outline" onClick={openPurchasesSheets} isLoading={purchasesLoading}>Compras / Renta</Button>
              <Button onClick={downloadCompare}>Descargar Excel</Button>
              <Button variant="outline" onClick={downloadComparePdf} isLoading={pdfLoading}>Descargar PDF</Button>
              <Button variant="outline" onClick={downloadCompactPdf} isLoading={compactPdfLoading}>PDF Compacto</Button>
            </div>
          </div>
        ) : (
          <p className="text-sm text-gray-500">Cargando…</p>
        )}
      </Modal>

      {selectedOrder && (
        <OrderDetailModal
          order={selectedOrder}
          onClose={() => setSelectedOrder(null)}
          token={token || ""}
          onUpdated={fetchData}
          inventory={inventory}
          orders={orders}
        />
      )}
    </div>
  );
}

function OrderDetailModal({ order, onClose, token, onUpdated, inventory = [], orders = [] }: { order: any; onClose: () => void; token: string; onUpdated: () => void; inventory?: any[]; orders?: any[] }) {
  const { user } = useAuth();
  const [items, setItems] = useState<any[]>(order.items || []);
  const [uploading, setUploading] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<any>(null);
  const [analysisLoading, setAnalysisLoading] = useState(true);
  const [status, setStatus] = useState<string>(order.status);
  const [users, setUsers] = useState<any[]>([]);
  const [warehouses, setWarehouses] = useState<any[]>([]);
  const [destination, setDestination] = useState("Bodega Cristo Rey");
  const [receiving, setReceiving] = useState(false);
  const [sheetViewMode, setSheetViewMode] = useState<"date" | "selected">("date");

  useEffect(() => {
    setSheetViewMode("date");
  }, [order.id]);

  useEffect(() => {
    (async () => {
      try {
        const [uRes, wRes] = await Promise.all([
          fetch("/api/users/list", { headers: { Authorization: `Bearer ${token}` } }),
          fetch("/api/warehouses", { headers: { Authorization: `Bearer ${token}` } }),
        ]);
        const [uJson, wJson] = await Promise.all([uRes.json(), wRes.json()]);
        if (Array.isArray(uJson)) setUsers(uJson);
        if (wJson.success) setWarehouses(wJson.data || []);
      } catch {
        // silencioso
      }
    })();
  }, [token]);

  const loadAnalysis = useCallback(async () => {
    setAnalysisLoading(true);
    try {
      const res = await fetch(`/api/orders/${order.id}/analysis`, { headers: { Authorization: `Bearer ${token}` } });
      const json = await res.json();
      if (json.success) setAnalysis(json.data);
    } catch {
      // silencioso
    } finally {
      setAnalysisLoading(false);
    }
  }, [order.id, token]);

  useEffect(() => {
    loadAnalysis();
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadAnalysis]);

  async function downloadReport(format: "pdf" | "xlsx") {
    try {
      const res = await fetch(`/api/orders/${order.id}/report?format=${format}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) { toast.error("Error al generar el reporte"); return; }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `cuadro-${order.orderNumber}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Error al descargar");
    }
  }

  async function refresh() {
    const res = await fetch(`/api/orders/${order.id}`, { headers: { Authorization: `Bearer ${token}` } });
    const json = await res.json();
    if (json.success) {
      setItems(json.data.items);
      if (json.data.status) setStatus(json.data.status);
      const actaDest = json.data.reintegros?.[0]?.destinationWarehouse;
      if (actaDest) setDestination(actaDest);
    }
  }

  async function setResponsible(itemId: string, responsibleId: string) {
    await fetch(`/api/order-items/${itemId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ responsibleId }),
    });
    refresh();
  }

  async function downloadLossReport(format: "pdf" | "xlsx") {
    try {
      const res = await fetch(`/api/orders/${order.id}/loss-report?format=${format}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) { toast.error("Error al generar el reporte"); return; }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `reintegro-${order.orderNumber}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Error al descargar");
    }
  }

  async function receiveOrder() {
    if (!confirm("¿Confirmar que el cuadro fue recibido en la bodega destino?")) return;
    setReceiving(true);
    try {
      const res = await fetch(`/api/orders/${order.id}/receive`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(json.message);
        setStatus("DEVUELTO");
        await refresh();
        onUpdated();
      } else toast.error(json.error || "Error");
    } catch {
      toast.error("Error al recibir");
    } finally {
      setReceiving(false);
    }
  }

  async function uploadPhoto(itemId: string, type: "prepared" | "return") {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.multiple = true;
    input.onchange = async () => {
      const files = Array.from(input.files || []);
      if (files.length === 0) return;
      setUploading(itemId);
      const urls: string[] = [];
      for (const file of files) {
        const formData = new FormData();
        formData.append("file", file);
        const res = await fetch("/api/files/upload", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: formData,
        });
        const json = await res.json();
        if (json.success) urls.push(json.data.fileUrl);
      }
      const item = items.find((i) => i.id === itemId);
      const existing = item?.[type === "prepared" ? "preparedPhotos" : "returnPhotos"] || [];
      const merged = [...existing, ...urls].slice(0, 3);
      await fetch(`/api/order-items/${itemId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(type === "prepared" ? { preparedPhotos: merged } : { returnPhotos: merged }),
      });
      setUploading(null);
      refresh();
      toast.success("Foto subida");
    };
    input.click();
  }

  async function toggleCheck(itemId: string, type: "prepared" | "return") {
    const item = items.find((i) => i.id === itemId);
    const field = type === "prepared" ? "preparedChecked" : "returnChecked";
    await fetch(`/api/order-items/${itemId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ [field]: !item?.[field] }),
    });
    refresh();
  }

  async function setCondition(itemId: string, condition: string) {
    await fetch(`/api/order-items/${itemId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ returnCondition: condition, returnChecked: true }),
    });
    refresh();
  }

  async function markReady() {
    if (!confirm("¿Marcar pedido como LISTO y descontar inventario?")) return;
    const res = await fetch(`/api/orders/${order.id}/ready`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = await res.json();
    if (json.success) { toast.success(json.message); refresh(); loadAnalysis(); onUpdated(); }
    else toast.error(json.error || "Error");
  }

  async function markAllGood() {
    if (!confirm("¿Marcar todos los ítems como recibidos en buen estado?")) return;
    for (const item of items as any[]) {
      await fetch(`/api/order-items/${item.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ returnChecked: true, returnCondition: "BUENO" }),
      });
    }
    toast.success("Todos marcados en buen estado");
    refresh();
  }

  async function processReturn() {
    if (!confirm("¿Procesar reintegro? Buen estado → por recibir en bodega; vino malo → taller; no vino → pérdida. Taller y pérdida requieren aprobación de un admin.")) return;
    const res = await fetch(`/api/orders/${order.id}/return`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ destinationWarehouse: destination }),
    });
    const json = await res.json();
    if (json.success) {
      toast.success(json.message);
      setStatus(json.okItems > 0 ? "POR_RECIBIR" : "DEVUELTO");
      await refresh();
      loadAnalysis();
      onUpdated();
    } else toast.error(json.error || "Error");
  }

  const isPreparing = status === "BORRADOR" || status === "PREPARANDO";
  const isDone = status === "DEVUELTO";
  const isPendingReception = status === "POR_RECIBIR";
  const canChecklist = !isPreparing && !isDone && !isPendingReception;
  const destWarehouse = warehouses.find((w: any) => w.name === destination);
  const canReceive = user?.role === "ADMIN" || user?.role === "DUENO" || destWarehouse?.managerId === user?.id;

  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState<any>({});
  const [editItems, setEditItems] = useState<any[]>([]);
  const [invList, setInvList] = useState<any[]>(inventory);
  const [addSel, setAddSel] = useState("");

  // El inventario del padre puede venir de una carga vieja. Al abrir el cuadro
  // se refresca para que "Tengo" no muestre cantidades en cero por caché.
  useEffect(() => {
    setInvList(inventory);
  }, [inventory]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch("/api/inventory?limit=1000&thumb=1", {
          headers: { Authorization: `Bearer ${token}` },
        });
        const json = await res.json();
        if (alive && json.success && Array.isArray(json.data)) setInvList(json.data);
      } catch {
        // se queda con el inventario del padre
      }
    })();
    return () => {
      alive = false;
    };
  }, [token, order.id]);
  const [savingEdit, setSavingEdit] = useState(false);

  async function startEdit() {
    setEditForm({
      eventName: order.eventName || "",
      clientName: order.clientName || "",
      eventLocation: order.eventLocation || "",
      guestCount: order.guestCount || "",
      eventDate: order.eventDate ? new Date(order.eventDate).toISOString().slice(0, 10) : "",
      eventEndDate: order.eventEndDate ? new Date(order.eventEndDate).toISOString().slice(0, 10) : "",
      contractNotes: order.contractNotes || "",
    });
    setEditItems(items.map((it) => ({ name: it.name, quantity: it.quantity, category: it.category, inventoryItemId: it.inventoryItemId })));
    setEditing(true);
    try {
      const res = await fetch("/api/inventory?limit=1000&thumb=1", { headers: { Authorization: `Bearer ${token}` } });
      const json = await res.json();
      if (json.success) setInvList(json.data);
    } catch {
      // silencioso
    }
  }

  function addFromInv(id: string) {
    const it = invList.find((x) => x.id === id);
    if (!it) return;
    setEditItems((prev) => [...prev, { name: it.name, quantity: 1, category: it.category, inventoryItemId: it.id }]);
    setAddSel("");
  }
  function addExtraRow() {
    setEditItems((prev) => [...prev, { name: "", quantity: 1, category: "OTRO", inventoryItemId: null }]);
  }
  function removeRow(i: number) {
    setEditItems((prev) => prev.filter((_, idx) => idx !== i));
  }

  async function removeOrder() {
    if (!confirm(`¿Eliminar el cuadro #${order.orderNumber} "${order.eventName}"? No se puede deshacer.`)) return;
    const res = await fetch(`/api/orders/${order.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
    const json = await res.json().catch(() => ({ success: false }));
    if (json.success) { toast.success("Cuadro eliminado"); onUpdated(); onClose(); }
    else toast.error(json.error || "Error al eliminar");
  }

  async function saveEdit() {
    setSavingEdit(true);
    try {
      const res = await fetch(`/api/orders/${order.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ...editForm, items: editItems.filter((i) => String(i.name).trim()) }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success("Cuadro actualizado");
        setItems(json.data.items);
        setEditing(false);
        refresh();
        loadAnalysis();
        onUpdated();
      } else toast.error(json.error || "Error");
    } catch {
      toast.error("Error al guardar");
    } finally {
      setSavingEdit(false);
    }
  }

  const dayKey = (d: any) => {
    const x = new Date(d);
    return `${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, "0")}-${String(x.getUTCDate()).padStart(2, "0")}`;
  };
  const normalize = (s: string) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
  const currentOrder = orders.find((o: any) => o.id === order.id) || order;
  const sameDayOrders = sheetViewMode === "selected"
    ? [currentOrder]
    : orders.filter((o: any) => o.eventDate && dayKey(o.eventDate) === dayKey(currentOrder.eventDate));
  const rowMap = new Map<string, { name: string; category: string; inventoryItemId: string | null; need: number; selected: number; perOrder: Map<string, number> }>();
  for (const o of sameDayOrders) {
    for (const it of o.items || []) {
      const key = it.inventoryItemId || `n:${normalize(it.name)}`;
      let r = rowMap.get(key);
      if (!r) {
        r = { name: it.name, category: it.category || "OTRO", inventoryItemId: it.inventoryItemId || null, need: 0, selected: 0, perOrder: new Map() };
        rowMap.set(key, r);
      }
      const qty = Number(it.quantity) || 0;
      r.need += qty;
      if (o.id === currentOrder.id) r.selected += qty;
      const label = `#${o.orderNumber}`;
      r.perOrder.set(label, (r.perOrder.get(label) || 0) + qty);
    }
  }
  const sheetRows = Array.from(rowMap.values()).map((r) => {
    const invs = invList.filter((i: any) => (r.inventoryItemId && i.id === r.inventoryItemId) || normalize(i.name) === normalize(r.name));
    const have = invs.filter((i: any) => i.status === "DISPONIBLE").reduce((s: number, i: any) => s + Number(i.quantity || 0), 0);
    const shortfall = Math.max(0, r.need - have);
    const action = shortfall === 0 ? "OK" : invs.length === 0 ? "Consultar" : have > 0 ? "Rentar" : "Comprar";
    return { ...r, have, shortfall, action };
  }).sort((a, b) => (a.category || "").localeCompare(b.category || "") || a.name.localeCompare(b.name));

  return (
    <Modal isOpen onClose={onClose} title={`Cuadro #${order.orderNumber} - ${order.eventName}`} size="3xl">
      <div className="space-y-4 p-1">
        <div className="flex flex-wrap gap-2">
          <a
            href={`/api/orders/${order.id}/print`}
            target="_blank"
            className="text-xs bg-gray-100 hover:bg-gray-200 px-3 py-1.5 rounded-lg"
          >
            🖨️ Imprimir
          </a>
          <button
            onClick={() => downloadReport("xlsx")}
            className="text-xs bg-green-100 hover:bg-green-200 text-green-800 px-3 py-1.5 rounded-lg"
          >
            📊 Reporte Excel
          </button>
          <button
            onClick={() => downloadReport("pdf")}
            className="text-xs bg-red-100 hover:bg-red-200 text-red-800 px-3 py-1.5 rounded-lg"
          >
            📄 Reporte PDF
          </button>
          {!editing ? (
            <button onClick={startEdit} className="text-xs bg-blue-100 hover:bg-blue-200 text-blue-800 px-3 py-1.5 rounded-lg">
              ✏️ Editar
            </button>
          ) : (
            <>
              <button onClick={saveEdit} disabled={savingEdit} className="text-xs bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 rounded-lg">
                {savingEdit ? "Guardando…" : "💾 Guardar"}
              </button>
              <button onClick={() => setEditing(false)} className="text-xs bg-gray-100 hover:bg-gray-200 px-3 py-1.5 rounded-lg">
                Cancelar
              </button>
            </>
          )}
          {!editing && (
            <button onClick={removeOrder} className="text-xs bg-red-100 hover:bg-red-200 text-red-800 px-3 py-1.5 rounded-lg">
              🗑️ Eliminar
            </button>
          )}
        </div>

        <div className="rounded-lg border border-gray-200 dark:border-gray-700 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-gray-50 dark:bg-gray-800/60">
            <div>
              <p className="text-sm font-semibold text-gray-900 dark:text-white">
                Vista del cuadro · {sheetViewMode === "date" ? `${sameDayOrders.length} cuadro(s) de la misma fecha` : "solo este cuadro"}
              </p>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                {sheetViewMode === "date"
                  ? "Necesito = suma de todos los cuadros de la fecha · Cant. = solo este cuadro"
                  : "Necesito = este cuadro · Tengo = inventario disponible"}
              </p>
            </div>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => setSheetViewMode("date")}
                className={`text-[11px] px-2 py-1 rounded border ${sheetViewMode === "date" ? "bg-gray-900 text-white border-gray-900 dark:bg-white dark:text-gray-900" : "bg-white dark:bg-gray-800 border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-300"}`}
              >
                Toda la fecha
              </button>
              <button
                type="button"
                onClick={() => setSheetViewMode("selected")}
                className={`text-[11px] px-2 py-1 rounded border ${sheetViewMode === "selected" ? "bg-gray-900 text-white border-gray-900 dark:bg-white dark:text-gray-900" : "bg-white dark:bg-gray-800 border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-300"}`}
              >
                Solo este cuadro
              </button>
            </div>
          </div>
          <div className="overflow-x-auto max-h-[48vh]">
            <table className="w-full min-w-[900px] text-xs">
              <thead className="bg-gray-50 dark:bg-gray-800 sticky top-0 z-10">
                <tr className="border-b border-gray-200 dark:border-gray-700">
                  <th className="text-right px-2 py-2 font-semibold">Cant.</th>
                  <th className="text-left px-2 py-2 font-semibold">Ítem</th>
                  <th className="text-left px-2 py-2 font-semibold">Categoría</th>
                  <th className="text-right px-2 py-2 font-semibold">Necesito</th>
                  <th className="text-right px-2 py-2 font-semibold">Tengo</th>
                  <th className="text-right px-2 py-2 font-semibold">Faltante</th>
                  <th className="text-left px-2 py-2 font-semibold">Acción</th>
                  <th className="text-left px-2 py-2 font-semibold">Cuadros (cant.)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                {sheetRows.map((r, i) => (
                  <tr key={i} className={r.shortfall > 0 ? "bg-red-50/40 dark:bg-red-900/10" : ""}>
                    <td className={`px-2 py-1.5 text-right font-medium ${r.selected ? "" : "text-gray-400"}`}>{r.selected}</td>
                    <td className="px-2 py-1.5">{r.name}</td>
                    <td className="px-2 py-1.5 text-gray-500">{r.category}</td>
                    <td className="px-2 py-1.5 text-right">{r.need}</td>
                    <td className="px-2 py-1.5 text-right">{r.have}</td>
                    <td className={`px-2 py-1.5 text-right font-semibold ${r.shortfall > 0 ? "text-red-600" : "text-green-600"}`}>{r.shortfall}</td>
                    <td className="px-2 py-1.5">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-medium ${
                        r.action === "OK" ? "bg-green-100 text-green-700" :
                        r.action === "Comprar" ? "bg-red-100 text-red-700" :
                        r.action === "Rentar" ? "bg-amber-100 text-amber-700" :
                        "bg-gray-100 text-gray-600"
                      }`}>{r.action}</span>
                    </td>
                    <td className="px-2 py-1.5 text-gray-500 whitespace-nowrap">
                      {Array.from(r.perOrder.entries())
                        .map(([label, qty]) => `${label} (${qty})`)
                        .join(", ")}
                    </td>
                  </tr>
                ))}
                {sheetRows.length === 0 && (
                  <tr><td colSpan={8} className="px-3 py-6 text-center text-gray-400">Sin ítems.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {editing && (
          <div className="border rounded-lg p-3 space-y-2 bg-blue-50/40 dark:bg-blue-900/10">
            <p className="text-sm font-semibold">Editar cuadro</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Input label="Evento" value={editForm.eventName} onChange={(e) => setEditForm({ ...editForm, eventName: e.target.value })} />
              <Input label="Cliente" value={editForm.clientName} onChange={(e) => setEditForm({ ...editForm, clientName: e.target.value })} />
              <Input label="Lugar" value={editForm.eventLocation} onChange={(e) => setEditForm({ ...editForm, eventLocation: e.target.value })} />
              <Input label="Invitados" type="number" value={editForm.guestCount} onChange={(e) => setEditForm({ ...editForm, guestCount: e.target.value })} />
              <Input label="Fecha" type="date" value={editForm.eventDate} onChange={(e) => setEditForm({ ...editForm, eventDate: e.target.value })} />
              <Input label="Fecha fin" type="date" value={editForm.eventEndDate} onChange={(e) => setEditForm({ ...editForm, eventEndDate: e.target.value })} />
            </div>
            <textarea
              value={editForm.contractNotes}
              onChange={(e) => setEditForm({ ...editForm, contractNotes: e.target.value })}
              placeholder="Equipo contratado / notas"
              rows={2}
              className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm"
            />
            <div className="text-sm font-medium">Ítems ({editItems.length})</div>
            <div className="space-y-1 max-h-64 overflow-y-auto">
              {editItems.map((it, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    value={it.name}
                    onChange={(e) => setEditItems((prev) => prev.map((x, idx) => idx === i ? { ...x, name: e.target.value } : x))}
                    className="flex-1 rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1 text-sm"
                    placeholder="Ítem / extra"
                  />
                  <input
                    type="number"
                    min="1"
                    value={it.quantity}
                    onChange={(e) => setEditItems((prev) => prev.map((x, idx) => idx === i ? { ...x, quantity: parseInt(e.target.value) || 1 } : x))}
                    className="w-16 rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1 text-sm"
                  />
                  <button onClick={() => removeRow(i)} className="text-red-500 text-sm">✕</button>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-2 items-center">
              <select value={addSel} onChange={(e) => addFromInv(e.target.value)} className="flex-1 min-w-[200px] rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1.5 text-sm">
                <option value="">+ Agregar del inventario…</option>
                {invList.map((it) => <option key={it.id} value={it.id}>{it.name}</option>)}
              </select>
              <Button variant="outline" size="sm" onClick={addExtraRow}>+ Extra libre</Button>
            </div>
          </div>
        )}

        {analysisLoading ? (
          <p className="text-xs text-gray-400">Analizando disponibilidad…</p>
        ) : analysis ? (
          <div className="border rounded-lg p-3 space-y-2 bg-gray-50 dark:bg-gray-800/50">
            <p className="font-semibold text-sm">🧠 Análisis del cuadro</p>
            {analysis.missing.length === 0 ? (
              <p className="text-sm text-green-600">✅ Todo alcanza con el inventario para esas fechas.</p>
            ) : (
              <div className="space-y-1 text-sm">
                <p className="text-red-600 font-medium">⚠️ Falta cubrir ({analysis.missing.length}):</p>
                {analysis.missing.map((m: any, i: number) => (
                  <p key={i} className="text-xs text-gray-700 dark:text-gray-300">
                    • <b>{m.name}</b>: necesitás {m.needed}, disponible {m.available} → faltan <b>{m.shortfall}</b>
                    {m.reusableFrom && m.reusableFrom.length > 0 && (
                      <span className="text-blue-600"> · ♻️ reutilizable de {m.reusableFrom.map((r: any) => `#${r.orderNumber} ${r.eventName}`).join(", ")}</span>
                    )}
                  </p>
                ))}
              </div>
            )}
            <p className="text-sm">🚚 <b>Camión recomendado:</b> {analysis.truck.type} <span className="text-gray-400">({analysis.truck.reason})</span></p>
            {analysis.extras.length > 0 && (
              <p className="text-sm">➕ <b>Adicional sugerido:</b> {analysis.extras.join(", ")}</p>
            )}
            <p className="text-[11px] text-gray-400">
              Disponibilidad calculada para {analysis.eventDate ? new Date(analysis.eventDate).toLocaleDateString("es-GT", { timeZone: "America/Guatemala" }) : "sin fecha"}.
            </p>
          </div>
        ) : null}

        {!editing && (<>
        {canChecklist && (
          <div className="flex items-center justify-between text-sm bg-gray-50 border rounded-lg px-3 py-2">
            <span className="text-gray-600">
              Checklist: {items.filter((i: any) => i.returnChecked && i.returnCondition).length} / {items.length}
            </span>
            <button onClick={markAllGood} className="text-blue-600 text-xs font-medium hover:underline">
              Marcar todos en buen estado
            </button>
          </div>
        )}
        {items.map((item: any) => (
          <div key={item.id} className="border rounded-lg p-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium">{item.name} <span className="text-gray-400 text-xs">x{item.quantity}</span></p>
                <p className="text-xs text-gray-400">{CATEGORY_LABELS[item.category] || item.category}</p>
              </div>
              {isPreparing && (
                <button
                  onClick={() => toggleCheck(item.id, "prepared")}
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium ${
                    item.preparedChecked ? "bg-green-500 text-white" : "bg-gray-200 text-gray-700"
                  }`}
                >
                  <Check className="w-4 h-4 inline" /> {item.preparedChecked ? "Preparado" : "Preparar"}
                </button>
              )}
              {canChecklist && (
                <button
                  onClick={() => toggleCheck(item.id, "return")}
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium ${
                    item.returnChecked ? "bg-blue-500 text-white" : "bg-gray-200 text-gray-700"
                  }`}
                >
                  <Check className="w-4 h-4 inline" /> {item.returnChecked ? "Recibido" : "Recibir"}
                </button>
              )}
            </div>

            {/* Fotos preparación */}
            {isPreparing && (
              <div className="mt-2 flex items-center gap-2 flex-wrap">
                <button onClick={() => uploadPhoto(item.id, "prepared")} className="text-xs bg-gray-100 px-2 py-1 rounded hover:bg-gray-200">
                  <Camera className="w-3 h-3 inline mr-1" /> Fotos ({item.preparedPhotos?.length || 0}/3)
                </button>
                {(item.preparedPhotos || []).map((p: string, i: number) => (
                  <img key={i} src={p} className="w-12 h-12 object-cover rounded border" />
                ))}
              </div>
            )}

            {/* Fotos devolución */}
            {canChecklist && (
              <div className="mt-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <button onClick={() => uploadPhoto(item.id, "return")} className="text-xs bg-gray-100 px-2 py-1 rounded hover:bg-gray-200">
                    <Camera className="w-3 h-3 inline mr-1" /> Fotos recibido ({item.returnPhotos?.length || 0}/3)
                  </button>
                  {(item.returnPhotos || []).map((p: string, i: number) => (
                    <img key={i} src={p} className="w-12 h-12 object-cover rounded border" />
                  ))}
                </div>
                <div className="mt-2 flex gap-2">
                  {["BUENO", "DANADO", "PERDIDO"].map((cond) => (
                    <button
                      key={cond}
                      onClick={() => setCondition(item.id, cond)}
                      className={`px-2 py-1 rounded text-xs font-medium ${
                        item.returnCondition === cond
                          ? cond === "BUENO" ? "bg-green-500 text-white" : cond === "DANADO" ? "bg-orange-500 text-white" : "bg-red-500 text-white"
                          : "bg-gray-200 text-gray-700"
                      }`}
                    >
                      {cond === "BUENO" ? "✅ Buen estado" : cond === "DANADO" ? "🔧 Vino malo" : "❌ No vino"}
                    </button>
                  ))}
                </div>
                {item.returnCondition === "PERDIDO" && (
                  <div className="mt-2">
                    <label className="block text-xs text-gray-500 mb-1">Responsable del cargo</label>
                    <select
                      value={item.responsibleId || user?.id || ""}
                      onChange={(e) => setResponsible(item.id, e.target.value)}
                      className="w-full rounded-lg border px-2 py-1.5 text-sm"
                    >
                      <option value="">Seleccionar...</option>
                      {users.map((u: any) => <option key={u.id} value={u.id}>{u.name}</option>)}
                    </select>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}

        {isPreparing && (
          <Button onClick={markReady} className="w-full">
            <Check className="w-4 h-4 mr-1" /> Cuadro Listo (compromete inventario en sus fechas)
          </Button>
        )}
        {canChecklist && (
          <div className="space-y-2">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Bodega destino del reintegro</label>
              <select value={destination} onChange={(e) => setDestination(e.target.value)} className="w-full rounded-lg border px-3 py-2 text-sm">
                {(warehouses.length ? warehouses.map((w: any) => w.name) : ["Bodega Cristo Rey", "Casa Nómada"]).map((name: string) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            </div>
            <Button onClick={processReturn} className="w-full">
              <ArrowRightLeft className="w-4 h-4 mr-1" /> Procesar reintegro
            </Button>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => downloadLossReport("pdf")}>📄 Reporte del evento</Button>
              <Button variant="outline" size="sm" onClick={() => downloadLossReport("xlsx")}>📊 Excel</Button>
            </div>
          </div>
        )}
        {isPendingReception && (
          <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-sm space-y-2">
            <p className="font-medium text-amber-800">Reintegro registrado. Pendiente de recepción en la bodega destino.</p>
            <p className="text-xs text-amber-700">El encargado de la bodega debe confirmar que el cuadro llegó.</p>
            {canReceive && (
              <Button variant="success" onClick={receiveOrder} isLoading={receiving}>
                <PackageCheck className="w-4 h-4 mr-1" /> Recibir cuadro
              </Button>
            )}
          </div>
        )}
        {isDone && (
          <div className="text-center text-sm text-green-600 font-medium space-y-2">
            <p>✅ Cuadro reintegrado y recibido en bodega.</p>
            <div className="flex gap-2 justify-center">
              <Button variant="outline" size="sm" onClick={() => downloadLossReport("pdf")}>📄 Reporte del evento</Button>
              <Button variant="outline" size="sm" onClick={() => downloadLossReport("xlsx")}>📊 Excel</Button>
            </div>
          </div>
        )}
        </>)}
      </div>
    </Modal>
  );
}
