# Black Ticket en blackticketapp.com

Desde el 18-12-2026 es el despliegue fijo de Black Ticket (Adam): proyecto compose `blackticket`, contenedores
`bt-*`, imagen `blackticket:<commit>`. Los volúmenes de datos conservan su nombre de origen `blackticket-prueba_*` a
propósito, para no mover la base. Secretos en `C:\dev\secrets\boletera\servidor`. Carpetas, dirección y acceso del
servidor: infra privada (`C:\dev\.ai\conversaciones\black-ticket\infra-privada.md`).

## Origen

Pedido de Adam (16-12-2026): publicar Black Ticket como entorno de prueba, cerrado al público con contraseña, para que
empresarios compren boletos de prueba.

| Dirección                     | Qué es                     |
| ----------------------------- | -------------------------- |
| `boletos.blackticketapp.com`  | Tienda (web del comprador) |
| `admin.blackticketapp.com`    | Panel de administración    |
| `taquilla.blackticketapp.com` | Taquilla                   |
| `api.blackticketapp.com`      | API (para las apps)        |
| `blackticketapp.com`          | Redirige a `boletos.`      |

- **Dónde corre:** servidor propio, con compose aparte, su Postgres y su Redis (nada compartido con otros productos).
  Dirección y rutas: infra privada.
- **DNS:** Cloudflare, registros A sin proxy (`dns-cloudflare.sh`, por API).
- **Acceso:** el portero (`portero/server.mjs`) pide usuario y contraseña en `/_acceso` y deja una cookie para todo
  `*.blackticketapp.com`. Traefik le pregunta por cada petición (forwardAuth). Los navegadores llaman al API en su mismo
  origen (`/api/v1`), así que la cookie viaja sola y la cabecera `Authorization` sigue siendo del JWT.
- **Usuarios del portero:** `C:\dev\secrets\boletera\servidor\usuarios.txt` (líneas de `portero/crear-usuario.mjs`) y las
  contraseñas en claro en `accesos.txt` de esa carpeta. Dar de baja = borrar la línea y volver a subir el archivo; su
  sesión muere al instante.
- **Secretos:** `C:\dev\secrets\boletera\servidor\.env` (nunca en el repo).
- **Pagos:** `NODE_ENV=staging` y Banorte sin credenciales = modo demo, sin cargo. El cobro real se enciende cuando Adam
  elija pasarela y credenciales.
- **Desplegar:** `bash infra/servidor/desplegar.sh` desde la laptop. Construye una sola imagen (API, worker, web, admin,
  taquilla y portero) en la laptop y la sube comprimida: el disco del servidor no alcanza para builds de Next.

## Tienda «en grande» (apagada)

Se enciende con `TIENDA_GRANDE=1` y se apaga quitándola; se lee al pedir cada página, sin compilar de nuevo. Las
variables van en la copia local `C:\dev\secrets\boletera\servidor\.env`: `desplegar.sh` la copia encima de la del
servidor.

| Variable              | Qué hace                                                                                                                   |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `TIENDA_GRANDE`       | `1` = tienda en grande. Sin ella, la de siempre.                                                                           |
| `TIENDA_GRANDE_CLAVE` | Opcional: clave larga para verla en un solo teléfono, 14 días, con `/vista-nueva?clave=…`; `/vista-nueva?salir=1` regresa. |
| `TIENDA_PORTADA`      | Opcional: principios de los eventos que van en la foto grande, separados por coma.                                         |
| `TIENDA_CREDITOS`     | `/datos/tienda`: créditos de las fotos (`/creditos`). Sin ella, los que manda el API.                                      |

El contenedor `bt-web` monta la carpeta `tienda-datos` del despliegue en `/datos/tienda`, solo para leer. Los dos
archivos (`fotos.json` y `recintos/recintos.json`) se suben una vez, y cuando cambien las fotos; los comandos están en
la infra privada.

Después se agregan las variables a la copia local del `.env` y se publica como siempre, sin Docker en la laptop
(`AGENTS.md`): imagen de GitHub Actions, `--solo-api` (sube el compose y el `.env`) y `TIENDA=1 … --resto`, que pone la
tienda en esa misma versión. No hace falta subir las imágenes de `fotos-muestra` (pesan 1.7 GB): las que usa la tienda
ya van dentro de la imagen.
