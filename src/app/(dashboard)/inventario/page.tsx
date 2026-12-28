"use client";

import { useState, useEffect, useCallback, Fragment } from "react";
import {
  Plus,
  Search,
  Package,
  AlertTriangle,
  Pencil,
  Trash2,
  Filter,
  ChevronDown,
  ChevronUp,
  Upload,
  Camera,
  X,
} from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/contexts/AuthContext";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Badge, inventoryStatusLabel, inventoryStatusColor } from "@/components/ui/Badge";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { EmptyState } from "@/components/ui/EmptyState";
import { formatDate, cn } from "@/lib/utils";
import { WAREHOUSES, INVENTORY_SECTIONS } from "@/lib/inventory";
import { compressImageFile } from "@/lib/image-client";
import { isWarehouseLead } from "@/lib/inventory-access";
import IngresoProductoModal from "@/components/inventory/IngresoProductoModal";
import type { InventoryItem, ApiResponse, PaginatedResponse } from "@/types";

const CATEGORY_LABELS: Record<string, string> = {
  AUDIO: "Audio",
  ILUMINACION: "Iluminación",
  INSTRUMENTO: "Instrumento",
  CABLEADO: "Cableado",
  MOBILIARIO: "Mobiliario",
  HERRAMIENTA: "Herramienta",
  CONSUMIBLE: "Consumible",
  OTRO: "Otro",
};

const LOCATION_LABELS: Record<string, string> = {
  "Bodega Cristo Rey": "Bodega Cristo Rey",
  "Casa Nómada": "Casa Nómada",
  "Taller": "Taller",
  "En evento": "En evento",
  "En renta": "En renta",
};

