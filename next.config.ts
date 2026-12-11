import type { NextConfig } from "next";

// Origen real del Cotizador. En el VPS nuevo puede apuntar al contenedor
// interno; en producción va por la URL pública del Cotizador.
const COTIZADOR_UPSTREAM = (
  process.env.COTIZADOR_UPSTREAM ||
  "http://ji06wwu8odrdvroozlitntma.144.202.91.4.sslip.io"
).replace(/\/+$/, "");

// Rutas de API propias del Cotizador. Se excluyen las que chocan con el admin
// (por ejemplo /api/users).
const COTIZADOR_API = [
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
];

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**" },
    ],
  },
  serverExternalPackages: ["pdfkit"],
  async rewrites() {
    return [
      // El Cotizador se sirve bajo /cotizador y se le quita el prefijo.
      { source: "/cotizador", destination: `${COTIZADOR_UPSTREAM}/` },
      { source: "/cotizador/", destination: `${COTIZADOR_UPSTREAM}/` },
      { source: "/cotizador/:path*", destination: `${COTIZADOR_UPSTREAM}/:path*` },
      // Luxury Travel vive dentro del mismo Cotizador.
      { source: "/luxury", destination: `${COTIZADOR_UPSTREAM}/luxury/` },
      { source: "/luxury/:path*", destination: `${COTIZADOR_UPSTREAM}/luxury/:path*` },
      // PDFs generados por el Cotizador.
      { source: "/cotizaciones-generadas/:path*", destination: `${COTIZADOR_UPSTREAM}/cotizaciones-generadas/:path*` },
      // APIs del Cotizador (mismo origen, sin choque con las del admin).
      ...COTIZADOR_API.flatMap((path) => [
        { source: `/api/${path}`, destination: `${COTIZADOR_UPSTREAM}/api/${path}` },
        { source: `/api/${path}/:rest*`, destination: `${COTIZADOR_UPSTREAM}/api/${path}/:rest*` },
      ]),
    ];
  },
};

export default nextConfig;
