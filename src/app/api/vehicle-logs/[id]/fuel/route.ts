import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateRequest } from "@/lib/auth";
import { denyIfNoVehicleModule } from "@/lib/vehicle-access";

export const runtime = "nodejs";

// Añadir registro de combustible durante el uso (4 fotos desde cámara).
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    const denied = await denyIfNoVehicleModule(auth.payload);
    if (denied) return denied;

    const { id } = await params;
    const log = await prisma.vehicleLog.findUnique({ where: { id }, select: { id: true, plate: true, tripCode: true, status: true } });
    if (!log) return NextResponse.json({ success: false, error: "Bitácora no encontrada" }, { status: 404 });
    if (log.status !== "EN_USO") return NextResponse.json({ success: false, error: "La bitácora ya está finalizada" }, { status: 400 });

    const body = await request.json().catch(() => ({}));
    const photos: string[] = Array.isArray(body.photos) ? body.photos.map(String).filter(Boolean) : [];
    if (photos.length < 4) {
      return NextResponse.json({ success: false, error: "Se requieren las 4 fotos de combustible (desde la cámara)" }, { status: 400 });
    }
    const kmBefore = body.kmBefore ? parseInt(String(body.kmBefore), 10) : null;
    const kmAfter = body.kmAfter ? parseInt(String(body.kmAfter), 10) : null;
    const amount = body.amount ? String(body.amount).trim().slice(0, 20) : null;

    const fuel = await prisma.vehicleLogFuel.create({
      data: { logId: id, kmBefore: kmBefore && Number.isFinite(kmBefore) ? kmBefore : null, kmAfter: kmAfter && Number.isFinite(kmAfter) ? kmAfter : null, amount, photos },
    });

    await prisma.activity.create({
      data: {
        userId: auth.payload.userId,
        action: "COMBUSTIBLE_VEHICULO",
        resource: "VEHICLE_LOG",
        resourceId: id,
        details: `Carga de combustible registrada para ${log.plate} (${log.tripCode || id})${amount ? ` · Q${amount}` : ""}${kmAfter ? ` · ${kmAfter} km` : ""}`,
      },
    }).catch(() => {});

    const { photos: _p, ...rest } = fuel;
    return NextResponse.json({ success: true, data: { ...rest, photoCount: photos.length }, message: "Carga de combustible registrada" }, { status: 201 });
  } catch (error) {
    console.error("Error en fuel POST:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}
