# Publicar Black Ticket en tiendas, solo desde GitHub Actions

Regla de Adam (02-12-2026): las apps se compilan, se suben y se mandan a revisión **desde GitHub Actions con las
llaves como secretos del repo**. Nadie entra a App Store Connect ni a Play Console para eso, salvo para lo que la API
no puede (crear la app la primera vez, aceptar acuerdos, etiquetas de privacidad). Y **nada sale a revisión antes de
que el capataz de diseño dé 10/10** en la matriz completa (`--tipo movil`).

Modelo: `ARTA-app/docs/store/PUBLICAR-DESDE-GITHUB.md`. Guía general: `C:\dev\scripts\ai-os\PUBLICAR-DESDE-GITHUB.md`.
Estado de lo hecho y de lo que falta: `.ai/RELEVO.md` y `BITACORA.md` (entrada del 20-12-2026).

| App | Paquete / bundle | Cuenta |
|---|---|---|
| Android | `mx.boletera.mobile` | Cuenta de desarrollador de Play de Adam (la misma de NEXARA, de organización) |
| iOS | `mx.boletera.mobile` (App ID ya registrado con «Iniciar sesión con Apple») | Equipo Apple `AHNW9K8745` (el de NEXARA, ARTA, Ágora y Finanvoz) |

## Los tres flujos (todos `workflow_dispatch`, solo en `main`)

| Flujo | Archivo | Qué hace |
|---|---|---|
| Android · Google Play | `android-play.yml` | Pre-vuelo → compila el AAB de release (R8) → lo firma con la llave de subida → revisa firma y permisos → lo sube a Play con su `mapping.txt` |
| iOS · TestFlight | `ios-testflight.yml` | Pre-vuelo → revisa SDK, ícono sin alfa y privacidad → registra el perfil por API → archiva y firma → sube a TestFlight. Con `revision` y `confirmo_envio`, además manda a revisión |
| iOS · enviar a revisión | `ios-revision.yml` | Con un build ya en TestFlight: revisa que la ficha esté completa y, solo con `confirmo_envio` y sin `solo_verificar`, lo envía |

Reglas que traen los flujos:

- **`confirmo_envio`** es el «sí» de Adam por versión. Sin él, nada va a revisión (ni Play alpha/beta/producción
  fuera de borrador, ni Apple). El «sí» de una versión no vale para la siguiente.
- **Pre-vuelo** (`scripts/preflight.sh`, compuertas 6, 9 y 12 del skill): `produccion.env` sin marcadores ni
  `localhost`/`10.0.2.2`, la API responde `200` en `/health` **sin sesión**, y `/privacidad`, `/terminos` y `/ayuda`
  abren sin login y **sin ser borrador**. En modo estricto (envío a revisión) una falla corta el flujo.
- **Número de versión:** Android `versionCode` = número de ejecución del flujo (o el que se escriba, siempre mayor que el
  último subido); iOS `CFBundleVersion` = número de ejecución (o el escrito). No hay que editar archivos para subirlos.
