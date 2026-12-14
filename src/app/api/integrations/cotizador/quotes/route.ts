import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { authenticateRequest } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const sp = new URL(request.url).searchParams;
    const search = (sp.get("search") || "").trim();
    const page = Math.max(1, parseInt(sp.get("page") || "1", 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(sp.get("limit") || "50", 10) || 50));

    const where: Prisma.CotizacionWhereInput = search
      ? {
          OR: [
            { quoteNumber: { contains: search, mode: "insensitive" } },
            { quoteCode: { contains: search, mode: "insensitive" } },
            { clientName: { contains: search, mode: "insensitive" } },
            { clientPhone: { contains: search, mode: "insensitive" } },
            { eventPlace: { contains: search, mode: "insensitive" } },
            { packageName: { contains: search, mode: "insensitive" } },
            { fileName: { contains: search, mode: "insensitive" } },
            { quoteDate: { contains: search, mode: "insensitive" } },
          ],
        }
      : {};

    const [rows, total, configRows] = await Promise.all([
      prisma.cotizacion.findMany({
        where,
        orderBy: [{ syncedAt: "desc" }, { quoteNumber: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          cotizadorId: true,
          quoteNumber: true,
          quoteCode: true,
          quoteDate: true,
          eventDate: true,
          clientName: true,
          clientPhone: true,
          eventPlace: true,
          packageName: true,
          serviceName: true,
          total: true,
          fileName: true,
          jsonKey: true,
          pdfKey: true,
          jsonSize: true,
          pdfSize: true,
          syncedAt: true,
        },
      }),
      prisma.cotizacion.count({ where }),
      prisma.systemConfig.findMany({
        where: { key: { in: ["cotizador.lastSync", "cotizador.lastSyncTotal"] } },
        select: { key: true, value: true },
      }),
    ]);
    const cfg = Object.fromEntries(configRows.map((row) => [row.key, row.value]));

    return NextResponse.json({
      success: true,
      data: {
        records: rows.map((row) => ({
          ...row,
          pdfUrl: row.pdfKey ? `/api/files/${row.pdfKey}` : null,
          jsonUrl: row.jsonKey ? `/api/files/${row.jsonKey}` : null,
        })),
        total,
        page,
        limit,
        pages: Math.max(1, Math.ceil(total / limit)),
        lastSync: cfg["cotizador.lastSync"] || null,
        lastSyncTotal: cfg["cotizador.lastSyncTotal"] ? Number(cfg["cotizador.lastSyncTotal"]) : null,
      },
    });
  } catch (error) {
    console.error("Error listando cotizaciones:", error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : "Error interno" },
      { status: 500 }
    );
  }
}
