import { NextRequest, NextResponse } from "next/server";

// Proxy del Cotizador hacia su servidor real. Se resuelve en runtime para que
// el VPS nuevo use la red interna de Docker (http://cotizador:8787) y el VPS
// viejo use la URL pública del Cotizador.
const DEFAULT_UPSTREAM = "http://ji06wwu8odrdvroozlitntma.144.202.91.4.sslip.io";

// Rutas de API del Cotizador/Luxury que se sirven a través del admin.
// Todas requieren que el usuario tenga acceso a Programas (Dueño/Admin/Jefe).
const API_PREFIXES = new Set([
  "cotizaciones",
  "cuadros-equipo",
  "requerimientos",
  "requerimientos-equipo",
  "inventario-bodega",
  "account",
  "secuencia",
  "sesion",
  "session",
  "login",
  "logout",
]);

const PROGRAM_COOKIE_NAME = "lp_prog_session";
const PROGRAM_ROLES = new Set(["DUENO", "ADMIN", "JEFE"]);

function upstream(): string {
  const fromEnv = (globalThis as any)?.process?.env?.COTIZADOR_UPSTREAM;
  return String(fromEnv || DEFAULT_UPSTREAM).replace(/\/+$/, "");
}

function programCookieSecret(): string {
  const env = (globalThis as any)?.process?.env || {};
  return String(env.PROGRAM_ACCESS_SECRET || env.JWT_SECRET || "default-secret-change-me");
}

function base64UrlToBytes(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// Verifica la cookie firmada lp_prog_session (HMAC-SHA256 + exp + rol).
async function hasProgramAccess(request: NextRequest): Promise<boolean> {
  const token = request.cookies.get(PROGRAM_COOKIE_NAME)?.value;
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  try {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(programCookieSecret()),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const signature = base64UrlToBytes(parts[1]);
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      signature as unknown as BufferSource,
      encoder.encode(parts[0])
    );
    if (!valid) return false;
    const payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(parts[0])));
    if (!payload || typeof payload.exp !== "number" || payload.exp < Date.now()) return false;
    return PROGRAM_ROLES.has(String(payload.role || "").toUpperCase());
  } catch {
    return false;
  }
}

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  let upstreamPath: string | null = null;
  let needsProgramAccess = false;

  if (pathname === "/cotizador") {
    upstreamPath = "/index.html";
    needsProgramAccess = true;
  } else if (pathname.startsWith("/cotizador/")) {
    upstreamPath = pathname.slice("/cotizador".length);
    needsProgramAccess = true;
  } else if (pathname === "/luxury") {
    upstreamPath = "/luxury/index.html";
    needsProgramAccess = true;
  } else if (pathname.startsWith("/luxury/")) {
    upstreamPath = pathname;
    needsProgramAccess = true;
  } else if (
    pathname === "/warehouse-module.html" ||
    pathname.startsWith("/cotizaciones-generadas/") ||
    pathname.startsWith("/cuadros-equipo/") ||
    pathname.startsWith("/requerimientos/realizado/")
  ) {
    // Archivos/PDFs generados: se mantienen accesibles por enlace directo.
    upstreamPath = pathname;
  } else {
    const match = pathname.match(/^\/api\/([^/]+)/);
    if (match && API_PREFIXES.has(match[1])) {
      upstreamPath = pathname;
      needsProgramAccess = true;
    }
  }

  if (!upstreamPath) return NextResponse.next();

  if (needsProgramAccess) {
    const allowed = await hasProgramAccess(request);
    if (!allowed) {
      if (pathname.startsWith("/api/")) {
        return NextResponse.json(
          { success: false, error: "No autorizado. Los programas (Cotizador, Luxury) son solo para Dueño, Admin y Jefe." },
          { status: 403 }
        );
      }
      return NextResponse.redirect(new URL("/dashboard?acceso=programas", request.url));
    }
  }

  return NextResponse.rewrite(new URL(`${upstream()}${upstreamPath}${search}`));
}

export const config = {
  matcher: [
    "/cotizador",
    "/cotizador/:path*",
    "/luxury",
    "/luxury/:path*",
    "/cotizaciones-generadas/:path*",
    "/cuadros-equipo/:path*",
    "/requerimientos/realizado/:path*",
    "/warehouse-module.html",
    "/api/cotizaciones/:path*",
    "/api/cuadros-equipo/:path*",
    "/api/requerimientos/:path*",
    "/api/requerimientos-equipo/:path*",
    "/api/inventario-bodega/:path*",
    "/api/account/:path*",
    "/api/secuencia/:path*",
    "/api/sesion/:path*",
    "/api/session/:path*",
    "/api/login/:path*",
    "/api/logout/:path*",
  ],
};
