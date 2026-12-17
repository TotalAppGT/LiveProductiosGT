"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Crown, ExternalLink, PackageSearch, Sparkles } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/Button";
import {
  INTEGRATION_MODULES,
  INTEGRATION_PATHS,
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

  const enabled = useMemo(() => Boolean(user), [user]);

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

  if (!enabled) {
    router.replace("/dashboard");
    return null;
  }

  // A pantalla completa real: el programa ocupa toda la ventana, igual que si
  // se abriera solo. Así su diseño no se estira ni se corta por el sidebar.
  if (embeddable) {
    return (
      <div className="fixed inset-0 z-50 bg-white">
        {ssoReady ? (
          <iframe
            key={moduleKey}
            src={targetUrl}
            title={module.title}
            className="h-full w-full border-0 bg-white"
            referrerPolicy="no-referrer-when-downgrade"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-sm text-gray-500">
            Preparando la sesión…
          </div>
        )}
        <div className="absolute bottom-4 left-4 z-[60] flex items-center gap-2">
          <button
            onClick={() => router.push("/dashboard")}
            className="rounded-full bg-gray-900/80 px-4 py-2 text-xs font-medium text-white shadow-lg backdrop-blur transition-colors hover:bg-gray-900"
          >
            ← Volver al admin
          </button>
          {moduleKey === "cotizador" && (
            <button
              onClick={() => router.push("/sistema/cotizador-historial")}
              className="rounded-full bg-emerald-600/90 px-4 py-2 text-xs font-medium text-white shadow-lg backdrop-blur transition-colors hover:bg-emerald-700"
            >
              Historial de cotizaciones
            </button>
          )}
        </div>
      </div>
    );
  }

  // Luxury bloquea iframes con X-Frame-Options: se abre en pestaña, ya con la
  // sesión del admin.
  return (
    <div className="flex h-[calc(100vh-6rem)] items-center justify-center p-6">
      <div className="w-full max-w-lg rounded-xl border bg-white p-8 text-center shadow-sm dark:border-gray-800 dark:bg-gray-900">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
          <Icon className="h-6 w-6" />
        </div>
        <h1 className="text-lg font-semibold text-gray-900 dark:text-white">{module.title}</h1>
        <p className="mt-1 text-sm text-gray-500">{module.description}</p>
        <Button className="mt-6" disabled={!ssoReady} onClick={() => window.open(targetUrl, "_blank", "noopener,noreferrer")}>
          <ExternalLink className="h-4 w-4 mr-1" />
          {ssoReady ? `Abrir ${module.menuLabel}` : "Preparando sesión…"}
        </Button>
        <p className="mt-3 text-xs text-gray-400">
          Se abrirá en una pestaña nueva con la sesión de tu usuario del admin.
        </p>
      </div>
    </div>
  );
}
