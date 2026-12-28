"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Activity, Car, ShieldCheck, Truck, Crown, Users, AlertTriangle, Loader2, ArrowRight } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";

const SEM: Record<string, string> = { VERDE: "bg-emerald-100 text-emerald-800", AMARILLO: "bg-amber-100 text-amber-800", ROJO: "bg-red-100 text-red-800" };
const SEM_DOT: Record<string, string> = { VERDE: "🟢", AMARILLO: "🟡", ROJO: "🔴" };

function fmt(v?: string | null) {
  if (!v) return "—";
  return new Date(v).toLocaleString("es-GT", { timeZone: "America/Guatemala", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

export default function FlotaDashboardPage() {
  const { token } = useAuth();
  const [loading, setLoading] = useState(true);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [drivers, setDrivers] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [inspections, setInspections] = useState<any[]>([]);
  const [luxury, setLuxury] = useState<any[]>([]);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const h = { Authorization: `Bearer ${token}` };
      const [vR, dR, lR, iR, xR] = await Promise.all([
        fetch("/api/vehicles?limit=200", { headers: h }),
        fetch("/api/vehicle-drivers", { headers: h }),
        fetch("/api/vehicle-logs", { headers: h }),
        fetch("/api/vehicle-inspections", { headers: h }),
        fetch("/api/luxury-trips", { headers: h }),
      ]);
      const [vJ, dJ, lJ, iJ, xJ] = await Promise.all([vR.json(), dR.json(), lR.json(), iR.json(), xR.json()]);
      if (vJ.success) setVehicles(vJ.data || []);
      if (dJ.success) setDrivers(dJ.data || []);
      if (lJ.success) setLogs(lJ.data || []);
      if (iJ.success) setInspections(iJ.data || []);
      if (xJ.success) setLuxury(xJ.data || []);
    } finally { setLoading(false); }
  }, [token]);

  useEffect(() => { load(); }, [load]);

  const stats = useMemo(() => {
    const openLogs = logs.filter((l) => l.status === "EN_USO");
    const openLuxury = luxury.filter((t) => t.status === "ABIERTO");
    const rojos = inspections.filter((i) => i.semaforo === "ROJO");
    const avgScore = inspections.length ? Math.round(inspections.reduce((s, i) => s + (i.score || 0), 0) / inspections.length) : 0;
    const enUso = vehicles.filter((v) => v.status === "EN_USO").length;
    const luxuryCount = vehicles.filter((v) => String(v.fleet || "").toUpperCase() === "LUXURY").length;
    return { openLogs, openLuxury, rojos, avgScore, enUso, luxuryCount, generalCount: vehicles.length - luxuryCount };
  }, [vehicles, logs, inspections, luxury]);

  if (loading) return <div className="p-8 text-center text-gray-500 flex items-center justify-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Cargando dashboard de flota…</div>;

  const kpi = (label: string, value: string | number, sub?: string, color = "text-blue-600") => (
    <Card className="p-4">
      <p className="text-xs text-gray-500">{label}</p>
      <p className={`text-2xl font-bold ${color}`}>{value}</p>
      {sub && <p className="text-[11px] text-gray-400 mt-0.5">{sub}</p>}
    </Card>
  );

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><Activity className="w-6 h-6" /> Dashboard de Flota</h1>
          <p className="text-sm text-gray-500">Resumen de vehículos, pilotos, bitácoras de uso, inspecciones 360 y Luxury VIP.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/bitacora-vehiculos"><Button variant="outline" size="sm" leftIcon={<Truck className="w-4 h-4" />}>Bitácora de uso</Button></Link>
          <Link href="/inspeccion-360"><Button variant="outline" size="sm" leftIcon={<ShieldCheck className="w-4 h-4" />}>Inspección 360</Button></Link>
          <Link href="/luxury-vip"><Button variant="outline" size="sm" leftIcon={<Crown className="w-4 h-4" />}>Luxury VIP</Button></Link>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {kpi("Vehículos flota", stats.generalCount, `${stats.enUso} en uso`, "text-blue-600")}
        {kpi("Vehículos Luxury", stats.luxuryCount, stats.openLuxury.length ? `${stats.openLuxury.length} viaje(s) abierto(s)` : "Sin viajes abiertos", "text-amber-600")}
        {kpi("Usos abiertos", stats.openLogs.length, "Bitácoras EN_USO", "text-orange-600")}
        {kpi("Pilotos / responsables", drivers.length, "Activos", "text-teal-600")}
        {kpi("Inspecciones 360", inspections.length, `Promedio ${stats.avgScore}%`, "text-indigo-600")}
        {kpi("Semáforo rojo", stats.rojos.length, "Inspecciones con críticos", stats.rojos.length ? "text-red-600" : "text-emerald-600")}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card variant="bordered">
          <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
            <h2 className="font-semibold flex items-center gap-2"><Truck className="w-4 h-4" /> Últimas bitácoras de uso</h2>
            <Link href="/bitacora-vehiculos" className="text-xs text-blue-600 inline-flex items-center gap-1">Ver todas <ArrowRight className="w-3 h-3" /></Link>
          </div>
          <div className="p-3 space-y-2">
            {logs.slice(0, 6).map((l) => (
              <div key={l.id} className="rounded-lg border border-gray-200 dark:border-gray-700 p-2.5 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-blue-600">{l.plate}</span>
                  <span className={`px-2 py-0.5 rounded text-[11px] font-medium ${l.status === "EN_USO" ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>{l.status === "EN_USO" ? "En uso" : "Finalizado"}</span>
                </div>
                <p className="text-xs text-gray-500 mt-0.5">{l.responsibleName || l.driver?.name || "—"} · {l.destination || "—"} · {fmt(l.startAt)}</p>
              </div>
            ))}
            {logs.length === 0 && <p className="text-center text-gray-400 py-6 text-sm">Sin bitácoras registradas.</p>}
          </div>
        </Card>

        <Card variant="bordered">
          <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
            <h2 className="font-semibold flex items-center gap-2"><ShieldCheck className="w-4 h-4" /> Últimas inspecciones 360</h2>
            <Link href="/inspeccion-360" className="text-xs text-blue-600 inline-flex items-center gap-1">Ver todas <ArrowRight className="w-3 h-3" /></Link>
          </div>
          <div className="p-3 space-y-2">
            {inspections.slice(0, 6).map((i) => (
              <div key={i.id} className="rounded-lg border border-gray-200 dark:border-gray-700 p-2.5 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-blue-600">{i.plate}</span>
                  <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${SEM[i.semaforo] || ""}`}>{SEM_DOT[i.semaforo]} {i.semaforo} · {i.score}%</span>
                </div>
                <p className="text-xs text-gray-500 mt-0.5">{i.responsibleName || "—"} · {fmt(i.createdAt)}{i.criticos ? ` · ⚠️ ${i.criticos}` : ""}</p>
              </div>
            ))}
            {inspections.length === 0 && <p className="text-center text-gray-400 py-6 text-sm">Sin inspecciones registradas.</p>}
          </div>
        </Card>
      </div>

      {stats.rojos.length > 0 && (
        <Card variant="bordered" className="p-4 border-red-200 dark:border-red-800">
          <h2 className="font-semibold flex items-center gap-2 text-red-700 dark:text-red-300"><AlertTriangle className="w-4 h-4" /> Vehículos con semáforo ROJO en su última inspección</h2>
          <div className="mt-2 space-y-1 text-sm">
            {stats.rojos.slice(0, 8).map((i) => (
              <p key={i.id} className="text-gray-700 dark:text-gray-200">🔴 <strong>{i.plate}</strong> · {i.vehicleName} · {i.score}% · Críticos: {i.criticos || "—"} <span className="text-xs text-gray-400">({fmt(i.createdAt)})</span></p>
            ))}
          </div>
        </Card>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <Link href="/vehiculos"><Card className="p-4 hover:border-blue-400 transition-colors"><p className="font-semibold flex items-center gap-2"><Car className="w-4 h-4" /> Registrar vehículos <ArrowRight className="w-4 h-4 ml-auto" /></p><p className="text-xs text-gray-500 mt-1">Flota general y Luxury VIP</p></Card></Link>
        <Link href="/vehiculos/pilotos"><Card className="p-4 hover:border-blue-400 transition-colors"><p className="font-semibold flex items-center gap-2"><Users className="w-4 h-4" /> Pilotos / responsables <ArrowRight className="w-4 h-4 ml-auto" /></p><p className="text-xs text-gray-500 mt-1">{drivers.length} registrado(s)</p></Card></Link>
        <Link href="/luxury-vip"><Card className="p-4 hover:border-amber-400 transition-colors"><p className="font-semibold flex items-center gap-2"><Crown className="w-4 h-4 text-amber-500" /> Luxury VIP <ArrowRight className="w-4 h-4 ml-auto" /></p><p className="text-xs text-gray-500 mt-1">{luxury.length} viaje(s) · {stats.openLuxury.length} abierto(s)</p></Card></Link>
      </div>
    </div>
  );
}
