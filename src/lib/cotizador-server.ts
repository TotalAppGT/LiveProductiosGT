import crypto from "crypto";
import { prisma } from "@/lib/prisma";

// URL interna/pública del Cotizador. En el VPS nuevo puede apuntar al
// contenedor; por defecto usa la URL pública del Cotizador.
export function cotizadorUpstream(): string {
  const fromEnv = process.env["COTIZADOR_UPSTREAM"];
  return (
    fromEnv ||
    "http://ji06wwu8odrdvroozlitntma.144.202.91.4.sslip.io"
  ).replace(/\/+$/, "");
}

// Genera la cookie de sesión del Cotizador con el mismo formato que usa su
// servidor (HMAC-SHA256 + payload user/userId/sessionVersion/exp).
export async function cotizadorSessionCookie(): Promise<{
  cookie: string;
  userId: string;
} | null> {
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
  if (!secret || !user || !userId || !Number.isFinite(sessionVersion)) return null;

  const exp = Date.now() + 30 * 60 * 1000;
  const body = Buffer.from(
    JSON.stringify({ user, userId, sessionVersion, exp })
  ).toString("base64url");
  const signature = crypto
    .createHmac("sha256", secret)
    .update(body)
    .digest("base64url");
  return { cookie: `cotizador_session=${body}.${signature}`, userId };
}
