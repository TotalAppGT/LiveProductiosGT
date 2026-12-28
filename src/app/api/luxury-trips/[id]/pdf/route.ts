import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generateLuxuryTripPdf } from "@/lib/luxury-trip-pdf";

export const runtime = "nodejs";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const trip = await prisma.luxuryTrip.findUnique({ where: { id }, include: { stops: { orderBy: { num: "asc" } } } });
    if (!trip) return NextResponse.json({ error: "Viaje no encontrado" }, { status: 404 });
    const buffer = await generateLuxuryTripPdf(trip);
    return new NextResponse(new Uint8Array(buffer), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="luxury-${trip.plate}-${trip.code}.pdf"` } });
  } catch (e) { console.error("luxury pdf:", e); return NextResponse.json({ error: "Error interno" }, { status: 500 }); }
}
