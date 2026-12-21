import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**" },
    ],
  },
  serverExternalPackages: ["pdfkit"],
  experimental: {
    // El Cotizador envía lotes grandes (varias cotizaciones con imágenes en el HTML).
    // El límite por defecto de Next para rewrites/middleware es 10 MB y cortaba
    // el guardado múltiple con un HTTP 500 sin JSON.
    middlewareClientMaxBodySize: "110mb",
  },
};

export default nextConfig;
