# Black Ticket para Windows

Dos programas con el mismo código: **Taquilla** y **Administración** (`src/perfiles.js`). Cada uno abre su sitio publicado,
así que las mejoras de la web llegan sin reinstalar. El programa solo se actualiza cuando cambia lo que hay en esta carpeta.

Vive fuera del workspace de pnpm, con su propio `package-lock.json`: no toca el lock ni las versiones de las webs.

- `npm ci && npx install-electron`: instala y baja Electron.
- `npm test`: reglas, recibo e impresora. `npm run test:ventana`: abre el programa contra un sitio de mentira local.
- `npm run taquilla`: abre el sitio publicado. Con `BT_URL=http://localhost:3002/` abre la taquilla local.

## Instaladores

`npm run armar:taquilla` y `npm run armar:administracion` dejan el `.exe` en `salida/<perfil>`. No firman ni publican.

- `empaque/fondos.cjs` dibuja las ventanas con Edge en cada escala de Windows; `empaque/instalador.nsh` las usa para instalar
  y desinstalar. Los textos de esas ventanas son parte de la imagen: se cambian en `fondos.cjs`.
- `empaque/escenas/` trae la foto y el video de cada paso. El video es AVI con MJPEG porque el instalador es de 32 bits y ahí
  Windows no abre MP4. Si no puede reproducirse, queda la foto. Los MP4 de `src/pantallas/` son los del programa.
- Se instala por usuario, sin pedir administrador. Al desinstalar se quedan los datos de `%APPDATA%\Black Ticket …`,
  porque ahí viven las ventas sin internet que aún no suben.
- Actualizaciones: apagadas. `BT_VERSIONES=<dirección>` al armar las enciende. `BT_VERSION=0.1.1` arma otra versión para
  probarlas. Junto al `.exe` hay que servir `latest.yml` y el `.blockmap`.
- El logo es siempre dorado e igual en los dos programas; se distinguen por el nombre.

## Pantallas

`src/ventana.js` apila tres vistas: la barra, el sitio y una capa (`src/pantallas/capa.html`) para preparar la caja y los
avisos. El sitio nunca ve las funciones de esa capa.

`src/acceso.js` viste la página de contraseña del sitio de prueba: solo estilos, no lee ni manda lo que se escribe.

## Impresión

La taquilla web escribe el recibo en `window.__boleteraPort` (`apps/taquilla/lib/thermal.ts`). `src/preload.js` pone ahí la
impresora elegida; `src/recibo.js` pasa el texto a la página 858 y `src/impresora.js` manda los bytes a la cola de Windows.
Si cambia ese nombre o `buildDrawerKick` en la web, hay que cambiarlo aquí también.

El cajón: la web solo manda el pulso cuando entró efectivo (`apps/taquilla/lib/cajon.ts`). El programa puede quitarlo.

## Contraseñas

La del sitio y la de la cuenta se escriben dentro de la ventana. No hay ninguna en el código ni en el instalador.
