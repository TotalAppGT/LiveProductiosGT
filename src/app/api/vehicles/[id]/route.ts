import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateRequest, hasMinRole } from "@/lib/auth";
import { removeVehicleFromSheet, syncVehicleToSheet } from "@/lib/vehicle-sheets";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) {
      return NextResponse.json(
        { success: false, error: auth.error },
        { status: auth.status }
      );
    }

    const { id } = await params;

    const vehicle = await prisma.vehicle.findUnique({
      where: { id },
      include: {
        assignedTo: {
          select: { id: true, name: true, email: true, phone: true },
        },
      },
    });

    if (!vehicle) {
      return NextResponse.json(
        { success: false, error: "Vehículo no encontrado" },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { success: true, data: vehicle },
      { status: 200 }
    );
  } catch (error) {
    console.error("Error en obtener vehículo:", error);
    return NextResponse.json(
      { success: false, error: "Error interno del servidor" },
      { status: 500 }
    );
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) {
      return NextResponse.json(
        { success: false, error: auth.error },
        { status: auth.status }
      );
    }

    if (!hasMinRole(auth.payload, "JEFE")) {
      return NextResponse.json(
        { success: false, error: "Solo Dueño, Admin o Jefe pueden editar vehículos" },
        { status: 403 }
      );
    }

    const { id } = await params;

    const existingVehicle = await prisma.vehicle.findUnique({ where: { id } });
    if (!existingVehicle) {
      return NextResponse.json(
        { success: false, error: "Vehículo no encontrado" },
        { status: 404 }
      );
    }

    const body = await request.json();
    const {
      name,
      plate,
      type,
      status,
      assignedToId,
      fleet,
      mileage,
      fuelLevel,
      brand,
      model,
      year,
      color,
      vin,
      insuranceExpiry,
      circulationExpiry,
      photo,
      lastMaintenanceAt,
      notes,
    } = body;

    const updateData: Record<string, unknown> = {};
    if (name !== undefined) updateData.name = name;
    if (plate !== undefined) updateData.plate = plate.toUpperCase();
    if (type !== undefined) updateData.type = type;
    if (status !== undefined) updateData.status = status;
    if (assignedToId !== undefined) updateData.assignedToId = assignedToId;
    if (fleet !== undefined) updateData.fleet = String(fleet || "GENERAL").toUpperCase() === "LUXURY" ? "LUXURY" : "GENERAL";
    if (mileage !== undefined) updateData.mileage = mileage;
    if (fuelLevel !== undefined) updateData.fuelLevel = fuelLevel;
    if (brand !== undefined) updateData.brand = brand || null;
    if (model !== undefined) updateData.model = model || null;
    if (year !== undefined) updateData.year = year ? parseInt(year) : null;
    if (color !== undefined) updateData.color = color || null;
    if (vin !== undefined) updateData.vin = vin || null;
    if (insuranceExpiry !== undefined) updateData.insuranceExpiry = insuranceExpiry ? new Date(insuranceExpiry) : null;
    if (circulationExpiry !== undefined) updateData.circulationExpiry = circulationExpiry ? new Date(circulationExpiry) : null;
    if (photo !== undefined) updateData.photo = photo || null;
    if (lastMaintenanceAt !== undefined)
      updateData.lastMaintenanceAt = lastMaintenanceAt ? new Date(lastMaintenanceAt) : null;
    if (notes !== undefined) updateData.notes = notes;

    const vehicle = await prisma.vehicle.update({
      where: { id },
      data: updateData,
      include: {
        assignedTo: {
          select: { id: true, name: true, email: true },
        },
      },
    });

    syncVehicleToSheet(vehicle as any).catch(() => {});

    await prisma.activity.create({
      data: {
        userId: auth.payload.userId,
        action: "ACTUALIZAR_VEHICULO",
        resource: "VEHICLE",
        resourceId: id,
        details: `Vehículo "${vehicle.name}" (${vehicle.plate}) actualizado`,
      },
    });

    return NextResponse.json(
      { success: true, data: vehicle, message: "Vehículo actualizado exitosamente" },
      { status: 200 }
    );
  } catch (error) {
    console.error("Error en actualizar vehículo:", error);
    return NextResponse.json(
      { success: false, error: "Error interno del servidor" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) {
      return NextResponse.json(
        { success: false, error: auth.error },
        { status: auth.status }
      );
    }

    if (!hasMinRole(auth.payload, "ADMIN")) {
      return NextResponse.json(
        { success: false, error: "Solo administradores pueden eliminar vehículos" },
        { status: 403 }
      );
    }

    const { id } = await params;

    const existingVehicle = await prisma.vehicle.findUnique({
      where: { id },
      include: {
        _count: { select: { eventVehicles: true } },
      },
    });
    if (!existingVehicle) {
      return NextResponse.json(
        { success: false, error: "Vehículo no encontrado" },
        { status: 404 }
      );
    }

    // No permitir eliminar un vehículo que está en uso o tiene un viaje VIP abierto.
    const [openLog, openLuxury] = await Promise.all([
      prisma.vehicleLog.findFirst({
        where: { vehicleId: id, status: "EN_USO" },
        select: { id: true, tripCode: true },
      }),
      prisma.luxuryTrip.findFirst({
        where: { vehicleId: id, status: "ABIERTO" },
        select: { id: true, code: true },
      }),
    ]);

    if (existingVehicle.status === "EN_USO" || openLog) {
      return NextResponse.json(
        {
          success: false,
          error: "No se puede eliminar: el vehículo está en uso. Cierra la bitácora de regreso primero.",
        },
        { status: 409 }
      );
    }

    if (openLuxury) {
      return NextResponse.json(
        {
          success: false,
          error: "No se puede eliminar: tiene un viaje Luxury VIP abierto. Ciérralo primero.",
        },
        { status: 409 }
      );
    }

    if (existingVehicle._count.eventVehicles > 0) {
      return NextResponse.json(
        {
          success: false,
          error: "No se puede eliminar: está asignado a eventos. Quítalo de los eventos primero.",
        },
        { status: 409 }
      );
    }

    await prisma.$transaction(async (tx) => {
      // Conservar bitácoras, inspecciones, viajes y asignaciones históricas sin el vínculo al vehículo.
      await tx.vehicleLog.updateMany({ where: { vehicleId: id }, data: { vehicleId: null } });
      await tx.vehicleInspection.updateMany({ where: { vehicleId: id }, data: { vehicleId: null } });
      await tx.luxuryTrip.updateMany({ where: { vehicleId: id }, data: { vehicleId: null } });
      await tx.eventCrewAssignment.updateMany({ where: { vehicleId: id }, data: { vehicleId: null } });
      await tx.vehicleMaintenance.deleteMany({ where: { vehicleId: id } });
      await tx.vehicle.delete({ where: { id } });
      await tx.activity.create({
        data: {
          userId: auth.payload.userId,
          action: "ELIMINAR_VEHICULO",
          resource: "VEHICLE",
          resourceId: id,
          details: `Vehículo "${existingVehicle.name}" (${existingVehicle.plate}) eliminado`,
        },
      });
    });

    // Reflejar la eliminación en la hoja espejo "Control de Vehículos".
    removeVehicleFromSheet(existingVehicle as any).catch(() => {});

    return NextResponse.json(
      { success: true, message: "Vehículo eliminado exitosamente" },
      { status: 200 }
    );
  } catch (error) {
    console.error("Error en eliminar vehículo:", error);
    return NextResponse.json(
      { success: false, error: "Error interno del servidor" },
      { status: 500 }
    );
  }
}

export const PATCH = PUT;
