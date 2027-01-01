# Arte del evento: contrato `artwork` (v1)

Para quien pinta imágenes de eventos: web (tienda y panel), Android, iOS, correos y PDF. Lo genera el API solo al crear
o editar un evento (y al crear un artista). Código: `apps/api/src/modules/event-art`. Aditivo: `image` y `bannerImage`
siguen existiendo y siguen funcionando; `artwork` es lo nuevo y mejor.

## 1. Qué es, en cinco líneas

1. Cada evento (y artista) puede traer `artwork`: **siete recortes ya hechos**, uno por tipo de pantalla, con el punto focal
   calculado (la cara nunca queda cortada) y el título ya compuesto cuando hace falta.
2. Cada recorte existe en **AVIF, WebP y JPG** y en varios anchos (1x, 2x, 3x) por URL.
3. Trae **de dónde salió la imagen** y el **crédito** que hay que mostrar si la licencia lo exige.
4. Trae el **tema del evento** (`eventHue`, 0 a 359) y la paleta del arte.
5. Puede ser `null` (eventos viejos, o todavía generándose): cada pantalla usa su **respaldo** (sección 7).

## 2. Dónde llega

Todas las rutas son `<API>/api/v1/...`. «Corta» = `LiteArtwork`; «completa» = `PublicArtwork` (sección 3).

| Ruta | Dónde va `artwork` | Forma |
|---|---|---|
| `GET /discovery/events` | cada evento de la cartelera | corta |
| `GET /discovery/events/:slug` | `artwork` del evento; `artists[].artwork` | completa; corta en artistas |
| `GET /discovery/artists` | cada artista | corta |
| `GET /discovery/artists/:slug` | `artwork` del artista; cada `events[].artwork` | completa; corta en eventos |
| `POST /smart-search` | cada resultado y alternativa | corta |
| `GET /me/favorites` | `items[].event.artwork` | corta |
| `GET /orders/:publicId` | `event.artwork` | completa |
| `GET /orders/mine` | `[].event.artwork` (y `event.image`) | corta |
| `GET /orders/mine/wallet` y `GET /orders/:publicId/wallet` | `event.artwork` y `event.image` | corta |

No sale nunca: la clave de búsqueda, las imágenes que se encontraron y no se aplicaron, ni los datos de edición.

## 3. Forma

