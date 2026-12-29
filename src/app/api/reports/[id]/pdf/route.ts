import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generateVehicleLogPdf } from "@/lib/vehicle-log-pdf";
import { generateInspection360Pdf } from "@/lib/inspection-360-pdf";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const report = await prisma.report.findUnique({ where: { id } });

    if (!report) {
      return NextResponse.json({ error: "Reporte no encontrado" }, { status: 404 });
    }

    // Si el PDF ya está guardado, devolverlo
    if (report.pdfData) {
      const buffer = Buffer.from(report.pdfData, "base64");
      return new NextResponse(new Uint8Array(buffer), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `inline; filename="reporte-${report.id}.pdf"`,
        },
      });
    }

    // Si no está guardado, generarlo on-demand (bitácora de uso o inspección 360)
    if (report.resourceType === "vehicle_log" || report.resourceType === "vehicle_log_start" || report.resourceType === "vehicle_log_finish") {
      const log = await prisma.vehicleLog.findUnique({
        where: { id: report.resourceId },
        include: { driver: { select: { name: true } }, fuelEntries: { orderBy: { createdAt: "asc" } } },
      });
      if (log) {
        const buffer = await generateVehicleLogPdf(log);
        return new NextResponse(new Uint8Array(buffer), {
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": `inline; filename="uso-vehiculo-${log.plate}.pdf"`,
          },
        });
      }
    }

    if (report.resourceType === "vehicle_inspection") {
      const insp = await prisma.vehicleInspection.findUnique({
        where: { id: report.resourceId },
        include: { inspector: { select: { name: true } } },
      });
      if (insp) {
        const buffer = await generateInspection360Pdf(insp);
        return new NextResponse(new Uint8Array(buffer), {
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": `inline; filename="inspeccion-360-${insp.plate}-${insp.code}.pdf"`,
          },
        });
      }
    }

    return NextResponse.json({ error: "No se pudo generar el PDF" }, { status: 400 });
  } catch (error) {
    console.error("Error en report pdf:", error);
    return NextResponse.json({ error: "Error interno" }, { status: 500 });
  }
}
