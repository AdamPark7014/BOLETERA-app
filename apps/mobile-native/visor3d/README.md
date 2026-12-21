# Visor 3D de las apps (iPhone y Android)

El MISMO visor de la web (`packages/venue-3d`, React Three Fiber) empaquetado en una página (`index.html` + `visor3d.js` +
`visor3d.css`, sin red) que las dos apps abren en un WebView a pantalla completa. Los controles son nativos; la página solo dibuja.

| Qué | Dónde |
|---|---|
| Código de la página y del puente | `src/` (`main.tsx` es el puente `window.btVisor`; `tipos.ts` su vocabulario) |
| Visor compartido con la web | `packages/venue-3d/src/` |
| Se genera con | `pnpm run visor3d:movil` (copia el mismo `visor3d.js` a Android e iOS) |
| Se verifica con | `pnpm run visor3d:movil:check` (falla si lo versionado no es lo que saldría de generar ahora) |
| Pruebas sin navegador | `node --test apps/mobile-native/visor3d/pruebas/` |
| Pruebas en Chrome (SwiftShader) | `node apps/mobile-native/visor3d/pruebas/robustez.mjs` (contexto perdido, worker, letra) y `…/mandos.mjs` (mandos 1.2) |
| Presupuesto de dibujo (triángulos, llamadas, shaders, texturas) | `node apps/mobile-native/visor3d/pruebas/presupuesto.mjs` (cuenta las llamadas de WebGL por dentro; los fps son de software, solo para comparar) |
| Bundles que usan las apps | `android/app/src/main/assets/visor3d/` y `ios/Resources/Visor3D/` (iguales byte a byte) |

El puente habla en español y es el MISMO en las dos plataformas. La app manda **comandos** (`window.btVisor.…`, texto de JS) y la página
contesta con **eventos** (JSON de una línea): Android por `window.BtNativo.evento(texto)`, iPhone por
`window.webkit.messageHandlers.btNativo.postMessage(texto)`. `btVisor.version` y el evento `puente` dicen la versión (hoy `1.2.0`).

## Comandos de siempre (1.0 y 1.1)

| Comando | Qué hace |
|---|---|
| `cargarJson(texto)` / `cargar(datos)` | Dibuja el recinto (`seatMap`, `interactive`, `zonasPrecio`, tema, calidad, modo, capa, paleta, selección…) |
| `modo('orbit' \| 'seat', asientoId?)` | Vista general o «Desde tu asiento» (remonta el visor) |
| `resaltarZona(id \| null)` | Recolorea las demás zonas (vuelve a armar los datos; úsalo al abrir, no en cada paso) |
| `calidad('alta' \| 'media' \| 'baja')`, `tema('noche' \| 'marfil')`, `capa('off' \| 'price' \| 'view' \| 'occupancy')`, `paleta('oro' \| 'categorias')` | Ajustes |
| `seleccion([ids])`, `recentrar()`, `mirarAtras()` | Asientos elegidos, encuadre inicial, voltear en la vista desde el asiento |
| `vecinoDisponible(paso, desde?)`, `irAlVecino(paso)` | Asiento libre de al lado (−1 / +1) y salto a él; el evento `vecinos` dice si hay |

## Mandos nuevos (1.2, todos aditivos)

**Sin usarlos el visor se ve y se porta igual que en la 1.1** (la escena de noche trae los mismos números que antes estaban escritos en
la escena; hay una prueba que lo vigila). Se pueden llamar en cualquier orden después de `cargar`.

### 1. Encender una zona y apagar las demás

```js
btVisor.enfocarZona(id /* string | null */, atenuar /* 0–1, opcional, 0.78 */)  // → boolean
```

`id` es cualquier id de zona: id de la oferta, su `zone`, id o slug de la sección o su nombre (sin importar mayúsculas). Las butacas,
las gradas, el público y las pistas de pie que NO son de la zona se funden `atenuar` hacia el color de apagado de la escena (negro en
`noche`, papel en `papel`). `null` quita el enfoque. Devuelve `false` y emite `error` con `codigo: "zona"` (NO tira el 3D) si la zona
no existe. Es barato: no vuelve a armar los datos (a diferencia de `resaltarZona`).

