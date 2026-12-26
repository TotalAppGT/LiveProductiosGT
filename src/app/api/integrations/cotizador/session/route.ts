import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth";
import { cotizadorSsoCookie } from "@/lib/cotizador-server";
import { canAccessPrograms } from "@/lib/program-access";
import { applyProgramAccessCookies } from "@/lib/program-access-server";

/**
 * SSO con el Cotizador.
 *
 * El Cotizador y Luxury comparten la cookie `cotizador_session`, firmada con
 * HMAC-SHA256. Como el Cotizador ahora se sirve a través del admin (mismo
 * origen en /cotizador), podemos dejar esa cookie lista desde aquí y el
 * usuario entra sin un segundo login.
 *
 * Solo Dueño, Admin y Jefe tienen acceso a Programas (Cotizador, Luxury,
 * Requerimiento de equipos, Historial e Bitácora del proyecto).
 */
export async function POST(request: NextRequest) {
  const auth = authenticateRequest(request);
  if ("error" in auth) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }
  if (!canAccessPrograms(auth.payload)) {
    return NextResponse.json(
      { ok: false, error: "No autorizado. Los programas son solo para Dueño, Admin y Jefe." },
      { status: 403 }
    );
  }

  const cookie = await cotizadorSsoCookie().catch(() => null);
  if (!cookie) {
    return NextResponse.json(
      { ok: false, configured: false, error: "La sesión del Cotizador no está configurada." },
      { status: 503 }
    );
  }

  const response = NextResponse.json({ ok: true, configured: true });
  return applyProgramAccessCookies(response, {
    id: auth.payload.userId,
    role: auth.payload.role,
  });
}
