import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hasMinRole, type JwtPayload } from "@/lib/auth";

// Dueño, Admin y Jefe pueden gestionar vehículos y usar todos los módulos de flota.
// Un empleado con isPilot=true (o un VehicleDriver activo vinculado) solo puede usar
// Bitácora de uso, Inspección 360 y Luxury VIP. No puede agregar, editar ni quitar vehículos.
export async function getVehicleAccess(payload: JwtPayload) {
  if (hasMinRole(payload, "JEFE")) {
    return { allowed: true, manager: true, pilot: false };
  }
  const user = await prisma.user.findUnique({
    where: { id: payload.userId },
    select: {
      active: true,
      isPilot: true,
      vehicleDriverProfile: { select: { active: true } },
    },
  });
  const pilot = !!user?.active && (!!user.isPilot || !!user.vehicleDriverProfile?.active);
  return { allowed: pilot, manager: false, pilot };
}

export async function denyIfNoVehicleModule(payload: JwtPayload): Promise<NextResponse | null> {
  const access = await getVehicleAccess(payload);
  if (access.allowed) return null;
  return NextResponse.json(
    {
      success: false,
      error: "Solo pilotos, Dueño, Admin o Jefe pueden usar Bitácora de uso, Inspección 360 y Luxury VIP",
    },
    { status: 403 }
  );
}