### 2. Mover la cámara, suave

```js
btVisor.camara(destino, id, opciones)  // → boolean
//   destino: 'recinto' | 'zona' | 'asiento' | 'vista'
//   id:      id de zona (con 'zona'), id de asiento (con 'asiento' y 'vista'), null con 'recinto'
//   opciones (todas opcionales): { ms: 900, vista: 'oblicua' | 'cenital', subir: 0–0.4 }
```

- `recinto`: la vista general de siempre. `zona`: encuadra los asientos de la zona (`oblicua`: del lado del escenario a ~38°;
  `cenital`: desde arriba con el escenario hacia arriba del cuadro). `asiento`: ese asiento visto de fuera, a ~5 m. `vista`: la vista
  «Desde tu asiento» (la misma toma de «Sentarme»), con `vecinoDisponible` e `irAlVecino` funcionando (el salto al vecino es otro vuelo).
- `ms`: duración (900; 1200 hacia `vista`). `subir`: sube el motivo en el cuadro esa fracción del alto, para dejar sitio a la hoja de abajo.
- El vuelo sale del punto exacto donde esté la cámara (aunque la persona la haya movido con el dedo) y anima también el campo de visión.
- **Movimiento reducido**: con `movimientoReducido(true)`, o si el sistema lo pide (`prefers-reduced-motion`, que WKWebView sí respeta),
  la cámara salta (`ms: 0`) y el giro automático y las animaciones se apagan.
- Devuelve `false` y emite `error` (`zona` / `asiento` / `camara`, ninguno tira el 3D) si el destino no existe.
- `modo()` y `recentrar()` remontan el visor y cancelan la última orden de cámara.

Eventos (los dos salen siempre; `llego` también cuando salta; si una orden nueva reemplaza a la anterior, la llegada vieja no se avisa):

```json
{"tipo":"camara","fase":"inicio","destino":"zona","id":"<id>","ms":900}
{"tipo":"camara","fase":"llego","destino":"zona","id":"<id>","ojo":[x,y,z],"mira":[x,y,z],"fov":40}
```

### 3. Ocultar lo que cruza la vista (cancha)

```js
btVisor.ocultar({ mastil: true, marcador: true, aroCercano: true })
```

Solo en recintos con cancha (`stage.kind = "field"`). `mastil`: el poste que sube del marcador central; `marcador`: el marcador central
completo (cuatro pantallas, caja y aro de luz, con su poste); `aroCercano`: el aro (con su tablero y poste) del lado donde está la cámara,
que cambia solo cuando la cámara pasa de un lado a otro (sin parpadeo en medio campo). **Reemplaza** el estado anterior: lo que no se
nombra se muestra, y `ocultar({})` lo muestra todo. La luz de la cancha no cambia al ocultar.

### 4. Fondo, luz y materiales como valores (oscuro y claro)

```js
btVisor.escena('noche')   // la de siempre
btVisor.escena('papel')   // la clara: fondo marfil, luz de día con sombra suave, sin muro ni techo, tonos de zona tal cual
btVisor.escena({ base: 'papel', fondo: '#F7F6F3', luz: { sol: { intensidad: 2 } }, materiales: { ocupado: '#C4BEB1' } })
```

Valores (todos opcionales; lo que no se dice queda como `base`, `noche` si no hay `base`; un valor inválido se ignora):

| Grupo | Valores |
|---|---|
| `fondo` | `#RRGGBB` (sólido; no hay fondo transparente) |
| `niebla` | `{ color, cerca, lejos }` o `null` (sin niebla) |
| `luz` | `ambiente`, `ambienteAsiento` (0–10) · `sol { color, intensidad, sombra }` · `relleno { color, intensidad }` · `hemisferio { cielo, suelo, sueloAsiento, intensidad, intensidadAsiento }` · `focosDeSala` (bool) |
| `materiales` | `piso` (`#RRGGBB` o `null`) · `muro` (`#RRGGBB` o `null` = sin muro ni cinta LED) · `techo` (bool) · `ocupado` · `elegido` · `apagarHacia` (a dónde se funden las zonas no enfocadas) · `tonoZonas` (`sobrio` baja cada zona a un tono legible sobre negro, como siempre; `puro` respeta su color, para metales claros y oscuros) |
| `efectos` | `brillo`, `vineta`, `oclusion`, `tonoFilmico` (bool; el tono fílmico y la viñeta oscurecen el papel) |

