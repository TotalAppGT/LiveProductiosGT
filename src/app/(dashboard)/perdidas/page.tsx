"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  AlertTriangle,
  CheckCircle2,
  FileDown,
  History,
  Loader2,
  Minus,
  PackageX,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { canManageInventory } from "@/lib/inventory-access";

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

const REASONS = [
  "No regresó del evento",
  "Se perdió durante el evento",
  "Se quebró / dañó",
  "Otro",
];

type OrderOption = {
  id: string;
  orderNumber: number;
  eventName: string;
  clientName?: string | null;
  eventDate?: string | null;
  status?: string;
};

type InventoryOption = {
  id: string;
  name: string;
  section?: string | null;
  category?: string;
  quantity: number;
  warehouse?: string | null;
  status?: string;
};

type LossRecord = {
  id: string;
  itemName: string;
  quantity: number;
  eventName: string;
  eventDate?: string | null;
  reason?: string | null;
  notes?: string | null;
  stockBefore: number;
  stockAfter: number;
  createdAt: string;
  order?: { id: string; orderNumber: number; clientName?: string | null } | null;
  reportedBy?: { id: string; name: string } | null;
  inventoryItem?: { id: string; name: string; quantity: number; section?: string | null; category?: string; warehouse?: string | null; location?: string | null } | null;
};

type CartLine = { inventoryItemId: string; quantity: number };

type LastResult = {
  eventName: string;
  totalUnits: number;
  lines: { itemName: string; quantity: number; stockBefore: number; stockAfter: number }[];
};

function fmtDate(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return date.toLocaleDateString("es-GT", { day: "2-digit", month: "short", year: "numeric" });
}

