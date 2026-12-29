import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateRequest } from "@/lib/auth";
import { generateVehicleLogPdf } from "@/lib/vehicle-log-pdf";
import { appendVehicleLogEndToSheet, makeCode } from "@/lib/vehicle-sheets";
import { denyIfNoVehicleModule } from "@/lib/vehicle-access";
import { VEHICLE_LOG_PHOTO_COUNT } from "@/lib/vehicle-photo-labels";

export const runtime = "nodejs";

// Finalizar bitácora: fotos de retorno, firma, niveles y datos finales.
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    const denied = await denyIfNoVehicleModule(auth.payload);
    if (denied) return denied;

    const { id } = await params;
    const existing = await prisma.vehicleLog.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ success: false, error: "Bitácora no encontrada" }, { status: 404 });
    if (existing.status === "FINALIZADO") {
      return NextResponse.json({ success: false, error: "Esta bitácora ya fue finalizada" }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const endKm = Number(body.endKm);
    const endFuel = String(body.endFuel || "").trim().slice(0, 30);
    const endWater = String(body.endWater || "").trim().slice(0, 30);
    const endOil = String(body.endOil || "").trim().slice(0, 30);
    const endTires = String(body.endTires || "").trim().slice(0, 40);
    const endPhotos: string[] = Array.isArray(body.endPhotos) ? body.endPhotos.map(String).filter(Boolean) : [];
    const endSignature = String(body.endSignature || "").trim();
    const endLat = body.endLat !== undefined && body.endLat !== null && body.endLat !== "" ? Number(body.endLat) : null;
    const endLng = body.endLng !== undefined && body.endLng !== null && body.endLng !== "" ? Number(body.endLng) : null;
    const endComment = String(body.endComment || "").trim().slice(0, 1000) || null;

    if (!Number.isFinite(endKm) || endKm < 0) {
      return NextResponse.json({ success: false, error: "Kilometraje final requerido" }, { status: 400 });
    }
    if (endKm < existing.startKm) {
      return NextResponse.json({ success: false, error: `El kilometraje final no puede ser menor al de salida (${existing.startKm} km)` }, { status: 400 });
    }
    if (endPhotos.length < VEHICLE_LOG_PHOTO_COUNT) {
      return NextResponse.json({ success: false, error: `Se requieren las ${VEHICLE_LOG_PHOTO_COUNT} fotos de retorno (4 lados y 4 esquinas, tomadas desde la cámara)` }, { status: 400 });
    }
    if (!endSignature.startsWith("data:image")) {
      return NextResponse.json({ success: false, error: "La firma de quien regresa es requerida" }, { status: 400 });
    }

    const endCode = makeCode("BE");
    let log = await prisma.vehicleLog.update({
      where: { id },
      data: {
        status: "FINALIZADO",
        endKm: Math.floor(endKm),
        endFuel,
        endWater,
        endOil,
        endTires,
        endPhotos,
        endSignature,
        endLat: endLat !== null && Number.isFinite(endLat) ? endLat : null,
        endLng: endLng !== null && Number.isFinite(endLng) ? endLng : null,
        endComment,
        endAt: new Date(),
      },
      include: { driver: { select: { name: true, email: true } }, fuelEntries: { orderBy: { createdAt: "asc" } } },
    });

    if (log.vehicleId) {
      const v = await prisma.vehicle.findUnique({ where: { id: log.vehicleId }, select: { status: true } });
      const anyOpen = await prisma.vehicleLog.count({ where: { vehicleId: log.vehicleId, status: "EN_USO" } });
      await prisma.vehicle.update({
        where: { id: log.vehicleId },
        data: { mileage: Math.floor(endKm), status: anyOpen > 0 ? "EN_USO" : v?.status === "EN_USO" ? "DISPONIBLE" : v?.status || "DISPONIBLE" },
      }).catch(() => {});
    }

    await prisma.activity.create({
      data: {
        userId: auth.payload.userId,
        action: "FINALIZAR_BITACORA_VEHICULO",
        resource: "VEHICLE_LOG",
        resourceId: id,
        details: `Retorno de vehículo ${log.plate} (${log.tripCode || id}) · ${log.endKm} km · Recorrido ${Math.max(0, Number(log.endKm || 0) - log.startKm)} km`,
      },
    }).catch(() => {});

    // PDF final + reporte
    let pdfBase64: string | null = null;
    try {
      const pdfBuffer = await generateVehicleLogPdf(log);
      pdfBase64 = pdfBuffer.toString("base64");
    } catch (e) {
      console.error("Error generando PDF final:", e);
    }
    const report = await prisma.report.create({
      data: {
        title: `Bitácora ${log.plate} - ${log.vehicleType} (${log.tripCode || endCode})`,
        category: "USO_VEHICULOS",
        resourceType: "vehicle_log",
        resourceId: id,
        pdfData: pdfBase64,
        createdById: auth.payload.userId,
      },
    });
    log = await prisma.vehicleLog.update({ where: { id }, data: { endReportId: report.id }, include: { driver: { select: { name: true, email: true } }, fuelEntries: { orderBy: { createdAt: "asc" } } } });

    appendVehicleLogEndToSheet(log, endCode).catch(() => {});

    const { endPhotos: _ep, startPhotos: _sp, endSignature: _es, startSignature: _ss, ...rest } = log;
    return NextResponse.json({
      success: true,
      data: {
        ...rest,
        kmRecorridos: Math.max(0, Number(log.endKm || 0) - Number(log.startKm || 0)),
        endPhotoCount: endPhotos.length,
        hasEndSignature: true,
      },
      reportId: report.id,
      endCode,
      message: `Retorno registrado (${endCode}) · ${Math.max(0, Number(log.endKm || 0) - Number(log.startKm || 0))} km recorridos`,
    });
  } catch (error) {
    console.error("Error en finish:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}
