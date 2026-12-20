# Capturas de tienda de Black Ticket (guion; todavía NO se generan)

Se generan **después** del rediseño de las pantallas (sistema visual v2) y desde **esa** versión: mismo commit y mismos
flags que el binario que se envía, con sesión, tema claro por omisión, una con base vacía, sin texto sobre negro
(`feedback-mirar-capturas-antes-de-tiendas.md`). Se abren y se **miran** una por una antes de subirlas; no basta con que existan.
iOS sale del simulador, jamás de Android.

## Qué pide cada tienda

| Tienda | Tamaño | Cantidad | Notas |
|---|---|---|---|
| App Store · iPhone 6.9" | 1320×2868 (o 1290×2796) | 3 a 10 | Obligatoria. Simulador **iPhone 16 Pro Max** (el flujo actual usa iPhone 16 Pro: 1206×2622, no vale como 6.9") |
| App Store · iPad 13" | 2064×2752 | 3 a 10 | Obligatoria **porque el binario es universal** (`TARGETED_DEVICE_FAMILY '1,2'`). Simulador iPad Pro 13" (M4). Si Adam decide solo iPhone, cambia a `'1'` y no hay iPad |
| Google Play · teléfono | 1080×1920 a 1440×3200 (relación ≤ 2:1) | 4 a 8 | Mínimo 2; dame 6 |
| Google Play · tableta 7" y 10" | 1200×1920 y 1600×2560 | 1 a 8 (recomendadas) | Si no, Play baja el alcance en tabletas |
| Google Play · gráfico de funciones | 1024×500 | 1 | Obligatorio |
| Google Play · ícono | 512×512 | 1 | Del mismo render del ícono de la app |

## Las 6 capturas (mismo orden en las dos tiendas)

1. **Cartelera / Inicio** del comprador con carteles reales de eventos, no pantallas vacías.
2. **Mapa del recinto** con la zona elegida (la pantalla que más vende).
3. **Pago** (resumen con un solo total, tiempo restante).
4. **Mi boleto** con el QR a toda pantalla y el aviso «funciona sin señal».
5. **Boletos** (cartera con el próximo evento arriba).
6. **Puerta** leyendo un QR (veredicto verde) para la parte de organizadores.

Opcionales: panel del promotor (cifras), taquilla (venta + corte), «Eliminar cuenta» no se enseña.

## Cómo se generan

- **iOS:** `gh workflow run ios-capturas.yml --ref main -f grupos=iphone-vertical,ipad-vertical`. Antes hay que cambiar
  el simulador del flujo a «iPhone 16 Pro Max» e «iPad Pro 13-inch (M4)» (los scripts `scripts/elegir-simulador.py` y
  `scripts/capturas-ios.sh` lo deciden; es trabajo del hilo de iOS) y que las pantallas 1 a 6 lleven nombre fijo.
  Salida: artefacto `ios-capturas-boletera`, `perfil-pantalla-variante.png`. Todo corre con datos de prueba en una base
  desechable del runner: nada de datos reales de personas en las capturas.
- **Android:** emulador Pixel 8 Pro (1344×2992) y tableta 10" con el build de **release** (R8) contra la API de producción o
  una demo local con datos de ejemplo; `adb exec-out screencap -p > nombre.png` por pantalla, barra de estado limpia con
  `adb shell settings put global sysui_demo_allowed 1` (modo demo del sistema, hora 9:41). Un solo emulador a la vez
  (`emulador-un-solo-agente.md`); desinstalar versiones anteriores antes de instalar (`emulador-una-version-por-app.md`).
- **Gráfico 1024×500 y ícono 512:** con las herramientas del estudio (`C:\dev\tools\genera.py`, Real-ESRGAN) a partir del
  logo real y un cartel de la demo; se enseñan a Adam antes de subirlos (regla del ícono: render 3D del logo real, de frente).

## Dónde se suben (cuando existan)

- Apple: `asc_ficha.py` NO sube capturas (borrar o reemplazar juegos es lo que el clasificador bloquea); se usa
  `ARTA-app/scripts/asc_capturas.py` como modelo o Adam las arrastra. Revisar las **cuatro** pestañas (iPhone, iPad, Watch,
  iMessage): un juego escondido de iPad tumbó tres reenvíos de otras apps.
- Google: Play Console > Ficha de Play Store principal > Recursos gráficos.

## Compuerta antes de subir

`grep` de la ficha sin `REPLACE_|lorem|TODO|example.com`; abrir cada PNG; compararlas con el artboard aprobado (no solo
con otras capturas); 0 menciones de «Android»/«emulador» en las de Apple; ninguna con el estado de carga o de error a la vista.
