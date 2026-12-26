"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import {
  INTEGRATION_MODULES,
  INTEGRATION_PATHS,
  type IntegrationModuleKey,
} from "@/lib/integrations";
import { canAccessPrograms } from "@/lib/program-access";
import ProgramAccessDenied from "@/components/integrations/ProgramAccessDenied";

type SsoState = "loading" | "ready" | "expired" | "error";

export default function IntegrationModulePage({ moduleKey }: { moduleKey: IntegrationModuleKey }) {
  const { user, token, logout } = useAuth();
  const router = useRouter();
  const allowed = !!user && canAccessPrograms(user);
  const module = INTEGRATION_MODULES[moduleKey];
  const targetUrl = INTEGRATION_PATHS[moduleKey];
  const [ssoState, setSsoState] = useState<SsoState>("loading");
  const [ssoMessage, setSsoMessage] = useState("");

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    setSsoState("loading");
    setSsoMessage("");

    async function prepareSession() {
      try {
        const response = await fetch("/api/integrations/cotizador/session", {
          method: "POST",
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.ok) {
          if (cancelled) return;
          if (response.status === 401) {
            setSsoState("expired");
            setSsoMessage("Tu sesión del admin expiró. Vuelve a iniciar sesión para continuar.");
          } else {
            setSsoState("error");
            setSsoMessage(
              payload.error || "No se pudo preparar la sesión de los módulos integrados."
            );
          }
          return;
        }

        // Confirmar que la cookie SSO realmente quedó activa antes de mostrar
        // el módulo, para no mostrar nunca el login interno del Cotizador.
        const check = await fetch("/api/sesion", {
          credentials: "include",
          cache: "no-store",
        });
        const session = await check.json().catch(() => null);
        if (!check.ok || !session?.authenticated) {
          if (!cancelled) {
            setSsoState("expired");
            setSsoMessage("No se pudo validar la sesión con el Cotizador. Vuelve a iniciar sesión.");
          }
          return;
        }

        if (!cancelled) setSsoState("ready");
      } catch {
        if (!cancelled) {
          setSsoState("error");
          setSsoMessage("No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.");
        }
      }
    }

    prepareSession();
    return () => {
      cancelled = true;
    };
  }, [token, allowed]);

  useEffect(() => {
    function handleIntegrationMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === "live:integration-auth-required") {
        setSsoState("expired");
        setSsoMessage("Tu sesión expiró. Vuelve a iniciar sesión para continuar.");
      }
    }
    window.addEventListener("message", handleIntegrationMessage);
    return () => window.removeEventListener("message", handleIntegrationMessage);
  }, []);

  async function handleRelogin() {
    try {
      await logout();
    } catch {
      // Continuar al login aunque falle el cierre de sesión local.
    }
    router.replace("/login");
  }

  if (!user) {
    return <div className="p-8 text-center text-gray-500">Cargando módulo…</div>;
  }

  if (!allowed) {
    return <ProgramAccessDenied moduleName={module.title} />;
  }

  // A pantalla completa real: el programa ocupa toda la ventana, igual que si
  // se abriera solo. Así su diseño no se estira ni se corta por el sidebar.
  return (
    <div className="fixed inset-0 z-50 bg-white">
      {ssoState === "ready" ? (
        <iframe
          key={moduleKey}
          src={targetUrl}
          title={module.title}
          className="h-full w-full border-0 bg-white"
          referrerPolicy="no-referrer-when-downgrade"
        />
      ) : ssoState === "loading" ? (
        <div className="flex h-full items-center justify-center text-sm text-gray-500">
          Preparando la sesión…
        </div>
      ) : (
        <div className="flex h-full items-center justify-center p-6">
          <div className="w-full max-w-md rounded-xl border border-gray-200 bg-white p-6 text-center shadow-sm">
            <h2 className="text-lg font-semibold text-gray-900">
              {ssoState === "expired" ? "Sesión expirada" : "No se pudo abrir el módulo"}
            </h2>
            <p className="mt-2 text-sm text-gray-500">{ssoMessage}</p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={handleRelogin}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-700"
              >
                Iniciar sesión nuevamente
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50"
              >
                Reintentar
              </button>
            </div>
          </div>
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