```ts
type ArtImageFiles = {
  name: string;            // 'card-titled'
  width: number; height: number;   // tamaño del archivo grande
  focal: { x: number; y: number }; // dónde cayó el punto focal DENTRO de esta imagen, 0 a 1
  jpg: string; webp: string; avif: string; // ruta lista, ancho completo
  widths: number[];        // anchos menores que se pueden pedir con ?w=
};
type ArtVariant = {
  ratio: '1:1' | '4:5' | '3:4' | '9:19.5' | '4:3' | '16:9' | '12:5';
  mode: 'recorte' | 'compuesto'; // compuesto = foto chica sobre su propio fondo; se pinta igual
  clean: ArtImageFiles;    // solo la imagen
  titled?: ArtImageFiles;  // con título, fecha y recinto ya compuestos (card, poster, phone y web)
};
type PublicArtwork = {
  version: 1;
  id: string;              // cambia en cada regeneración: la URL nunca sirve una imagen vieja
  updatedAt: string;
  eventHue: number;        // matiz del tema del evento (0-359); 38 = dorado de la marca si el arte no trae color
  source: {
    kind: 'promotor' | 'commons' | 'deezer' | 'itunes' | 'recinto' | 'tipografia';
    label: string;         // 'Foto con licencia abierta (Wikimedia Commons)'
    permission: 'abierta' | 'propia' | 'promotor-confirma' | 'ninguna'; // con qué permiso se usa (ver §11)
    author?: string; license?: string; licenseUrl?: string; pageUrl?: string;
    attributionRequired: boolean;
    credit: string;        // texto listo para mostrar; '' si no hace falta
  };
  focal: { x: number; y: number; face: Box | null; subject: Box | null; by: 'ia' | 'atencion' | 'promotor' | 'centro' };
  palette: { dominant: string; accent: string; hue: number; dark: string; light: string; text: string; colors: string[] };
  analysis: { subject: string; people: number; hasText: boolean; freeZone: 'top'|'bottom'|'left'|'right'|'none'; icon: ArtIcon; eventKind: string };
  variants: Record<'icon'|'card'|'poster'|'phone'|'tablet'|'web'|'banner', ArtVariant>;
  urlTemplate: string;     // '/media/art/{id}/{name}.{ext}?w={w}'
  aptaPortada?: boolean;        // sirve para la portada principal y los anuncios; sin la llave = sin marcar
  personaReconocible?: boolean; // se le reconoce la cara a alguien: no va en portada ni anuncios
};
type LiteArtwork = {       // lo mismo, sin source completa ni analysis
  version: 1; id: string; updatedAt: string; eventHue: number;
  kind: PublicArtwork['source']['kind']; credit: string;
  focal: { x: number; y: number };
  palette: { dominant: string; accent: string; dark: string; hue: number };
  icon: ArtIcon; hasText: boolean;
  variants: PublicArtwork['variants'];   // los mismos siete tamaños
  urlTemplate: string;
  aptaPortada?: boolean; personaReconocible?: boolean;   // igual que en la completa
};
// Box = { x, y, w, h } normalizado 0 a 1 sobre la FOTO ORIGINAL (no sobre los recortes).
// ArtIcon = 'mic'|'music'|'guitar'|'theater'|'laugh'|'ball'|'trophy'|'star'|'family'|'talk'|'ticket'
```

## 4. Los siete tamaños y qué pantalla usa cuál

| Variante | Proporción | Archivo grande | Anchos extra (`?w=`) | `titled` | La usan |
|---|---|---|---|---|---|
| `icon` | 1:1 | 768×768 | 128 · 256 · 384 | no | avatares de artista, listas, órdenes, carrito, miniaturas, notificaciones |
| `card` | 4:5 | 1080×1350 | 320 · 640 · 960 | sí | tarjetas de inicio, búsqueda, favoritos, «Esta semana» |
| `poster` | 3:4 | 1200×1600 | 360 · 720 · 1080 | sí | cartel de la ficha (web), boleto, cartera, PDF, correo |
| `phone` | 9:19.5 | 1170×2535 | 390 · 780 | sí | ficha del evento en la app (héroe a pantalla completa), compartir historia |
| `tablet` | 4:3 | 1600×1200 | 512 · 1024 | no | ficha en tablet |
| `web` | 16:9 | 1920×1080; hasta 3200×1800 si la foto da | 640 · 1280 · 1920 · 2560 | sí | héroe de la ficha y del inicio en escritorio, vista previa al compartir |
| `banner` | 12:5 | 2400×1000 | 960 · 1920 | no | franjas (inicio, categoría, panel) |

**`clean` o `titled`.** Si la pantalla ya escribe el título y la fecha (pie de tarjeta, h1 de la ficha, lista), usa
`clean`. Si la imagen va sola (boleto, cartera, PDF, correo, compartir, notificación), usa `titled` para que nunca falte
el nombre del evento. Si `titled` no existe, usa `clean`. Un cartel que subió el promotor con fecha y lugar impresos
(`source.kind = 'promotor'` con `analysis.hasText`) no trae `titled`: ya es su propio cartel.

**`kind = 'tipografia'`.** No había foto de nadie en internet ni subida: es el fondo de la marca con el ícono del
género y el título. Se pinta como cualquier otra imagen; no lleva crédito.

## 5. URLs, formatos y anchos

- `jpg`, `webp` y `avif` son rutas relativas a la **base de la API** (la que ya incluye `/api/v1`). Web: el `next.config`
  reescribe `/media/art/:path*` hacia la API y se usa la ruta tal cual. Apps: `API_BASE_URL + ruta`.
