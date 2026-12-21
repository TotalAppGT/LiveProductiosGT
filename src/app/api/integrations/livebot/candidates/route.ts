import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  fetchLiveBotCandidates,
  filterLiveBotCandidates,
  summarizeLiveBotCandidates,
  type LiveBotCandidateFilters,
  type LiveBotPlazaKey,
} from "@/lib/livebot-candidates";

export const runtime = "nodejs";

const ALLOWED_ROLES = new Set(["DUENO", "ADMIN", "JEFE"]);

export async function GET(request: NextRequest) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }
    if (!ALLOWED_ROLES.has(String(auth.payload.role || "").toUpperCase())) {
      return NextResponse.json({ success: false, error: "No autorizado" }, { status: 403 });
    }

    const sp = new URL(request.url).searchParams;
    const plaza = (sp.get("plaza") || "").trim().toLowerCase();
    const plazas = (["piloto", "audio", "laser", "staff", "bodega"] as LiveBotPlazaKey[]).filter(
      (item) => item === plaza
    );
    const filters: LiveBotCandidateFilters = {
      ...(plazas.length ? { plazas } : {}),
      ...(sp.get("filtro") ? { filtro: sp.get("filtro") || "" } : {}),
      ...(sp.get("from") ? { from: sp.get("from") || "" } : {}),
      ...(sp.get("to") ? { to: sp.get("to") || "" } : {}),
      ...(sp.get("search") ? { search: sp.get("search") || "" } : {}),
      ...(sp.get("pending") === "1" ? { pendingCall: true } : {}),
      ...(sp.get("limit") ? { limit: Math.min(500, Math.max(1, Number(sp.get("limit")) || 100)) } : {}),
    };

    const all = await fetchLiveBotCandidates();
    const filtered = filterLiveBotCandidates(all, filters);
    const summary = summarizeLiveBotCandidates(filtered);
    const allSummary = summarizeLiveBotCandidates(all);

    await prisma.activity.create({
      data: {
        userId: auth.payload.userId,
        action: "LUNA_CONSULTA",
        resource: "ADMIN_API",
        details: `Consulta de candidatos del bot (${JSON.stringify({ plaza: plaza || "todas", filtro: filters.filtro || "todos", from: filters.from || "", to: filters.to || "", pending: Boolean(filters.pendingCall) })})`,
      },
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      data: {
        total: filtered.length,
        totalGeneral: all.length,
        summary,
        summaryGeneral: allSummary,
        records: filtered.slice(0, filters.limit || 100),
      },
    });
  } catch (error) {
    console.error("Error consultando candidatos del bot:", error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : "Error interno" },
      { status: 500 }
    );
  }
}
