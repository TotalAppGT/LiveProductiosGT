import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateRequest } from "@/lib/auth";
import { generateLuxuryTripPdf } from "@/lib/luxury-trip-pdf";
import { syncLuxuryTripCloseToSheet } from "@/lib/vehicle-sheets";
import { denyIfNoVehicleModule } from "@/lib/vehicle-access";

export const runtime = "nodejs";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    const denied = await denyIfNoVehicleModule(auth.payload);
    if (denied) return denied;
    const { id } = await params;
    const trip = await prisma.luxuryTrip.findUnique({ where: { id }, include: { stops: { orderBy: { num: "asc" } }, createdBy: { select: { name: true } } } });
    if (!trip) return NextResponse.json({ success: false, error: "Viaje no encontrado" }, { status: 404 });
    return NextResponse.json({ success: true, data: trip });
  } catch (e) { console.error("luxury-trip GET:", e); return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 }); }
}

// Cerrar viaje VIP (retorno)
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    const denied = await denyIfNoVehicleModule(auth.payload);
    if (denied) return denied;
    const { id } = await params;
    const current = await prisma.luxuryTrip.findUnique({ where: { id }, include: { stops: { orderBy: { num: "asc" } } } });
    if (!current) return NextResponse.json({ success: false, error: "Viaje no encontrado" }, { status: 404 });
    if (current.status === "CERRADO") return NextResponse.json({ success: false, error: "El viaje ya está cerrado" }, { status: 400 });

    const body = await request.json().catch(() => ({}));
    const endKm = Number(body.endKm);
    if (!Number.isFinite(endKm) || endKm < current.startKm) {
      return NextResponse.json({ success: false, error: `Kilometraje de entrada inválido (debe ser mayor o igual a ${current.startKm} km)` }, { status: 400 });
    }
    let trip: any = await prisma.luxuryTrip.update({
      where: { id },
      data: {
        status: "CERRADO", endAt: new Date(), endKm: Math.floor(endKm), kmTotal: Math.floor(endKm) - current.startKm,
        inventoryIn: String(body.inventoryIn || "").trim().slice(0, 300) || null,
        cleaningIn: String(body.cleaningIn || "").trim().slice(0, 300) || null,
        obsIn: String(body.obsIn || "").trim().slice(0, 1000) || null,
        fuelIn: String(body.fuelIn || "").trim().slice(0, 30) || null,
        oilIn: String(body.oilIn || "").trim().slice(0, 30) || null,
        waterIn: String(body.waterIn || "").trim().slice(0, 30) || null,
        tiresIn: String(body.tiresIn || "").trim().slice(0, 40) || null,
        signatureIn: String(body.signatureIn || "").trim() || null,
      },
      include: { stops: { orderBy: { num: "asc" } } },
    });
    if (trip.vehicleId) {
      const open = await prisma.luxuryTrip.count({ where: { vehicleId: trip.vehicleId, status: "ABIERTO" } });
      await prisma.vehicle.update({ where: { id: trip.vehicleId }, data: { mileage: Math.floor(endKm), status: open > 0 ? "EN_USO" : "DISPONIBLE" } }).catch(() => {});
    }
    try {
      const pdf = await generateLuxuryTripPdf(trip);
      const report = await prisma.report.create({ data: { title: `Luxury ${trip.plate} ${trip.code} (Cierre)`, category: "USO_VEHICULOS", resourceType: "luxury_trip", resourceId: trip.id, pdfData: pdf.toString("base64"), createdById: auth.payload.userId } });
      trip = await prisma.luxuryTrip.update({ where: { id: trip.id }, data: { endReportId: report.id }, include: { stops: { orderBy: { num: "asc" } } } });
    } catch (e) { console.error("PDF luxury cierre:", e); }
    await prisma.activity.create({ data: { userId: auth.payload.userId, action: "LUXURY_CIERRE", resource: "LUXURY_TRIP", resourceId: trip.id, details: `Viaje VIP ${trip.code} cerrado · ${trip.kmTotal} km` } }).catch(() => {});
    syncLuxuryTripCloseToSheet(trip).catch(() => {});
    const { signatureOut: _s, signatureIn: _i, stops: _st, ...rest } = trip;
    return NextResponse.json({ success: true, data: { ...rest, stopCount: trip.stops?.length || 0 }, message: `Viaje VIP cerrado (${trip.kmTotal} km)` });
  } catch (e) { console.error("luxury-trip PUT:", e); return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 }); }
}
