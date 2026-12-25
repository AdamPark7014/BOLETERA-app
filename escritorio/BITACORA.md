# Bitácora del programa de escritorio

Hora de México (UTC−6). Lo más nuevo arriba.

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
