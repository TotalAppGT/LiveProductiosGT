import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateRequest, hasMinRole } from "@/lib/auth";
import { syncDriverToSheet, updateDriverActiveInSheet } from "@/lib/vehicle-sheets";

export const runtime = "nodejs";

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    if (!hasMinRole(auth.payload, "JEFE")) {
      return NextResponse.json({ success: false, error: "Solo Dueño, Admin o Jefe pueden editar pilotos/encargados" }, { status: 403 });
    }
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const data: Record<string, unknown> = {};
    if (body.name !== undefined) {
      const name = String(body.name || "").trim().replace(/\s+/g, " ").slice(0, 120);
      if (!name) return NextResponse.json({ success: false, error: "El nombre es requerido" }, { status: 400 });
      data.name = name;
    }
    if (body.position !== undefined) data.position = String(body.position || "Chofer").trim().slice(0, 60) || "Chofer";
    if (body.phone !== undefined) data.phone = String(body.phone || "").trim().slice(0, 30) || null;
    if (body.active !== undefined) data.active = !!body.active;
    if (body.notes !== undefined) data.notes = String(body.notes || "").trim().slice(0, 500) || null;
    const before = await prisma.vehicleDriver.findUnique({ where: { id }, select: { userId: true } });
    const driver = await prisma.vehicleDriver.update({ where: { id }, data });
    if (before?.userId && body.active !== undefined) {
      await prisma.user.update({ where: { id: before.userId }, data: { isPilot: !!body.active } }).catch(() => {});
    }
    syncDriverToSheet(driver).catch(() => {});
    return NextResponse.json({ success: true, data: driver, message: "Responsable actualizado" });
  } catch (error) {
    console.error("vehicle-drivers PUT:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}

// Quitar de pilotos/responsables: elimina el registro de la lista de pilotos
// (NO elimina el usuario del sistema). En la hoja marca Activo = NO.
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    if (!hasMinRole(auth.payload, "JEFE")) {
      return NextResponse.json({ success: false, error: "Solo Dueño, Admin o Jefe pueden quitar pilotos/encargados" }, { status: 403 });
    }
    const { id } = await params;
    const driver = await prisma.vehicleDriver.findUnique({ where: { id }, select: { id: true, name: true, userId: true } });
    if (!driver) return NextResponse.json({ success: false, error: "Responsable no encontrado" }, { status: 404 });
    await prisma.vehicleDriver.delete({ where: { id } });
    // Quitar de pilotos revoca el acceso de piloto, pero NO elimina al usuario.
    if (driver.userId) {
      await prisma.user.update({ where: { id: driver.userId }, data: { isPilot: false } }).catch(() => {});
    }
    updateDriverActiveInSheet(driver.name, false).catch(() => {});
    return NextResponse.json({ success: true, message: `${driver.name} fue eliminado de la lista de pilotos y se le quitó el acceso de piloto (su usuario del sistema no se modificó).` });
  } catch (error) {
    console.error("vehicle-drivers DELETE:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}
