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

| Rol                                  | Interfaz al entrar | Puede cambiar a                                                                      |
| ------------------------------------ | ------------------ | ------------------------------------------------------------------------------------ |
| CUSTOMER, ARTIST, AFFILIATE          | Comprador          | —                                                                                    |
| SUPER_ADMIN, ADMIN                   | Admin              | Taquilla, Puerta, Comprador                                                          |
| VENUE_MANAGER                        | Admin              | Taquilla                                                                             |
| FINANCE, MARKETING, SUPPORT, AUDITOR | Admin              | —                                                                                    |
| PROMOTER                             | Promotor           | Comprador                                                                            |
| TAQUILLA                             | Taquilla           | Puerta (el API `access` solo deja escanear a SCANNER, TAQUILLA, ADMIN y SUPER_ADMIN) |
| TAQUILLA_SUPERVISOR, TAQUILLA_ADMIN  | Taquilla           | —                                                                                    |
| SCANNER                              | Puerta             | —                                                                                    |

- La app solo elige pantallas: el API autoriza cada llamada. Un 403 se muestra como «Tu cuenta no tiene permiso
  para esto», nunca como error técnico. Un 401 cierra la sesión y vuelve a Entrar.
- Pieles (colores exactos en Android `ui/Temas.kt`): comprador oscuro de cine con dorado `#A68A6B`; admin claro
  `#F6F3EE` con negro y dorado; promotor claro verde `#1E7A55` / `#0F3D2B`; taquilla oscura ámbar `#F2B54A` con
  letra ≥ 16 y botones ≥ 64 dp; puerta azul noche `#0B0F14` con verde `#15803D` / rojo `#B91C1C` a pantalla.
- Letra: Archivo en las dos formas, como la web: títulos en Archivo condensado y texto en Archivo a ancho normal
  (400, 500, 600 y 700, sacados de la fuente variable de la web con `fontTools.varLib.instancer`; sin descargas).
  Íconos de pestaña a color por módulo, nunca grises.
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

## Componentes comunes (`ui/comun/`)

Los usan los cinco perfiles para verse y sentirse igual. Todos toman sus colores de `LocalPiel`, así sirven
en las cinco pieles. No pongas números sueltos: usa `Esp`, `Radio`, `Alto` y `Tipo` (`ui/comun/Escala.kt`).

**Escala.** Espaciado en múltiplos de 8 (`Esp.Mini` 4 solo para pegar una ayuda a su campo, `S` 8, `M` 16, `L` 24,
`XL` 32, `XXL` 48). Margen lateral de toda pantalla de contenido: `Esp.Margen` (16 dp); formularios de acceso:
`Esp.MargenForma` (24 dp). Esquinas: campo y botón 14 dp, chip 20, tarjeta 20, hoja 28. Alturas: campo, botón
y fila 56 dp; toque mínimo 48 dp. Tipo, siete tamaños y ninguno más: `Display` 48, `Titulo` 28, `Grande` 24,
`Subtitulo` 20, `Cuerpo` 16, `Secundario` 14, `Etiqueta` 12. Cifras con `.tnum()`. Material ya los usa
(bodyLarge = Cuerpo, bodyMedium = Secundario…), así que un `Text` sin estilo sale en Cuerpo.

**Barras del sistema e insets.** La app dibuja de borde a borde (`enableEdgeToEdge` en `MainActivity`).
`TemaDePerfil` pinta el fondo de la ventana con la piel y pone los íconos de la barra de estado y de navegación
claros u oscuros según el fondo. Qué usar en cada pantalla (`ui/comun/Insets.kt`):

- Dentro de un `Scaffold` (admin, promotor, taquilla, comprador): `Modifier.padding(pad).consumeWindowInsets(pad)`
  y, si hay campos de texto, `.soloTeclado()` al final.
- A pantalla completa sin Scaffold (formularios, cámara, hojas): `Modifier.barrasDelSistema()` en la raíz o
  `Modifier.barrasYTeclado()` si hay campos.
- `tecladoVisible()` dice si el teclado está abierto, para compactar encabezados.

**TopBarBT(titulo, subtitulo?, onAtras?, compacto?, margen?, acciones?)**: el único encabezado. Flecha de 48 dp
(solo si hay `onAtras`), título en Archivo condensado de 28 sp pegado al margen, subtítulo de 14 sp. El trazo de la
flecha cae en el margen. No pone el margen de la barra de estado. `compacto = true` lo deja en un renglón de 48 dp.

**CampoBT(valor, onCambio, etiqueta, error?, ayuda?, teclado, acciones, secreto, transformacion, enfoque,
alPerderEnfoque)**: campo de 56 dp, esquina 14 dp, sin parche en la etiqueta (flotante dentro del campo; con
`relleno = false`, etiqueta fija arriba). Al enfocar se trae a la vista con su texto (`bringIntoView`). Ponlo en una
columna con `verticalScroll` y `imePadding`. Valida en `alPerderEnfoque`. Para celular: `soloDigitosCelular`,
`TransformacionCelular` (3-3-4) y `formatearCelular`.

