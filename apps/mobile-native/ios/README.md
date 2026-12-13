# Black Ticket para iPhone (SwiftUI)

App nativa de iPhone con **un solo acceso** y una interfaz distinta por perfil. Es el gemelo de la app de Android
(`../android`, Kotlin y Compose) y sigue el mismo contrato: `../APP-PERFILES.md`. Sin paquetes de terceros: SwiftUI,
CryptoKit, CoreImage, VisionKit, AVFoundation, Swift Charts y Security (Llavero).

> **Estado (13-12-2026): la base compilaba y sus 646 pruebas pasaban en Actions** (run 49101423226, commit `f8c9b9e`), pero se
> escribió **sin Mac**: nadie la ha visto en un simulador ni en un iPhone. Falta la revisión a ojo del capataz (matriz de
> iPhone y iPad) y probar la cámara real. **Lo de la sección «Paridad con Android del 13-12-2026» (Google y Apple, borrar la
> cuenta, puerta sin señal con claves, ronda 3 de diseño) se escribió después y todavía NO ha pasado por Actions**: el
> primer run del flujo iOS decide si compila. Léelo todo antes de confiar en ella.

## Perfiles

El rol de la cuenta (`GET /auth/me`) elige la interfaz; el perfil permite cambiar entre las que ese rol alcanza.
La tabla es la misma de Android (`Session/Perfil.swift` y `data/Perfil.kt`) y está probada en `PerfilTests`.

| Perfil    | Pestañas                          | Quién la abre                                                           | Piel (colores de `ui/Temas.kt`)          |
| --------- | --------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------- |
| Comprador | Inicio, Buscar, Boletos, Perfil   | CUSTOMER y cualquier rol desconocido                                    | Negro con dorado `#C4A882` (acento)      |
| Admin     | Hoy, Eventos, Órdenes, Perfil     | SUPER_ADMIN, ADMIN, FINANCE, MARKETING, SUPPORT, AUDITOR, VENUE_MANAGER | Claro `#F6F3EE`, tinta negra             |
| Promotor  | Ventas, Entradas, Perfil          | PROMOTER                                                                | Claro con verde `#1E7A55`                |
| Taquilla  | Vender, Entregar, Corte, Perfil   | TAQUILLA, TAQUILLA_SUPERVISOR, TAQUILLA_ADMIN                           | Oscuro con ámbar `#F2B54A`               |
| Puerta    | Escanear, En vivo, Buscar, Perfil | SCANNER                                                                 | Azul noche `#0B0F14` con verde `#4ADE80` |

Sin cuenta no hay acceso: no hay modo invitado. Un 401 de cualquier llamada cierra la sesión (los boletos guardados de
la misma cuenta se conservan; un cierre voluntario sí los borra).

## Estructura

```
ios/
  project.yml                 XcodeGen: la ÚNICA definición del proyecto (BlackTicket.xcodeproj no se versiona)
  Resources/                  Info.plist (a mano), PrivacyInfo.xcprivacy, Assets.xcassets, Fonts/ (Archivo)
  scripts/                    elegir-simulador.py, resumen-pruebas.py (los usa el flujo de GitHub)
  BlackTicket/
    App/                      BlackTicketApp (@main), RootView (sesión, perfil, enlaces boletera://espera/<token>)
    Session/                  SessionStore, Perfil, Registro (validación), Llavero (Keychain)
    Crypto/                   RotatingTicketCode (HMAC-SHA256 del QR rotativo)
    Data/                     ApiClient, ApiError, JSON tolerante, Formato, modelos y lógica por perfil; SocialAuth y
                              GoogleOAuth (entrar con Apple/Google), EliminarCuenta (baja), LimpiezaLocal (qué se borra)
    UI/Comun/                 Temas (pieles), Escala y Tipografía (letra Archivo, 7 tamaños), ComponentesBT (barra, botón,
                              campo, fila, hojas), Apariencia (claro/oscuro), Enlaces (legal y soporte), Perfil del equipo,
                              Retroalimentacion (sonido y vibración con interruptor), Adaptable (clases de ancho y letra
                              grande), EliminarCuentaHoja, AvisoUnicoHoja
    UI/Auth/                  Entrar, Crear cuenta (2 pasos), ¿Olvidaste tu contraseña?, botones de Apple y Google
    UI/Comprador/             Inicio, Buscar, Evento, Fila virtual, Checkout, Boletos, QR, Transferir, Reventa
    UI/Admin/  UI/Promotor/  UI/Taquilla/  UI/Puerta/
  BlackTicketTests/           25 archivos de XCTest (las de la ronda 2 son `*Ronda2Tests`, las de la 3 `*Ronda3Tests`;
                              `SocialAuthTests`, `EliminarCuentaTests`, `LimpiezaLocalTests`, `AdaptableTests`,
                              `PuertaClavesTests` son de la paridad). Eran 646 pruebas antes; el número nuevo lo da Actions
  BlackTicket/BlackTicket.entitlements   permiso «Iniciar sesión con Apple» (solo ese)
```

