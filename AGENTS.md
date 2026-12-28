# Instrucciones para Codex / asistentes de código (Live Productions Admin)

Este repositorio es el **Admin + Cotizador** de Live Productions GT (Next.js + Prisma + PostgreSQL).

## Reglas de trabajo

- Editar **solo** archivos de este repositorio. No tocar carpetas hermanas ni otros proyectos.
- **No** ejecutar la aplicación (`npm run dev`, `npm start`), ni bases de datos, ni migraciones, ni servidores locales.
- **No** tocar `.env`, credenciales, tokens, llaves privadas ni archivos con accesos.
- Antes de modificar: revisar `pwd`, `git status -sb`, `git branch` y `git log --oneline -3`.
- No hacer `git init` ni inicializar repositorios nuevos. Si Git no responde en el entorno de la app, **no es un problema del código**: continuar editando archivos normalmente y avisar que no se pudo usar Git.
- No hacer `commit`, `push`, `merge` ni abrir Pull Request salvo que el usuario lo pida explícitamente en el chat.
- No instalar dependencias ni modificar `package.json`/`package-lock.json` sin autorización.
- Cambios pequeños y enfocados: no reformatear archivos completos ni tocar módulos ajenos al pedido.
- Mantener el estilo y los patrones existentes del proyecto (TypeScript, Tailwind, Prisma, componentes en `src/components`, APIs en `src/app/api`).
- Al terminar, mostrar: archivos cambiados, resumen del cambio y `git diff` (o lista de cambios si Git no está disponible).

## Despliegue (lo maneja la empresa)

- La rama `main` se despliega automáticamente con Coolify en producción.
- La Mac de Diana solo edita código y sube cambios a GitHub; no ejecuta la app ni bases de datos.
- Si el pedido no indica lo contrario, dejar los cambios sin commit para que se revisen antes de subirlos.

## Módulos principales

- `src/app/(dashboard)/`: pantallas del Admin (Flota/Vehículos, Bitácoras, Inspección 360, Luxury VIP, Taller, Inventario, Pérdidas, etc.).
- `src/lib/`: lógica compartida (PDFs, Google Sheets, inspección 360, utilidades).
- `src/app/api/`: endpoints del Admin.
- `prisma/schema.prisma`: modelos de base de datos. No hacer migraciones desde la Mac.
