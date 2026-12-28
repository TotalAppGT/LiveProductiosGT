"use client";

import { useCallback, useEffect, useState } from "react";
import { Users, Plus, Pencil, UserX, Check, Phone } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/contexts/AuthContext";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";

const POSITIONS = ["Chofer", "Piloto", "Piloto VIP", "Encargado"];

export default function PilotosPage() {
  const { user, token } = useAuth();
  const canEdit = user?.role === "DUENO" || user?.role === "ADMIN" || user?.role === "JEFE";
  const [drivers, setDrivers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [name, setName] = useState("");
  const [position, setPosition] = useState("Chofer");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch("/api/vehicle-drivers?all=1", { headers: { Authorization: `Bearer ${token}` } });
      const json = await res.json();
      if (json.success) setDrivers(json.data || []);
    } catch { toast.error("Error al cargar pilotos"); } finally { setLoading(false); }
  }, [token]);

  useEffect(() => { load(); }, [load]);

  function openNew() {
    setEditing(null); setName(""); setPosition("Chofer"); setPhone(""); setNotes(""); setActive(true); setShowForm(true);
  }
  function openEdit(d: any) {
    setEditing(d); setName(d.name || ""); setPosition(d.position || "Chofer"); setPhone(d.phone || ""); setNotes(d.notes || ""); setActive(d.active !== false); setShowForm(true);
  }

  async function save() {
    if (!name.trim()) return toast.error("Escribe el nombre");
    setSaving(true);
    try {
      const res = await fetch(editing ? `/api/vehicle-drivers/${editing.id}` : "/api/vehicle-drivers", {
        method: editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: name.trim(), position, phone: phone.trim(), notes: notes.trim(), active }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success) {
        toast.success(json.message || "Guardado");
        setShowForm(false);
        await load();
      } else toast.error(json?.error || "No se pudo guardar");
    } catch { toast.error("Error de conexión"); } finally { setSaving(false); }
  }

  async function deactivate(d: any) {
    if (!confirm(`¿Desactivar a ${d.name}? No aparecerá en los formularios nuevos.`)) return;
    try {
      const res = await fetch(`/api/vehicle-drivers/${d.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success) { toast.success("Desactivado"); await load(); } else toast.error(json?.error || "Error");
    } catch { toast.error("Error de conexión"); }
  }

  return (
    <div className="p-4 md:p-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><Users className="w-6 h-6" /> Pilotos / Responsables</h1>
          <p className="text-sm text-gray-500">Choferes, pilotos y encargados de la flota. Se sincronizan con la hoja “Responsables”.</p>
        </div>
        {canEdit && <Button onClick={openNew} leftIcon={<Plus className="w-4 h-4" />}>Agregar responsable</Button>}
      </div>

      {!canEdit && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Solo Dueño, Admin o Jefe pueden agregar o editar pilotos. Puedes consultar la lista.
        </div>
      )}

      {loading ? (
        <p className="text-center text-gray-500 py-8">Cargando…</p>
      ) : (
        <div className="grid gap-3">
          {drivers.map((d) => (
            <Card key={d.id} className={`p-4 ${d.active === false ? "opacity-60" : ""}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-gray-900 dark:text-white truncate">{d.name}</p>
                  <p className="text-xs text-gray-500">{d.position}{d.phone ? ` · 📞 ${d.phone}` : ""}</p>
                  {d.notes && <p className="text-xs text-gray-400 mt-1">{d.notes}</p>}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className={`px-2 py-0.5 rounded text-xs font-medium ${d.active === false ? "bg-gray-100 text-gray-500" : "bg-emerald-100 text-emerald-700"}`}>{d.active === false ? "Inactivo" : "Activo"}</span>
                  {canEdit && (
                    <>
                      <button onClick={() => openEdit(d)} className="p-2 rounded-lg text-gray-500 hover:bg-gray-100" title="Editar"><Pencil className="w-4 h-4" /></button>
                      {d.active !== false && <button onClick={() => deactivate(d)} className="p-2 rounded-lg text-red-500 hover:bg-red-50" title="Desactivar"><UserX className="w-4 h-4" /></button>}
                    </>
                  )}
                </div>
              </div>
            </Card>
          ))}
          {drivers.length === 0 && <p className="text-center text-gray-400 py-8">No hay pilotos registrados.</p>}
        </div>
      )}

      <Modal isOpen={showForm} onClose={() => setShowForm(false)} title={editing ? "Editar responsable" : "Agregar responsable"}>
        <div className="space-y-3 p-1">
          <Input label="Nombre completo *" value={name} onChange={(e) => setName(e.target.value)} className="h-11 text-base" />
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Puesto</label>
              <select value={position} onChange={(e) => setPosition(e.target.value)} className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-3 text-base text-gray-900 dark:text-white">
                {POSITIONS.map((p) => <option key={p}>{p}</option>)}
              </select>
            </div>
            <Input label="Teléfono" value={phone} onChange={(e) => setPhone(e.target.value)} className="h-11 text-base" placeholder="8 dígitos" />
          </div>
          <Input label="Notas (opcional)" value={notes} onChange={(e) => setNotes(e.target.value)} className="h-11 text-base" placeholder="Licencia, observaciones…" />
          <label className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-300">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4" /> Activo
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setShowForm(false)}>Cancelar</Button>
            <Button onClick={save} isLoading={saving} leftIcon={<Check className="w-4 h-4" />}>Guardar</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
