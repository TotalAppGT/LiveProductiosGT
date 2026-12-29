"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ShieldCheck, Plus, FileText, Share2, MapPin, Loader2, Camera, Check, Trash2, Sparkles, AlertTriangle } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/contexts/AuthContext";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import CameraCaptureButton from "@/components/vehicles/CameraCaptureButton";
import SignaturePad from "@/components/vehicles/SignaturePad";
import { sharePdfNative } from "@/lib/share-pdf";
import {
  INSPECTION_GROUPS,
  INSPECTION_ITEMS,
  INSPECTION_PHOTO_COUNT,
  INSPECTION_PHOTO_LABELS,
  buildDetail,
  evaluateInspection,
  type InspectionStatus,
} from "@/lib/inspection-360";
import { INSPECTION_PHOTO_HELP } from "@/lib/vehicle-photo-labels";

const selectClass = "w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-3 text-base text-gray-900 dark:text-white";
const FUEL_LEVELS = ["Lleno", "3/4", "1/2", "1/4", "Reserva"];
const SEM_STYLE: Record<string, string> = {
  VERDE: "bg-emerald-100 text-emerald-800 border-emerald-300",
  AMARILLO: "bg-amber-100 text-amber-800 border-amber-300",
  ROJO: "bg-red-100 text-red-800 border-red-300",
};
const SEM_DOT: Record<string, string> = { VERDE: "🟢", AMARILLO: "🟡", ROJO: "🔴" };
const STATUS_BTN: Record<InspectionStatus, string> = {
  OK: "bg-emerald-600 text-white border-emerald-600",
  OBSERVACION: "bg-amber-500 text-white border-amber-500",
  CRITICO: "bg-red-600 text-white border-red-600",
};
const STATUS_LABEL: Record<InspectionStatus, string> = { OK: "Bien", OBSERVACION: "Observación", CRITICO: "Crítico" };
const UTIL_LABEL: Record<string, string> = { APTO: "Apto para uso", APTO_CON_OBSERVACIONES: "Apto con observaciones", NO_APTO: "No apto" };
const UTIL_STYLE: Record<string, string> = {
  APTO: "bg-emerald-100 text-emerald-800 border-emerald-300",
  APTO_CON_OBSERVACIONES: "bg-amber-100 text-amber-800 border-amber-300",
  NO_APTO: "bg-red-100 text-red-800 border-red-300",
};
const RISK_LABEL: Record<string, string> = { BAJO: "Riesgo bajo", MEDIO: "Riesgo medio", ALTO: "Riesgo alto", CRITICO: "Riesgo crítico" };
const RISK_STYLE: Record<string, string> = {
  BAJO: "bg-emerald-100 text-emerald-800 border-emerald-300",
  MEDIO: "bg-amber-100 text-amber-800 border-amber-300",
  ALTO: "bg-red-100 text-red-800 border-red-300",
  CRITICO: "bg-red-200 text-red-900 border-red-400",
};
const GRAV_STYLE: Record<string, string> = {
  LEVE: "bg-emerald-100 text-emerald-700",
  MODERADO: "bg-amber-100 text-amber-800",
  GRAVE: "bg-red-100 text-red-700",
};

type ExtraPhoto = { id: string; url: string; note: string };

