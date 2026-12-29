import { prisma } from "@/lib/prisma";
import { syncDriverToSheet, updateDriverActiveInSheet } from "@/lib/vehicle-sheets";

type PilotUser = {
  id: string;
  name: string;
  phone?: string | null;
  whatsappNumber?: string | null;
};

function norm(value: unknown): string {
  return String(value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function phoneDigits(value: unknown): string {
  return String(value || "").replace(/\D/g, "").slice(-8);
}

// Al marcar un empleado como piloto, garantiza su registro en VehicleDriver
// (vinculado por userId) para que aparezca en los formularios de flota.
export async function ensurePilotDriverForUser(
  user: PilotUser,
  opts?: { position?: string }
) {
  const phone = phoneDigits(user.whatsappNumber || user.phone) || null;
  const existingByUser = await prisma.vehicleDriver.findUnique({ where: { userId: user.id } });
  if (existingByUser) {
    const updated = await prisma.vehicleDriver.update({
      where: { id: existingByUser.id },
      data: {
        active: true,
        name: user.name || existingByUser.name,
        phone: phoneDigits(existingByUser.phone) || phone || existingByUser.phone,
        position: existingByUser.position || opts?.position || "Piloto",
      },
    });
    syncDriverToSheet(updated).catch(() => {});
    return updated;
  }

  // Si existe un piloto manual sin usuario vinculado, enlazarlo por nombre o teléfono.
  const unlinked = await prisma.vehicleDriver.findMany({ where: { userId: null } });
  const digits = phone || "";
  let candidate = unlinked.find((d) => norm(d.name) === norm(user.name));
  if (!candidate && digits) candidate = unlinked.find((d) => phoneDigits(d.phone) === digits);
  if (candidate) {
    const updated = await prisma.vehicleDriver.update({
      where: { id: candidate.id },
      data: {
        userId: user.id,
        active: true,
        name: user.name || candidate.name,
        phone: phoneDigits(candidate.phone) || phone || candidate.phone,
      },
    });
    syncDriverToSheet(updated).catch(() => {});
    return updated;
  }

  const created = await prisma.vehicleDriver.create({
    data: {
      userId: user.id,
      name: user.name,
      position: opts?.position || "Piloto",
      phone,
      active: true,
    },
  });
  syncDriverToSheet(created).catch(() => {});
  return created;
}

// Al desmarcar piloto o quitarlo de la lista de pilotos, elimina el registro
// vinculado (sin eliminar el usuario) y marca Activo=NO en la hoja Responsables.
export async function removePilotDriverForUser(user: { id: string; name?: string | null }) {
  const linked = await prisma.vehicleDriver.findUnique({ where: { userId: user.id } });
  if (!linked) return null;
  await prisma.vehicleDriver.delete({ where: { id: linked.id } });
  updateDriverActiveInSheet(linked.name || user.name || "", false).catch(() => {});
  return linked;
}