## Cómo compilarla sin Mac

1. En GitHub: **Actions → «iOS · compilar y probar (simulador, sin firmar)» → Run workflow**. Solo corre a mano.
2. El flujo (macOS 15): elige el Xcode estable con el SDK más nuevo, instala XcodeGen, genera el proyecto, compila para
   simulador y corre `BlackTicketTests`. **No firma, no sube nada, no usa secretos y no guarda artefactos.**
3. El resultado sale en el resumen del trabajo y en anotaciones (`Swift 1…10`) con los errores de Swift, sin abrir el log.
4. Entradas opcionales: `api_base_url` y `web_base_url` (vacías = `http://localhost:4001/api/v1` y `http://localhost:3000`).

Con un Mac: `brew install xcodegen && cd apps/mobile-native/ios && xcodegen generate && open BlackTicket.xcodeproj`.
Para otro servidor: `xcodebuild … API_BASE_URL=https://api.ejemplo.mx/api/v1 WEB_BASE_URL=https://ejemplo.mx`. En un iPhone
real `localhost` no sirve: hay que poner la IP del equipo o el dominio.

## Reglas que ya cumple (y dónde se prueba)

- **QR rotativo igual que el servidor** (`Crypto/RotatingTicketCode.swift`): ventana de 15 s, HMAC-SHA256 con la clave del
  boleto en hexadecimal, mensaje `v2:<ticketId>:<eventId>:<ventana>`, 32 caracteres hex. Se genera en el teléfono
  (CoreImage, corrección L, sin interpolación) y funciona sin señal. `RotatingTicketCodeTests` usa los **mismos vectores
  que Android**, generados por `packages/crypto`.
- **Secretos**: el token, la cuenta y las claves de firma de los boletos viven en el **Llavero** (`AfterFirstUnlockThisDeviceOnly`).
  En `UserDefaults` solo hay preferencias sin secreto (perfil elegido, último evento, intento de cobro con su UUID).
- **Taquilla**: letra de 17 pt o más, botones de 64 pt o más, `clientSaleId` UUID que se conserva al reintentar la misma
  venta (no duplica el cobro), PIN de gerente que nunca se guarda.
- **Puerta**: VisionKit (`DataScannerViewController`) con respaldo de AVFoundation; verde «PASE» solo con `success: true`
  del servidor; rojo con el motivo; hápticos distintos; antirrebote del mismo QR; canal de venta `MOBILE`.
- **Comprador**: cartelera, ficha, fila virtual, reto antibots (prueba de trabajo SHA-256), apartado, pago, transferencia,
  reenvío y reventa; el total siempre sale del servidor.
- Hojas con `presentationDetents` en vez de alertas centradas; estados de carga, vacío, error y sin señal; íconos SF
  Symbols a color por módulo; títulos en tipografía del sistema condensada (sin descargar fuentes).

## Ronda 2 del capataz (13-12-2026): lo que se llevó de Android

Gemelo de `dbc8057` (Android), con patrones de Apple: `NavigationStack`, hojas con `presentationDetents`,
`.refreshable`, `.searchable`, `ShareLink`, `.sensoryFeedback`, `ViewThatFits`, `horizontalSizeClass` (iPad con dos
paneles) y Dynamic Type.

