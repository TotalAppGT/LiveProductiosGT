"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Crown,
  ExternalLink,
  HardHat,
  Lock,
  PackageSearch,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import {
  INTEGRATION_MODULES,
  INTEGRATION_PATHS,
  isIntegrationTester,
  type IntegrationModule,
  type IntegrationModuleKey,
} from "@/lib/integrations";

const MODULE_ICON: Record<IntegrationModuleKey, typeof Crown> = {
  cotizador: Sparkles,
  requerimiento: PackageSearch,
  luxury: Crown,
};

export default function IntegrationModulePage({ moduleKey }: { moduleKey: IntegrationModuleKey }) {
  const { user, token } = useAuth();
  const router = useRouter();
  const module = INTEGRATION_MODULES[moduleKey];
  const Icon = MODULE_ICON[moduleKey];
  const targetUrl = INTEGRATION_PATHS[moduleKey];
  const embeddable = moduleKey !== "luxury";
  const [ssoReady, setSsoReady] = useState(false);
  const [frameKey, setFrameKey] = useState(0);

  const tester = useMemo(() => {
    const role = (user as any)?.role;
    // Daniel sigue teniendo acceso por correo y, además, cualquier
    // administrador/dueño/jefe puede entrar a los programas integrados.
    return (
      isIntegrationTester((user as any)?.email) ||
      role === "DUENO" ||
      role === "ADMIN" ||
      role === "JEFE"
    );
  }, [user]);

  useEffect(() => {
    let cancelled = false;
    async function prepareSession() {
      try {
        await fetch("/api/integrations/cotizador/session", {
          method: "POST",
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
      } catch {
        // Si falla el SSO, el Cotizador muestra su login normal.
      } finally {
        if (!cancelled) setSsoReady(true);
      }
    }
    prepareSession();
    return () => {
      cancelled = true;
    };
  }, [token]);

  if (!user) {
    return <div className="p-8 text-center text-gray-500">Cargando módulo…</div>;
  }

  if (!tester) {
    return <ConstructionPage module={module} Icon={Icon} onBack={() => router.push("/dashboard")} />;
  }

  return (
    <div className="p-4 md:p-6 max-w-7xl mx-auto">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-700">
              <HardHat className="h-3 w-3" /> Modo pruebas
            </span>
            <span className="text-[11px] text-gray-500">Solo Daniel Martinez</span>
          </div>
          <h1 className="mt-2 flex items-center gap-2 text-2xl font-bold">
            <Icon className="h-6 w-6 text-emerald-600" /> {module.title}
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-gray-500">{module.description}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => router.push("/dashboard")}>
            <ArrowLeft className="h-4 w-4 mr-1" /> Volver
          </Button>
          {embeddable && ssoReady && (
            <Button variant="outline" size="sm" onClick={() => setFrameKey((k) => k + 1)}>
              <RefreshCw className="h-4 w-4 mr-1" /> Recargar
            </Button>
          )}
          <Button size="sm" onClick={() => window.open(targetUrl, "_blank", "noopener,noreferrer")}>
            <ExternalLink className="h-4 w-4 mr-1" /> Abrir en pestaña
          </Button>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-3 mb-4">
        <PhaseCard
          number="1"
          title="Acceso integrado"
          detail="El Cotizador se sirve dentro del admin, bajo /cotizador."
          status="active"
        />
        <PhaseCard
          number="2"
          title="Sesión única"
          detail="El admin deja lista la sesión y entrás sin otro login."
          status="active"
        />
        <PhaseCard
          number="3"
          title="R2 e historial"
          detail="Cotizaciones y PDFs guardados en R2, con historial dentro del admin."
          status="pending"
        />
      </div>

      {embeddable ? (
        <Card className="overflow-hidden p-0">
          <div className="flex items-center justify-between gap-2 border-b bg-gray-50 px-4 py-2 text-xs text-gray-500">
            <span>Cotizador integrado · sesión del admin</span>
            <span className="font-mono text-[10px] text-gray-400">{targetUrl}</span>
          </div>
          {ssoReady ? (
            <iframe
              key={frameKey}
              src={targetUrl}
              title={module.title}
              className="h-[75vh] w-full bg-white"
              referrerPolicy="no-referrer-when-downgrade"
            />
          ) : (
            <div className="flex h-[75vh] items-center justify-center text-sm text-gray-500">
              Preparando la sesión del Cotizador…
            </div>
          )}
        </Card>
      ) : (
        <Card className="p-6">
          <div className="flex flex-col items-start gap-4 md:flex-row md:items-center md:justify-between">
            <div className="flex items-start gap-3">
              <div className="rounded-xl bg-emerald-50 p-3 text-emerald-600">
                <Icon className="h-6 w-6" />
              </div>
              <div>
                <h2 className="font-semibold text-gray-900">Abrir módulo original</h2>
                <p className="mt-1 max-w-2xl text-sm text-gray-500">
                  {module.key === "luxury"
                    ? "Luxury Travel protege su pantalla para abrirse en pestaña. Al abrirla, usa la sesión del admin."
                    : "El módulo se abre en una pestaña con la sesión del admin."}
                </p>
                <p className="mt-2 text-[11px] text-gray-400">{targetUrl}</p>
              </div>
            </div>
            <Button onClick={() => window.open(targetUrl, "_blank", "noopener,noreferrer")}>
              <ExternalLink className="h-4 w-4 mr-1" /> Abrir {module.menuLabel}
            </Button>
          </div>
        </Card>
      )}

      <p className="mt-4 text-[11px] text-gray-400">
        Fase 1 de integración. Los demás usuarios ven “Sistema en construcción · próximamente {module.menuLabel}”.
      </p>
    </div>
  );
}

function ConstructionPage({
  module,
  Icon,
  onBack,
}: {
  module: IntegrationModule;
  Icon: typeof Crown;
  onBack: () => void;
}) {
  return (
    <div className="flex min-h-[75vh] items-center justify-center p-4 md:p-6">
      <Card className="w-full max-w-3xl overflow-hidden p-0">
        <div className="bg-[#0b141a] px-6 py-8 text-white md:px-10">
          <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-400">
            <HardHat className="h-4 w-4" /> Live Productions GT
          </div>
          <h1 className="mt-3 text-2xl font-bold md:text-3xl">Sistema en construcción</h1>
          <p className="mt-1 text-sm text-gray-300">Próximamente: {module.title}</p>
        </div>
        <div className="p-6 md:p-10">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-amber-50 p-3 text-amber-600">
              <Icon className="h-6 w-6" />
            </div>
            <div>
              <h2 className="font-semibold text-gray-900">{module.menuLabel}</h2>
              <p className="mt-1 text-sm text-gray-500">{module.description}</p>
            </div>
          </div>

          <div className="mt-6 grid gap-2 sm:grid-cols-2">
            {module.features.map((f) => (
              <div key={f} className="flex items-center gap-2 rounded-lg border bg-gray-50 px-3 py-2 text-xs text-gray-500">
                <Lock className="h-3.5 w-3.5 text-gray-400" /> {f}
              </div>
            ))}
          </div>

          <div className="mt-6 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            El resto del sistema sigue funcionando normalmente. Este módulo se habilitará cuando termine su integración.
          </div>

          <div className="mt-6 flex justify-end">
            <Button variant="outline" onClick={onBack}>
              <ArrowLeft className="h-4 w-4 mr-1" /> Volver al dashboard
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}

function PhaseCard({
  number,
  title,
  detail,
  status,
}: {
  number: string;
  title: string;
  detail: string;
  status: "active" | "pending";
}) {
  const active = status === "active";
  return (
    <Card className={`p-4 ${active ? "border-emerald-200 bg-emerald-50/40" : ""}`}>
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-bold uppercase tracking-wide text-gray-400">Fase {number}</span>
        {active ? (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" /> En curso
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-gray-400">
            <Clock className="h-3.5 w-3.5" /> Pendiente
          </span>
        )}
      </div>
      <p className="mt-1 text-sm font-semibold text-gray-900">{title}</p>
      <p className="mt-1 text-xs text-gray-500">{detail}</p>
    </Card>
  );
}
