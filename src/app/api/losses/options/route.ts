import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateRequest } from "@/lib/auth";
import { canManageInventory } from "@/lib/inventory-access";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const actor = await prisma.user.findUnique({
      where: { id: auth.payload.userId },
      select: { id: true, name: true, role: true, position: true, active: true },
    });
    if (!actor || !actor.active) {
      return NextResponse.json({ success: false, error: "Usuario no encontrado o inactivo" }, { status: 403 });
    }
    if (!canManageInventory(actor)) {
      return NextResponse.json({ success: false, error: "No tienes permiso para gestionar pérdidas de inventario" }, { status: 403 });
    }

    const [orders, items] = await Promise.all([
      prisma.order.findMany({
        orderBy: [{ eventDate: "desc" }, { createdAt: "desc" }],
        take: 100,
        select: { id: true, orderNumber: true, eventName: true, clientName: true, eventDate: true, status: true },
      }),
      prisma.inventoryItem.findMany({
        where: { quantity: { gt: 0 } },
        orderBy: { name: "asc" },
        select: { id: true, name: true, section: true, category: true, quantity: true, warehouse: true, status: true, unitValue: true },
      }),
    ]);

    return NextResponse.json({ success: true, orders, items });
  } catch (error) {
    console.error("Error cargando opciones de pérdidas:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}