- **Letra**: Archivo (las mismas fuentes de Android). Los TTF de Android comparten el nombre PostScript «Archivo-SemiBold»,
  así que `Resources/Fonts` trae **copias con nombre propio** (`Archivo-Regular`, `-Medium`, `-SemiBold`, `-Bold`,
  `ArchivoCondensed-SemiBold/-Bold/-ExtraBold`), registradas en `UIAppFonts`. Una prueba abre las siete con `UIFont(name:)`.
  Archivo no trae ▲ ▼ ✓: iOS los toma del sistema solo.
- **Escala** (`Escala.swift`): 7 tamaños (48, 28, 24, 20, 16, 14, 12) que crecen con Dynamic Type; espacios 4/8/16/24/32/48;
  alturas de 56 en campos, botones y filas.
- **Componentes únicos**: `TopBarBT`, `BotonBT`, `CampoBT`, `FilaBT`/`GrupoBT`, `CasillaBT`, `ChipBT`, esqueletos, `hojaConfirmacion`.
- **Arranque**: pantalla negra con la B dorada (`LaunchB`).
- **Entrar y Crear cuenta**: error por campo, celular 3-3-4 con +52, términos y privacidad como enlaces, error del servidor en franja.
- **Perfil** de los 5 perfiles: iniciales del nombre, cifras, Mi cuenta, Apariencia (Automático/Claro/Oscuro; el admin tiene
  piel oscura), Ayuda, Legal, «Eliminar mi cuenta» en 2 pasos, Cerrar sesión con confirmación y versión.
- **Comprador**: ficha con barra de compra fija y zonas por nivel; QR que cabe en horizontal; pestañas doradas; Buscar con
  populares y filtros; Boletos por evento y «Tu boleto de hoy»; «¿Compraste sin cuenta?»; un solo formateador de precios
  (`Formato.precio`); «Quitar anuncio» en Mis ventas; esqueletos, error con Reintentar y sin señal.
- **Admin y promotor**: «vs. ayer» a la misma hora y días por calendario de México; un solo cálculo de porcentaje; cada cifra
  abre su lista; Órdenes con «Últimas órdenes» y filtros; reembolso solo para ADMIN, SUPER_ADMIN y FINANCE; detalle de evento
  con semáforo con texto; promotor con estado vacío, CSV con `ShareLink` y selector «1 de N».
- **Taquilla**: «Retomaste el turno de …», iPad y horizontal, barra de cobro anclada, zonas por nivel con buscador,
  «+ cargo + IVA», atajos $0/$500/$1,000, cortesía, descuento y retiro con PIN (el PIN nunca se guarda).
- **Puerta**: validación **sin señal** (manifiesto, validación local, cola persistente en archivo, sincronización por lotes),
  marco con línea animada, rechazo que no se cierra solo, historial de 20, Entrada/Salida junto al pulgar, sonido y vibración
  con interruptor, y modo de pruebas sin cámara (`demo:pase|rechazo|aviso|sinred`, solo en `#if DEBUG`).

Falta (con su motivo): verificar el celular por código (no hay API); `SOPORTE_EMAIL` y `SOPORTE_WHATSAPP` en `project.yml`
son de prueba; búsqueda con IA apagada (la puerta de IA da 401); `session/start` no manda `cashierId` (Android sí);
`MarcoConBarra` (Promotor, Puerta y Taquilla) no tiene riel lateral en horizontal.

## Paridad con Android del 13-12-2026 (`aa8bafa` y `deb9ab6`)

Escrito sin Mac y **sin compilar**. Gemelo de la ronda 3 de diseño y de lo de Google, borrar cuenta y puerta sin señal.

**Entrar con Apple y con Google** (Entrar y Crear cuenta; `Data/SocialAuth.swift`, `Data/GoogleOAuth.swift`,
`UI/Auth/ProveedoresSociales.swift` y `BotonesSociales.swift`):

