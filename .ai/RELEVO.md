# RELEVO

- **Último turno:** claude-code
- **Fecha:** 2026-11-28
- **Rama:** main
- **Tarea:** Lote de rápidos tras comparar con Eticket (Craft Anything, modo Clean room) + fuga de datos en la ficha pública

## 28-11-2026 (claude-code): lote frente a Eticket

Estudio que lo originó: `C:\dev\datos\proyectos-claude\black-ticket\estudio-eticket-2026-11-28\ESTUDIO.md`.

- **Seguridad (grave, sin producción):** `GET /discovery/events/:slug` devolvía `...event` con la organización
  completa (cuenta, CLABE, RFC, `settings` con el hash del PIN del gerente), toda la `metadata` (campañas, reglas de
  precio) y en las zonas `soldQuantity`/`restrictedCards`. Ahora es una respuesta campo por campo
  (`discovery/public-event.ts` + `discovery.public-event.spec.ts`). Web y Android solo usaban campos que siguen.
- **Edad:** `policies.minAge` y `policies.ticketFromAge` en `metadata.eventPolicies` (sin migración), validadas 0–99 en
  `updateEvent`; el API manda `policies.ageSummary` armado con `agePolicySummary` de `@boletera/shared`. La edad por
  zona (`Offer.minAge`, ya existía) se avisa si es más estricta. Admin: dos campos en Políticas del evento.
- **Taquilla y puntos de venta:** columna `Venue.boxOfficeHours` (migración `20261128190000_venue_box_office_hours`),
  campo en el admin de recintos, `GET /discovery/points-of-sale` (recintos con horario y eventos próximos, por
  ciudad), página `/puntos-de-venta`, enlace en el pie y en la ficha.
- **WhatsApp de atención:** `siteContent.supportWhatsapp` (Marca en el admin; el API rechaza números inválidos y
  normaliza con `normalizeWhatsapp`). La ficha recibe `supportWhatsapp` y muestra «Dudas por WhatsApp». Sin número, no
  hay botón: hoy ningún tenant lo tiene; Adam debe poner el número real en Ajustes → Marca.
- **Compartir:** `ShareEventButton` (hoja del sistema en celular, copia el enlace en escritorio).
- **Mapa:** «Elegir por lista» ya no se corta en la esquina redondeada; el marco toma el alto del mapa (antes, en
  teléfono, el mapa medía más que el marco y la lista quedaba oculta).
- **Android:** mismos datos en la ficha (edad, taquilla, edad por zona), Compartir y WhatsApp con intents, pantalla
  `PointsOfSaleScreen` (desde la ficha y desde Cuenta). Nueva propiedad de compilación `WEB_BASE_URL` (README).
- **Verificado:** API 41 pruebas de discovery/event-management, shared 25, Android `EventExtrasTest` + build;
  web en la demo (API y web desde el código, base de la demo) a 1440 y 375/390: ficha, puntos de venta, pie, sin
  errores de consola. Capturas en `C:\dev\temporal\estudio-boletia-2026-11-28\verificacion-lote`.
- **Para levantar el API contra la demo:** el API carga sus `.env` con `override: true` (`src/load-env.ts`); hay que
  usar `NODE_OPTIONS=-r C:/dev/temporal/boletera-audit/env-pin.cjs` con `PIN_KEYS`, o lee la base del 5432. Tras
  cambiar `schema.prisma`, `pnpm --filter @boletera/database run prisma:generate` con el API apagado (si no, falla el
  sync por el motor bloqueado).
- **Verificaciones del repo, arreglos ajenos al lote (venían del rescate del 22-11):** formato de 6 archivos (3D y
  docs), `for (;;)` en `BuyerAssistant.tsx` (lint) y `venue-engine/tsconfig.json` excluye `*.test.ts` (TS5097 rompía
  tipos y el build, y con él las pruebas). **Ojo:** `view-quality.test.ts` no lo corre ningún script y falla «butaca de
  frente al escenario puntúa alto» con `node --test`; queda para quien lleve el 3D.
