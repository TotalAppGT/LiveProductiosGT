# Guía de contexto y trabajo para Codex

**Live Productions GT · Admin + Cotizador**  
Preparada para Diana · 28/12/2026 · Versión 1.0

> Este documento sirve para dar contexto a un chat nuevo de Codex y que pueda continuar el trabajo sin perder el hilo. Adjuntalo al chat o pedile a Codex que lea `docs/GUIA-CODEX-DIANA.md` / `docs/GUIA-CODEX-DIANA.pdf` del repositorio.

---

## 1. Prompt de arranque (copiar y pegar en el chat)

```text
Estás trabajando en Live Productions GT (Admin + Cotizador).

Repositorio local: /Users/macuser/Proyectos/LiveProductiosGT (rama main).
Antes de cambiar nada revisá pwd, git status -sb, git branch y git log --oneline -5.
Leé AGENTS.md y esta guía como contexto del proyecto.

Reglas:
- Editá solo archivos de este repositorio.
- No ejecutes la app, ni bases de datos, ni servidores locales.
- No toques .env, credenciales, tokens ni llaves privadas.
- No instales dependencias ni modifiques package.json sin autorización.
- No hagas git init ni crees repositorios nuevos. Si el panel Git de la app falla, es un problema del entorno: solo editá archivos dentro de la carpeta del proyecto y avisá.
- No hagas commit, push, merge ni Pull Request salvo que te lo pida explícitamente.
- Si no podés ver un archivo, pedime que te lo pegue antes de inventar su contenido.
- Hacé cambios pequeños y enfocados; al terminar mostrame archivos cambiados, resumen y git diff (o la lista de cambios si Git no está disponible).

Tarea de esta conversación: [describir acá el cambio que se necesita].
```

---

## 2. Datos del proyecto

| Dato | Valor |
|---|---|
| Repositorio Admin/Cotizador | `TotalAppGT/LiveProductiosGT` |
| Carpeta local en la Mac de Diana | `/Users/macuser/Proyectos/LiveProductiosGT` |
| Rama de trabajo | `main` |
| Stack | Next.js (App Router) + TypeScript + Prisma + PostgreSQL + Tailwind |
| Admin en producción | `admin.liveproductionsgt.com` |
| Deploy | Coolify despliega automáticamente al hacer push/merge a `main` |
| Repo Cotizador | `LiveP-Pro/Cotizador-Live-Productions` (carpeta vecina `~/Proyectos/Cotizador-Live-Productions`) |
| Último commit de código de referencia | `a7cc763` (28/12/2026) — verificar `git log` por si hay commits posteriores |

**Importante:** la Mac solo edita código y sube cambios a GitHub. No ejecuta la app, ni Prisma, ni bases de datos, ni migraciones.

---

## 3. Reglas de trabajo para Codex

- Editar **solo** archivos de este repositorio.
- **No** ejecutar `npm run dev`, `npm start`, bases de datos, migraciones ni servidores locales.
- **No** tocar `.env`, credenciales, tokens ni archivos con accesos privados.
- Antes de modificar: revisar `pwd`, `git status -sb`, `git branch` y `git log --oneline -5`.
- **No** hacer `git init` ni inicializar repositorios nuevos. Si Git no responde en la app, continuar editando archivos normalmente y avisar.
- **No** hacer `commit`, `push`, `merge` ni Pull Request salvo pedido explícito.
- **No** instalar dependencias ni modificar `package.json` / `package-lock.json` sin autorización.
- Cambios pequeños y enfocados; no reformatear archivos completos ni tocar módulos ajenos.
- Mantener el estilo existente (TypeScript, Tailwind, componentes en `src/components`, APIs en `src/app/api`).
- Al terminar mostrar: archivos cambiados, resumen del cambio y `git diff` (o lista de cambios si Git no está disponible).
- Si un cambio requiere modificar `prisma/schema.prisma` o la base de datos, **avisarlo claramente**: la actualización de schema la coordina el administrador, no la Mac.

---

## 4. Mapa del sistema

