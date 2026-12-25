# Bitácora del programa de escritorio

Hora de México (UTC−6). Lo más nuevo arriba.

## 25-12-2026, 00:05 · Conexión y actualizaciones, sin pantallas

- **Hecho:** si el sitio no abre (sin internet o servidor reiniciándose) el programa reintenta solo cada 2, 5, 10 y 30 s.
  Con la taquilla ya abierta no recarga nada. La versión nueva se baja en segundo plano y se instala al cerrar; nunca cierra
  el programa. Está apagada mientras el instalador no lleve la dirección de las versiones (`app-update.yml`).
- **Ojo:** sin firma, lo único que cuida las actualizaciones es el servidor que las publique. No encenderlas sin decidirlo.
- **Verificado en la laptop:** 11 pruebas bien y 1 omitida; 4 de 4 con la ventana real. Las actualizaciones solo se probaron
  con un actualizador simulado: falta de verdad, con dos versiones instaladas.
- **Falta:** el sí de Adam a las láminas v2 (enviadas en su hilo), y con él pantallas, instalador y su prueba completa.

## 24-12-2026, 23:45 · Diseño, segunda versión, y núcleo sin pantallas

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
