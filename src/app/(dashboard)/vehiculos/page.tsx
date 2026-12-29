"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Plus,
  Search,
  Truck,
  AlertTriangle,
  Fuel,
  Gauge,
  Wrench,
  User,
  Pencil,
  Trash2,
} from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "@/contexts/AuthContext";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Badge, vehicleStatusLabel, vehicleStatusColor } from "@/components/ui/Badge";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { EmptyState } from "@/components/ui/EmptyState";
import { formatDate, cn } from "@/lib/utils";
import type { Vehicle, User as AppUser, ApiResponse, PaginatedResponse } from "@/types";

const VEHICLE_TYPE_LABELS: Record<string, string> = {
  CAMION: "Camión",
  PANEL: "Panel",
  PICKUP: "Pickup",
  MOTO: "Moto",
  SEDAN: "Sedán",
  OTRO: "Otro",
};

// Avisos de vencimiento (seguro / tarjeta de circulación): vencido o por vencer (≤30 días).
function expiryWarnings(v: Vehicle): string[] {
  const out: string[] = [];
  const check = (label: string, d?: string | null) => {
    if (!d) return;
    const days = Math.ceil((new Date(d).getTime() - Date.now()) / 86400000);
    if (days < 0) out.push(`${label} vencida (${new Date(d).toLocaleDateString("es-GT")})`);
    else if (days <= 30) out.push(`${label} vence en ${days} día(s)`);
  };
  check("Seguro", v.insuranceExpiry);
  check("Tarjeta de circulación", v.circulationExpiry);
  return out;
}

