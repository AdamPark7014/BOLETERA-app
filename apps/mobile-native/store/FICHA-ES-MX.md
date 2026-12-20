# Ficha de tienda de Black Ticket (es-MX)

Todo lo de aquí sale de lo que la app **de verdad hace hoy** (código de `apps/mobile-native`, 20-12-2026). Si entra o sale
un permiso o un SDK, se rehacen las tablas de privacidad (compuerta 5 del skill). Textos listos para copiar en
`ficha-es-MX.json` (los lee `scripts/asc_ficha.py`). Sin datos personales ni contraseñas: la cuenta de revisión y el
contacto de Adam viven en `C:\dev\secrets\boletera-store\` (nunca en el repo, que es público).

## 1. Textos

| Campo | Apple (App Store Connect) | Google Play | Valor |
|---|---|---|---|
| Nombre | Nombre (≤ 30) | Título (≤ 30) | `Black Ticket` |
| Subtítulo | Subtítulo (≤ 30) | — | `Boletos con QR que abre` (23) |
| Descripción corta | Texto promocional (≤ 170) | Descripción breve (≤ 80) | Apple: ver `ficha-es-MX.json` (141). Play: `Boletos de eventos con QR que abre en la puerta, aunque no haya señal.` (70) |
| Descripción larga | Descripción (≤ 4000) | Descripción completa (≤ 4000) | `ficha-es-MX.json` → `es-MX.descripcion` (≈ 1,500) |
| Palabras clave | Palabras clave (≤ 100) | — | `boletos,eventos,conciertos,entradas,QR,taquilla,teatro,festival,cartelera,abonos,reventa,puerta` (95) |
| Categoría | Entretenimiento (principal), Estilo de vida (secundaria) | Eventos | |
| Idioma | Español (México) | Español (Latinoamérica) `es-419` | |
| Novedades de la primera versión | no se pueden poner | `Primera versión de Black Ticket: compra de boletos, cartera con QR que funciona sin señal y puerta.` (≤ 500) | |
| Derechos | `2026 Black Ticket` | — | |

Reglas de texto: ni «Android», «Google Play» ni «emulador» en nada de Apple (2.3.10); nada de «solo empleados» ni «no hay
registro abierto» (3.2); sin precios, cifras ni promesas que la app no cumpla.

## 2. URLs (compuerta 6: abren con `200` y sin login)

| Para | URL | Estado 20-12-2026 |
|---|---|---|
| Privacidad | `https://<web>/privacidad` | **Bloqueada:** 401 (entorno de pruebas con contraseña) y el texto es BORRADOR con `[X]` y `[soporte@dominio.mx]` |
| Términos | `https://<web>/terminos` | **Bloqueada:** igual |
| Soporte (Apple, «URL de soporte») | `https://<web>/ayuda` | **Bloqueada:** 401 |
| Eliminar cuenta (Play, URL pública) | hoy no hay página pública | **Falta:** crear `/ayuda/eliminar-cuenta` (pasos en la app + correo) |
| Marketing (opcional) | `https://<web>/` | 401 |

`<web>` = `WEB_BASE_URL` de `produccion.env` (hoy `boletos.blackticketapp.com`).

## 3. Cuenta de revisión y notas para el revisor

La cuenta demo es de **producción**, con correo y contraseña (entrar con contraseña, **no** con código al correo: el
revisor no tiene ese correo). Debe tener: un evento con mapa de asientos, un boleto comprado (para ver el QR) y el rol de
comprador. Las credenciales van en los campos de «Información de inicio de sesión» (Apple) y «Acceso a la app» (Google),
y se guardan en `C:\dev\secrets\boletera-store\cuenta-revision.txt`. Una segunda cuenta de **puerta** y otra de
**taquilla** se pueden dar para que vean los otros perfiles (opcional).

Notas para el revisor (Apple ≤ 4,000 caracteres; Google en «Instrucciones de acceso»). Texto base, sin credenciales:

```
Black Ticket sells tickets to live events (concerts, theater, sports). / Black Ticket vende boletos para eventos en vivo.

HOW TO REVIEW / CÓMO REVISAR
1. Sign in with the demo account in the credentials fields (email + password). Sign in with Apple / Google / email code also work, but the demo account uses password. / Entra con la cuenta de prueba (correo y contraseña).
2. Home > pick an event > choose seats on the venue map > Pay. Card payment opens the bank's secure page; tickets are real-world event admission, so there is no In-App Purchase (guideline 3.1.3(e)). / El pago con tarjeta abre la página segura del banco; son boletos de eventos en vivo, por eso no hay compra dentro de la app.
3. Tickets tab > open a ticket: the QR changes every 15 seconds and is generated on the phone, so it works in airplane mode. / Pestaña Boletos > abre un boleto: el QR cambia cada 15 segundos y se genera en el teléfono, funciona en modo avión.
4. Profile > Delete account: two-step deletion inside the app (guideline 5.1.1(v)). / Perfil > Eliminar cuenta: en dos pasos, dentro de la app.
5. Gate and box-office roles (camera scanner, ticket sales) appear only for staff accounts; the optional staff demo accounts are listed in the credentials notes. / Los perfiles de puerta y taquilla son para el equipo del evento.

Permissions: camera only (to read the ticket QR at the gate). No location, no tracking, no ads, no push notifications in this version.
Contact: see the review contact fields.
```