**BotonBT(texto, onClick, estilo = Primario | Secundario | Texto, cargando, habilitado, peligro, icono)**: 56 dp, esquina
14 dp. No lo apagues para decir «falta algo»: déjalo activo y marca el campo con un mensaje al tocarlo.

**FilaBT / GrupoBT / DatosFila**: fila de 56 dp (72 con subtítulo) con ícono en círculo de tinta, valor a la derecha,
chevron y divisor que empieza en el texto. `GrupoBT(titulo, filas)` las pone en una tarjeta y quita el divisor de la
última. Sin `onClick` la fila solo informa. `marcada = true` pone una palomita a la derecha (la interfaz abierta, la
opción elegida) en lugar del chevron, sin gastar ancho como un texto «Abierta».

**CasillaBT**: casilla con la fila completa como zona táctil; admite un `AnnotatedString` con enlaces.
**ConfirmacionBT / EleccionBT**: hojas inferiores (el diálogo estándar: nada de AlertDialog al centro). Al
elegir, confirmar o cancelar, la hoja se oculta y quita su propia ventana (si no, queda una ventana transparente con
foco que se traga el primer toque y pinta la barra de estado como diálogo); quien la llama solo actualiza su estado
(`onElegir`/`onConfirmar`/`onCancelar`, y `onCerrar` además en `EleccionBT`).
**AvatarBT / inicialesDe**: círculo con las iniciales del NOMBRE (el correo solo si no hay nombre).
**Enlaces** (`Legal`, `abrirEnNavegador`, `escribirCorreo`, `abrirWhatsApp`): términos y privacidad salen de
`WEB_BASE_URL` + `/terminos` y `/privacidad`.

## Perfil (`PerfilEquipoScreen`)

Lo comparten los cinco perfiles. Título «Perfil» (`conTitulo = false` si la pantalla ya pone el suyo), encabezado a la
izquierda (avatar con iniciales del nombre, nombre a 24 sp, correo; el equipo ve además su rol en español y la
organización, el comprador no), hasta tres `cifras` que llena cada perfil, «Cambiar de interfaz», `gruposExtra` propios
del perfil, Mi cuenta (celular y Apariencia), Ayuda, Legal, «Cerrar sesión» con confirmación y la versión al pie.

- Ayuda: «Escribir a soporte» (correo) y, si hay `-PSOPORTE_WHATSAPP`, «Escribir por WhatsApp». Se configuran en
  `BuildConfig.SOPORTE_EMAIL` y `BuildConfig.SOPORTE_WHATSAPP` (propiedades de Gradle); el correo por omisión es un
  marcador (`soporte@dominio.mx`) hasta que Adam dé el real.
- Eliminar mi cuenta (lo exigen Apple 5.1.1(v) y Google Play): dos pasos (explicación y escribir ELIMINAR).
  **Pendiente del API:** no existe un endpoint de baja (no hay `DELETE` en `modules/auth` ni en usuarios). Hoy el
  segundo paso abre un correo ya escrito a soporte. Cuando exista `DELETE /auth/me`, solo cambia `eliminarCuenta`
  en `PerfilEquipo.kt` y se cierra la sesión al contestar 200.

## Apariencia: Automática, Clara y Oscura

Selector en Perfil, guardado en preferencias (`ui/comun/Apariencia.kt`, archivo `boletera_preferencias`). Solo
cambia algo en las pieles que traen las dos variantes. Hoy solo el **Admin**: claro `#F6F3EE` y oscuro `#121210` con
tinta clara `#F2EEE6`, acento dorado (`Pieles.AdminOscuro`). Comprador, promotor, taquilla y puerta se quedan
fijas por diseño (cine oscuro, verde claro, ámbar de ventanilla, azul noche de la puerta); en su Perfil la fila
dice «Siempre oscura» o «Siempre clara». Las pantallas del Admin no deben usar colores fijos: todo sale de
`LocalPiel` para que la variante oscura funcione.

## Arranque e ícono

`core-splashscreen`: fondo negro `#000000` y la «B» del logo en dorado, como vector (`drawable/ic_splash_b.xml`),
sin círculo. `postSplashScreenTheme` es `Theme.Boletera` (negro), así que no hay salto gris. El ícono de la app
(`mipmap/ic_launcher`) lo elige Adam aparte y no se tocó.

## Pendientes de acceso

- «Continuar con Google / Apple»: decisión de Adam. La pared de login se queda (la app necesita cuenta).
- Verificar el celular con un código (paso 3 de la maqueta): hoy solo se valida el formato.
- Cambiar contraseña desde Perfil: hoy solo existe «¿Olvidaste tu contraseña?» en Entrar.