| Ruta | Qué contiene |
|---|---|
| `src/app/(dashboard)/` | Pantallas del Admin: Dashboard, Cotizador/Historial, Pedidos, Logística, Tareas, Personal, Inventario, Taller, Pérdidas, Vehículos/Flota, Bitácoras, Inspección 360, Luxury VIP, Reportes, Administración. |
| `src/app/api/` | Endpoints REST con autenticación JWT. Roles: `DUENO` > `ADMIN` > `JEFE` > `EMPLEADO`. |
| `src/lib/` | Lógica compartida: PDFs, sync con Google Sheets, inspección 360, compartir PDF, Prisma, auth, utilidades. |
| `src/components/vehicles/` | `CameraCaptureButton` (cámara en vivo, sin galería) y `SignaturePad` (firma digital). |
| `prisma/schema.prisma` | Modelos: `Vehicle`, `VehicleDriver`, `VehicleLog`, `VehicleInspection`, `LuxuryTrip`, `LuxuryStop`, `VehicleMaintenance`, entre otros. |
| `AGENTS.md` | Reglas automáticas que Codex lee al abrir el proyecto. |
| `docs/` | Documentación del proyecto; esta guía está en `docs/GUIA-CODEX-DIANA.md` y `docs/GUIA-CODEX-DIANA.pdf`. |

---

## 5. Flota / Vehículos (lo más reciente)

### Rutas del módulo
- `/flota` — Dashboard de flota.
- `/vehiculos` — Listado, alta, edición, mantenimiento, cambio de estado y eliminación.
- `/vehiculos/pilotos` — Pilotos/choferes.
- `/bitacora-vehiculos` — Bitácora de uso (salida y regreso).
- `/inspeccion-360` — Inspección general 360.
- `/luxury-vip` — Viajes de la flota Luxury VIP.

### Vehículos
- Campo `fleet`: `GENERAL` (hoja `Vehiculos`) o `LUXURY` (hoja `VehiculosLuxury`, usado en Luxury VIP).
- Estados: `DISPONIBLE`, `EN_USO`, `EN_MANTENIMIENTO`, `FUERA_SERVICIO`.
- **Eliminar vehículo:** botón visible solo para `ADMIN` y `DUENO` (backend responde 403 a `JEFE`/`EMPLEADO`).
  - Pide confirmación.
  - Bloquea si el vehículo está `EN_USO` o tiene bitácora abierta, viaje Luxury abierto o está asignado a eventos.
  - Conserva bitácoras, inspecciones y viajes históricos (quita el vínculo al vehículo).
  - Elimina mantenimientos del vehículo.
  - Quita la fila de la hoja `Vehiculos` o `VehiculosLuxury`.

### Pilotos
- Modelo `VehicleDriver` con vínculo opcional `userId` a `User`.
- Se pueden agregar desde empleados registrados o manualmente.
- “Quitar de pilotos” borra el registro de `VehicleDriver` sin eliminar el usuario del sistema; en la hoja `Responsables` marca `Activo=NO`.

### Bitácora de uso
- La salida queda abierta (`EN_USO`, “Pendiente de regreso”) hasta que el vehículo vuelve.
- Solo se permite **un uso abierto por vehículo** (la API responde 409 si se intenta abrir otro).
- Al volver se cierra la bitácora (`FINALIZADO`): kilometraje final (mayor o igual al de salida), niveles, 6 fotos de retorno, firma y observaciones.
- **Gasolina/cargas de combustible:** temporalmente fuera del flujo (sin botón “Registrar combustible”, sin formulario de 4 fotos, sin sección de gasolina en el PDF). Se mantiene el nivel de combustible en salida/retorno.
- Fotos: 6 ángulos, tomadas solo con cámara en vivo (`CameraCaptureButton`), sin galería, con validación de calidad y opción de repetir.
- Firmas digitales de salida y regreso.
- PDF de bitácora: abierto (salida pendiente, 1 página) o completo (salida + retorno + fotos + firmas, 2 páginas).
- Compartir PDF con botón nativo (`sharePdfNative`, Web Share API con archivo PDF); sin envío automático por WhatsApp.

### Inspección 360
- Inspección general del vehículo (no es una salida).
- Checklist de 24 puntos en 6 grupos, con estado `Bien` / `Observación` / `Crítico`.
- Score y semáforo:
  - Cualquier crítico o score < 60 → **ROJO**.
  - Observaciones o score < 85 → **AMARILLO**.
  - Todo bien y score ≥ 85 → **VERDE**.
- 6 fotos, firma, observaciones y PDF con checklist agrupado, KPIs, fotos y firma.

### Luxury VIP
- Flota separada (`fleet = LUXURY`, Mercedes-Benz).
- Viaje con cliente, pax, piloto, ruta, kilómetros, inventario/limpieza, niveles, paradas, cierre y firmas.
- PDF de 1 página en el ejemplo actual, con tabla de paradas y cierre.

