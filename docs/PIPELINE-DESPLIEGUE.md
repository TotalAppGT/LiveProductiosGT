# Pipeline único: Git → despliegue → correlativo

Regla: **todo cambio entra por Git y se despliega desde ahí**. No se edita producción a mano, no se usan copias locales para cotizar.

## Repositorios y ramas de despliegue

| Sistema | Repo | Rama de despliegue | Dónde se despliega |
|---|---|---|---|
| Admin | `TotalAppGT/LiveProductiosGT` | `main` | VPS nuevo (oficial) y VPS viejo (respaldo hasta el cambio de DNS) |
| Cotizador | `LiveP-Pro/Cotizador-Live-Productions` | `main` | VPS nuevo (Coolify `ji06…`). El admin lo consume por proxy, sin recompilar el admin. |

- El admin del VPS viejo tiene webhook de GitHub: hace deploy al instante cuando se empuja a `main`.
- El VPS nuevo tiene un poller cada 5 minutos que compara el commit de `main` con la imagen en ejecución y despliega si cambió (admin y Cotizador).
- El despliegue del Cotizador no requiere tocar el admin: el proxy same-origin del admin sirve la versión nueva automáticamente.

## Flujo de un cambio

1. Rama nueva (`cambio/...`) y cambio en el repo que corresponda.
2. Pruebas: en el Cotizador `npm test`; en el admin `npx tsc --noEmit` y `npm run build`.
3. Pull Request y revisión del responsable técnico.
4. Merge a `main`.
5. Despliegue automático (webhook/poller) y verificación en producción (`/api/health/init` 200 + pantalla).
6. Si algo falla: revertir el commit en `main` (el deploy vuelve a la versión anterior).

## Correlativo de cotizaciones

- Único contador oficial: la base del Cotizador en el VPS nuevo (`/data/cotizaciones.sqlite`, `app_state.next_quote_number`).
- Piso en código: `quoteSequenceStart = 11384n` en `server.js` (no retrocede aunque se restaure un respaldo viejo).
- El sistema original (Render) no debe usarse para cotizar; las cotizaciones 11347–11383 que existan ahí deben exportarse antes de apagar Render para completar el historial.
- No usar copias locales/escritorio del Cotizador para cotizaciones reales: cada copia tiene su propio contador.

## Transición a un solo sistema (VPS nuevo)

1. Sincronizar la base del admin del VPS viejo al VPS nuevo (tareas, mensajes, cobros recientes).
2. Exportar/importar las cotizaciones faltantes del sistema original (Render).
3. Configurar en Coolify del VPS nuevo: `admin.liveproductionsgt.com` (admin) y `liveproductionsgt.com` + `www` (Cotizador), con SSL.
4. Cambiar DNS en Namecheap (`admin`, `@`, `www` → `144.202.91.4`).
5. Verificar login, webhook de WhatsApp/Meta (misma URL), Cotizador y SSO.
6. Apagar Render. El VPS viejo queda como respaldo y luego se retira.

## Protecciones recomendadas

- Proteger `main` en ambos repos (PR + revisión obligatoria, sin push directo).
- No compartir Coolify, VPS/SSH, base de datos, R2 ni secretos con colaboradores de Nivel 1.
