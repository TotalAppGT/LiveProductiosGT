"use client";

import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { PackagePlus, Search, X, CheckCircle2 } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { INVENTORY_SECTIONS, DEFAULT_WAREHOUSE, categoryForSection } from "@/lib/inventory";

const WAREHOUSE_OPTIONS = ["Bodega Cristo Rey", "Casa Nómada"];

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

function norm(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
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

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
  items: any[];
  token: string | null;
}

export default function IngresoProductoModal({ isOpen, onClose, onSaved, items, token }: Props) {
  const [mode, setMode] = useState<"existente" | "nuevo">("existente");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [name, setName] = useState("");
  const [section, setSection] = useState("");
  const [warehouse, setWarehouse] = useState(DEFAULT_WAREHOUSE);
  const [unitValue, setUnitValue] = useState("");
  const [minStock, setMinStock] = useState("");
  const [serialNumber, setSerialNumber] = useState("");
  const [notes, setNotes] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [allItems, setAllItems] = useState<any[]>([]);

  useEffect(() => {
    if (!isOpen || !token) return;
    let cancelled = false;
    fetch("/api/inventory?limit=1000&thumb=1", { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((j) => { if (!cancelled && j?.success) setAllItems(j.data || []); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [isOpen, token]);

  const sourceItems = allItems.length ? allItems : items;

  useEffect(() => {
    if (!isOpen) return;
    setMode("existente");
    setSearch("");
    setSelectedId("");
    setQuantity("1");
    setName("");
    setSection("");
    setWarehouse(DEFAULT_WAREHOUSE);
    setUnitValue("");
    setMinStock("");
    setSerialNumber("");
    setNotes("");
    setPhotos([]);
    setSaving(false);
  }, [isOpen]);

  const selected = useMemo(() => sourceItems.find((i) => i.id === selectedId) || null, [sourceItems, selectedId]);

  const filtered = useMemo(() => {
    const q = norm(search);
    const list = [...sourceItems].sort((a, b) => String(a.name).localeCompare(String(b.name)));
    if (!q) return list.slice(0, 40);
    return list
      .filter((i) =>
        norm([i.name, i.section || "", i.warehouse || ""].filter(Boolean).join(" ")).includes(q)
      )
      .slice(0, 40);
  }, [sourceItems, search]);

  const similarNew = useMemo(() => {
    const q = norm(name);
    if (mode !== "nuevo" || q.length < 4) return [];
    const tokens = q.split(" ").filter((t) => t.length >= 3);
    return sourceItems
      .map((i) => {
        const n = norm(i.name || "");
        const hits = tokens.filter((t) => n.includes(t)).length;
        return { item: i, hits, exact: n === q };
      })
      .filter((x) => x.exact || x.hits >= Math.max(1, Math.ceil(tokens.length * 0.6)))
      .sort((a, b) => Number(b.exact) - Number(a.exact) || b.hits - a.hits)
      .slice(0, 4);
  }, [sourceItems, name, mode]);

  const autoCategory = section ? categoryForSection(section) : "OTRO";
  const qtyNum = Number(quantity);
  const qtyValid = Number.isInteger(qtyNum) && qtyNum > 0;
  const afterExisting = selected && qtyValid ? (selected.quantity || 0) + qtyNum : null;

  async function addPhotos(files: FileList | null) {
    if (!files || files.length === 0) return;
    try {
      const urls = await Promise.all(Array.from(files).map(compressImage));
      setPhotos((prev) => [...prev, ...urls].slice(0, 5));
    } catch {
      toast.error("No se pudo procesar la foto");
    }
  }

  function pickExisting(item: any) {
    setMode("existente");
    setSelectedId(item.id);
    setSearch("");
  }

  async function submit() {
    if (!token || saving) return;
    if (!qtyValid) {
      toast.error("La cantidad debe ser un número entero mayor a 0");
      return;
    }
    if (mode === "existente" && !selected) {
      toast.error("Busca y selecciona el producto existente");
      return;
    }
    if (mode === "nuevo" && !name.trim()) {
      toast.error("Escribe la descripción del producto nuevo");
      return;
    }
    setSaving(true);
    try {
      const body =
        mode === "existente"
          ? {
              mode,
              inventoryItemId: selectedId,
              quantity: qtyNum,
              warehouse,
              notes: notes.trim() || undefined,
              photos,
            }
          : {
              mode,
              name: name.trim(),
              section: section || null,
              quantity: qtyNum,
              warehouse,
              unitValue: unitValue.trim() || undefined,
              minStock: minStock.trim() || undefined,
              serialNumber: serialNumber.trim() || undefined,
              notes: notes.trim() || undefined,
              photos,
            };
      const res = await fetch("/api/inventory/ingreso", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        toast.error(json?.error || "No se pudo registrar el ingreso");
        return;
      }
      toast.success(json.message || "Ingreso registrado");
      onSaved();
      onClose();
    } catch {
      toast.error("Error de conexión al registrar el ingreso");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Ingreso de producto al inventario" size="xl">
      <div className="space-y-4 p-1 max-h-[75vh] overflow-y-auto">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setMode("existente")}
            className={`rounded-xl border-2 p-3 text-left transition-colors ${
              mode === "existente"
                ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-900/20"
                : "border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800"
            }`}
          >
            <p className="font-semibold text-sm text-gray-900 dark:text-white">Producto ya existe</p>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">Sumar cantidad a un ítem del inventario</p>
          </button>
          <button
            type="button"
            onClick={() => setMode("nuevo")}
            className={`rounded-xl border-2 p-3 text-left transition-colors ${
              mode === "nuevo"
                ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-900/20"
                : "border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800"
            }`}
          >
            <p className="font-semibold text-sm text-gray-900 dark:text-white">Producto nuevo</p>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">Crear el ítem con su descripción real</p>
          </button>
        </div>

        {mode === "existente" ? (
          <div className="space-y-2">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">Buscar producto</label>
            {selected ? (
              <div className="rounded-xl border border-emerald-300 bg-emerald-50 dark:bg-emerald-900/20 p-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-gray-900 dark:text-white break-words">{selected.name}</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    {selected.section || "Sin sección"} · {selected.warehouse || "Sin bodega"} ·{" "}
                    <strong className="text-gray-700 dark:text-gray-200">
                      {selected.quantity} disponibles{afterExisting !== null ? ` → ${afterExisting}` : ""}
                    </strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedId("")}
                  className="shrink-0 rounded-lg p-2 text-gray-500 hover:bg-white dark:hover:bg-gray-800"
                  aria-label="Cambiar producto"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            ) : (
              <>
                <Input
                  leftIcon={<Search className="h-4 w-4" />}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Escribe la descripción del producto: consola, bocina, cable…"
                  className="h-12 text-base"
                  autoComplete="off"
                />
                <div className="max-h-56 overflow-y-auto rounded-xl border border-gray-200 dark:border-gray-700 divide-y divide-gray-100 dark:divide-gray-800">
                  {filtered.length === 0 ? (
                    <p className="p-4 text-sm text-gray-500 text-center">
                      No se encontró. Si es un producto nuevo, usa la opción &quot;Producto nuevo&quot;.
                    </p>
                  ) : (
                    filtered.map((item: any) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSelectedId(item.id)}
                        className="w-full text-left px-3 py-2.5 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 flex items-center justify-between gap-3"
                      >
                        <span className="min-w-0">
                          <span className="block text-sm font-medium text-gray-900 dark:text-white break-words">{item.name}</span>
                          <span className="block text-xs text-gray-500">{item.section || "Sin sección"} · {item.warehouse || "—"}</span>
                        </span>
                        <span className="shrink-0 rounded-full bg-gray-100 dark:bg-gray-700 px-2 py-0.5 text-xs font-semibold text-gray-700 dark:text-gray-200">
                          {item.quantity} disp.
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <Input
              label="Descripción del producto nuevo *"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej: Cable XLR 10 metros, Consola Yamaha MG16, Par LED RGB con cable ac…"
              className="h-12 text-base"
              hint="Usa la descripción completa y real: es la que se usa en cuadros, taller, pérdidas y reportes."
            />
            {similarNew.length > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-900/20 p-3">
                <p className="text-xs font-semibold text-amber-800 dark:text-amber-200 mb-1">
                  Ya existen productos con descripción parecida. Revisa antes de crear uno nuevo:
                </p>
                <div className="space-y-1">
                  {similarNew.map(({ item }: any) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => pickExisting(item)}
                      className="block w-full text-left text-xs text-amber-900 dark:text-amber-100 hover:underline break-words"
                    >
                      • {item.name} ({item.quantity} disp.) — tocar para sumar a este producto
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Sección del inventario</label>
                <select
                  value={section}
                  onChange={(e) => setSection(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-3 text-base text-gray-900 dark:text-white"
                >
                  <option value="">Sin sección</option>
                  {INVENTORY_SECTIONS.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
                <p className="text-xs text-gray-500 mt-1">Categoría automática: {CATEGORY_LABELS[autoCategory] || autoCategory}</p>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Bodega / ubicación</label>
                <select
                  value={warehouse}
                  onChange={(e) => setWarehouse(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-3 text-base text-gray-900 dark:text-white"
                >
                  {WAREHOUSE_OPTIONS.map((w) => (
                    <option key={w} value={w}>{w}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Input
                label="Valor de reposición (Q) opcional"
                type="number"
                min="0"
                step="0.01"
                value={unitValue}
                onChange={(e) => setUnitValue(e.target.value)}
                className="h-11 text-base"
              />
              <Input
                label="Stock mínimo (alerta) opcional"
                type="number"
                min="0"
                step="1"
                value={minStock}
                onChange={(e) => setMinStock(e.target.value)}
                className="h-11 text-base"
              />
              <Input
                label="Número de serie (opcional)"
                value={serialNumber}
                onChange={(e) => setSerialNumber(e.target.value)}
                className="h-11 text-base"
              />
            </div>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Input
              label="Cantidad que ingresa *"
              type="number"
              min="1"
              step="1"
              inputMode="numeric"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="h-12 text-base"
            />
            {mode === "existente" && selected && (
              <p className="text-xs text-gray-600 dark:text-gray-300 mt-1">
                Stock: <strong>{selected.quantity}</strong> → <strong>{afterExisting ?? "—"}</strong>
              </p>
            )}
          </div>
          {mode === "existente" && (
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Bodega destino</label>
              <select
                value={warehouse}
                onChange={(e) => setWarehouse(e.target.value)}
                className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-3 text-base text-gray-900 dark:text-white"
              >
                {Array.from(new Set([selected?.warehouse, ...WAREHOUSE_OPTIONS].filter(Boolean))).map((w: any) => (
                  <option key={w} value={w}>{w}</option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
            Notas / proveedor / factura (opcional)
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            maxLength={1000}
            placeholder="Ej: compra factura #123, proveedor X, ingreso por reposición…"
            className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2.5 text-base text-gray-900 dark:text-white"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Fotos (opcional)</label>
          <input type="file" accept="image/*" multiple onChange={(e) => addPhotos(e.target.files)} className="text-sm" />
          {photos.length > 0 && (
            <div className="flex gap-2 mt-2 flex-wrap">
              {photos.map((p, idx) => (
                <div key={idx} className="relative">
                  <img src={p} alt="producto" className="w-16 h-16 object-cover rounded border" />
                  <button
                    type="button"
                    onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                    className="absolute -top-1 -right-1 bg-white rounded-full border p-0.5"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-lg bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800 p-3 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2">
          <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
          <p>
            Al guardar se registra el movimiento de <strong>ENTRADA</strong> y la bitácora. El producto queda disponible de
            inmediato en Inventario, Taller, Pérdidas, Cuadros y reportes con esta misma descripción.
          </p>
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button onClick={submit} isLoading={saving} leftIcon={<PackagePlus className="h-4 w-4" />}>
            {mode === "existente"
              ? `Registrar ingreso${selected && qtyValid ? ` (+${qtyNum})` : ""}`
              : "Crear producto e ingresar"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