## 4. Clasificación de edad

- **Apple:** el cuestionario sale en **4+**: sin violencia, sin contenido sexual, sin apuestas, sin alcohol/drogas, sin
  contenido generado por usuarios, sin chat, sin acceso web libre (la página del banco abre en un navegador de sistema solo
  para pagar). Si la plataforma vende eventos «+18», eso es un dato del evento, no contenido de la app.
- **Google (IARC):** todo «No»; resultado esperado «Todos / PEGI 3». Público objetivo: **18 años o más** (decisión
  recomendada para no entrar a políticas de niños; Adam confirma).

## 5. Etiquetas de privacidad de Apple (App Privacy), a mano en App Store Connect

Se declaran con la sesión de Adam (la API no las expone). Tienen que coincidir con `Resources/PrivacyInfo.xcprivacy`.

| Tipo de dato | Recopila | Vinculado a la persona | Rastreo | Finalidad |
|---|---|---|---|---|
| Información de contacto → Nombre | Sí | Sí | No | Funcionalidad de la app |
| Información de contacto → Correo electrónico | Sí | Sí | No | Funcionalidad de la app |
| Información de contacto → Número de teléfono | Sí (opcional) | Sí | No | Funcionalidad de la app |
| Compras → Historial de compras | Sí | Sí | No | Funcionalidad de la app |
| Identificadores → ID de usuario | Sí | Sí | No | Funcionalidad de la app |

No se recopila: ubicación, fotos, contactos, información financiera (la tarjeta se escribe en la página del banco, no en la
app), diagnósticos ni datos de uso (no hay SDK de análisis ni de fallos). La cámara se procesa en el teléfono y no sale.
**Pendiente menor (iOS):** el manifiesto trae 4 tipos; falta `NSPrivacyCollectedDataTypeUserID` para igualar la etiqueta.

## 6. Seguridad de los datos de Google Play

| Categoría → dato | Se recopila | Se comparte | Obligatorio | Finalidad |
|---|---|---|---|---|
| Información personal → Nombre | Sí | No | Sí | Funcionalidad de la app, administración de la cuenta |
| Información personal → Correo electrónico | Sí | No | Sí | Funcionalidad de la app, administración de la cuenta, comunicaciones del desarrollador |
| Información personal → Número de teléfono | Sí | No | No | Funcionalidad de la app |
| Información personal → ID de usuario | Sí | No | Sí | Funcionalidad de la app, administración de la cuenta |
| Información financiera → Historial de compras | Sí | No | Sí | Funcionalidad de la app |

- Datos cifrados en tránsito: **Sí** (HTTPS). Se puede pedir que se borren: **Sí** (dentro de la app, en dos pasos, y por la
  URL pública de eliminar cuenta).
- El procesador de pagos (banco) y el proveedor de correo tratan datos por encargo del desarrollador: no cuenta como «compartir».
- No se recopila: ubicación, fotos/videos, contactos, mensajes, actividad en la app, ID de publicidad, fallos ni
  diagnósticos. **ID de publicidad: «No»** (el manifiesto fusionado no trae `AD_ID`; el flujo lo verifica).
- Permiso de cámara: se usa en el teléfono para leer el QR y no se envía a ningún servidor.

## 7. Declaraciones de «Contenido de la app» en Play Console (a mano, la primera vez)

Acceso a la app (cuenta de revisión + pasos), Anuncios (No), Clasificación de contenido (IARC), Público objetivo (18+),
Seguridad de los datos (tabla 6), ID de publicidad (No), Aplicaciones de gobierno (No), Funciones financieras (ninguna),
Salud (No), Eliminar cuenta (URL pública). Sin servicios en primer plano de ubicación ni permisos especiales.

## 8. Antes de enviar (lista de bloqueo)

- [ ] URLs de la tabla 2 con 200 sin login y sin borrador legal (aviso de privacidad y términos revisados por legal).
- [ ] Correo y WhatsApp de soporte reales en `produccion.env` (hoy vacío; el valor de prueba `soporte@dominio.mx` se rechaza).
- [ ] Cuenta de revisión creada en producción, probada hoy y cargada con `subir-secretos-revision.ps1`.
- [ ] Capturas de la versión nueva (ver `CAPTURAS.md`), miradas una por una.
- [ ] `usesCleartextTraffic` y los filtros `localhost`/`10.0.2.2` fuera del manifiesto de release (aviso del flujo).
- [ ] Cliente de Google OAuth de Android para producción (SHA-1 de Play App Signing) y el proyecto de Google Cloud fuera de «Prueba»,
      o `GOOGLE_WEB_CLIENT_ID` vacío (la app oculta el botón).
