"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Truck, Plus, FileText, Check, Car, MapPin, Share2, History, Loader2 } from "lucide-react";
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
  VEHICLE_LOG_PHOTO_COUNT,
  VEHICLE_LOG_PHOTO_HELP,
  VEHICLE_LOG_PHOTO_LABELS,
} from "@/lib/vehicle-photo-labels";

const START_LABELS = VEHICLE_LOG_PHOTO_LABELS;
const END_LABELS = VEHICLE_LOG_PHOTO_LABELS;
const FUEL_LEVELS = ["Lleno", "3/4", "1/2", "1/4", "Reserva"];
const FLUID_LEVELS = ["Lleno", "Medio", "Bajo"];
const TIRE_STATES = ["Buen Estado", "Desgaste medio", "Cambiar"];

const selectClass = "w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-3 text-base text-gray-900 dark:text-white";

function fmt(value?: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString("es-GT", { timeZone: "America/Guatemala", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function kmRecorridos(log: any): number | null {
  if (log.status !== "FINALIZADO" || log.endKm == null) return null;
  if (log.kmRecorridos != null && Number.isFinite(Number(log.kmRecorridos))) return Number(log.kmRecorridos);
  return Math.max(0, Number(log.endKm) - Number(log.startKm || 0));
}



export default function BitacoraVehiculosPage() {
  const { token } = useAuth();
  const [logs, setLogs] = useState<any[]>([]);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [drivers, setDrivers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [vehicleFilter, setVehicleFilter] = useState("");
  const [search, setSearch] = useState("");
  const [showStart, setShowStart] = useState(false);
  const [activeLog, setActiveLog] = useState<any | null>(null);
  const [saving, setSaving] = useState(false);

  // Formulario de salida
  const [vehicleId, setVehicleId] = useState("");
  const [responsibleName, setResponsibleName] = useState("");
  const [destination, setDestination] = useState("");
  const [startKm, setStartKm] = useState("");
  const [startFuel, setStartFuel] = useState("Lleno");
  const [startWater, setStartWater] = useState("Lleno");
  const [startOil, setStartOil] = useState("Lleno");
  const [startTires, setStartTires] = useState("Buen Estado");
  const [startPhotos, setStartPhotos] = useState<(string | null)[]>(Array(VEHICLE_LOG_PHOTO_COUNT).fill(null));
  const [startSignature, setStartSignature] = useState<string | null>(null);
  const [startComment, setStartComment] = useState("");
  const [startLat, setStartLat] = useState<number | null>(null);
  const [startLng, setStartLng] = useState<number | null>(null);

  const fetchData = useCallback(async (opts?: { silent?: boolean }) => {
    if (!token) return;
    if (!opts?.silent) setLoading(true);
    try {
      const [lRes, vRes, dRes] = await Promise.all([
        fetch("/api/vehicle-logs", { headers: { Authorization: `Bearer ${token}` } }),
        fetch("/api/vehicles?limit=200", { headers: { Authorization: `Bearer ${token}` } }),
        fetch("/api/vehicle-drivers", { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      const [lJson, vJson, dJson] = await Promise.all([lRes.json(), vRes.json(), dRes.json()]);
      if (lJson.success) setLogs(lJson.data || []);
      if (vJson.success) setVehicles(vJson.data || []);
      if (dJson.success) setDrivers(dJson.data || []);
    } catch {
      toast.error("Error al cargar bitácoras");
    } finally {
      if (!opts?.silent) setLoading(false);
    }
  }, [token]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const generalVehicles = useMemo(
    () => vehicles.filter((v) => String(v.fleet || "GENERAL").toUpperCase() !== "LUXURY"),
    [vehicles]
  );

  const logVehicles = useMemo(() => {
    const map = new Map<string, string>();
    for (const v of generalVehicles) map.set(String(v.plate || "").toUpperCase(), v.name || v.type || "Vehículo");
    for (const l of logs) {
      const plate = String(l.plate || "").toUpperCase();
      if (plate && !map.has(plate)) map.set(plate, l.vehicleType || "Vehículo");
    }
    return Array.from(map.entries()).map(([plate, name]) => ({ plate, name })).filter((x) => x.plate);
  }, [generalVehicles, logs]);

  function openDetail(log: any) {
    setActiveLog({ ...log, _loading: true });
    fetch(`/api/vehicle-logs/${log.id}`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((j) => setActiveLog(j.success ? j.data : log))
      .catch(() => setActiveLog(log));
  }

  function resetStart() {
    setVehicleId(""); setResponsibleName(""); setDestination(""); setStartKm("");
    setStartFuel("Lleno"); setStartWater("Lleno"); setStartOil("Lleno"); setStartTires("Buen Estado");
    setStartPhotos(Array(VEHICLE_LOG_PHOTO_COUNT).fill(null)); setStartSignature(null); setStartComment(""); setStartLat(null); setStartLng(null);
  }

  function onSelectVehicle(id: string) {
    setVehicleId(id);
    const v = generalVehicles.find((x) => x.id === id);
    if (v?.mileage != null) setStartKm(String(v.mileage));
  }

  function getGps(setLat: (n: number | null) => void, setLng: (n: number | null) => void) {
    if (!navigator.geolocation) return toast.error("GPS no disponible en este dispositivo");
    navigator.geolocation.getCurrentPosition(
      (pos) => { setLat(pos.coords.latitude); setLng(pos.coords.longitude); toast.success("Ubicación GPS capturada"); },
      () => toast.error("No se pudo obtener la ubicación"),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  async function startLog() {
    const v = generalVehicles.find((x) => x.id === vehicleId);
    if (!v) return toast.error("Selecciona el vehículo");
    if (!responsibleName) return toast.error("Selecciona el responsable / piloto");
    if (!destination.trim()) return toast.error("Escribe el destino");
    if (!startKm || Number(startKm) < 0) return toast.error("Ingresa el kilometraje de salida");
    if (startPhotos.some((p) => !p)) return toast.error(`Toma las ${VEHICLE_LOG_PHOTO_COUNT} fotos de salida (4 lados y 4 esquinas)`);
    if (!startSignature) return toast.error("Falta la firma de quien sale");
    setSaving(true);
    try {
      const res = await fetch("/api/vehicle-logs", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          vehicleId: v.id, plate: v.plate, vehicleType: v.name || v.type, responsibleName, destination: destination.trim(),
          startKm, startFuel, startWater, startOil, startTires, startPhotos, startSignature,
          startComment: startComment.trim() || undefined, startLat, startLng,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) { toast.error(json?.error || "No se pudo registrar la salida"); return; }
      toast.success(json.message || "Salida registrada");
      setShowStart(false);
      resetStart();
      await fetchData();
      if (json.data?.id) openDetail(json.data);
    } catch {
      toast.error("Error de conexión al registrar la salida");
    } finally { setSaving(false); }
  }

  const filteredLogs = logs.filter((l) => {
    if (vehicleFilter && String(l.plate || "").toUpperCase() !== vehicleFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      const hay = [l.plate, l.vehicleType, l.responsibleName, l.destination, l.tripCode, l.driver?.name].filter(Boolean).join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (loading) {
    return <div className="p-8 text-center text-gray-500 flex items-center justify-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Cargando bitácoras…</div>;
  }

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto">
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><Truck className="w-6 h-6" /> Bitácora de Uso de Vehículos</h1>
          <p className="text-sm text-gray-500">Salida y regreso con fotos desde la cámara, firma digital, GPS y PDF. Los kilómetros recorridos se calculan automáticamente.</p>
        </div>
        <Button onClick={() => { resetStart(); setShowStart(true); }} leftIcon={<Plus className="w-4 h-4" />}>Iniciar uso (salida)</Button>
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <input placeholder="Buscar por placa, responsable, destino, código…" value={search} onChange={(e) => setSearch(e.target.value)} className="flex-1 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2.5 text-sm text-gray-900 dark:text-white" />
        <select value={vehicleFilter} onChange={(e) => setVehicleFilter(e.target.value)} className="rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2.5 text-sm text-gray-900 dark:text-white">
          <option value="">Todos los vehículos</option>
          {logVehicles.map((v) => <option key={v.plate} value={v.plate}>{v.plate} - {v.name}</option>)}
        </select>
      </div>

      {(() => {
        const pendingLogs = filteredLogs.filter((l) => l.status === "EN_USO");
        const doneLogs = filteredLogs.filter((l) => l.status !== "EN_USO");
        const card = (log: any) => (
          <Card key={log.id} className="p-4 cursor-pointer hover:border-blue-400 transition-colors" onClick={() => openDetail(log)}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-blue-600">{log.plate}</span>
                  <span className="text-xs text-gray-500">{log.vehicleType}</span>
                  <span className={`px-2 py-0.5 rounded text-xs font-semibold ${log.status === "EN_USO" ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>
                    {log.status === "EN_USO" ? "🟡 Pendiente de regreso" : "🟢 Finalizado"}
                  </span>
                  {log.tripCode && <span className="text-[11px] text-gray-400">{log.tripCode}</span>}
                </div>
                <p className="text-sm text-gray-700 dark:text-gray-200 mt-1">
                  👤 {log.responsibleName || log.driver?.name || "—"} · 📍 {log.destination || "—"}
                </p>
                <p className="text-xs text-gray-400 mt-0.5">
                  Salida: {fmt(log.startAt)} · {log.startKm} km
                  {log.status === "FINALIZADO" && log.endKm != null
                    ? ` · Regreso: ${fmt(log.endAt)} · ${log.endKm} km · Recorrido: ${kmRecorridos(log) ?? 0} km`
                    : " · Esperando cierre al volver"}
                </p>
                <p className="text-xs text-gray-400 mt-0.5">
                  {((log.startPhotoCount || 0) + (log.endPhotoCount || 0))} fotos
                </p>
              </div>
              <Car className="w-5 h-5 text-gray-400 shrink-0" />
            </div>
          </Card>
        );
        if (filteredLogs.length === 0) return <p className="text-center text-gray-400 py-8">No hay bitácoras. Inicia una con “Iniciar uso (salida)”.</p>;
        return (
          <div className="space-y-6">
            <div>
              <h2 className="font-semibold text-gray-800 dark:text-gray-100 mb-2">🟡 Salidas pendientes de regreso ({pendingLogs.length})</h2>
              <div className="grid gap-3">
                {pendingLogs.map(card)}
                {pendingLogs.length === 0 && <p className="text-sm text-gray-400 py-3">No hay vehículos pendientes de regreso.</p>}
              </div>
            </div>
            <div>
              <h2 className="font-semibold text-gray-800 dark:text-gray-100 mb-2">🟢 Historial · bitácoras cerradas ({doneLogs.length})</h2>
              <div className="grid gap-3">
                {doneLogs.map(card)}
                {doneLogs.length === 0 && <p className="text-sm text-gray-400 py-3">Aún no hay bitácoras cerradas.</p>}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal salida */}
      <Modal isOpen={showStart} onClose={() => setShowStart(false)} title="Iniciar uso · Salida del vehículo" size="xl">
        <div className="space-y-4 p-1 max-h-[78vh] overflow-y-auto">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Vehículo *</label>
              <select value={vehicleId} onChange={(e) => onSelectVehicle(e.target.value)} className={selectClass}>
                <option value="">Seleccionar vehículo…</option>
                {generalVehicles.map((v: any) => (
                  <option key={v.id} value={v.id} disabled={v.status === "EN_USO" && logs.some((l) => l.vehicleId === v.id && l.status === "EN_USO")}>
                    {v.plate} · {v.name}{v.type ? ` (${v.type})` : ""}{v.mileage != null ? ` · ${v.mileage} km` : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Responsable / piloto *</label>
              <select value={responsibleName} onChange={(e) => setResponsibleName(e.target.value)} className={selectClass}>
                <option value="">Seleccionar responsable…</option>
                {drivers.map((d: any) => <option key={d.id} value={d.name}>{d.name} · {d.position}</option>)}
              </select>
              {drivers.length === 0 && <p className="text-[11px] text-amber-700 mt-1">No hay pilotos registrados. Un admin puede agregarlos en Vehículos → Pilotos / Responsables.</p>}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Input label="Destino *" value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="Ej: Hotel Camino Real, Taller…" className="h-11 text-base" />
            <Input label="Kilometraje salida *" type="number" inputMode="numeric" value={startKm} onChange={(e) => setStartKm(e.target.value)} placeholder="Ej: 32100" className="h-11 text-base" />
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Combustible salida</label>
              <select value={startFuel} onChange={(e) => setStartFuel(e.target.value)} className={selectClass}>{FUEL_LEVELS.map((x) => <option key={x}>{x}</option>)}</select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Aceite</label><select value={startOil} onChange={(e) => setStartOil(e.target.value)} className={selectClass}>{FLUID_LEVELS.map((x) => <option key={x}>{x}</option>)}</select></div>
            <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Agua</label><select value={startWater} onChange={(e) => setStartWater(e.target.value)} className={selectClass}>{FLUID_LEVELS.map((x) => <option key={x}>{x}</option>)}</select></div>
            <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Llantas</label><select value={startTires} onChange={(e) => setStartTires(e.target.value)} className={selectClass}>{TIRE_STATES.map((x) => <option key={x}>{x}</option>)}</select></div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
            <Button type="button" variant="outline" size="sm" onClick={() => getGps(setStartLat, setStartLng)} leftIcon={<MapPin className="h-4 w-4" />}>Capturar GPS (opcional)</Button>
            {startLat != null && <span>📍 {startLat.toFixed(6)}, {startLng?.toFixed(6)}</span>}
          </div>

          <div>
            <p className="text-sm font-semibold text-gray-800 dark:text-gray-200 mb-2">📷 Fotos de salida · {VEHICLE_LOG_PHOTO_HELP}</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {START_LABELS.map((label, i) => (
                <CameraCaptureButton key={label} label={label} required value={startPhotos[i]} onChange={(v) => setStartPhotos((prev) => prev.map((p, idx) => (idx === i ? v : p)))} />
              ))}
            </div>
          </div>

          <SignaturePad label="Firma de quien sale (responsable / piloto)" required value={startSignature} onChange={setStartSignature} />

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Observaciones de salida (opcional)</label>
            <textarea value={startComment} onChange={(e) => setStartComment(e.target.value)} rows={2} className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2.5 text-base text-gray-900 dark:text-white" placeholder="Ej: se entrega con cables, herramientas, estado general…" />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-gray-50 dark:bg-gray-800/50 px-3 py-2 text-xs text-gray-600 dark:text-gray-300">
            <span>Fotos de salida: <strong>{startPhotos.filter(Boolean).length}/{VEHICLE_LOG_PHOTO_COUNT}</strong></span>
            <span>Firma de salida: <strong>{startSignature ? "Lista" : "Pendiente"}</strong></span>
            <span>Kilometraje inicial: <strong>{startKm ? `${startKm} km` : "—"}</strong></span>
          </div>

          <Button onClick={startLog} isLoading={saving} size="lg" className="w-full min-h-[52px] text-base font-semibold" leftIcon={<Check className="w-5 h-5" />}>Registrar salida y generar PDF</Button>
        </div>
      </Modal>

      {activeLog && (
        <VehicleLogDetailModal
          key={`${activeLog.id}-${activeLog.status}`}
          log={activeLog}
          token={token || ""}
          onClose={() => setActiveLog(null)}
          onFinished={async (id) => { await fetchData({ silent: true }); openDetail({ id }); }}
        />
      )}
    </div>
  );
}

function VehicleLogDetailModal({ log, token, onClose, onFinished }: { log: any; token: string; onClose: () => void; onFinished: (id: string) => Promise<void> }) {
  const current = log;
  const isActive = current.status === "EN_USO";
  const [mode, setMode] = useState<"view" | "finish">("view");
  const [saving, setSaving] = useState(false);

  // Retorno
  const [endKm, setEndKm] = useState("");
  const [endFuel, setEndFuel] = useState("Lleno");
  const [endOil, setEndOil] = useState("Lleno");
  const [endWater, setEndWater] = useState("Lleno");
  const [endTires, setEndTires] = useState("Buen Estado");
  const [endPhotos, setEndPhotos] = useState<(string | null)[]>(Array(VEHICLE_LOG_PHOTO_COUNT).fill(null));
  const [endSignature, setEndSignature] = useState<string | null>(null);
  const [endComment, setEndComment] = useState("");
  const [endLat, setEndLat] = useState<number | null>(null);
  const [endLng, setEndLng] = useState<number | null>(null);

  const startKmNum = Number(current.startKm || 0);
  const endKmNum = Number(endKm);
  const kmPreview = endKm && Number.isFinite(endKmNum) && endKmNum >= startKmNum ? endKmNum - startKmNum : null;
  const kmInvalid = !!endKm && Number.isFinite(endKmNum) && endKmNum < startKmNum;

  if (current._loading) {
    return (
      <Modal isOpen onClose={onClose} title={`Bitácora ${current.plate || ""}`} size="2xl">
        <div className="p-8 text-center text-gray-500 flex items-center justify-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Cargando bitácora…</div>
      </Modal>
    );
  }

  async function finishLog() {
    if (!endKm || Number(endKm) < startKmNum) return toast.error(`Ingresa el kilometraje final (mínimo ${current.startKm} km)`);
    if (endPhotos.some((p) => !p)) return toast.error(`Toma las ${VEHICLE_LOG_PHOTO_COUNT} fotos de retorno (4 lados y 4 esquinas)`);
    if (!endSignature) return toast.error("Falta la firma de quien regresa");
    setSaving(true);
    try {
      const res = await fetch(`/api/vehicle-logs/${current.id}/finish`, {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ endKm, endFuel, endOil, endWater, endTires, endPhotos, endSignature, endComment: endComment.trim() || undefined, endLat, endLng }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success) {
        toast.success(json.message || "Retorno registrado");
        setMode("view");
        await onFinished(current.id);
      } else toast.error(json?.error || "Error");
    } catch { toast.error("Error de conexión"); } finally { setSaving(false); }
  }

  function getGps() {
    if (!navigator.geolocation) return toast.error("GPS no disponible");
    navigator.geolocation.getCurrentPosition((pos) => { setEndLat(pos.coords.latitude); setEndLng(pos.coords.longitude); toast.success("Ubicación capturada"); }, () => toast.error("No se pudo obtener ubicación"), { enableHighAccuracy: true, timeout: 10000 });
  }

  const pdfUrl = `/api/vehicle-logs/${current.id}/pdf`;
  const startImgs: string[] = current.startPhotos || [];
  const endImgs: string[] = current.endPhotos || [];

  return (
    <Modal isOpen onClose={onClose} title={`Bitácora ${current.plate} · ${current.tripCode || current.vehicleType}`} size="2xl">
      <div className="space-y-4 p-1 max-h-[78vh] overflow-y-auto">
        <div className="flex flex-wrap gap-2">
          <a href={pdfUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 px-3 py-2 text-xs font-semibold text-gray-800 dark:bg-gray-800 dark:text-gray-100">
            <FileText className="w-4 h-4" /> Ver PDF
          </a>
          <button
            type="button"
            onClick={() => sharePdfNative(pdfUrl, `uso-vehiculo-${current.plate}-${current.tripCode || current.id}.pdf`, `Uso de vehículo ${current.plate}`, `Bitácora ${current.tripCode || ""} · ${current.responsibleName || ""} · ${current.destination || ""} · ${current.startKm} km`)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-2 text-xs font-semibold text-white"
          >
            <Share2 className="w-4 h-4" /> Compartir PDF
          </button>
          {isActive && mode === "view" && (
            <button type="button" onClick={() => { setMode("finish"); setEndKm(""); }} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-2 text-xs font-semibold text-white"><Check className="w-4 h-4" /> Cerrar bitácora (regreso)</button>
          )}
          {mode !== "view" && (
            <button type="button" onClick={() => setMode("view")} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold text-gray-600 dark:text-gray-300"><History className="w-4 h-4" /> Volver al detalle</button>
          )}
        </div>

        {(current.startReportId || current.endReportId) && (
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="font-semibold text-gray-500 uppercase tracking-wide">PDF archivados:</span>
            {current.startReportId && (
              <a href={`/api/reports/${current.startReportId}/pdf`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 font-semibold text-blue-700 hover:bg-blue-100">
                <FileText className="w-3.5 h-3.5" /> Salida
              </a>
            )}
            {current.endReportId && (
              <a href={`/api/reports/${current.endReportId}/pdf`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 font-semibold text-emerald-700 hover:bg-emerald-100">
                <FileText className="w-3.5 h-3.5" /> Final
              </a>
            )}
          </div>
        )}

        {mode === "view" && (
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide text-gray-500 mb-1">📄 PDF generado</p>
            <div className="rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden bg-gray-100 dark:bg-gray-800">
              <iframe src={pdfUrl} title="Vista previa PDF bitácora de uso" className="w-full h-[420px] bg-white" />
            </div>
            <p className="text-[11px] text-gray-400 mt-1">Puedes verlo aquí mismo o tocar “Compartir PDF” para enviarlo con el menú nativo del teléfono (eliges WhatsApp, contacto o grupo).</p>
          </div>
        )}

        {mode === "finish" ? (
          <div className="space-y-4 rounded-xl border border-blue-200 dark:border-blue-800 p-4">
            <p className="font-semibold text-blue-800 dark:text-blue-200">Finalizar uso · Retorno del vehículo</p>
            <div className="grid gap-3 sm:grid-cols-4">
              <Input label="Kilometraje final *" type="number" inputMode="numeric" value={endKm} onChange={(e) => setEndKm(e.target.value)} placeholder={`Mín. ${current.startKm} km`} className="h-11 text-base" />
              <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Combustible</label><select value={endFuel} onChange={(e) => setEndFuel(e.target.value)} className={selectClass}>{FUEL_LEVELS.map((x) => <option key={x}>{x}</option>)}</select></div>
              <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Aceite</label><select value={endOil} onChange={(e) => setEndOil(e.target.value)} className={selectClass}>{FLUID_LEVELS.map((x) => <option key={x}>{x}</option>)}</select></div>
              <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Agua</label><select value={endWater} onChange={(e) => setEndWater(e.target.value)} className={selectClass}>{FLUID_LEVELS.map((x) => <option key={x}>{x}</option>)}</select></div>
            </div>
            <div className={`rounded-xl border p-3 text-sm ${kmInvalid ? "border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300" : "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-900/20 dark:text-blue-200"}`}>
              <p className="font-semibold">Kilometraje inicial: {current.startKm} km · Kilometraje final: {endKm || "—"} km</p>
              <p className="text-base font-bold mt-0.5">
                Kilómetros recorridos: {kmInvalid ? `debe ser mayor o igual a ${current.startKm} km` : kmPreview != null ? `${kmPreview} km` : "—"}
              </p>
              <p className="text-[11px] opacity-75">Se calcula automáticamente: kilometraje final - kilometraje inicial.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Llantas</label><select value={endTires} onChange={(e) => setEndTires(e.target.value)} className={selectClass}>{TIRE_STATES.map((x) => <option key={x}>{x}</option>)}</select></div>
              <div className="flex items-end"><Button type="button" variant="outline" size="sm" onClick={getGps} leftIcon={<MapPin className="h-4 w-4" />}>Capturar GPS {endLat != null ? `(${endLat.toFixed(4)}, ${endLng?.toFixed(4)})` : ""}</Button></div>
            </div>
            <div>
              <p className="text-sm font-semibold text-gray-800 dark:text-gray-200 mb-2">📷 Fotos de retorno · {VEHICLE_LOG_PHOTO_HELP}</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {END_LABELS.map((label, i) => (
                  <CameraCaptureButton key={label} label={label} required value={endPhotos[i]} onChange={(v) => setEndPhotos((prev) => prev.map((p, idx) => (idx === i ? v : p)))} />
                ))}
              </div>
            </div>
            <SignaturePad label="Firma de quien regresa el vehículo" required value={endSignature} onChange={setEndSignature} />
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Observaciones de retorno (opcional)</label>
              <textarea value={endComment} onChange={(e) => setEndComment(e.target.value)} rows={2} className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2.5 text-base text-gray-900 dark:text-white" placeholder="Estado en que regresa, novedades, daños…" />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-gray-50 dark:bg-gray-800/50 px-3 py-2 text-xs text-gray-600 dark:text-gray-300">
              <span>Fotos de retorno: <strong>{endPhotos.filter(Boolean).length}/{VEHICLE_LOG_PHOTO_COUNT}</strong></span>
              <span>Firma de regreso: <strong>{endSignature ? "Lista" : "Pendiente"}</strong></span>
              <span>Km recorridos: <strong>{kmPreview != null ? `${kmPreview} km` : "—"}</strong></span>
            </div>
            <Button onClick={finishLog} isLoading={saving} size="lg" className="w-full min-h-[52px] text-base font-semibold" leftIcon={<Check className="w-5 h-5" />}>Cerrar bitácora al volver y generar PDF final</Button>
          </div>
        ) : (
          <>
            <div className="rounded-xl border border-gray-200 dark:border-gray-700 p-4 text-sm space-y-1 bg-gray-50/70 dark:bg-gray-800/40">
              <p><strong>Salida:</strong> {fmt(current.startAt)} · {current.startKm} km · Combustible {current.startFuel || "—"} · Aceite {current.startOil || "—"} · Agua {current.startWater || "—"} · Llantas {current.startTires || "—"}</p>
              <p><strong>Responsable:</strong> {current.responsibleName || current.driver?.name || "—"} · <strong>Destino:</strong> {current.destination || "—"}</p>
              <p><strong>Registró:</strong> {current.driver?.name || "—"}{current.startComment ? ` · Obs: ${current.startComment}` : ""}</p>
              {current.startSignature && <img src={current.startSignature} alt="Firma salida" className="mt-2 h-24 rounded border bg-white object-contain" />}
            </div>

            {startImgs.length > 0 && (
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-1">Fotos de salida</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {startImgs.map((p, i) => (
                    <a key={i} href={p} target="_blank" rel="noreferrer" className="block">
                      <img src={p} alt={START_LABELS[i]} className="w-full aspect-square object-cover rounded-lg border" />
                      <span className="block text-[10px] text-center text-gray-400">{START_LABELS[i]}</span>
                    </a>
                  ))}
                </div>
              </div>
            )}

            {current.status === "FINALIZADO" && (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-900/10 p-4 text-sm space-y-1">
                <p><strong>Retorno:</strong> {fmt(current.endAt)} · {current.endKm} km · Kilómetros recorridos: <strong>{kmRecorridos(current) ?? 0} km</strong> <span className="text-xs opacity-70">(calculado automáticamente)</span></p>
                <p>Combustible {current.endFuel || "—"} · Aceite {current.endOil || "—"} · Agua {current.endWater || "—"} · Llantas {current.endTires || "—"}</p>
                {current.endComment && <p><strong>Observaciones:</strong> {current.endComment}</p>}
                {current.endSignature && <img src={current.endSignature} alt="Firma regreso" className="mt-2 h-24 rounded border bg-white object-contain" />}
                {endImgs.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                    {endImgs.map((p, i) => (
                      <a key={i} href={p} target="_blank" rel="noreferrer" className="block">
                        <img src={p} alt={END_LABELS[i]} className="w-full aspect-square object-cover rounded-lg border" />
                        <span className="block text-[10px] text-center text-gray-400">{END_LABELS[i]}</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
