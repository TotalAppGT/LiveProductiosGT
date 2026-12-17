"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import {
  INTEGRATION_MODULES,
  INTEGRATION_PATHS,
  type IntegrationModuleKey,
} from "@/lib/integrations";

export default function IntegrationModulePage({ moduleKey }: { moduleKey: IntegrationModuleKey }) {
  const { user, token } = useAuth();
  const router = useRouter();
  const module = INTEGRATION_MODULES[moduleKey];
  const targetUrl = INTEGRATION_PATHS[moduleKey];
  const [ssoReady, setSsoReady] = useState(false);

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

  // A pantalla completa real: el programa ocupa toda la ventana, igual que si
  // se abriera solo. Así su diseño no se estira ni se corta por el sidebar.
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