`noche` y `papel` son los dos presets; sus números están en `packages/venue-3d/src/sceneControl.ts` (`SCENE_THEME_NIGHT`,
`SCENE_THEME_PAPER`). Cambiar `tonoZonas` vuelve a colocar los asientos: pásalo al abrir, no en cada paso. El marco de la página (`--fondo`)
sigue al fondo de la escena. `tema('marfil')` (de 1.0) sigue siendo solo el marco de la página, no la escena.

### 5. Tocar una zona devuelve su evento

```js
btVisor.alTocar('zona')     // el toque avisa la zona y NO elige butaca
btVisor.alTocar('asiento')  // como siempre: el toque elige la butaca (por omisión)
```

Con `'zona'`, un toque corto (sin arrastre) busca la butaca más cercana al dedo en la pantalla (hasta ~36 px, vendida o libre), así en un
teléfono no hay que acertarle a una butaca de 3 px, y avisa:

```json
{"tipo":"zonaTocada","id":"<id de la oferta>","nombre":"Luneta Central","origen":"zona","precio":1200,"libres":187}
```

`id` es el de la oferta de la zona (o el de la sección si no hay oferta) y sirve tal cual para `enfocarZona(id)` y `camara('zona', id)`;
`precio` es el base (`null` si no hay) y `libres` los lugares disponibles de la zona. El toque en el piso de una pista de pie sigue siendo
el de siempre (`origen: "pista"`, sin precio) y no se repite como zona. Un `origen` que una app vieja no conoce se ignora.

### Movimiento reducido

```js
btVisor.movimientoReducido(true | false | null)
```

`true`: las órdenes de cámara saltan, se apaga el giro automático y las animaciones. `false`: vuela aunque el sistema pida menos.
`null` (por omisión): lo que diga el sistema.

### Cuándo quitar la imagen de espera: `primerCuadro` (no `listo`)

`listo` solo dice que el visor ya tiene los datos y dibujó sus primeros cuadros; **no prueba que haya algo en pantalla** (en un
emulador sin GPU y en un iPhone llegó a haber `listo` y un rectángulo negro). La prueba es:

```json
{"tipo":"primerCuadro","ms":7665,"detalle":"cuadro 2, 388x842 css, 387x842 px, drawImage 1263/2304 con luz, máx 215","n":1}
```

- La página lee los píxeles del lienzo (no el DOM) y lo dice solo cuando hay al menos 3 con luz. `ms` cuenta desde que cargó la página,
  `detalle` es solo texto de diagnóstico y `n` es el número de aviso (1, 2, 3…).
- **Sale una vez por cada lienzo nuevo, así que puede llegar varias veces:** tras cada `cargar(...)`, cada relevo de calidad o de
  nivel (`calidad` automática, nivel ligero), cada recuperación del contexto WebGL y cada vez que la página vuelve a verse tras
  estar oculta. Cada vez llega DESPUÉS del `listo` de esa carga. La app guarda el último `n` que vio y espera uno mayor.
- Qué hacer en la app: poner la imagen de espera (o el plano) al llamar `cargar`/`recentrar` y quitarla **solo** al recibir un
  `primerCuadro` nuevo. Si pasan 6 s sin él, mostrar el plano con una frase (nunca un hueco negro). Para capturas: esperar ese
  evento antes de fotografiar.
- Si la página se da cuenta de que el lienzo no pintará nada, manda además un `error` (`contexto-no-creado`, `lienzo-cero`,
  `sin-dibujo`, `lienzo-vacio` o `sin-primer-cuadro`); esos sí tiran el visor y la app cae al plano.
