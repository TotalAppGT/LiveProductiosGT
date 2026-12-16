import { NextRequest, NextResponse } from "next/server";

// Proxy del Cotizador hacia su servidor real. Se resuelve en runtime para que
// el VPS nuevo use la red interna de Docker (http://cotizador:8787) y el VPS
// viejo use la URL pública del Cotizador.
const DEFAULT_UPSTREAM = "http://ji06wwu8odrdvroozlitntma.144.202.91.4.sslip.io";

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

function upstream(): string {
  const fromEnv = (globalThis as any)?.process?.env?.COTIZADOR_UPSTREAM;
  return String(fromEnv || DEFAULT_UPSTREAM).replace(/\/+$/, "");
}

export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  let upstreamPath: string | null = null;

  if (pathname === "/cotizador") {
    upstreamPath = "/index.html";
  } else if (pathname.startsWith("/cotizador/")) {
    upstreamPath = pathname.slice("/cotizador".length);
  } else if (pathname === "/luxury") {
    upstreamPath = "/luxury/index.html";
  } else if (
    pathname === "/warehouse-module.html" ||
    pathname.startsWith("/luxury/") ||
    pathname.startsWith("/cotizaciones-generadas/") ||
    pathname.startsWith("/cuadros-equipo/") ||
    pathname.startsWith("/requerimientos/realizado/")
  ) {
    upstreamPath = pathname;
  } else {
    const match = pathname.match(/^\/api\/([^/]+)/);
    if (match && API_PREFIXES.has(match[1])) upstreamPath = pathname;
  }

  if (!upstreamPath) return NextResponse.next();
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
