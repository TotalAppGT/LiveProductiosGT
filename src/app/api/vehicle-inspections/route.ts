import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateRequest } from "@/lib/auth";
import { buildDetail, evaluateInspection } from "@/lib/inspection-360";
import { generateInspection360Pdf } from "@/lib/inspection-360-pdf";
import { analyzeInspectionWithAI, type InspectionPhotoDetail } from "@/lib/inspection-ai";
import { appendInspectionToSheet, makeCode, reportPdfUrl } from "@/lib/vehicle-sheets";
import { denyIfNoVehicleModule } from "@/lib/vehicle-access";
import { INSPECTION_PHOTO_COUNT, INSPECTION_PHOTO_LABELS } from "@/lib/vehicle-photo-labels";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    const denied = await denyIfNoVehicleModule(auth.payload);
    if (denied) return denied;
    const rows = await prisma.vehicleInspection.findMany({
      orderBy: { createdAt: "desc" },
      include: { inspector: { select: { name: true } }, vehicle: { select: { id: true, name: true, plate: true, fleet: true } } },
    });
    const data = rows.map(({ photos, photoDetails, detail, signature, ...rest }) => ({
      ...rest,
      photoCount: photos?.length || 0,
      hasSignature: !!signature,
    }));
    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error("vehicle-inspections GET:", error);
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
    const responsibleName = String(body.responsibleName || "").trim().slice(0, 120);
    const km = Number(body.km);
    const fuel = String(body.fuel || "").trim().slice(0, 30) || null;
    const photosInput: string[] = Array.isArray(body.photos) ? body.photos.map(String).filter(Boolean) : [];
    let photoDetails: InspectionPhotoDetail[] = Array.isArray(body.photoDetails)
      ? body.photoDetails.map((p: any, idx: number) => ({
          url: String(p?.url || ""),
          label: String(
            p?.label || (idx < INSPECTION_PHOTO_LABELS.length ? INSPECTION_PHOTO_LABELS[idx] : `Adicional ${idx + 1 - INSPECTION_PHOTO_LABELS.length}`)
          ).slice(0, 120),
          note: String(p?.note || "").trim().slice(0, 600) || undefined,
        })).filter((p: InspectionPhotoDetail) => p.url.startsWith("data:image"))
      : [];
    if (photoDetails.length === 0) {
      photoDetails = photosInput.map((url, idx) => ({
        url,
        label: idx < INSPECTION_PHOTO_LABELS.length ? INSPECTION_PHOTO_LABELS[idx] : `Adicional ${idx + 1 - INSPECTION_PHOTO_LABELS.length}`,
      }));
    }
    const photos = photoDetails.map((p) => p.url);
    const signature = String(body.signature || "").trim() || null;
    const observaciones = String(body.observaciones || "").trim().slice(0, 1500) || null;
    const lat = body.lat !== undefined && body.lat !== null && body.lat !== "" ? Number(body.lat) : null;
    const lng = body.lng !== undefined && body.lng !== null && body.lng !== "" ? Number(body.lng) : null;

    if (!vehicleId) return NextResponse.json({ success: false, error: "Selecciona el vehículo a inspeccionar" }, { status: 400 });
    const vehicle = await prisma.vehicle.findUnique({ where: { id: vehicleId }, select: { id: true, name: true, plate: true, type: true } });
    if (!vehicle) return NextResponse.json({ success: false, error: "Vehículo no encontrado" }, { status: 404 });
    if (!responsibleName) return NextResponse.json({ success: false, error: "Selecciona el responsable / piloto" }, { status: 400 });
    if (!Number.isFinite(km) || km < 0) return NextResponse.json({ success: false, error: "Kilometraje requerido" }, { status: 400 });
    if (photos.length < INSPECTION_PHOTO_COUNT) return NextResponse.json({ success: false, error: `Se requieren las ${INSPECTION_PHOTO_COUNT} fotos de la inspección (4 lados, 4 esquinas, interior y tablero/KM, desde la cámara)` }, { status: 400 });

    let detail: ReturnType<typeof buildDetail>;
    if (Array.isArray(body.detail) && body.detail.length) {
      detail = body.detail.map((d: any) => ({
        key: String(d?.key || ""), label: String(d?.label || d?.key || ""), group: String(d?.group || ""),
        status: d?.status === "OBSERVACION" || d?.status === "CRITICO" ? d.status : "OK",
        note: String(d?.note || "").trim() || undefined, critical: !!d?.critical,
      }));
    } else if (body.checklist && typeof body.checklist === "object") {
      detail = buildDetail(body.checklist);
    } else {
      return NextResponse.json({ success: false, error: "Completa el checklist de inspección 360" }, { status: 400 });
    }

    const incomplete = detail.find((d) => d.status !== "OK" && !d.note);
    if (incomplete) {
      return NextResponse.json(
        { success: false, error: `Describe la observación o problema de "${incomplete.label}"` },
        { status: 400 }
      );
    }
    if (!signature || !signature.startsWith("data:image")) {
      return NextResponse.json(
        { success: false, error: "La firma del responsable de la inspección es requerida" },
        { status: 400 }
      );
    }

    const evaluation = evaluateInspection(detail);
    const code = makeCode("IN");
    const inspector = await prisma.user.findUnique({ where: { id: auth.payload.userId }, select: { name: true } });
    let aiAnalysis: Awaited<ReturnType<typeof analyzeInspectionWithAI>> = null;
    try {
      aiAnalysis = await analyzeInspectionWithAI({
        vehicleName: vehicle.name,
        plate: vehicle.plate,
        km: Math.floor(km),
        fuel,
        responsibleName,
        inspectorName: inspector?.name || "",
        observaciones,
        detail,
        photoDetails,
      });
    } catch (e) {
      console.error("Análisis IA inspección 360:", e);
    }

    let insp: any = await prisma.vehicleInspection.create({
      data: {
        code,
        vehicleId: vehicle.id,
        plate: vehicle.plate,
        vehicleName: vehicle.name,
        responsibleName,
        inspectorId: auth.payload.userId,
        km: Math.floor(km),
        fuel,
        score: evaluation.score,
        semaforo: evaluation.semaforo,
        criticos: evaluation.criticos || null,
        observaciones,
        photos,
        photoDetails: photoDetails as any,
        detail: detail as any,
        aiAnalysis: aiAnalysis ? (aiAnalysis as any) : undefined,
        signature,
        lat: lat !== null && Number.isFinite(lat) ? lat : null,
        lng: lng !== null && Number.isFinite(lng) ? lng : null,
      },
      include: { inspector: { select: { name: true, email: true } }, vehicle: { select: { id: true, name: true, plate: true } } },
    });

    await prisma.vehicle.update({ where: { id: vehicle.id }, data: { mileage: Math.floor(km) } }).catch(() => {});

    // PDF + reporte
    try {
      const pdf = await generateInspection360Pdf(insp);
      const report = await prisma.report.create({
        data: {
          title: `Inspección 360 ${insp.plate} (${insp.code})`,
          category: "USO_VEHICULOS",
          resourceType: "vehicle_inspection",
          resourceId: insp.id,
          pdfData: pdf.toString("base64"),
          createdById: auth.payload.userId,
        },
      });
      insp = await prisma.vehicleInspection.update({ where: { id: insp.id }, data: { pdfReportId: report.id }, include: { inspector: { select: { name: true, email: true } }, vehicle: { select: { id: true, name: true, plate: true } } } });
    } catch (e) {
      console.error("PDF inspección 360:", e);
    }

    await prisma.activity.create({
      data: {
        userId: auth.payload.userId,
        action: "INSPECCION_360",
        resource: "VEHICLE",
        resourceId: vehicle.id,
        details: `Inspección 360 ${insp.plate} (${insp.code}) · ${insp.score}% · Semáforo ${insp.semaforo}${insp.criticos ? ` · Críticos: ${insp.criticos}` : ""}${aiAnalysis ? ` · IA: ${aiAnalysis.utilidad} / riesgo ${aiAnalysis.riesgo}` : ""}`,
      },
    }).catch(() => {});

    appendInspectionToSheet(insp, reportPdfUrl(insp.pdfReportId), insp.inspector?.email || "").catch(() => {});

    const { photos: _p, photoDetails: _pd, detail: _d, signature: _s, ...rest } = insp;
    return NextResponse.json({
      success: true,
      data: { ...rest, photoCount: photos.length, hasSignature: !!signature },
      message: `Inspección 360 registrada (${code}) · ${insp.score}% · ${insp.semaforo}${aiAnalysis ? ` · IA: ${aiAnalysis.utilidad}` : ""}`,
    }, { status: 201 });
  } catch (error) {
    console.error("vehicle-inspections POST:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}
