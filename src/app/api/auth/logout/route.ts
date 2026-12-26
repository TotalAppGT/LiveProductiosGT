import { NextResponse } from "next/server";
import { clearProgramAccessCookies } from "@/lib/program-access-server";

// Cierra la sesión de Programas (Cotizador/Luxury) limpiando sus cookies.
export async function POST() {
  return clearProgramAccessCookies(NextResponse.json({ success: true }));
}
