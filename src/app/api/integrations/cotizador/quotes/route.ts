import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { authenticateRequest } from "@/lib/auth";
import { canAccessPrograms } from "@/lib/program-access";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }
    if (!canAccessPrograms(auth.payload)) {
      return NextResponse.json(
        { success: false, error: "No autorizado. El historial de cotizaciones es solo para Dueño, Admin y Jefe." },
        { status: 403 }
      );
    }

    const sp = new URL(request.url).searchParams;
    const search = (sp.get("search") || "").trim();
    const page = Math.max(1, parseInt(sp.get("page") || "1", 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(sp.get("limit") || "50", 10) || 50));
    const dateType = sp.get("dateType") === "event" ? "event" : "quote";
    const validDate = (value: string | null) => {
      const text = (value || "").trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
      const date = new Date(`${text}T00:00:00Z`);
      return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === text ? text : null;
    };
    let from = validDate(sp.get("from"));
    let to = validDate(sp.get("to"));
    if (from && to && from > to) [from, to] = [to, from];

    const conditions: Prisma.CotizacionWhereInput[] = [];
    if (search) {
      conditions.push({
        OR: [
          { quoteNumber: { contains: search, mode: "insensitive" } },
          { quoteCode: { contains: search, mode: "insensitive" } },
          { clientName: { contains: search, mode: "insensitive" } },
          { clientPhone: { contains: search, mode: "insensitive" } },
          { eventPlace: { contains: search, mode: "insensitive" } },
          { packageName: { contains: search, mode: "insensitive" } },
          { fileName: { contains: search, mode: "insensitive" } },
          { quoteDate: { contains: search, mode: "insensitive" } },
          { eventDate: { contains: search, mode: "insensitive" } },
        ],
      });
    }
    if (from || to) {
      const range = {
        ...(from ? { gte: from } : {}),
        ...(to ? { lte: to } : {}),
      };
      conditions.push(dateType === "event" ? { eventDate: range } : { quoteDate: range });
    }
    const where: Prisma.CotizacionWhereInput = conditions.length ? { AND: conditions } : {};

    const [rows, total, configRows] = await Promise.all([
      prisma.cotizacion.findMany({
        where,
        orderBy: [{ quoteNumber: "desc" }, { cotizadorId: "desc" }],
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
