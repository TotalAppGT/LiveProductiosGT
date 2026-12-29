import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateRequest, hasMinRole } from "@/lib/auth";
import { normalizeGTPhone } from "@/lib/phone";
import { ensurePilotDriverForUser, removePilotDriverForUser } from "@/lib/pilot-sync";
import { isModuleAllowedForRole, parseModules, serializeModules } from "@/lib/access-modules";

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

    const user = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        isPilot: true,
        position: true,
        modules: true,
        firebaseUid: true,
        whatsappNumber: true,
        avatar: true,
        active: true,
        tenantId: true,
        createdAt: true,
        updatedAt: true,
        _count: {
          select: {
            assignedTasks: true,
            cobros: true,
            inventoryItems: true,
            vehicles: true,
          },
        },
      },
    });

    if (!user) {
      return NextResponse.json(
        { success: false, error: "Usuario no encontrado" },
        { status: 404 }
      );
    }

    if (!hasMinRole(auth.payload, "JEFE") && auth.payload.userId !== id) {
      return NextResponse.json(
        { success: false, error: "No tienes permisos para ver este usuario" },
        { status: 403 }
      );
    }

    return NextResponse.json(
      { success: true, data: user },
      { status: 200 }
    );
  } catch (error) {
    console.error("Error en obtener usuario:", error);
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

    const { id } = await params;

    if (!hasMinRole(auth.payload, "ADMIN") && auth.payload.userId !== id) {
      return NextResponse.json(
        { success: false, error: "No tienes permisos para modificar este usuario" },
        { status: 403 }
      );
    }

    const existingUser = await prisma.user.findUnique({ where: { id } });
    if (!existingUser) {
      return NextResponse.json(
        { success: false, error: "Usuario no encontrado" },
        { status: 404 }
      );
    }

    const body = await request.json();
    const { name, email, phone, role, whatsappNumber, avatar, active, tenantId, firebaseUid, position, modules, isPilot } = body;
    const isAdmin = hasMinRole(auth.payload, "ADMIN");

    if ((role !== undefined || isPilot !== undefined || modules !== undefined) && !isAdmin) {
      return NextResponse.json(
        { success: false, error: "Solo administradores pueden cambiar roles, módulos o acceso de piloto" },
        { status: 403 }
      );
    }

    const nextIsPilot = isPilot !== undefined ? !!isPilot : existingUser.isPilot;
    const nextRole = role !== undefined ? role : existingUser.role;
    let nextModules: string | undefined = modules !== undefined
      ? serializeModules(
          parseModules(Array.isArray(modules) ? modules.join(",") : String(modules || ""))
            .filter((id) => isModuleAllowedForRole(id, nextRole))
        )
      : undefined;
    if (isPilot === true && existingUser.isPilot !== true) {
      const base = nextModules !== undefined ? nextModules : (existingUser.modules || "");
      if (base.trim() !== "") {
        const set = new Set(parseModules(base));
        set.add("dashboard");
        set.add("tareas");
        nextModules = serializeModules(Array.from(set));
      }
    }

    if (email && email !== existingUser.email) {
      const emailExists = await prisma.user.findUnique({ where: { email } });
      if (emailExists) {
        return NextResponse.json(
          { success: false, error: "El email ya está en uso" },
          { status: 400 }
        );
      }
    }

    const user = await prisma.user.update({
      where: { id },
      data: {
        name: name !== undefined ? name : undefined,
        email: email !== undefined ? email : undefined,
        phone: phone !== undefined ? (phone ? normalizeGTPhone(phone) : null) : undefined,
        role: role !== undefined ? role : undefined,
        isPilot: isPilot !== undefined ? !!isPilot : undefined,
        whatsappNumber: whatsappNumber !== undefined ? (whatsappNumber ? normalizeGTPhone(whatsappNumber) : null) : undefined,
        avatar: avatar !== undefined ? avatar : undefined,
        active: active !== undefined ? active : undefined,
        tenantId: tenantId !== undefined ? tenantId : undefined,
        firebaseUid: firebaseUid !== undefined ? firebaseUid : undefined,
        position: position !== undefined ? position : undefined,
        modules: nextModules !== undefined ? nextModules : undefined,
      },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        isPilot: true,
        position: true,
        modules: true,
        firebaseUid: true,
        whatsappNumber: true,
        avatar: true,
        active: true,
        tenantId: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    // Mantener sincronizado el registro de piloto (VehicleDriver) con el acceso de piloto.
    try {
      if (nextIsPilot && user.active) {
        await ensurePilotDriverForUser(
          { id: user.id, name: user.name, phone: user.phone, whatsappNumber: user.whatsappNumber },
          { position: "Piloto" }
        );
      } else if (isPilot === false || existingUser.isPilot) {
        await removePilotDriverForUser({ id: user.id, name: user.name });
      }
    } catch (e) {
      console.error("Error sincronizando piloto con usuario:", e);
    }

    // Mantener sincronizado Firebase Auth cuando cambia nombre, correo o estado.
    if (existingUser.firebaseUid && (user.email !== existingUser.email || user.name !== existingUser.name || user.active !== existingUser.active)) {
      try {
        const { getAdminAuth } = await import("@/lib/firebase-admin");
        await getAdminAuth().updateUser(existingUser.firebaseUid, {
          ...(user.email !== existingUser.email ? { email: user.email } : {}),
          ...(user.name !== existingUser.name ? { displayName: user.name } : {}),
          ...(user.active !== existingUser.active ? { disabled: !user.active } : {}),
        });
      } catch (e: any) {
        console.warn("Firebase user update skipped:", e?.message || e?.code);
      }
    }

    await prisma.activity.create({
      data: {
        userId: auth.payload.userId,
        action: "ACTUALIZAR_USUARIO",
        resource: "USER",
        resourceId: id,
        details: `Usuario ${user.name} actualizado`,
      },
    });

    return NextResponse.json(
      { success: true, data: user, message: "Usuario actualizado exitosamente" },
      { status: 200 }
    );
  } catch (error) {
    console.error("Error en actualizar usuario:", error);
    return NextResponse.json(
      { success: false, error: "Error interno del servidor" },
      { status: 500 }
    );
  }
}

export const PATCH = PUT;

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

    const { id } = await params;

    if (!hasMinRole(auth.payload, "ADMIN")) {
      return NextResponse.json(
        { success: false, error: "Solo administradores pueden eliminar usuarios" },
        { status: 403 }
      );
    }

    if (auth.payload.userId === id) {
      return NextResponse.json(
        { success: false, error: "No puedes eliminar tu propia cuenta" },
        { status: 400 }
      );
    }

    const existingUser = await prisma.user.findUnique({ where: { id } });
    if (!existingUser) {
      return NextResponse.json(
        { success: false, error: "Usuario no encontrado" },
        { status: 404 }
      );
    }

    // Hard delete: clean up all related records
    await prisma.$transaction([
      prisma.pushToken.deleteMany({ where: { userId: id } }),
      prisma.activity.deleteMany({ where: { userId: id } }),
      prisma.whatsAppMessage.deleteMany({ where: { userId: id } }),
      prisma.taskComment.deleteMany({ where: { userId: id } }),
      prisma.taskHistory.deleteMany({ where: { userId: id } }),
      prisma.groupMember.deleteMany({ where: { userId: id } }),
      prisma.reminder.deleteMany({ where: { OR: [{ createdById: id }, { assignedToId: id }] } }),
      prisma.vehicleMaintenance.deleteMany({ where: { doneById: id } }),
      prisma.incomeRecord.deleteMany({ where: { OR: [{ userId: id }, { recordedById: id }] } }),
      prisma.scheduledAlert.deleteMany({ where: { createdById: id } }),
      // Reassign groups to null creator is not possible (required), delete them
      prisma.group.deleteMany({ where: { createdById: id } }),
      // Set nullable FKs to null
      prisma.task.updateMany({ where: { assignedToId: id }, data: { assignedToId: null } }),
      prisma.task.updateMany({ where: { assignedById: id }, data: { assignedById: null } }),
      prisma.inventoryItem.updateMany({ where: { assignedToId: id }, data: { assignedToId: null } }),
      prisma.vehicle.updateMany({ where: { assignedToId: id }, data: { assignedToId: null } }),
      prisma.cobro.updateMany({ where: { assignedToId: id }, data: { assignedToId: null } }),
      prisma.event.updateMany({ where: { plannerId: id }, data: { plannerId: null } }),
      prisma.event.updateMany({ where: { responsibleId: id }, data: { responsibleId: null } }),
      // Finally delete the user
      prisma.user.delete({ where: { id } }),
    ]);

    // Eliminar también la cuenta de Firebase Auth para que, si se vuelve a crear
    // el mismo correo, no quede una contraseña vieja ni un UID huérfano.
    try {
      const { getAdminAuth } = await import("@/lib/firebase-admin");
      const adminAuth = getAdminAuth();
      if (existingUser.firebaseUid) {
        await adminAuth.deleteUser(existingUser.firebaseUid).catch((e: any) => {
          if (e?.code !== "auth/user-not-found") console.warn("Firebase deleteUser skipped:", e?.message || e?.code);
        });
      } else {
        try {
          const fbUser = await adminAuth.getUserByEmail(existingUser.email);
          await adminAuth.deleteUser(fbUser.uid);
        } catch (e: any) {
          if (e?.code !== "auth/user-not-found") console.warn("Firebase deleteUser by email skipped:", e?.message || e?.code);
        }
      }
    } catch (e: any) {
      console.warn("Firebase delete user skipped:", e?.message || e?.code);
    }

    await prisma.activity.create({
      data: {
        userId: auth.payload.userId,
        action: "ELIMINAR_USUARIO",
        resource: "USER",
        resourceId: id,
        details: `Usuario ${existingUser.name} eliminado permanentemente`,
      },
    });

    return NextResponse.json(
      { success: true, message: "Usuario eliminado permanentemente" },
      { status: 200 }
    );
  } catch (error) {
    console.error("Error en eliminar usuario:", error);
    return NextResponse.json(
      { success: false, error: "Error interno del servidor" },
      { status: 500 }
    );
  }
}
