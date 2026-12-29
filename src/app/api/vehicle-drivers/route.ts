import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateRequest, hasMinRole } from "@/lib/auth";
import { syncDriverToSheet } from "@/lib/vehicle-sheets";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    const includeInactive = new URL(request.url).searchParams.get("all") === "1";
    const drivers = await prisma.vehicleDriver.findMany({
      where: includeInactive ? {} : { active: true },
      orderBy: [{ active: "desc" }, { name: "asc" }],
      include: { user: { select: { id: true, name: true, email: true, role: true, position: true, whatsappNumber: true, phone: true } } },
    });
    return NextResponse.json({ success: true, data: drivers });
  } catch (error) {
    console.error("vehicle-drivers GET:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    if (!hasMinRole(auth.payload, "JEFE")) {
      return NextResponse.json({ success: false, error: "Solo Dueño, Admin o Jefe pueden registrar pilotos/encargados" }, { status: 403 });
    }
    const body = await request.json().catch(() => ({}));
    const userId = String(body.userId || "").trim() || null;
    let name = String(body.name || "").trim().replace(/\s+/g, " ").slice(0, 120);
    let phone = String(body.phone || "").trim().slice(0, 30) || null;
    const position = String(body.position || "Chofer").trim().slice(0, 60) || "Chofer";

    if (userId) {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true, active: true, phone: true, whatsappNumber: true },
      });
      if (!user || !user.active) return NextResponse.json({ success: false, error: "Empleado no encontrado o inactivo" }, { status: 404 });
      const already = await prisma.vehicleDriver.findFirst({ where: { OR: [{ userId: user.id }, { name: { equals: user.name, mode: "insensitive" } }] } });
      if (already) return NextResponse.json({ success: false, error: `${user.name} ya está registrado como piloto / responsable` }, { status: 409 });
      name = name || user.name;
      phone = phone || user.whatsappNumber || user.phone || null;
    } else {
      if (!name) return NextResponse.json({ success: false, error: "Selecciona un empleado o escribe el nombre" }, { status: 400 });
      const existing = await prisma.vehicleDriver.findFirst({ where: { name: { equals: name, mode: "insensitive" } } });
      if (existing) return NextResponse.json({ success: false, error: "Ya existe un responsable con ese nombre" }, { status: 409 });
    }

    const driver = await prisma.vehicleDriver.create({
      data: {
        userId,
        name,
        position,
        phone,
        active: body.active !== false,
        notes: String(body.notes || "").trim().slice(0, 500) || null,
      },
      include: { user: { select: { id: true, name: true, email: true, role: true, position: true, isPilot: true } } },
    });
    if (userId) {
      await prisma.user.update({ where: { id: userId }, data: { isPilot: true } }).catch(() => {});
    }
    syncDriverToSheet(driver).catch(() => {});
    return NextResponse.json({ success: true, data: driver, message: "Responsable registrado" }, { status: 201 });
  } catch (error) {
    console.error("vehicle-drivers POST:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}