export default function InventarioPage() {
  const { user, token } = useAuth();
  const canIngreso = user ? isWarehouseLead({ role: user.role, position: user.position, name: user.name }) : false;
  const [showIngreso, setShowIngreso] = useState(false);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [locationFilter, setLocationFilter] = useState("");
  const [sectionFilter, setSectionFilter] = useState("");
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importMode, setImportMode] = useState<"append" | "replace" | "merge">("merge");
  const [importing, setImporting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [showLogistics, setShowLogistics] = useState(false);
  const [movements, setMovements] = useState<any[]>([]);
  const [mov, setMov] = useState({ inventoryItemId: "", type: "TRANSFERENCIA", fromWarehouse: "Bodega Cristo Rey", toWarehouse: "Casa Nómada", quantity: "", note: "" });
  const [savingMov, setSavingMov] = useState(false);
  const [byWarehouse, setByWarehouse] = useState<any[]>([]);
  const [showAlign, setShowAlign] = useState(false);
  const [alignGroups, setAlignGroups] = useState<any[]>([]);
  const [alignLoading, setAlignLoading] = useState(false);
  const [alignChoice, setAlignChoice] = useState<Record<number, string>>({});
  const [alignName, setAlignName] = useState<Record<number, string>>({});
  const [showReconcile, setShowReconcile] = useState(false);
  const [reconcileData, setReconcileData] = useState<any | null>(null);
  const [reconcileLoading, setReconcileLoading] = useState(false);
  const [reconcileName, setReconcileNameState] = useState<Record<string, string>>({});
  const [reconcilePick, setReconcilePickState] = useState<Record<string, string>>({});
  const [reconcileSearch, setReconcileSearch] = useState("");
  const [showNeeds, setShowNeeds] = useState(false);
  const [needsDays, setNeedsDays] = useState(30);
  const [needs, setNeeds] = useState<any[]>([]);
  const [needsLoading, setNeedsLoading] = useState(false);
  const [receivingItem, setReceivingItem] = useState<InventoryItem | null>(null);
  const [receiveNotes, setReceiveNotes] = useState("");
  const [receivePhotos, setReceivePhotos] = useState<string[]>([]);
  const [receiveSaving, setReceiveSaving] = useState(false);
  const [needsEdits, setNeedsEdits] = useState<Record<string, { action: string; comment: string }>>({});
  const [needsSaving, setNeedsSaving] = useState(false);
  const [needsWeeks, setNeedsWeeks] = useState<any[]>([]);
  const [needsConsolidated, setNeedsConsolidated] = useState<any[]>([]);
  const [needsView, setNeedsView] = useState<"week" | "consolidated">("week");
  const [showReport, setShowReport] = useState(false);
  const [showMoreTools, setShowMoreTools] = useState(false);
  const [reportStatus, setReportStatus] = useState("ALL");
  const [reportWarehouse, setReportWarehouse] = useState("");
  const [reportSection, setReportSection] = useState("");
  const [photoTourOpen, setPhotoTourOpen] = useState(false);
  const [photoTourBusy, setPhotoTourBusy] = useState(false);
  const [photoTourSkip, setPhotoTourSkip] = useState<Set<string>>(new Set());
  const [photoSearchOpen, setPhotoSearchOpen] = useState(false);
  const [photoSearch, setPhotoSearch] = useState("");
  const [photoItem, setPhotoItem] = useState<InventoryItem | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);

  async function downloadLossReport() {
    try {
      toast.loading("Generando reporte de pérdidas.", { id: "loss" });
      const res = await fetch("/api/inventory/loss-report?format=pdf", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        toast.error("Error al generar el reporte", { id: "loss" });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `equipo-perdido-${new Date().toISOString().slice(0, 10)}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success("Reporte de pérdidas descargado", { id: "loss" });
    } catch {
      toast.error("Error al descargar el reporte", { id: "loss" });
    }
  }

  async function downloadInventoryReport(format: "xlsx" | "pdf") {
    try {
      toast.loading("Generando reporte…", { id: "inrep" });
      const qs = new URLSearchParams({ format, status: reportStatus });
      if (reportWarehouse) qs.set("warehouse", reportWarehouse);
      if (reportSection) qs.set("section", reportSection);
      const res = await fetch(`/api/inventory/report?${qs.toString()}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) { toast.error("Error al generar", { id: "inrep" }); return; }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `inventario-${reportStatus.toLowerCase()}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success("Reporte descargado", { id: "inrep" });
    } catch {
      toast.error("Error al descargar", { id: "inrep" });
    }
  }

  const loadByWarehouse = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch("/api/inventory/by-warehouse", { headers: { Authorization: `Bearer ${token}` } });
      const json = await res.json();
      if (json.success) setByWarehouse(json.data);
    } catch {
      // silencioso
    }
  }, [token]);

  const loadAlign = useCallback(async () => {
    setAlignLoading(true);
    try {
      const res = await fetch("/api/inventory/align", { headers: { Authorization: `Bearer ${token}` } });
      const json = await res.json();
      if (json.success) { setAlignGroups(json.data); setAlignChoice({}); }
    } catch {
      // silencioso
    } finally {
      setAlignLoading(false);
    }
  }, [token]);

  async function mergeGroup(gi: number, group: any[], opts?: { silent?: boolean }) {
    const canonicalId = alignChoice[gi] || group[0].id;
    const mergeIds = group.map((g) => g.id);
    const sel = group.find((g) => g.id === canonicalId) || group[0];
    const newName = (alignName[gi] ?? sel.name)?.trim() || sel.name;
    if (!opts?.silent && !confirm(`¿Alinear en "${newName}"? Se suman cantidades, se reasignan cuadros/movimientos y se borran los duplicados.`)) return;
    const res = await fetch("/api/inventory/merge", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ canonicalId, mergeIds, newName }),
    });
    const json = await res.json();
    if (json.success) { if (!opts?.silent) { toast.success(json.message); loadAlign(); fetchItems(); loadByWarehouse(); } return true; }
    toast.error(json.error || "Error");
    return false;
  }

  async function mergeAll() {
    if (!confirm(`¿Alinear TODOS los grupos (${alignGroups.length})? En cada grupo se conserva el nombre más completo/editable. Esta acción no se puede deshacer.`)) return;
    let n = 0;
    for (let gi = 0; gi < alignGroups.length; gi++) {
      const group = alignGroups[gi];
      // Elige como canónico el ítem con el nombre más largo (más descriptivo) si no se eligió otro.
      const longest = [...group].sort((a, b) => (b.name?.length || 0) - (a.name?.length || 0))[0];
      const cid = alignChoice[gi] || longest.id;
      const sel = group.find((g: any) => g.id === cid) || longest;
      const nm = (alignName[gi] ?? sel.name)?.trim() || sel.name;
      const ok = await fetch("/api/inventory/merge", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ canonicalId: cid, mergeIds: group.map((g: any) => g.id), newName: nm }),
      }).then((r) => r.json()).then((j) => j.success).catch(() => false);
      if (ok) n++;
    }
    toast.success(`Alineados ${n} grupos`);
    loadAlign(); fetchItems(); loadByWarehouse();
  }

  function pickCanonical(gi: number, group: any[], id: string) {
    const it = group.find((g) => g.id === id);
    setAlignChoice({ ...alignChoice, [gi]: id });
    setAlignName({ ...alignName, [gi]: it?.name || "" });
  }

  const loadMovements = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch("/api/inventory/movements?limit=50", { headers: { Authorization: `Bearer ${token}` } });
      const json = await res.json();
      if (json.success) setMovements(json.data);
    } catch {
      // silencioso
    }
  }, [token]);

  async function downloadMovements() {
    try {
      const res = await fetch("/api/inventory/movements/report?days=90", { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) { toast.error("Error al generar"); return; }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "movimientos.xlsx";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Error al descargar");
    }
  }

  async function saveMovement() {
    if (!mov.inventoryItemId) return toast.error("Elegí un ítem");
    setSavingMov(true);
    try {
      const res = await fetch("/api/inventory/movements", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(mov),
      });
      const json = await res.json();
      if (json.success) {
        toast.success("Movimiento registrado");
        setMov({ ...mov, inventoryItemId: "", quantity: "", note: "" });
        loadMovements();
        fetchItems();
      } else toast.error(json.error || "Error");
    } catch {
      toast.error("Error al registrar");
    } finally {
      setSavingMov(false);
    }
  }

  async function runImport() {
    if (!importFile) return toast.error("Seleccioná un archivo");
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append("file", importFile);
      fd.append("mode", importMode);
      const res = await fetch("/api/inventory/import", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      const json = await res.json();
      if (json.success) {
        toast.success(json.message || "Importado");
        setShowImportModal(false);
        setImportFile(null);
        fetchItems();
      } else {
        toast.error(json.error || "Error");
      }
    } catch {
      toast.error("Error al importar");
    } finally {
      setImporting(false);
    }
  }

  async function syncInventory() {
    if (
      !confirm(
        "Esto actualiza el catálogo desde la hoja de Google (nombres, secciones y nuevos ítems) SIN tocar las cantidades, taller ni pérdidas del sistema.\n\n¿Continuar?"
      )
    )
      return;
    setSyncing(true);
    try {
      const res = await fetch("/api/inventory/import", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ source: "google", mode: "sync", zeroMissing: false, preserveQuantities: true }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(json.message || "Inventario sincronizado");
        setShowImportModal(false);
        fetchItems();
      } else {
        toast.error(json.error || "Error al sincronizar");
      }
    } catch {
      toast.error("Error al sincronizar inventario");
    } finally {
      setSyncing(false);
    }
  }

  const fetchItems = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (categoryFilter) params.set("category", categoryFilter);
      if (statusFilter) params.set("status", statusFilter);
      if (locationFilter) params.set("location", locationFilter);
      if (search) params.set("search", search);
      params.set("thumb", "1");
      params.set("limit", "1000");
      const res = await fetch(`/api/inventory?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Error al cargar inventario");
      const json: PaginatedResponse<InventoryItem> = await res.json();
      if (json.success) {
        setItems(json.data);
      } else {
        setItems([]);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Error desconocido");
    } finally {
      setLoading(false);
    }
  }, [token, categoryFilter, statusFilter, locationFilter, search]);

  useEffect(() => {
    fetchItems();
    loadByWarehouse();
  }, [fetchItems, loadByWarehouse]);

  const stats = {
    total: items.length,
    disponible: items.filter((i) => i.status === "DISPONIBLE").length,
    asignado: items.filter((i) => i.status === "ASIGNADO").length,
    reparacion: items.filter((i) => i.status === "EN_REPARACION").length,
    danado: items.filter((i) => i.status === "DANADO" || i.status === "PERDIDO").length,
  };
  const repairUnits = items.reduce((s, i) => s + (i.repairQty || 0), 0);
  const lostUnits = items.reduce((s, i) => s + (i.lostQty || 0), 0);
  const withPhoto = items.filter((i) => (i.photos?.length || 0) > 0).length;

  const damagedItems = items.filter(
    (i) => i.status === "DANADO" || i.status === "PERDIDO"
  );

  const sections = Array.from(new Set(items.map((i) => i.section).filter(Boolean) as string[])).sort();
  const displayItems = sectionFilter ? items.filter((i) => (i.section || "") === sectionFilter) : items;
  const grouped: { section: string; rows: InventoryItem[] }[] = (() => {
    const map = new Map<string, InventoryItem[]>();
    for (const it of displayItems) {
      const s = it.section || "Sin sección";
      if (!map.has(s)) map.set(s, []);
      map.get(s)!.push(it);
    }
    return Array.from(map.entries())
      .map(([section, rows]) => ({ section, rows }))
      .sort((a, b) => a.section.localeCompare(b.section));
  })();

  async function openEdit(item: InventoryItem) {
    try {
      const res = await fetch(`/api/inventory/${item.id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      setEditingItem(json.success ? json.data : item);
    } catch {
      setEditingItem(item);
    }
  }

  async function deleteItem(id: string) {
    if (!confirm("¿Estás seguro de eliminar este ítem?")) return;
    try {
      const res = await fetch(`/api/inventory/${id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        toast.success("Ítem eliminado");
        fetchItems();
      }
    } catch {
      toast.error("Error al eliminar");
    }
  }

  async function uploadReceivePhoto(files: FileList | null) {
    if (!files) return;
    const urls: string[] = [];
    for (const file of Array.from(files)) {
      const fd = new FormData();
      fd.append("file", await compressImageFile(file));
      const res = await fetch("/api/files/upload", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      const json = await res.json();
      if (json.success) urls.push(json.data.fileUrl);
    }
    setReceivePhotos((prev) => [...prev, ...urls]);
  }

  async function receiveInWarehouse() {
    if (!receivingItem) return;
    setReceiveSaving(true);
    try {
      const res = await fetch("/api/inventory/receive", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ inventoryItemId: receivingItem.id, notes: receiveNotes.trim() || null, photos: receivePhotos }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success("Recibido en bodega");
        setReceivingItem(null);
        setReceiveNotes("");
        setReceivePhotos([]);
        fetchItems();
      } else toast.error(json.error || "Error");
    } catch {
      toast.error("Error al recibir");
    } finally {
      setReceiveSaving(false);
    }
  }

  const pendingPhotos = items.filter(
    (i) => !(i.photos?.length) && !photoTourSkip.has(i.id)
  );
  const tourItem = pendingPhotos[0] || null;
  const photoMatches = (
    photoSearch.trim()
      ? items.filter((i) =>
          i.name.toLowerCase().includes(photoSearch.trim().toLowerCase())
        )
      : items
  ).slice(0, 30);

  async function uploadTourPhoto(files: FileList | null) {
    if (!files?.length || !tourItem) return;
    setPhotoTourBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", await compressImageFile(files[0]));
      const up = await fetch("/api/files/upload", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      const uj = await up.json();
      if (!uj.success) throw new Error(uj.error || "upload");
      const res = await fetch(`/api/inventory/${tourItem.id}/photos`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ photos: [uj.data.fileUrl] }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || "save");
      toast.success(`Foto guardada: ${tourItem.name}`);
      await fetchItems();
    } catch {
      toast.error("No se pudo guardar la foto");
    } finally {
      setPhotoTourBusy(false);
    }
  }

  function skipTourItem() {
    if (!tourItem) return;
    setPhotoTourSkip((prev) => new Set(prev).add(tourItem.id));
  }

  async function uploadItemPhoto(files: FileList | null) {
    if (!files?.length || !photoItem) return;
    setPhotoBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", await compressImageFile(files[0]));
      const up = await fetch("/api/files/upload", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      const uj = await up.json();
      if (!uj.success) throw new Error(uj.error || "upload");
      const res = await fetch(`/api/inventory/${photoItem.id}/photos`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ photos: [uj.data.fileUrl] }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || "save");
      setPhotoItem({
        ...photoItem,
        photos: [...(photoItem.photos || []), uj.data.fileUrl],
      });
      toast.success(`Foto agregada: ${photoItem.name}`);
      await fetchItems();
    } catch {
      toast.error("No se pudo agregar la foto");
    } finally {
      setPhotoBusy(false);
    }
  }

  function setReconcileName(key: string, name: string) {
    setReconcileNameState((s) => ({ ...s, [key]: name }));
  }
  function setReconcilePick(key: string, id: string) {
    setReconcilePickState((s) => ({ ...s, [key]: id }));
  }

  // Aplica el nombre final elegido al INVENTARIO y a los CUADROS a la vez.
  async function applyCanonical(d: any, inventoryItemId: string) {
    const newName = (reconcileName[d.key] ?? d.name)?.trim();
    if (!newName) return toast.error("Escribí un nombre final");
    if (!confirm(`¿Quedarnos con la descripción:\n\n"${newName}"\n\nSe renombrará el INVENTARIO y los CUADROS con ese nombre (quedarán iguales). ¿Continuar?`)) return;
    try {
      const res = await fetch("/api/inventory/reconcile", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ orderItemName: d.key, inventoryItemId, newName }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(`Alineado a "${json.name}" en ${json.updated} ítem(s) de cuadros`);
        loadReconcile();
        fetchItems();
      } else toast.error(json.error || "Error");
    } catch {
      toast.error("Error al alinear");
    }
  }

  // Crea el ítem en el inventario y lo vincula a los cuadros.
  async function createMissing(d: any) {
    const newName = (reconcileName[d.key] ?? d.name)?.trim();
    if (!newName) return toast.error("Escribí un nombre para el inventario");
    if (!confirm(`Se agregará al inventario con la descripción:\n\n"${newName}"\n\nY los ítems de los CUADROS se renombrarán igual. ¿Continuar?`)) return;
    try {
      const res = await fetch("/api/inventory/reconcile", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ orderItemName: d.key, create: true, newName, category: d.category || "OTRO", quantity: d.quantity || 1 }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(`Agregado al inventario como "${json.name}" (${json.updated} cuadro/s)`);
        loadReconcile();
        fetchItems();
      } else toast.error(json.error || "Error");
    } catch {
      toast.error("Error al agregar al inventario");
    }
  }

  async function downloadReconcileReport(format: "xlsx" | "pdf") {
    try {
      toast.loading("Generando listado…", { id: "rec" });
      const res = await fetch(`/api/inventory/reconcile/report?format=${format}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) { toast.error("Error al generar", { id: "rec" }); return; }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = `cotejo-inventario.${format}`;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
      toast.success("Listado descargado", { id: "rec" });
    } catch { toast.error("Error al descargar", { id: "rec" }); }
  }

  async function loadReconcile() {
    setReconcileLoading(true);
    try {
      const res = await fetch("/api/inventory/reconcile", { headers: { Authorization: `Bearer ${token}` } });
      const json = await res.json();
      if (json.success) {
        setReconcileData(json.data);
        const names: Record<string, string> = {};
        const picks: Record<string, string> = {};
        for (const d of json.data.discrepancies || []) {
          names[d.key] = d.name;
          if (d.linked?.[0]) picks[d.key] = d.linked[0].id;
          else if (d.suggestions?.[0]) picks[d.key] = d.suggestions[0].id;
        }
        setReconcileNameState(names);
        setReconcilePickState(picks);
      } else toast.error(json.error || "Error");
    } catch {
      toast.error("Error al cotejar");
    } finally {
      setReconcileLoading(false);
    }
  }

  async function loadNeeds(days = needsDays) {
    setNeedsLoading(true);
    try {
      const res = await fetch(`/api/inventory/needs?days=${days}&group=week`, { headers: { Authorization: `Bearer ${token}` } });
      const json = await res.json();
      if (json.success) {
        const weeks = json.data.weeks || [];
        setNeedsWeeks(weeks);
        setNeedsConsolidated(json.data.consolidated || []);
        const flat = weeks.flatMap((w: any) => w.items);
        setNeeds(flat);
        const e: Record<string, { action: string; comment: string }> = {};
        for (const it of flat) e[it.key] = { action: it.action, comment: it.comment || "" };
        setNeedsEdits(e);
      } else toast.error(json.error || "Error");
    } catch {
      toast.error("Error al cargar faltantes");
    } finally {
      setNeedsLoading(false);
    }
  }

  function setNeedEdit(key: string, patch: Partial<{ action: string; comment: string }>) {
    setNeedsEdits((s) => ({ ...s, [key]: { ...(s[key] || { action: "CONSULTAR", comment: "" }), ...patch } }));
  }

  async function saveAllNeeds() {
    setNeedsSaving(true);
    try {
      for (const it of needs) {
        const ed = needsEdits[it.key] || { action: it.action, comment: it.comment || "" };
        await fetch("/api/inventory/needs", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ itemKey: it.key, itemName: it.name, action: ed.action, comment: ed.comment }),
        });
      }
      toast.success("Listado guardado");
      loadNeeds();
    } catch {
      toast.error("Error al guardar");
    } finally {
      setNeedsSaving(false);
    }
  }

  async function downloadNeeds(format: "xlsx" | "pdf") {
    try {
      toast.loading("Generando…", { id: "need" });
      const res = await fetch(`/api/inventory/needs/report?format=${format}&days=${needsDays}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) { toast.error("Error al generar", { id: "need" }); return; }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = `faltantes-${needsDays}.${format}`;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
      toast.success("Descargado", { id: "need" });
    } catch {
      toast.error("Error al descargar", { id: "need" });
    }
  }



  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Inventario</h1>
          <p className="text-gray-500 dark:text-gray-400 text-sm mt-1">
            Gestiona el equipo y materiales
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={syncInventory} isLoading={syncing}>
            Sincronizar catálogo
          </Button>
          <Button variant="outline" size="sm" onClick={() => setShowReport(true)}>
            📊 Reportes
          </Button>
          <Button variant="outline" size="sm" onClick={downloadLossReport}>
            📕 Pérdidas
          </Button>
          {canIngreso ? (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => setShowIngreso(true)}
            >
              Ingreso de producto
            </Button>
          ) : (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => setShowAddModal(true)}
            >
              Agregar Ítem
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => setShowMoreTools((v) => !v)}>
            {showMoreTools ? "Ocultar herramientas" : "Más herramientas"}
          </Button>
        </div>
      </div>

      {showMoreTools && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/40 p-3">
          {canIngreso && (
            <Button variant="outline" size="sm" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setShowAddModal(true)}>
              Formulario completo de ítem
            </Button>
          )}
          <Button variant="outline" size="sm" leftIcon={<Upload className="h-4 w-4" />} onClick={() => setShowImportModal(true)}>
            Importar Excel/CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => { setShowLogistics(true); loadMovements(); }}>
            🚚 Logística
          </Button>
          <Button variant="outline" size="sm" onClick={() => { setShowAlign(true); loadAlign(); }}>
            🔎 Alinear
          </Button>
          <Button variant="outline" size="sm" onClick={() => { setShowReconcile(true); loadReconcile(); }}>
            🧩 Cotejar cuadros
          </Button>
          <Button variant="outline" size="sm" onClick={() => { setShowNeeds(true); loadNeeds(); }}>
            🧾 Faltantes
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setPhotoSearch("");
              setPhotoItem(null);
              setPhotoSearchOpen(true);
            }}
          >
            📷 Agregar foto
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setPhotoTourSkip(new Set());
              setPhotoTourOpen(true);
            }}
          >
            📷 Fotos pendientes ({pendingPhotos.length})
          </Button>
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
        {[
          { label: "Total", value: stats.total, color: "bg-blue-500/10 text-blue-400" },
          { label: "Disponibles", value: stats.disponible, color: "bg-green-500/10 text-green-400" },
          { label: "Asignados", value: stats.asignado, color: "bg-yellow-500/10 text-yellow-400" },
          { label: "En taller", value: repairUnits, color: "bg-orange-500/10 text-orange-400" },
          { label: "Perdidos", value: lostUnits, color: "bg-red-500/10 text-red-400" },
          { label: "Con foto", value: `${withPhoto}/${items.length}`, color: "bg-blue-500/10 text-blue-400" },
        ].map((stat) => (
          <Card key={stat.label} variant="bordered" className="p-3 text-center">
            <p className={cn("text-2xl font-bold", stat.color)}>{stat.value}</p>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{stat.label}</p>
          </Card>
        ))}
      </div>

      {byWarehouse.length > 0 && (
        <div>
          <p className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">🏢 Stock por bodega</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {byWarehouse.map((w) => (
              <Card key={w.warehouse} variant="bordered" className="p-3">
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-sm">{w.warehouse}</p>
                  <span className="text-xs text-gray-400">{w.items} ítems</span>
                </div>
                <p className="text-2xl font-bold mt-1">{w.units} <span className="text-sm font-normal text-gray-400">unidades</span></p>
                <p className="text-xs text-gray-500 mt-0.5">✅ {w.available} disponibles · 🔧 {w.repair} en reparación</p>
              </Card>
            ))}
          </div>
        </div>
      )}

      {damagedItems.length > 0 && (
        <div className="bg-red-50 dark:bg-red-900/10 border border-red-200 dark:border-red-800 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-3">
            <AlertTriangle className="h-5 w-5 text-red-500" />
            <h3 className="font-semibold text-red-700 dark:text-red-400">
              Alertas de Equipo ({damagedItems.length})
            </h3>
          </div>
          <div className="space-y-2">
            {damagedItems.map((item) => (
              <div key={item.id} className="flex items-center justify-between text-sm">
                <span className="text-red-600 dark:text-red-300">
                  {item.name} - {inventoryStatusLabel(item.status)}
                </span>
                <Badge size="sm" color={inventoryStatusColor(item.status)}>
                  {inventoryStatusLabel(item.status)}
                </Badge>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <Input
            placeholder="Buscar ítems..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-10"
          />
        </div>
        <div className="flex gap-2">
          <Button
            variant="ghost"
            size="sm"
            leftIcon={<Filter className="h-4 w-4" />}
            onClick={() => setShowFilters(!showFilters)}
            className="sm:hidden"
          >
            Filtros
          </Button>
          <div className="hidden sm:flex gap-2">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500"
            >
              <option value="">Todas las categorías</option>
              {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500"
            >
              <option value="">Todos los estados</option>
              <option value="DISPONIBLE">Disponible</option>
              <option value="ASIGNADO">Asignado</option>
              <option value="TALLER">En taller (columna H)</option>
              <option value="PERDIDO_K">Perdido (columna K)</option>
              <option value="EN_REPARACION">En Reparación (sistema)</option>
              <option value="DANADO">Dañado</option>
              <option value="PERDIDO">Perdido (sistema)</option>
            </select>
            <select
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              className="rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500"
            >
              <option value="">Todas las ubicaciones</option>
              {Object.entries(LOCATION_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
            <select
              value={sectionFilter}
              onChange={(e) => setSectionFilter(e.target.value)}
              className="rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500"
            >
              <option value="">Todas las secciones</option>
              {sections.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {showFilters && (
        <div className="sm:hidden grid grid-cols-1 gap-3 p-4 bg-gray-50 dark:bg-gray-800/50 rounded-lg">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500"
          >
            <option value="">Todas las categorías</option>
            {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500"
          >
            <option value="">Todos los estados</option>
            <option value="DISPONIBLE">Disponible</option>
            <option value="ASIGNADO">Asignado</option>
            <option value="TALLER">En taller (columna H)</option>
            <option value="PERDIDO_K">Perdido (columna K)</option>
            <option value="EN_REPARACION">En Reparación (sistema)</option>
            <option value="DANADO">Dañado</option>
            <option value="PERDIDO">Perdido (sistema)</option>
            <option value="PENDIENTE">Pendiente aprobación</option>
            <option value="POR_RECIBIR">Por recibir</option>
          </select>
          <select
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500"
          >
            <option value="">Todas las ubicaciones</option>
            {Object.entries(LOCATION_LABELS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-12">
          <LoadingSpinner text="Cargando inventario..." />
        </div>
      ) : error ? (
        <div className="text-center py-12">
          <p className="text-red-500 mb-4">{error}</p>
          <Button variant="outline" onClick={fetchItems}>Reintentar</Button>
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Package className="h-16 w-16" />}
          title="Inventario vacío"
          description="No hay ítems registrados en el inventario."
          action={{ label: "Agregar Ítem", onClick: () => setShowAddModal(true) }}
        />
      ) : (
        <>
          <Card variant="bordered" className="overflow-hidden hidden md:block">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50">
                  <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase">Nombre</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase">Categoría</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase">Cant.</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase">Estado</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase">Ubicación</th>
                  <th className="text-left px-4 py-3 text-xs font-medium text-gray-500 uppercase">Asignado</th>
                  <th className="text-right px-4 py-3 text-xs font-medium text-gray-500 uppercase">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                {grouped.map((grp) => (
                  <Fragment key={grp.section}>
                  <tr className="bg-gray-100 dark:bg-gray-800/70">
                    <td colSpan={7} className="px-4 py-1.5 text-xs font-bold uppercase tracking-wide text-gray-600 dark:text-gray-300">
                      {grp.section} <span className="text-gray-400 font-normal">({grp.rows.length})</span>
                    </td>
                  </tr>
                  {grp.rows.map((item) => (
                  <tr
                    key={item.id}
                    className={cn(
                      "hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors",
                      (item.status === "DANADO" || item.status === "PERDIDO") &&
                        "bg-red-50/50 dark:bg-red-900/5"
                    )}
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-start gap-3">
                        {item.photos?.[0] ? (
                          <a href={item.photos[0]} target="_blank" rel="noreferrer" title="Ver foto">
                            <img
                              src={item.photos[0]}
                              alt={item.name}
                              className="w-11 h-11 rounded-lg object-cover border border-gray-200 dark:border-gray-700"
                            />
                          </a>
                        ) : (
                          <div className="w-11 h-11 rounded-lg border border-dashed border-gray-300 dark:border-gray-600 flex items-center justify-center text-gray-300">
                            <Camera className="h-4 w-4" />
                          </div>
                        )}
                        <div>
                          {item.section && (
                            <p className="text-[10px] uppercase tracking-wide text-gray-400">{item.section}</p>
                          )}
                          <p className="text-sm font-medium text-gray-900 dark:text-white">
                            {item.name}
                          </p>
                          {item.serialNumber && (
                            <p className="text-xs text-gray-400">SN: {item.serialNumber}</p>
                          )}
                          <div className="flex flex-wrap items-center gap-2 mt-1">
                            {((item.photos?.length || 0) > 0) && (
                              <span className="inline-flex items-center gap-1 text-xs text-blue-600">
                                <Camera className="h-3 w-3" /> Con foto
                              </span>
                            )}
                            {(item.repairQty || 0) > 0 && (
                              <span className="inline-flex items-center gap-1 text-xs text-orange-600">
                                🔧 {item.repairQty} en taller{item.repairResponsible ? ` · ${item.repairResponsible}` : ""}
                              </span>
                            )}
                            {(item.lostQty || 0) > 0 && (
                              <span className="inline-flex items-center gap-1 text-xs text-red-600">
                                ❌ {item.lostQty} perdido(s)
                              </span>
                            )}
                          </div>
                          {(item.repairQty || 0) > 0 && item.workshopItems?.[0] && (
                            <p className="text-[11px] text-orange-600 mt-1">
                              🔧 {item.workshopItems[0].diagnostic || item.workshopItems[0].issue}
                              {item.workshopItems[0].needsPart && item.workshopItems[0].partStatus !== "COMPRADO"
                                ? ` · Repuesto: ${item.workshopItems[0].partName || "por definir"}`
                                : ""}
                            </p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-sm text-gray-600 dark:text-gray-300">
                        {CATEGORY_LABELS[item.category] || item.category}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-sm text-gray-900 dark:text-white font-medium">
                        {item.quantity}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <Badge size="sm" color={inventoryStatusColor(item.status)}>
                        {inventoryStatusLabel(item.status)}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-sm text-gray-600 dark:text-gray-300">
                        {LOCATION_LABELS[item.location] || item.location}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-sm text-gray-600 dark:text-gray-300">
                        {item.assignedTo?.name || "-"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        {item.status === "POR_RECIBIR" && (
                          <Button variant="success" size="sm" onClick={() => setReceivingItem(item)} title="Recibir en bodega">
                            Recibir
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setPhotoItem(item)}
                          title="Agregar foto"
                        >
                          <Camera className="h-4 w-4 text-blue-500" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openEdit(item)}
                          title="Editar"
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => deleteItem(item.id)}
                          title="Eliminar"
                        >
                          <Trash2 className="h-4 w-4 text-red-500" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                  ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="md:hidden space-y-3">
          {grouped.map((grp) => (
            <div key={grp.section} className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wide text-gray-500 px-1 pt-2">{grp.section} ({grp.rows.length})</p>
              {grp.rows.map((item) => (
            <Card
              key={item.id}
              variant="bordered"
              className={cn(
                "p-4",
                (item.status === "DANADO" || item.status === "PERDIDO") && "bg-red-50/50 dark:bg-red-900/5"
              )}
            >
              <div className="flex items-start justify-between mb-3 gap-2">
                <div className="flex items-start gap-3">
                  {item.photos?.[0] ? (
                    <a href={item.photos[0]} target="_blank" rel="noreferrer">
                      <img
                        src={item.photos[0]}
                        alt={item.name}
                        className="w-12 h-12 rounded-lg object-cover border border-gray-200 dark:border-gray-700"
                      />
                    </a>
                  ) : (
                    <div className="w-12 h-12 rounded-lg border border-dashed border-gray-300 dark:border-gray-600 flex items-center justify-center text-gray-300">
                      <Camera className="h-5 w-5" />
                    </div>
                  )}
                  <div>
                    {item.section && (
                      <p className="text-[10px] uppercase tracking-wide text-gray-400">{item.section}</p>
                    )}
                    <p className="text-sm font-medium text-gray-900 dark:text-white">{item.name}</p>
                    {item.serialNumber && (
                      <p className="text-xs text-gray-400">SN: {item.serialNumber}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 mt-1">
                      {(item.repairQty || 0) > 0 && (
                        <span className="text-xs text-orange-600">🔧 {item.repairQty} en taller</span>
                      )}
                      {(item.lostQty || 0) > 0 && (
                        <span className="text-xs text-red-600">❌ {item.lostQty} perdido(s)</span>
                      )}
                    </div>
                    {(item.repairQty || 0) > 0 && item.workshopItems?.[0] && (
                      <p className="text-[11px] text-orange-600 mt-1">
                        🔧 {item.workshopItems[0].diagnostic || item.workshopItems[0].issue}
                        {item.workshopItems[0].needsPart && item.workshopItems[0].partStatus !== "COMPRADO"
                          ? ` · Repuesto: ${item.workshopItems[0].partName || "por definir"}`
                          : ""}
                      </p>
                    )}
                  </div>
                </div>
                <Badge size="sm" color={inventoryStatusColor(item.status)}>
                  {inventoryStatusLabel(item.status)}
                </Badge>
              </div>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div>
                  <span className="text-xs text-gray-500">Categoría</span>
                  <p className="text-gray-700 dark:text-gray-300">{CATEGORY_LABELS[item.category] || item.category}</p>
                </div>
                <div>
                  <span className="text-xs text-gray-500">Cantidad</span>
                  <p className="text-gray-700 dark:text-gray-300 font-medium">{item.quantity}</p>
                </div>
                <div>
                  <span className="text-xs text-gray-500">Ubicación</span>
                  <p className="text-gray-700 dark:text-gray-300">{LOCATION_LABELS[item.location] || item.location}</p>
                </div>
                <div>
                  <span className="text-xs text-gray-500">Asignado</span>
                  <p className="text-gray-700 dark:text-gray-300">{item.assignedTo?.name || "-"}</p>
                </div>
              </div>
              <div className="flex justify-end gap-2 mt-3 pt-3 border-t border-gray-200 dark:border-gray-700">
                {item.status === "POR_RECIBIR" && (
                  <Button variant="success" size="sm" onClick={() => setReceivingItem(item)}>Recibir</Button>
                )}
                <Button variant="ghost" size="sm" onClick={() => setPhotoItem(item)} title="Agregar foto">
                  <Camera className="h-4 w-4 text-blue-500" />
                </Button>
                <Button variant="ghost" size="sm" onClick={() => openEdit(item)} title="Editar">
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button variant="ghost" size="sm" onClick={() => deleteItem(item.id)} title="Eliminar">
                  <Trash2 className="h-4 w-4 text-red-500" />
                </Button>
              </div>
            </Card>
              ))}
            </div>
          ))}
        </div>
      </>
      )}

      <Modal isOpen={showImportModal} onClose={() => setShowImportModal(false)} title="Importar inventario" size="lg">
        <div className="space-y-4 p-1">
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Subí el Excel/CSV del inventario (mismo formato: <b>sección</b> + <b>cantidad</b> + <b>ítem</b>).
          </p>
          <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 dark:border-blue-800 dark:bg-blue-900/20">
            <p className="text-xs text-blue-800 dark:text-blue-200 mb-2">
              O sincronizá desde la hoja fija <b>INVENTARIO DISPONIBLE</b>: actualiza <b>cantidades, taller y perdidos</b>, crea ítems nuevos y pone en 0 los que ya no están. Esto sobrescribe los ajustes hechos en el sistema.
            </p>
            <Button size="sm" onClick={syncInventory} isLoading={syncing}>Sincronizar ahora</Button>
          </div>
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={(e) => setImportFile(e.target.files?.[0] || null)}
            className="w-full text-sm rounded-lg border border-gray-300 dark:border-gray-600 p-2"
          />
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="radio" checked={importMode === "merge"} onChange={() => setImportMode("merge")} />
              Sumar / agregar por nombre (no borra)
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="radio" checked={importMode === "append"} onChange={() => setImportMode("append")} />
              Agregar como filas nuevas
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="radio" checked={importMode === "replace"} onChange={() => setImportMode("replace")} />
              Reemplazar todo
            </label>
          </div>
          {importMode === "merge" && (
            <p className="text-xs text-gray-500">Si el ítem ya existe (por nombre) se <b>suma</b> la cantidad; si es nuevo, se crea.</p>
          )}
          {importMode === "replace" && (
            <p className="text-xs text-red-500">⚠️ Se borrará el inventario actual y se cargará el del archivo.</p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setShowImportModal(false)}>Cancelar</Button>
            <Button onClick={runImport} isLoading={importing} disabled={!importFile}>Importar</Button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={showLogistics} onClose={() => setShowLogistics(false)} title="Logística / Movimientos" size="lg">
        <div className="space-y-4 p-1">
          <p className="text-xs text-gray-500">Registrá entradas, salidas o transferencias entre bodegas. Al transferir, el ítem cambia de bodega.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Ítem</label>
              <select value={mov.inventoryItemId} onChange={(e) => setMov({ ...mov, inventoryItemId: e.target.value })} className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white">
                <option value="">Seleccionar ítem…</option>
                {items.map((it) => <option key={it.id} value={it.id}>{it.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Tipo</label>
              <select value={mov.type} onChange={(e) => setMov({ ...mov, type: e.target.value })} className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white">
                <option value="TRANSFERENCIA">Transferencia</option>
                <option value="ENTRADA">Entrada</option>
                <option value="SALIDA">Salida</option>
                <option value="AJUSTE">Ajuste</option>
              </select>
            </div>
            <Input label="Cantidad" type="number" value={mov.quantity} onChange={(e) => setMov({ ...mov, quantity: e.target.value })} />
            <div>
              <label className="block text-xs font-medium mb-1">Desde</label>
              <select value={mov.fromWarehouse} onChange={(e) => setMov({ ...mov, fromWarehouse: e.target.value })} className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white">
                {WAREHOUSES.map((w) => <option key={w} value={w}>{w}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Hacia</label>
              <select value={mov.toWarehouse} onChange={(e) => setMov({ ...mov, toWarehouse: e.target.value })} className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white">
                {WAREHOUSES.map((w) => <option key={w} value={w}>{w}</option>)}
              </select>
            </div>
            <div className="sm:col-span-2">
              <Input label="Nota" value={mov.note} onChange={(e) => setMov({ ...mov, note: e.target.value })} />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={downloadMovements}>📊 Exportar movimientos</Button>
            <Button onClick={saveMovement} isLoading={savingMov}>Registrar movimiento</Button>
          </div>
          <div className="border-t border-gray-200 dark:border-gray-700 pt-3">
            <p className="text-sm font-medium mb-2">Últimos movimientos</p>
            <div className="max-h-64 overflow-y-auto space-y-1">
              {movements.length === 0 && <p className="text-xs text-gray-400">Sin movimientos registrados.</p>}
              {movements.map((m) => (
                <div key={m.id} className="text-xs flex justify-between gap-2 border-b border-gray-100 dark:border-gray-800 py-1">
                  <span className="truncate">{m.type} · {m.itemName}{m.toWarehouse ? ` (${m.fromWarehouse || "—"} → ${m.toWarehouse})` : ""}</span>
                  <span className="text-gray-400 shrink-0">{new Date(m.createdAt).toLocaleDateString("es-GT")} · {m.quantity}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Modal>

      <Modal isOpen={showAlign} onClose={() => setShowAlign(false)} title="Alinear descripciones (duplicados)" size="lg">
        <div className="space-y-4 p-1">
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Grupos de ítems con descripciones parecidas. Elegí con cuál quedarte o <b>editá el nombre</b> con nomenclatura formal;
            al alinear se suman cantidades, se reasignan los cuadros/movimientos y se borran los duplicados (afecta a todo el sistema).
          </p>
          {alignLoading ? (
            <p className="text-xs text-gray-400">Analizando inventario…</p>
          ) : alignGroups.length === 0 ? (
            <p className="text-sm text-green-600">✅ No se detectaron duplicados ni desalineaciones.</p>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-gray-500">{alignGroups.length} grupo(s) detectado(s)</span>
                <Button size="sm" variant="outline" onClick={mergeAll}>⚡ Alinear todos (nombre más completo)</Button>
              </div>
              <div className="space-y-3 max-h-[58vh] overflow-y-auto">
                {alignGroups.map((group: any[], gi: number) => {
                  const cid = alignChoice[gi] || group[0].id;
                  const cur = alignName[gi] ?? (group.find((g) => g.id === cid)?.name || group[0].name);
                  return (
                    <div key={gi} className="border border-gray-200 dark:border-gray-700 rounded-lg p-3">
                      <p className="text-xs font-medium mb-2 text-gray-500">{group.length} ítems parecidos — elegí con cuál quedarte:</p>
                      {group.map((it: any) => (
                        <label key={it.id} className="flex items-center gap-2 text-sm py-0.5 cursor-pointer">
                          <input
                            type="radio"
                            name={`g${gi}`}
                            checked={cid === it.id}
                            onChange={() => pickCanonical(gi, group, it.id)}
                          />
                          <span className="truncate">{it.name}</span>
                          <span className="text-xs text-gray-400 ml-auto shrink-0">{it.quantity} u · {it.section || "-"} · {it.warehouse || "-"}</span>
                        </label>
                      ))}
                      <div className="mt-2">
                        <label className="block text-[11px] text-gray-500 mb-1">Nombre final (nomenclatura formal):</label>
                        <input
                          value={cur}
                          onChange={(e) => setAlignName({ ...alignName, [gi]: e.target.value })}
                          className="w-full rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1 text-sm"
                        />
                      </div>
                      <div className="flex justify-end mt-2">
                        <Button size="sm" onClick={() => mergeGroup(gi, group)}>Alinear</Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </Modal>

      <Modal isOpen={showReconcile} onClose={() => setShowReconcile(false)} title="Cotejar cuadros con inventario" size="lg">
        <div className="space-y-4 p-1">
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Compara lo que piden los <b>cuadros</b> contra el <b>inventario</b>: detecta ítems que no existen, con descripción diferente o parecidos.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => downloadReconcileReport("xlsx")}>📊 Descargar listado Excel</Button>
            <Button size="sm" variant="outline" onClick={() => downloadReconcileReport("pdf")}>📄 Descargar listado PDF</Button>
          </div>
          {reconcileLoading ? (
            <p className="text-xs text-gray-400">Cotejando…</p>
          ) : !reconcileData ? (
            <p className="text-xs text-gray-400">Sin datos.</p>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="rounded-lg bg-red-50 dark:bg-red-900/20 p-2 text-center">
                  <p className="text-[11px] text-red-600">No existe</p>
                  <p className="font-bold text-red-700">{reconcileData.counts.missing}</p>
                </div>
                <div className="rounded-lg bg-amber-50 dark:bg-amber-900/20 p-2 text-center">
                  <p className="text-[11px] text-amber-600">Descripción dif.</p>
                  <p className="font-bold text-amber-700">{reconcileData.counts.different}</p>
                </div>
                <div className="rounded-lg bg-yellow-50 dark:bg-yellow-900/20 p-2 text-center">
                  <p className="text-[11px] text-yellow-700">Parecido</p>
                  <p className="font-bold text-yellow-700">{reconcileData.counts.similar}</p>
                </div>
                <div className="rounded-lg bg-green-50 dark:bg-green-900/20 p-2 text-center">
                  <p className="text-[11px] text-green-600">OK</p>
                  <p className="font-bold text-green-700">{reconcileData.counts.exact}</p>
                </div>
              </div>

              <input
                placeholder="Buscar ítem…"
                value={reconcileSearch}
                onChange={(e) => setReconcileSearch(e.target.value)}
                className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white"
              />
              {reconcileData.discrepancies.length === 0 ? (
                <p className="text-sm text-green-600">✅ Todos los ítems de los cuadros coinciden con el inventario.</p>
              ) : (
                <div className="space-y-3 max-h-[52vh] overflow-y-auto">
                  {reconcileData.discrepancies
                    .filter((d: any) => !reconcileSearch || d.name.toLowerCase().includes(reconcileSearch.toLowerCase()))
                    .map((d: any) => {
                      const currentName = reconcileName[d.key] ?? d.name;
                      const options = d.linked?.length ? d.linked : d.suggestions || [];
                      const pick = reconcilePick[d.key] || options[0]?.id || "";
                      return (
                        <div key={d.key} className="border border-gray-200 dark:border-gray-700 rounded-lg p-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">{d.name}</p>
                              <p className="text-xs text-gray-400">
                                Cant. {d.quantity} · {d.orders.slice(0, 3).join(", ")}{d.orders.length > 3 ? ` +${d.orders.length - 3}` : ""}
                              </p>
                            </div>
                            <span className={`shrink-0 px-2 py-0.5 rounded text-[11px] font-medium ${d.status === "missing" ? "bg-red-100 text-red-700" : d.status === "different" ? "bg-amber-100 text-amber-700" : "bg-yellow-100 text-yellow-700"}`}>
                              {d.status === "missing" ? "No está en inventario" : d.status === "different" ? "Descripción diferente" : "Parecido"}
                            </span>
                          </div>

                          {options.length > 0 ? (
                            <div className="mt-2 space-y-1">
                              <p className="text-[11px] text-gray-500">Elegí con qué quedarte (inventario):</p>
                              {options.map((s: any) => (
                                <label key={s.id} className={`flex items-center justify-between gap-2 rounded p-2 cursor-pointer border ${pick === s.id ? "border-blue-400 bg-blue-50 dark:bg-blue-900/20" : "border-gray-200 dark:border-gray-700"}`}>
                                  <span className="flex items-center gap-2 min-w-0">
                                    <input type="radio" name={`pick-${d.key}`} checked={pick === s.id} onChange={() => setReconcilePick(d.key, s.id)} />
                                    <span className="text-xs truncate">
                                      {s.name}
                                      <span className="text-gray-400">
                                        {s.section ? ` · ${s.section}` : ""}{s.status ? ` · ${s.status}` : ""}{s.score ? ` · ${Math.round(s.score * 100)}%` : ""}
                                      </span>
                                    </span>
                                  </span>
                                  <Button size="sm" variant="ghost" onClick={(e) => { e.preventDefault(); setReconcilePick(d.key, s.id); setReconcileName(d.key, s.name); }}>Usar este nombre</Button>
                                </label>
                              ))}
                            </div>
                          ) : (
                            <p className="text-xs text-red-600 mt-2">No existe en el inventario → al agregarlo queda vinculado a los cuadros.</p>
                          )}

                          <div className="mt-2">
                            <label className="block text-[11px] text-gray-500 mb-1">Descripción final (inventario y cuadros quedarán iguales):</label>
                            <div className="flex flex-wrap gap-2">
                              <input
                                value={currentName}
                                onChange={(e) => setReconcileName(d.key, e.target.value)}
                                className="flex-1 min-w-[200px] rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1.5 text-sm text-gray-900 dark:text-white"
                              />
                              <Button size="sm" variant="outline" onClick={() => setReconcileName(d.key, d.name)}>Usar cuadro</Button>
                              {options[0] && <Button size="sm" variant="outline" onClick={() => setReconcileName(d.key, options[0].name)}>Usar inventario</Button>}
                            </div>
                          </div>

                          <div className="flex justify-end gap-2 mt-2">
                            {options.length > 0 && pick ? (
                              <Button size="sm" onClick={() => applyCanonical(d, pick)}>Guardar en ambos (inventario + cuadros)</Button>
                            ) : (
                              <Button size="sm" onClick={() => createMissing(d)}>➕ Agregar al inventario y cuadros</Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </>
          )}
        </div>
      </Modal>

      <Modal isOpen={showNeeds} onClose={() => setShowNeeds(false)} title="Listado de faltantes (comprar / rentar / consultar)" size="lg">
        <div className="space-y-4 p-1">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-gray-300 dark:border-gray-600 overflow-hidden text-sm">
              <button className={`px-3 py-1.5 ${needsDays === 30 ? "bg-blue-600 text-white" : "bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300"}`} onClick={() => { setNeedsDays(30); loadNeeds(30); }}>30 días</button>
              <button className={`px-3 py-1.5 ${needsDays === 60 ? "bg-blue-600 text-white" : "bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300"}`} onClick={() => { setNeedsDays(60); loadNeeds(60); }}>60 días</button>
            </div>
            <div className="inline-flex rounded-lg border border-gray-300 dark:border-gray-600 overflow-hidden text-sm">
              <button className={`px-3 py-1.5 ${needsView === "week" ? "bg-blue-600 text-white" : "bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300"}`} onClick={() => setNeedsView("week")}>Por semana</button>
              <button className={`px-3 py-1.5 ${needsView === "consolidated" ? "bg-teal-600 text-white" : "bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300"}`} onClick={() => setNeedsView("consolidated")}>Consolidado</button>
            </div>
            <Button size="sm" variant="outline" onClick={() => downloadNeeds("xlsx")}>📊 Excel</Button>
            <Button size="sm" variant="outline" onClick={() => downloadNeeds("pdf")}>📄 PDF</Button>
            <Button size="sm" className="ml-auto" onClick={saveAllNeeds} isLoading={needsSaving}>Guardar cambios</Button>
          </div>
          {needsLoading ? (
            <p className="text-xs text-gray-400">Calculando faltantes…</p>
          ) : needsView === "consolidated" ? (
            needsConsolidated.length === 0 ? (
              <p className="text-sm text-green-600">✅ No hay faltantes en los próximos {needsDays} días.</p>
            ) : (
              <div className="space-y-4 max-h-[58vh] overflow-y-auto">
                <p className="text-xs text-gray-500">Adquirir <b>una sola vez</b> la cantidad máxima y reutilizarla en las semanas indicadas.</p>
                {["COMPRAR", "RENTAR", "CONSULTAR"].map((action) => {
                  const arr = needsConsolidated.filter((n: any) => (needsEdits[n.key]?.action || n.action) === action);
                  if (arr.length === 0) return null;
                  return (
                    <div key={action}>
                      <p className={`text-sm font-bold mb-2 ${action === "COMPRAR" ? "text-red-700" : action === "RENTAR" ? "text-amber-700" : "text-blue-700"}`}>{action} ({arr.length})</p>
                      <div className="space-y-2">
                        {arr.map((n: any) => (
                          <div key={`c-${n.key}`} className="border border-gray-200 dark:border-gray-700 rounded-lg p-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-medium flex-1 min-w-[180px]">{n.name}</span>
                              <span className="text-xs text-gray-500">Necesario {n.peak} · Disp. {n.supply} · <b className="text-red-600">Faltan {n.shortfall}</b></span>
                              <select
                                value={needsEdits[n.key]?.action || n.action}
                                onChange={(e) => setNeedEdit(n.key, { action: e.target.value })}
                                className="rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1 text-xs text-gray-900 dark:text-white"
                              >
                                <option value="COMPRAR">Comprar</option>
                                <option value="RENTAR">Rentar</option>
                                <option value="CONSULTAR">Consultar</option>
                              </select>
                            </div>
                            <input
                              value={needsEdits[n.key]?.comment || ""}
                              onChange={(e) => setNeedEdit(n.key, { comment: e.target.value })}
                              placeholder="Comentario / revisión con el equipo"
                              className="mt-2 w-full rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1 text-xs text-gray-900 dark:text-white"
                            />
                            <p className="text-[11px] text-gray-400 mt-1">
                              Semanas: {(n.weeks || []).join(", ") || "—"} · {n.events.slice(0, 4).map((e: any) => `#${e.orderNumber} ${e.eventName}`).join(" · ")}
                              {n.events.length > 4 ? ` +${n.events.length - 4}` : ""}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : needsWeeks.length === 0 ? (
            <p className="text-sm text-green-600">✅ No hay faltantes en los próximos {needsDays} días.</p>
          ) : (
            <div className="space-y-5 max-h-[58vh] overflow-y-auto">
              {needsWeeks.map((w: any) => (
                <div key={w.label}>
                  <p className="text-sm font-bold text-blue-700 dark:text-blue-400 mb-2">{w.label}</p>
                  {["COMPRAR", "RENTAR", "CONSULTAR"].map((action) => {
                    const arr = w.items.filter((n: any) => (needsEdits[n.key]?.action || n.action) === action);
                    if (arr.length === 0) return null;
                    return (
                      <div key={action} className="mb-3">
                        <p className={`text-xs font-semibold mb-1 ${action === "COMPRAR" ? "text-red-700" : action === "RENTAR" ? "text-amber-700" : "text-blue-700"}`}>{action} ({arr.length})</p>
                        <div className="space-y-2">
                          {arr.map((n: any) => (
                            <div key={`${w.label}-${n.key}`} className="border border-gray-200 dark:border-gray-700 rounded-lg p-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-medium flex-1 min-w-[180px]">{n.name}</span>
                                <span className="text-xs text-gray-500">Necesario {n.peak} · Disp. {n.supply} · <b className="text-red-600">Faltan {n.shortfall}</b></span>
                                <select
                                  value={needsEdits[n.key]?.action || n.action}
                                  onChange={(e) => setNeedEdit(n.key, { action: e.target.value })}
                                  className="rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1 text-xs text-gray-900 dark:text-white"
                                >
                                  <option value="COMPRAR">Comprar</option>
                                  <option value="RENTAR">Rentar</option>
                                  <option value="CONSULTAR">Consultar</option>
                                </select>
                              </div>
                              <input
                                value={needsEdits[n.key]?.comment || ""}
                                onChange={(e) => setNeedEdit(n.key, { comment: e.target.value })}
                                placeholder="Comentario / revisión con el equipo"
                                className="mt-2 w-full rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1 text-xs text-gray-900 dark:text-white"
                              />
                              <p className="text-[11px] text-gray-400 mt-1">
                                {n.events.slice(0, 4).map((e: any) => `#${e.orderNumber} ${e.eventName}`).join(" · ")}
                                {n.events.length > 4 ? ` +${n.events.length - 4}` : ""}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>

      <Modal isOpen={showReport} onClose={() => setShowReport(false)} title="Reportes de inventario" size="lg">
        <div className="space-y-4 p-1">
          <div>
            <label className="block text-sm font-medium mb-1">¿Qué reporte querés?</label>
            <select
              value={reportStatus}
              onChange={(e) => setReportStatus(e.target.value)}
              className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white"
            >
              <option value="ALL">Todo el inventario (resumen + todas las hojas)</option>
              <option value="DISPONIBLE">Disponible</option>
              <option value="ASIGNADO">Asignado</option>
              <option value="REPARACION">En reparación</option>
              <option value="DANADO">Dañado / Perdido</option>
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium mb-1">Bodega (opcional)</label>
              <select
                value={reportWarehouse}
                onChange={(e) => setReportWarehouse(e.target.value)}
                className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white"
              >
                <option value="">Todas las bodegas</option>
                {Array.from(new Set(items.map((i) => i.warehouse).filter(Boolean))).sort().map((w) => (
                  <option key={w as string} value={w as string}>{w}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Sección (opcional)</label>
              <select
                value={reportSection}
                onChange={(e) => setReportSection(e.target.value)}
                className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white"
              >
                <option value="">Todas las secciones</option>
                {Array.from(new Set(items.map((i) => i.section).filter(Boolean))).sort().map((s) => (
                  <option key={s as string} value={s as string}>{s}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 dark:border-blue-800 dark:bg-blue-900/10">
            <p className="text-sm font-medium text-blue-800 dark:text-blue-200">Reportes por fecha (PDF)</p>
            <p className="text-xs text-blue-700 dark:text-blue-300 mb-2">
              Pérdidas y taller se filtran por mes o rango de fechas y muestran la bitácora completa de cada ítem.
            </p>
            <div className="flex flex-wrap gap-2">
              <a
                href="/perdidas"
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 dark:border-blue-700 bg-white dark:bg-gray-800 px-3 py-1.5 text-sm font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/30"
              >
                📕 Ir a Pérdidas (PDF)
              </a>
              <a
                href="/taller"
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 dark:border-blue-700 bg-white dark:bg-gray-800 px-3 py-1.5 text-sm font-medium text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/30"
              >
                🧰 Ir a Taller (PDF)
              </a>
            </div>
          </div>
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 dark:border-red-800 dark:bg-red-900/10">
            <p className="text-sm font-medium text-red-700 dark:text-red-300">Equipo perdido</p>
            <p className="text-xs text-red-600 dark:text-red-400 mb-2">
              PDF con foto, descripción y cantidad perdida de cada ítem (columna K de la hoja).
            </p>
            <Button variant="outline" onClick={downloadLossReport}>
              📕 Descargar reporte de pérdidas
            </Button>
          </div>
          <div className="flex flex-wrap gap-2 justify-end">
            <Button variant="outline" onClick={() => downloadInventoryReport("xlsx")}>📊 Descargar Excel</Button>
            <Button variant="outline" onClick={() => downloadInventoryReport("pdf")}>📄 Descargar PDF</Button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={photoSearchOpen || !!photoItem}
        onClose={() => {
          setPhotoSearchOpen(false);
          setPhotoItem(null);
        }}
        title={photoItem ? `Foto: ${photoItem.name}` : "Agregar foto al inventario"}
        size="lg"
      >
        <div className="space-y-4 p-1">
          {photoItem ? (
            <>
              <div className="rounded-lg border border-gray-200 dark:border-gray-700 p-3">
                <p className="text-xs uppercase tracking-wide text-gray-400">
                  {photoItem.section || "SIN SECCIÓN"}
                </p>
                <p className="font-semibold text-gray-900 dark:text-white">{photoItem.name}</p>
                <p className="text-xs text-gray-500">
                  Cantidad: {photoItem.quantity} ·{" "}
                  {CATEGORY_LABELS[photoItem.category] || photoItem.category}
                </p>
                <p className="text-xs text-gray-500 mt-1">
                  Esta foto queda como referencia del inventario: sirve para saber qué es el ítem.
                </p>
              </div>

              {(photoItem.photos?.length || 0) > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {photoItem.photos!.map((p, i) => (
                    <a key={i} href={p} target="_blank" rel="noreferrer">
                      <img
                        src={p}
                        alt={photoItem.name}
                        className="w-20 h-20 object-cover rounded-lg border border-gray-200 dark:border-gray-700"
                      />
                    </a>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-amber-600">Este ítem todavía no tiene foto.</p>
              )}

              <div className="flex flex-wrap gap-2">
                <label
                  className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm text-white cursor-pointer ${
                    photoBusy ? "bg-gray-400" : "bg-blue-600 hover:bg-blue-700"
                  }`}
                >
                  <Camera className="h-4 w-4" />
                  {photoBusy ? "Guardando..." : "Tomar foto"}
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    disabled={photoBusy}
                    onChange={(e) => {
                      uploadItemPhoto(e.target.files);
                      e.currentTarget.value = "";
                    }}
                  />
                </label>
                <label className="inline-flex items-center gap-2 rounded-lg border border-gray-300 dark:border-gray-600 px-4 py-2 text-sm cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800">
                  <Upload className="h-4 w-4" /> Subir archivo
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={photoBusy}
                    onChange={(e) => {
                      uploadItemPhoto(e.target.files);
                      e.currentTarget.value = "";
                    }}
                  />
                </label>
              </div>

              <div className="flex justify-between gap-2">
                <Button
                  variant="ghost"
                  onClick={() => {
                    setPhotoSearchOpen(true);
                    setPhotoItem(null);
                  }}
                >
                  Buscar otro ítem
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setPhotoSearchOpen(false);
                    setPhotoItem(null);
                  }}
                >
                  Cerrar
                </Button>
              </div>
            </>
          ) : (
            <>
              <Input
                label="Buscar ítem por nombre"
                value={photoSearch}
                onChange={(e) => setPhotoSearch(e.target.value)}
                placeholder="Ej: consola, cable XLR, par LED..."
                autoFocus
              />
              <div className="max-h-80 overflow-auto border border-gray-200 dark:border-gray-700 rounded-lg divide-y divide-gray-100 dark:divide-gray-800">
                {photoMatches.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setPhotoItem(item)}
                    className="w-full flex items-center gap-3 p-2.5 text-left hover:bg-gray-50 dark:hover:bg-gray-800/60"
                  >
                    {item.photos?.[0] ? (
                      <img
                        src={item.photos[0]}
                        alt={item.name}
                        className="w-10 h-10 rounded-lg object-cover border border-gray-200 dark:border-gray-700"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-lg border border-dashed border-gray-300 dark:border-gray-600 flex items-center justify-center text-gray-300">
                        <Camera className="h-4 w-4" />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900 dark:text-white truncate">
                        {item.name}
                      </p>
                      <p className="text-xs text-gray-500 truncate">
                        {item.section || "Sin sección"} · Cant. {item.quantity}
                      </p>
                    </div>
                    <span className="text-xs text-blue-600 whitespace-nowrap">
                      {(item.photos?.length || 0) > 0 ? "Agregar otra" : "Agregar foto"}
                    </span>
                  </button>
                ))}
                {photoMatches.length === 0 && (
                  <p className="p-4 text-sm text-gray-500">
                    No se encontró un ítem con ese nombre. Probá con otra palabra.
                  </p>
                )}
              </div>
              <p className="text-xs text-gray-400">
                {photoMatches.length} resultado(s). Buscá por el nombre tal como está en el inventario.
              </p>
            </>
          )}
        </div>
      </Modal>

      <Modal
        isOpen={photoTourOpen}
        onClose={() => setPhotoTourOpen(false)}
        title="Fotos pendientes del inventario"
        size="lg"
      >
        <div className="space-y-4 p-1">
          <div className="flex items-center justify-between text-sm">
            <p>
              Faltan <b>{pendingPhotos.length}</b> ítems por fotografiar. Tomá una foto por ítem y
              seguimos con el siguiente.
            </p>
            <Button variant="ghost" size="sm" onClick={() => setPhotoTourOpen(false)}>
              Cerrar
            </Button>
          </div>

          {tourItem ? (
            <>
              <div className="rounded-lg border border-gray-200 dark:border-gray-700 p-4">
                <p className="text-xs uppercase tracking-wide text-gray-400">
                  {tourItem.section || "SIN SECCIÓN"}
                </p>
                <p className="text-lg font-semibold text-gray-900 dark:text-white">
                  {tourItem.name}
                </p>
                <p className="text-sm text-gray-500">
                  Cantidad: {tourItem.quantity} ·{" "}
                  {CATEGORY_LABELS[tourItem.category] || tourItem.category}
                </p>
                {(tourItem.repairQty || 0) > 0 && (
                  <p className="text-sm text-orange-600">
                    🔧 En taller: {tourItem.repairQty} u
                    {tourItem.repairResponsible ? ` · ${tourItem.repairResponsible}` : ""}
                  </p>
                )}
                {(tourItem.lostQty || 0) > 0 && (
                  <p className="text-sm text-red-600">❌ Perdido: {tourItem.lostQty} u</p>
                )}
                {tourItem.notes && (
                  <p className="text-xs text-gray-500 mt-1">{tourItem.notes}</p>
                )}
              </div>

              <label
                className={`flex items-center justify-center gap-2 rounded-lg px-4 py-3 text-white cursor-pointer ${
                  photoTourBusy ? "bg-gray-400" : "bg-blue-600 hover:bg-blue-700"
                }`}
              >
                <Camera className="h-5 w-5" />
                {photoTourBusy ? "Guardando foto..." : "Tomar foto"}
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  disabled={photoTourBusy}
                  onChange={(e) => {
                    uploadTourPhoto(e.target.files);
                    e.currentTarget.value = "";
                  }}
                />
              </label>

              <div className="flex justify-between gap-2">
                <Button variant="ghost" onClick={skipTourItem}>
                  Omitir este
                </Button>
                <Button variant="ghost" onClick={() => setPhotoTourOpen(false)}>
                  Cerrar
                </Button>
              </div>
            </>
          ) : photoTourSkip.size > 0 ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-700">
              Omitiste {photoTourSkip.size} ítem(s). Cerrá y volvé a abrir “Fotos” para retomarlos.
            </div>
          ) : (
            <div className="rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-700">
              Todo el inventario tiene al menos una foto. 🎉
            </div>
          )}
        </div>
      </Modal>

      <Modal isOpen={!!receivingItem} onClose={() => setReceivingItem(null)} title="Recibir en bodega">
        <div className="space-y-3 p-1">
          <div className="rounded-lg bg-green-50 border border-green-200 px-3 py-2 text-sm">
            <strong>{receivingItem?.name}</strong> · Cant: {receivingItem?.quantity}
            <p className="text-xs text-gray-600 mt-1">
              Bodega: {receivingItem?.warehouse || "—"}. Al confirmar vuelve a <strong>Disponible</strong>.
            </p>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Notas de recepción</label>
            <textarea value={receiveNotes} onChange={(e) => setReceiveNotes(e.target.value)} rows={2} className="w-full rounded-lg border px-3 py-2 text-sm" placeholder="Estado, pruebas, observaciones..." />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Fotos de recepción</label>
            <input type="file" accept="image/*" multiple onChange={(e) => uploadReceivePhoto(e.target.files)} className="text-sm" />
            {receivePhotos.length > 0 && (
              <div className="flex gap-2 mt-2 flex-wrap">
                {receivePhotos.map((p, i) => (
                  <div key={i} className="relative">
                    <img src={p} alt="recepción" className="w-16 h-16 object-cover rounded border" />
                    <button type="button" onClick={() => setReceivePhotos((prev) => prev.filter((_, idx) => idx !== i))} className="absolute -top-1 -right-1 bg-white rounded-full border p-0.5">
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setReceivingItem(null)}>Cancelar</Button>
            <Button variant="success" onClick={receiveInWarehouse} isLoading={receiveSaving}>Recibir y dar de alta</Button>
          </div>
        </div>
      </Modal>

      <InventoryFormModal
        isOpen={showAddModal || !!editingItem}
        onClose={() => {
          setShowAddModal(false);
          setEditingItem(null);
        }}
        token={token || ""}
        item={editingItem}
        onSaved={fetchItems}
      />

      <IngresoProductoModal
        isOpen={showIngreso}
        onClose={() => setShowIngreso(false)}
        onSaved={fetchItems}
        items={items}
        token={token}
      />
    </div>
  );
}

function InventoryFormModal({
  isOpen,
  onClose,
  token,
  item,
  onSaved,
}: {
  isOpen: boolean;
  onClose: () => void;
  token: string;
  item: InventoryItem | null;
  onSaved: () => void;
}) {
  const isEditing = !!item;
  const [name, setName] = useState(item?.name || "");
  const [category, setCategory] = useState(item?.category || "AUDIO");
  const [quantity, setQuantity] = useState(String(item?.quantity || 1));
  const [unitValue, setUnitValue] = useState(String((item as any)?.unitValue ?? ""));
  const [minStock, setMinStock] = useState(String((item as any)?.minStock ?? 0));
  const [status, setStatus] = useState(item?.status || "DISPONIBLE");
  const [location, setLocation] = useState(item?.location || "Bodega Cristo Rey");
  const [warehouse, setWarehouse] = useState(item?.warehouse || "Bodega Cristo Rey");
  const [section, setSection] = useState(item?.section || "");
  const [serialNumber, setSerialNumber] = useState(item?.serialNumber || "");
  const [notes, setNotes] = useState(item?.notes || "");
  const [photos, setPhotos] = useState<string[]>((item as any)?.photos || []);
  const [saving, setSaving] = useState(false);

  // Recarga los campos al abrir/editar (evita que el nombre se borre o quede el del ítem anterior).
  useEffect(() => {
    if (!isOpen) return;
    setName(item?.name || "");
    setCategory(item?.category || "AUDIO");
    setQuantity(String(item?.quantity ?? 1));
    setUnitValue(String((item as any)?.unitValue ?? ""));
    setMinStock(String((item as any)?.minStock ?? 0));
    setStatus(item?.status || "DISPONIBLE");
    setLocation(item?.location || "Bodega Cristo Rey");
    setWarehouse(item?.warehouse || "Bodega Cristo Rey");
    setSection(item?.section || "");
    setSerialNumber(item?.serialNumber || "");
    setNotes(item?.notes || "");
    setPhotos((item as any)?.photos || []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, item]);

  async function uploadPhoto(files: FileList | null) {
    if (!files) return;
    const urls: string[] = [];
    for (const file of Array.from(files)) {
      const fd = new FormData();
      fd.append("file", await compressImageFile(file));
      const res = await fetch("/api/files/upload", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      const json = await res.json();
      if (json.success) urls.push(json.data.fileUrl);
    }
    setPhotos((prev) => [...prev, ...urls]);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      const url = isEditing ? `/api/inventory/${item.id}` : "/api/inventory";
      const method = isEditing ? "PUT" : "POST";
      const res = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: name.trim(),
          category,
          quantity: parseInt(quantity) || 1,
          unitValue: unitValue === "" ? null : Number(unitValue),
          minStock: Math.max(0, parseInt(minStock) || 0),
          status,
          location,
          warehouse,
          section: section.trim() || undefined,
          serialNumber: serialNumber.trim() || undefined,
          notes: notes.trim() || undefined,
          photos,
        }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(isEditing ? "Ítem actualizado" : "Ítem creado");
        onSaved();
        onClose();
      } else {
        throw new Error(json.error || "Error");
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error al guardar");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEditing ? "Editar Ítem" : "Agregar Ítem"}
      size="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <Input
          label="Nombre"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Categoría
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as any)}
              className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500"
            >
              {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </div>
          <Input
            label="Cantidad"
            type="number"
            min="1"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
        </div>
        <Input
          label="Valor de reposición (Q) — para cargos por pérdida"
          type="number"
          min="0"
          step="0.01"
          value={unitValue}
          onChange={(e) => setUnitValue(e.target.value)}
        />
        <Input
          label="Stock mínimo (consumibles / alertas de reposición)"
          type="number"
          min="0"
          value={minStock}
          onChange={(e) => setMinStock(e.target.value)}
        />
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Estado
            </label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as any)}
              className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500"
            >
              <option value="DISPONIBLE">Disponible</option>
              <option value="ASIGNADO">Asignado</option>
              <option value="EN_REPARACION">En Reparación</option>
              <option value="DANADO">Dañado</option>
              <option value="PERDIDO">Perdido</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Bodega
            </label>
            <select
              value={warehouse}
              onChange={(e) => { setWarehouse(e.target.value); setLocation(e.target.value); }}
              className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500"
            >
              {WAREHOUSES.map((w) => (
                <option key={w} value={w}>{w}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
              Sección
            </label>
            <input
              list="section-options"
              value={section}
              onChange={(e) => setSection(e.target.value)}
              placeholder="Ej: CONSOLAS, AUDIO…"
              className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500"
            />
            <datalist id="section-options">
              {INVENTORY_SECTIONS.map((s) => <option key={s} value={s} />)}
            </datalist>
          </div>
          <Input
            label="Número de serie"
            value={serialNumber}
            onChange={(e) => setSerialNumber(e.target.value)}
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
            Descripción / Notas
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 resize-none"
            rows={2}
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
            Fotos del estado
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => uploadPhoto(e.target.files)}
              className="text-sm"
            />
            <label className="inline-flex items-center gap-2 rounded-lg border border-gray-300 dark:border-gray-600 px-3 py-2 text-sm cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800">
              <Camera className="h-4 w-4" /> Tomar foto
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  uploadPhoto(e.target.files);
                  e.currentTarget.value = "";
                }}
              />
            </label>
          </div>
          {((item?.repairQty || 0) > 0 || (item?.lostQty || 0) > 0) && (
            <p className="text-xs text-gray-500 mt-1">
              Sincronizado de la hoja:{" "}
              {(item?.repairQty || 0) > 0
                ? `${item?.repairQty} en taller${item?.repairResponsible ? ` (${item.repairResponsible})` : ""}`
                : ""}
              {(item?.repairQty || 0) > 0 && (item?.lostQty || 0) > 0 ? " · " : ""}
              {(item?.lostQty || 0) > 0 ? `${item?.lostQty} perdido(s)` : ""}
            </p>
          )}
          {photos.length > 0 && (
            <div className="flex gap-2 mt-2 flex-wrap">
              {photos.map((p, i) => (
                <div key={i} className="relative">
                  <a href={p} target="_blank" rel="noreferrer">
                    <img src={p} alt="estado" className="w-20 h-20 object-cover rounded border" />
                  </a>
                  <button
                    type="button"
                    onClick={() => setPhotos((prev) => prev.filter((_, idx) => idx !== i))}
                    className="absolute -top-1 -right-1 bg-white rounded-full border p-0.5"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="flex justify-end gap-3 pt-2">
          <Button variant="ghost" onClick={onClose} type="button">Cancelar</Button>
          <Button variant="primary" type="submit" isLoading={saving}>
            {isEditing ? "Guardar Cambios" : "Agregar Ítem"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