- **Android firma con `jarsigner`** después de `bundleRelease`; `build.gradle.kts` no lleva configuración de firma, así
  que la llave de subida no toca el repo ni el proyecto. La llave de subida vive en `C:\dev\secrets\boletera-store\`.
  **No regenerar:** Play registra la del primer AAB.
- **iOS firma manual por línea de comandos** (`CODE_SIGN_STYLE=Manual`, perfil `Black Ticket App Store` creado por
  `scripts/asc_signing.py`): `project.yml` no se toca. Las direcciones de producción y el correo de soporte entran por
  `produccion.env` como variables de `xcodebuild`.

## Secretos del repo (ya cargados el 20-12-2026; nunca se imprimen)

| Secreto | Origen | Cargado por |
|---|---|---|
| `ANDROID_UPLOAD_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | `C:\dev\secrets\boletera-store\` | `scripts/subir-secretos-android.ps1` |
| `PLAY_SERVICE_ACCOUNT_JSON` | `%USERPROFILE%\.claves\play-publisher.json` | `scripts/subir-secretos-android.ps1` |
| `APP_STORE_CONNECT_KEY_ID`, `APP_STORE_CONNECT_ISSUER_ID`, `APP_STORE_CONNECT_PRIVATE_KEY` | `C:\dev\secrets\arta-ios\` (llave del equipo, rol Admin) | `scripts/subir-secretos-ios.ps1` |
| `DISTRIBUTION_CERT_CER_BASE64`, `CERTIFICATE_PRIVATE_KEY` | Certificado «Apple Distribution» del equipo (vence 2027-10-05) | `scripts/subir-secretos-ios.ps1` |
| `REVIEW_ACCOUNT_EMAIL`, `REVIEW_ACCOUNT_PASSWORD` | `C:\dev\secrets\boletera-store\cuenta-revision.txt` (aún no existe) | `scripts/subir-secretos-revision.ps1` |

La cuenta de revisión **no va nunca en el repo** (es público). Contacto de revisión (nombre, teléfono y correo de Adam):
`C:\dev\secrets\boletera-store\contacto-revision.txt`, tampoco en el repo.

## Orden de una salida (primera vez y siguientes)

1. **Antes de todo (una vez), lo de Adam** — ver «Lo que hace Adam» en la entrada del RELEVO: crear la app en App Store
   Connect y en Play Console, y abrir el dominio público (la web de pruebas pide contraseña).
2. **Capataz 10/10** en teléfono (11 anchos + horizontal, claro/oscuro, todos los idiomas del producto), Android e iOS.
3. **Ficha:** `FICHA-ES-MX.md` y `ficha-es-MX.json` (textos), `CAPTURAS.md` (capturas de la versión nueva, mirándolas).
   `python scripts/asc_ficha.py --aplicar` llena la ficha de App Store por API. Las etiquetas de privacidad de Apple
   y la Seguridad de los datos de Play se declaran a mano con las tablas de `FICHA-ES-MX.md`.
4. **Pruebas internas:**
   - **Android, primera vez de la app:** correr `Android · Google Play` con `subir` **apagado** (compila y firma sin tocar Play).
     Adam baja el artefacto `blackticket-<versión>-<código>` de esa corrida (zip con el `.aab` y el `mapping.txt`), crea la
     versión en Play Console > Pruebas > Prueba interna > Crear versión, sube el `.aab` y acepta «Play App Signing» (eso
     registra la llave de subida y desbloquea la API). **Desde la segunda versión** se corre con `subir` encendido y
     `canal=internal`.
   - **iOS:** `iOS · TestFlight` con `upload` encendido y `revision` apagado (no es revisión pública). Instalar en teléfono físico y hacer el humo de release (R8): entrar, comprar
   hasta el POST, ver el boleto sin señal, puerta con cámara, eliminar cuenta.
5. **Verificar la ficha de Apple sin enviar:** `iOS · enviar a revisión` con `solo_verificar` marcado (lista lo que falte).
6. **Envío, con el «sí» de Adam en el chat para esa versión:** `iOS · enviar a revisión` (o TestFlight con `revision`) con
   `confirmo_envio`; `Android · Google Play` con `canal=production`, `borrador` apagado y `confirmo_envio`. Para una app
   nueva conviene producción en etapas (10 % → 50 % → 100 %): `subir-play.py --porcentaje 10` (hoy el flujo manda 100 %;
   para etapas se sube como borrador y Adam lo lanza, o se agrega la entrada al flujo).
7. **Después:** `asc_enviar_revision.py` imprime el estado; Play, en Console o con `subir-play.py --ver`. Vigilar 24 a 72 h
   (fallos y ANR con el `mapping.txt` archivado como artefacto del flujo, 14 días).

## Si falla

- **Pre-vuelo rojo:** el mensaje dice qué URL o valor es. Mientras `blackticketapp.com` sea el entorno de pruebas con
  contraseña, todo da 401 y el modo estricto no deja enviar (a propósito).
- **Android «Package not found»:** la app no existe todavía en Play Console (la crea Adam).
- **Android «solo admite borrador»:** a la app le faltan pasos de «Configurar la app»; subir con `borrador` marcado.
- **iOS 403 `REQUIRED_AGREEMENTS_MISSING_OR_EXPIRED`:** Adam acepta el contrato en developer.apple.com/account.
- **iOS «No apps found»:** la app no existe en App Store Connect (la crea Adam).
- **iOS perfil sin `applesignin`:** activar «Sign in with Apple» en el App ID `mx.boletera.mobile` (ya está).
- **El build no queda `VALID` en 60 min:** correr `iOS · enviar a revisión` más tarde con ese build.
