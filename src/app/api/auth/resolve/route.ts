import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { normalizeGTPhone } from "@/lib/phone";

export async function POST(request: NextRequest) {
  try {
    const { username } = await request.json();
    if (!username) {
      return NextResponse.json({ success: false, error: "Usuario requerido" }, { status: 400 });
    }

    const clean = username.trim().toLowerCase();
    const normalizedPhone = normalizeGTPhone(username);

    // Priorizar coincidencia exacta por correo, nombre o teléfono.
    const user = await prisma.user.findFirst({
      where: {
        active: true,
        OR: [
          { email: { equals: clean, mode: "insensitive" } },
          { name: { equals: username.trim(), mode: "insensitive" } },
          { phone: normalizedPhone },
          { whatsappNumber: normalizedPhone },
        ],
      },
      select: { email: true, name: true },
    });

    if (user) {
      return NextResponse.json({ success: true, email: user.email, name: user.name });
    }

    // Búsqueda parcial por nombre (ej: "Javier"): solo si hay un único resultado.
    const matches = await prisma.user.findMany({
      where: { active: true, name: { contains: username.trim(), mode: "insensitive" } },
      take: 3,
      select: { email: true, name: true },
    });

    if (matches.length === 0) {
      return NextResponse.json({ success: false, error: "Usuario no encontrado" }, { status: 404 });
    }
    if (matches.length > 1) {
      return NextResponse.json(
        { success: false, error: "Hay varios usuarios con ese nombre. Ingresa con tu correo o teléfono." },
        { status: 409 }
      );
    }

    return NextResponse.json({ success: true, email: matches[0].email, name: matches[0].name });
  } catch (error) {
    console.error("Error resolviendo usuario:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}
