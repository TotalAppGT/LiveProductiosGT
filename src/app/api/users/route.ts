import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { authenticateRequest, hasMinRole } from "@/lib/auth";
import type { Role } from "@prisma/client";
import { normalizeGTPhone } from "@/lib/phone";
import { ensurePilotDriverForUser } from "@/lib/pilot-sync";
import { isModuleAllowedForRole, parseModules, serializeModules } from "@/lib/access-modules";

export async function GET(request: NextRequest) {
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
        { success: false, error: "No tienes permisos para ver usuarios" },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(request.url);
    const page = parseInt(searchParams.get("page") || "1");
    const limit = parseInt(searchParams.get("limit") || "20");
    const search = searchParams.get("search") || "";
    const role = searchParams.get("role") as Role | null;
    const skip = (page - 1) * limit;

    const where: any = {};

    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
        { phone: { contains: search, mode: "insensitive" } },
      ];
    }

    if (role && ["DUENO", "ADMIN", "JEFE", "EMPLEADO"].includes(role)) {
      where.role = role;
    }

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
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
          _count: { select: { assignedTasks: true } },
        },
      }),
      prisma.user.count({ where }),
    ]);

    return NextResponse.json(
      {
        success: true,
        data: users,
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Error en listar usuarios:", error);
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

    if (!hasMinRole(auth.payload, "ADMIN")) {
      return NextResponse.json(
        { success: false, error: "Solo administradores pueden crear usuarios" },
        { status: 403 }
      );
    }

    const body = await request.json();
    const { name, email, password, phone, role, whatsappNumber, tenantId, position, modules, isPilot } = body;

    if (!name || !password) {
      return NextResponse.json(
        { success: false, error: "Nombre y contraseña son requeridos" },
        { status: 400 }
      );
    }

    const normalizedPhone = phone ? normalizeGTPhone(phone) : null;
    const normalizedWhatsapp = whatsappNumber ? normalizeGTPhone(whatsappNumber) : normalizedPhone;

    // Si no hay email, generar uno interno limpio basado en el nombre
    let finalEmail = email?.trim().toLowerCase();
    if (!finalEmail) {
      const cleanName = name
        .toLowerCase()
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]/g, "");
      const digits = (normalizedPhone || "").replace(/\D/g, "");
      finalEmail = cleanName
        ? `${cleanName}${digits ? `.${digits}` : ""}@liveproductions.gt`
        : (digits ? `usuario${digits}` : `usuario${Date.now()}`) + "@liveproductions.gt";
    }

    const existingUser = await prisma.user.findUnique({ where: { email: finalEmail } });
    if (existingUser) {
      return NextResponse.json(
        { success: false, error: "El email ya está registrado" },
        { status: 400 }
      );
    }

    const { hashPassword } = await import("@/lib/auth");
    const hashedPassword = await hashPassword(password);

    // Crear usuario en Firebase Auth para que pueda iniciar sesión
    let firebaseUid: string | null = null;
    try {
      const { getAdminAuth } = await import("@/lib/firebase-admin");
      const adminAuth = getAdminAuth();
      try {
        const fbUser = await adminAuth.getUserByEmail(finalEmail);
        firebaseUid = fbUser.uid;
        // Si el correo ya existía en Firebase (por ejemplo, un usuario eliminado
        // y vuelto a crear), actualizar su contraseña y datos para que coincidan
        // con los que se están guardando en la base de datos.
        try {
          await adminAuth.updateUser(fbUser.uid, {
            password,
            displayName: name,
            disabled: false,
            emailVerified: true,
          });
        } catch (updateError: any) {
          console.warn("Firebase existing user update skipped:", updateError?.message || updateError?.code);
        }
      } catch (lookupError: any) {
        try {
          const created = await adminAuth.createUser({
            email: finalEmail,
            password,
            displayName: name,
            emailVerified: true,
          });
          firebaseUid = created.uid;
        } catch (createError: any) {
          console.warn("Firebase user creation skipped:", createError?.message || createError?.code);
        }
      }
    } catch (e: any) {
      console.warn("Firebase user creation skipped:", e?.message);
    }

    const pilot = !!isPilot;
    const roleValue = role || "EMPLEADO";
    let moduleList = parseModules(Array.isArray(modules) ? modules.join(",") : (modules || ""))
      .filter((id) => isModuleAllowedForRole(id, roleValue));
    if (pilot) moduleList = Array.from(new Set([...moduleList, "dashboard", "tareas"]));
    const modulesValue = serializeModules(moduleList);

    const user = await prisma.user.create({
      data: {
        name,
        email: finalEmail,
        password: hashedPassword,
        phone: normalizedPhone,
        role: roleValue,
        isPilot: pilot,
        whatsappNumber: normalizedWhatsapp,
        tenantId: tenantId || null,
        position: position || "",
        modules: modulesValue,
        firebaseUid,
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
        active: true,
        tenantId: true,
        createdAt: true,
      },
    });

    if (pilot) {
      try {
        await ensurePilotDriverForUser({
          id: user.id,
          name: user.name,
          phone: user.phone,
          whatsappNumber: user.whatsappNumber,
        });
      } catch (e) {
        console.error("No se pudo crear el registro de piloto:", e);
      }
    }

    await prisma.activity.create({
      data: {
        userId: auth.payload.userId,
        action: "CREAR_USUARIO",
        resource: "USER",
        resourceId: user.id,
        details: `Usuario ${user.name} creado por administrador`,
      },
    });

    return NextResponse.json(
      { success: true, data: user, message: "Usuario creado exitosamente" },
      { status: 201 }
    );
  } catch (error) {
    console.error("Error en crear usuario:", error);
    return NextResponse.json(
      { success: false, error: "Error interno del servidor" },
      { status: 500 }
    );
  }
}
