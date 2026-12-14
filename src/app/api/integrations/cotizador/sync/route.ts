import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest, hasMinRole } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { uploadFile } from "@/lib/storage";
import { cotizadorSessionCookie, cotizadorUpstream } from "@/lib/cotizador-server";

export const runtime = "nodejs";
export const maxDuration = 800;

type QuoteRecord = {
  id: number;
  quoteNumber?: string | null;
  quoteCode?: string | null;
  quoteDate?: string | null;
  eventDate?: string | null;
  clientName?: string | null;
  clientPhone?: string | null;
  eventPlace?: string | null;
  packageName?: string | null;
  serviceName?: string | null;
  total?: number | null;
  fileName?: string | null;
  pdfUrl?: string | null;
  createdAt?: string | null;
  quoteData?: unknown;
};

const safeName = (value: string) =>
  value.trim().replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 120) || "cotizacion";

async function setConfig(key: string, value: string) {
  await prisma.systemConfig.upsert({
    where: { key },
    update: { value },
    create: { key, value },
  });
}

export async function POST(request: NextRequest) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }
    if (!hasMinRole(auth.payload, "JEFE")) {
      return NextResponse.json({ success: false, error: "No autorizado" }, { status: 403 });
    }

    const force = new URL(request.url).searchParams.get("force") === "1";
    const session = await cotizadorSessionCookie();
    if (!session) {
      return NextResponse.json(
        { success: false, error: "La sesión del Cotizador no está configurada" },
        { status: 400 }
      );
    }

    const base = cotizadorUpstream();
    const listRes = await fetch(`${base}/api/cotizaciones?all=1&full=1`, {
      headers: { Cookie: session.cookie },
      cache: "no-store",
    });
    if (!listRes.ok) {
      return NextResponse.json(
        { success: false, error: `El Cotizador respondió ${listRes.status}` },
        { status: 502 }
      );
    }
    const listJson = await listRes.json();
    const records: QuoteRecord[] = Array.isArray(listJson?.records) ? listJson.records : [];

    const existing = await prisma.cotizacion.findMany({
      select: { cotizadorId: true, jsonKey: true, pdfKey: true },
    });
    const existingMap = new Map(existing.map((row) => [row.cotizadorId, row]));

    let synced = 0;
    let jsonUploaded = 0;
    let pdfUploaded = 0;
    let pdfMissing = 0;
    const errors: string[] = [];

    const processRecord = async (rec: QuoteRecord) => {
      const prev = existingMap.get(rec.id);
      const year = (rec.quoteDate || rec.createdAt || "").slice(0, 4) || "sin-fecha";
      const fileBase = safeName(rec.quoteCode || `cotizacion-${rec.id}`);
      const jsonName = `${fileBase}.json`;
      const pdfName = `${fileBase}.pdf`;
      const jsonKey = `liveproductions/cotizaciones/${year}/${jsonName}`;
      const pdfKey = `liveproductions/cotizaciones/${year}/${pdfName}`;

      const jsonBuffer = Buffer.from(JSON.stringify(rec, null, 2), "utf8");
      let jsonSize = prev?.jsonKey ? null : jsonBuffer.length;
      if (force || !prev?.jsonKey) {
        await uploadFile(jsonBuffer, `cotizaciones/${year}/${jsonName}`, "application/json");
        jsonSize = jsonBuffer.length;
        jsonUploaded += 1;
      }

      let finalPdfKey: string | null = prev?.pdfKey || null;
      let pdfSize: number | null = null;
      if (force || !finalPdfKey) {
        if (rec.pdfUrl) {
          const pdfRes = await fetch(`${base}${rec.pdfUrl}`, {
            headers: { Cookie: session.cookie },
            cache: "no-store",
          });
          if (pdfRes.ok) {
            const buffer = Buffer.from(await pdfRes.arrayBuffer());
            await uploadFile(buffer, `cotizaciones/${year}/${pdfName}`, "application/pdf");
            finalPdfKey = pdfKey;
            pdfSize = buffer.length;
            pdfUploaded += 1;
          } else {
            pdfMissing += 1;
          }
        } else {
          pdfMissing += 1;
        }
      }

      const data = {
        quoteNumber: rec.quoteNumber || null,
        quoteCode: rec.quoteCode || null,
        quoteDate: rec.quoteDate || null,
        eventDate: rec.eventDate || null,
        clientName: rec.clientName || null,
        clientPhone: rec.clientPhone || null,
        eventPlace: rec.eventPlace || null,
        packageName: rec.packageName || null,
        serviceName: rec.serviceName || null,
        total: rec.total === null || rec.total === undefined ? null : Number(rec.total),
        fileName: rec.fileName || null,
        jsonKey,
        pdfKey: finalPdfKey,
        ...(jsonSize !== null ? { jsonSize } : {}),
        ...(pdfSize !== null ? { pdfSize } : {}),
        syncedAt: new Date(),
      };

      await prisma.cotizacion.upsert({
        where: { cotizadorId: rec.id },
        update: {
          ...data,
          ...(rec.quoteData !== undefined ? { quoteData: rec.quoteData as any } : {}),
        },
        create: {
          ...data,
          cotizadorId: rec.id,
          ...(rec.quoteData !== undefined ? { quoteData: rec.quoteData as any } : {}),
        },
      });
      synced += 1;
    };

    const queue = [...records];
    const workers = Array.from({ length: 5 }, async () => {
      while (queue.length > 0) {
        const rec = queue.shift();
        if (!rec) break;
        try {
          await processRecord(rec);
        } catch (error) {
          errors.push(
            `#${rec.quoteNumber || rec.id}: ${error instanceof Error ? error.message : String(error)}`
          );
        }
      }
    });
    await Promise.all(workers);

    const finishedAt = new Date().toISOString();
    await setConfig("cotizador.lastSync", finishedAt);
    await setConfig("cotizador.lastSyncTotal", String(records.length));

    return NextResponse.json({
      success: true,
      data: {
        total: records.length,
        synced,
        jsonUploaded,
        pdfUploaded,
        pdfMissing,
        errors: errors.slice(0, 10),
        finishedAt,
      },
    });
  } catch (error) {
    console.error("Error sincronizando cotizaciones:", error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : "Error interno" },
      { status: 500 }
    );
  }
}
