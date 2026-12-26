import crypto from "crypto";
import type { NextResponse } from "next/server";
import {
  PROGRAM_ACCESS_ROLES,
  PROGRAM_COOKIE_NAME,
  PROGRAM_COOKIE_MAX_AGE,
  canAccessPrograms,
} from "@/lib/program-access";
import { cotizadorSsoCookie } from "@/lib/cotizador-server";

function programCookieSecret(): string {
  return process.env.PROGRAM_ACCESS_SECRET || process.env.JWT_SECRET || "default-secret-change-me";
}

// Token firmado (HMAC-SHA256) que leen el middleware y las rutas proxy.
// Formato: base64url(payload).base64url(firma)
export function createProgramAccessToken(
  user: { id: string; role: string },
  maxAgeSeconds: number = PROGRAM_COOKIE_MAX_AGE
): string {
  const payload = Buffer.from(
    JSON.stringify({
      userId: user.id,
      role: String(user.role || "").toUpperCase(),
      exp: Date.now() + maxAgeSeconds * 1000,
    })
  ).toString("base64url");
  const signature = crypto
    .createHmac("sha256", programCookieSecret())
    .update(payload)
    .digest("base64url");
  return `${payload}.${signature}`;
}

export function programAccessCookie(user: { id: string; role: string }) {
  return {
    name: PROGRAM_COOKIE_NAME,
    value: createProgramAccessToken(user),
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    maxAge: PROGRAM_COOKIE_MAX_AGE,
  };
}

export function clearProgramAccessCookies(response: NextResponse): NextResponse {
  response.cookies.set({
    name: PROGRAM_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  response.cookies.set({
    name: "cotizador_session",
    value: "",
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}

// Entrega las cookies del Cotizador/Luxury SOLO si el rol tiene acceso a Programas.
// Si no tiene acceso, borra cualquier cookie anterior que hubiera quedado.
export async function applyProgramAccessCookies(
  response: NextResponse,
  user: { id: string; role: string }
): Promise<NextResponse> {
  if (!canAccessPrograms(user)) {
    return clearProgramAccessCookies(response);
  }
  try {
    const sso = await cotizadorSsoCookie();
    if (sso) response.cookies.set(sso);
  } catch {
    // La cookie SSO también se prepara al entrar al módulo; no bloquea el login.
  }
  response.cookies.set(programAccessCookie(user));
  return response;
}

export function isProgramRole(role?: string | null): boolean {
  return (PROGRAM_ACCESS_ROLES as readonly string[]).includes(String(role || "").toUpperCase());
}
