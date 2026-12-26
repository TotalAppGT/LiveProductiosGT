"use client";

import { useRouter } from "next/navigation";
import { ArrowLeft, ShieldAlert } from "lucide-react";

export default function ProgramAccessDenied({ moduleName }: { moduleName?: string }) {
  const router = useRouter();
  return (
    <div className="flex min-h-[60vh] items-center justify-center p-4">
      <div className="w-full max-w-md rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-6 text-center shadow-sm">
        <ShieldAlert className="mx-auto h-10 w-10 text-amber-500" />
        <h1 className="mt-3 text-lg font-bold text-gray-900 dark:text-white">Acceso restringido</h1>
        <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
          {moduleName ? `"${moduleName}" no está disponible para tu usuario.` : "Este módulo no está disponible para tu usuario."}{" "}
          Los programas (Cotizador, Historial de cotizaciones, Requerimiento de equipos, Luxury Travel y Bitácora del
          proyecto) son solo para Dueño, Admin y Jefe.
        </p>
        <button
          type="button"
          onClick={() => router.push("/dashboard")}
          className="mt-5 inline-flex items-center gap-2 rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-800 dark:bg-white dark:text-gray-900"
        >
          <ArrowLeft className="h-4 w-4" /> Volver al dashboard
        </button>
      </div>
    </div>
  );
}
