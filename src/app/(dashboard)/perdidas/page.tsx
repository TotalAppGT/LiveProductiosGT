"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  AlertTriangle,
  CheckCircle2,
  History,
  Loader2,
  PackageX,
  Search,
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
  const [selectedItemId, setSelectedItemId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [reasonChoice, setReasonChoice] = useState(REASONS[0]);
  const [reasonOther, setReasonOther] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [lastResult, setLastResult] = useState<{ itemName: string; quantity: number; stockBefore: number; stockAfter: number; eventName: string } | null>(null);

  const [historySearch, setHistorySearch] = useState("");

  const headers = useMemo(
    () => ({ Authorization: `Bearer ${token}` }),
    [token]
  );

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
      setOrders(optionsJson.orders || []);
      setItems(optionsJson.items || []);
      setLosses(lossesJson.data || []);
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
  const selectedItem = items.find((item) => item.id === selectedItemId) || null;
  const qtyNumber = Number(quantity);
  const qtyValid = Number.isInteger(qtyNumber) && qtyNumber > 0;
  const stockAfter = selectedItem && qtyValid ? selectedItem.quantity - qtyNumber : null;

  const filteredItems = useMemo(() => {
    const query = normalize(itemSearch.trim());
    const list = query
      ? items.filter((item) => {
          const haystack = normalize(
            [item.name, item.section || "", item.category ? CATEGORY_LABELS[item.category] || item.category : "", item.warehouse || ""].join(" ")
          );
          return query.split(/\s+/).every((part) => haystack.includes(part));
        })
      : items;
    return list.slice(0, 30);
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

  function resetItemSelection() {
    setSelectedItemId("");
    setItemSearch("");
    setQuantity("1");
    setNotes("");
    setReasonChoice(REASONS[0]);
    setReasonOther("");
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
    if (!selectedItem) {
      toast.error("Busca y selecciona el ítem que se perdió");
      return;
    }
    if (!qtyValid) {
      toast.error("La cantidad debe ser un número entero mayor a 0");
      return;
    }
    if (qtyNumber > selectedItem.quantity) {
      toast.error(`Solo hay ${selectedItem.quantity} unidad(es) disponible(s) de "${selectedItem.name}"`);
      return;
    }
    const reason = reasonChoice === "Otro" ? reasonOther.trim() || "Otro" : reasonChoice;
    const eventLabel = selectedOrder ? selectedOrder.eventName : manualEventName.trim();
    const ok = window.confirm(
      `¿Registrar la pérdida?\n\nEvento: ${eventLabel}\nÍtem: ${selectedItem.name}\nCantidad: ${qtyNumber}\nInventario: ${selectedItem.quantity} → ${selectedItem.quantity - qtyNumber}\n\nEsta acción restará ${qtyNumber} unidad(es) del inventario real.`
    );
    if (!ok) return;

    setSaving(true);
    setLastResult(null);
    try {
      const res = await fetch("/api/losses", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({
          inventoryItemId: selectedItem.id,
          quantity: qtyNumber,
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
      const loss = json.data?.loss as LossRecord;
      toast.success(json.message || "Pérdida registrada");
      setLastResult({
        itemName: loss.itemName,
        quantity: loss.quantity,
        stockBefore: loss.stockBefore,
        stockAfter: loss.stockAfter,
        eventName: loss.eventName,
      });
      resetItemSelection();
      await loadData();
    } catch {
      toast.error("Error de conexión al guardar la pérdida");
    } finally {
      setSaving(false);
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
            Registra lo que se perdió en cada evento y descuenta automáticamente del inventario real.
          </p>
        </div>
      </div>

      {lastResult && (
        <div className="rounded-xl border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-900/20 p-4 flex items-start gap-3">
          <CheckCircle2 className="h-5 w-5 text-green-600 dark:text-green-400 mt-0.5 shrink-0" />
          <div className="text-sm text-green-800 dark:text-green-200">
            <p className="font-semibold">Pérdida registrada correctamente</p>
            <p>
              {lastResult.quantity} × {lastResult.itemName} · Evento: {lastResult.eventName} · Inventario:{" "}
              <strong>{lastResult.stockBefore} → {lastResult.stockAfter}</strong>
            </p>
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
            <h2 className="font-semibold text-gray-900 dark:text-white">Registrar una pérdida</h2>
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

            {/* 2. Ítem */}
            <section className="space-y-2">
              <div className="flex items-center gap-2">
                <span className="h-6 w-6 rounded-full bg-gray-900 dark:bg-gray-100 text-white dark:text-gray-900 text-xs font-bold flex items-center justify-center">2</span>
                <label htmlFor="lossItemSearch" className="text-sm font-semibold text-gray-800 dark:text-gray-200">Buscar el ítem perdido</label>
              </div>

              {selectedItem ? (
                <div className="rounded-xl border-2 border-red-200 dark:border-red-800 bg-red-50/50 dark:bg-red-900/10 p-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900 dark:text-white break-words">{selectedItem.name}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                      {selectedItem.section || "Sin sección"} · {selectedItem.warehouse || "Sin bodega"} ·{" "}
                      <strong className="text-gray-700 dark:text-gray-300">{selectedItem.quantity} disponibles</strong>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedItemId("")}
                    className="shrink-0 rounded-lg p-2 text-gray-500 hover:bg-white dark:hover:bg-gray-800"
                    aria-label="Cambiar ítem"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              ) : (
                <>
                  <Input
                    id="lossItemSearch"
                    leftIcon={<Search className="h-4 w-4" />}
                    value={itemSearch}
                    onChange={(e) => setItemSearch(e.target.value)}
                    placeholder="Escribe el nombre: consola, bocina, cable, micrófono…"
                    className="h-12 text-base"
                    autoComplete="off"
                  />
                  <div className="max-h-64 overflow-y-auto rounded-xl border border-gray-200 dark:border-gray-700 divide-y divide-gray-100 dark:divide-gray-800">
                    {loading ? (
                      <div className="p-5 text-center text-sm text-gray-500 flex items-center justify-center gap-2">
                        <Loader2 className="h-4 w-4 animate-spin" /> Cargando inventario…
                      </div>
                    ) : filteredItems.length === 0 ? (
                      <div className="p-5 text-center text-sm text-gray-500">
                        {itemSearch.trim() ? "No se encontraron ítems con ese nombre." : "No hay ítems con inventario disponible."}
                      </div>
                    ) : (
                      filteredItems.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setSelectedItemId(item.id);
                            setQuantity("1");
                          }}
                          className="w-full text-left px-3 py-3 hover:bg-blue-50 dark:hover:bg-blue-900/20 active:bg-blue-100 flex items-center justify-between gap-3 min-h-[52px]"
                        >
                          <span className="min-w-0">
                            <span className="block text-sm font-medium text-gray-900 dark:text-white break-words">{item.name}</span>
                            <span className="block text-xs text-gray-500 dark:text-gray-400">
                              {item.section || CATEGORY_LABELS[item.category || ""] || "Sin sección"} · {item.warehouse || "Sin bodega"}
                            </span>
                          </span>
                          <span className="shrink-0 rounded-full bg-gray-100 dark:bg-gray-700 px-2.5 py-1 text-xs font-semibold text-gray-700 dark:text-gray-200">
                            {item.quantity} disp.
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                  {items.length > 0 && filteredItems.length > 0 && (
                    <p className="text-xs text-gray-400">
                      Mostrando {filteredItems.length} de {items.length} ítems. Escribe para filtrar más rápido.
                    </p>
                  )}
                </>
              )}
            </section>

            {/* 3. Cantidad y motivo */}
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <span className="h-6 w-6 rounded-full bg-gray-900 dark:bg-gray-100 text-white dark:text-gray-900 text-xs font-bold flex items-center justify-center">3</span>
                <span className="text-sm font-semibold text-gray-800 dark:text-gray-200">Cantidad perdida y motivo</span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Input
                    label="Cantidad perdida *"
                    type="number"
                    min={1}
                    max={selectedItem?.quantity || 1}
                    step={1}
                    inputMode="numeric"
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="h-12 text-base"
                  />
                  {selectedItem && (
                    <p className={`mt-1 text-sm font-medium ${stockAfter !== null && stockAfter < 0 ? "text-red-600" : "text-gray-600 dark:text-gray-300"}`}>
                      Inventario: {selectedItem.quantity} → queda(n) {stockAfter !== null ? stockAfter : "—"}
                    </p>
                  )}
                </div>
                <div>
                  <label htmlFor="lossReason" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Motivo</label>
                  <select id="lossReason" value={reasonChoice} onChange={(e) => setReasonChoice(e.target.value)} className={selectClass}>
                    {REASONS.map((reason) => (
                      <option key={reason} value={reason}>{reason}</option>
                    ))}
                  </select>
                </div>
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
              leftIcon={<PackageX className="h-5 w-5" />}
            >
              {saving ? "Guardando…" : "Registrar pérdida y descontar inventario"}
            </Button>
            <p className="text-xs text-gray-500 dark:text-gray-400 text-center">
              La cantidad se resta del inventario real y queda registrada en la bitácora con usuario, fecha y evento.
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
              <div className="space-y-3 max-h-[640px] overflow-y-auto pr-1">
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
  );
}
