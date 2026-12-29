import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateRequest } from "@/lib/auth";
import { appendLuxuryStopToSheet } from "@/lib/vehicle-sheets";
import { denyIfNoVehicleModule } from "@/lib/vehicle-access";

export const runtime = "nodejs";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    const denied = await denyIfNoVehicleModule(auth.payload);
    if (denied) return denied;
    const { id } = await params;
    const trip = await prisma.luxuryTrip.findUnique({ where: { id }, include: { stops: { select: { num: true } } } });
    if (!trip) return NextResponse.json({ success: false, error: "Viaje no encontrado" }, { status: 404 });
    if (trip.status !== "ABIERTO") return NextResponse.json({ success: false, error: "El viaje ya está cerrado" }, { status: 400 });
    const body = await request.json().catch(() => ({}));
    const place = String(body.place || "").trim().slice(0, 200);
    if (!place) return NextResponse.json({ success: false, error: "Escribe el lugar de la parada" }, { status: 400 });
    const num = (trip.stops?.reduce((m, s) => Math.max(m, s.num || 0), 0) || 0) + 1;
    const km = body.km !== undefined && body.km !== null && body.km !== "" && Number.isFinite(Number(body.km)) ? Math.floor(Number(body.km)) : null;
    const lat = body.lat !== undefined && body.lat !== null && Number.isFinite(Number(body.lat)) ? Number(body.lat) : null;
    const lng = body.lng !== undefined && body.lng !== null && Number.isFinite(Number(body.lng)) ? Number(body.lng) : null;
    const photos: string[] = Array.isArray(body.photos) ? body.photos.map(String).filter(Boolean).slice(0, 4) : [];
    const stop = await prisma.luxuryStop.create({
      data: {
        tripId: id, num, place,
        activity: String(body.activity || "").trim().slice(0, 300) || null,
        km, lat, lng,
        notes: String(body.notes || "").trim().slice(0, 1000) || null,
        photos, createdById: auth.payload.userId,
      },
    });
    const user = await prisma.user.findUnique({ where: { id: auth.payload.userId }, select: { email: true } });
    appendLuxuryStopToSheet(trip, stop, user?.email || "").catch(() => {});
    const { photos: _p, ...rest } = stop;
    return NextResponse.json({ success: true, data: { ...rest, photoCount: photos.length }, message: `Parada #${num} registrada` }, { status: 201 });
  } catch (e) { console.error("luxury stop POST:", e); return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 }); }
}
