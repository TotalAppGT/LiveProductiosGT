import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateRequest } from "@/lib/auth";
import type { Prisma } from "@prisma/client";

export async function GET(request: NextRequest) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) {
      return NextResponse.json(
        { success: false, error: auth.error },
        { status: auth.status }
      );
    }

    const { searchParams } = new URL(request.url);
    const page = parseInt(searchParams.get("page") || "1");
    const limit = parseInt(searchParams.get("limit") || "50");
    const category = searchParams.get("category") || undefined;
    const status = searchParams.get("status") || undefined;
    const location = searchParams.get("location") || undefined;
    const search = searchParams.get("search") || "";
    const thumb = searchParams.get("thumb") === "1";
    const skip = (page - 1) * limit;

    const where: Prisma.InventoryItemWhereInput = {};

    if (category) where.category = category as any;
    if (status === "TALLER") where.repairQty = { gt: 0 };
    else if (status === "PERDIDO_K") where.lostQty = { gt: 0 };
    else if (status) where.status = status as any;
    if (location) where.location = location as any;

    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { serialNumber: { contains: search, mode: "insensitive" } },
        { notes: { contains: search, mode: "insensitive" } },
      ];
    }

    const [items, total] = await Promise.all([
      prisma.inventoryItem.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        include: {
          assignedTo: {
            select: { id: true, name: true },
          },
          workshopItems: {
            where: { status: { notIn: ["DEVUELTO_A_BODEGA", "DESCARTADO"] } },
            orderBy: { createdAt: "desc" },
            take: 1,
            select: {
              id: true,
              issue: true,
              diagnostic: true,
              needsPart: true,
              partName: true,
              partStatus: true,
              status: true,
            },
          },
        },
      }),
      prisma.inventoryItem.count({ where }),
    ]);

    // Para listados grandes sólo mandamos la primera foto (miniatura).
    const data = thumb
      ? items.map((item) => ({
          ...item,
          photos: item.photos?.length ? [item.photos[0]] : [],
        }))
      : items;

    return NextResponse.json(
      {
        success: true,
        data,
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Error en listar inventario:", error);
    return NextResponse.json(
      { success: false, error: "Error interno del servidor" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) {
      return NextResponse.json(
        { success: false, error: auth.error },
        { status: auth.status }
      );
    }

    const body = await request.json();
    const {
      name,
      category,
      section,
      quantity,
      assignedToId,
      status,
      location,
      warehouse,
      notes,
      serialNumber,
      photos,
      unitValue,
      repairQty,
      repairResponsible,
      lostQty,
      minStock,
    } = body;

    if (!name) {
      return NextResponse.json(
        { success: false, error: "El nombre del item es requerido" },
        { status: 400 }
      );
    }

    const item = await prisma.inventoryItem.create({
      data: {
        name,
        category: category || "OTRO",
        section: section || null,
        quantity: quantity || 1,
        repairQty: Number(repairQty) || 0,
        repairResponsible: repairResponsible || null,
        lostQty: Number(lostQty) || 0,
        minStock: Math.max(0, Number(minStock) || 0),
        assignedToId: assignedToId || null,
        status: status || "DISPONIBLE",
        location: location || "Bodega Cristo Rey",
        warehouse: warehouse || "Bodega Cristo Rey",
        notes: notes || null,
        serialNumber: serialNumber || null,
        photos: Array.isArray(photos) ? photos : [],
        photoUpdatedAt: Array.isArray(photos) && photos.length ? new Date() : null,
        unitValue: unitValue !== undefined && unitValue !== null && unitValue !== "" ? Number(unitValue) : null,
        lastCheckedAt: new Date(),
      },
      include: {
        assignedTo: {
          select: { id: true, name: true },
        },
      },
    });

    await prisma.activity.create({
      data: {
        userId: auth.payload.userId,
        action: "CREAR_INVENTARIO",
        resource: "INVENTORY",
        resourceId: item.id,
        details: `Item "${item.name}" agregado al inventario`,
      },
    });

    return NextResponse.json(
      { success: true, data: item, message: "Item de inventario creado exitosamente" },
      { status: 201 }
    );
  } catch (error) {
    console.error("Error en crear item inventario:", error);
    return NextResponse.json(
      { success: false, error: "Error interno del servidor" },
      { status: 500 }
    );
  }
}
