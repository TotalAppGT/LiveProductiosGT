import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generateInspection360Pdf } from "@/lib/inspection-360-pdf";

export const runtime = "nodejs";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const insp = await prisma.vehicleInspection.findUnique({
      where: { id },
      include: { inspector: { select: { name: true } } },
    });
    if (!insp) return NextResponse.json({ error: "Inspección no encontrada" }, { status: 404 });
    const buffer = await generateInspection360Pdf(insp);
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="inspeccion-360-${insp.plate}-${insp.code}.pdf"`,
      },
    });
  } catch (error) {
    console.error("Error PDF inspección 360:", error);
    return NextResponse.json({ error: "Error interno" }, { status: 500 });
  }
}
