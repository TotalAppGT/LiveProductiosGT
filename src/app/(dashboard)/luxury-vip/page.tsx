"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Crown, Plus, FileText, Share2, MapPin, Loader2, Check } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/contexts/AuthContext";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import SignaturePad from "@/components/vehicles/SignaturePad";
import { sharePdfWhatsApp } from "@/lib/share-pdf";

const selectClass = "w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-3 text-base text-gray-900 dark:text-white";
const FUEL_LEVELS = ["Lleno", "3/4", "1/2", "1/4", "Reserva"];
const FLUID_LEVELS = ["Lleno", "Medio", "Bajo"];
const TIRE_STATES = ["Buen Estado", "Desgaste medio", "Cambiar"];
const CLEANING = ["Excelente", "Buena", "Regular", "Mala"];
const INVENTORY = ["Completo", "Falta algo", "No revisado"];

function fmt(value?: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString("es-GT", { timeZone: "America/Guatemala", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export default function LuxuryVipPage() {
  const { token } = useAuth();
  const [trips, setTrips] = useState<any[]>([]);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [drivers, setDrivers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showNew, setShowNew] = useState(false);
  const [active, setActive] = useState<any | null>(null);
  const [saving, setSaving] = useState(false);

  // Apertura
  const [clientName, setClientName] = useState("");
  const [pax, setPax] = useState("");
  const [pilotName, setPilotName] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [route, setRoute] = useState("");
  const [startKm, setStartKm] = useState("");
  const [fuelOut, setFuelOut] = useState("Lleno");
  const [oilOut, setOilOut] = useState("Lleno");
  const [waterOut, setWaterOut] = useState("Lleno");
  const [tiresOut, setTiresOut] = useState("Buen Estado");
  const [inventoryOut, setInventoryOut] = useState("Completo");
  const [cleaningOut, setCleaningOut] = useState("Excelente");
  const [obsOut, setObsOut] = useState("");
  const [signatureOut, setSignatureOut] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const [tRes, vRes, dRes] = await Promise.all([
        fetch("/api/luxury-trips", { headers: { Authorization: `Bearer ${token}` } }),
        fetch("/api/vehicles?limit=200", { headers: { Authorization: `Bearer ${token}` } }),
        fetch("/api/vehicle-drivers", { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      const [tJ, vJ, dJ] = await Promise.all([tRes.json(), vRes.json(), dRes.json()]);
      if (tJ.success) setTrips(tJ.data || []);
      if (vJ.success) setVehicles(vJ.data || []);
      if (dJ.success) setDrivers(dJ.data || []);
    } catch { toast.error("Error al cargar Luxury VIP"); } finally { setLoading(false); }
  }, [token]);

  useEffect(() => { load(); }, [load]);

  const luxuryVehicles = useMemo(() => vehicles.filter((v) => String(v.fleet || "").toUpperCase() === "LUXURY"), [vehicles]);

  function resetForm() {
    setClientName(""); setPax(""); setPilotName(""); setVehicleId(""); setRoute(""); setStartKm("");
    setFuelOut("Lleno"); setOilOut("Lleno"); setWaterOut("Lleno"); setTiresOut("Buen Estado");
    setInventoryOut("Completo"); setCleaningOut("Excelente"); setObsOut(""); setSignatureOut(null);
  }

  function onSelectVehicle(id: string) {
    setVehicleId(id);
    const v = luxuryVehicles.find((x) => x.id === id);
    if (v?.mileage != null) setStartKm(String(v.mileage));
  }

  async function openTrip() {
    if (!vehicleId) return toast.error("Selecciona el vehículo VIP (Mercedes)");
    if (!clientName.trim()) return toast.error("Escribe el cliente");
    if (!pilotName) return toast.error("Selecciona el piloto");
    if (!startKm) return toast.error("Ingresa el kilometraje de salida");
    setSaving(true);
    try {
      const res = await fetch("/api/luxury-trips", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ vehicleId, clientName: clientName.trim(), pax: pax || undefined, pilotName, route: route.trim() || undefined, startKm, fuelOut, oilOut, waterOut, tiresOut, inventoryOut, cleaningOut, obsOut: obsOut.trim() || undefined, signatureOut: signatureOut || undefined }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success) {
        toast.success(json.message || "Viaje VIP iniciado");
        setShowNew(false); resetForm(); await load();
        if (json.data?.id) openDetail({ id: json.data.id });
      } else toast.error(json?.error || "No se pudo iniciar el viaje");
    } catch { toast.error("Error de conexión"); } finally { setSaving(false); }
  }

  function openDetail(row: any) {
    setActive({ ...row, _loading: true });
    fetch(`/api/luxury-trips/${row.id}`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json()).then((j) => setActive(j.success ? j.data : row)).catch(() => setActive(row));
  }

  return (
    <div className="p-4 md:p-6 max-w-5xl mx-auto">
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><Crown className="w-6 h-6 text-amber-500" /> Luxury VIP</h1>
          <p className="text-sm text-gray-500">Viajes de las Mercedes VIP: apertura, paradas, cierre con firma, PDF y hoja Luxury.</p>
        </div>
        <Button onClick={() => { resetForm(); setShowNew(true); }} leftIcon={<Plus className="w-4 h-4" />}>Nuevo viaje VIP</Button>
      </div>

      {luxuryVehicles.length === 0 && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          No hay vehículos marcados como <strong>Luxury VIP</strong>. Un admin puede registrarlos en <strong>Vehículos</strong> eligiendo flota “Luxury VIP” (se guardan en la hoja VehiculosLuxury).
        </div>
      )}

      {loading ? (
        <p className="text-center text-gray-500 py-8 flex items-center justify-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Cargando viajes VIP…</p>
      ) : (
        <div className="grid gap-3">
          {trips.map((t) => (
            <Card key={t.id} className="p-4 cursor-pointer hover:border-amber-400 transition-colors" onClick={() => openDetail(t)}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-amber-700">{t.plate}</span>
                    <span className="text-sm text-gray-700 dark:text-gray-200">{t.vehicleName}</span>
                    <span className={`px-2 py-0.5 rounded text-xs font-medium ${t.status === "ABIERTO" ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>{t.status === "ABIERTO" ? "En curso" : "Cerrado"}</span>
                    <span className="text-[11px] text-gray-400">{t.code}</span>
                  </div>
                  <p className="text-sm text-gray-700 dark:text-gray-200 mt-1">👤 Cliente: {t.clientName}{t.pax ? ` (${t.pax} pax)` : ""} · Piloto: {t.pilotName}</p>
                  <p className="text-xs text-gray-400 mt-0.5">Salida: {fmt(t.startAt)} · {t.startKm} km{t.route ? ` · Ruta: ${t.route}` : ""}{t.endKm != null ? ` · Regreso: ${fmt(t.endAt)} · ${t.endKm} km (${t.kmTotal ?? 0} km)` : ""}</p>
                </div>
                <Crown className="w-5 h-5 text-amber-400 shrink-0" />
              </div>
            </Card>
          ))}
          {trips.length === 0 && <p className="text-center text-gray-400 py-8">No hay viajes VIP registrados.</p>}
        </div>
      )}

      {/* Modal nuevo viaje */}
      <Modal isOpen={showNew} onClose={() => setShowNew(false)} title="Nuevo viaje Luxury VIP · Apertura" size="xl">
        <div className="space-y-4 p-1 max-h-[78vh] overflow-y-auto">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Vehículo VIP *</label>
              <select value={vehicleId} onChange={(e) => onSelectVehicle(e.target.value)} className={selectClass}>
                <option value="">Seleccionar vehículo VIP…</option>
                {luxuryVehicles.map((v: any) => <option key={v.id} value={v.id}>{v.plate} · {v.name}{v.mileage != null ? ` · ${v.mileage} km` : ""}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Piloto *</label>
              <select value={pilotName} onChange={(e) => setPilotName(e.target.value)} className={selectClass}>
                <option value="">Seleccionar piloto…</option>
                {drivers.map((d: any) => <option key={d.id} value={d.name}>{d.name} · {d.position}</option>)}
              </select>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Input label="Cliente *" value={clientName} onChange={(e) => setClientName(e.target.value)} className="h-11 text-base" />
            <Input label="Pax" type="number" min="1" value={pax} onChange={(e) => setPax(e.target.value)} className="h-11 text-base" />
            <Input label="Kilometraje salida *" type="number" value={startKm} onChange={(e) => setStartKm(e.target.value)} className="h-11 text-base" />
          </div>
          <Input label="Ruta / destino" value={route} onChange={(e) => setRoute(e.target.value)} className="h-11 text-base" placeholder="Ej: Aeropuerto → Antigua → Hotel…" />
          <div className="grid gap-3 sm:grid-cols-3">
            <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Combustible</label><select value={fuelOut} onChange={(e) => setFuelOut(e.target.value)} className={selectClass}>{FUEL_LEVELS.map((x) => <option key={x}>{x}</option>)}</select></div>
            <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Aceite</label><select value={oilOut} onChange={(e) => setOilOut(e.target.value)} className={selectClass}>{FLUID_LEVELS.map((x) => <option key={x}>{x}</option>)}</select></div>
            <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Agua</label><select value={waterOut} onChange={(e) => setWaterOut(e.target.value)} className={selectClass}>{FLUID_LEVELS.map((x) => <option key={x}>{x}</option>)}</select></div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Llantas</label><select value={tiresOut} onChange={(e) => setTiresOut(e.target.value)} className={selectClass}>{TIRE_STATES.map((x) => <option key={x}>{x}</option>)}</select></div>
            <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Inventario</label><select value={inventoryOut} onChange={(e) => setInventoryOut(e.target.value)} className={selectClass}>{INVENTORY.map((x) => <option key={x}>{x}</option>)}</select></div>
            <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Limpieza</label><select value={cleaningOut} onChange={(e) => setCleaningOut(e.target.value)} className={selectClass}>{CLEANING.map((x) => <option key={x}>{x}</option>)}</select></div>
          </div>
          <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Observaciones de apertura</label><textarea value={obsOut} onChange={(e) => setObsOut(e.target.value)} rows={2} className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2.5 text-base text-gray-900 dark:text-white" /></div>
          <SignaturePad label="Firma de apertura / entrega (opcional)" value={signatureOut} onChange={setSignatureOut} hint="Opcional." />
          <Button onClick={openTrip} isLoading={saving} size="lg" className="w-full min-h-[52px] text-base font-semibold" leftIcon={<Check className="w-5 h-5" />}>Iniciar viaje VIP y generar PDF</Button>
        </div>
      </Modal>

      {active && <LuxuryTripDetailModal trip={active} token={token || ""} onClose={() => setActive(null)} onUpdated={async () => { await load(); }} onReload={() => openDetail(active)} />}
    </div>
  );
}

function LuxuryTripDetailModal({ trip, token, onClose, onUpdated, onReload }: { trip: any; token: string; onClose: () => void; onUpdated: () => Promise<void>; onReload: () => void }) {
  const t = trip;
  const isOpen = t.status === "ABIERTO";
  const [mode, setMode] = useState<"view" | "stop" | "close">("view");
  const [saving, setSaving] = useState(false);

  const [place, setPlace] = useState("");
  const [activity, setActivity] = useState("");
  const [stopKm, setStopKm] = useState("");
  const [stopNotes, setStopNotes] = useState("");

  const [endKm, setEndKm] = useState("");
  const [fuelIn, setFuelIn] = useState("Lleno");
  const [oilIn, setOilIn] = useState("Lleno");
  const [waterIn, setWaterIn] = useState("Lleno");
  const [tiresIn, setTiresIn] = useState("Buen Estado");
  const [inventoryIn, setInventoryIn] = useState("Completo");
  const [cleaningIn, setCleaningIn] = useState("Excelente");
  const [obsIn, setObsIn] = useState("");
  const [signatureIn, setSignatureIn] = useState<string | null>(null);

  async function addStop() {
    if (!place.trim()) return toast.error("Escribe el lugar de la parada");
    setSaving(true);
    try {
      const res = await fetch(`/api/luxury-trips/${t.id}/stops`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ place: place.trim(), activity: activity.trim() || undefined, km: stopKm || undefined, notes: stopNotes.trim() || undefined }) });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success) { toast.success(json.message || "Parada registrada"); setMode("view"); setPlace(""); setActivity(""); setStopKm(""); setStopNotes(""); await onUpdated(); onReload(); }
      else toast.error(json?.error || "Error");
    } catch { toast.error("Error de conexión"); } finally { setSaving(false); }
  }

  async function closeTrip() {
    if (!endKm || Number(endKm) < Number(t.startKm)) return toast.error(`Kilometraje de entrada inválido (mínimo ${t.startKm} km)`);
    setSaving(true);
    try {
      const res = await fetch(`/api/luxury-trips/${t.id}`, { method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ endKm, fuelIn, oilIn, waterIn, tiresIn, inventoryIn, cleaningIn, obsIn: obsIn.trim() || undefined, signatureIn: signatureIn || undefined }) });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success) { toast.success(json.message || "Viaje cerrado"); await onUpdated(); onClose(); }
      else toast.error(json?.error || "Error");
    } catch { toast.error("Error de conexión"); } finally { setSaving(false); }
  }

  const pdfUrl = `/api/luxury-trips/${t.id}/pdf`;

  return (
    <Modal isOpen onClose={onClose} title={`Luxury VIP · ${t.plate} · ${t.code || ""}`} size="2xl">
      <div className="space-y-4 p-1 max-h-[78vh] overflow-y-auto">
        {t._loading ? <p className="py-8 text-center text-gray-500">Cargando…</p> : (
          <>
            <div className="flex flex-wrap gap-2">
              <a href={pdfUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 px-3 py-2 text-xs font-semibold text-gray-800 dark:bg-gray-800 dark:text-gray-100"><FileText className="w-4 h-4" /> Ver PDF</a>
              <button type="button" onClick={() => sharePdfWhatsApp(pdfUrl, `luxury-${t.plate}-${t.code || t.id}.pdf`, `Luxury VIP ${t.plate}`, `Viaje ${t.code} · ${t.clientName} · Piloto ${t.pilotName}`)} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-2 text-xs font-semibold text-white"><Share2 className="w-4 h-4" /> Compartir PDF por WhatsApp</button>
              {isOpen && mode === "view" && (
                <>
                  <button type="button" onClick={() => setMode("stop")} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-100 px-3 py-2 text-xs font-semibold text-blue-800"><MapPin className="w-4 h-4" /> Agregar parada</button>
                  <button type="button" onClick={() => { setMode("close"); setEndKm(String(t.endKm || t.startKm)); }} className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white"><Check className="w-4 h-4" /> Cerrar viaje</button>
                </>
              )}
              {mode !== "view" && <button type="button" onClick={() => setMode("view")} className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold"><MapPin className="w-4 h-4" /> Volver</button>}
            </div>

            {mode === "stop" ? (
              <div className="space-y-3 rounded-xl border border-blue-200 p-4">
                <p className="font-semibold text-blue-800">Nueva parada</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Input label="Lugar *" value={place} onChange={(e) => setPlace(e.target.value)} className="h-11 text-base" />
                  <Input label="Actividad" value={activity} onChange={(e) => setActivity(e.target.value)} className="h-11 text-base" placeholder="Ej: almuerzo, espera de vuelo…" />
                  <Input label="Km" type="number" value={stopKm} onChange={(e) => setStopKm(e.target.value)} className="h-11 text-base" />
                  <Input label="Notas" value={stopNotes} onChange={(e) => setStopNotes(e.target.value)} className="h-11 text-base" />
                </div>
                <Button onClick={addStop} isLoading={saving} className="w-full">Guardar parada</Button>
              </div>
            ) : mode === "close" ? (
              <div className="space-y-3 rounded-xl border border-amber-200 p-4">
                <p className="font-semibold text-amber-800">Cerrar viaje VIP · Retorno</p>
                <div className="grid gap-3 sm:grid-cols-4">
                  <Input label="Km entrada *" type="number" value={endKm} onChange={(e) => setEndKm(e.target.value)} className="h-11 text-base" />
                  <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Combustible</label><select value={fuelIn} onChange={(e) => setFuelIn(e.target.value)} className={selectClass}>{FUEL_LEVELS.map((x) => <option key={x}>{x}</option>)}</select></div>
                  <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Aceite</label><select value={oilIn} onChange={(e) => setOilIn(e.target.value)} className={selectClass}>{FLUID_LEVELS.map((x) => <option key={x}>{x}</option>)}</select></div>
                  <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Agua</label><select value={waterIn} onChange={(e) => setWaterIn(e.target.value)} className={selectClass}>{FLUID_LEVELS.map((x) => <option key={x}>{x}</option>)}</select></div>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Llantas</label><select value={tiresIn} onChange={(e) => setTiresIn(e.target.value)} className={selectClass}>{TIRE_STATES.map((x) => <option key={x}>{x}</option>)}</select></div>
                  <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Inventario</label><select value={inventoryIn} onChange={(e) => setInventoryIn(e.target.value)} className={selectClass}>{INVENTORY.map((x) => <option key={x}>{x}</option>)}</select></div>
                  <div><label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Limpieza</label><select value={cleaningIn} onChange={(e) => setCleaningIn(e.target.value)} className={selectClass}>{CLEANING.map((x) => <option key={x}>{x}</option>)}</select></div>
                </div>
                <textarea value={obsIn} onChange={(e) => setObsIn(e.target.value)} rows={2} placeholder="Observaciones de cierre" className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2.5 text-base text-gray-900 dark:text-white" />
                <SignaturePad label="Firma de cierre / recepción del cliente (opcional)" value={signatureIn} onChange={setSignatureIn} hint="Opcional." />
                <Button onClick={closeTrip} isLoading={saving} className="w-full min-h-[48px]" leftIcon={<Check className="w-4 h-4" />}>Cerrar viaje VIP y generar PDF</Button>
              </div>
            ) : (
              <>
                <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-900/10 p-4 text-sm space-y-1">
                  <p><strong>Cliente:</strong> {t.clientName}{t.pax ? ` · ${t.pax} pax` : ""} · <strong>Piloto:</strong> {t.pilotName}</p>
                  <p><strong>Vehículo:</strong> {t.plate} · {t.vehicleName} · <strong>Ruta:</strong> {t.route || "—"}</p>
                  <p><strong>Salida:</strong> {fmt(t.startAt)} · {t.startKm} km · Combustible {t.fuelOut || "—"} · Aceite {t.oilOut || "—"} · Agua {t.waterOut || "—"} · Llantas {t.tiresOut || "—"}</p>
                  <p><strong>Inventario:</strong> {t.inventoryOut || "—"} · <strong>Limpieza:</strong> {t.cleaningOut || "—"}{t.obsOut ? ` · Obs: ${t.obsOut}` : ""}</p>
                  {t.status === "CERRADO" && (
                    <p className="pt-1 border-t border-amber-200/70"><strong>Cierre:</strong> {fmt(t.endAt)} · {t.endKm} km · Recorrido {t.kmTotal ?? Math.max(0, Number(t.endKm || 0) - Number(t.startKm))} km · Combustible {t.fuelIn || "—"} · Inventario {t.inventoryIn || "—"} · Limpieza {t.cleaningIn || "—"}{t.obsIn ? ` · ${t.obsIn}` : ""}</p>
                  )}
                  {t.signatureOut && <img src={t.signatureOut} alt="Firma apertura" className="mt-2 h-20 rounded border bg-white object-contain" />}
                  {t.signatureIn && <img src={t.signatureIn} alt="Firma cierre" className="mt-2 h-20 rounded border bg-white object-contain" />}
                </div>
                {(t.stops || []).length > 0 && (
                  <div className="rounded-xl border border-gray-200 dark:border-gray-700 p-3">
                    <p className="text-xs font-bold uppercase tracking-wide text-gray-500 mb-2">Paradas ({t.stops.length})</p>
                    <div className="space-y-2">
                      {t.stops.map((s: any) => (
                        <div key={s.id} className="text-sm text-gray-700 dark:text-gray-200">
                          <strong>#{s.num} · {s.place}</strong> <span className="text-xs text-gray-400">· {fmt(s.at)}{s.km != null ? ` · ${s.km} km` : ""}</span>
                          {(s.activity || s.notes) && <p className="text-xs text-gray-500">{[s.activity, s.notes].filter(Boolean).join(" · ")}</p>}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