// Lee una imagen y la devuelve comprimida como data URL (para la foto del vehículo).
async function fileToCompressedDataUrl(file: File, maxSize = 1280, quality = 0.72): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        let { width, height } = img;
        if (width > height && width > maxSize) { height *= maxSize / width; width = maxSize; }
        else if (height > maxSize) { width *= maxSize / height; height = maxSize; }
        canvas.width = width;
        canvas.height = height;
        canvas.getContext("2d")?.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = reject;
      img.src = reader.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export default function VehiculosPage() {
  const { user, token } = useAuth();
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingVehicle, setEditingVehicle] = useState<Vehicle | null>(null);
  const [maintVehicle, setMaintVehicle] = useState<Vehicle | null>(null);
  const [deletingVehicle, setDeletingVehicle] = useState<Vehicle | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const fetchVehicles = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      if (search) params.set("search", search);
      const res = await fetch(`/api/vehicles?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Error al cargar vehículos");
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        setVehicles(json.data);
      } else {
        setVehicles([]);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Error desconocido");
    } finally {
      setLoading(false);
    }
  }, [token, statusFilter, search]);

  useEffect(() => {
    fetchVehicles();
  }, [fetchVehicles]);

  async function quickStatusUpdate(vehicleId: string, status: string) {
    try {
      const res = await fetch(`/api/vehicles/${vehicleId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success("Estado actualizado");
        fetchVehicles();
      }
    } catch {
      toast.error("Error al actualizar");
    }
  }

  const maintenanceAlerts = vehicles.filter((v) => {
    if (v.status === "EN_MANTENIMIENTO" || v.status === "FUERA_SERVICIO") return true;
    return false;
  });

  const canManage = user?.role === "DUENO" || user?.role === "ADMIN" || user?.role === "JEFE";
  const canDelete = user?.role === "DUENO" || user?.role === "ADMIN";

  if (user && !canManage) {
    return (
      <div className="p-6 max-w-2xl mx-auto">
        <Card className="p-6 text-center">
          <Truck className="h-10 w-10 mx-auto text-gray-400 mb-3" />
          <h1 className="text-lg font-bold text-gray-900 dark:text-white">Gestión de vehículos restringida</h1>
          <p className="text-sm text-gray-500 mt-2">
            Solo Dueño, Admin o Jefe pueden agregar, editar o quitar vehículos del sistema. Los pilotos tienen acceso a Bitácora de uso, Inspección 360 y Luxury VIP desde el menú Vehículos.
          </p>
        </Card>
      </div>
    );
  }

  async function confirmDeleteVehicle() {
    if (!deletingVehicle) return;
    setDeleteBusy(true);
    try {
      const res = await fetch(`/api/vehicles/${deletingVehicle.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success) {
        toast.success(json.message || "Vehículo eliminado");
        setDeletingVehicle(null);
        await fetchVehicles();
      } else {
        toast.error(json?.error || "No se pudo eliminar el vehículo");
      }
    } catch {
      toast.error("Error de conexión al eliminar");
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Vehículos</h1>
          <p className="text-gray-500 dark:text-gray-400 text-sm mt-1">
            Gestiona la flota de vehículos
          </p>
        </div>
        {canManage && (
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => setShowAddModal(true)}
          >
            Agregar Vehículo
          </Button>
        )}
      </div>

      {maintenanceAlerts.length > 0 && (
        <div className="bg-yellow-50 dark:bg-yellow-900/10 border border-yellow-200 dark:border-yellow-800 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-3">
            <AlertTriangle className="h-5 w-5 text-yellow-500" />
            <h3 className="font-semibold text-yellow-700 dark:text-yellow-400">
              Alertas de Mantenimiento ({maintenanceAlerts.length})
            </h3>
          </div>
          <div className="flex flex-wrap gap-2">
            {maintenanceAlerts.map((v) => (
              <Badge key={v.id} size="sm" color="yellow">
                {v.name} ({v.plate}) - {vehicleStatusLabel(v.status)}
              </Badge>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <Input
            placeholder="Buscar por nombre o placa..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-10"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500"
        >
          <option value="">Todos los estados</option>
          <option value="DISPONIBLE">Disponible</option>
          <option value="EN_USO">En uso</option>
          <option value="EN_MANTENIMIENTO">En mantenimiento</option>
          <option value="FUERA_SERVICIO">Fuera de servicio</option>
        </select>
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <LoadingSpinner text="Cargando vehículos..." />
        </div>
      ) : error ? (
        <div className="text-center py-12">
          <p className="text-red-500 mb-4">{error}</p>
          <Button variant="outline" onClick={fetchVehicles}>Reintentar</Button>
        </div>
      ) : vehicles.length === 0 ? (
        <EmptyState
          icon={<Truck className="h-16 w-16" />}
          title="No hay vehículos"
          description="No se encontraron vehículos registrados."
          action={{ label: "Agregar Vehículo", onClick: () => setShowAddModal(true) }}
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
          {vehicles.map((vehicle) => (
            <Card key={vehicle.id} variant="bordered" className="p-4 overflow-hidden">
              {vehicle.photo && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={vehicle.photo} alt={vehicle.name} className="h-32 w-full object-cover rounded-lg mb-3" />
              )}
              <div className="flex items-start justify-between mb-3">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                    {vehicle.name}
                  </h3>
                  <p className="text-xs text-gray-500">{vehicle.plate}</p>
                  {(vehicle.brand || vehicle.model || vehicle.year) && (
                    <p className="text-xs text-gray-400">
                      {[vehicle.brand, vehicle.model, vehicle.year].filter(Boolean).join(" ")}
                      {vehicle.color ? ` · ${vehicle.color}` : ""}
                    </p>
                  )}
                </div>
                <Badge size="sm" color={vehicleStatusColor(vehicle.status)} dot>
                  {vehicleStatusLabel(vehicle.status)}
                </Badge>
              </div>

              {expiryWarnings(vehicle).length > 0 && (
                <div className="mb-2 text-xs text-red-600 dark:text-red-400">
                  {expiryWarnings(vehicle).map((w) => <p key={w}>⚠️ {w}</p>)}
                </div>
              )}

              <div className="space-y-2 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-gray-500">Tipo</span>
                  <span className="text-gray-700 dark:text-gray-300">
                    {VEHICLE_TYPE_LABELS[vehicle.type] || vehicle.type}
                  </span>
                </div>
                {vehicle.mileage !== null && vehicle.mileage !== undefined && (
                  <div className="flex items-center justify-between">
                    <span className="text-gray-500 flex items-center gap-1">
                      <Gauge className="h-3 w-3" /> Kilometraje
                    </span>
                    <span className="text-gray-700 dark:text-gray-300">
                      {vehicle.mileage.toLocaleString()} km
                    </span>
                  </div>
                )}
                {vehicle.fuelLevel !== null && vehicle.fuelLevel !== undefined && (
                  <div className="flex items-center justify-between">
                    <span className="text-gray-500 flex items-center gap-1">
                      <Fuel className="h-3 w-3" /> Combustible
                    </span>
                    <span className="text-gray-700 dark:text-gray-300">
                      {vehicle.fuelLevel}%
                    </span>
                  </div>
                )}
                {vehicle.assignedTo && (
                  <div className="flex items-center justify-between">
                    <span className="text-gray-500 flex items-center gap-1">
                      <User className="h-3 w-3" /> Conductor
                    </span>
                    <span className="text-gray-700 dark:text-gray-300">
                      {vehicle.assignedTo.name}
                    </span>
                  </div>
                )}
                {vehicle.lastMaintenanceAt && (
                  <div className="flex items-center justify-between">
                    <span className="text-gray-500 flex items-center gap-1">
                      <Wrench className="h-3 w-3" /> Último mantenimiento
                    </span>
                    <span className="text-gray-700 dark:text-gray-300 text-xs">
                      {formatDate(vehicle.lastMaintenanceAt)}
                    </span>
                  </div>
                )}
              </div>

              {canManage && (
                <div className="flex gap-2 mt-4 pt-3 border-t border-gray-200 dark:border-gray-700">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="flex-1"
                    onClick={() => setEditingVehicle(vehicle)}
                  >
                    <Pencil className="h-3 w-3 mr-1" /> Editar
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="flex-1"
                    onClick={() => setMaintVehicle(vehicle)}
                  >
                    <Wrench className="h-3 w-3 mr-1" /> Mantenimiento
                  </Button>
                  <select
                    value={vehicle.status}
                    onChange={(e) => quickStatusUpdate(vehicle.id, e.target.value)}
                    className="flex-1 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1 text-xs text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="DISPONIBLE">Disponible</option>
                    <option value="EN_USO">En uso</option>
                    <option value="EN_MANTENIMIENTO">En mantenimiento</option>
                    <option value="FUERA_SERVICIO">Fuera de servicio</option>
                  </select>
                </div>
              )}

              {canDelete && (
                <button
                  type="button"
                  onClick={() => setDeletingVehicle(vehicle)}
                  className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-red-200 dark:border-red-900/60 px-3 py-1.5 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Eliminar vehículo
                </button>
              )}
            </Card>
          ))}
        </div>
      )}

      <VehicleFormModal
        key={editingVehicle?.id || "new"}
        isOpen={showAddModal || !!editingVehicle}
        onClose={() => {
          setShowAddModal(false);
          setEditingVehicle(null);
        }}
        token={token || ""}
        vehicle={editingVehicle}
        onSaved={fetchVehicles}
      />

      <Modal
        isOpen={!!deletingVehicle}
        onClose={() => { if (!deleteBusy) setDeletingVehicle(null); }}
        title="Eliminar vehículo"
      >
        {deletingVehicle && (
          <div className="space-y-4">
            <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-900/20 p-3">
              <p className="font-semibold text-red-700 dark:text-red-300">
                {deletingVehicle.name} · {deletingVehicle.plate}
              </p>
              <p className="text-sm text-red-700/80 dark:text-red-300/80 mt-1">
                Esta acción no se puede deshacer. Se eliminará el vehículo del sistema y de la hoja de Control de Vehículos. Las bitácoras, inspecciones y viajes históricos se conservan.
              </p>
            </div>
            {deletingVehicle.status === "EN_USO" && (
              <p className="text-sm font-medium text-amber-700 dark:text-amber-300">
                El vehículo está marcado EN USO. Primero cierra la bitácora de regreso para poder eliminarlo.
              </p>
            )}
            <div className="flex justify-end gap-3 pt-1">
              <Button variant="ghost" type="button" onClick={() => setDeletingVehicle(null)} disabled={deleteBusy}>
                Cancelar
              </Button>
              <Button
                variant="danger"
                type="button"
                onClick={confirmDeleteVehicle}
                isLoading={deleteBusy}
                disabled={deletingVehicle.status === "EN_USO"}
                leftIcon={<Trash2 className="h-4 w-4" />}
              >
                Eliminar vehículo
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <MaintenanceModal
        key={maintVehicle?.id || "maint"}
        isOpen={!!maintVehicle}
        onClose={() => setMaintVehicle(null)}
        token={token || ""}
        vehicle={maintVehicle}
      />
    </div>
  );
}

function VehicleFormModal({
  isOpen,
  onClose,
  token,
  vehicle,
  onSaved,
}: {
  isOpen: boolean;
  onClose: () => void;
  token: string;
  vehicle: Vehicle | null;
  onSaved: () => void;
}) {
  const isEditing = !!vehicle;
  const [name, setName] = useState(vehicle?.name || "");
  const [plate, setPlate] = useState(vehicle?.plate || "");
  const [type, setType] = useState(vehicle?.type || "PANEL");
  const [fleet, setFleet] = useState(String((vehicle as any)?.fleet || "GENERAL").toUpperCase() === "LUXURY" ? "LUXURY" : "GENERAL");
  const [status, setStatus] = useState(vehicle?.status || "DISPONIBLE");
  const [mileage, setMileage] = useState(vehicle?.mileage?.toString() || "");
  const [fuelLevel, setFuelLevel] = useState(vehicle?.fuelLevel?.toString() || "");
  const [brand, setBrand] = useState(vehicle?.brand || "");
  const [model, setModel] = useState(vehicle?.model || "");
  const [year, setYear] = useState(vehicle?.year?.toString() || "");
  const [color, setColor] = useState(vehicle?.color || "");
  const [vin, setVin] = useState(vehicle?.vin || "");
  const [insuranceExpiry, setInsuranceExpiry] = useState(vehicle?.insuranceExpiry ? String(vehicle.insuranceExpiry).slice(0, 10) : "");
  const [circulationExpiry, setCirculationExpiry] = useState(vehicle?.circulationExpiry ? String(vehicle.circulationExpiry).slice(0, 10) : "");
  const [photo, setPhoto] = useState(vehicle?.photo || "");
  const [notes, setNotes] = useState(vehicle?.notes || "");
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !plate.trim()) return;
    setSaving(true);
    try {
      const url = isEditing ? `/api/vehicles/${vehicle.id}` : "/api/vehicles";
      const method = isEditing ? "PUT" : "POST";
      const res = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: name.trim(),
          plate: plate.trim().toUpperCase(),
          type,
          fleet,
          status,
          mileage: mileage ? parseInt(mileage) : undefined,
          fuelLevel: fuelLevel ? parseInt(fuelLevel) : undefined,
          brand: brand.trim(),
          model: model.trim(),
          year: year ? parseInt(year) : undefined,
          color: color.trim(),
          vin: vin.trim(),
          insuranceExpiry: insuranceExpiry || undefined,
          circulationExpiry: circulationExpiry || undefined,
          photo: photo || undefined,
          notes: notes.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success(isEditing ? "Vehículo actualizado" : "Vehículo creado");
        onSaved();
        onClose();
      } else {
        throw new Error(json.error || "Error");
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Error al guardar");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={isEditing ? "Editar Vehículo" : "Agregar Vehículo"}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <Input label="Nombre" value={name} onChange={(e) => setName(e.target.value)} required />
          <Input label="Placa" value={plate} onChange={(e) => setPlate(e.target.value)} required />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Flota</label>
          <select
            value={fleet}
            onChange={(e) => setFleet(e.target.value)}
            className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500"
          >
            <option value="GENERAL">Flota general (hoja Vehiculos)</option>
            <option value="LUXURY">Luxury VIP · Mercedes (hoja VehiculosLuxury)</option>
          </select>
          <p className="text-[11px] text-gray-400 mt-1">Los vehículos Luxury VIP se usan en el módulo Luxury VIP y no aparecen en la bitácora general.</p>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Tipo</label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as any)}
              className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500"
            >
              {Object.entries(VEHICLE_TYPE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Estado</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as any)}
              className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500"
            >
              <option value="DISPONIBLE">Disponible</option>
              <option value="EN_USO">En uso</option>
              <option value="EN_MANTENIMIENTO">En mantenimiento</option>
              <option value="FUERA_SERVICIO">Fuera de servicio</option>
            </select>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Input label="Kilometraje" type="number" value={mileage} onChange={(e) => setMileage(e.target.value)} />
          <Input label="Nivel combustible (%)" type="number" min="0" max="100" value={fuelLevel} onChange={(e) => setFuelLevel(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Input label="Marca" value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Toyota, Isuzu..." />
          <Input label="Modelo" value={model} onChange={(e) => setModel(e.target.value)} />
        </div>
        <div className="grid grid-cols-3 gap-4">
          <Input label="Año" type="number" value={year} onChange={(e) => setYear(e.target.value)} />
          <Input label="Color" value={color} onChange={(e) => setColor(e.target.value)} />
          <Input label="VIN / Chasis" value={vin} onChange={(e) => setVin(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Input label="Vence seguro" type="date" value={insuranceExpiry} onChange={(e) => setInsuranceExpiry(e.target.value)} />
          <Input label="Vence tarjeta de circulación" type="date" value={circulationExpiry} onChange={(e) => setCirculationExpiry(e.target.value)} />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Foto del vehículo</label>
          <div className="flex items-center gap-3">
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photo} alt="Vehículo" className="h-20 w-28 object-cover rounded-lg border border-gray-300 dark:border-gray-600" />
            ) : (
              <div className="h-20 w-28 rounded-lg border border-dashed border-gray-300 dark:border-gray-600 flex items-center justify-center text-xs text-gray-400">Sin foto</div>
            )}
            <label className="cursor-pointer text-sm text-blue-600 dark:text-blue-400 font-medium">
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  try { setPhoto(await fileToCompressedDataUrl(f)); }
                  catch { toast.error("No se pudo procesar la imagen"); }
                }}
              />
              {photo ? "Cambiar foto" : "Subir foto"}
            </label>
            {photo && <button type="button" onClick={() => setPhoto("")} className="text-xs text-red-500">Quitar</button>}
          </div>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Notas</label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 resize-none"
            rows={2}
          />
        </div>
        <div className="flex justify-end gap-3 pt-2">
          <Button variant="ghost" onClick={onClose} type="button">Cancelar</Button>
          <Button variant="primary" type="submit" isLoading={saving}>
            {isEditing ? "Guardar Cambios" : "Agregar Vehículo"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

const MAINT_TYPE_LABELS: Record<string, string> = {
  ACEITE: "Cambio de aceite",
  FRENOS: "Frenos",
  LLANTAS: "Llantas",
  MOTOR: "Motor",
  ELECTRICO: "Sistema eléctrico",
  SUSPENSION: "Suspensión",
  FILTROS: "Filtros",
  OTRO: "Otro",
};

function MaintenanceModal({
  isOpen,
  onClose,
  token,
  vehicle,
}: {
  isOpen: boolean;
  onClose: () => void;
  token: string;
  vehicle: Vehicle | null;
}) {
  const [records, setRecords] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [type, setType] = useState("ACEITE");
  const [description, setDescription] = useState("");
  const [cost, setCost] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [mileage, setMileage] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen && vehicle) {
      fetchRecords();
      setType("ACEITE");
      setDescription("");
      setCost("");
      setDate(new Date().toISOString().slice(0, 10));
      setMileage("");
    }
  }, [isOpen, vehicle]);

  async function fetchRecords() {
    if (!vehicle) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/vehicles/${vehicle.id}/maintenance`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (json.success) setRecords(json.data);
    } catch {
      toast.error("Error cargando mantenimiento");
    } finally {
      setLoading(false);
    }
  }

  async function addRecord() {
    if (!vehicle) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/vehicles/${vehicle.id}/maintenance`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ type, description, cost, date, mileage }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success("Mantenimiento registrado");
        fetchRecords();
        setDescription("");
        setCost("");
      } else {
        toast.error(json.error || "Error");
      }
    } catch {
      toast.error("Error al registrar");
    } finally {
      setSaving(false);
    }
  }

  async function deleteRecord(recordId: string) {
    if (!vehicle || !confirm("¿Eliminar este registro de mantenimiento?")) return;
    try {
      const res = await fetch(`/api/vehicles/${vehicle.id}/maintenance`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ recordId }),
      });
      const json = await res.json();
      if (json.success) {
        toast.success("Registro eliminado");
        fetchRecords();
      }
    } catch {
      toast.error("Error al eliminar");
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={`🔧 Mantenimiento: ${vehicle?.name || ""}`}>
      <div className="space-y-4 p-1">
        <div className="bg-gray-50 dark:bg-gray-800/50 rounded-lg p-3">
          <p className="text-xs text-gray-500">Registrá cada mantenimiento para llevar control del vehículo.</p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <select
            value={type}
            onChange={(e) => setType(e.target.value)}
            className="rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white"
          >
            {Object.entries(MAINT_TYPE_LABELS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white"
          />
        </div>

        <input
          placeholder="Descripción (ej: cambio de aceite 5W-30)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white"
        />

        <div className="grid grid-cols-2 gap-3">
          <input
            placeholder="Costo (Q)"
            type="number"
            value={cost}
            onChange={(e) => setCost(e.target.value)}
            className="rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white"
          />
          <input
            placeholder="Kilometraje"
            type="number"
            value={mileage}
            onChange={(e) => setMileage(e.target.value)}
            className="rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 text-sm text-gray-900 dark:text-white"
          />
        </div>

        <Button variant="primary" onClick={addRecord} isLoading={saving} className="w-full">
          <Plus className="h-4 w-4 mr-1" /> Registrar Mantenimiento
        </Button>

        <div className="border-t border-gray-200 dark:border-gray-700 pt-3">
          <p className="text-sm font-medium mb-2">Historial ({records.length})</p>
          {loading ? (
            <p className="text-sm text-gray-400">Cargando...</p>
          ) : records.length === 0 ? (
            <p className="text-sm text-gray-400">Sin registros de mantenimiento.</p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {records.map((r: any) => (
                <div key={r.id} className="flex items-center justify-between bg-gray-50 dark:bg-gray-800/50 rounded-lg p-2">
                  <div>
                    <p className="text-sm font-medium">{MAINT_TYPE_LABELS[r.type] || r.type}</p>
                    <p className="text-xs text-gray-500">
                      {formatDate(r.date)}
                      {r.mileage ? ` · ${r.mileage} km` : ""}
                      {r.cost ? ` · Q${Number(r.cost).toFixed(2)}` : ""}
                      {r.doneBy ? ` · ${r.doneBy.name}` : ""}
                    </p>
                    {r.description && <p className="text-xs text-gray-400">{r.description}</p>}
                  </div>
                  <button onClick={() => deleteRecord(r.id)} className="text-red-500 text-xs px-2">✕</button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
