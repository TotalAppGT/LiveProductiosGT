"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Download,
  FileJson,
  FileText,
  RefreshCw,
  Search,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/Button";

type QuoteRow = {
  id: string;
  cotizadorId: number;
  quoteNumber: string | null;
  quoteCode: string | null;
  quoteDate: string | null;
  eventDate: string | null;
  clientName: string | null;
  eventPlace: string | null;
  packageName: string | null;
  total: number | null;
  fileName: string | null;
  pdfSize: number | null;
  jsonSize: number | null;
  pdfUrl: string | null;
  jsonUrl: string | null;
  syncedAt: string;
};

type QuotesResponse = {
  success: boolean;
  error?: string;
  data?: {
    records: QuoteRow[];
    total: number;
    page: number;
    pages: number;
    lastSync: string | null;
    lastSyncTotal: number | null;
  };
};

const money = (value: number | null) =>
  value === null || value === undefined
    ? "—"
    : `Q ${Number(value).toLocaleString("es-GT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const shortDate = (value: string | null) => {
  if (!value) return "—";
  const raw = String(value).trim();
  const dateOnly = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (dateOnly) {
    const d = new Date(`${dateOnly[1]}-${dateOnly[2]}-${dateOnly[3]}T12:00:00Z`);
    if (!isNaN(d.getTime())) {
      return d.toLocaleDateString("es-GT", {
        timeZone: "UTC",
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
    }
  }
  const d = new Date(raw);
  if (isNaN(d.getTime())) return raw;
  return d.toLocaleDateString("es-GT", { timeZone: "America/Guatemala", day: "2-digit", month: "short", year: "numeric" });
};

const dateTime = (value: string | null) => {
  if (!value) return "—";
  const d = new Date(value);
  if (isNaN(d.getTime())) return value;
  return d.toLocaleString("es-GT", {
    timeZone: "America/Guatemala",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export default function CotizadorHistorialPage() {
  const { token } = useAuth();
  const router = useRouter();
  const [records, setRecords] = useState<QuoteRow[]>([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [lastSync, setLastSync] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loadedOnce, setLoadedOnce] = useState(false);
  const autoSyncTried = useRef(false);

  const load = useCallback(
    async (opts?: { page?: number; search?: string }) => {
      if (!token) return;
      setLoading(true);
      setError("");
      try {
        const p = opts?.page ?? page;
        const q = opts?.search ?? appliedSearch;
        const params = new URLSearchParams({ page: String(p), limit: "40" });
        if (q.trim()) params.set("search", q.trim());
        const res = await fetch(`/api/integrations/cotizador/quotes?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const json: QuotesResponse = await res.json();
        if (!json.success || !json.data) {
          setError(json.error || "No se pudo cargar el historial");
          return;
        }
        setRecords(json.data.records);
        setTotal(json.data.total);
        setPages(json.data.pages);
        setPage(json.data.page);
        setLastSync(json.data.lastSync);
        setLoadedOnce(true);
      } catch {
        setError("Error de conexión al cargar el historial");
      } finally {
        setLoading(false);
      }
    },
    [token, page, appliedSearch]
  );

  useEffect(() => {
    if (token) load({ page: 1, search: "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // Si el respaldo tiene más de 15 minutos (o nunca se hizo), sincroniza solo
  // al abrir el historial. La sincronización es incremental: solo sube lo nuevo.
  useEffect(() => {
    if (!loadedOnce || autoSyncTried.current) return;
    const stale = !lastSync || Date.now() - new Date(lastSync).getTime() > 15 * 60 * 1000;
    if (stale) {
      autoSyncTried.current = true;
      syncNow(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadedOnce, lastSync]);

  async function syncNow(force = false) {
    if (!token || syncing) return;
    setSyncing(true);
    setError("");
    setMessage("Sincronizando con el Cotizador… la primera vez puede tardar unos minutos.");
    try {
      const res = await fetch(`/api/integrations/cotizador/sync${force ? "?force=1" : ""}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (!json.success) {
        setError(json.error || "No se pudo sincronizar");
        setMessage("");
        return;
      }
      const d = json.data;
      setMessage(
        `Sincronizadas ${d.synced} de ${d.total} cotizaciones. JSON nuevos: ${d.jsonUploaded}. PDFs nuevos: ${d.pdfUploaded}.` +
          (d.errors?.length ? ` Con ${d.errors.length} observaciones.` : "")
      );
      await load({ page: 1, search: appliedSearch });
    } catch {
      setError("Error de conexión al sincronizar");
      setMessage("");
    } finally {
      setSyncing(false);
    }
  }

  function submitSearch(e: React.FormEvent) {
    e.preventDefault();
    setAppliedSearch(search);
    load({ page: 1, search });
  }

  return (
    <div className="mx-auto max-w-7xl p-4 md:p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <FileText className="h-6 w-6 text-emerald-600" /> Historial de cotizaciones
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Respaldo de las cotizaciones del Cotizador en R2 (JSON + PDF), sincronizado con el Cotizador Live.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => router.push("/dashboard")}>
            <ArrowLeft className="h-4 w-4 mr-1" /> Volver
          </Button>
          <Button variant="outline" size="sm" onClick={() => router.push("/sistema/cotizador")}>
            Abrir Cotizador
          </Button>
          <Button size="sm" onClick={() => syncNow(false)} isLoading={syncing} disabled={syncing}>
            <RefreshCw className="h-4 w-4 mr-1" /> Sincronizar con Cotizador
          </Button>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-gray-200 bg-white p-3 text-xs text-gray-500 shadow-sm">
        <span>
          <b className="text-gray-800">{total}</b> cotizaciones en el admin
        </span>
        <span>
          Última sincronización: <b className="text-gray-700">{lastSync ? dateTime(lastSync) : "nunca"}</b>
        </span>
        <button
          type="button"
          onClick={() => syncNow(true)}
          disabled={syncing}
          className="ml-auto text-emerald-700 hover:underline disabled:opacity-50"
          title="Vuelve a subir todos los JSON y PDFs a R2"
        >
          Forzar resincronización completa
        </button>
      </div>

      {message && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">
          {message}
        </div>
      )}
      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      <form onSubmit={submitSearch} className="mb-4 flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por número, cliente, lugar, paquete o fecha…"
            className="w-full rounded-lg border border-gray-300 bg-white py-2 pl-9 pr-3 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-white"
          />
        </div>
        <Button type="submit" variant="outline" size="sm">
          Buscar
        </Button>
      </form>

      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-3 py-2">Nº</th>
                <th className="px-3 py-2">Fecha</th>
                <th className="px-3 py-2">Cliente</th>
                <th className="px-3 py-2">Evento / Lugar</th>
                <th className="px-3 py-2">Paquete</th>
                <th className="px-3 py-2 text-right">Total</th>
                <th className="px-3 py-2">Archivos</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading && (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-gray-400">
                    Cargando…
                  </td>
                </tr>
              )}
              {!loading && records.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-gray-400">
                    No hay cotizaciones todavía. Presioná “Sincronizar con Cotizador”.
                  </td>
                </tr>
              )}
              {!loading &&
                records.map((row) => (
                  <tr key={row.id} className="hover:bg-gray-50">
                    <td className="px-3 py-2 font-semibold text-gray-900">{row.quoteNumber || "—"}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-gray-600">{shortDate(row.quoteDate)}</td>
                    <td className="px-3 py-2 text-gray-700">{row.clientName || "—"}</td>
                    <td className="max-w-[260px] px-3 py-2">
                      <div className="truncate text-gray-700">{row.eventPlace || "—"}</div>
                      {row.eventDate && <div className="text-xs text-gray-400">{shortDate(row.eventDate)}</div>}
                    </td>
                    <td className="px-3 py-2 text-gray-600">{row.packageName || "—"}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-medium text-gray-900">{money(row.total)}</td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <div className="flex items-center gap-2">
                        {row.pdfUrl ? (
                          <a
                            href={row.pdfUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-100"
                            title="Abrir PDF"
                          >
                            <Download className="h-3.5 w-3.5" /> PDF
                          </a>
                        ) : (
                          <span className="text-xs text-gray-400">Sin PDF</span>
                        )}
                        {row.jsonUrl && (
                          <a
                            href={row.jsonUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-gray-50 px-2 py-1 text-xs font-medium text-gray-600 hover:bg-gray-100"
                            title="Abrir JSON"
                          >
                            <FileJson className="h-3.5 w-3.5" /> JSON
                          </a>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        {pages > 1 && (
          <div className="flex items-center justify-between border-t border-gray-100 px-3 py-2 text-xs text-gray-500">
            <span>
              Página {page} de {pages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => load({ page: page - 1 })}
                className="rounded-md border px-2 py-1 disabled:opacity-40"
              >
                Anterior
              </button>
              <button
                type="button"
                disabled={page >= pages || loading}
                onClick={() => load({ page: page + 1 })}
                className="rounded-md border px-2 py-1 disabled:opacity-40"
              >
                Siguiente
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
