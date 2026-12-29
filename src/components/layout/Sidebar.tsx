"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  CheckSquare,
  Calendar,
  CalendarClock,
  Calculator,
  ClipboardCheck,
  Package,
  Users,
  DollarSign,
  Truck,
  Car,
  Wrench,
  ClipboardList,
  Shield,
  LogOut,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  X,
  Crown,
  UserCog,
  UserCheck,
  User,
  Activity,
  BookOpen,
  Eye,
  Bell,
  FolderOpen,
  FileText,
  TrendingUp,
  NotebookPen,
  MapPin,
  ShoppingCart,
  ArrowRightLeft,
  Receipt,
  Route,
  PackageX,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useApp } from "@/contexts/AppContext";
import { useAuth } from "@/contexts/AuthContext";
import { canManageInventory } from "@/lib/inventory-access";
import { Avatar } from "@/components/ui/Avatar";
import { Badge, roleColor, roleLabel } from "@/components/ui/Badge";
import type { UserRole } from "@/types";

interface NavItem {
  label: string;
  href: string;
  icon: typeof LayoutDashboard;
  roles?: UserRole[];
  beta?: boolean;
  badge?: string;
  requiresInventory?: boolean;
}

interface NavGroup {
  label: string;
  hint?: string;
  items: NavItem[];
  collapsedByDefault?: boolean;
}

// Módulos de flota: Dueño/Admin/Jefe ven todo; los pilotos solo Bitácora, Inspección 360 y Luxury VIP.
const FLEET_MANAGER_ROLES: UserRole[] = ["DUENO", "ADMIN", "JEFE"];
const PILOT_HREFS = new Set(["/bitacora-vehiculos", "/inspeccion-360", "/luxury-vip"]);
const FLEET_HREFS = new Set(["/flota", "/vehiculos", "/vehiculos/pilotos", ...PILOT_HREFS]);