function normalize(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function todayInput() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function currentMonthInput() {
  return todayInput().slice(0, 7);
}

const selectClass =
  "block w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-3 text-base text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500";

export default function PerdidasPage() {
  const { user, token } = useAuth();
  const allowed = user ? canManageInventory({ role: user.role, position: user.position, name: user.name }) : false;

  const [orders, setOrders] = useState<OrderOption[]>([]);
  const [items, setItems] = useState<InventoryOption[]>([]);
  const [losses, setLosses] = useState<LossRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [accessError, setAccessError] = useState("");

  const [eventChoice, setEventChoice] = useState("");
  const [manualEventName, setManualEventName] = useState("");
  const [manualEventDate, setManualEventDate] = useState(todayInput());
  const [itemSearch, setItemSearch] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [reasonChoice, setReasonChoice] = useState(REASONS[0]);
  const [reasonOther, setReasonOther] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [lastResult, setLastResult] = useState<LastResult | null>(null);

  const [historySearch, setHistorySearch] = useState("");
  const [reportFrom, setReportFrom] = useState("");
  const [reportTo, setReportTo] = useState("");
  const [reportMonth, setReportMonth] = useState(currentMonthInput());
  const [downloadingReport, setDownloadingReport] = useState<string>("");

  const headers = useMemo(() => ({ Authorization: `Bearer ${token}` }), [token]);

  const loadData = useCallback(async () => {
    if (!token || !allowed) return;
    setLoading(true);
    try {
      const [optionsRes, lossesRes] = await Promise.all([
        fetch("/api/losses/options", { headers: { Authorization: `Bearer ${token}` } }),
        fetch("/api/losses?limit=200", { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      const optionsJson = await optionsRes.json();
      const lossesJson = await lossesRes.json();
      if (optionsRes.status === 403 || lossesRes.status === 403) {
        setAccessError(optionsJson.error || lossesJson.error || "No tienes permiso para gestionar pérdidas de inventario.");
        setOrders([]);
        setItems([]);
        setLosses([]);
        return;
      }
      if (!optionsJson.success) throw new Error(optionsJson.error || "Error al cargar eventos e inventario");
      if (!lossesJson.success) throw new Error(lossesJson.error || "Error al cargar pérdidas");
      setAccessError("");
      const nextItems: InventoryOption[] = optionsJson.items || [];
      setOrders(optionsJson.orders || []);
      setItems(nextItems);
      setLosses(lossesJson.data || []);
      // Ajusta el carrito si el inventario cambió mientras tanto.
      setCart((prev) =>
        prev
          .map((line) => {
            const item = nextItems.find((i) => i.id === line.inventoryItemId);
            if (!item || item.quantity <= 0) return null;
            return { ...line, quantity: Math.min(line.quantity, item.quantity) };
          })
          .filter((line): line is CartLine => !!line)
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Error al cargar datos");
    } finally {
      setLoading(false);
    }
  }, [token, allowed]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selectedOrder = orders.find((order) => order.id === eventChoice) || null;
  const cartCountById = useMemo(() => {
    const map = new Map<string, number>();
    for (const line of cart) {
      map.set(line.inventoryItemId, (map.get(line.inventoryItemId) || 0) + line.quantity);
    }
    return map;
  }, [cart]);
  const totalCartUnits = useMemo(() => cart.reduce((sum, line) => sum + line.quantity, 0), [cart]);

  const filteredItems = useMemo(() => {
    const query = normalize(itemSearch.trim());
    const list = query
      ? items.filter((item) => {
          const haystack = normalize(
            [item.name, item.section || "", item.category ? CATEGORY_LABELS[item.category] || item.category : "", item.warehouse || ""].join(" ")
          );
          return query.split(/\s+/).every((part) => haystack.includes(part));
        })
      : [...items].sort((a, b) => a.name.localeCompare(b.name));
    return list.slice(0, 40);
  }, [items, itemSearch]);

  const filteredLosses = useMemo(() => {
    const query = normalize(historySearch.trim());
    if (!query) return losses;
    return losses.filter((loss) => {
      const haystack = normalize(
        [loss.itemName, loss.eventName, loss.reason || "", loss.notes || "", loss.reportedBy?.name || "", loss.order ? `#${loss.order.orderNumber}` : ""].join(" ")
      );
      return query.split(/\s+/).every((part) => haystack.includes(part));
    });
  }, [losses, historySearch]);

  function addItemToCart(item: InventoryOption) {
    const already = cartCountById.get(item.id) || 0;
    if (already >= item.quantity) {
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
      return [...prev, { inventoryItemId: item.id, quantity: 1 }];
    });
  }

  function setLineQty(id: string, next: number) {
    const item = items.find((i) => i.id === id);
    if (!item) return;
    if (!Number.isFinite(next) || next <= 0) return;
    if (next > item.quantity) {
      toast.error(`Solo hay ${item.quantity} unidad(es) disponible(s) de "${item.name}"`);
      next = item.quantity;
    }
    setCart((prev) => prev.map((l) => (l.inventoryItemId === id ? { ...l, quantity: Math.max(1, Math.floor(next)) } : l)));
  }

  function removeLine(id: string) {
    setCart((prev) => prev.filter((l) => l.inventoryItemId !== id));
  }

  async function submitLoss() {
    if (!token || saving) return;
    if (!eventChoice) {
      toast.error("Selecciona el evento o elige “Otro evento”");
      return;
    }
    if (eventChoice === "__manual__" && !manualEventName.trim()) {
      toast.error("Escribe el nombre del evento");
      return;
    }
    if (cart.length === 0) {
      toast.error("Busca y agrega al menos un ítem del inventario");
      return;
    }
    for (const line of cart) {
      const item = items.find((i) => i.id === line.inventoryItemId);
      if (!item) {
        toast.error("Uno de los ítems ya no existe en el inventario. Quítalo de la lista.");
        return;
      }
      if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
        toast.error(`Cantidad inválida para "${item.name}"`);
        return;
      }
      if (line.quantity > item.quantity) {
        toast.error(`Solo hay ${item.quantity} unidad(es) disponible(s) de "${item.name}"`);
        return;
      }
    }
    const reason = reasonChoice === "Otro" ? reasonOther.trim() || "Otro" : reasonChoice;
    const eventLabel = selectedOrder ? selectedOrder.eventName : manualEventName.trim();
    const linesText = cart
      .map((line) => {
        const item = items.find((i) => i.id === line.inventoryItemId)!;
        return `• ${line.quantity} × ${item.name} (${item.quantity} → ${item.quantity - line.quantity})`;
      })
      .join("\n");
    const ok = window.confirm(
      `¿Registrar ${cart.length} ítem(s) como pérdida?\n\nEvento: ${eventLabel}\n${linesText}\n\nTotal: ${totalCartUnits} unidad(es). Esta acción restará del inventario real.`
    );
    if (!ok) return;

    setSaving(true);
    setLastResult(null);
    try {
      const res = await fetch("/api/losses", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({
          items: cart.map((line) => ({ inventoryItemId: line.inventoryItemId, quantity: line.quantity })),
          orderId: eventChoice === "__manual__" ? null : eventChoice,
          eventName: eventChoice === "__manual__" ? manualEventName.trim() : undefined,
          eventDate: eventChoice === "__manual__" ? manualEventDate || null : undefined,
          reason,
          notes: notes.trim() || null,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        toast.error(json?.error || "No se pudo registrar la pérdida");
        return;
      }
      const created: LossRecord[] = json.data?.losses || [];
      toast.success(json.message || "Pérdida registrada");
      setLastResult({
        eventName: created[0]?.eventName || eventLabel,
        totalUnits: created.reduce((sum, loss) => sum + loss.quantity, 0),
        lines: created.map((loss) => ({
          itemName: loss.itemName,
          quantity: loss.quantity,
          stockBefore: loss.stockBefore,
          stockAfter: loss.stockAfter,
        })),
      });
      setCart([]);
      setItemSearch("");
      setNotes("");
      await loadData();
    } catch {
      toast.error("Error de conexión al guardar la pérdida");
    } finally {
      setSaving(false);
    }
  }

  async function downloadReport(kind: "month" | "range") {
    if (!token || downloadingReport) return;
    const qs = new URLSearchParams({ format: "pdf" });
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
      const res = await fetch(`/api/losses/report?${qs.toString()}`, { headers: headers });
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
      a.download = match?.[1] || "reporte-perdidas.pdf";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success("Reporte PDF descargado");
    } catch {
      toast.error("Error al descargar el reporte");
    } finally {
      setDownloadingReport("");
    }
  }

  if (!user) return null;

  if (!allowed) {
    return (
      <div className="max-w-2xl mx-auto py-10">
        <Card variant="bordered" className="p-6 text-center">
          <AlertTriangle className="h-10 w-10 text-amber-500 mx-auto mb-3" />
          <h1 className="text-xl font-bold text-gray-900 dark:text-white">Pérdidas</h1>
          <p className="text-sm text-gray-600 dark:text-gray-400 mt-2">
            Este módulo está disponible para Dueño, Admin, Jefe y encargados de bodega/taller/inventario.
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-5 pb-12">
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="h-11 w-11 rounded-xl bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
          <PackageX className="h-6 w-6" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Pérdidas</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Registra varios ítems perdidos en un mismo evento y descuéntalos automáticamente del inventario real.
          </p>
        </div>
      </div>

      {lastResult && (
        <div className="rounded-xl border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-900/20 p-4 flex items-start gap-3">
          <CheckCircle2 className="h-5 w-5 text-green-600 dark:text-green-400 mt-0.5 shrink-0" />
          <div className="text-sm text-green-800 dark:text-green-200 min-w-0">
            <p className="font-semibold">
              Pérdida registrada correctamente · {lastResult.totalUnits} unidad(es) · Evento: {lastResult.eventName}
            </p>
            <ul className="mt-1 space-y-0.5">
              {lastResult.lines.map((line, idx) => (
                <li key={idx}>
                  {line.quantity} × {line.itemName} · Inventario: <strong>{line.stockBefore} → {line.stockAfter}</strong>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {accessError && (
        <div className="rounded-xl border border-red-200 bg-red-50 dark:bg-red-900/20 p-4 text-sm text-red-700 dark:text-red-300">
          {accessError}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[1.15fr_0.85fr] items-start">
        <Card variant="bordered">
          <div className="px-5 py-4 border-b border-gray-200 dark:border-gray-700 flex items-center gap-2">
            <span className="h-7 w-7 rounded-full bg-red-600 text-white text-sm font-bold flex items-center justify-center">+</span>
            <h2 className="font-semibold text-gray-900 dark:text-white">Registrar pérdidas</h2>
          </div>

          <div className="p-4 sm:p-5 space-y-5">
            {/* 1. Evento */}
            <section className="space-y-2">
              <div className="flex items-center gap-2">
                <span className="h-6 w-6 rounded-full bg-gray-900 dark:bg-gray-100 text-white dark:text-gray-900 text-xs font-bold flex items-center justify-center">1</span>
                <label htmlFor="lossEvent" className="text-sm font-semibold text-gray-800 dark:text-gray-200">¿En qué evento se perdió?</label>
              </div>
              <select
                id="lossEvent"
                value={eventChoice}
                onChange={(e) => setEventChoice(e.target.value)}
                className={selectClass}
                disabled={loading}
              >
                <option value="">Selecciona el evento o cuadro…</option>
                {orders.map((order) => (
                  <option key={order.id} value={order.id}>
                    #{order.orderNumber} · {order.eventName}
                    {order.clientName && !normalize(order.eventName).includes(normalize(order.clientName)) ? ` · ${order.clientName}` : ""}
                  </option>
                ))}
                <option value="__manual__">Otro evento (escribir nombre)</option>
              </select>

              {selectedOrder && (
                <div className="rounded-lg bg-gray-50 dark:bg-gray-800/60 px-3 py-2 text-sm text-gray-600 dark:text-gray-300">
                  <strong className="text-gray-900 dark:text-white">{selectedOrder.eventName}</strong>
                  {selectedOrder.clientName ? ` · Cliente: ${selectedOrder.clientName}` : ""}
                  {selectedOrder.eventDate ? ` · Fecha: ${fmtDate(selectedOrder.eventDate)}` : ""}
                </div>
              )}

              {eventChoice === "__manual__" && (
                <div className="grid gap-3 sm:grid-cols-[1.4fr_1fr]">
                  <Input
                    label="Nombre del evento *"
                    value={manualEventName}
                    onChange={(e) => setManualEventName(e.target.value)}
                    placeholder="Ej. Boda de Ana — Hotel Camino Real"
                    className="h-12 text-base"
                  />
                  <Input
                    label="Fecha del evento (opcional)"
                    type="date"
                    value={manualEventDate}
                    onChange={(e) => setManualEventDate(e.target.value)}
                    className="h-12 text-base"
                  />
                </div>
              )}
            </section>

            {/* 2. Ítems */}
            <section className="space-y-2">
              <div className="flex items-center gap-2">
                <span className="h-6 w-6 rounded-full bg-gray-900 dark:bg-gray-100 text-white dark:text-gray-900 text-xs font-bold flex items-center justify-center">2</span>
                <label htmlFor="lossItemSearch" className="text-sm font-semibold text-gray-800 dark:text-gray-200">
                  Busca y agrega los ítems perdidos
                </label>
              </div>
              <Input
                id="lossItemSearch"
                leftIcon={<Search className="h-4 w-4" />}
                value={itemSearch}
                onChange={(e) => setItemSearch(e.target.value)}
                placeholder="Escribe el nombre: consola, bocina, cable, micrófono…"
                className="h-12 text-base"
                autoComplete="off"
              />
              <div className="max-h-72 overflow-y-auto rounded-xl border border-gray-200 dark:border-gray-700 divide-y divide-gray-100 dark:divide-gray-800">
                {loading ? (
                  <div className="p-5 text-center text-sm text-gray-500 flex items-center justify-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" /> Cargando inventario…
                  </div>
                ) : filteredItems.length === 0 ? (
                  <div className="p-5 text-center text-sm text-gray-500">
                    {itemSearch.trim() ? "No se encontraron ítems con ese nombre." : "No hay ítems con inventario disponible."}
                  </div>
                ) : (
                  filteredItems.map((item) => {
                    const inCart = cartCountById.get(item.id) || 0;
                    const remaining = Math.max(0, item.quantity - inCart);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => addItemToCart(item)}
                        disabled={remaining <= 0}
                        className="w-full text-left px-3 py-3 hover:bg-blue-50 dark:hover:bg-blue-900/20 active:bg-blue-100 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-between gap-3 min-h-[54px]"
                      >
                        <span className="min-w-0">
                          <span className="block text-sm font-medium text-gray-900 dark:text-white break-words">{item.name}</span>
                          <span className="block text-xs text-gray-500 dark:text-gray-400">
                            {item.section || CATEGORY_LABELS[item.category || ""] || "Sin sección"} · {item.warehouse || "Sin bodega"}
                            {inCart > 0 ? ` · En lista: ${inCart}` : ""}
                          </span>
                        </span>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${
                            remaining <= 0
                              ? "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300"
                              : inCart > 0
                                ? "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300"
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
              {items.length > 0 && (
                <p className="text-xs text-gray-400">
                  {itemSearch.trim()
                    ? `Mostrando ${filteredItems.length} de ${items.length} ítems. Toca uno para agregarlo; toca otra vez para sumar otra unidad.`
                    : `Toca un ítem para agregarlo a la lista (${items.length} ítems disponibles). Escribe para filtrar más rápido.`}
                </p>
              )}
            </section>

            {/* 3. Lista de pérdidas */}
            <section className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="h-6 w-6 rounded-full bg-gray-900 dark:bg-gray-100 text-white dark:text-gray-900 text-xs font-bold flex items-center justify-center">3</span>
                  <span className="text-sm font-semibold text-gray-800 dark:text-gray-200">Ítems a descontar</span>
                </div>
                <span className="text-xs font-medium rounded-full bg-gray-100 dark:bg-gray-700 px-2.5 py-1 text-gray-600 dark:text-gray-300">
                  {cart.length} ítem(s) · {totalCartUnits} u
                </span>
              </div>
              {cart.length === 0 ? (
                <div className="rounded-xl border border-dashed border-gray-300 dark:border-gray-600 p-4 text-center text-sm text-gray-500">
                  Todavía no agregaste ítems. Usa el buscador de arriba.
                </div>
              ) : (
                <div className="space-y-2">
                  {cart.map((line) => {
                    const item = items.find((i) => i.id === line.inventoryItemId);
                    if (!item) return null;
                    const after = item.quantity - line.quantity;
                    return (
                      <div
                        key={line.inventoryItemId}
                        className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50/50 dark:bg-red-900/10 p-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-sm text-gray-900 dark:text-white break-words">{item.name}</p>
                            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                              {item.section || "Sin sección"} · {item.warehouse || "Sin bodega"} ·{" "}
                              <strong className={after < 0 ? "text-red-600" : "text-gray-700 dark:text-gray-300"}>
                                {item.quantity} → {after}
                              </strong>
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeLine(line.inventoryItemId)}
                            className="shrink-0 rounded-lg p-2 text-gray-500 hover:bg-white dark:hover:bg-gray-800"
                            aria-label={`Quitar ${item.name}`}
                          >
                            <Trash2 className="h-5 w-5" />
                          </button>
                        </div>
                        <div className="mt-2 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setLineQty(item.id, line.quantity - 1)}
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
                            max={item.quantity}
                            value={line.quantity}
                            onChange={(e) => setLineQty(item.id, e.target.valueAsNumber)}
                            className="h-11 w-20 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-center text-base font-bold text-gray-900 dark:text-white"
                            aria-label={`Cantidad de ${item.name}`}
                          />
                          <button
                            type="button"
                            onClick={() => setLineQty(item.id, line.quantity + 1)}
                            disabled={line.quantity >= item.quantity}
                            className="h-11 w-11 rounded-lg border border-gray-300 dark:border-gray-600 flex items-center justify-center disabled:opacity-40"
                            aria-label="Sumar una unidad"
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                          <span className="ml-1 text-xs text-gray-500 dark:text-gray-400">unidades perdidas</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* 4. Motivo y observaciones */}
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <span className="h-6 w-6 rounded-full bg-gray-900 dark:bg-gray-100 text-white dark:text-gray-900 text-xs font-bold flex items-center justify-center">4</span>
                <span className="text-sm font-semibold text-gray-800 dark:text-gray-200">Motivo y observaciones</span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="lossReason" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Motivo</label>
                  <select id="lossReason" value={reasonChoice} onChange={(e) => setReasonChoice(e.target.value)} className={selectClass}>
                    {REASONS.map((reason) => (
                      <option key={reason} value={reason}>{reason}</option>
                    ))}
                  </select>
                </div>
                {reasonChoice === "Otro" && (
                  <Input
                    label="Detalle del motivo (opcional)"
                    value={reasonOther}
                    onChange={(e) => setReasonOther(e.target.value)}
                    placeholder="Ej. se quedó en la bodega del salón"
                    className="h-12 text-base"
                  />
                )}
              </div>
              <div>
                <label htmlFor="lossNotes" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Observaciones (opcional)</label>
                <textarea
                  id="lossNotes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                  maxLength={1000}
                  placeholder="Ej. se revisó con el equipo y no apareció"
                  className={`${selectClass} min-h-[72px] resize-y`}
                />
              </div>
            </section>

            <Button
              type="button"
              variant="danger"
              size="lg"
              className="w-full min-h-[56px] text-base font-semibold"
              onClick={submitLoss}
              isLoading={saving}
              disabled={cart.length === 0}
              leftIcon={<PackageX className="h-5 w-5" />}
            >
              {saving
                ? "Guardando…"
                : cart.length > 0
                  ? `Registrar ${cart.length} ítem(s) y descontar inventario`
                  : "Registrar pérdida y descontar inventario"}
            </Button>
            <p className="text-xs text-gray-500 dark:text-gray-400 text-center">
              Las cantidades se restan del inventario real y quedan registradas en la bitácora con usuario, fecha y evento.
            </p>
          </div>
        </Card>

        <div className="space-y-5">
          <Card variant="bordered">
            <div className="px-4 sm:px-5 py-4 border-b border-gray-200 dark:border-gray-700 flex items-center gap-2">
              <FileDown className="h-5 w-5 text-red-600" />
              <h2 className="font-semibold text-gray-900 dark:text-white">Reporte PDF de pérdidas</h2>
            </div>
            <div className="p-4 space-y-3">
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
                    type="button"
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
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Por fechas</p>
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
                  type="button"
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
                El PDF incluye detalle por fecha, evento, ítem, cantidad, motivo, quién registró y resumen por ítem.
              </p>
            </div>
          </Card>

          <Card variant="bordered">
            <div className="px-4 sm:px-5 py-4 border-b border-gray-200 dark:border-gray-700 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <History className="h-5 w-5 text-gray-500" />
                <h2 className="font-semibold text-gray-900 dark:text-white">Pérdidas registradas</h2>
              </div>
              <span className="text-xs font-medium rounded-full bg-gray-100 dark:bg-gray-700 px-2.5 py-1 text-gray-600 dark:text-gray-300">
                {losses.length} registro(s)
              </span>
            </div>
            <div className="p-4 space-y-3">
              <Input
                leftIcon={<Search className="h-4 w-4" />}
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Buscar por ítem, evento o motivo…"
                className="h-11 text-base"
                autoComplete="off"
              />
              {loading ? (
                <div className="p-6 text-center text-sm text-gray-500 flex items-center justify-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" /> Cargando…
                </div>
              ) : filteredLosses.length === 0 ? (
                <div className="p-6 text-center text-sm text-gray-500">
                  {losses.length === 0 ? "Todavía no hay pérdidas registradas." : "No hay registros que coincidan con la búsqueda."}
                </div>
              ) : (
                <div className="space-y-3 max-h-[560px] overflow-y-auto pr-1">
                  {filteredLosses.map((loss) => (
                    <div key={loss.id} className="rounded-xl border border-gray-200 dark:border-gray-700 p-3 bg-gray-50/60 dark:bg-gray-800/40">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold text-sm text-gray-900 dark:text-white break-words">{loss.itemName}</p>
                          <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 break-words">
                            {loss.eventName}
                            {loss.order ? ` · Cuadro #${loss.order.orderNumber}` : ""}
                          </p>
                        </div>
                        <span className="shrink-0 rounded-full bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300 px-2.5 py-1 text-xs font-bold">
                          −{loss.quantity} u
                        </span>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
                        <span>{fmtDate(loss.createdAt)}</span>
                        <span>Inventario: {loss.stockBefore} → {loss.stockAfter}</span>
                        {loss.reportedBy?.name && <span>Registró: {loss.reportedBy.name}</span>}
                        {loss.eventDate && <span>Evento: {fmtDate(loss.eventDate)}</span>}
                      </div>
                      {(loss.reason || loss.notes) && (
                        <p className="mt-2 text-xs text-gray-600 dark:text-gray-300 break-words">
                          {loss.reason ? <strong>{loss.reason}</strong> : null}
                          {loss.reason && loss.notes ? " · " : ""}
                          {loss.notes || ""}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
