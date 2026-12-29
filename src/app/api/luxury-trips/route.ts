import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateRequest } from "@/lib/auth";
import { generateLuxuryTripPdf } from "@/lib/luxury-trip-pdf";
import { makeCode, syncLuxuryTripOpenToSheet } from "@/lib/vehicle-sheets";
import { denyIfNoVehicleModule } from "@/lib/vehicle-access";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    const denied = await denyIfNoVehicleModule(auth.payload);
    if (denied) return denied;
    const trips = await prisma.luxuryTrip.findMany({
      orderBy: { createdAt: "desc" },
      include: { stops: { orderBy: { num: "asc" } }, createdBy: { select: { name: true } } },
    });
    const data = trips.map(({ signatureOut, signatureIn, stops, ...rest }) => ({
      ...rest,
      hasSignatureOut: !!signatureOut,
      hasSignatureIn: !!signatureIn,
      stopCount: stops?.length || 0,
    }));
    return NextResponse.json({ success: true, data });
  } catch (e) {
    console.error("luxury-trips GET:", e);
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
    const vehicleId = String(body.vehicleId || "").trim();
    const clientName = String(body.clientName || "").trim().slice(0, 150);
    const pilotName = String(body.pilotName || "").trim().slice(0, 120);
    const startKm = Number(body.startKm);
    const pax = body.pax ? parseInt(String(body.pax), 10) : null;
    if (!vehicleId) return NextResponse.json({ success: false, error: "Selecciona el vehículo VIP" }, { status: 400 });
    if (!clientName) return NextResponse.json({ success: false, error: "Escribe el cliente" }, { status: 400 });
    if (!pilotName) return NextResponse.json({ success: false, error: "Selecciona el piloto" }, { status: 400 });
    if (!Number.isFinite(startKm) || startKm < 0) return NextResponse.json({ success: false, error: "Kilometraje de salida requerido" }, { status: 400 });
    const vehicle = await prisma.vehicle.findUnique({ where: { id: vehicleId }, select: { id: true, name: true, plate: true } });
    if (!vehicle) return NextResponse.json({ success: false, error: "Vehículo no encontrado" }, { status: 404 });
    const open = await prisma.luxuryTrip.findFirst({ where: { vehicleId, status: "ABIERTO" }, select: { code: true } });
    if (open) return NextResponse.json({ success: false, error: `Ese vehículo VIP ya tiene un viaje abierto (${open.code})` }, { status: 409 });

    const createdBy = await prisma.user.findUnique({ where: { id: auth.payload.userId }, select: { email: true } });
    const code = makeCode("LX");
    let trip: any = await prisma.luxuryTrip.create({
      data: {
        code, clientName, pax: pax && Number.isFinite(pax) ? pax : null, pilotName,
        vehicleId: vehicle.id, plate: vehicle.plate, vehicleName: vehicle.name,
        startKm: Math.floor(startKm), route: String(body.route || "").trim().slice(0, 300) || null,
        inventoryOut: String(body.inventoryOut || "").trim().slice(0, 300) || null,
        cleaningOut: String(body.cleaningOut || "").trim().slice(0, 300) || null,
        obsOut: String(body.obsOut || "").trim().slice(0, 1000) || null,
        fuelOut: String(body.fuelOut || "").trim().slice(0, 30) || null,
        oilOut: String(body.oilOut || "").trim().slice(0, 30) || null,
        waterOut: String(body.waterOut || "").trim().slice(0, 30) || null,
        tiresOut: String(body.tiresOut || "").trim().slice(0, 40) || null,
        signatureOut: String(body.signatureOut || "").trim() || null,
        createdById: auth.payload.userId,
      },
      include: { stops: true, createdBy: { select: { name: true } } },
    });
    await prisma.vehicle.update({ where: { id: vehicle.id }, data: { status: "EN_USO", mileage: Math.floor(startKm) } }).catch(() => {});

    try {
      const pdf = await generateLuxuryTripPdf(trip);
      const report = await prisma.report.create({ data: { title: `Luxury ${trip.plate} ${code} (Apertura)`, category: "USO_VEHICULOS", resourceType: "luxury_trip", resourceId: trip.id, pdfData: pdf.toString("base64"), createdById: auth.payload.userId } });
      trip = await prisma.luxuryTrip.update({ where: { id: trip.id }, data: { startReportId: report.id }, include: { stops: true, createdBy: { select: { name: true } } } });
    } catch (e) { console.error("PDF luxury apertura:", e); }

    await prisma.activity.create({ data: { userId: auth.payload.userId, action: "LUXURY_APERTURA", resource: "LUXURY_TRIP", resourceId: trip.id, details: `Viaje VIP ${code} · ${clientName} · ${trip.plate} · ${pilotName}` } }).catch(() => {});
    syncLuxuryTripOpenToSheet({ ...trip, createdByEmail: createdBy?.email || "" }).catch(() => {});
    const { signatureOut: _s, signatureIn: _i, stops: _st, ...rest } = trip;
    return NextResponse.json({ success: true, data: { ...rest, stopCount: 0 }, message: `Viaje VIP iniciado (${code})` }, { status: 201 });
  } catch (e) {
    console.error("luxury-trips POST:", e);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}
