import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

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

  const rows = await prisma.systemConfig.findMany({
    where: {
      key: {
        in: [
          "cotizador.sso_secret",
          "cotizador.sso_user",
          "cotizador.sso_user_id",
          "cotizador.sso_session_version",
        ],
      },
    },
    select: { key: true, value: true },
  });
  const cfg = Object.fromEntries(rows.map((row) => [row.key, row.value]));

  const secret = cfg["cotizador.sso_secret"];
  const user = cfg["cotizador.sso_user"];
  const userId = cfg["cotizador.sso_user_id"];
  const sessionVersion = Number(cfg["cotizador.sso_session_version"] || "1");

  if (!secret || !user || !userId || !Number.isFinite(sessionVersion)) {
    // Sin configuración el módulo sigue funcionando, pero muestra el login del
    // Cotizador. No es un error fatal.
    return NextResponse.json({ ok: false, configured: false });
  }

  const exp = Date.now() + 8 * 60 * 60 * 1000;
  const body = Buffer.from(
    JSON.stringify({ user, userId, sessionVersion, exp })
  ).toString("base64url");
  const signature = crypto
    .createHmac("sha256", secret)
    .update(body)
    .digest("base64url");
  const token = `${body}.${signature}`;

  const response = NextResponse.json({ ok: true, configured: true });
  response.cookies.set({
    name: "cotizador_session",
    value: token,
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 8 * 60 * 60,
  });
  return response;
}