- Con GPU por software o de gama baja el visor elige solo el **nivel ligero** (densidad 1, calidad `baja`, sin efectos, dibujo bajo
  demanda) y lo avisa con `calidad` (motivo `automatica`); en Chrome con SwiftShader da imagen en la vista general y en «Desde tu asiento»
  (`modo seat` y `camara vista`), con `primerCuadro` a continuación de `listo`. `cargar({ligero: true | false})` lo fuerza o lo prohíbe.

### Pantalla del escenario: `arte` (solo con `realista`)

```js
btVisor.cargar({ seatMap, interactive, realista: true,
  arte: { url: "https://…/banner.jpg", foco: [0.54, 0.33], titulo: "Daniel Boaventura", subtitulo: "En casa tour", color: "#1b2233" } })
```

- Con `url` la pantalla grande del escenario muestra el arte del evento sin deformarlo, recortado a la pantalla (2.4:1) alrededor de
  `foco` (0–1, x e y; por omisión el centro). Con `titulo` se escribe encima (con título la imagen ocupa el 70 % de la derecha y el
  título el resto, como un cartel); si el arte ya trae su título, no mandar `titulo`.
- Sin `url`: el `titulo` sobre `color`. Sin nada: pantalla apagada. Si la imagen no se puede leer (sin CORS, sin red, formato raro) se
  queda el título sobre el color: nunca un hueco. Una `data:` URL siempre se lee.
- Todo es opcional; sin `realista` el campo se ignora y el visor se ve como siempre.
- `publicoAmbiente` (0–1, por omisión 0): con `realista`, fracción de las butacas LIBRES que se dibujan con público de ambiente, para la foto de
  una sala con pocas ventas. Es solo decoración y **solo se dibuja en la vista general sin nada elegido** (portada del recinto): al
  elegir lugar, enfocar una zona, mandar una orden de cámara o sentarse, vale 0 y una butaca libre se ve libre. La app decide si lo manda.
- **No cambia ningún mensaje del puente** (`btVisor` sigue en 1.2.0; los eventos, incluido `primerCuadro`, son los mismos): es un campo
  opcional más de `cargar`. Android e iPhone no necesitan tocar nada: una app que no lo manda ve la pantalla con su color base.

## Cómo llamarlos

**iPhone** (`UI/Visor3D/Visor3DPuente.swift` y `ControlVisor3D`): `moverCamara(_:id:ms:cenital:subir:)`, `enfocarZona(_:atenuar:)`,
`ocultar(mastil:marcador:aroCercano:)`, `elegirEscena(_:)`, `alTocar(_:)`, `movimientoReducido(_:)`; eventos `.zonaElegida`,
`.camaraInicio`, `.camaraLlego` y `control.camara` (`quieta` / `volando` / `llego`).

**Android**: el mismo texto de JS que usan los demás comandos, con los argumentos como literales JSON (comillas escapadas):

```kotlin
webView.evaluateJavascript("""btVisor.camara("zona","$idJson",{"ms":900,"subir":0.12})""", null)
webView.evaluateJavascript("""btVisor.enfocarZona("$idJson")""", null)
webView.evaluateJavascript("""btVisor.ocultar({"mastil":true,"marcador":false,"aroCercano":true})""", null)
webView.evaluateJavascript("""btVisor.escena("papel")""", null)
webView.evaluateJavascript("""btVisor.alTocar("zona")""", null)
webView.evaluateJavascript("""btVisor.movimientoReducido(null)""", null)
```

Un parser de eventos que ignore los `tipo` que no conoce (como los de las dos apps) no necesita cambios para seguir funcionando: lo
nuevo es el `tipo: "camara"` y el `origen: "zona"` (con `precio` y `libres`) de `zonaTocada`.

## Lo que NO está probado

Todo lo de aquí se probó en Chrome con SwiftShader (render por software) a 390×844, con el mismo `visor3d.js` que va en las apps. No se
probó en un iPhone ni en un Android reales, ni el rendimiento del vuelo de cámara con 17,600 asientos en un teléfono de gama baja.
