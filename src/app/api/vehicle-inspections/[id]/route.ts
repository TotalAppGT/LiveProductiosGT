import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateRequest } from "@/lib/auth";
import { denyIfNoVehicleModule } from "@/lib/vehicle-access";

export const runtime = "nodejs";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    const denied = await denyIfNoVehicleModule(auth.payload);
    if (denied) return denied;
    const { id } = await params;
    const insp = await prisma.vehicleInspection.findUnique({
      where: { id },
      include: { inspector: { select: { name: true } }, vehicle: { select: { id: true, name: true, plate: true } } },
    });
    if (!insp) return NextResponse.json({ success: false, error: "Inspección no encontrada" }, { status: 404 });
    return NextResponse.json({ success: true, data: insp });
  } catch (error) {
    console.error("vehicle-inspections GET id:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}
