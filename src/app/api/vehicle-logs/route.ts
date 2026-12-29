import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateRequest } from "@/lib/auth";
import { generateVehicleLogPdf } from "@/lib/vehicle-log-pdf";
import { appendVehicleLogStartToSheet, makeCode } from "@/lib/vehicle-sheets";
import { denyIfNoVehicleModule } from "@/lib/vehicle-access";
import { VEHICLE_LOG_PHOTO_COUNT } from "@/lib/vehicle-photo-labels";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    const denied = await denyIfNoVehicleModule(auth.payload);
    if (denied) return denied;

    const logs = await prisma.vehicleLog.findMany({
      orderBy: { createdAt: "desc" },
      include: { driver: { select: { name: true } }, fuelEntries: true },
    });

    // La lista NO manda las fotos en base64 (pesan varios MB). Solo conteos.
    const data = logs.map((log) => {
      const { startPhotos, endPhotos, fuelEntries, startSignature, endSignature, ...rest } = log;
      return {
        ...rest,
        kmRecorridos: log.status === "FINALIZADO" && log.endKm != null ? Math.max(0, log.endKm - log.startKm) : null,
        startPhotoCount: startPhotos?.length || 0,
        endPhotoCount: endPhotos?.length || 0,
        hasStartSignature: !!startSignature,
        hasEndSignature: !!endSignature,
        fuelPhotoCount: (fuelEntries || []).reduce((s, f) => s + (f.photos?.length || 0), 0),
        fuelEntries: (fuelEntries || []).map(({ photos, ...f }) => ({ ...f, photoCount: photos?.length || 0 })),
      };
    });

    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error("Error en vehicle-logs GET:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    const denied = await denyIfNoVehicleModule(auth.payload);
    if (denied) return denied;

    const body = await request.json().catch(() => ({}));
    const vehicleId = String(body.vehicleId || "").trim() || null;
    let plate = String(body.plate || "").trim();
    let vehicleType = String(body.vehicleType || "").trim();
    const responsibleName = String(body.responsibleName || "").trim().slice(0, 120);
    const destination = String(body.destination || "").trim().slice(0, 200);
    const startKm = Number(body.startKm);
    const startFuel = String(body.startFuel || "").trim().slice(0, 30);
    const startWater = String(body.startWater || "").trim().slice(0, 30);
    const startOil = String(body.startOil || "").trim().slice(0, 30);
    const startTires = String(body.startTires || "").trim().slice(0, 40);
    const startPhotos: string[] = Array.isArray(body.startPhotos) ? body.startPhotos.map(String).filter(Boolean) : [];
    const startSignature = String(body.startSignature || "").trim();
    const startLat = body.startLat !== undefined && body.startLat !== null && body.startLat !== "" ? Number(body.startLat) : null;
    const startLng = body.startLng !== undefined && body.startLng !== null && body.startLng !== "" ? Number(body.startLng) : null;
    const startComment = String(body.startComment || "").trim().slice(0, 1000) || null;

    if (vehicleId && (!plate || !vehicleType)) {
      const v = await prisma.vehicle.findUnique({ where: { id: vehicleId }, select: { plate: true, name: true, type: true } });
      if (!v) return NextResponse.json({ success: false, error: "Vehículo no encontrado" }, { status: 404 });
      plate = plate || v.plate;
      vehicleType = vehicleType || v.name || v.type;
    }
    if (!plate || !vehicleType || !Number.isFinite(startKm) || startKm < 0) {
      return NextResponse.json({ success: false, error: "Vehículo, placa y kilometraje son requeridos" }, { status: 400 });
    }
    if (!responsibleName) return NextResponse.json({ success: false, error: "Selecciona el responsable / piloto" }, { status: 400 });
    if (!destination) return NextResponse.json({ success: false, error: "Escribe el destino del viaje" }, { status: 400 });
    if (startPhotos.length < VEHICLE_LOG_PHOTO_COUNT) {
      return NextResponse.json({ success: false, error: `Se requieren las ${VEHICLE_LOG_PHOTO_COUNT} fotos de salida (4 lados y 4 esquinas, tomadas desde la cámara)` }, { status: 400 });
    }
    if (!startSignature.startsWith("data:image")) {
      return NextResponse.json({ success: false, error: "La firma de quien sale es requerida" }, { status: 400 });
    }

    if (vehicleId) {
      const openLog = await prisma.vehicleLog.findFirst({
        where: { vehicleId, status: "EN_USO" },
        select: { id: true, tripCode: true, driver: { select: { name: true } } },
      });
      if (openLog) {
        return NextResponse.json(
          { success: false, error: `Ese vehículo ya tiene un uso abierto (${openLog.driver?.name || "otro conductor"}${openLog.tripCode ? ` · ${openLog.tripCode}` : ""}). Finaliza esa bitácora primero.` },
          { status: 409 }
        );
      }
    }

    const tripCode = makeCode("BT");
    let log = await prisma.vehicleLog.create({
      data: {
        tripCode,
        vehicleId,
        plate: plate.toUpperCase(),
        vehicleType,
        responsibleName,
        destination,
        driverId: auth.payload.userId,
        status: "EN_USO",
        startKm: Math.floor(startKm),
        startFuel,
        startWater,
        startOil,
        startTires,
        startPhotos,
        startSignature,
        startLat: startLat !== null && Number.isFinite(startLat) ? startLat : null,
        startLng: startLng !== null && Number.isFinite(startLng) ? startLng : null,
        startComment,
      },
      include: { driver: { select: { name: true, email: true } } },
    });

    if (vehicleId) {
      await prisma.vehicle.update({ where: { id: vehicleId }, data: { status: "EN_USO", mileage: Math.floor(startKm) } }).catch(() => {});
    }

    // PDF de salida + reporte guardado
    try {
      const startPdf = await generateVehicleLogPdf({ ...log, fuelEntries: [] });
      const report = await prisma.report.create({
        data: {
          title: `Salida ${log.plate} ${tripCode}`,
          category: "USO_VEHICULOS",
          resourceType: "vehicle_log_start",
          resourceId: log.id,
          pdfData: startPdf.toString("base64"),
          createdById: auth.payload.userId,
        },
      });
      log = await prisma.vehicleLog.update({ where: { id: log.id }, data: { startReportId: report.id }, include: { driver: { select: { name: true, email: true } } } });
    } catch (e) {
      console.error("PDF salida vehículo:", e);
    }

    await prisma.activity.create({
      data: {
        userId: auth.payload.userId,
        action: "SALIDA_VEHICULO",
        resource: "VEHICLE_LOG",
        resourceId: log.id,
        details: `Salida de vehículo ${log.plate} (${tripCode}) · Responsable: ${responsibleName} · Destino: ${destination} · ${log.startKm} km`,
      },
    }).catch(() => {});

    appendVehicleLogStartToSheet(log).catch(() => {});

    // Datos del log sin fotos para respuesta liviana
    const { startPhotos: _sp, startSignature: _ss, ...rest } = log;
    return NextResponse.json({ success: true, data: { ...rest, startPhotoCount: startPhotos.length, hasStartSignature: true }, message: `Salida registrada (${tripCode})` }, { status: 201 });
  } catch (error) {
    console.error("Error en vehicle-log POST:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}