- **Pendiente:** número real de WhatsApp; horarios reales de taquilla por recinto; imágenes Docker de la demo son del
  21-11 (no traen este lote). Sin desplegar (no hay producción).

## 25-11-2026 (claude-code): sembradores con cuentas fuera del repo público

- `packages/database/scripts/seed.ts`, `seed.js` y su mapa dejan de versionarse (pedido de Adam). Siguen en disco y
  `pnpm db:seed` funciona igual en esta laptop; copia en `C:/dev/secrets/seeders/boletera`. `seed-permissions.ts` se queda.
- En otra máquina hay que copiar ese archivo. La CI no siembra. Sin desplegar.
- Pendiente: la contraseña demo también aparece en `apps/admin/app/login/page.tsx`, en `e2e/load` y en el prototipo Expo.

## Hecho

- **Reto antibots alineado al API (PoW + clearanceToken):**
  - Web: `HumanChallenge.tsx` resuelve PoW con `salt:challengeId:counter`, pide `clearanceToken`; `EventPurchaseClient` pasa el reto del 428 y limpia `pendingChallenge` al resolver.
  - Android: `HumanChallenge.kt` / `BuyerApi` / `ApiClient` / `MainActivity` usan `clearanceToken` + `IssuedPowChallenge`; tests unitarios actualizados.
  - Docs: `OPERACION-ONSALE.md` y `apps/mobile-native/README.md` (paridad fases 0–2 en Android; buscador NL pendiente en app).
- **Typecheck API:** `inventory.controller.release.spec.ts` inyecta el 6.º mock (`HumanChallengeService`) que faltaba tras el WIP de rescate.
- **Smart-search (módulo del WIP 7a02dd1):** nuevos `query-filters.spec.ts` y `smart-search.service.spec.ts` (consulta corta, assistantAvailable, rate limit 429).
- **Verificación:** API 30 pruebas (human-challenge + release + interpreter + filters + service) en verde; `check-types` api+web OK; Android `HumanChallengeTest` BUILD SUCCESSFUL. **Sin push remoto.**

## A medias

- Auto-reintento de hold en web tras resolver el reto (Android sí reintenta; web deja el `clearanceToken` y el comprador vuelve a apartar).
- Ollama saturado por flota noche: `implement` MCP/shell hizo timeout; tickets locales + drafts en `.ai/drafts/noche-22-*` para los specs nuevos.
- RELEVO histórico anterior (rediseño 14–21 nov) sigue siendo contexto; este archivo refleja el estado vivo del turno.

## Siguiente

- Medición de carga 5k/20k con el código de Fase 2 (`docs/OPERACION-ONSALE.md`).
- Buscador NL / asistente en Android (web ya tiene `/buscar` + smart-search).
- iOS: no hay proyecto (`apps/mobile-native` solo Android).
- Wallet Apple/Google; Turnstile en cliente web si `HUMAN_CHALLENGE_PROVIDER=turnstile`.
- Eval smart-search (`node apps/api/src/modules/smart-search/eval/run.mjs`) cuando haya hueco en Ollama/CI local.

## No tocar

- (22-11) Push a `origin` esa noche: ya se subió el 25-11; no aplica a turnos nuevos.
- `apps/mobile-native/android/.kotlin/` (artefacto local).
- `apps/api/.env.local` y `.env`: son de otra configuración local; no editarlos para apuntar a la demo (usar env-pin).
- Carpetas protegidas / secretos / deploy.
- No matar la flota Ollama de otros productos.

## Paridad al cierre

Lote del 28-11:

| Plataforma | Estado |
|---|---|
| Web | Hecho: ficha con Compartir, WhatsApp, edad y taquilla; `/puntos-de-venta`; mapa corregido |
| API | Hecho: ficha pública filtrada, políticas de edad, `points-of-sale`, `boxOfficeHours`, WhatsApp |
| Android | Hecho: mismas piezas + `PointsOfSaleScreen`; build y pruebas en verde |
| iOS | No aplica — no hay proyecto nativo |
| Admin | Hecho: edades del evento, horario de taquilla, WhatsApp en Marca (sin captura visual; tipos en verde) |

- **Cierre relevo:** 2026-11-28 claude-code.