- Orden: `POST auth/social/nonce` → proveedor con ese nonce → `POST auth/apple` o `auth/google` con `{ idToken, nonce }`. Si
  el servidor dice que el nonce o el token ya no sirven (`NONCE_*`, `ID_TOKEN_REUSED`…), se repite todo **una sola vez**.
- **Apple**: `ASAuthorizationController` con el botón oficial (`ASAuthorizationAppleIDButton`); `request.nonce` es el sha256
  en hexadecimal y al servidor va el nonce original. El nombre solo lo manda Apple la primera vez.
- **Google sin SDK**: `ASWebAuthenticationSession` con OAuth 2 y PKCE (S256); el nonce va en la solicitud, el código se
  canjea en `https://oauth2.googleapis.com/token` (cliente de iOS: sin secreto).
- El botón de un proveedor **se esconde** si falta su cliente (Google) o si el API contesta 503 «no configurado». Apple va
  arriba, con la G oficial de cuatro colores en el de Google. Cancelar no muestra error; el doble toque no abre dos hojas.
- Si el servidor liga el proveedor a una cuenta sin correo verificado le quita la contraseña (`passwordRemoved`): se avisa
  una vez con una hoja (`AvisoUnico`).
- Ningún token ni nonce se imprime (`description` de `PruebaSocial` los oculta).

| Ajuste                  | Dónde                                    | Valor                                                                                     |
| ----------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------- |
| `GOOGLE_IOS_CLIENT_ID`  | `project.yml` → `Info.plist`             | `266157888588-2gm3tljl1jkv1v5skqngeh1ccmkg1lej.apps.googleusercontent.com` (público)       |
| `GOOGLE_IOS_ESQUEMA`    | `project.yml` → `CFBundleURLTypes`       | el mismo al revés: `com.googleusercontent.apps.266157888588-2gm3tljl1jkv1v5skqngeh1ccmkg1lej` |
| Iniciar sesión con Apple | `BlackTicket.entitlements`              | `com.apple.developer.applesignin = Default`                                               |
| Equipo de Apple         | solo aquí (NO está en `project.yml`)     | `AHNW9K8745`; el App ID `mx.boletera.mobile` ya tiene «Sign in with Apple» activo         |

Xcode no sabe invertir un texto, por eso son dos ajustes que deben corresponder; `SocialAuthTests` lo comprueba contra el
`Info.plist` compilado. Vacíos = el botón de Google no sale. **`DEVELOPMENT_TEAM` se queda vacío** en `project.yml` para
que la compilación sin firma de GitHub no se rompa: el equipo se pone al firmar desde el flujo de publicación.

**Lo que tiene que estar en el servidor** (si no, los botones se esconden o dan error): `GOOGLE_CLIENT_IDS` del API debe
incluir el cliente de iOS de arriba y `APPLE_AUDIENCES` debe incluir `mx.boletera.mobile`.

**Eliminar mi cuenta** (`Data/EliminarCuenta.swift`, `UI/Comun/EliminarCuentaHoja.swift`; sustituye al correo a soporte):

- `DELETE /auth/me` con la contraseña, o con Apple o Google (la hoja pide una prueba **nueva** cada vez; los tokens de la
  primera llamada ya se gastaron). La cuenta que entró con Google o Apple pide confirmar con ese proveedor y puede escoger
  «Usar mi contraseña» si la tiene.
- `409 FUTURE_TICKETS`: se enseñan los boletos de eventos que aún no pasan («Vas a perder tus boletos») y, si acepta, se manda
  otra vez con `?confirmar=true`. `SOLE_ADMIN`, `ACTIVE_RESALE`, `PENDING_PAYOUT` y `TRY_AGAIN` se dicen con sus palabras.
- Un **403 no cierra la sesión** (contraseña o token equivocados, o superadministrador protegido): solo un 401 lo hace.
  Sin proveedor disponible (`SOCIAL_LOGIN_NOT_CONFIGURED`, `NO_REAUTH_METHOD`) queda «Escribir a soporte» con el correo prellenado.
