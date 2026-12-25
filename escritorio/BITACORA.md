# Bitácora del programa de escritorio

Hora de México (UTC−6). Lo más nuevo arriba.

## 25-12-2026, 12:00 · Diseño aprobado y revisión con el capataz

- **Adam:** «Si está bien continúa con todo a full porfa que te falta». Se toma como el sí al diseño; no habló de la firma ni
  de repartir los instaladores.
- **Corregido:** el instalador no cabía en pantallas chicas con escala grande (ahora baja de escala); el boleto tapaba
  «Reintentar» en pantallas casi cuadradas; nombres largos de impresora cortados; letra mínima de 16; botones con respuesta
  al presionar; contenido al centro en monitores anchos.
- **Capataz (vara `quiosco`, la de Taquilla):** 0 → 7.7 → 9.7 → 10/10 automático en 1024, 1366, 1536, 1920, 2560 y 3440, y
  revisión a ojo. Después se centró el contenido y se repitió solo en 1536 y 2560 con las tres pantallas tocadas: 10/10. No
  se corrieron teléfonos: la ventana mide mínimo 1024 x 700. Informes en `C:\dev\datos\capataz\black-ticket-escritorio`.
- **Probado:** el instalador con `BT_ESCALA` 100, 150, 175 y 200; instalar en otra carpeta sin tocar lo ajeno.
- **Falta:** una térmica física, que Adam decida la firma y dónde se publican las versiones.

## 25-12-2026, 01:07 · Prueba en una computadora limpia

- **Hecho:** `.github/workflows/escritorio-windows.yml`, a mano y sin subir los instaladores (el repo es público).
- **Verificado en GitHub (corrida 51743604876):** `npm test` 13 de 13, con los bytes del recibo y del cajón llegando iguales a una
  impresora de archivo; `test:ventana` 6 de 6; los dos instaladores se instalan en silencio y se quitan sin restos.
- **Sin probar:** una térmica física, otra carpeta de instalación, otras escalas de Windows, y el capataz.

## 25-12-2026, 00:50 · Cada paso rehecho, con movimiento

- **Adam:** «que se vea mucho más bonito, mucho más estético cada paso, cada cosa. Todo muy padre».
- **Hecho:** instalador y desinstalador sin marco de Windows, con el boleto 3D en movimiento, botones que se iluminan y barra
  de avance; arranque, contraseña del sitio, «Prepara esta caja», aviso de versión y «no responde» rehechos.
- **Corregido:** el video del instalador no corría (MP4 no abre en 32 bits; ahora AVI con MJPEG).
- **Verificado en la laptop, a 125 %:** `npm test` y `test:ventana`; los dos instaladores reales de principio a fin (instalar,
  abrir o cerrar, desinstalar sin restos); Administración de 0.1.0 a 0.1.1 al cerrar, desde un servidor local.
- **Sin probar:** lo mismo que en la entrada anterior, y el brillo de los botones al pasar el cursor en la versión final.
- **Escenas:** `render_escena.py` y `procesar.py` en `C:\dev\datos\proyectos-claude\black-ticket\instalador-2026-12-25`.
- **Falta (Adam):** visto bueno, firma y dónde publicar versiones. Nada publicado.

## 25-12-2026, 00:15 · Pantallas e instaladores de prueba

- **Adam:** «Si el logo está bien, solo que tiene que ser siempre dorado». Los dos programas llevan el mismo ícono dorado y
  se distinguen por el nombre. Del resto de las láminas no ha dicho nada; se armó la prueba porque es local y se puede cambiar.
- **Hecho:** barra propia, pantalla de arranque, «Prepara esta caja», avisos, instalador y desinstalador con diseño propio.
- **Verificado en la laptop, a 125 %:** `npm test` 12 bien y 1 omitida; `test:ventana` 6 de 6. Con los instaladores reales:
  instalar Taquilla y abrirla con clics; instalar Administración en silencio y abrirla; pasar Administración de 0.1.0 a 0.1.1
  desde un servidor local, al cerrar y con «Instalar ahora»; desinstalar los dos con el programa abierto, sin restos salvo
  los datos de la caja.
- **Corregido:** Enter no servía en los avisos; la X no cerraba al terminar de instalar; quedaba una carpeta vacía al quitar.
- **Sin probar:** imprimir en una térmica real, instalar en otra carpeta (solo se abrió el selector), otras escalas de
  Windows, otra computadora, desinstalar con turno abierto, y la auditoría de diseño (capataz).
- **Falta decidir (Adam):** el visto bueno a lo que se ve, si se compra firma y dónde se publican las versiones. Nada
  publicado. Falta también el flujo de GitHub Actions que arme los instaladores y pruebe la impresora de archivo.
- **Archivos:** instaladores en `C:\dev\datos\proyectos-claude\black-ticket\instalador-2026-12-25\listos`.

## 24-12-2026, 23:37 · Conexión y actualizaciones, sin pantallas

- **Hecho:** si el sitio no abre (sin internet o servidor reiniciándose) el programa reintenta solo cada 2, 5, 10 y 30 s.
  Con la taquilla ya abierta no recarga nada. La versión nueva se baja en segundo plano y se instala al cerrar; nunca cierra
  el programa. Está apagada mientras el instalador no lleve la dirección de las versiones (`app-update.yml`).
- **Ojo:** sin firma, lo único que cuida las actualizaciones es el servidor que las publique. No encenderlas sin decidirlo.
- **Verificado en la laptop:** 11 pruebas bien y 1 omitida; 4 de 4 con la ventana real. Las actualizaciones solo se probaron
  con un actualizador simulado: falta de verdad, con dos versiones instaladas.
- **Falta:** el sí de Adam a las láminas v2 (enviadas en su hilo), y con él pantallas, instalador y su prueba completa.

## 24-12-2026, 23:35 · Diseño, segunda versión, y núcleo sin pantallas

- **Adam:** quiere «el instalador para taquilla y para admin… sistemas empresariales muy profesionales». Sobre la primera
  versión: «Mejóralo más profesional más que nada». Sobre el ícono: le gustó el de fondo negro y pidió «que toda la burbuja
  sea el logo».
- **Diseño v2** (sin aprobar): `C:\dev\datos\proyectos-claude\black-ticket\instalador-2026-12-25\v2`. Se rehace con
  `laminas.html` + `cap.cjs`; el boleto en perspectiva con `render_heroe.py` y los íconos con `render_icono_lleno.py`.
- **Hecho:** ventana segura (solo su sitio adentro, lo demás al navegador), impresión directa a la térmica con acentos,
  aviso y reintento, preferencias de la caja.
- **Verificado en la laptop:** 8 pruebas bien y 1 omitida (`npm test`), 3 de 3 con la ventana real (`test:ventana`). La
  omitida, bytes que llegan a una impresora, necesita una impresora de archivo en GitHub Actions: sin correr.
- **Falta:** el sí de Adam al diseño, pantallas, aviso sin conexión, actualizaciones, instalador y su prueba completa.
  Decidir si se compra firma (unos 309 USD al año en SSL.com). Nada comprado, publicado ni desplegado.