function fmt(value?: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString("es-GT", { timeZone: "America/Guatemala", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

type ItemState = { status: InspectionStatus; note: string };
function initialChecklist(): Record<string, ItemState> {
  const out: Record<string, ItemState> = {};
  for (const it of INSPECTION_ITEMS) out[it.key] = { status: "OK", note: "" };
  return out;
}

export default function Inspeccion360Page() {
  const { token } = useAuth();
  const [inspections, setInspections] = useState<any[]>([]);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [drivers, setDrivers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showNew, setShowNew] = useState(false);
  const [active, setActive] = useState<any | null>(null);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [vehicleFilter, setVehicleFilter] = useState("");

  // Formulario
  const [vehicleId, setVehicleId] = useState("");
  const [responsibleName, setResponsibleName] = useState("");
  const [km, setKm] = useState("");
  const [fuel, setFuel] = useState("Lleno");
  const [checklist, setChecklist] = useState<Record<string, ItemState>>(initialChecklist);
  const [photos, setPhotos] = useState<(string | null)[]>(Array(INSPECTION_PHOTO_COUNT).fill(null));
  const [photoNotes, setPhotoNotes] = useState<string[]>(Array(INSPECTION_PHOTO_COUNT).fill(""));
  const [extraPhotos, setExtraPhotos] = useState<ExtraPhoto[]>([]);
  const [observaciones, setObservaciones] = useState("");
  const [signature, setSignature] = useState<string | null>(null);
  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);

  const fetchData = useCallback(async (opts?: { silent?: boolean }) => {
    if (!token) return;
    if (!opts?.silent) setLoading(true);
    try {
      const [iRes, vRes, dRes] = await Promise.all([
        fetch("/api/vehicle-inspections", { headers: { Authorization: `Bearer ${token}` } }),
        fetch("/api/vehicles?limit=200", { headers: { Authorization: `Bearer ${token}` } }),
        fetch("/api/vehicle-drivers", { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      const [iJson, vJson, dJson] = await Promise.all([iRes.json(), vRes.json(), dRes.json()]);
      if (iJson.success) setInspections(iJson.data || []);
      if (vJson.success) setVehicles(vJson.data || []);
      if (dJson.success) setDrivers(dJson.data || []);
    } catch { toast.error("Error al cargar inspecciones"); } finally { if (!opts?.silent) setLoading(false); }
  }, [token]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const generalVehicles = useMemo(() => vehicles.filter((v) => String(v.fleet || "GENERAL").toUpperCase() !== "LUXURY"), [vehicles]);

  const detailPreview = useMemo(() => buildDetail(checklist), [checklist]);
  const evaluation = useMemo(() => evaluateInspection(detailPreview), [detailPreview]);

  function resetForm() {
    setVehicleId(""); setResponsibleName(""); setKm(""); setFuel("Lleno");
    setChecklist(initialChecklist()); setPhotos(Array(INSPECTION_PHOTO_COUNT).fill(null));
    setPhotoNotes(Array(INSPECTION_PHOTO_COUNT).fill("")); setExtraPhotos([]);
    setObservaciones(""); setSignature(null); setLat(null); setLng(null);
  }

  function addExtraPhoto(url: string) {
    setExtraPhotos((prev) => [...prev, { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, url, note: "" }]);
  }
  function updateExtraPhoto(id: string, patch: Partial<ExtraPhoto>) {
    setExtraPhotos((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  }
  function removeExtraPhoto(id: string) {
    setExtraPhotos((prev) => prev.filter((p) => p.id !== id));
  }
  function setPhotoNote(idx: number, note: string) {
    setPhotoNotes((prev) => prev.map((n, i) => (i === idx ? note : n)));
  }

  function onSelectVehicle(id: string) {
    setVehicleId(id);
    const v = generalVehicles.find((x) => x.id === id);
    if (v?.mileage != null) setKm(String(v.mileage));
  }

  function setItem(key: string, patch: Partial<ItemState>) {
    setChecklist((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));
  }

  function setGroupAll(groupKey: string, status: InspectionStatus) {
    const group = INSPECTION_GROUPS.find((g) => g.key === groupKey);
    if (!group) return;
    setChecklist((prev) => {
      const next = { ...prev };
      for (const it of group.items) next[it.key] = { status, note: status === "OK" ? "" : next[it.key]?.note || "" };
      return next;
    });
  }

  function getGps() {
    if (!navigator.geolocation) return toast.error("GPS no disponible");
    navigator.geolocation.getCurrentPosition(
      (pos) => { setLat(pos.coords.latitude); setLng(pos.coords.longitude); toast.success("Ubicación capturada"); },
      () => toast.error("No se pudo obtener la ubicación"),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  async function saveInspection() {
    const v = generalVehicles.find((x) => x.id === vehicleId);
    if (!v) return toast.error("Selecciona el vehículo");
    if (!responsibleName) return toast.error("Selecciona el responsable / piloto");
    if (!km || Number(km) < 0) return toast.error("Ingresa el kilometraje");
    const missingNote = INSPECTION_ITEMS.find((it) => {
      const st = checklist[it.key]?.status || "OK";
      return st !== "OK" && !(checklist[it.key]?.note || "").trim();
    });
    if (missingNote) return toast.error(`Describe la observación o problema de "${missingNote.label}"`);
    if (photos.some((p) => !p)) return toast.error(`Toma las ${INSPECTION_PHOTO_COUNT} fotos base de la inspección (4 lados, 4 esquinas, interior y tablero/KM)`);
    if (!signature) return toast.error("Falta la firma del responsable de la inspección");
    const photoDetails = [
      ...photos.map((url, i) => ({
        url: url!,
        label: INSPECTION_PHOTO_LABELS[i] || `Foto ${i + 1}`,
        note: (photoNotes[i] || "").trim() || undefined,
      })),
      ...extraPhotos.map((p, i) => ({
        url: p.url,
        label: `Adicional ${i + 1}`,
        note: p.note.trim() || undefined,
      })),
    ];
    setSaving(true);
    try {
      const res = await fetch("/api/vehicle-inspections", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          vehicleId: v.id, responsibleName, km, fuel, observaciones: observaciones.trim() || undefined,
          photos: photoDetails.map((p) => p.url), photoDetails,
          signature: signature || undefined, lat, lng,
          checklist: Object.fromEntries(Object.entries(checklist).map(([k, val]) => [k, { status: val.status, note: val.note.trim() || undefined }])),
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) { toast.error(json?.error || "No se pudo guardar la inspección"); return; }
      toast.success(json.message || "Inspección 360 registrada");
      setShowNew(false);
      resetForm();
      await fetchData({ silent: true });
      if (json.data?.id) openDetail({ id: json.data.id });
    } catch { toast.error("Error de conexión"); } finally { setSaving(false); }
  }

  function openDetail(row: any) {
    setActive({ ...row, _loading: true });
    fetch(`/api/vehicle-inspections/${row.id}`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((j) => setActive(j.success ? j.data : row))
      .catch(() => setActive(row));
  }

  const inspectionPlates = useMemo(
    () => Array.from(new Set(inspections.map((i) => String(i.plate || "").toUpperCase()).filter(Boolean))).sort(),
    [inspections]
  );

  const filtered = inspections.filter((i) => {
    if (vehicleFilter && String(i.plate || "").toUpperCase() !== vehicleFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return [i.plate, i.vehicleName, i.code, i.responsibleName, i.semaforo, i.criticos].filter(Boolean).join(" ").toLowerCase().includes(q);
  });

  if (loading) return <div className="p-8 text-center text-gray-500 flex items-center justify-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Cargando inspecciones…</div>;

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto">
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><ShieldCheck className="w-6 h-6" /> Inspección 360</h1>
          <p className="text-sm text-gray-500">Inspección general del estado del vehículo (no es salida). Checklist con semáforo, fotos ilimitadas con comentarios, análisis con IA, firma y PDF archivado.</p>
        </div>
        <Button onClick={() => { resetForm(); setShowNew(true); }} leftIcon={<Plus className="w-4 h-4" />}>Nueva inspección 360</Button>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <input placeholder="Buscar por placa, vehículo, responsable, código, semáforo…" value={search} onChange={(e) => setSearch(e.target.value)} className="flex-1 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2.5 text-sm text-gray-900 dark:text-white" />
        <select value={vehicleFilter} onChange={(e) => setVehicleFilter(e.target.value)} className="rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2.5 text-sm text-gray-900 dark:text-white">
          <option value="">Todos los vehículos</option>
          {inspectionPlates.map((plate) => <option key={plate} value={plate}>{plate}</option>)}
        </select>
      </div>

      <div className="grid gap-3">
        {filtered.map((i) => (
          <Card key={i.id} className="p-4 cursor-pointer hover:border-blue-400 transition-colors" onClick={() => openDetail(i)}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-blue-600">{i.plate}</span>
                  <span className="text-sm text-gray-600 dark:text-gray-300">{i.vehicleName}</span>
                  <span className={`px-2 py-0.5 rounded text-xs font-semibold border ${SEM_STYLE[i.semaforo] || ""}`}>{SEM_DOT[i.semaforo]} {i.semaforo} · {i.score}%</span>
                  {i.aiAnalysis?.utilidad && (
                    <span className={`px-2 py-0.5 rounded text-xs font-semibold border ${UTIL_STYLE[i.aiAnalysis.utilidad] || ""}`}>
                      IA: {UTIL_LABEL[i.aiAnalysis.utilidad] || i.aiAnalysis.utilidad}
                    </span>
                  )}
                  <span className="text-[11px] text-gray-400">{i.code}</span>
                </div>
                <p className="text-xs text-gray-500 mt-1">👤 {i.responsibleName || "—"} · {fmt(i.createdAt)} · {i.km} km · {i.fuel || "—"} · 📷 {i.photoCount || 0} foto(s)</p>
                {i.criticos && <p className="text-xs text-red-600 dark:text-red-400 mt-1 break-words">⚠️ Críticos: {i.criticos}</p>}
              </div>
              <ShieldCheck className="w-5 h-5 text-gray-400 shrink-0" />
            </div>
          </Card>
        ))}
        {filtered.length === 0 && <p className="text-center text-gray-400 py-8">No hay inspecciones registradas. Usa “Nueva inspección 360”.</p>}
      </div>

      {/* Modal nueva inspección */}
      <Modal isOpen={showNew} onClose={() => setShowNew(false)} title="Inspección 360 · Estado general del vehículo" size="2xl">
        <div className="space-y-4 p-1 max-h-[78vh] overflow-y-auto">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Vehículo *</label>
              <select value={vehicleId} onChange={(e) => onSelectVehicle(e.target.value)} className={selectClass}>
                <option value="">Seleccionar vehículo…</option>
                {generalVehicles.map((v: any) => <option key={v.id} value={v.id}>{v.plate} · {v.name}{v.mileage != null ? ` · ${v.mileage} km` : ""}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Responsable / piloto *</label>
              <select value={responsibleName} onChange={(e) => setResponsibleName(e.target.value)} className={selectClass}>
                <option value="">Seleccionar responsable…</option>
                {drivers.map((d: any) => <option key={d.id} value={d.name}>{d.name} · {d.position}</option>)}
              </select>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Input label="Kilometraje actual *" type="number" inputMode="numeric" value={km} onChange={(e) => setKm(e.target.value)} className="h-11 text-base" />
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Combustible</label>
              <select value={fuel} onChange={(e) => setFuel(e.target.value)} className={selectClass}>{FUEL_LEVELS.map((x) => <option key={x}>{x}</option>)}</select>
            </div>
            <div className="flex items-end">
              <Button type="button" variant="outline" size="sm" onClick={getGps} leftIcon={<MapPin className="h-4 w-4" />}>Capturar GPS {lat != null ? `(${lat.toFixed(4)}, ${lng?.toFixed(4)})` : ""}</Button>
            </div>
          </div>

          {/* Resumen de puntaje */}
          <div className={`rounded-xl border-2 p-3 flex flex-wrap items-center justify-between gap-2 ${SEM_STYLE[evaluation.semaforo]}`}>
            <div>
              <p className="text-xs font-bold uppercase tracking-wide opacity-80">Resultado de la inspección</p>
              <p className="text-xl font-bold">{SEM_DOT[evaluation.semaforo]} Semáforo {evaluation.semaforo} · {evaluation.score}%</p>
              <p className="text-xs">{evaluation.ok}/{evaluation.total} bien · {evaluation.observaciones} observación(es) · {evaluation.criticosCount} crítico(s){evaluation.criticos ? `: ${evaluation.criticos}` : ""}</p>
            </div>
            <div className="text-right text-xs opacity-80">Bien = 100% · Observación = 50% · Crítico = 0%<br />Cualquier crítico ⇒ ROJO</div>
          </div>

          {/* Checklist */}
          <div className="space-y-3">
            {INSPECTION_GROUPS.map((group) => (
              <div key={group.key} className="rounded-xl border border-gray-200 dark:border-gray-700 p-3">
                <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
                  <p className="font-semibold text-sm text-gray-900 dark:text-white">{group.icon} {group.label}</p>
                  <button type="button" onClick={() => setGroupAll(group.key, "OK")} className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100">
                    ✓ Todo bien en esta sección
                  </button>
                </div>
                <div className="space-y-2">
                  {group.items.map((it) => {
                    const st = checklist[it.key]?.status || "OK";
                    return (
                      <div key={it.key} className={`rounded-lg border p-2 ${st === "CRITICO" ? "border-red-300 bg-red-50/60 dark:bg-red-900/10" : st === "OBSERVACION" ? "border-amber-300 bg-amber-50/60 dark:bg-amber-900/10" : "border-gray-200 dark:border-gray-700"}`}>
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                          <p className="text-sm text-gray-800 dark:text-gray-200">
                            {it.label} {it.critical && <span className="text-[10px] font-bold text-red-600">(CRÍTICO)</span>}
                          </p>
                          <div className="grid grid-cols-3 gap-1 shrink-0">
                            {(["OK", "OBSERVACION", "CRITICO"] as InspectionStatus[]).map((opt) => (
                              <button
                                key={opt}
                                type="button"
                                onClick={() => setItem(it.key, { status: opt, note: opt === "OK" ? "" : checklist[it.key]?.note || "" })}
                                className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold min-w-[74px] ${st === opt ? STATUS_BTN[opt] : "border-gray-300 bg-white text-gray-600 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300"}`}
                              >
                                {STATUS_LABEL[opt]}
                              </button>
                            ))}
                          </div>
                        </div>
                        {st !== "OK" && (
                          <input
                            value={checklist[it.key]?.note || ""}
                            onChange={(e) => setItem(it.key, { note: e.target.value })}
                            placeholder={st === "CRITICO" ? "Describe el problema crítico encontrado…" : "Describe qué se encontró / observación…"}
                            className="mt-2 w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-3">
            <div>
              <p className="text-sm font-semibold text-gray-800 dark:text-gray-200 mb-2">📷 Fotos base de la inspección · {INSPECTION_PHOTO_HELP}</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {INSPECTION_PHOTO_LABELS.map((label, i) => (
                  <div key={label} className="space-y-1.5">
                    <CameraCaptureButton label={label} required value={photos[i]} onChange={(v) => setPhotos((prev) => prev.map((p, idx) => (idx === i ? v : p)))} />
                    {photos[i] && (
                      <input
                        value={photoNotes[i] || ""}
                        onChange={(e) => setPhotoNote(i, e.target.value)}
                        placeholder="Comentario de esta foto (ej: rayón 15 cm)…"
                        className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1.5 text-[11px] text-gray-800 dark:text-gray-100"
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-dashed border-blue-300 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-900/10 p-3 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-gray-900 dark:text-white">📸 Fotos adicionales · pase libre (sin límite)</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    Como fotos de WhatsApp: tomá todas las que necesites para rayones, golpes, daños, detalles o zonas específicas. Cada foto puede llevar su comentario u observación.
                  </p>
                </div>
                <span className="rounded-full bg-blue-100 dark:bg-blue-900/40 px-2.5 py-1 text-[11px] font-semibold text-blue-700 dark:text-blue-300">
                  {extraPhotos.length} adicional{extraPhotos.length === 1 ? "" : "es"}
                </span>
              </div>

              {extraPhotos.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {extraPhotos.map((p, i) => (
                    <div key={p.id} className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-2 flex gap-2">
                      <a href={p.url} target="_blank" rel="noreferrer" className="shrink-0">
                        <img src={p.url} alt={`Adicional ${i + 1}`} className="h-20 w-24 rounded-lg object-cover border border-gray-200 dark:border-gray-700" />
                      </a>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-bold text-gray-800 dark:text-gray-100">Foto adicional {i + 1}</p>
                          <button type="button" onClick={() => removeExtraPhoto(p.id)} className="text-red-500 hover:text-red-600 p-0.5" title="Quitar foto adicional">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <textarea
                          value={p.note}
                          onChange={(e) => updateExtraPhoto(p.id, { note: e.target.value })}
                          rows={2}
                          placeholder="Describe qué se ve, daño, tamaño aprox. (ej: golpe 20x15 cm en puerta trasera derecha)…"
                          className="mt-1 w-full resize-none rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1.5 text-xs text-gray-800 dark:text-gray-100"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="max-w-xs">
                <CameraCaptureButton
                  label="Agregar foto adicional"
                  hint="Se agrega a la lista para comentarla"
                  value={null}
                  onChange={(v) => { if (v) addExtraPhoto(v); }}
                  size="sm"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Observaciones generales (opcional)</label>
            <textarea value={observaciones} onChange={(e) => setObservaciones(e.target.value)} rows={2} className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2.5 text-base text-gray-900 dark:text-white" placeholder="Ej: lateral izquierdo con rayón, direccional delantera izquierda no funciona…" />
          </div>

          <SignaturePad label="Firma del responsable de la inspección *" required value={signature} onChange={setSignature} hint="Firma de quien realiza la inspección." />

          <div className="rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-900/20 p-3 text-xs text-indigo-900 dark:text-indigo-200 flex items-start gap-2">
            <Sparkles className="h-4 w-4 mt-0.5 shrink-0" />
            <span>
              <strong>Análisis con IA incluido:</strong> al guardar, la IA revisará las fotos y observaciones para estimar daños, tamaño aproximado de rayones/golpes, riesgo y utilidad del vehículo. Siempre se genera y archiva el PDF.
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-gray-50 dark:bg-gray-800/50 px-3 py-2 text-xs text-gray-600 dark:text-gray-300">
            <span>Checklist: <strong>{evaluation.ok}/{evaluation.total} bien</strong> · {evaluation.observaciones} observación(es) · {evaluation.criticosCount} crítico(s)</span>
            <span>Fotos base: <strong>{photos.filter(Boolean).length}/{INSPECTION_PHOTO_COUNT}</strong> · Adicionales: <strong>{extraPhotos.length}</strong></span>
            <span>Firma: <strong>{signature ? "Lista" : "Pendiente"}</strong></span>
          </div>

          <Button onClick={saveInspection} isLoading={saving} size="lg" className="w-full min-h-[52px] text-base font-semibold" leftIcon={<Sparkles className="w-5 h-5" />}>
            {saving ? "Guardando, analizando con IA y generando PDF…" : "Guardar inspección 360, analizar con IA y generar PDF"}
          </Button>
        </div>
      </Modal>

      {active && <InspectionDetailModal insp={active} onClose={() => setActive(null)} />}
    </div>
  );
}

function InspectionDetailModal({ insp, onClose }: { insp: any; onClose: () => void }) {
  const detail: any[] = Array.isArray(insp.detail) ? insp.detail : [];
  const rawPhotos: string[] = Array.isArray(insp.photos) ? insp.photos : [];
  const photoItems: { url: string; label: string; note?: string }[] = Array.isArray(insp.photoDetails) && insp.photoDetails.length
    ? insp.photoDetails.filter((p: any) => p?.url).map((p: any, idx: number) => ({
        url: String(p.url),
        label: String(p.label || (idx < INSPECTION_PHOTO_LABELS.length ? INSPECTION_PHOTO_LABELS[idx] : `Adicional ${idx + 1 - INSPECTION_PHOTO_LABELS.length}`)),
        note: p.note ? String(p.note) : undefined,
      }))
    : rawPhotos.map((url, idx) => ({
        url,
        label: idx < INSPECTION_PHOTO_LABELS.length ? INSPECTION_PHOTO_LABELS[idx] : `Adicional ${idx + 1 - INSPECTION_PHOTO_LABELS.length}`,
      }));
  const ai: any = insp.aiAnalysis && typeof insp.aiAnalysis === "object" && insp.aiAnalysis.disponible !== false ? insp.aiAnalysis : null;
  const pdfUrl = `/api/vehicle-inspections/${insp.id}/pdf`;
  const groups: { group: string; items: any[] }[] = [];
  for (const item of detail) {
    const g = groups.find((x) => x.group === item.group);
    if (g) g.items.push(item);
    else groups.push({ group: item.group || "Checklist", items: [item] });
  }
  return (
    <Modal isOpen onClose={onClose} title={`Inspección 360 · ${insp.plate} · ${insp.code || ""}`} size="2xl">
      <div className="space-y-4 p-1 max-h-[78vh] overflow-y-auto">
        {insp._loading ? (
          <div className="p-8 text-center text-gray-500 flex items-center justify-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Cargando inspección…</div>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              <a href={pdfUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 px-3 py-2 text-xs font-semibold text-gray-800 dark:bg-gray-800 dark:text-gray-100"><FileText className="w-4 h-4" /> Ver PDF</a>
              {insp.pdfReportId && (
                <a href={`/api/reports/${insp.pdfReportId}/pdf`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 px-3 py-2 text-xs font-semibold text-blue-700"><FileText className="w-4 h-4" /> PDF archivado</a>
              )}
              <button type="button" onClick={() => sharePdfNative(pdfUrl, `inspeccion-360-${insp.plate}-${insp.code || insp.id}.pdf`, `Inspección 360 ${insp.plate}`, `Inspección ${insp.code} · ${insp.score}% · Semáforo ${insp.semaforo} · ${insp.responsibleName || ""}`)} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-2 text-xs font-semibold text-white"><Share2 className="w-4 h-4" /> Compartir PDF</button>
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wide text-gray-500 mb-1">📄 PDF generado</p>
              <div className="rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden bg-gray-100 dark:bg-gray-800">
                <iframe src={pdfUrl} title="Vista previa PDF Inspección 360" className="w-full h-[420px] bg-white" />
              </div>
              <p className="text-[11px] text-gray-400 mt-1">Puedes verlo aquí mismo o tocar “Compartir PDF” para enviarlo con el menú nativo del teléfono.</p>
            </div>
            <div className={`rounded-xl border-2 p-4 ${SEM_STYLE[insp.semaforo] || ""}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-lg">{SEM_DOT[insp.semaforo]} Semáforo {insp.semaforo}</span>
                <span className="text-2xl font-bold">{insp.score}%</span>
              </div>
              <p className="text-sm mt-1"><strong>{insp.plate}</strong> · {insp.vehicleName} · {insp.km} km · Combustible {insp.fuel || "—"}</p>
              <p className="text-xs mt-1">👤 {insp.responsibleName || "—"} · Inspector: {insp.inspector?.name || "—"} · {fmt(insp.createdAt)}</p>
              {insp.criticos && <p className="text-sm font-semibold mt-2 break-words">⚠️ Críticos: {insp.criticos}</p>}
              {insp.observaciones && <p className="text-sm mt-2 break-words whitespace-pre-wrap"><strong>Observaciones:</strong> {insp.observaciones}</p>}
              {insp.signature && <img src={insp.signature} alt="Firma inspección" className="mt-3 h-24 rounded border bg-white object-contain" />}
            </div>

            {ai ? (
              <div className="rounded-xl border-2 border-indigo-200 dark:border-indigo-800 bg-indigo-50/50 dark:bg-indigo-900/10 p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Sparkles className="h-5 w-5 text-indigo-600 dark:text-indigo-300" />
                  <p className="font-bold text-indigo-900 dark:text-indigo-100">Análisis con IA · Daños, riesgo y utilidad</p>
                  <span className={`px-2 py-0.5 rounded text-xs font-semibold border ${UTIL_STYLE[ai.utilidad] || ""}`}>{UTIL_LABEL[ai.utilidad] || ai.utilidad}</span>
                  <span className={`px-2 py-0.5 rounded text-xs font-semibold border ${RISK_STYLE[ai.riesgo] || ""}`}>{RISK_LABEL[ai.riesgo] || ai.riesgo}</span>
                </div>
                {ai.resumen && <p className="text-sm text-gray-800 dark:text-gray-200">{ai.resumen}</p>}
                {Array.isArray(ai.hallazgos) && ai.hallazgos.length > 0 && (
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-1.5">Hallazgos detectados ({ai.hallazgos.length})</p>
                    <div className="space-y-2">
                      {ai.hallazgos.map((h: any, idx: number) => (
                        <div key={idx} className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-2.5 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-gray-900 dark:text-white">{h.zona || "General"}</span>
                            <span className="rounded bg-gray-100 dark:bg-gray-800 px-1.5 py-0.5 font-semibold text-gray-600 dark:text-gray-300">{h.tipo || "OTRO"}</span>
                            <span className={`rounded px-1.5 py-0.5 font-semibold ${GRAV_STYLE[h.gravedad] || ""}`}>{h.gravedad || "LEVE"}</span>
                            <span className="text-gray-600 dark:text-gray-300">Tamaño aprox.: <strong>{h.tamanoAprox || "no estimable"}</strong></span>
                            {h.foto && <span className="text-gray-400">📷 {h.foto}</span>}
                          </div>
                          {h.recomendacion && <p className="mt-1 text-gray-600 dark:text-gray-300">Recomendación: {h.recomendacion}</p>}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {Array.isArray(ai.recomendaciones) && ai.recomendaciones.length > 0 && (
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-1">Recomendaciones</p>
                    <ul className="list-disc pl-5 space-y-0.5 text-sm text-gray-700 dark:text-gray-300">
                      {ai.recomendaciones.map((r: string, idx: number) => <li key={idx}>{r}</li>)}
                    </ul>
                  </div>
                )}
                {ai.justificacion && <p className="text-xs text-gray-600 dark:text-gray-300"><strong>Justificación:</strong> {ai.justificacion}</p>}
                <p className="text-[11px] text-gray-500 italic">
                  {ai.limitaciones || "Los tamaños son una estimación visual aproximada y referencial; conviene verificarlos físicamente."}
                  {ai.fuente === "texto" ? " (Análisis generado solo con checklist/comentarios, sin visión de fotos)." : ""}
                </p>
              </div>
            ) : (
              <div className="rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-800 p-3 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" /> Sin análisis IA disponible para esta inspección (el PDF se generó con checklist, fotos, firma y semáforo).
              </div>
            )}

            {groups.map((g) => (
              <div key={g.group} className="rounded-xl border border-gray-200 dark:border-gray-700 p-3">
                <p className="font-semibold text-sm text-gray-900 dark:text-white mb-2">{g.group}</p>
                <div className="space-y-1.5">
                  {g.items.map((item: any, idx: number) => (
                    <div key={item.key || idx} className="flex items-start gap-2 text-sm">
                      <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${item.status === "CRITICO" ? "bg-red-100 text-red-700" : item.status === "OBSERVACION" ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-700"}`}>
                        {STATUS_LABEL[item.status as InspectionStatus] || "Bien"}
                      </span>
                      <div className="min-w-0">
                        <p className="text-gray-800 dark:text-gray-200">{item.label}{item.critical ? " (crítico)" : ""}</p>
                        {item.note && <p className="text-xs text-gray-500 dark:text-gray-400 break-words">{item.note}</p>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}

            {photoItems.length > 0 && (
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-2">📷 Fotos de la inspección ({photoItems.length})</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {photoItems.map((p, i) => (
                    <div key={i} className="rounded-lg border border-gray-200 dark:border-gray-700 p-1.5">
                      <a href={p.url} target="_blank" rel="noreferrer" className="block">
                        <img src={p.url} alt={p.label} className="w-full aspect-square object-cover rounded-md border" />
                        <span className="block text-[10px] text-center text-gray-500 font-semibold mt-1">{p.label}</span>
                      </a>
                      {p.note && <p className="text-[10px] text-gray-600 dark:text-gray-300 mt-1 italic break-words">{p.note}</p>}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