### PDFs de flota
- Estilo compartido en `src/lib/pdf-fleet-layout.ts`.
- Generadores: `src/lib/vehicle-log-pdf.ts`, `src/lib/inspection-360-pdf.ts`, `src/lib/luxury-trip-pdf.ts`.
- Encabezado azul con logo y código, secciones numeradas, tablas en 2 columnas, fotos en cuadrícula 3×2, firmas en recuadros, pie con numeración de páginas.
- Ejemplos en el escritorio de Daniel: `EJEMPLO-PDF-BITACORA-USO-COMPLETA-2026-12-28.pdf`, `EJEMPLO-PDF-BITACORA-SALIDA-PENDIENTE-2026-12-28.pdf`, `EJEMPLO-PDF-INSPECCION-360-MEJORADO-2026-12-28.pdf`, `EJEMPLO-PDF-LUXURY-VIP-MEJORADO-2026-12-28.pdf`.

### Sincronización con Google Sheets
- Hoja oficial: **Control de Vehículos** (ID `1VySa7LbThlEyS1KDbNY05aeaAfn1ht-XuNaz4tuia4Y`).
- Script ID de Apps Script: `1x7Bxgqoj3SOdrH10TmBCO2bMIvWYSDgwEXOaUv64f0Y7Q1WP0s8XpXlB`.
- Hojas espejo: `Vehiculos`, `VehiculosLuxury`, `Responsables`, `Viajes`, `Bitacora`, `Inspeccion360`, `Luxury`, `LuxuryParadas`.
- La hoja de Google se mantiene como espejo/exportación; la app es la fuente principal.
- Para pruebas que no deban tocar la hoja real: usar `SystemConfig` con clave `vehicle_sheet_sync` valor `NO` y restaurar/eliminar al terminar.
- **No dejar filas ni datos de prueba en la hoja real.**
- El sync está implementado en `src/lib/vehicle-sheets.ts`.

---

## 6. Resumen de la sesión anterior (contexto)

### Completado
- **Taller / Pérdidas / Inventario / Bitácoras:** formulario completo de taller, flujo bodega (Fátima) → taller (José) → bodega (Fátima), técnico con cargo Taller, bitácora, repuestos y reportes PDF; pérdidas multi-ítem, ingreso de producto, bitácora general con búsqueda/reportes, bitácora inventario/taller, “Bitácora del proyecto” al final del menú Control. Inventario de producción quedó en 5443 disponible / 0 en taller / 31 perdidos; taller limpio.
- **Módulo Flota/Vehículos:** rutas, modelos Prisma, cámara en vivo, firma digital, PDFs, compartir nativo, vista previa PDF, pilotos desde empleados y eliminación de piloto sin borrar usuario, sync real con la hoja y limpieza de pruebas.
- **PDFs rediseñados:** bitácora de uso (pendiente 1 página / completa 2 páginas), Inspección 360 (2 páginas), Luxury VIP (1 página).
- **Gasolina:** quitada temporalmente del flujo de bitácora de uso.
- **Bitácora de uso:** salida abierta que se cierra al volver, con validación de un solo uso abierto por vehículo.
- **Eliminar vehículos:** botón solo para ADMIN/DUEÑO, confirmación, protección de historial y limpieza de hoja; probado en producción 11/11 PASS.
- **AGENTS.md:** reglas automáticas para Codex en la raíz del repo.
- **Esta guía:** `docs/GUIA-CODEX-DIANA.md` y `docs/GUIA-CODEX-DIANA.pdf`.

