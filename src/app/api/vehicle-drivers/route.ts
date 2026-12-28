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
    const name = String(body.name || "").trim().replace(/\s+/g, " ").slice(0, 120);
    if (!name) return NextResponse.json({ success: false, error: "El nombre es requerido" }, { status: 400 });
    const existing = await prisma.vehicleDriver.findFirst({ where: { name: { equals: name, mode: "insensitive" } } });
    if (existing) {
      return NextResponse.json({ success: false, error: "Ya existe un responsable con ese nombre" }, { status: 409 });
    }
    const driver = await prisma.vehicleDriver.create({
      data: {
        name,
        position: String(body.position || "Chofer").trim().slice(0, 60) || "Chofer",
        phone: String(body.phone || "").trim().slice(0, 30) || null,
        active: body.active !== false,
        notes: String(body.notes || "").trim().slice(0, 500) || null,
      },
    });
    syncDriverToSheet(driver).catch(() => {});
    return NextResponse.json({ success: true, data: driver, message: "Responsable registrado" }, { status: 201 });
  } catch (error) {
    console.error("vehicle-drivers POST:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}