- Otro ancho: `<ruta>?w=<ancho>`. Solo valen los anchos de `widths` de esa imagen y el `width` grande (sin `?w=`); cualquier
  otro da 404. Las respuestas llevan `Cache-Control: immutable` de un año; `artwork.id` cambia al regenerar.
- `srcset` = `widths` + el grande. 1x/2x/3x: escoge el menor ancho que cubra `ancho en pantalla × densidad`.
- Web: `<picture>` con `avif`, `webp` y `jpg` como último recurso. Android: WebP. iOS: JPG o WebP (iOS 14 o más).

```html
<picture>
  <source type="image/avif" srcset="/media/art/ID/card-clean.avif?w=320 320w, /media/art/ID/card-clean.avif?w=640 640w, /media/art/ID/card-clean.avif 1080w" sizes="(min-width:1100px) 280px, 46vw">
  <source type="image/webp" srcset="… mismos anchos en .webp …" sizes="…">
  <img src="/media/art/ID/card-clean.jpg?w=640" alt="Daniel Boaventura · En Casa Tour" width="1080" height="1350"
       loading="lazy" decoding="async" style="object-fit:cover; object-position:54% 36%">
</picture>
```

## 6. Punto focal

- Úsalo siempre que el hueco no tenga exactamente la proporción de la variante (p. ej. un `card` 4:5 dentro de un
  cuadrado): `object-fit: cover; object-position: <focal.x*100>% <focal.y*100>%` con el `focal` **de esa imagen**
  (`variants.card.clean.focal`), no el global. Android: `Alignment` fraccionario; iOS: `contentsRect`/anclaje por fracción.
- `focal` global (`artwork.focal`) y sus cajas `face`/`subject` están en coordenadas de la **foto original**: sirven para
  el editor del panel, no para recortar los siete tamaños (esos ya vienen recortados).
- Nunca estires, nunca `object-fit: fill`, nunca recortes tú un `phone` para otra cosa: pide la variante correcta.
- `focal.by`: `ia` (la IA vio la cara), `atencion` (algoritmo propio, sin IA), `promotor` (lo movió el promotor en el
  panel), `centro` (sin información).

## 7. Respaldo cuando `artwork` es `null`

1. Si hay `image`/`bannerImage` (eventos viejos), úsalos como hasta hoy.
2. Si no hay nada: fondo oscuro con degradado del tema (`eventHue`, o 38 si no llega), ícono de la categoría y el título
   escrito por la pantalla. Nunca una foto estirada, una cara cortada ni letras cortadas.
3. `eventHue` también llega dentro de `artwork`; sin `artwork` usa 38 (o el matiz que ya definió la pantalla).

## 8. Crédito (obligatorio cuando existe)

Si `source.credit` no es vacío, se muestra en la **ficha del evento** (web y app) pegado al héroe o debajo de él, en
letra de al menos 12 px, con enlace a `source.pageUrl` si existe. También en la página compartida y en el PDF del
boleto si usan la foto. En listas y tarjetas no hace falta. Es obligatorio por la licencia (CC BY, CC BY-SA); quitarlo
rompe la licencia de la foto.

## 9. Tema del evento (`eventHue`)

Entero 0 a 359. Es el matiz del color más vivo del arte; si el arte es oscuro, el del color con tinte que más pesa; si no
tiene ninguno, 38 (el dorado de la marca). Alimenta `--ev-h` de la web y su equivalente en las apps.

## 10. Ejemplos reales (Daniel Boaventura · En Casa Tour, sáb 27 feb 2027, 21:00)

Detalle del evento (`GET /discovery/events/:slug`), recortado a dos de los siete tamaños:

```json
{
  "version": 1,
  "id": "tura0000000000-mxwwaljy",
  "updatedAt": "2026-12-21T06:29:47.038Z",
  "eventHue": 38,
  "source": {
    "kind": "commons",
    "label": "Foto con licencia abierta (Wikimedia Commons)",
    "permission": "abierta",
    "author": "Naty Tôrres",
    "license": "CC BY 2.0",
    "licenseUrl": "https://creativecommons.org/licenses/by/2.0",
    "pageUrl": "https://commons.wikimedia.org/wiki/File:Daniel_Boaventura.jpg",
    "attributionRequired": true,
    "credit": "Foto: Naty Tôrres · CC BY 2.0"
  },
  "focal": {
    "x": 0.54,
    "y": 0.1,
    "face": {
      "x": 0.44,
      "y": 0.03,
      "w": 0.2,
      "h": 0.14
    },
    "subject": {
      "x": 0.24,
      "y": 0.02,
      "w": 0.52,
      "h": 0.94
    },
    "by": "ia"
  },
  "palette": {
    "dominant": "#020101",
    "accent": "#A68A6B",
    "hue": 38,
    "dark": "#020101",
    "light": "#3a3738",
    "text": "#ffffff",
    "colors": [
      "#020101",
      "#3a3738",
      "#283875",
      "#635a58",
      "#c89785"
    ]
  },
  "analysis": {
    "subject": "persona",
    "people": 2,
    "hasText": false,
    "freeZone": "left",
    "icon": "mic",
    "eventKind": "concierto"
  },
  "variants": {
    "card": {
      "ratio": "4:5",
      "mode": "recorte",
      "clean": {
        "name": "card-clean",
        "width": 1080,
        "height": 1350,
        "focal": {
          "x": 0.54,
          "y": 0.12
        },
        "jpg": "/media/art/tura0000000000-mxwwaljy/card-clean.jpg",
        "webp": "/media/art/tura0000000000-mxwwaljy/card-clean.webp",
        "avif": "/media/art/tura0000000000-mxwwaljy/card-clean.avif",
        "widths": [
          320,
          640,
          960
        ]
      },
      "titled": {
        "name": "card-titled",
        "width": 1080,
        "height": 1350,
        "focal": {
          "x": 0.54,
          "y": 0.12
        },
        "jpg": "/media/art/tura0000000000-mxwwaljy/card-titled.jpg",
        "webp": "/media/art/tura0000000000-mxwwaljy/card-titled.webp",
        "avif": "/media/art/tura0000000000-mxwwaljy/card-titled.avif",
        "widths": [
          320,
          640,
          960
        ]
      }
    },
    "phone": {
      "ratio": "9:19.5",
      "mode": "recorte",
      "clean": {
        "name": "phone-clean",
        "width": 1170,
        "height": 2535,
        "focal": {
          "x": 0.5,
          "y": 0.1
        },
        "jpg": "/media/art/tura0000000000-mxwwaljy/phone-clean.jpg",
        "webp": "/media/art/tura0000000000-mxwwaljy/phone-clean.webp",
        "avif": "/media/art/tura0000000000-mxwwaljy/phone-clean.avif",
        "widths": [
          390,
          780
        ]
      },
      "titled": {
        "name": "phone-titled",
        "width": 1170,
        "height": 2535,
        "focal": {
          "x": 0.5,
          "y": 0.079
        },
        "jpg": "/media/art/tura0000000000-mxwwaljy/phone-titled.jpg",
        "webp": "/media/art/tura0000000000-mxwwaljy/phone-titled.webp",
        "avif": "/media/art/tura0000000000-mxwwaljy/phone-titled.avif",
        "widths": [
          390,
          780
        ]
      }
    },
    "...": "icon, poster, tablet, web y banner tienen la misma forma"
  },
  "urlTemplate": "/media/art/{id}/{name}.{ext}?w={w}"
}
```

En la cartelera (`GET /discovery/events`) llega la forma corta con los siete tamaños; solo cambia el contorno:

