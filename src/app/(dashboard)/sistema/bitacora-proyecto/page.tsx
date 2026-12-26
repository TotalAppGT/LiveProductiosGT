"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ClipboardList, RefreshCw, History } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/Button";
import { canAccessPrograms } from "@/lib/program-access";
import ProgramAccessDenied from "@/components/integrations/ProgramAccessDenied";

type Milestone = {
  date: string;
  area: string;
  title: string;
  detail: string;
  status: "LISTO" | "PROBADO" | "EN PROCESO" | "PENDIENTE" | string;
  evidence?: string;
};

type ActivityRow = {
  id: string;
  action: string;
  resource: string | null;
  details: string;
  createdAt: string;
  userName: string;
  userRole: string;
};

type BitacoraResponse = {
  success: boolean;
  error?: string;
  data?: {
    milestones: Milestone[];
    activities: ActivityRow[];
  };
};

const STATUS_CLASS: Record<string, string> = {
  PROBADO: "bg-emerald-100 text-emerald-800 border-emerald-200",
  LISTO: "bg-blue-100 text-blue-800 border-blue-200",
  "EN PROCESO": "bg-amber-100 text-amber-800 border-amber-200",
  PENDIENTE: "bg-gray-100 text-gray-700 border-gray-200",
};

function formatDate(value: string) {
  const dateOnly = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) {
    const d = new Date(`${dateOnly[1]}-${dateOnly[2]}-${dateOnly[3]}T12:00:00Z`);
    return d.toLocaleDateString("es-GT", { timeZone: "UTC", day: "2-digit", month: "short", year: "numeric" });
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString("es-GT", {
    timeZone: "America/Guatemala",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function BitacoraProyectoPage() {
  const { user, token } = useAuth();
  const router = useRouter();
  const allowed = !!user && canAccessPrograms(user);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [activities, setActivities] = useState<ActivityRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!token || !allowed) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/sistema/bitacora", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json: BitacoraResponse = await res.json();
      if (!json.success || !json.data) {
        setError(json.error || "No se pudo cargar la bitácora");
        return;
      }
      setMilestones(json.data.milestones || []);
      setActivities(json.data.activities || []);
    } catch {
      setError("Error de conexión al cargar la bitácora");
    } finally {
      setLoading(false);
    }
  }, [token, allowed]);

  useEffect(() => {
    load();
  }, [load]);

  if (!allowed) {
    return <ProgramAccessDenied moduleName="Bitácora del proyecto" />;
  }

  return (
    <div className="mx-auto max-w-7xl p-4 md:p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <ClipboardList className="h-6 w-6 text-emerald-600" /> Bitácora del proyecto
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Registro de avances del sistema Admin, integraciones y consultas atendidas por LUNA.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => router.push("/dashboard")}>
            <ArrowLeft className="h-4 w-4 mr-1" /> Volver
          </Button>
          <Button variant="outline" size="sm" onClick={load} disabled={loading}>
            <RefreshCw className="h-4 w-4 mr-1" /> Actualizar
          </Button>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-5">
        <section className="lg:col-span-3 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
          <div className="border-b border-gray-100 px-4 py-3">
            <h2 className="text-sm font-semibold text-gray-800">Avances y entregables</h2>
            <p className="text-xs text-gray-500">{milestones.length} actividades registradas</p>
          </div>
          <div className="divide-y divide-gray-100">
            {loading && milestones.length === 0 && (
              <div className="px-4 py-8 text-center text-sm text-gray-400">Cargando…</div>
            )}
            {milestones.map((item, index) => (
              <article key={`${item.date}-${item.title}-${index}`} className="px-4 py-3">
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-gray-500">{formatDate(item.date)}</span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                      STATUS_CLASS[item.status] || STATUS_CLASS.PENDIENTE
                    }`}
                  >
                    {item.status}
                  </span>
                  <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600">
                    {item.area}
                  </span>
                </div>
                <h3 className="text-sm font-semibold text-gray-900">{item.title}</h3>
                <p className="mt-1 text-sm text-gray-600">{item.detail}</p>
                {item.evidence && (
                  <p className="mt-1 text-xs text-gray-400">Evidencia: {item.evidence}</p>
                )}
              </article>
            ))}
          </div>
        </section>

        <section className="lg:col-span-2 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
          <div className="border-b border-gray-100 px-4 py-3">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-gray-800">
              <History className="h-4 w-4 text-emerald-600" /> Actividad reciente de LUNA
            </h2>
            <p className="text-xs text-gray-500">
              Consultas y respuestas registradas automáticamente ({activities.length})
            </p>
          </div>
          <div className="max-h-[70vh] divide-y divide-gray-100 overflow-y-auto">
            {loading && activities.length === 0 && (
              <div className="px-4 py-8 text-center text-sm text-gray-400">Cargando…</div>
            )}
            {!loading && activities.length === 0 && (
              <div className="px-4 py-8 text-center text-sm text-gray-400">
                Aún no hay consultas registradas. Cuando LUNA responda por WhatsApp o desde el admin, aparecerán aquí.
              </div>
            )}
            {activities.map((item) => (
              <div key={item.id} className="px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-gray-700">{item.userName}</span>
                  <span className="text-[11px] text-gray-400">{formatDate(item.createdAt)}</span>
                </div>
                <p className="mt-1 text-xs text-gray-600">{item.details}</p>
                <p className="mt-1 text-[11px] uppercase tracking-wide text-gray-400">
                  {item.resource || item.action}
                </p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
