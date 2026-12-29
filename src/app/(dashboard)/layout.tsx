"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { MainLayout } from "@/components/layout/MainLayout";
import { PageLoader } from "@/components/ui/LoadingSpinner";
import { canAccessPath } from "@/lib/access-modules";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, loading, initialized } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (initialized && !user) {
      router.replace("/login");
    }
  }, [user, initialized, router]);

  if (loading || !initialized) {
    return <PageLoader text="Cargando..." />;
  }

  if (!user) return null;

  const allowed = canAccessPath(user, pathname);
  const homeHref = canAccessPath(user, "/dashboard") ? "/dashboard" : canAccessPath(user, "/tareas") ? "/tareas" : "/dashboard";

  return (
    <MainLayout>
      {allowed ? (
        children
      ) : (
        <div className="mx-auto max-w-xl rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center dark:border-amber-800 dark:bg-amber-900/20">
          <h1 className="text-lg font-bold text-amber-800 dark:text-amber-200">No tienes acceso a este módulo</h1>
          <p className="mt-2 text-sm text-amber-700 dark:text-amber-300">
            Tu usuario no tiene habilitado este módulo. Si necesitás acceso, pedile a un administrador que lo active en <strong>Personal → Editar Trabajador → Permisos de módulos</strong>.
          </p>
          <Link
            href={homeHref}
            className="mt-4 inline-flex items-center justify-center rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700"
          >
            Ir al inicio
          </Link>
        </div>
      )}
    </MainLayout>
  );
}