```json
{
  "version": 1,
  "id": "tura0000000000-mxwwaljy",
  "updatedAt": "2026-12-21T06:29:47.038Z",
  "eventHue": 38,
  "kind": "commons",
  "credit": "Foto: Naty Tôrres · CC BY 2.0",
  "focal": {
    "x": 0.54,
    "y": 0.1
  },
  "palette": {
    "dominant": "#020101",
    "accent": "#A68A6B",
    "dark": "#020101",
    "hue": 38
  },
  "icon": "mic",
  "hasText": false,
  "variants": {
    "icon": {
      "ratio": "1:1",
      "mode": "recorte",
      "clean": {
        "name": "icon-clean",
        "width": 768,
        "height": 768,
        "focal": {
          "x": 0.5,
          "y": 0.315
        },
        "jpg": "/media/art/tura0000000000-mxwwaljy/icon-clean.jpg",
        "webp": "/media/art/tura0000000000-mxwwaljy/icon-clean.webp",
        "avif": "/media/art/tura0000000000-mxwwaljy/icon-clean.avif",
        "widths": [
          128,
          256,
          384
        ]
      }
    },
    "...": "card, poster, phone, tablet, web y banner igual"
  },
  "urlTemplate": "/media/art/{id}/{name}.{ext}?w={w}"
}
```

Evento sin foto en internet (respaldo tipográfico, forma corta; `kind: "tipografia"`, sin crédito):

```json
{
  "version": 1,
  "id": "nada0000000000-mxww702d",
  "updatedAt": "2026-12-21T06:26:59.221Z",
  "eventHue": 247,
  "kind": "tipografia",
  "credit": "",
  "focal": {
    "x": 0.5,
    "y": 0.42
  },
  "palette": {
    "dominant": "#120e29",
    "accent": "#A68A6B",
    "dark": "#0c0b1c",
    "hue": 247
  },
  "icon": "music",
  "hasText": false,
  "variants": {
    "icon": {
      "ratio": "1:1",
      "mode": "recorte",
      "clean": {
        "name": "icon-clean",
        "width": 768,
        "height": 768,
        "jpg": "/media/art/nada0000000000-mxww702d/icon-clean.jpg",
        "webp": "/media/art/nada0000000000-mxww702d/icon-clean.webp",
        "avif": "/media/art/nada0000000000-mxww702d/icon-clean.avif",
        "widths": [
          128,
          256,
          384
        ]
      }
    },
    "...": "los otros seis igual"
  },
  "urlTemplate": "/media/art/{id}/{name}.{ext}?w={w}"
}
```

## 11. Lo que sigue pasando solo

- Al **crear** un evento (manual o con IA) y al **cambiar** título, categoría, recinto o fecha, el arte se genera en
  segundo plano, sin bloquear la respuesta. Un evento recién creado puede traer `artwork: null` unos segundos.
- Al crear un artista, o al renombrarlo, igual. Una imagen externa que el promotor pegó a mano (`image`) no se descarga
  ni se pisa sola.
- Prioridad de la imagen: lo que sube el promotor, luego foto con licencia abierta (Wikimedia Commons), luego perfil
  oficial (Deezer), luego portada de disco (Apple Music).
- **Una imagen sin permiso claro nunca se elige sola.** Solo la licencia abierta (Commons) se aplica sin preguntar, y
  solo si el nombre coincide exacto y no hay homónimos. Deezer y Apple Music se ofrecen en el panel marcadas
  `permission: 'sin-confirmar'`; para aplicarlas, el promotor confirma que tiene permiso
  (`apply { candidateId, confirmRights: true }`; sin eso responde 400 «Falta confirmar el permiso…»). El juego
  resultante queda con `source.permission = 'promotor-confirma'`. Lo que sube el promotor queda `'propia'`; el
  respaldo tipográfico `'ninguna'`. Un nombre que comparten varios artistas tampoco se aplica solo.
- **Entre varias fotos con licencia abierta elige la que mejor se va a ver**: resolución útil (lado menor frente a
  ~1200 px), nitidez, ruido y luz en el sujeto. Baja a lo más cuatro; la primera de la lista solo cede su lugar si otra
  la supera por un margen claro. La calificación queda en el panel (`source.quality`), no se publica.