### Pendiente / en curso
- **Codex en la Mac de Diana:** la app no detecta bien la carpeta/Git. Es un tema de entorno de la app, no del código. Mientras tanto: Codex solo edita archivos y Diana guarda/sube con GitHub Desktop, o se corrige el entorno de la app (ver sección 9).
- **Registrar vehículos reales:** cuando el usuario los confirme, cargarlos en Admin → Vehículos con flota `GENERAL` o `LUXURY`.
- **Réplica Live:** verificar que el último commit esté desplegado en la réplica (`144.202.91.4`) además de producción (`149.28.105.1`).
- **Bloqueado / decisiones de negocio:** cutover DNS/SSL de TotalApp a VPS Live; activar/migrar R2 desde bucket temporal; revisar sincronización Historial Admin (Cotizador 337 vs Admin 336, falta #11399); cotizaciones duplicadas de Render (#11348, #11384, #11388); permisos del link temporal de cuadros; plantillas Google Sheets de Brenda.

### Producción
- **Admin producción:** `admin.liveproductionsgt.com` (VPS TotalApp, app Coolify `uu0oijjorg9wqjqanlfzpncp`).
- **Réplica Live:** VPS `144.202.91.4`, app Coolify `dmsprywn7jeeb5lygtwcx6cd`.
- **Cotizador oficial:** app Coolify `ji06wwu8odrdvroozlitntma`, commit `6237e6a`.
- No incluir contraseñas, tokens ni credenciales en chats, documentos ni commits.

---

## 7. Flujo seguro para hacer un cambio

1. Abrir un chat nuevo de Codex dentro del proyecto, adjuntar esta guía y pegar el prompt de arranque.
2. Describir el cambio con detalle: módulo/pantalla, comportamiento esperado, qué no cambiar y criterio de terminado.
3. Codex revisa archivos y muestra el diff. Revisarlo antes de aceptar.
4. Si el cambio está bien:
   - Con Git funcionando en la app: crear rama, commit y push (o PR) según indique Diana.
   - Si el panel Git de la app falla: **GitHub Desktop** (ver sección 9) para crear rama, commit, push y PR/merge.
5. Al llegar a `main`, Coolify despliega automáticamente. Verificar en producción.
6. Si el cambio toca `prisma/schema.prisma`, avisar antes: requiere revisar compatibilidad y actualizar la base de datos desde el servidor, no desde la Mac.

---

## 8. Prompts útiles

**Explorar sin cambiar:**

```text
Leé AGENTS.md y docs/GUIA-CODEX-DIANA.md. Revisá los archivos relacionados con [módulo] y explicame cómo funciona hoy. No cambies nada todavía.
```

**Cambio de UI:**

```text
En la pantalla [ruta], agregá [comportamiento]. Mantené el estilo existente. No cambies endpoints ni lógica de otros módulos. Al terminar mostrame archivos cambiados y git diff.
```

**Cambio de PDF:**

```text
Modificá el generador de PDF de [bitácora / inspección / Luxury] para [cambio]. Mantené el estilo de src/lib/pdf-fleet-layout.ts. No toques la API ni la base de datos. Mostrame el diff.
```

**Si Git falla en la app:**

```text
No ejecutes git init ni comandos de Git. Solo editá los archivos necesarios dentro del proyecto y mostrame la lista de cambios con el contenido modificado.
```

---

## 9. Si Codex no detecta la carpeta o Git en la Mac

1. **Actualizar la app:** ChatGPT → Check for Updates; reiniciar con Cmd + Q.
2. **Permisos de macOS:** Configuración del Sistema → Privacidad y seguridad → Acceso total al disco → activar ChatGPT. En Archivos y carpetas, permitir Documentos/Escritorio/Descargas.
3. **Abrir la carpeta correcta:** en Codex, Cmd + O → Cmd + Shift + G → `/Users/macuser/Proyectos/LiveProductiosGT` → Open. No usar “New project” ni crear carpetas en `Documents/ChatGPT`.
4. **Configuración del chat:** Work in = `This computer` (Local), Worktree desactivado, permisos `Ask for approval`.
5. **Si dice “not a Git repository”:** verificar en Terminal `cd ~/Proyectos/LiveProductiosGT && git status -sb && git log --oneline -3`. Si el repo está bien, es un bug de la app (sandbox/permisos de `.git`). **No ejecutar `git init`**.
6. **Plan B sin terminal para Diana:** usar **GitHub Desktop** solo para guardar/subir:
   - Instalar GitHub Desktop e iniciar sesión con la cuenta de GitHub de la empresa.
   - File → Add Local Repository → `/Users/macuser/Proyectos/LiveProductiosGT`.
   - Crear rama (`Current Branch → New Branch`), pedir el cambio a Codex, revisar archivos cambiados en GitHub Desktop, escribir resumen, Commit → Push.
   - Si se revisa antes de producción: Create Pull Request y merge a `main`.

---

## 10. Checklist antes de dar un cambio por terminado

- [ ] El cambio está solo en los archivos necesarios.
- [ ] No se tocaron `.env`, credenciales ni configuración privada.
- [ ] No se ejecutó la app ni la base de datos local.
- [ ] Se respetaron roles y permisos (ADMIN/DUEÑO/JEFE/EMPLEADO).
- [ ] Si aplica, se actualizó el PDF o el sync de hoja correspondiente.
- [ ] Se mostró el diff y un resumen claro.
- [ ] Si tocó schema Prisma, se avisó antes de commitear.
- [ ] Si se probó con datos temporales, se limpiaron DB y hoja real.

---

*Live Productions GT · Documento interno de trabajo · 28/12/2026*