- Con el 200 se borra TODO lo de la persona en el teléfono (`Data/LimpiezaLocal.swift`): boletos y claves del Llavero, listas y
  claves de la puerta, turno de caja, búsquedas, PDF y CSV generados; **no** la apariencia, el sonido ni la terminal de cobro. La
  app vuelve a Entrar con «Tu cuenta se eliminó.». La lógica (`FlujoBaja`) se prueba sin pantallas.

**Puerta sin señal con claves** (`Data/PuertaSinRed.swift` y `PuertaApi.swift`): la lista se pide con `limit=2000&keys=1` y trae
la clave de firma de cada boleto, así que sin señal **sí** se verifica el QR rotativo. Las claves son secretos: viven en
archivos de `Application Support/puerta-sinred/<cuenta>/<función>` fuera de las copias de seguridad, con protección
`completeFileProtectionUntilFirstUserAuthentication`, nunca en `UserDefaults`; se borran al vencer, al cerrar sesión, al cambiar
de función y al eliminar la cuenta (`BorradoPuerta`; se barren al abrir la app y al volver a primer plano). Una lista que
llegó sin claves se avisa y se trabaja solo con señal.

**Ronda 3 de diseño** (gemela de `aa8bafa`; todo lo que decide el ancho está en `UI/Comun/Adaptable.swift` y se prueba en
`AdaptableTests`):

- Comprador adaptable por **ancho** y no por orientación: menos de 600 pt una columna con barra abajo; desde 600 pt riel a la
  izquierda, rejilla de 2 o 3 columnas y contenido centrado con tope (`CompradorRaizView`, `CompradorMedidas.swift`).
- Letra grande (Dynamic Type): Mi boleto reparte Transferir, Vender y PDF en 1, 2 o 3 renglones; botones, filas y tarjetas
  crecen en vez de cortar el texto.
- Ficha del evento con zonas por nivel; Perfil del comprador con cifras; Admin con dos paneles y chips de filtro activos;
  dinero honesto en Admin y Promotor (`AdminNotaDinero`); acento dorado más vivo `#C4A882`; una sola familia de
  letra en las cifras; error con ícono en campos y casillas.
- Entrar y Crear cuenta: columna de hasta 640 pt y, apaisado, marca a un lado y formulario al otro.

**Todavía no igual a Android**: el chip activo de Buscar no se puede quitar con una x (`quitarChip`); Admin no ofrece «Entrar de
nuevo» en el 401 porque `SessionStore` cierra la sesión solo; los estados simulados de depuración de Admin no se portaron;
las etiquetas de riesgo de Admin conservan el vocabulario de iOS.

## Rutas del API que usa

Controladores en `apps/api/src/modules/<módulo>/`. Líneas leídas el 13-12-2026.