- **Fotos de grupo** (obra, banda): la IA entrega la cabeza de cada persona (`focal.faces`, solo si hay dos o más de
  tamaño parecido). El texto nunca cae sobre una cabeza (ni la del protagonista ni las demás) y ninguna cabeza queda
  cortada por el borde. En el celular (9:19.5) se recorta a las personas principales a toda la altura en vez de
  encoger al grupo; en la web 16:9 con título a la izquierda la foto se corre a la derecha del texto y el fondo se
  prolonga hacia la izquierda.
- **Sin foto de nadie** (`source.kind = 'tipografia'`, `permission = 'ninguna'`): se dibuja un escenario con luz de
  escenario, profundidad y el color del género (latino, rock, jazz, electrónica, regional, pop, clásica, teatro,
  comedia, deporte, familiar, conferencia, cine), sin fotos ni letras. La semilla (id y título) hace que dos eventos
  del mismo género salgan distintos y que el mismo evento salga siempre igual. `eventHue` sigue el color del género.
- **Las variantes limpias (`clean`) nunca traen título pintado**: web y apps ponen su propio texto sobre ellas. Solo
  `card`, `poster`, `phone` y `web` tienen versión `titled` (el cartel con letras), y es aparte.
- **La foto no se retoca.** Solo si la cara está muy oscura (mediana < 0.16, no toda la imagen: un concierto debe verse
  oscuro) se sube la exposición hasta ×1.2 con el mismo factor en los tres canales, y se descarta si quema canales o
  cambia el tono de piel. `source.jpg` conserva siempre el original.

- **Cómo se ubican las cabezas**: a la IA se le manda la foto con una regla (bandas con 10…90 y cuadrícula cada 10 %) y
  se le pide medir cada cara contra ella; con regla el error típico bajó de ~0.07 a ~0.03 del ancho y las respuestas
  dejaron de variar entre corridas. Aun así los recortes de grupo guardan holgura (0.06 del ancho) y un corte de
  cabeza pesa más que la holgura.
- **Ícono de una persona que mira hacia un lado** (`focal.gaze`, solo `left` o `right`, siempre en coordenadas de la
  IMAGEN, no de la persona): se le deja aire hacia donde mira (lo que su cuerpo extiende de ese lado, micrófono, mano o
  instrumento, entre 0.9 y 1.5 cabezas), la cabeza entera y un margen de 12 % de la ventana del otro lado. La mirada
  solo vale si la IA la dijo dos veces y coinciden: la dirección y dónde cae la punta de la nariz (`noseX`) respecto
  al centro de la cabeza. Si se contradicen, la nariz no se ve o queda al centro, no hay mirada y el recorte se centra.
  En una foto de grupo el ícono busca la pareja más cerrada que no corte a otra cabeza (si no hay manera, todas
  completas).
- **Nada oscurece una cabeza**: el velo de arriba (para la marca) se acorta o no se pone si hay una cabeza cerca del
  borde, y los degradados de los bordes de la foto, cuando ésta no llena el cuadro (celular), se acortan en las
  columnas de la cabeza. En la web con la foto a la derecha el degradado del borde izquierdo es por fila: no pasa por
  una cabeza y en el cuerpo o el fondo llega a su largo completo.
- **Fotos de grupo en el celular y la tarjeta**: si alguien de afuera queda casi pegado al borde de la ventana (la caja
  de la IA se queda corta y asoma media cara), la ventana se acerca (hasta 0.8) hasta dejar aire de 0.03 del ancho.
- **El título grande es el del promotor.** El cartel `titled` escribe el título del evento tal como se capturó, partido
  en nombre (antes de « · », « - » o «:») y subtítulo (el resto). El artista ligado al evento solo sustituye al nombre
  si el título empieza con él (Daniel Boaventura · En Casa Tour); un partido o un evento con otro nombre no cambia su
  título por el del equipo o el artista de la foto.