const navGroups: NavGroup[] = [
  {
    label: "Inicio",
    items: [
    { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
    ],
  },
  {
    label: "Programas",
    hint: "Cotizador · Equipos · Luxury (solo Dueño, Admin y Jefe)",
    items: [
    { label: "Cotizador", href: "/sistema/cotizador", icon: Calculator, beta: true, badge: "NUEVO", roles: ["DUENO", "ADMIN", "JEFE"] },
    { label: "Historial de cotizaciones", href: "/sistema/cotizador-historial", icon: FileText, beta: true, badge: "NUEVO", roles: ["DUENO", "ADMIN", "JEFE"] },
    { label: "Requerimiento de equipos", href: "/sistema/requerimiento-equipo", icon: ClipboardList, beta: true, badge: "NUEVO", roles: ["DUENO", "ADMIN", "JEFE"] },
    { label: "Luxury Travel", href: "/sistema/luxury", icon: Crown, beta: true, badge: "NUEVO", roles: ["DUENO", "ADMIN", "JEFE"] },
    ],
  },
  {
    label: "Operación",
    items: [
    { label: "Tareas", href: "/tareas", icon: CheckSquare },
    { label: "Eventos", href: "/eventos", icon: Calendar },
    { label: "Operaciones", href: "/operaciones", icon: CalendarClock, roles: ["DUENO", "ADMIN", "JEFE"] },
    { label: "Ciclo de Eventos", href: "/ciclo-eventos", icon: CalendarClock },
    { label: "Cuadros", href: "/pedidos", icon: ClipboardList },
    { label: "Logística", href: "/logistica", icon: Route, roles: ["DUENO", "ADMIN", "JEFE"] },
    ],
  },
  {
    label: "Inventario",
    items: [
    { label: "Inventario", href: "/inventario", icon: Package },
    { label: "Pérdidas", href: "/perdidas", icon: PackageX, requiresInventory: true },
    { label: "Taller", href: "/taller", icon: Wrench },
    ],
  },
  {
    label: "Vehículos",
    items: [
    { label: "Dashboard de flota", href: "/flota", icon: Activity },
    { label: "Vehículos", href: "/vehiculos", icon: Truck },
    { label: "Pilotos / Responsables", href: "/vehiculos/pilotos", icon: Users },
    { label: "Bitácora de uso", href: "/bitacora-vehiculos", icon: Car },
    { label: "Inspección 360", href: "/inspeccion-360", icon: Shield },
    { label: "Luxury VIP", href: "/luxury-vip", icon: Crown },
    ],
  },
  {
    label: "Administración",
    items: [
    { label: "Cobros", href: "/cobros", icon: DollarSign },
    { label: "Compras", href: "/compras", icon: ShoppingCart },
    { label: "Cargos internos", href: "/cargos", icon: Receipt, roles: ["DUENO", "ADMIN", "JEFE"] },
    { label: "Personal", href: "/personal", icon: Users },
    { label: "Asistencia", href: "/asistencia", icon: UserCheck, roles: ["DUENO", "ADMIN", "JEFE"] },
    { label: "Préstamos", href: "/prestamos", icon: ArrowRightLeft },
    { label: "Aprobaciones", href: "/aprobaciones", icon: ClipboardCheck, roles: ["DUENO", "ADMIN", "JEFE"] },
    { label: "Reportes", href: "/reportes", icon: FolderOpen },
    ],
  },
  {
    label: "Control",
    hint: "Cumplimiento · actividad · sistema",
    collapsedByDefault: true,
    items: [
    { label: "Cumplimiento", href: "/cumplimiento", icon: ClipboardCheck, roles: ["DUENO", "ADMIN", "JEFE"] },
    { label: "Ocupación", href: "/ocupacion", icon: TrendingUp, roles: ["DUENO", "ADMIN", "JEFE"] },
    { label: "Monitoreo", href: "/monitoreo", icon: Activity, roles: ["DUENO", "ADMIN", "JEFE"] },
    { label: "Seguimiento", href: "/seguimiento", icon: Eye },
    { label: "Bitácora general", href: "/bitacora", icon: BookOpen, roles: ["DUENO", "ADMIN", "JEFE"] },
    { label: "Bitácora inventario y taller", href: "/bitacora-inventario", icon: BookOpen },
    { label: "Notas", href: "/notas", icon: NotebookPen },
    { label: "Mapa", href: "/mapa", icon: MapPin },
    { label: "Notificaciones", href: "/notificaciones", icon: Bell, roles: ["DUENO", "ADMIN", "JEFE"] },
    { label: "Admin", href: "/admin", icon: Shield, roles: ["DUENO", "ADMIN"] },
    { label: "Bitácora del proyecto", href: "/sistema/bitacora-proyecto", icon: BookOpen, roles: ["DUENO", "ADMIN", "JEFE"] },
    ],
  },
];

function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { sidebarCollapsed, toggleSidebar, isMobile, setSidebarCollapsed } =
    useApp();
  const { user, logout } = useAuth();

  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(navGroups.map((g) => [g.label, !g.collapsedByDefault]))
  );

  const canSee = (item: NavItem) => {
    if (item.roles && (!user || !item.roles.includes(user.role))) return false;
    // Módulos de inventario acotados (bodega/taller) sin depender de modules.
    if (item.requiresInventory) return canManageInventory(user || {});
    // Los módulos en integración se muestran a todos; la página controla el acceso.
    if (item.beta) return true;

    if (user) {
      const isFleetManager = FLEET_MANAGER_ROLES.includes(user.role);
      if (FLEET_HREFS.has(item.href)) {
        if (isFleetManager) return true;
        // Los pilotos solo ven Bitácora de uso, Inspección 360 y Luxury VIP.
        return PILOT_HREFS.has(item.href) && !!user.isPilot;
      }
    }

    // Filtro por módulos de acceso (solo si el usuario tiene módulos definidos)
    const userModules = (user as any)?.modules;
    if (userModules && userModules.trim() !== "") {
      const moduleKey = item.href.replace("/", "");
      const allowed = userModules.split(",").map((m: string) => m.trim());
      if (!allowed.includes(moduleKey)) return false;
    } else if (user && user.role === "EMPLEADO") {
      // Empleados sin módulos definidos: acceso base a Dashboard y Tareas.
      const moduleKey = item.href.replace("/", "");
      if (!["dashboard", "tareas"].includes(moduleKey)) return false;
    }
    return true;
  };

  function handleNavigate(href: string) {
    router.push(href);
    if (isMobile) {
      setSidebarCollapsed(true);
    }
  }

  const isActive = (href: string) => {
    if (href === "/dashboard") return pathname === "/dashboard";
    return pathname.startsWith(href);
  };

  const renderItem = (item: NavItem) => {
    const Icon = item.icon;
    const active = isActive(item.href);
    return (
      <li key={item.href}>
        <button
          onClick={() => handleNavigate(item.href)}
          className={cn(
            "w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors min-h-[44px]",
            active
              ? "bg-blue-50 text-blue-700 dark:bg-blue-900/20 dark:text-blue-400"
              : "text-gray-600 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800 hover:text-gray-900 dark:hover:text-gray-200",
            sidebarCollapsed && "justify-center px-2"
          )}
          title={sidebarCollapsed ? item.label : undefined}
        >
          <Icon
            className={cn(
              "h-5 w-5 flex-shrink-0",
              active && "text-blue-600 dark:text-blue-400"
            )}
          />
          {!sidebarCollapsed && <span className="flex-1 text-left">{item.label}</span>}
          {!sidebarCollapsed && (item.badge || item.beta) && (
            <span className="ml-auto rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-700">
              {item.badge || "BETA"}
            </span>
          )}
        </button>
      </li>
    );
  };

  if (isMobile && sidebarCollapsed) return null;

  return (
    <>
      {isMobile && !sidebarCollapsed && (
        <div
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={() => setSidebarCollapsed(true)}
        />
      )}
      <aside
        className={cn(
          "fixed top-0 left-0 z-40 h-screen flex flex-col bg-white dark:bg-gray-900 border-r border-gray-200 dark:border-gray-800 transition-all duration-300",
          sidebarCollapsed ? "w-16" : "w-64",
          isMobile && sidebarCollapsed && "hidden",
          isMobile && "relative"
        )}
      >
        <div className="flex items-center h-16 px-4 border-b border-gray-200 dark:border-gray-800">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <div className="flex-shrink-0 h-8 w-8 rounded-lg flex items-center justify-center overflow-hidden">
              <img src="/logo.png" alt="Live Productions GT" className="h-8 w-8 object-contain" />
            </div>
            {!sidebarCollapsed && (
              <span className="text-lg font-bold text-gray-900 dark:text-white truncate">
                Live Productions
              </span>
            )}
          </div>
          {isMobile ? (
            <button
              onClick={() => setSidebarCollapsed(true)}
              className="p-2 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 dark:hover:text-gray-300 dark:hover:bg-gray-800 transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          ) : (
            <button
              onClick={toggleSidebar}
              className="hidden lg:flex p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 dark:hover:text-gray-300 dark:hover:bg-gray-800 transition-colors"
            >
              {sidebarCollapsed ? (
                <ChevronRight className="h-4 w-4" />
              ) : (
                <ChevronLeft className="h-4 w-4" />
              )}
            </button>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto py-4 px-3">
          {sidebarCollapsed ? (
            <ul className="space-y-1">
              {navGroups.flatMap((g) => g.items).filter(canSee).map(renderItem)}
            </ul>
          ) : (
            <div className="space-y-3">
              {navGroups.map((group) => {
                const items = group.items.filter(canSee);
                if (items.length === 0) return null;
                const open = openGroups[group.label] !== false;
                return (
                  <div key={group.label}>
                    <button
                      onClick={() =>
                        setOpenGroups((prev) => ({ ...prev, [group.label]: !open }))
                      }
                      className="flex w-full items-center justify-between rounded-md px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300"
                      title={group.hint}
                    >
                      <span>{group.label}</span>
                      <ChevronDown
                        className={cn(
                          "h-3.5 w-3.5 transition-transform",
                          !open && "-rotate-90"
                        )}
                      />
                    </button>
                    {open && <ul className="mt-0.5 space-y-1">{items.map(renderItem)}</ul>}
                  </div>
                );
              })}
            </div>
          )}
        </nav>

        <div className="border-t border-gray-200 dark:border-gray-800 p-3">
          {user && (
            <div
              className={cn(
                "flex items-center gap-3",
                sidebarCollapsed && "justify-center"
              )}
            >
              <Avatar
                name={user.name}
                src={user.avatar}
                size="sm"
              />
              {!sidebarCollapsed && (
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-medium text-gray-900 dark:text-white truncate">
                      {user.name}
                    </p>
                    <Badge
                      color={roleColor(user.role)}
                      size="sm"
                      className="flex-shrink-0"
                    >
                      {roleLabel(user.role)}
                    </Badge>
                  </div>
                  <p className="text-xs text-gray-500 dark:text-gray-400 truncate mt-0.5">
                    Live Productions
                  </p>
                </div>
              )}
              {!sidebarCollapsed && (
                <button
                  onClick={logout}
                  className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                  title="Cerrar sesión"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              )}
            </div>
          )}
        </div>
      </aside>
    </>
  );
}

export { Sidebar };
