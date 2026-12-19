import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth";
import { cotizadorSsoCookie } from "@/lib/cotizador-server";

/**
 * SSO con el Cotizador.
 *
 * El Cotizador y Luxury comparten la cookie `cotizador_session`, firmada con
 * HMAC-SHA256. Como el Cotizador ahora se sirve a través del admin (mismo
 * origen en /cotizador), podemos dejar esa cookie lista desde aquí y el
 * usuario entra sin un segundo login.
 */
export async function POST(request: NextRequest) {
  const auth = authenticateRequest(request);
  if ("error" in auth) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  const cookie = await cotizadorSsoCookie().catch(() => null);
  if (!cookie) {
    return NextResponse.json(
      { ok: false, configured: false, error: "La sesión del Cotizador no está configurada." },
      { status: 503 }
    );
  }

  const response = NextResponse.json({ ok: true, configured: true });
  response.cookies.set(cookie);
  return response;
}
