"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Users, Plus, Pencil, UserX, Check, UserPlus, Loader2 } from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/contexts/AuthContext";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";

const POSITIONS = ["Chofer", "Piloto", "Piloto VIP", "Encargado"];

function norm(v: string) {
  return String(v || "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export default function PilotosPage() {
  const { user, token } = useAuth();
  const canEdit = user?.role === "DUENO" || user?.role === "ADMIN" || user?.role === "JEFE";
  const [drivers, setDrivers] = useState<any[]>([]);
  const [systemUsers, setSystemUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [name, setName] = useState("");
  const [position, setPosition] = useState("Chofer");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);

  // Agregar desde empleados existentes
  const [showPick, setShowPick] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState("");
  const [pickPosition, setPickPosition] = useState("Chofer");
  const [pickPhone, setPickPhone] = useState("");

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const [dRes, uRes] = await Promise.all([
        fetch("/api/vehicle-drivers?all=1", { headers: { Authorization: `Bearer ${token}` } }),
        fetch("/api/users/list", { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      const [dJson, uJson] = await Promise.all([dRes.json(), uRes.json()]);
      if (dJson.success) setDrivers(dJson.data || []);
      if (Array.isArray(uJson)) setSystemUsers(uJson.filter((u: any) => u.active !== false));
    } catch { toast.error("Error al cargar pilotos"); } finally { setLoading(false); }
  }, [token]);

  useEffect(() => { load(); }, [load]);

  // Empleados registrados que todavía no son pilotos/responsables (por userId o por nombre).
  const availableEmployees = useMemo(() => {
    const usedIds = new Set(drivers.map((d) => d.userId).filter(Boolean));
    const usedNames = new Set(drivers.map((d) => norm(d.name)));
    return systemUsers.filter((u: any) => !usedIds.has(u.id) && !usedNames.has(norm(u.name)));
  }, [systemUsers, drivers]);

  const selectedEmployee = availableEmployees.find((u: any) => u.id === selectedUserId) || null;

  if (user && !canEdit) {
    return (
      <div className="p-6 max-w-2xl mx-auto">
        <Card className="p-6 text-center">
          <Users className="h-10 w-10 mx-auto text-gray-400 mb-3" />
          <h1 className="text-lg font-bold text-gray-900 dark:text-white">Pilotos / Responsables restringido</h1>
          <p className="text-sm text-gray-500 mt-2">
            Solo Dueño, Admin o Jefe pueden gestionar la lista de pilotos. Si necesitás acceso de piloto, un administrador debe marcarte como Piloto en Personal.
          </p>
        </Card>
      </div>
    );
  }

  function openPick() {
    setSelectedUserId(""); setPickPosition("Chofer"); setPickPhone(""); setShowPick(true);
  }

  function onPickEmployee(id: string) {
    setSelectedUserId(id);
    const u = availableEmployees.find((x: any) => x.id === id);
    if (u) setPickPhone(u.whatsappNumber || "");
  }

  async function addFromEmployee() {
    if (!selectedUserId || !selectedEmployee) return toast.error("Selecciona un empleado registrado");
    setSaving(true);
    try {
      const res = await fetch("/api/vehicle-drivers", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ userId: selectedEmployee.id, position: pickPosition, phone: pickPhone.trim() || undefined }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success) {
        toast.success(`${selectedEmployee.name} agregado como ${pickPosition}`);
        setShowPick(false);
        await load();
      } else toast.error(json?.error || "No se pudo agregar");
    } catch { toast.error("Error de conexión"); } finally { setSaving(false); }
  }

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

  async function removeDriver(d: any) {
    if (!confirm(`¿Quitar a ${d.name} de la lista de pilotos / responsables?\n\nSolo se quita de pilotos (deja de aparecer en los formularios). Su usuario del sistema NO se elimina ni se modifica.`)) return;
    try {
      const res = await fetch(`/api/vehicle-drivers/${d.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success) { toast.success(json.message || "Quitado de pilotos"); await load(); } else toast.error(json?.error || "Error");
    } catch { toast.error("Error de conexión"); }
  }

  return (
    <div className="p-4 md:p-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><Users className="w-6 h-6" /> Pilotos / Responsables</h1>
          <p className="text-sm text-gray-500">Selecciona empleados registrados o agrega pilotos manualmente. Se sincroniza con la hoja “Responsables”.</p>
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <Button onClick={openPick} leftIcon={<UserPlus className="w-4 h-4" />}>Agregar desde empleados</Button>
            <Button variant="outline" onClick={openNew} leftIcon={<Plus className="w-4 h-4" />}>Agregar manual</Button>
          </div>
        )}
      </div>

      {!canEdit && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Solo Dueño, Admin o Jefe pueden agregar, editar o quitar pilotos. Puedes consultar la lista.
        </div>
      )}

      {loading ? (
        <p className="text-center text-gray-500 py-8 flex items-center justify-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Cargando…</p>
      ) : (
        <div className="grid gap-3">
          {drivers.map((d) => (
            <Card key={d.id} className="p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-gray-900 dark:text-white truncate">
                    {d.name}
                    {d.userId && <span className="ml-2 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">Empleado del sistema</span>}
                  </p>
                  <p className="text-xs text-gray-500">{d.position}{d.phone ? ` · 📞 ${d.phone}` : ""}</p>
                  {d.notes && <p className="text-xs text-gray-400 mt-1">{d.notes}</p>}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className={`px-2 py-0.5 rounded text-xs font-medium ${d.active === false ? "bg-gray-100 text-gray-500" : "bg-emerald-100 text-emerald-700"}`}>{d.active === false ? "Inactivo" : "Activo"}</span>
                  {canEdit && (
                    <>
                      <button onClick={() => openEdit(d)} className="p-2 rounded-lg text-gray-500 hover:bg-gray-100" title="Editar"><Pencil className="w-4 h-4" /></button>
                      <button onClick={() => removeDriver(d)} className="p-2 rounded-lg text-red-500 hover:bg-red-50" title="Quitar de pilotos"><UserX className="w-4 h-4" /></button>
                    </>
                  )}
                </div>
              </div>
            </Card>
          ))}
          {drivers.length === 0 && <p className="text-center text-gray-400 py-8">No hay pilotos registrados.</p>}
        </div>
      )}

      {/* Modal agregar desde empleados */}
      <Modal isOpen={showPick} onClose={() => setShowPick(false)} title="Agregar piloto desde empleados registrados">
        <div className="space-y-3 p-1">
          {availableEmployees.length === 0 ? (
            <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 text-sm text-gray-600">
              Todos los empleados activos ya están registrados como pilotos/responsables. Puedes usar “Agregar manual” para un piloto externo.
            </div>
          ) : (
            <>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Empleado del sistema *</label>
                <select
                  value={selectedUserId}
                  onChange={(e) => onPickEmployee(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-3 text-base text-gray-900 dark:text-white"
                >
                  <option value="">Seleccionar empleado…</option>
                  {availableEmployees.map((u: any) => (
                    <option key={u.id} value={u.id}>
                      {u.name} · {u.position || u.role}{u.email ? ` · ${u.email}` : ""}
                    </option>
                  ))}
                </select>
              </div>
              {selectedEmployee && (
                <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
                  <strong>{selectedEmployee.name}</strong>
                  <p className="text-xs mt-0.5">{selectedEmployee.position || selectedEmployee.role} · {selectedEmployee.email || "sin correo"}</p>
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Puesto en flota</label>
                  <select
                    value={pickPosition}
                    onChange={(e) => setPickPosition(e.target.value)}
                    className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-3 text-base text-gray-900 dark:text-white"
                  >
                    {POSITIONS.map((p) => <option key={p}>{p}</option>)}
                  </select>
                </div>
                <Input label="Teléfono (opcional)" value={pickPhone} onChange={(e) => setPickPhone(e.target.value)} className="h-11 text-base" placeholder="8 dígitos" />
              </div>
              <p className="text-xs text-gray-500">
                Se crea el registro de piloto vinculado a su usuario del sistema (no se modifica su usuario). Si luego cambia de puesto, se puede “Quitar de pilotos” sin eliminar el usuario.
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="ghost" onClick={() => setShowPick(false)}>Cancelar</Button>
                <Button onClick={addFromEmployee} isLoading={saving} disabled={!selectedEmployee} leftIcon={<UserPlus className="w-4 h-4" />}>Agregar como piloto</Button>
              </div>
            </>
          )}
        </div>
      </Modal>

      {/* Modal manual */}
      <Modal isOpen={showForm} onClose={() => setShowForm(false)} title={editing ? "Editar responsable" : "Agregar responsable manual"}>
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
