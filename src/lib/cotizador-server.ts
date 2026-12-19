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

async function readCotizadorSsoConfig() {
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
  return { secret, user, userId, sessionVersion };
}

function signCotizadorSession(
  config: { secret: string; user: string; userId: string; sessionVersion: number },
  expiresAt: number
) {
  const body = Buffer.from(
    JSON.stringify({
      user: config.user,
      userId: config.userId,
      sessionVersion: config.sessionVersion,
      exp: expiresAt,
    })
  ).toString("base64url");
  const signature = crypto
    .createHmac("sha256", config.secret)
    .update(body)
    .digest("base64url");
  return `${body}.${signature}`;
}

// Genera la cookie de sesión del Cotizador con el mismo formato que usa su
// servidor (HMAC-SHA256 + payload user/userId/sessionVersion/exp).
export async function cotizadorSessionCookie(): Promise<{
  cookie: string;
  userId: string;
} | null> {
  const config = await readCotizadorSsoConfig();
  if (!config) return null;
  const token = signCotizadorSession(config, Date.now() + 30 * 60 * 1000);
  return { cookie: `cotizador_session=${token}`, userId: config.userId };
}

// Cookie SSO que se entrega al navegador del admin para que el Cotizador,
// Requerimiento de equipos y Luxury entren sin pedir otro login.
export async function cotizadorSsoCookie(): Promise<{
  name: string;
  value: string;
  httpOnly: true;
  sameSite: "lax";
  path: string;
  maxAge: number;
} | null> {
  const config = await readCotizadorSsoConfig();
  if (!config) return null;
  const maxAge = 8 * 60 * 60;
  const token = signCotizadorSession(config, Date.now() + maxAge * 1000);
  return {
    name: "cotizador_session",
    value: token,
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge,
  };
}