| Zona      | Rutas                                                                                                                                                                       | Dónde se leyó                                                                           |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Acceso    | `POST auth/login`, `POST auth/register`, `GET auth/me`, `POST auth/forgot-password`                                                                                         | `auth/auth.controller.ts:38,44,60,85`; `auth.service.ts:82,121,150,370`                 |
|           | `POST auth/social/nonce`, `POST auth/google`, `POST auth/apple`, `DELETE auth/me` (`?confirmar=true`)                                                                        | `auth/social-auth.service.ts`, `auth/account-deletion.service.ts`                       |
| Comprador | `GET discovery/events`, `discovery/events/{slug}`, `discovery/artists/{slug}`                                                                                               | `discovery.controller.ts:93,117-152`                                                    |
|           | `GET waiting-room/{id}`, unirse y estado de la fila                                                                                                                         | `inventory/waiting-room.controller.ts:37-70`                                            |
|           | `POST inventory/holds` (428 = reto), `holds/best-available`, `inventory/challenge/solve`                                                                                    | `inventory/inventory.controller.ts:124-154,257-355`                                     |
|           | `POST pricing/calculate-cart`                                                                                                                                               | `pricing/pricing.controller.ts:108-148`                                                 |
|           | `GET payments/config`, `GET payments/msi`                                                                                                                                   | `payment/payment.controller.ts:133-143`                                                 |
|           | `POST orders`, `GET orders/mine`, `orders/mine/wallet`, `orders/{id}/wallet`, `orders/{id}/status`                                                                          | `orders/orders.controller.ts:41-76,106-114`                                             |
|           | `waitlist/*` (apuntarse y reclamar el lugar)                                                                                                                                | `waitlist/waitlist.controller.ts:13-60`                                                 |
|           | `tickets/transfer/*`, `resale/*`                                                                                                                                            | `ticket-transfer/ticket-transfer.controller.ts`, `resale/resale.controller.ts`          |
| Admin     | `GET metrics/executive`, `metrics/events/sales-pace`                                                                                                                        | `metrics/metrics.controller.ts:59-78`; `metrics.service.ts:75-289`                      |
|           | `GET admin/events`, `admin/orders`, `admin/orders/{id}`                                                                                                                     | `admin/admin.controller.ts:51-73,135-139`; `admin.service.ts:131-137,327-504`           |
| Promotor  | `GET promoter/events`, `…/{id}/summary`, `…/{id}/sales.csv`                                                                                                                 | `promoter-portal/promoter-portal.controller.ts:31-57`; `.service.ts:83-298`             |
| Taquilla  | `taquilla/terminal/init-org`, `session/start`, `events`, `checkout`, `session/summary`, `session/end`, `willcall/lookup`, `willcall/fulfill`; `POST pricing/calculate-cart` | `taquilla-pos/taquilla-pos.controller.ts:85-145,191-206,290-307`; `.service.ts:20-1037` |
| Puerta    | `POST access/scan`, `GET access/events/{id}/live`, `…/lookup`, `POST …/manual-admit`; `GET taquilla/events`; lista sin señal con `limit=2000&keys=1`                         | `access/access.controller.ts:18-120`; `access.service.ts:94-770`                        |

## Diferencias con el API y con Android (para que nadie se sorprenda)

Son hallazgos de leer los controladores; **no se cambió ningún código del API**.

- **Roles que entran pero reciben 403**: `TAQUILLA_ADMIN` (la clase de `taquilla-pos` no lo permite), `VENUE_MANAGER` y
  `TAQUILLA_SUPERVISOR`/`TAQUILLA_ADMIN` en `access/*` (solo SCANNER, TAQUILLA, ADMIN, SUPER_ADMIN), `SUPPORT` en métricas y
  FINANCE/MARKETING/AUDITOR en `admin/events` y `admin/orders`. La app solo elige pantallas; el 403 se muestra como
  «Tu cuenta no tiene permiso para esto.» Decidir: o el API agrega esos roles, o el contrato los quita.
- **Admin**: `APP-PERFILES.md` pide Eventos = `promoter/events` y Órdenes = `willcall/lookup` (así lo hace Android); iOS
  usa `admin/events` y `admin/orders`, que son los de administración. `admin.controller.ts:51-55` no reenvía los
  filtros de la consulta a `listOrders`, así que la app también filtra en el teléfono.
- **Canal de venta**: Android mandaba `APP`, que el servidor no conoce (`access.service.ts:858-889` lo manda a `WEB`). iOS manda `MOBILE`.
- **Reventa**: el servidor responde `payment.redirectUrl` (no `paymentAction.redirectUrl`); iOS lo lee bien, Android no.
- **Transferir un boleto recibido** da 401 en el servidor (usa `UnauthorizedException`) y eso cerraría la sesión; la app
  desactiva «Transferir» en boletos que no son de las órdenes de la cuenta. La transferencia no es inmediata: quien
  recibe la acepta con una liga web.
- `orders/mine/wallet` no trae `orderPublicId` ni `ticketType`: la app hace una segunda llamada a `orders/mine`.
- Una orden sin cuenta se consulta con `?accessToken=`, no con `Bearer`; el pago se confirma con `GET orders/{id}/status`.

## Qué NO se pudo comprobar

- Nada se ha visto en pantalla: la base compilaba y pasaban las 646 pruebas en Actions, pero no hay capturas de simulador, y
  lo de la paridad del 13-12 no ha compilado.