- **Nunca banderas, escudos nacionales, escudos de clubes o ligas, sellos ni logotipos.** Los símbolos patrios tienen su
  propia ley en México y un archivo de dominio público no la quita; los escudos de equipos y ligas son marcas. La
  búsqueda en Commons los descarta por el título del archivo aunque Wikidata los dé como imagen principal del tema, y en
  deportes descarta los dibujos vectoriales (SVG). No se aplican solos ni se ofrecen.
- **Partido («A vs B», «A v. B», «A contra B»)** en el título del evento: no se busca foto de ninguno de los dos; el
  arte es el escenario de estadio con los dos nombres. «Buscar otra» con un nombre escrito por el promotor sí busca ese
  nombre (entonces vale la regla de permiso de siempre).
- **Cabeza pegada al borde de arriba de la foto** (`focal.face.y < 0.12 × focal.face.h`, p. ej. Alejandro Fernández):
  en `card`, `poster` y `phone` el recorte ya no puede subir más, así que se compone: la foto baja un poco sobre su fondo
  y queda aire sobre el cabello (el mismo margen que ya tenía el celular). En `tablet`, `web` y `banner`, la foto
  compuesta baja un 5 % del alto.
- **Consenso de varias lecturas de la IA.** Con hasta dos cabezas (un protagonista o una pareja) se hacen dos
  lecturas, y una tercera si se contradicen (otra cara principal, o una cabeza que una ve y la otra no). La cara
  principal se promedia solo si las lecturas difieren poco (centros a menos de media cara y tamaños parecidos); si
  difieren, vale la que tiene la mirada confirmada con la nariz. Otra cabeza se conserva solo si la ve la mayoría de
  las lecturas; la que ve una sola se descarta (la IA llegó a «ver» una cabeza en un arreglo de flores). La mirada
  solo se conserva si todas las lecturas del grupo ganador coinciden. Con tres o más cabezas se mantiene la unión de
  dos lecturas. Una caja de cara más ancha que alta (< 1.15× de ancho en píxeles) se alarga a 1.3× (cabeza completa,
  con barbilla).
- **«Misma fila» se mide en cabezas.** Dos cabezas son de un grupo si son de tamaño parecido y sus centros están a
  menos de 0.8 del alto de una cabeza (y nunca más de 0.16 del alto de la foto). Una cabeza a más de eso (un músico de
  fondo, un arreglo de flores) no vuelve de grupo un retrato.
- **Ícono con un protagonista: la cabeza ocupa entre 40 y 60 % del alto** (`ICON_HEAD_MIN` / `ICON_HEAD_MAX` en
  `art-crops.ts`). El tamaño de la ventana sale de la cabeza, no de la zona de cuidado ni del aire que pide la mirada
  (esos solo mueven la ventana). Si la foto no da (ventana ya del ancho de la foto, como el cartel de 750 px de
  Alejandro Fernández) queda la ventana más grande. Un grupo (cabezas en la misma fila) usa la pareja más cerrada con
  dos caras completas. Lo prueba `art-lecturas.spec.ts` con las lecturas reales de la IA de los 8 casos
  (`fixtures/lecturas-ia.json`, sin la foto): 19 corridas de Boaventura, antes y después, dan íconos equivalentes.
- **Fondo de la foto compuesta.** Si el retrato tiene un fondo liso se prolonga su color; si no (foto de escenario), el
  fondo es la propia foto difuminada y oscurecida, no un gris liso.
- **Datos del cartel en una columna angosta** (`web`, `tablet`, `banner`): fecha en un renglón, hora y recinto debajo; el
  recinto lleva la ciudad abreviada («CIUDAD DE MÉXICO» → «CDMX») y no se parte en tres líneas. Una mayúscula con
  acento en cualquier renglón del nombre («MÉXICO», «AMÉRICA») deja aire bajo el rótulo del tipo de evento.
