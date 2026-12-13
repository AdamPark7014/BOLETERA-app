# Una app, un login, una interfaz por perfil

Pedido de Adam (13-12-2026): «para la app móvil necesitas tu cuenta… desde el mismo login entran todos los
administrativos, la taquilla… distinta interfaz totalmente dependiendo del perfil». Maqueta:
<https://claude.ai/artifact/EkZNZdAcLxU62Y5axZLf1Z> (8 pantallas, 390×844).

## Reglas

- Sin cuenta no hay app: lo primero es **Entrar** o **Crear cuenta** (nombre, apellido, correo, celular de 10
  dígitos, contraseña de 8+, aceptar términos y aviso de privacidad). Como Ticketmaster: correo + celular.
- Al entrar, `POST /auth/login` (o `/auth/register`) devuelve `{ accessToken, user: { id, email, firstName,
  lastName, role, organizationId, organizationName } }`. `GET /auth/me` devuelve además `phone`,
  `emailVerified`, `permissions`.
- El rol elige la interfaz (Android `data/Perfil.kt`, iOS `Perfil.swift`, misma tabla):

| Rol | Interfaz al entrar | Puede cambiar a |
|---|---|---|
| CUSTOMER, ARTIST, AFFILIATE | Comprador | — |
| SUPER_ADMIN, ADMIN | Admin | Taquilla, Puerta, Comprador |
| VENUE_MANAGER | Admin | Taquilla |
| FINANCE, MARKETING, SUPPORT, AUDITOR | Admin | — |
| PROMOTER | Promotor | Comprador |
| TAQUILLA | Taquilla | Puerta (el API `access` solo deja escanear a SCANNER, TAQUILLA, ADMIN y SUPER_ADMIN) |
| TAQUILLA_SUPERVISOR, TAQUILLA_ADMIN | Taquilla | — |
| SCANNER | Puerta | — |

- La app solo elige pantallas: el API autoriza cada llamada. Un 403 se muestra como «Tu cuenta no tiene permiso
  para esto», nunca como error técnico. Un 401 cierra la sesión y vuelve a Entrar.
- Pieles (colores exactos en Android `ui/Temas.kt`): comprador oscuro de cine con dorado `#A68A6B`; admin claro
  `#F6F3EE` con negro y dorado; promotor claro verde `#1E7A55` / `#0F3D2B`; taquilla oscura ámbar `#F2B54A` con
  letra ≥ 16 y botones ≥ 64 dp; puerta azul noche `#0B0F14` con verde `#15803D` / rojo `#B91C1C` a pantalla.
- Letra: títulos Bebas Neue, texto Space Grotesk (como la web). Íconos de pestaña a color por módulo, nunca grises.
- Barra inferior con 3–4 destinos; lo diario a 1 toque. Diálogos como hoja inferior. Táctil ≥ 48 dp.

## Interfaces y API

**Comprador** (ya existía): Inicio/cartelera, Buscar, Boletos (QR rotativo sin señal, transferir, vender en
reventa), Perfil. Comprar exige sesión (ya no hay compra de invitado en la app).

**Admin**: pestañas Hoy · Eventos · Órdenes · Perfil.
- Hoy: `GET /metrics/executive?from=<hoy 00:00>&to=<ahora>` (ventas y boletos de hoy) y
  `GET /metrics/events/sales-pace` (avance y riesgo por evento; alerta si va abajo de su meta). Refresco cada 30 s.
- Eventos: `GET /promoter/events` (admin ve los de su organización; súper admin todos) → detalle
  `GET /promoter/events/:id/summary` (incluye `internal` con lo cobrado, cargos y comisión).
- Órdenes: búsqueda `POST /taquilla/willcall/lookup { q }` (correo, folio o nombre).

**Promotor**: pestañas Ventas · Entradas · Perfil. Selector de evento arriba (`GET /promoter/events`), resumen
`GET /promoter/events/:id/summary` (sin `internal`), por zona y por día; «Ventas en Excel» descarga
`/promoter/events/:id/sales.csv` y lo comparte. Entradas = `totals.checkedIn` y `checkedInLastHour`.

**Taquilla**: pestañas Vender · Entregar · Corte. Abre turno con `POST /taquilla/terminal/init-org` (una vez por
teléfono; guardar `terminalId`) y `POST /taquilla/session/start { terminalId, openingCash }`. Vender:
`GET /taquilla/events` → zona → cantidad → cobro (Efectivo / Tarjeta) → `POST /taquilla/checkout { terminalId,
sessionId, checkoutData: { eventId, offerId, quantity, paymentMethod, clientSaleId, cashReceived, changeGiven,
buyerTypes? } }`. Entregar: `POST /taquilla/willcall/lookup` y `/willcall/fulfill`. Corte:
`GET /taquilla/session/summary?sessionId=` y `POST /taquilla/session/end`.

**Puerta**: pestañas Escanear · En vivo · Buscar. Elige evento (`GET /taquilla/events`), cámara a pantalla completa,
modo Entrada/Salida, `POST /access/scan { qrPayload, eventId, mode, channel: "MOBILE" }` → pantalla verde «Pase» con
titular y lugar, o roja con el motivo; vibra distinto. En vivo: `GET /access/events/:id/live`. Buscar:
`GET /access/events/:id/lookup?q=` y `POST /access/events/:id/manual-admit`.

## Archivos

Android (`android/app/src/main/java/mx/boletera/mobile`): `data/Perfil.kt`, `data/SessionStore.kt`,
`ui/Temas.kt`, `ui/AuthScreens.kt`, `ui/PerfilEquipo.kt`, `MainActivity.kt` (raíz que elige interfaz),
`ui/admin/*`, `ui/promotor/*`, `ui/taquilla/*`, `ui/puerta/*` con sus `data/*Api.kt`.

iOS (`ios/`): proyecto SwiftUI generado con XcodeGen (`project.yml`), mismo reparto por carpetas.