- Entrar con Apple y con Google contra el servidor real (hoja de Apple, ventana de Google, `GOOGLE_CLIENT_IDS` y
  `APPLE_AUDIENCES` del API) y borrar una cuenta real: solo se probó la lógica con respuestas inventadas.
- La cámara real: VisionKit, el respaldo de AVFoundation, linterna y permisos. Tampoco hápticos ni brillo máximo.
- Que el QR rotativo lo acepte el escáner real (los vectores de firma coinciden con los de Android y con `packages/crypto`).
- La interfaz a ojo: espaciados, colores en claro/oscuro, Dynamic Type, iPhone SE y Pro Max, VoiceOver.
- El API real con cada rol (solo se leyeron los controladores).
- El pago real: el banco abre dentro de la app con `SFSafariViewController` y se confirma consultando la orden.

## Riesgos de compilación que se conocen

- Modo de lenguaje **Swift 5** (`SWIFT_VERSION: '5.0'`), sin concurrencia estricta. Con Xcode 16 `View` ya es `@MainActor`;
  con Xcode 15 no, por eso las vistas que guardan un modelo `@MainActor` en `@State` están anotadas `@MainActor`.
- Estructuras de SwiftUI con `@State private var` o `@Environment … private` y el inicializador sintetizado: es lo normal en
  SwiftUI, pero si Xcode lo rechaza en alguna vista, hay que escribirle su `init` a mano.
- APIs de iOS 17 usadas a propósito: `@Observable`, `onChange(of:) { old, new in }`, `navigationDestination(item:)`,
  `ContentUnavailableView`. Nada de iOS 18.
- VisionKit: las firmas de `DataScannerViewController` se escribieron de memoria del SDK de iOS 17.
- Literales de diccionarios anidados de tipos mixtos (`[String: Any]`) en las cuotas y cuerpos de Taquilla: pueden dar
  «expression too complex» o ambigüedad.
- Si compilan con Xcode 26: `Text + Text` está deprecado (solo avisos).
- `AppIcon` está vacío (sin imagen): compila con aviso; falta el ícono para tienda.
- De la paridad del 13-12 (sin compilar): `ASAuthorizationAppleIDButton(type:style:)` envuelto en `UIViewRepresentable`; los
  protocolos de `AuthenticationServices` (`ASAuthorizationControllerDelegate`, `ASWebAuthenticationPresentationContextProviding`)
  sobre clases `@MainActor`; `GoogleG.imageset` con un SVG vectorial; `CODE_SIGN_ENTITLEMENTS` en una compilación sin firma y el
  `excludes: '**/*.entitlements'`; el esquema `$(GOOGLE_IOS_ESQUEMA)` en `CFBundleURLTypes`; `FlujoBaja` (`@Observable` con
  `private(set)`); `Data.WritingOptions.completeFileProtectionUntilFirstUserAuthentication`; `.toolbar(.hidden, for: .tabBar)`,
  `AnyLayout`, `.scrollPosition(id:)`, `.coordinateSpace(.named)` y `ViewThatFits` de la ronda 3; el primer cuadro de las
  pantallas medidas con `GeometryReader` asume 390×844; archivos con terminadores de línea mezclados (CRLF y LF).

## Pendiente antes de publicar

- Ícono (render 3D del logo, 1024 sin transparencia) y capturas de tienda, mostrados a Adam antes.
- Firma: equipo de Apple `AHNW9K8745` y App ID `mx.boletera.mobile` (con «Sign in with Apple»). Se pone al firmar desde el
  flujo de publicación; el permiso ya está en `BlackTicket.entitlements`.
- Revisión a ojo con el capataz de diseño (matriz de iPhone) y prueba con cada rol contra el API real.
- Flujo de publicación desde GitHub Actions con las llaves de Apple como secretos (modelo:
  `ARTA-app/docs/store/PUBLICAR-DESDE-GITHUB.md`). Este repositorio **no** publica nada todavía.
- Decidir los roles que hoy dan 403 (ver arriba). Falta en Promotor el botón de compartir la liga pública del evento (Android lo tiene).