- **Nunca se parte una palabra en el cartel.** El nombre baja de tamaño hasta que quepa la palabra más larga (aunque
  pase del mínimo recomendado), usa como máximo 4 renglones y, si ni al tamaño más chico cabe, se recorta **solo al final**
  con «…». Vale para los cuatro tamaños con texto (tarjeta, cartel, celular, web); `art-compose.spec.ts` lo prueba con una
  palabra larga, muchos nombres, 80 y 160 caracteres. El respaldo que dibuja la app cuando todavía no hay `artwork`
  (`CartelTipografico` en Android) es aparte: debe hacer lo mismo.
- **El título del cartel es el del promotor, siempre.** El nombre y el renglón de abajo salen solo del título del evento;
  un homónimo ofrecido y no aplicado vive únicamente en `offered`, nunca en el cartel. Lo prueba `art-copy.spec.ts`
  contra los 8 casos reales (`fixtures/lecturas-ia.json`, campo `evento`).
- **Eventos que ya existían** (sin `artwork`): `pnpm --filter api art:backfill` (desde `apps/api`: `pnpm art:backfill`).
  Sin opciones solo MIRA (`--dry-run`) y lista qué haría; con `--apply` genera uno por uno con pausa de 4 s (las
  fuentes abiertas limitan las peticiones). Opciones: `--org <id>`, `--limit <n>`, `--artists`, `--all-status`
  (por omisión se saltan eventos terminados o cancelados), `--pause-ms <ms>`. Respeta la imagen que el promotor puso
  por su cuenta. Se puede repetir sin riesgo: lo que ya tiene arte no se toca. **`--apply` se niega a correr contra
  cualquier base que no sea la local** (host distinto de localhost/127.0.0.1/::1); mirar sí se puede en cualquier base.
  No se ha corrido en producción.

## 12. Panel (con sesión de PROMOTER, ADMIN o SUPER_ADMIN)

Estas rutas devuelven el `artwork` guardado completo (con `offered` y `inputKey`), no el público.

| Ruta | Cuerpo | Respuesta |
|---|---|---|
| `GET /events/:id/artwork` | | `{ artwork }` (`null` si aún no hay) |
| `POST /events/:id/artwork/search` | `{ name? }` (sin nombre busca el del evento) | `{ candidates, notes }`; cada candidata: `{ id, kind, label, matchedName, confidence, previewUrl, width, height, author?, license?, credit, ambiguous?, permission: 'abierta' \| 'sin-confirmar' }` |
| `POST /events/:id/artwork/apply` | `{ candidateId, confirmRights? }` o `{ upload }` (`confirmRights: true` es obligatorio si la candidata es `sin-confirmar`) | `{ ok, artwork, notes }` |
| `PUT /events/:id/artwork/focal` | `{ x, y }` (0 a 1 sobre la foto original) | `{ ok, artwork, notes }` (rehace los siete tamaños con la misma imagen) |
| `POST /events/:id/artwork/rebuild` | | `{ ok, artwork, notes }` (vuelve a buscar e interpretar) |

- `upload` = `{ data: <base64>, mediaType: 'image/jpeg' | 'image/png' | 'image/webp' }`, hasta 8 MB. Si el cartel trae fecha
  y lugar impresos, no se le escribe encima.
- `candidates[].ambiguous = true`: varios artistas se llaman igual; mostrar la advertencia y no aplicar sin que el
  promotor lo elija. `previewUrl` es de un servicio externo (Deezer, Apple, Wikimedia): solo para la vista previa del panel.
- Las candidatas viven 30 minutos en memoria del servidor: `apply` con `candidateId` va después del `search`.
- Límite: 10 búsquedas, aplicaciones o rehacer por minuto y usuario; 20 cambios de punto focal.

## 13. Paridad

Web: lo lee la tienda (por la reescritura de `/media/art`) y el panel. API: hecho. Android: pendiente de leer `artwork`.
iOS: pendiente de leer `artwork`. La regla de qué imagen va en cada pantalla vive aquí y en el API; las apps no la recalculan.
