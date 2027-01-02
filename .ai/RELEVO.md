# RELEVO
> 01-01 15:05 México · claude-code (mejoras del sistema) · Concepto SPEI: «BLACK TICKET <referencia>» en vez de «BOLETERA …» (`packages/payments/src/banorte/spei.ts`, con prueba). Nada lo lee para conciliar. Sin publicar: sale con el diseño.
> 01-01 05:35 México · claude-code (mejoras del sistema) · Cobro real APAGADO (CENTUMPAY_LIVE=0) por orden de Adam; no hubo compra de prueba ni pagos a medias. Servidor libre para publicar. Encender de nuevo requiere otro sí de Adam.
> 30-12 18:00 México · claude-code (mejoras del sistema) · Cobro real ENCENDIDO en el servidor para la compra de prueba de Adam (pueden cobrar «Prueba interna» y Boaventura); «desde» de Boaventura en 650; reenviados sus 2 boletos (Gran VIP A-10 y A-11) a Adam. Sin código. Falta la compra, la devolución y decidir si se apaga.
> **30-12-2026 23:03 UTC · claude-code (diseño):** en main, sin publicar: tanda completa en `4d944714`, en verde y lista para medir. El fondo oscuro sigue sin visto bueno de Adam.
> **30-12-2026 22:33 UTC · claude-code (diseño):** en main, sin publicar: pasos de compra iguales, QR arriba en el boleto y pago con el evento antes del botón (`942a0103`, `c18b7982`, `320528c2`). Sigue otra medición. El fondo oscuro sigue sin visto bueno de Adam.
> **30-12-2026 21:37 UTC · claude-code (diseño):** en main, sin publicar: pago, cuenta, pedidos, membresías, abonos y reventa revisados en oscuro (`3f66f4e2`, `629b9ccb`, `55cc837e`). El fondo oscuro sigue sin visto bueno de Adam.
> **30-12-2026 17:15 UTC · claude-code (diseño):** en main, sin publicar: toda la tienda en fondo oscuro (`14d807a7`; revertir ese commit devuelve la clara) y ajustes en `a0b9b57a`. Adam todavía no lo aprueba.
> **30-12-2026 16:22 UTC · claude-code (diseño):** en main, sin publicar: octava ronda del capataz en la tienda (`4936c2bc`). Falta la novena medición y que Adam elija el fondo de la tienda.
> **30-12-2026 15:25 UTC · claude-code (diseño):** en main, sin publicar: séptima ronda del capataz en la tienda (`16ee4907`). Falta la octava medición y que Adam elija el fondo de la tienda.
> **30-12-2026 14:27 UTC · claude-code (diseño):** en main, sin publicar: sexta ronda del capataz en la tienda (`e92a72c4`). Falta la séptima medición y que Adam elija el fondo de la tienda.
> **30-12-2026 13:36 UTC · claude-code (diseño):** en main, sin publicar: quinta ronda del capataz en la tienda (`cdd592be`, `76ac492e`, `9f4a9d6a`). Falta la sexta medición y que Adam elija el fondo de la tienda.
> **30-12-2026 12:18 UTC · claude-code (diseño):** en main, sin publicar: cuarta ronda del capataz en la tienda (`3529f8dc`, `bd53a844`). Falta la quinta medición y que Adam elija el fondo de la tienda.
> **30-12-2026 11:25 UTC · claude-code (diseño):** en main, sin publicar: tercera ronda del capataz en la tienda (`32b972f4`, `e4c127f4`), CI y Táctil en verde. Falta la cuarta medición y que Adam elija el fondo de la tienda.
> **30-12-2026 10:17 UTC · claude-code (diseño):** en main, sin publicar: segunda ronda del capataz en la tienda (`ab180e96`), CI y Táctil en verde. Falta la tercera medición y que Adam decida el tamaño del nombre en la portada.
> **30-12-2026 09:26 UTC · claude-code (diseño):** en main, sin publicar: página del recinto con sus datos junto al plano (`75415c30`). Falta volver a medir la tienda y el sí de Adam.
> **30-12-2026 09:16 UTC · claude-code (diseño):** en main, sin publicar: tienda corregida según el capataz (`2f5ec37f`, `cad21c40`, `be5c2474`), CI y Táctil en verde. Falta volver a medir y el sí de Adam.
> **30-12 15:54 UTC · app móvil:** Sala del promotor y Puerta (iPhone, letra grande) sin puntos colgados; compila en verde, faltan capturas nuevas. TestFlight espera el sí de Adam.
> **30-12 12:50 UTC · app móvil:** iPhone con letra grande: zonas, ventas por día, filtros y barra de compra sin textos partidos. Espera el sí de Adam para otra versión en TestFlight.
> **30-12 10:20 UTC · app móvil:** Android: filas que parten por dato; capturas con letra 2.0 sin omisiones. Espera el sí de Adam para otra versión en TestFlight.
> **30-12 09:13 UTC · app móvil:** Android: la pantalla tapada por un módulo ya no la lee TalkBack. Sigue: capturas de Android con letra 2.0.
> **30-12 09:07 UTC · app móvil:** segunda tanda de detalles (renglones que no se parten, Pagos sin centavos de sobra en iPhone, letra grande de administración en Android). Sigue: capturas y «Bloquear lugares» con letra grande.
> **30-12 07:55 UTC · app móvil:** detalles del comprador (precio en zonas bajitas del plano en iPhone, resumen de zonas y letra grande en Android) y Promotores con todos sus pasados. Sigue: capturas de estos cambios.
> **30-12 (recintos):** publicada `79997cc4` con todo junto y los aspectos cargados. En main, sin publicar: el plano 3D en la página actual del recinto. Lo siguiente se publica hasta el 10 de diseño (Adam).
> **30-12 (recintos):** en main, sin publicar: en el 3D cada nombre de zona cae sobre su zona, también las de pie. Publicar espera el sí de Adam; después del código se carga `aspectos.json`.
> **30-12 06:44 UTC · app móvil:** iPhone: «Evento creado» igual que Android e ícono del módulo en los títulos de Crear evento y Recintos. Sigue: revisar sus capturas y las de Android con letra 2.0.
> **30-12 05:58 UTC · claude-code (diseño):** en main, sin publicar: las zonas de pie nacen con su cupo y publicar genera sus boletos (`92fabd12`; sin migraciones; 2,367 pruebas del API y 43 contra Postgres). En producción no hay eventos afectados. No crear en vivo un evento con zonas de pie hasta publicarlo.
> **29-12 22:58 México (recintos):** en main, sin publicar: el 3D usa los colores, muros, telón y cielo del recinto real (`venue.look`), también en teléfono. 33 aspectos listos en `recintos-reales-2026-12-28/aspectos.json`, sin cargar: falta el sí de Adam. Detalle en BITACORA.md.
> **30-12-2026 04:33 UTC (caja):** en main, sin publicar: la puerta de la taquilla web dice puerta y persona por su nombre en «ya entró».
> **30-12 04:44 UTC · app móvil:** página del recinto con su plano 2D y 3D sin funciones, señal de carga del 3D y aviso de fallas, en Android e iPhone. Sigue: capturas del recinto y de «Crear evento». Al subir a tiendas, declarar datos de fallos.
> **30-12 04:30 UTC · claude-code (diseño):** en main, sin publicar: puertas por evento, reingreso y entrada en vivo en «Acceso y puertas», y escáner del panel que dice por cuál puerta (`1bd4db3d`, `4ab446d7`, `7a81001f`; sin migraciones; CI y Táctil en verde). Publicar tienda y servidor juntos, con el sí de Adam. Sigue: el resto de los recorridos y los pendientes de la ronda 16.
> **30-12-2026 04:24 UTC (caja):** en main, sin publicar: iPhone y Android mandan `ventasSinRespuesta`. Publicar primero el servidor. Las devoluciones de la caja web de hoy se resuelven al encender la nueva (decide Adam).
> **30-12-2026 04:00 UTC (caja):** en main, sin publicar: el servidor aclara las ventas de caja sin respuesta (`taquilla-pos/ventas-anteriores.ts`, sin migración). Siguen las apps y las devoluciones de la caja web.
> 29-12 22:10 México · claude-code (mejoras del sistema) · Apartar con menos idas a la base: lectura previa antes del barrido de vencidos (y barrido compartido entre los que llegan a la vez), plazo del evento 5 s en memoria, apartados de admisión general en una sola escritura y precio congelado por oferta. Toma de boletos y cero sobreventa intactos. Verde en GitHub con base real (corrida 52671758780). Falta medir en un servidor de prueba. Ojo: los correos del vigía sí están encendidos en producción. Sin publicar. Detalle en BITACORA.md.
> **29-12 21:36 México (recintos):** Explanada cargada, Tlaxcala y Apizaco actualizados en producción. `ffd6ed5e` (los 37 recintos con plano lo enseñan aunque no tengan funciones) está en main SIN publicar: falta el sí de Adam. Teatro Principal dice 99,999 lugares; su plano, 650.
> 29-12 21:40 México · claude-code (mejoras del sistema) · Las fallas de tienda, panel y taquilla llegan al vigía: puerta pública `POST /vigia/fallas` (sin mensaje ni datos de personas, ruta como patrón), cuenta y aviso aparte, cliente en `packages/shared/src/registro-fallas.ts`. Apps pendientes (contrato pasado a su hilo). En main, sin publicar, sin ver en navegador. Taquilla no pasa tipos por trabajo ajeno a medias en venta/CobroTerminal. Detalle en BITACORA.md.
> **30-12 03:35 UTC · app móvil:** «Crear evento» pide un precio por zona del plano en Android e iPhone (API con `zone` por sección, sin publicar). Sigue: capturas de admin en los dos teléfonos.
> **30-12 01:51 UTC · app móvil:** fechas del comprador parejas en iPhone y tres pasos de captura corregidos. Faltan capturas de iPhone: letra grande (52649130453) y comprador (plano por zonas, lugar accesible, sin juntos).
> **29-12 19:00 México (recintos):** encimes del plano corregidos en `535d58c4`, sin publicar; el hilo de diseño decide en qué publicación entra. Cargador de Explanada, Tlaxcala y Apizaco listo, sin correr.
> **30-12 00:46 UTC · app móvil:** letra grande de iPhone corregida (evento, Perfil, abonos, Inicio) y zonas sin butaca sin la pregunta de asientos en Android. Faltan capturas de esto y revisar el plano por zonas en iPhone (52641508509).
> **29-12 18:34 México (recintos):** en main, sin publicar: los recintos sin butacas numeradas ya enseñan plano y 3D (antes solo la lista de zonas), «VIP» ya no elige «Gran VIP», y cielo abierto en teléfono. Producto hasta `1f81f9da`. Sigue: publicar y cargar Explanada. Detalle en BITACORA.md.
> **29-12 23:58 UTC · app móvil:** un cuadrito por lugar en el plano 2D de los dos teléfonos y «Rodeo de Prueba» en la siembra de CI para verlo. Faltan capturas de esto y revisar las de iPhone (52619896312).
> **29-12 23:30 UTC · app móvil:** correo completo en Pago con letra grande y pista de tierra en el plano 2D de los dos teléfonos. Faltan capturas de esto y las de iPhone (52619896312).
> **29-12 17:40 México (recintos):** en main, sin publicar: un cuadrito por lugar en zonas sin numerar (3D y 2D web), cielo abierto y ruedo. Adam dio el sí a publicar y luego cargar el Estacionamiento Explanada (`recintos-reales-2026-12-28/croquis-carga.json`). Detalle en BITACORA.md.
> **29-12 17:00 México (recintos):** en main, sin publicar: pista de tierra (`stage.surface: dirt`) y planos solo de pie sin telón en 3D. Después de publicar y con el sí de Adam, cargar el Estacionamiento Explanada (`recintos-reales-2026-12-28/croquis-carga.json`). Detalle en BITACORA.md.
> 29-12 16:50 México · claude-code (primera venta real) · Evento «Prueba interna» creado en producción (5 boletos de 10 pesos, solo con enlace, ids `btprueba-`); comprobado que no se anuncia y que su liga abre. Total al comprador 27.40. Cobro real apagado, falta el sí de Adam. Detalle en BITACORA.md.
> **29-12-2026 22:19 UTC (caja):** avisos de fallas por correo ENCENDIDOS en producción y probados (variables OPS_ALERT* en los dos .env, no quitarlas). Caja web nueva sigue apagada y sin publicar.
> **29-12-2026 21:49 UTC (caja):** caja web nueva (apagada), segunda pasada: «Entregado» en su renglón y puntos parejos. Falta mirar sus fotos. Sin publicar.
> 29-12 15:35 México · claude-code (primera venta real) · Eventos «solo con enlace» (`metadata.visibility = unlisted`): fuera de cartelera y buscadores, pero la liga vende. Interruptor en Fechas del panel. En main, sin publicar, sin migración, sin ver en pantalla. Detalle en BITACORA.md.
> **29-12-2026 21:26 UTC (caja):** caja web nueva (apagada): `Partes` en toda la caja y menú con aire en «Entregar». Falta mirar fotos (`tactil.yml -f sistema=1`). Sin publicar.
> **29-12-2026 20:44 UTC (caja):** taquilla de iPhone con letra máxima (ff29e7a1) vista en fotos y bien. Sin enviar a tiendas.
> **29-12-2026 19:25 UTC (caja):** iPhone taquilla: folio por parejas en «Dar el boleto» y «Anular», y barra del reloj limpia al cobrar. Probado en iOS, falta foto. Sin enviar a tiendas.
> **29-12-2026 19:22 UTC (caja):** en el servidor está `eaa33893` (antes 473bce49; volver atrás con ese `BT_TAG`). Cobro real, tienda/panel/caja nuevos y avisos de fallas, apagados. Lo posterior de main, sin publicar.
> **29-12 21:59 UTC · app móvil:** Android con letra grande visto en capturas; se corrigió la ciudad partida en la portada de Hoy. Faltan las capturas de iPhone (52619896312) y de los correos.
> **29-12 21:41 UTC · app móvil:** letra grande: iPhone ya acomoda recinto, ciudad y fecha igual que Android; en Android los correos y códigos no se parten a media palabra. Falta retratarlo.
> **29-12 20:51 UTC · app móvil:** Administración en Android con letra grande: recinto, ciudad y fecha ya no se parten; falta retratarlo y revisar lo mismo en iPhone.
> **29-12 19:33 UTC · app móvil:** TestFlight tiene la 1.1.0 (16) con «Mapa en 3D» (con el sí de Adam; la siguiente necesita otro). En Android el recinto ya no se corta en el mapa 3D; falta retratarlo.
> **29-12 13:10 México (recintos):** en producción, con el sí de Adam: Boaventura en el plano real (5,495; los 2 vendidos en Gran VIP A-10 y A-11, sin reenviar) y planos de Tlaxcala y Apizaco. El 3D de los recintos solo de pie necesita publicar `1b9f7e06`. Detalle en BITACORA.md.
> 29-12 13:25 México · claude-code (primera venta real) · `GET platform/super/primera-venta`: revisión de solo lectura de lo que falta para cobrar de verdad. En main, sin publicar, sin migración. Lista de lo que toca a Adam en `C:\dev\.ai\conversaciones\black-ticket\PRIMERA-VENTA-REAL.md`. Detalle en BITACORA.md.
> 29-12 02:45 México · claude-code (vigía de operación) · Registro de errores inesperados y avisos de fallas en `apps/api/src/modules/vigia` (`GET platform/super/errores`; avisos apagados sin `OPS_ALERTS_ENABLED` y `OPS_ALERT_EMAIL`). En main, sin publicar, sin migración. Detalle en BITACORA.md.
> **29-12-2026 06:29 UTC (caja):** iPhone con letra máxima: «Cobrado» visto y bien; «Dar el boleto» sin foto porque el robot no abrió la hoja (prueba del hilo de la app). Sin publicar.
> **29-12-2026 04:16 UTC (caja):** caja nueva: folio completo en tableta, visto en fotos; su letra sube a 15. Faltan las fotos de iPhone con letra máxima (52447215332). Sin publicar.
> **29-12-2026 03:49 UTC (caja):** caja nueva: corregido el folio que perdía una letra en tableta (falla de c5ae46d9); falta verlo en fotos. No publicar c5ae46d9 sin esto.
> **29-12-2026 03:07 UTC (caja):** caja nueva con folios y datos sin partir en Buscar y Entregar; falta verla en fotos. Sin publicar.
> **29-12-2026 02:56 UTC (caja):** iPhone, «Cobrado» y «Dar el boleto» con la letra al máximo, corregidos; falta verlos en fotos. Sin publicar.
> **28-12-2026 20:22 UTC (caja):** publicada 473bce49; interruptores nuevos y cobro real apagados. Regreso: 6bd3dc0a. Lo posterior necesita otro sí de Adam.
> **29-12 12:03 UTC · app móvil:** con letra grande, la barra de abajo ya no recorta nombres y «Listo para entrar» sale completo; falta revisar las capturas. La siguiente versión a TestFlight espera el sí de Adam.
> **29-12 10:25 UTC · app móvil:** en iPhone y Android, con letra grande, la fecha baja con su hora y el recinto va aparte; falta revisar las capturas. La siguiente versión a TestFlight espera el sí de Adam.
> **29-12 10:17 UTC · app móvil:** en iPhone, con letra grande, la fecha baja con su hora y el recinto va aparte; falta retratarlo y llevarlo a Android. La siguiente versión a TestFlight espera el sí de Adam.
> **29-12 07:18 UTC · app móvil:** mapa 3D con «Ocupación» y letra al máximo corregido en iPhone; las capturas repiten la prueba que agote su tiempo; falta retratarlo. La siguiente versión a TestFlight espera el sí de Adam.
> **28-12 02:20 UTC · app móvil:** «Código a mano» comprobado en iPhone; barra del boleto acotada con la letra al máximo, falta retratarla. La siguiente versión a TestFlight espera el sí de Adam.
> **28-12 23:42 UTC · app móvil:** «Mapa en 3D» comprobado en Android y iPhone; espera el sí de Adam para TestFlight. «Código a mano» de Puerta corregido con la letra al máximo; falta retratarlo.
> **28-12 20:27 UTC · app móvil:** «Mapa en 3D» en el Resumen del evento, en Android y iPhone. TestFlight 1.1.0 (15) entregada, sin ese botón. Sigue: capturas de iPhone y pedir a Adam el sí para otra subida.
> **28-12 20:08 UTC (recintos):** el visor 3D ya dibuja planos solo de pie; tres recintos trazados sobre croquis de Palco4, sin cargar en producción (espera el sí de Adam). Detalle en BITACORA.md.
> **28-12 19:45 UTC (recintos):** planos de taquilla con pisos y alturas, y guion `levantar-recintos.ts` cargados en producción con el sí de Adam (28-12 19:40 UTC). Pasar Boaventura al plano real espera su sí a lugares y precios. Detalle en BITACORA.md.
> **28-12-2026 18:36 UTC (caja):** 2c93a22f visto en fotos. Publicar lo posterior a 6bd3dc0a espera el sí de Adam.
> **28-12-2026 18:14 UTC (caja):** caja nueva revisada en fotos; butacas a la vista en tableta de lado y prueba del reto antibots sin azar. Sin publicar.
> **28-12-2026 17:56 UTC (caja):** caja nueva con butacas más grandes en monitor, Corte alineado y Entregar sin renglones partidos; falta verla en fotos. Sin publicar.
> **28-12-2026 17:55 UTC (caja):** publicada 6bd3dc0a con el sí de Adam; interruptores nuevos y cobro real apagados. Regreso: ac53e579. Detalle y dos defectos vistos en la tienda, en BITACORA.md.
> **28-12-2026 16:30 UTC (caja):** candidata única 6bd3dc0a con pruebas en verde e imagen armada; sustituye a 87f6ad78 y espera el sí de Adam. Servidor en ac53e579. Detalle en BITACORA.md.
> **28-12 18:52 UTC · app móvil:** «Mapa en 3D» en el Resumen del evento: Android guardado, iPhone compilando. La versión sin comprador en administración va al TestFlight de Adam. Sigue: capturas del 3D en las dos apps.
> **28-12 18:29 UTC · app móvil:** administración sin perfil de comprador, sube al TestFlight de Adam con su sí. Sigue: abrir el mapa 3D desde el evento en administración y repasar Android con letra al doble.
> **28-12 17:18 UTC · app móvil:** iPhone con letra al máximo corregido (márgenes en «Elegir lugares», fechas del promotor, barra inferior). Sigue: retratarlo y repasar Android con letra al doble.
> **28-12 16:41 UTC · app móvil:** iconos a color en plantillas de mapa y botón de compra corto con letra grande. Sigue: revisar capturas de «Listo» y columnas de iPad.
> **28-12 14:35 UTC · app móvil:** 1.1.0 (14) en el TestFlight de Adam. Sigue: retratar «Listo» y las columnas de iPad, y pulir letra muy grande.
> **28-12 14:16 UTC (caja):** menú de cada venta en iPhone comprobado en capturas. Servidor en ac53e579; la imagen de 87f6ad78 está armada y espera el sí de Adam. Detalle en BITACORA.md.
> **28-12 14:09 UTC (impresión):** «Dar el boleto» en iPhone con letra grande, corregido (`7b4c2a34`) y visto en captura. Sigue: apps nuevas en los teléfonos y una impresora real. Detalle en BITACORA.md.
> **28-12 12:12 UTC · app móvil:** cabeceras de cuenta en iPhone corregidas. Sigue: revisar en capturas la hoja de Corte (3407ee7e) y subir 1.1.0 al TestFlight de Adam (ya autorizó).
> **28-12 12:02 UTC (caja):** corregido en main el menú vacío de cada venta en iPhone (Corte); faltan capturas que lo comprueben. Publicar 87f6ad78 (arregla «Mejor lugar» en teléfono) espera el sí de Adam. Detalle en BITACORA.md.
> **28-12 11:21 UTC (caja):** publicada ac53e579 en el servidor con el sí de Adam; tienda nueva, panel nuevo y cobro real siguen apagados. Regreso: fccfdd4a. Lo posterior a ac53e579 no está publicado. Detalle en BITACORA.md.
> **28-12 11:07 UTC (impresión):** capturas de iPhone vistas a ojo, bien también con letra grande. El servidor en vivo ya tiene las rutas. Sigue: apps nuevas en los teléfonos y una impresora real. Detalle en BITACORA.md.
> **28-12 09:48 UTC (caja):** API: `POST /taquilla/sessions/:sessionId/close` cierra una caja que quedó abierta, con efectivo contado y motivo. En main, sin publicar; falta el botón del panel. Detalle en BITACORA.md.
> **28-12 09:38 UTC (caja):** iPhone: el menú de cada venta del Corte es una hoja clara que dice qué venta es, y con letra grande «Elegir asientos» queda a la vista. En main, sin publicar; faltan capturas nuevas. Detalle en BITACORA.md.
> **28-12 09:30 UTC (impresión):** «Imprimir» a la vista, aviso claro si el servidor no la tiene y hojas parejas en iPhone (`61332903`). Sin publicar: migración y API esperan el sí de Adam. Sigue: ver capturas de iPhone 52266311114 y probar en una impresora real. Detalle en BITACORA.md.
> **28-12 09:29 UTC · app móvil:** color en lo que seguía gris del promotor y del administrador. Sigue: capturas de iPhone, calificar y subir 1.1.0 al TestFlight de Adam (ya autorizó).
> **28-12 08:26 UTC (caja):** iPhone con letra grande: el teclado del cobro se ve entero y nada pasa bajo el reloj en Anular, Cambiar, Comprador y Abrir caja. En main, sin publicar; faltan capturas nuevas. Detalle en BITACORA.md.
> **28-12 07:14 UTC · app móvil:** aviso claro cuando el servidor no tiene una función y color en la cuenta de iPhone. Adam autorizó la siguiente versión a su TestFlight. Antes de armarla: impresión de iPhone en main y capturas calificadas.
> **28-12 05:28 UTC · app móvil:** Android sin franja gris junto al reloj y con color en las pantallas de la cuenta. iPhone: escrito en disco y compilándose. Sigue: capturas, calificar y TestFlight.
> **28-12 05:16 UTC (caja):** la prueba del reintento de cobro en iPhone usa un registro con candado; la falla intermitente no se reprodujo en 200 repeticiones. Solo pruebas, la app no cambia. Detalle en BITACORA.md.
> **28-12-2026 02:39 UTC (impresión):** imprimir boletos desde Android y iPhone en térmicas del mismo Wi-Fi (`apps/api/src/modules/impresion`, con README). Migración aditiva `20261228010000_pos_impresion` sin publicar: espera el sí de Adam y va antes que la API. Sigue: ver capturas y probar en una impresora real. Detalle en BITACORA.md.
> **28-12 04:57 UTC · app móvil:** iPhone igualado con Android: color por módulo, zonas por lados juntas y reloj legible sobre la foto. Sigue: capturas de iPhone por perfil, calificar y TestFlight.
> **28-12 04:19 UTC · app móvil:** Android con color por módulo también en promotor, recintos, crear evento y comprador; zonas por lados juntas. iPhone: lo mismo está escrito en disco y compilándose. Sigue: capturas por perfil, calificar y TestFlight.
> **28-12 03:48 UTC · app móvil:** el promotor de iPhone ya cruza zonas por canal, tipo o día y ve lo que queda por vender. Sigue: capturas por perfil, calificar y TestFlight.
> **28-12 03:20 UTC (caja):** Cobrar en iPhone con letra máxima sin palabras partidas; en `main`, sin publicar. Falta que la prueba de capturas desplace antes de «Exacto». Detalle en BITACORA.md.
> **28-12 03:06 UTC · app móvil:** «Lo que queda por vender» en el promotor de Android; iPhone en camino. Recorrido de capturas de Android arreglado. Sigue: capturas por perfil, calificar y TestFlight.
> **28-12 02:38 UTC · app móvil:** Android tiene acceso en vivo, apartados y reventa por evento, igual que iPhone. Sigue: capturas por perfil, calificar y TestFlight.
> **28-12 02:26 UTC · app móvil:** perfiles apartados, tabla única de módulos por perfil, «Módulos» con color y favoritos, Mensajes, Pagos v4 en iPhone y foto desde la galería (`POST admin/media/images`, falta desplegar el API con el OK de Adam). Sigue: capturas por perfil, calificar y TestFlight.
> **27-12 00:14 UTC (caja):** taquilla de iPhone y Android corregida para letra máxima y «En línea» del acceso en un renglón; en `main`, sin publicar. Faltan capturas nuevas de iPhone. Detalle en BITACORA.md.
> **27-12 00:02 UTC · app móvil:** Pagos y códigos de preventa en Android, Finanzas ve pagos en iPhone, textos claros. TestFlight 1.1.0 build 13 salió de 0f7eec54 (corrida 52183584870), sin revisión. Sigue: ver las capturas de Pagos y calificar pantalla por pantalla.
> **27-12 21:53 UTC (publicación):** en vivo `fccfdd4a` en los seis servicios, sin migraciones e interruptores apagados; regreso `BT_TAG=5549e2c3`. Detalle en BITACORA.md.
> **27-12 21:38 UTC · app móvil:** Android lee `admin/events` (antes le faltaban los próximos con más de 200 eventos) y carteles en Promotores y puerta. Sigue: ver las capturas de iPhone 52170571571, repetir las de Android y, con eso bien, lanzar `ios-testflight.yml` 1.1.0 (build 13, sí de Adam del 27-12), sin revisión.
> **27-12 21:22 UTC (publicación):** Adam pidió publicar; sale la versión con estos dos arreglos en cuanto esté en verde, con interruptores apagados. Detalle en BITACORA.md.
> **27-12 21:06 UTC (caja):** Vender y Cobrar de la caja nueva en 10/10/10 con las tres excepciones que Adam aceptó; sigue apagada. En curso: iPhone con letra máxima. Detalle en BITACORA.md.
> **27-12 20:57 UTC · app móvil:** el arreglo de Eventos en iPhone ya compila y va en commit. Sin commit: carteles en Promotores y puerta (`PuertaModelos`, `PuertaComunView`, `V4AdminPromotores`, `V4PromotorEntradas`), compilando en 52167977705. Falta: capturas con 240 pasados y enseñarle a Adam antes y después.
> **27-12 20:10 UTC · app móvil:** Adam reportó Eventos lento y sin carteles. Android listo en main (lista recortada, carteles e íconos); iPhone escrito (`V4Foto.swift`, lista perezosa) y compilando en 52163927526, sin commit todavía. Falta: capturas con 240 pasados y enseñarle antes y después.
> **27-12 19:18 UTC (app móvil):** duodécima tanda de iPhone y iPad en main; los 41 archivos ya no están pendientes en el disco. El riel flotante de promotor, puerta y taquilla va en su propio commit y espera el sí de Adam. Sigue: capturas nuevas y calificar por pantalla. Detalle en BITACORA.md.
> **27-12 18:54 UTC (caja):** Vender y Cobrar de la caja nueva en 7.2 / 9.5 / 9.5; solo faltan las tres decisiones de diseño de Adam. Detalle en BITACORA.md.
> **27-12 18:33 UTC (app móvil):** Android con letra grande y cobros en `seed-ci.ts`, en main. Los 41 archivos de iPhone/iPad siguen sin commit en el disco, esperando una Mac de GitHub para compilarse: no los toques. Detalle en BITACORA.md.
> **27-12 18:24 UTC (caja):** retoques de Vender y Cobrar en la caja nueva (apagada); falta recalificar. Detalle en BITACORA.md.
> **27-12 18:22 UTC (publicación):** en vivo `5549e2c3` con lo nuevo apagado. Regreso: `40d5eee0`. Publicar otra vez pide un sí nuevo de Adam. Detalle en BITACORA.md.
> **27-12 18:07 UTC (publicación):** en revisión `5549e2c3` para publicarlo con todo lo nuevo apagado (sí de Adam, 18:05 UTC). No publicar otra cosa mientras tanto. Detalle en BITACORA.md.
> **27-12 17:46 UTC (caja):** toda la caja nueva fuera de Vender y Cobrar está en capataz 10/10 (apagada, sin publicar). Falta la decisión de Adam sobre tres excepciones de Vender y Cobrar. Detalle en BITACORA.md.
> **27-12 16:59 UTC (caja):** fichas de Entregar y Buscar de la caja nueva (apagada) corregidas: ya no dice «Boleto escaneado» al abrir por folio. Falta recalificarlas. Detalle en BITACORA.md.
> **27-12 16:29 UTC (caja):** la prueba de la caja nueva ya incluye entregar una compra de la web (datos inventados, solo con `sistema=1`). Falta calificar esas fichas. Detalle en BITACORA.md.
> **27-12 16:07 UTC (caja):** Entregar, Buscar, Puerta y Corte de la caja nueva (apagada): capataz 10/10 en 11 tamaños; el cierre del turno pasa en 5. Falta medir la ficha de una venta, el turno cerrado y Entregar con compras. Detalle en BITACORA.md.
> **27-12 15:51 UTC (app móvil):** undécima tanda en main (letra grande, tabletas y textos), Android y iPhone/iPad, compila y pasa pruebas. Sigue: iPad de pie, letra grande y accesibilidad en iPhone, repetir capturas y calificar por pantalla. Detalle en BITACORA.md.
> **27-12 15:50 UTC (caja):** la prueba táctil de la caja nueva también cierra el turno en el Corte nuevo. Detalle en BITACORA.md.
> **27-12 15:28 UTC (caja):** Entregar, Buscar, Puerta y Corte de la caja nueva (apagada): 8.6/8.2/8.2 y sus arreglos; en vista previa 9.9/9.7/9.7. Detalle en BITACORA.md.
> **27-12 14:49 UTC (caja):** Corte de la caja nueva (apagada): hora del turno corregida y conteo legible en teléfono y tableta. Falta su calificación. Detalle en BITACORA.md.
> **27-12 14:12 UTC (caja):** la caja nueva ya tiene su pantalla de Corte (apagada; misma lógica de cierre). Falta verla en capturas y calificarla. Detalle en BITACORA.md.
> **27-12 13:58 UTC (app móvil):** décima tanda completa en main, Android y iPhone/iPad, compila y pasa pruebas. Sigue: repetir capturas, accesibilidad, sin señal y vacías, y calificar por pantalla. Detalle en BITACORA.md.
> **27-12 13:26 UTC (caja):** en iPhone «Elegir asientos» ya se ve; corregido el robot de capturas para tocarlo. Falta ver la captura con asiento elegido. Detalle en BITACORA.md.
> **27-12 13:17 UTC (caja):** Puerta de la caja nueva corregida (aviso, tarjetas que se abren y fecha); falta ver y calificar Corte. Detalle en BITACORA.md.
> **27-12 12:57 UTC (caja):** menú del teléfono corregido y la prueba recorre las cuatro pantallas restantes con una sola sesión; falta su calificación. Detalle en BITACORA.md.
> **27-12 12:30 UTC (app móvil):** décima tanda de Android en main (21 detalles de 831 capturas, compila en verde); la de iPhone está en prueba y sube aparte. Sigue: capturas nuevas y calificar. Detalle en BITACORA.md.
> **27-12 12:28 UTC (caja):** caja nueva (apagada): tableta 9.4, computadora 9.2, teléfono 7.1 en Vender y Cobrar; sigue calificar Entregar, Buscar, Puerta y Corte. Detalle en BITACORA.md.
> **27-12 12:04 UTC (caja):** caja nueva (apagada) con letra de 18 y menú con color, decisión del coordinador que Adam puede cambiar; cómo volver atrás está en BITACORA.md. Falta medir la cuarta ronda.
> **27-12 11:45 UTC (caja):** taquilla del iPhone, «Elegir asientos» ya no queda bajo la barra; pruebas en verde, faltan capturas. Detalle en BITACORA.md.
> **27-12 11:36 UTC (caja):** segunda ronda de calificación de la caja nueva (apagada): tableta 7.4, computadora 7.2; corregido lo del teléfono y falta medir la tercera. Lo que choca con el diseño acordado lo decide Adam. Detalle en BITACORA.md.
> **27-12 11:12 UTC (caja):** primera ronda de calificación de la caja nueva (apagada): butacas legibles en oscuro, rótulos de zona de 48 px y letra correcta en las páginas fijas. Falta volver a medir. Detalle en BITACORA.md.
> **27-12 10:31 UTC (caja):** el arreglo del tope por correo pasó 60 de 60 ventas seguidas; falta publicarlo. Sigue la calificación de la caja nueva con las páginas fijas que deja `tactil.yml -f sistema=1`. Detalle en BITACORA.md.
> **27-12 10:15 UTC (caja):** la caja se frenaba al llegar al tope de boletos por correo cuando el comprador no daba el suyo; corregido en la API, sin publicar. Falta repetir 60 ventas y calificar la caja nueva. Detalle en BITACORA.md.
> **27-12 09:49 UTC (app móvil):** novena tanda en iPhone, iPad y Android (diseño nuevo siempre, letra grande, tableta). Android en verde; iPhone espera el CI de este commit. Sigue: capturas nuevas y calificar. Detalle en BITACORA.md.
> **27-12 09:38 UTC (caja):** caja web nueva (apagada): 15 de 15 pruebas completas, una de ellas al segundo intento (página en blanco al entrar; se mide con 60 repeticiones). Falta calificar. Capturas de iPhone en 52083608788 (en cola). Detalle en BITACORA.md.
> **27-12 09:17 UTC (caja):** caja web nueva (apagada): 14 de 15 pruebas completas pasan; corregidos «Ya cobré» acostado y el folio en tableta. Falta la tercera corrida con sistema=1 y calificar. Capturas de iPhone en 52083608788 (en cola). Detalle en BITACORA.md.
> **27-12 09:02 UTC (caja):** caja web nueva (apagada): la venta mixta funciona de principio a fin contra la API de prueba; corregidos el recibo y el teléfono acostado. Falta la segunda corrida con sistema=1 y calificar. Capturas de iPhone en 52083608788. Detalle en BITACORA.md.
> **27-12 08:47 UTC (caja):** iPhone, taquilla: zonas, plano y venta mixta corregidos, con pruebas en verde; faltan capturas (asiento y PIN del cierre). Caja web nueva: ver la corrida 52082589889. Detalle en BITACORA.md.
> **27-12 08:38 UTC (caja):** `tactil.yml -f sistema=1` prueba la caja web nueva de principio a fin, con una venta mixta; falta ver su primera corrida. En prueba, arreglos de iPhone (52079211059). Detalle en BITACORA.md.
> **27-12 08:29 UTC (caja):** caja web nueva (apagada): corregido Cobrar con el teléfono acostado. Falta una venta mixta contra la API y calificar. En prueba, arreglos de iPhone (52079211059). Detalle en BITACORA.md.
> **27-12 08:23 UTC (caja):** caja web nueva (apagada): pago mixto, aviso de apartado vencido y precio por forma de pago; falta una venta mixta contra la API. En prueba, arreglos de iPhone (plano con la zona ya elegida). Detalle en BITACORA.md.
> **27-12 08:09 UTC (app móvil):** octava tanda en Android (3D con un solo selector, tableta, letra 2.0, robot acostado). Compila y pasa pruebas; sin capturas nuevas. Sigue: repetir capturas de Android, revisar iPhone y calificar. Detalle en BITACORA.md.
> **27-12 07:13 UTC (app móvil):** séptima tanda (acostado, letra 2.0, tableta, íconos 3D). Compila y pasa pruebas; sin capturas nuevas. Sigue: repetir capturas de Android, revisar iPhone y calificar. Detalle en BITACORA.md.
> **27-12 07:05 UTC (caja):** taquilla de Android con letra 1.3 recorrida completa (40 de 40), con elección de asiento. Falta iPhone: corte, cierre y asientos (52069708381, en cola).
> **27-12 06:39 UTC (caja):** Android con letra 1.3 vende, cuadra y abre el plano; falta ver en capturas la elección del asiento (robot corregido).
> **27-12 06:38 UTC (caja):** caja web nueva (apagada): los cobros con tarjeta por devolver ya quedan anotados y detienen el corte. Antes de encenderla faltan precio por forma de pago, aviso de apartado vencido, mixto, venta sin red y corte a ciegas v2.
> **27-12 06:35 UTC (caja):** robot de iPhone corregido, sin compilar aún: lo compila su propia corrida de capturas de taquilla. Siguen en cola esa y la de Android con letra 1.3 (52063059960).
> **27-12 05:43 UTC (app móvil):** sexta tanda en Android y iPhone (encabezados y pies que se funden, selector en noche, acostado, letra 2.0). Compila y pasa pruebas; sin capturas. Sigue: capturas y calificar. Detalle en BITACORA.md.
> **27-12 05:30 UTC (caja):** Android con letra 1.3 cierra el turno y cuadra. Sigue: subir el arreglo del robot de iPhone (52062322979) y repetir su recorrido hasta el Corte; ver en Android «Últimas ventas» y la elección de asiento en teléfono.
> **27-12 05:15 UTC (API, solo pruebas):** el CI rojo de `4e6e2ffe` era por la hora (23:00 a 24:00 de México); corregido en dos pruebas con base. Siguen las capturas de taquilla: Android letra 1.3 (52058970353) e iPhone (52055678526).
> **27-12 04:49 UTC (caja):** el robot de Android ya ubica el teclado del cierre con letra grande; falta ver el turno cerrado así y las capturas de taquilla de iPhone (52055678526). Detalle en BITACORA.md.
> **27-12 04:17 UTC (caja):** iPhone: «Cobrar» ya no lo tapa la barra y la terminal no queda debajo del reloj; el recorrido de taquilla debe llegar al Corte. Sigue: capturas de taquilla en iPhone. Detalle en BITACORA.md.
> **27-12 04:06 UTC (caja):** el teclado del cierre de Android ya no se mueve con letra grande; caja vista con letra 1.3 y tableta. Sigue: captura del cierre, y en iPhone la barra que tapaba «Cobrar» (52051239014) y el Corte. Detalle en BITACORA.md.
> **27-12 03:38 UTC (app móvil):** quinta tanda en Android y iPhone (3D y QR en tableta, orillas suaves, letra grande). Compila y pasa pruebas; sin capturas. Sigue: capturas y calificar. Detalle en BITACORA.md.
> **27-12 03:40 UTC (caja y publicación):** `40d5eee0` publicada con el sí de Adam (ya usado). Caja de Android: ventas en efectivo, con tarjeta y mixta vistas en el emulador; cobro con letra grande corregido, sin capturas. Sigue: caja en iPhone (52044454996). Detalle en BITACORA.md.
> **27-12 03:05 UTC (app móvil):** cuarta tanda en iPhone (títulos grandes, íconos 3D, gráfica de siete días) y Android (formularios v4, Sala con arte). Compila y pasa pruebas en las dos. Sigue: capturas y calificar. Detalle en BITACORA.md.
> **27-12 02:45 UTC (app móvil):** tercera tanda en Android y iPhone (listas con desvanecido, ventas por día de siete días, 3D con barras oscuras, «Más» sin huecos). Compila y pasa pruebas en las dos. Sigue: capturas de teléfono, tableta y letra grande, taquilla en iPhone y calificar. Detalle en BITACORA.md.
> **27-12 01:20 UTC (app móvil):** segunda tanda de detalles en Android y iPhone (Marca, compra, Equipo, Editar evento, pantallas vacías). `e031f006` en verde en las dos. Falta: compilar este envío, repetir capturas, tableta, horizontal, letra grande y calificar. Detalle en BITACORA.md.

> **26-12 (app móvil):** Marca, Artistas, Promotores y Abonos en iPhone, y condiciones de reembolso en Android y iPhone. Las seis pantallas nuevas ya compilan en las dos (Android 52018303402, iPhone 52017907955). Falta: compilar este envío, capturas y calificar. Sin subir a pruebas internas. Detalle en BITACORA.md.

> **26-12 (servidor):** ficha de la organización por perfil y bitácora de las condiciones de reembolso, en main sin publicar (`7e51f56d`). Panel antes o junto con el servidor.

> 26-12-2026 22:18 UTC · claude-code (API) · Conciliación de pagos, cobros por devolver, permisos por perfil y avisos al publicar (`6b19368b`, `fbb3d871`, `871decc6`, `fc08c173`, `2ce2d16b`). En main, sin publicar. Detalle en BITACORA.md.
> 26-12-2026 22:16 UTC · claude-code (caja) · `cd87f4a4` publicada con el sí de Adam (21:25 UTC). Caja web nueva (`7fbe86c5`, apagada) y cajas de Android y iPhone (`e54adc75`) en main, sin publicar; CI, Android y iPhone en verde. Cliente de Prisma al día con `738db591`. Detalle en BITACORA.md.
> 26-12-2026 21:55 UTC · claude-code (respaldo) · Copia nocturna de la base fuera del servidor, una sola copia (la nueva borra la anterior tras leerse completa); restauración probada. Sin cambios de código. Detalle en BITACORA.md.
> 26-12-2026 21:05 UTC · claude-code (API) · Hora en 24 h en correos y PDF (`82dcbc08`); imágenes de fuera de los eventos copiadas a `/media` (`cd51b2fa`). En main, sin publicar. Detalle en BITACORA.md.
> 25-12 18:20 México · claude-code (módulos por perfil) · corrección en el Perfil por rol (detalle fuera del repo) (`a2c28d94`); Android visto con cada perfil, iPhone solo compilado. Las seis pantallas esperan el sí de Adam. Detalle en BITACORA.md.
> 25-12 17:40 México · claude-code (módulos por perfil) · Diseños de las seis pantallas que faltan en las apps, esperan el sí de Adam: https://claude.ai/artifact/KUBQuWqXp3F5PErZ7ShY2y. «Hoy» de Android corregido (`dc56669b`). Detalle en BITACORA.md.
> 25-12 17:36 México · claude-code (módulos por perfil) · Legales y créditos dentro de las apps (`1af874cf`), borrar cuenta con código en la web (`f370cd6c`), corrección de privacidad en la orden pública (detalle fuera del repo) (`119d242e`). En main, sin publicar. Faltan iPhone 51864616840, capturas por perfil y diseños de lo que falta en las apps. Detalle en BITACORA.md.
> 25-12 11:08 México · claude-code (precios) · `PRICE_BY_METHOD_ENABLED` apagado por omisión: main se puede publicar sin que cambie ningún cobro por forma de pago. Falta una condición de caja (detalle fuera del repo). Detalle en BITACORA.md.
> 25-12 11:01 México · claude-code (precios) · Precio por forma de pago en la API (migración aditiva 20261225180000, rutas `events/manage/:id/prices`). Falta: una condición de caja, panel, tienda, taquilla, Android e iOS. No usar reglas antes de cerrarla. Detalle en BITACORA.md.
> 25-12 05:30 México · claude-code (precios) · Diseño de taquilla en dos pasos (Cobrar, Confirmar) y `price-change.db` en verde en la CI. Espera el sí de Adam al diseño.
> 25-12 05:24 México · claude-code (precios) · `price-change.db` agregada al paso con Postgres de la CI (95 de 95 en local). El precio por forma de pago sigue esperando el sí de Adam al diseño.
> 25-12 05:10 México · claude-code (precios) · Cálculo del precio por forma de pago en `common/method-price.ts` con 21 pruebas, sin conectar al cobro; espera el sí de Adam al diseño. Dos huecos por cerrar al conectarlo (detalle fuera del repo).
> 25-12 05:00 México · claude-code (precios) · Diseño pulido del precio por forma de pago enseñado, espera el sí de Adam; rutas de precio solo ADMIN y SUPER_ADMIN (el promotor ya estaba bloqueado por `RolesGuard`). En main, sin publicar. Detalle en BITACORA.md.
> 25-12 07:12 UTC · claude-code (API inventario) · Soltar apartados desde administración: exige `eventId` (400), solo esa función, y nada con pago en curso (409 «Está pagando»); la ruta daba 403 a todos. En main, sin desplegar. Detalle en BITACORA.md.
> 21-12 12:18 · claude-code (visor 3D) · Robustez y presupuesto del paquete a0f38669: robustez 15/15 (con y sin realista), contexto-perdido --realista 4/4, triángulos por debajo del peor caso previo a la Ronda 9; fluidez en teléfono real sin medir. Detalle en BITACORA.md.
> 21-12 12:20 · claude-code (Android operación) · Zona horaria de la función: `timezone` (evento, luego recinto) en `taquilla/events`, `promoter/events` (+ `summary`), recibo de taquilla; taquilla web y Android (taquilla, puerta, promotor) dicen la hora del recinto y «hora de <ciudad>» solo con desfase contra CDMX, «Hoy» por el día civil de la zona (`137df624`, `aac5d803`). CI Android 50848961146 y capturas verdes. Notado: `willcall/lookup` sin zona; `round4-hardening.spec.ts` rojo por `94e38c56` (ajeno). Web hecho · API hecho (sin desplegar) · Android hecho · iOS lee los campos.
> 21-12 12:20 · claude-code (iPhone comprador v4, armado de TestFlight) · iOS 1.1.0 (4) armado, NO subido ni lanzado: `ios-build` 50859040372 en verde sobre `09fae20e` (3706 pruebas, 0 fallas); compilación final 50864472474 sobre `5da4ce64` (sin cambios de iOS después). Hora del evento por zona con nota solo por desfase, cobro con aviso de compra en proceso y «no se cobró» solo si el servidor lo confirma, `SystemBootTime` en el manifiesto de privacidad. Falta: lanzar `ios-testflight` (lo lanza la coordinación), capturas de iPad y horizontal (corrida 50861169796).
> 21-12 12:10 · claude-code (iPhone administración v4, rótulos del plano) · Rótulos del plano en main (`00537595`, 19 pruebas, `swiftc -parse`) y dentro del ios-build 50864472474 (sobre `5da4ce64`). Láminas de propuesta iPad (Hoy, Eventos, Órdenes: `sistema-v4/entrega-11a…11d`) esperan visto bueno antes de programar. Sigue: iPad v4, Bloquear lugares sin banda, fecha en un renglón, «Pasar a la zona» + 409, capturas iPad de Recintos y Crear.
> 21-12 12:30 · claude-code (iPhone taquilla/puerta/promotor v4) · «La venta sigue en proceso» (ORDER_PENDING) en la cola sin señal del iPhone (código en main, sin cobros reales ni producción): ya no sale como rechazo; queda en «Por revisar» con «No devuelvas el dinero ni cobres otra vez: se vuelve a enviar sola», se reenvía sola con la MISMA clave (15 s, 30 s, 1 min, 2 min, cada 5 min; el fallo de red también espera), «Reintentar ahora» con 5 s mínimos y sin doble envío, nunca «Ya la resolví». Cierre: pasados 15 min y 3 reintentos, y solo si es lo único que bloquea, «Cerrar con supervisor» pide el PIN de gerente (manager-pin/verify, ya existe), revalida la cola y cierra dejando la venta «Por revisar» con monto y folio; queda un control pendiente en el servidor (detalle fuera del repo). Cobro en línea con ORDER_PENDING = incierto, misma clave. Pruebas nuevas, sin compilar en local. Falta: pendientes de cola y cobro (detalle fuera del repo) y capturas. Web/Android: misma regla comunicada a a7e0611b34cfb8756. Detalle en BITACORA.md.
> 21-12 11:55 · claude-code (iPhone administración v4, rótulos del plano) · Regla de rótulos en función pura (`UI/Recintos/RotulosDeZona.swift`, 19 pruebas) y lienzo v4 conectado; EN LOCAL, SIN EMPUJAR (congelado `apps/mobile-native/ios`): al avisar que 50859040372 terminó, `git add` de `RotulosDeZona.swift`, `V4RecRotulosTests.swift` y `RecintoLienzoView.swift` y push junto con lo de ab40e664f472b4abf y a4438d57f77dc1f32. Después: Hoy/Eventos/Órdenes en iPad v4, mapa de Bloquear sin banda, fecha del detalle en un renglón, «Pasar a la zona» y 409, capturas de Recintos y Crear en iPad.
> 21-12 11:41 · claude-code (visor 3D) · Ronda 10 del dibujo realista, primera parte (bandera `realista` apagada): partido con vallas LED, mesa, bancas y marcador neutro; concierto con baño de color y haces; traza de cámara para pruebas de movimiento. Falta: tiras de movimiento, robustez completa y presupuesto. Detalle en BITACORA.md.
> 21-12 11:40 · claude-code (iPhone administración v4, tanda única) · Crear evento y Recintos corregidos en `e76e0f9c`, `6e2e5678`, `dfcdcda2`: «De pie · N» con aforo, «Falta el cupo por zona», rótulos de zona fuera del borde, mapa reajustado sin quedar bajo el zoom, hora y «hoy/mañana» en la zona del evento (`Event.timezone` > recinto > México; nota «Hora de Cancún» por desfase) con aviso al editar si no equivale a la del recinto, cartel con la fecha en su franja debajo del arte. CI: ios-build 50839404027 compila (6 fallos míos de espacio antes de «p. m.», arreglados en `dfcdcda2`), capturas 50839411092 en `capturas-v4\ios-admin\tanda-unica-50839411092\`. Abierto, congelado hasta el build verde de 1.1.0 b4: rótulos del plano pegados a la zona vecina (proponer nombre dentro de la zona de pie y a la izquierda de las de butacas); iPad de Hoy/Eventos/Órdenes sigue en el diseño anterior; falta «Pasar a la zona» y el 409.
> 21-12 11:30 · claude-code (iPhone taquilla/puerta/promotor v4) · Los tres 409 del cobro de Taquilla en el iPhone (código en main, sin cobros reales ni producción): `expectedTotal` en el cobro; hoja «El total cambió» (antes/ahora, misma `clientSaleId`, con tarjeta pide solo la diferencia o cancelar y devolver); pantalla completa «Devuelve $X al cliente» guardada en el teléfono (también en el Corte); «Esa venta no se completó» con clave nueva; la cola sin señal manda a «Por revisar» (nunca descarta ni reenvía con otra clave; código de `failures[]` o del texto). Archivos: `Data/TaquillaConflictosDeCobro.swift`, `UI/V4/V4TaquillaConflictos.swift`, `TaquillaCola/Logica/Ronda8`, `TaquillaCaja/VenderModelo/CobroView/CorteView/RaizView`; pruebas `TaquillaConflictosDeCobroTests.swift`. NO compilado en local: lo da `ios-build.yml`; dos revisiones en frío sin errores; sin capturas aún. Conocido: pendientes de cola y cobro (detalle fuera del repo).
> 21-12 11:30 · claude-code (tienda web, ronda 9c) · Capataz de las pantallas propias (360/1536 claro): 0.1 → 8.5/10; sin bloqueos. Cuerpo 16 px, títulos 44/64 (Buscar, Espera) y 72 px en 1536 (Reventa, Membresías, Abonos), fila de resultado con foto apaisada arriba, esqueleto de carga, enlaces de 44 px. Faltan Inicio, Evento, Lugares, Pago, Mis boletos y la matriz completa. Web hecho / API no aplica / Android no aplica / iOS no aplica.
> 21-12 11:40 · claude-code (API dinero) · Sin doble cobro ni dinero sin boleto, candidato `f14477d0` (nada en producción): reclamo atómico de lugares por orden, liquidación con el dinero ya cobrado sin interbloqueo ni lugares ajenos (`PENDING_REFUND` + auditoría + 409 «Devuelve $X»), cola sin señal de taquilla con `failures` aditivo, `expectedTotal` opcional también en taquilla. ORDEN DE PUBLICACIÓN: respaldo → migraciones `20261220120000_event_artwork` y `20261221100000_seathold_order_claim` → API nueva → `docker exec -w /app/apps/api bt-api pnpm holds:backfill-claims` (en seco, luego `--apply`) → tienda y apps (la API vieja da 400 a `expectedTotal`). Reversa: imagen anterior (columnas aditivas); revertir la API con la tienda nueva arriba rompe las compras. Detalle y qué NO funcionó en `BITACORA.md`.
> 21-12 10:35 · claude-code (visor 3D) · Ronda 8 parte 2 y Ronda 9 del dibujo realista (bandera `realista` apagada): vigía de contexto perdido (`contexto-no-creado`, 11/11), partido con cancha al 50 %, concierto con gradas en la misma penumbra que la pista, un solo rojo vino, sin franja de vidrio en el chico, pantalla enderezada desde asientos de lado y costuras en la butaca de enfrente. Detalle en BITACORA.md.
> 21-12 10:30 · claude-code (iPhone comprador v4) · Dinero y zona del evento: candado y llave únicos por intento, 409 por código (`HOLDS_IN_ANOTHER_ORDER` con `resume`, `ORDER_TOTAL_CHANGED` con `expectedTotal` nuevo, `ORDER_ACCESS_BUSY` se repite) y `together:false`/accesible (`a3a108a9`, `59209736`, `9d80a841`, `088697b6`); toda hora de un evento en la zona de su recinto con «hora de Cancún» fuera de México vía `Data/FormatoZonaEvento.swift` y `zona: TimeZone? = nil` en `Formato`/`FormatoComun` (`a26555ac`, `715c0179`). Abonos, Eliminar cuenta y sugerencias siguen en México; `FichaConEscena3D.swift:30` es del agente 3D. Build y capturas en Actions.
> 21-12 10:24 · claude-code (tienda web, ronda 9b) · Entrar en 390×844: el arte baja a ≈ 118 px (`--art-h` según `100svh`, de 112 a 190) y Apple/Google a 48 px para que quepan enteros sobre la barra (que empieza en 764); fichas proporcionales. Solo SCSS, sin captura todavía (pendiente de turno de navegador). Web hecho (sin ver) / API no aplica / Android no aplica / iOS no aplica.
> 21-12 10:35 · claude-code (Android operación) · Pago mixto repartido por el servidor: `paymentParts` en ventas recientes, buscar orden (`MIXED`), anular, `GET admin/orders/:id` y analítica/CSV por método; correo de la mixta; taquilla web y panel dicen «Mixto · $50 efectivo + $450 tarjeta» (`@boletera/shared` payment-label); Android usa el servidor primero y la marca local solo sin partes (`793e9c4e`, `b54c35c5`). Orden y `Payment` siguen guardando CASH por el total. Web hecho · API hecho (sin desplegar) · Android hecho · iOS: su agente ya lee las partes.
> 21-12 10:15 · claude-code (tienda web, ronda 9) · Entrar con Apple y Google (solo si el servidor los activa y la web tiene `GOOGLE_WEB_CLIENT_ID`/`APPLE_WEB_SERVICE_ID`/`APPLE_WEB_REDIRECT_URI`; `?social=simulado` en desarrollo; sin probar contra Google/Apple), títulos de la maqueta (Entrar 64/44, Membresías y Abonos 92/46, Reventa 92/48), Buscar en lista en el teléfono y buscador al ancho de la rejilla, Recomendado sin imágenes seguidas, Abonos sin año tapado y con el rango de las funciones, Reventa en Noche con filo. El API deja guardar funciones fuera de la vigencia del abono (aviso a a8bb47dd). Sin navegador; capturas y capataz pendientes. Web hecho / API, Android, iOS no aplica.
> 21-12 10:15 · claude-code (panel web v5, capataz del encargo «Falta tu sí») · Bloque 1: ronda 1 = 0/10, ronda 2 = 2.4/10; correcciones en `c16334fb` y `3269f845`; código viejo de /payouts retirado (`21ca2d53`). Faltan ronda 3 del bloque 1 y bloques 2-4 con capataz (espero el navegador del visor 3D); sin desplegar. Detalle en BITACORA.md.

> 21-12 09:55 · claude-code (tienda web, Entrar) · Entrar muestra las fotos reales de los eventos: cartel vertical si el evento trae arte, ficha apaisada 4/3 (`.lgCol img.hor`, `height:auto`) si solo trae su foto de siempre; degradado con logo solo sin eventos. Capturas de la ronda 8 (claro/oscuro, 390/1536) y comparación de títulos canon contra maqueta en `capturas-v4/web-tienda/ronda8*`; sin capataz todavía. Web hecho / API, Android, iOS no aplica.
> 21-12 08:50 · claude-code (iPhone Taquilla, Puerta y Promotor v4, correcciones) · Puerta: siete correcciones (claro sin velo ni píldoras oscuras sin cámara, título normal, botones planos `V4Boton`, verde de PASE en Entrada, «Admisión general», «N por confirmar», Dejar pasar apagado) en `463c930f`/`6e09c80d`; `BtEstiloBoton`/`BtPildora`/`BotonBT` dorado plano en Noche (`rellenoPrincipal`/`letraPrincipal`) y Corte del iPad de pie en una columna (`TaquillaMostrador.corteEnDosPaneles`) en `23a19a93`; build verde 50818660080; capturas Puerta 50814102776 y Taquilla 50818666134 en cola. Sin tocar validación, offline, dinero ni permisos.
> 21-12 08:41 · claude-code (visor 3D) · Ronda 8 del dibujo realista, primera parte (bandera `realista` apagada): sentado con la misma gente con volumen a contraluz y butacas con luz rebotada; concierto con cámara baja y foso apagado; arena de partido con piso, butacas de cancha y marcador mate; recinto chico sin franja negra ni cabeza enorme y banco/micrófono opacos. Falta verlo en captura y arreglar `contexto-perdido`. Detalle en BITACORA.md.
> 21-12 08:28 · claude-code (tienda web, Evento/Lugares/Pago) · Pantallas v5 en main (`b8439992`…`738c4c46`): plano con colores de zona vivos y repintado al llegar los tonos, 3D `realista` con un solo interruptor (`NEXT_PUBLIC_VISOR_REALISTA=0`, `lib/tienda/visor.ts`), Elegir lugares en teléfono con zonas plegadas y barra fija con zona/cantidad/total, Pago con «Aplicar» junto al campo y asientos en un renglón; capataz parcial: Lugares 10, Pago 10, Evento 8.8 (`imagen-se-funde`). Sin medir tras las notas del 21-12. Dinero/apartado (`4b78ad57`, `401d84d8`, `912a0cc4`): candado único Pagar/Reintentar, una llave de idempotencia por huella (tarjeta→SPEI→tarjeta no la pierde; se suelta solo con orden FAILED/CANCELLED; repetición con otro total se decide por estado, `2c057c0a`), cotización con método y meses, aviso «No hay lugares juntos» y «Necesito un lugar accesible» (sin navegador); falta conectar el 409 de lugares ya en otra orden y `accessible` en el apartado cuando la API los entregue. Falta: ver en pantalla B.1 (orders/cuenta, en main `60b80392`/`9d6e8b65`, sin probar), matriz completa, `artwork` real. Detalle en BITACORA. Hora por zona del evento (`31efd587`, `f7ef9b43`): la tienda lee la hora en `Event.timezone` (luego `venue.timezone`, luego México) y dice «hora de Cancún» solo si no es Ciudad de México; sin ver en el navegador.
> 21-12 08:05 · claude-code (visor 3D) · Ronda 7 del dibujo realista (bandera `realista` apagada por omisión): capas Precio (color de zona vivo, VIP oro) y Ocupación (libre champaña, ocupado apagado) con gente solo en ocupadas; rótulos de arena anclados a su sección; marcador sin cifras; foso del concierto lleno con recortes de personas; pelo variado; cabezas de enfrente fuera de los músicos; `aria-pressed` en Niveles. Verificado: tsc, node --test 72 (71 + 1 omitida), robustez --realista 15/15 (normal 14/15: contexto-perdido intermitente con la máquina cargada, también en HEAD), mandos 6/6, build --check 0. Peor caso medido: pista alejada con gente 193 k, arena de partido 239 k triángulos (SwiftShader). Pendiente: sin medir en teléfono real. Detalle en BITACORA.md.
> 21-12 07:58 · claude-code (tienda web, ronda 8 del capataz) · Buscar/Entrar/Reventa/Membresías/Abonos/Espera al canon de tienda: bloqueos del informe r1 corregidos (traslape del «Ver», CLS de Buscar, riel `data-scroll-x`, sin «…», turno de espera en servidor), escala única de letra/espacios/título, campos 3:1, zonas táctiles 44 px, banda 3D con renders del visor realista; tsc/eslint/40 pruebas verdes; falta corrida del capataz y capturas (turno de navegador). Ver BITACORA.md.
> 21-12 07:52 · claude-code (Android operación) · Corte de la taquilla en una columna a todo el ancho en tablet vertical (dos paneles solo en horizontal: `Disposicion.corteDosPaneles`, con prueba) y «Actualizar» en la cabecera junto al título en vez de renglón propio; solo presentación (`ddbe55f2`). Build 50809589221 verde y capturas de teléfono, tablet vertical y tablet horizontal revisadas (ronda9). Web no aplica · API hecho antes · Android hecho · iOS pendiente.
> 21-12 07:50 · claude-code (panel web v5, bloques 1-4) · Clientes/Compradores/Liquidaciones/Reembolsos/Equipo/Campañas/Reventa/Pagos/Membresías/Abonos/Salas y accesos/Sala/Automatizaciones/Contenido del sitio en main (`f9e09bd2`, `692fa797`, `3afc73f3`, `78a8c8fe`); API aditiva `/admin/customers*` y `/admin/resale/listings`; tsc 0, 131+20 pruebas; **sin capturas ni capataz** (navegador ocupado por la tienda); a8bb: 1 línea en `_v5/rutas.ts` (`esRutaListaDinamica`) y conectar `FasesSeccion`; sin desplegar
> 21-12 06:10 · claude-code (arte automático) · Carteles sin foto: `fitBlock` nunca parte una palabra (≤4 renglones, «…» solo al final; hoja `hoja-carteles-v1.png`) y el respaldo por reglas lee título/zonas/recinto de una frase de promotor (`ece6af3a`, 242 pruebas verdes). El mosaico partido de la captura es `CartelTipografico` de la app (V4Imagen.kt), no del API: avisado, no tocado. Sin producción; capataz no corrido.
> 21-12 07:30 · claude-code (iPhone administración v4) · Crear evento (110-121, 136) y Recintos y mapas (122-135, 137, 138) en SwiftUI v4, más Hoy/Eventos/Órdenes/Reportes/Editar/Publicar: `e0113ca2`, `09746ca6`, `073a214c` (faltaba `atajoIA` en el modelo; el build no compilaba desde `e0113ca2`). ios-build 50805657178 compila; 3,536/3,537 unitarias (la que falla es de Promotor, `porHora`). Capturas admin: run 50810680516. Archivos nuevos: `UI/V4/V4AdminRecintos*.swift`, `V4AdminRecinto{Plano,Crear,Bloquear}.swift`, `BlackTicketTests/V4AdminRecintosLogicaTests.swift`; `RecintoLienzoView` con estilo v4 opcional. Sin publicar.
> 21-12 07:15 · claude-code (Android operación) · API aditiva `6634032a`: `hourly` en `GET promoter/events/:id/summary` (hoy y 7 días anteriores por hora de México) y `zoneName`/`zones` en `recentSales` de `GET taquilla/session/summary`; un cajero TAQUILLA ya no lee el turno de otro (403). Android (`2eee956a`, `508bf753`, `35110c03`): Ritmo de venta con curva y chip, «2 × Platea baja» en el Corte, franja de zona completa, Promotor sin «Exportar», Puerta sin ceros y Corte de tableta con Cortesías y Por enviar en columna. Build 50802358472 verde; capturas 50802429034, 50802445512, 50805575922. Nada a producción; falta desplegar el API. Web: no aplica · API: hecho · Android: hecho · iOS: pendiente (contrato enviado a ab40e664f472b4abf).
> 21-12 07:00 · claude-code (iPhone comprador v4) · Láminas 83-89 (sin mapa, desglose, agotado, lista de espera, aviso con anillo, vencido), letra grande en Pago/Inicio/Perfil/Compra terminada, 3D realista encendido con interruptor único `Visor3DEstilo.realista` (Visor3DPuente.swift) y botón «Ver el plano» en el aviso del 3D; API `claimWindowSeconds` aditivo. Builds verdes hasta `26dead36`; lo posterior sin compilar aún (runners saturados). FPS/calor/memoria del 3D sin medir (CI sin WebGL). Auth 24-26 pendiente.
> 21-12 06:50 · claude-code (visor 3D) · Ronda 6 del dibujo realista (bandera `realista` apagada por omisión): sentado con siluetas rellenas y butaca de enfrente a un quinto, butacas rojo vivo, arenas de frente con la pista llena de gente, «Cancha», recinto chico sin barras sueltas; el visor baja solo de calidad (mide de nuevo tras cada bajada) y cae al dibujo de siempre sin WebGL o memoria; capas Precio/Ocupación/Vista legibles. Verificado: tsc, node --test 71, robustez 15/15 (también con --realista), mandos 6/6, build --check 0. Pendiente: sin medir en teléfono real; web e iPhone encienden la bandera. Detalle en BITACORA.md.
> 21-12 06:40 · claude-code (tienda web, pantallas nuevas) · Marco común + Buscar, Entrar, 404/error, Reventa (+vender/pago), Membresías (+pago), Abonos (+pago) y Lista de espera en el diseño v5; sin publicar. tsc/eslint/40 pruebas verdes; faltan capturas y capataz (turno de navegador). `Marco`, `Campo`, `PagoCheckout`, `PantallaEstado` en `components/inicio/`; datos en `lib/inicio/marco.ts`.
> 21-12 06:35 · claude-code (listas web v5, ronda 5) · Eventos/Órdenes/Reportes: cuadre 82/84 = dos compras de prueba (cifra única `ventaDeVentana`), escala 12·14·16·24·32 con a8bb, filas de 48 px, enlace de folio en toda la celda; capataz Órdenes+Reportes 9.5, Eventos 9.2 (resto: «Modo día del evento» primario en oscuro y 64/67 px, del marco); commits `7e1e4977` y `18ce9eea`; sin desplegar
> 21-12 06:15 · claude-code (Android operación) · Ronda 7 de Taquilla, Puerta y Promotor (build verde 50795481980 sobre `d35466ed`; capturas 50782958322/50782976853/50782996386/50786154383/50786172264/50792486746/50795496859 en `capturas-v4\ronda7`): Perfil de la Puerta hereda su piel Noche (`V4GrupoAdmin(heredarPiel)`, commit aparte `49923812` con el visto bueno de a7f93e52553c04304), horas de la Puerta a 24 h (`Hora12.formato24`), En vivo sin gráfica vacía, Cobrar con billetes sugeridos desde $1,000 (`opcionesEfectivoRapido`, máximo tres), «Compartir evento» y «Ventas en CSV» al final del contenido del Promotor y zonas altas con el arte del evento en Vender de tableta (`TarjetaDeZonaGrande(alta, arte)`). Solo presentación. Quedan sin hacer (API): «Ritmo de venta» por hora y nombre de zona en el Corte. Web: no aplica · API: no aplica · Android: hecho · iOS: no aplica.
> 21-12 06:10 · claude-code (tienda web, Inicio ronda 6) · Inicio a 844×390 (buscador sin cortes, chips en una fila, precio alineado) y encabezado y pie de todas las páginas en Geist (`app/fonts.ts`, `SiteHeader`, `SiteFooter`; Roboto ya no sale ahí). Capataz oscuro de matriz completa 10/10; el claro quedó pendiente por un error de compilación ajeno en `venue-3d`. Sigue el encargo FALTA-TU-SI (buscar, entrar, 404, reventa, membresías, abono, lista de espera).
> 21-12 06:05 · claude-code (iPhone Taquilla, Puerta y Promotor v4) · Las tres apps del equipo con el sistema v4 en `apps/mobile-native/ios` (`UI/Taquilla`, `UI/Puerta`, `UI/Promotor`, `UI/V4/V4Taquilla*|V4Puerta*|V4Promotor*`; solo presentación). Último: `1c9f764d`; ios-build 50788484455 verde (3496 pruebas). Hecho: seis correcciones de la Puerta (letra ancha, En vivo con aro y dos tarjetas, Buscar parejo, Perfil con `estiloV4` opcional en `PerfilEquipoView`, píldora en dos renglones, palomita grande), hora de 24 horas con `V4Hora.a24` en las vistas (los datos siguen en 12 h), PIN de gerente, zona con «Quedan N». Pendiente: ver las recapturas (runs 50791108030/50791113620/50791119093/50791124537) contra el diseño; iPad Escáner no rediseñado; Escáner acostado con cámara sin ver. Detalle en BITACORA.md.
> 21-12 05:50 · claude-code (visor 3D) · Ronda 5 del dibujo realista (bandera `realista` apagada): público de colores en general, pantalla recta (corrección de convergencia vertical), filo cian fino y encuadre sentado, elenco por categoría (música / comedia / vacío) y escenario propio en arena, butaca lejana de 10 triángulos y gradas aligeradas: arena de 17,599 en 627 k → 258 k triángulos, Metropolitano 134 k → 65 k. Verificado: tsc, node --test 70, robustez 13/13, mandos 6/6, build --check 0. Pendiente: pasar `categoria` desde web/apps; sin medir en teléfono real. Detalle en BITACORA.md.
> 21-12 05:40 · claude-code (web Inicio v5, ronda 5) · Inicio web: carteles con altura del contenido (foto 4:3 mínimo, texto completo debajo, título a 3 renglones), fecha y hora en el texto y no sobre la foto, categoría omitida si el título ya la dice (`categoriaEnTitulo`), héroe de teléfono compacto con poca altura y buscador entero sobre la barra (o entero debajo en pantallas muy bajas). tsc, eslint y 38 pruebas en verde; capataz solo teléfono claro y oscuro 10/10 automático; falta la matriz completa de 11 anchos.
> 21-12 05:30 · claude-code (listas web v5, oscuro) · Listas web: causa única del gris claro en oscuro (`--v4-sunk` y `--v4-ok` de `ListaRoot` valían también de noche; ahora solo en claro), tira «Próximas fechas» del teléfono con fechas completas (6 por pantalla, 5 a 360 px), axe de etiqueta en cero, controles de 40 px con ratón, CSV secundario (commit `5f982dd3`). Capataz ronda 4 claro+oscuro: Eventos/Órdenes 4/10, Reportes 6/10, sin bloqueos; NO desplegado. Quedan del marco (a8bb): submenú a 2 y 4 px a 1180, segundo primario «Modo día del evento» en oscuro, «Saltar al contenido»; del canon: tamaños de letra, rejilla, título, filas. Detalle en BITACORA.md.
> 21-12 05:20 · claude-code (web Inicio v5, ronda 4) · Inicio web: héroe del teléfono de pie con la foto arriba (orilla recta de 1 px) y el texto debajo sobre base sólida (CSS en `inicio.module.scss`, rejilla de una celda para que el alto sea el de la diapositiva más alta); el segundo cartel de la tira asoma 72 px; días de «Esta semana» en una fila que se desliza (`data-scroll-x`); «Desde tu lugar» con marco claro de 3 px. Capataz claro 10/10 y oscuro 10/10 automáticos (informes `2026-12-21_0504` y `_0509`), sin tsc esta ronda. Commits `247a1359` y el de bitácora.
> 21-12 05:40 · claude-code (arte automático) · Hoja B corregida (commit `4f8006dc`): el rótulo «Carlos Rivera en vivo» era un error del arnés, el caso real es «Daniel Rodríguez en concierto» (fuente tipografía, 8 homónimos ofrecidos y ninguno aplicado); prueba de que el título del cartel == el del evento en los 8 casos (`fixtures/lecturas-ia.json` campo `evento`) y de que un homónimo no escribe su nombre; el aire del acento bajo el rótulo cuenta cualquier renglón («AMÉRICA»). 176 pruebas verdes. Sin producción; capataz no corrido.
> 21-12 04:59 · claude-code (arte automático) · Corrección del ícono de Boaventura (`38d110de`): consenso de lecturas de la IA (2 o 3, la cabeza que ve una sola se descarta), «misma fila» medida en cabezas y regla del ícono con un protagonista = cabeza 40-60 % del alto (`planIconCover`); pruebas con las lecturas reales de los 8 casos (`fixtures/lecturas-ia.json`, `art-lecturas.spec.ts`); 175 pruebas en verde; cinco corridas de Boaventura equivalentes en `datos/.../arte-boaventura/resultado/boaventura-5-corridas-iconos-v10.png`. Nada desplegado.
> 21-12 04:55 · claude-code (visor 3D) · Hito 4 del dibujo realista (bandera `realista` apagada): escenario horneado en Blender (piso con luz y reflejos + elenco recortado e iluminado en una sola malla), público de 28 personas horneadas con filo, butaca de enfrente sin cinchos, luz de sala; sin `ContactShadows` en realista y fusiones: portada 120→44 llamadas y 275 k→134 k triángulos, sentado 128→48 y 332 k→162 k, arena de 17,599 en 627 k (blanco 350 k, pendiente). Verificado: tsc, node --test 64, robustez 13/13, mandos 6/6, build --check 0. Sin medir en teléfono real. Detalle en BITACORA.md.
> 21-12 04:55 · claude-code (web Inicio v5, ronda 3) · Inicio web: arreglos del coordinador (844×390: «Lo que viene», banda del recinto con texto en columna sólida, héroe sin texto sobre el artista; carteles con foto de siempre de orilla recta y filo; filo en héroe y asiento 3D; oscuro con un solo primario). Capataz claro 9.5/10 (informe `C:\dev\datos\capataz\black-ticket-inicio\2026-12-21_0437\INFORME.md`) y oscuro 9.4/10; quedan solo `imagen-se-funde` a 390 en el héroe (botones sobre el filo) y un cartel semi-fuera de pantalla. Detalle en BITACORA.md.
> 21-12 04:50 · claude-code (listas web v5) · Eventos, Órdenes y Reportes del panel web con el diseño v5 (`/events`, `/orders`, `/reports` en `apps/admin/app/(platform)`, compartido en `_listas/`) y `GET /admin/reports/sales-daily` + `total` en `GET /admin/orders` (commits `98459c1b`, `7de93898`, `f2852a27`, `58edd419`, `c4c0bb71`). Capataz ronda 3: Eventos/Órdenes 0/10 (3 bloqueos corregidos después), Reportes 3.6/10; lo que queda es del marco (a8bb) y del canon; NO desplegado. Android e iOS admin: pendiente consumir `sales-daily` y `total`. Detalle en BITACORA.md.
> 21-12 04:30 · claude-code (arte automático) · Arte automático del evento cerrado en `apps/api/src/modules/event-art` (commits `609f4f8e`…`03dacf86`; últimos: `aceb80ce` título del promotor, sin banderas ni escudos y «A vs B» sin foto, `4f176321` segunda lectura de la cara, `03dacf86` aire sobre el cabello, acento y lugar en un renglón): Commons abierto se aplica solo, Deezer/Apple solo se ofrecen con `confirmRights`; siete recortes + escenario tipográfico; `artwork Json?` en Event y Artist (migración `20261220120000_event_artwork` solo en la base local); `pnpm art:backfill` (`--apply` solo local); contrato en `docs/ARTE-DEL-EVENTO.md`. 162 pruebas en verde, hojas en `datos/.../arte-boaventura/resultado/hoja-casos-v9-*.png`. Falta: volumen persistente de `ART_DIR`, aplicar la migración en producción, token/presupuesto de la puerta de IA para `boletera` (+ fila en `IA-CLAUDE.md` §7), ver el panel y la web en navegador, capataz 10/10, que Web/Android/iOS lean `artwork`. Nada desplegado.
> 21-12 04:35 · claude-code (Android operación) · Taquilla, Puerta y Promotor Android con el diseño v4 (pantallas 08-10, 53, 54, 55, 67-69, 79, 94, 95): riel flotante de cristal con el logo (`ui/v4/V4TaquillaRiel.kt`) en Taquilla y Puerta, Vender sin cabecera acostado, escáner en cuatro formas, Corte con un chip de turno y ventas con ícono del método, cierre por billetes y Turno cerrado (68, 69), hojas debajo de la barra de estado. Commits 257150c4…a961f67f en main; `android-build.yml` verde en `3a62ce7d` (50775213167); capturas ronda6 (50776059772, 50776077218, 50776094612, 50776112244) en `datos/.../capturas-v4/ronda6`. Pendiente: 08 Cobrar (teclas de método dentro del Total), 55 Promotor (campana y gráfica de ritmo), 69 solo se captura en vertical. API: `ticket`, `image`, `bannerImage` y `totalQuantity` ya leídos y opcionales. iOS lo lleva otro agente.
> 21-12 04:15 · claude-code (web Inicio v5, ronda 2) · Inicio web: 8 correcciones de diseño (campos con borde 3:1, escala de letra fija 14/16/20 + tokens de título, «Entrar» secundario en el héroe, imágenes sin estirar, «Esta semana» por cantidad en `lib/inicio/rejilla.ts`, miles con coma con `numero()`, texto de cartel sobre base sólida, héroe del teléfono sobre la barra); 37 pruebas, tsc/eslint/prettier en verde; capataz matriz completa 6.9/10 (0 menores, 8 graves = `imagen-se-funde` intencional; 1 bloqueo en la ficha del evento, ajeno), informe `C:\dev\datos\capataz\black-ticket-inicio\2026-12-21_0359\INFORME.md`. El render 3D no se tocó. Detalle en BITACORA.md.
> 21-12 04:05 · claude-code (visor 3D) · Hito 3 del dibujo realista (bandera `realista` apagada): azul de teatro desaturado con degradado y caída a los lados, proscenio ámbar, público con filo solo de arriba (atenuado con la distancia) y cuello/hombros en sombra, cabezas cercanas en penumbra, butaca de enfrente oscura con costuras (sin triángulos extra), plafones y cornisa en el techo, encuadre más cerrado (sala 1.15× el ancho; músicos a ±5.4 m), `publicoAmbiente` 0–1 opcional y SOLO en la vista general sin nada elegido (sentado o con asiento/zona/cámara = 0). Presupuesto: portada 101 llamadas/275 k tris/54.2 MB, sentado 109/332 k/58.4 MB (llamadas sobre la meta de 80). Robustez 13/13, mandos 6/6, node --test 63 bien/1 omitida, tsc limpio, bundles iguales. Butaca GLB y casco GLB analizados, NO integrados. Fps: sin medir en teléfono real. Nada de esto va a producción ni a tiendas hasta el sí de Adam. Muestra en `datos/.../visor-real/hito3`. Detalle: BITACORA 21-12 04:05.
> 21-12 03:40 · claude-code (visor 3D) · Hito 2 del dibujo realista (bandera `realista` apagada): sala oscura (nogal casi negro, dos líneas cálidas, piso negro), `EscenarioSala.tsx` (cicloramas, cortinas, trusses, haces, siluetas) con pantalla 2.4:1 de arte del evento (campo opcional `arte` de `cargar`, README del visor), vista general DENTRO de la sala sin vacío, sentado con el respaldo de enfrente al ~11 % (`aimSeatViewRealista`, probada), público a contraluz sin brazos arriba ni halos, etiquetas que no tapan. Presupuesto Metropolitano media 95 llamadas/300 k triángulos (antes 132/346 k). robustez 13/13, mandos 6/6, node --test 64 (63 pasan, 1 omitida), tsc limpio, bundles iguales (2,011 KB; 763 KB gzip). Muestra en `visor-real\hito2\`. Pendiente: medir en teléfono, arena 17,599, `Visor3D.kt` vedado hasta el sí de Adam, nada visual a producción sin su sí.
> 21-12 08:55 · claude-code (web Inicio v5) · Inicio web v5 en `apps/web` (`/`, `components/inicio`, `lib/inicio`; solo el Inicio): datos de la API de siempre, `artwork` por variante `clean` con foco y crédito, estados completos, claro/oscuro, teléfono con barra inferior propia. Lo provisional (renders 3D del recinto, id de icono por categoría) vive en `components/inicio/ranuras.ts`. Banco de estados `/inicio-casos` solo en desarrollo (usa `public/_casos`, excluido de Git). Pruebas: `pnpm --filter web test` (30). Capataz final 2.5/10 por excepciones de diseño que decide Adam (campos sin borde, canon de tamaños, 2 primarios a 2560+, imagen de respaldo); nada desplegado. Falta: capturas con `artwork` real cuando la API lo sirva y el visto bueno de Adam.
> 21-12 02:10 · claude-code (visor 3D) · Hito 1 del dibujo realista (bandera `realista` apagada): público solo en butacas vendidas (`Publico.tsx`, recortes de ExperienceBT en `src/arte/gente.ts`), escenario sobrio encendido, cámara por rumbo/cabeceo con respiración, video cuadro por cuadro con reloj virtual en `foto.mjs`; `primerCuadro` ahora trae `n` y se re-arma por lienzo (contrato en el README del visor; la parte Kotlin de `ControlVisor3D` la hace el dueño de Visor3D.kt, no yo). Muestra: `datos/.../visor-real/despues/hito1-metropolitano.mp4`. Falta: casco GLB y 360 de Blender, AO horneado, presupuesto con 17,600 asientos, otros recintos; nada visual a main hasta el sí de Adam.
> 21-12 01:25 · claude-code (visor 3D) · Visor web: el 3D vuelve a dibujar al volver a verse la portada (plazos de contexto solo con la página visible, rearma sin bajar calidad y reenvía `listo`; pruebas `oculto-*`), nivel «ligero» automático para GPU por software o débil (densidad 1, sin efectos, dibujo bajo demanda, apagado fuera de pantalla; `ligero` opcional en `cargar`), export de butacas del Metropolitano en `material\tiempo-real` y dibujo `realista` apagado por omisión. Verde: robustez 12/12, mandos 7/7, node --test 60/0. `lint:movil` rojo por Kotlin ajeno. Falta verlo en iPhone/Android reales. Ver `BITACORA.md` 01:25.
> 21-12 00:50 · claude-code (capturas Android) · Capturas Android en `android-ronda1\LISTA.md` (20 defectos, notas por pantalla) y `android-ronda2`; 6 corridas (50713588043…50734216304), scripts hasta `5a169368`. Admin, Promotor, Puerta y Taquilla vistos; comprador y compra se congelan en el emulador (ficha de Gala): sin ver 3D de ficha, Elegir lugares ni Desde tu asiento del comprador. Siguiente: repetir solo ese tramo (guion ya corregido, no corrido). No se lanzaron más corridas por orden de la coordinación.
> 21-12 01:15 · claude-code (capturas iPhone) · Ola 6 hecha: 4 corridas en éxito (50738953912, 50738963332, 50738973287, 50738983121) con el capturador `8d02a1cb`; PNG en `datos/.../ios-ronda1/w6-*`, defectos en `LISTA.md` OLA 6; Editar evento ya no cierra sesión; falla clave: la ficha no vuelve a dibujar el 3D tras cerrar el mapa.
> 21-12 00:10 · claude-code (iPhone comprador) · Visor 3D puente 1.2 en main (`06bfcee9`): `camara`, `enfocarZona`, `ocultar`, `escena`, `alTocar('zona')`, `movimientoReducido` (aditivos, README nuevo en `apps/mobile-native/visor3d/`); iPhone con eventos y `ControlVisor3D` nuevos, Android solo necesita el `visor3d.js` y leer eventos (`Visor3D.kt` sin tocar). Verde: `mandos.mjs` 7/7, `robustez.mjs` 5/5, `node --test` 56/0, ios-build 50737515622 (3,281 pruebas). Presupuesto medido con `pruebas/presupuesto.mjs`: ~1.25 M de triángulos y ~118 llamadas por cuadro con 579 asientos (tapiz de butaca = 888 triángulos). Falta: ver el 3D en iPhone real, nivel de detalle para recintos grandes y el cambio de fondo del dibujo (otro frente).
> 20-12 23:50 · claude-code (capturas iPhone) · Capturador adaptado al 3D de portada y Elegir lugares (`CapturasUITests+ElegirLugares.swift`), taquilla con plano en «Gala en el Foro», Equipo, Sala y Accesos solo lectura y comprobación de sesión al Editar evento; sin Swift local, la prueba es la corrida de capturas.
> 20-12 23:20 · claude-code (iPhone operación) · iPhone Taquilla/Puerta/Admin/Promotor/Recintos: rediseño 09-12 hecho y pausado; arreglos de la ronda 1 (Editar evento sin cerrar sesión `7919db37`, barra de cobro `d078ac58`, cifras `c265fcf5`/`2e11a989`, Puerta `c1966f23`, Por entregar `374bea87`); paridad Android: aviso sin señal con asiento `84844708` (el iPhone nunca encoló asientos), Equipo por rol del API `02bcf625`, «¿Descartar?» `02bcf625`, Sala y Accesos del promotor `eeea0379`. `ios-build` VERDE en `eeea0379` (corrida 50732860368, 3269 pruebas, 0 fallas). Pendiente: invitaciones pendientes y Promotores › alta en el iPhone; capturas nuevas.

> 20-12 22:45 · claude-code (iPhone comprador) · 3D: causa = troika (worker de blob) bloqueaba el Suspense de la escena; arreglado y con contexto recuperable (`83f951cc`, `f8dc6475`, prueba `visor3d/pruebas/robustez.mjs`); cupón en el pago iPhone (`3313b9b8`, verde 3207); ronda 1 de capturas (`9bb396ad`, corrida 50730156488). Rediseño 01-04 en main, 05-08 sin tocar (pausa). Falta verificar el 3D en capturas nuevas / iPhone real.
> 20-12 22:55 · claude-code (Android operación) · Función sin rediseño, Android VERDE (50730443989 en `492407c8`): elegir lugar exacto en taquilla (plano + lista, `seatIds` en holds y checkout, asiento ganado por otro regresa a elegir; sin señal NO se vende asiento exacto), Entregar con «Por entregar» (q vacío, cae al buscador si el servidor responde 400), Órdenes con filtros en dos renglones, Equipo sin acciones que el rol no puede (403) y con aviso antes de perder lo escrito, ajustes de zona del editor de mapas y alta de promotor con aviso, y Sala/Accesos del promotor (hojas en Perfil; gestión, IA, ver contraseñas y altas en lote siguen en la web). Falta: iPhone (Sala/Accesos y rol de Equipo), 3D desde el lugar exacto, capturas. Ver `BITACORA.md` 22:55.
> 20-12 22:40 · claude-code (capturas iPhone) · 4 olas de capturas reales del iPhone y `LISTA.md` en `C:\dev\datos\proyectos-claude\black-ticket\apps-2026-12-20\ios-ronda1\` (20 defectos). El 3D no dibuja en el simulador del runner (WebGL perdido + worker de troika); con b7788cc4 la ficha cae al plano con aviso. Capturador adaptado al rediseño (forma de pago en la hoja de cobro, pase de Puerta que se cierra solo). Sin capturas nuevas de Admin/Promotor/Puerta/Taquilla (corridas canceladas por la pausa); «Editar evento» del admin sin verificar. No se lanzan más corridas.
> 20-12 22:25 · claude-code (acceso) · Android: cupón en el pago (`calculateCart` y `createOrder` con `promotionCode`, se quita si no descuenta, frena el pago si la cotización falla), `pagar()` con `textoDeFalloDePago`, Scaffold con `displayCutout`. Baja sin correo conocido: pide el correo (Android e iPhone; el API prueba el código contra el correo de la cuenta). iPhone: Entrar con teclado aparta Apple/Google; datos del cupón listos (`CuponLogica`, `validarCodigo`) pero SIN campo en `CheckoutView`. Android verde (50725260610), iOS verde (50724760080, 3,191 pruebas). Ver `BITACORA.md` 22:25.
> 20-12 21:55 · claude-code (Android operación) · Con el rediseño en pausa: formularios que preguntan antes de descartar (Crear evento, hojas de edición, meta, cupones, fases, tipos, artistas, abonos), una hoja a la vez (comprador→orden, reembolso→orden), «Revisando…» ya no se queda; promotor con «Ventas por zona» (matriz de la web). `7c2e0574` verde (50723609219). Falta: asientos en taquilla y Sala/Accesos del promotor. Ver `BITACORA.md` 21:55.
> 20-12 21:45 · claude-code (Android operación) · Rediseño EN PAUSA por orden del coordinador. Quedó subido: tema Marfil de taquilla + RECHAZO #991B1B (`957edef5`), 09 Vender (`f9c47d27`), 10 Cobrar (`c04aa5f2`). La corrida de `c04aa5f2` solo falló `PuertaVeredictoUiTest` (luminancia del rojo, 0.11 → 0.08, corregida). 11 y 12 NO se tocaron. Sigue lo funcional: asientos en taquilla, hojas apiladas, formularios con «Listo», paridad web (matriz del promotor, Sala/Accesos). Ver `BITACORA.md` 21:45.
> 20-12 21:10 · claude-code (Android operación) · Ronda 2 con capturas reales: 401 de una ruta no cierra la sesión (`sesionRenovada`), «Agotado» en vez de «Inventario bajo», Orden con datos primero, Evento con título y pestañas debajo y sin «Esperado 0 %», cambios sin sentido como «Antes: $60», sin «−$0», Conciliación en español con qué hacer, Taquilla sin total repetido ni jerga. `14ab914d`, `5321686e`; corrida de `a61d3460` verde, las de `332f82e8`/`1b341d4e` caen por duplicados del comprador (`textoONulo`, `fechaConAnio`), no de estos cambios; pendiente una corrida con el tronco compilando.
> 20-12 20:50 · claude-code (Android operación) · Taquilla «Cambiar boletos» (`taquilla/exchange`), cambio en efectivo destacado, «Registrar entrega», hora en CDMX, retiro tope; Puerta con respaldo en 429/5xx, dos QR, cámara sin arrancar, «No pasa», código escrito sin callejón; Admin Hoy sin repetidos, reembolsos por aprobar a su lista, promotor y reportes. `dc9a6d88`, `dc935e52`, `a61d3460`; android-build verde 50713718455 y 50714529274, 50715141097 en curso; sin capturas. Falta: asientos en taquilla, «Elegir asientos» vacío (mapa), hojas apiladas del Admin. Ver `BITACORA.md` 20:50.
> 20-12 20:30 · claude-code (acceso) · Google y Apple: la API publica `social` en `app/config` (sin publicar) y las apps esconden el botón con `false`, lo dejan salir sin dato y ante 503 `SOCIAL_LOGIN_NOT_CONFIGURED` lo esconden y ofrecen el correo; Eliminar cuenta cae al código al correo; iOS fuerza piel Noche en Entrar; Android desplaza toda la página en Entrar con letra grande. `07117d77`, `4a6be8c6`, `ea201d42`. Android build verde 50720559519; iOS verde 50720565423 (3,125 pruebas, 0 fallas, `b7788cc4`); sin capturas. Ver `BITACORA.md` 20:30.
> 20-12 13:10 · claude-code · PRODUCCIÓN: API del lote 4052255e publicada con el sí de Adam (capa sobre 66a52857, `docker-compose.override.yml` fija solo `api`; el resto sigue en 66a52857). En main sin publicar: resumen de turno sin 500 y `accessible` real en el 3D. Docker de la laptop: no abrir (ver BITACORA 13:10).
> 20-12 06:40 · claude-code · iOS Puerta v2 en main (`3c243e0b`…`a88e89b4`): veredicto de pantalla completa, mi puerta (P1), código a mano (P3), deshacer (P4), lector externo (P2), Marfil; build verde 2692 pruebas @52b5e073 (lo posterior sin corrida terminada al escribir); capturas e INDICE en `C:\dev\datos\capataz\boletera-app\2026-12-20-ola1-puerta-ios\`; falta cámara real, letra máxima, supervisión; ver `BITACORA.md` 06:40.
> 20-12 06:30 · claude-code · cupones 4052255e (estado de campaña apaga código, 0=0, PS… descuentan, PATCH/DELETE campañas) en main SIN publicar.
> 20-12 06:12 · claude-code · Android Admin M-ADMIN-2b: reembolso con `Idempotency-Key` (huella = importe, misma llave tras perder la respuesta, 3 intentos, `replayed` = éxito, un envío por orden), FINANCE con lista y detalle de órdenes sin códigos de boleto; 1,349 pruebas verdes en clon limpio; sin captura (emulador ocupado) y sin reembolso real. Siguiente: M-ADMIN-3 (campañas, artistas y promotores, abonos y membresías, marca).
> 20-12 06:15 · claude-code · iOS Admin M-EVENTOS (`55e5dc70`, `b1878480`, `1975e9e1`): crear con IA o paso a paso, editar por secciones, publicar con arreglos, duplicar, cancelar con dryRun y «Recintos y mapas» (solo ADMIN, SUPER_ADMIN, VENUE_MANAGER; nunca Promotor). ios-build 50620629398 verde, 2,933 pruebas, 0 fallas; SIN capturas de lo nuevo (faltan modos en BlackTicketUITests). Detalle en BITACORA.
> 20-12 06:10 · claude-code · reembolsos 5fa3e6e8+acf116ae (candado, idempotencia, saldo, cierre atómico, org en admin, FINANCE) en main SIN publicar; espera el sí de Adam con 3e837193, ca77faee, a7946254.
> 20-12 05:45 · claude-code · Android Admin M-ADMIN-2: pestañas por rol (`pestanasDeAdmin`), Reportes (Hoy/7/30, organización para SUPER_ADMIN, analítica de evento, cupones, CSV), Liquidaciones y Conciliación solo lectura, Reembolsos (cola, detalle, completar, hoja «Reembolsar» con confirmación fuerte; revisión fría aplicada: relee la orden antes de mandar, sin reintento de red), Compradores (buscar, órdenes, reenviar boletos) y Calendario; 1,336 pruebas verdes en clon limpio, assembleDebug ok, SIN capturas (guion pasos 51–66). API pendiente: `refundOrder` ignora Idempotency-Key y `fullRefund` no suma lo devuelto. Ver `BITACORA.md`.
> 20-12 06:00 · claude-code · iOS comprador (I-CUENTA + 3D): «Plano · 3D», vista general y «desde tu asiento» en la ficha, mapa a pantalla completa con hoja de 3 alturas, cuenta (compras, CFDI, transferencias, repartir, titular, datos, contraseña, borrar con código), guardados, «avísame», actualización obligatoria, cancelado/reprogramado, recordatorios y calendario, aviso de grabación. En main hasta 279f2ca2, SIN publicar. ios-build 50619612665 (baa145a0) VERDE con 2855 pruebas; capturas en curso (50622200919, 50622249598). BLOQUEADO: seguir artistas/recintos (la API pública no da sus ids). Servidor: APP_STORE_URL_IOS. Detalle en BITACORA.md.
> 20-12 05:10 · claude-code · Android recintos (M-RECINTOS, 3.ª pasada): la miniatura dibuja `shape.points` de cada zona (a7946254: casco de las butacas o contorno dibujado) y deja la caja `box` solo de respaldo (`RecintosVista.kt`, `fuenteForma`/`contorno`/`areaDePoligono`); 1,273 pruebas verdes en clon limpio; sin verla en pantalla ni con el API nuevo en marcha.
> 20-12 05:00 · claude-code · iOS taquilla ola 2 (I-TAQUILLA): T1 dar el boleto (enlace+QR+correo por PATCH buyer), T3 anular con PIN, T4 reenviar, T5 cola sin señal con clientSaleId, T9 escáner, v2 en las 6 pantallas; commits 86f5ba77, d710df82, 649bdddb, 4583590d; build 50608642251 compila y pasa taquilla (1 falla ajena de Admin); capturas 50610974748/50614750875 revisadas; sin T7 (asiento exacto) ni capturas de lo nuevo; detalle en BITACORA.md y `C:\dev\datos\capataz\boletera-app\2026-12-20-ola2-taquilla-ios\GUION-CAPTURAS.md`.
> 20-12 05:10 · claude-code · Android recintos con el API nuevo (M-RECINTOS 2.ª pasada): crear recinto, miniaturas `?view=summary` también con datos móviles, vista previa `dryRun` y «Usar y guardar», «Nivel de precio» y «Proteger de la IA» por zona (1,247 pruebas verdes; sin capturar ni probar contra la API nueva en marcha).
> 20-12 04:50 · claude-code · Android Admin M-EVENTOS: crear con IA/paso a paso, editar por secciones, publicar, duplicar, cancelar (`ui/admin/eventos/`, `data/AdminEventos*.kt`) y Recintos y mapas con visor 3D dentro del Admin (`RecintosEnAdmin`); «Crear» solo ADMIN/SUPER_ADMIN, fila de Recintos para ADMIN/SUPER_ADMIN/VENUE_MANAGER. 1,222 pruebas verdes, assembleDebug ok, SIN capturas (guion pasos 35–50). En main sin publicar.
> 20-12 05:00 · claude-code · ca77faee recintos: POST admin/venues, layout ?view=light|summary, dryRun en plantilla/sugerencia. En main SIN publicar (junto con 3e837193).
> 20-12 04:50 · claude-code · mapas 3D dentro de las apps (M-3D): visor web empaquetado sin red (568 KB gzip, `pnpm visor3d:movil`), `Visor3D` en Android (WebView, 16 pruebas JVM, assembleDebug verde) e iOS (WKWebView, `project.yml` copia `Resources/Visor3D`); entrada para compra en `datos/capataz/boletera-app/2026-12-20-mapas-3d/INTEGRAR.md`. Sin probar en teléfono/emulador ni Mac; iOS compila y sus 2,692 pruebas pasan en Actions (corrida 50614618301, incluye `Visor3DPuenteTests`).
> 20-12 04:40 · claude-code · 3e837193 (tienda desde api.*, TAQUILLA_ADMIN, baja con código) en main SIN publicar; espera el sí de Adam. API_TENANT_HOSTS ya está en el .env del servidor.
> 20-12 05:40 · claude-code · Android recintos y mapas (M-RECINTOS): lista, crear recinto, mapa con plantilla/IA/plano, chat con propuesta, flujo y bloqueo de lugares en `ui/recintos/` (1,120 pruebas verdes en clon limpio, sin capturas); falta la fila en el Perfil del Admin y `POST admin/venues`; ver `BITACORA.md` y `C:\dev\datos\capataz\boletera-app\2026-12-20-mapas-3d\INTEGRAR-RECINTOS-ANDROID.md`.
> 20-12 03:55 · claude-code · PRODUCCIÓN: 66a52857 publicado con el OK de Adam (olas 2–4, taquilla, admin; migraciones follows y sale_alerts). Respaldo antes-olas-2a4. Correos apagados.
> 20-12 03:55 · claude-code · Android Admin/Promotor ola 3b: arreglado el choque `correoValido` que rompía la compilación de main, neto y canales en Hoy, Promotor solo `promoter/*`, póster 3:4 en eventos, colores del tema sin congelar; 1,034 pruebas verdes en clon limpio, sin capturas; ver `BITACORA.md`.
> 20-12 03:50 · claude-code · iOS comprador: Fase 1 hecha (capturas e `INDICE.md` en `C:\dev\datos\capataz\boletera-app\2026-12-20-fase1-ios\`; Inicio AX 375 con defecto abierto) y TestFlight b2: entrada con código y registro de 2 campos (`965cb1c4`), cartelera con `X-Tenant-Host` (la causa del «error» al entrar a Comprador era el host `api.`, no el rol) y modos por rol (`ab1ef0eb`). Pendiente: alta de `api.blackticketapp.com` como dominio de la organización en el servidor; Android debe mandar `X-Tenant-Host`. Ver `BITACORA.md`.
> 20-12 03:40 · claude-code · Taquilla Android: hoja «Enviar boletos» con campo de correo cuando falta (PATCH buyer → share-link → mensaje con enlace), `buyerEmail` en Últimas ventas; 982 pruebas JVM, 33–38 del guion probados por HTTP contra :4000. Sin emulador ni capturas. Sin publicar.
> 20-12 04:20 · claude-code · iOS admin y promotor: cartel del evento, Neto y canales de hoy, cancelar con apartados, invitar por correo y promotor solo con `promoter/*` (`72dc2b4b`, `c81b6af5`); compila (2,616 pruebas, 1 falla ya corregida); sin capturas; ver `BITACORA.md` 04:20.
> 20-12 03:50 · claude-code · taquilla: `recentSales[].buyerEmail` y `PATCH taquilla/orders/:id/buyer`; la API local :4000 corre el código nuevo y la base demo tiene todas las migraciones. Sin publicar.
> 20-12 03:40 · claude-code · API admin/promotor: neto y canales en metrics/today, cancelar libera apartados, invitaciones por correo (apagadas); el 403 del promotor es la regla del 12-12 y el seed ya le da eventos. Sin publicar.
> 20-12 03:55 · claude-code · Taquilla Android ola 2b en main sin desplegar ni capturar: pestañas sin color por módulo, «Abrir con $X», zonas en filas con cantidad, pie Efectivo/Tarjeta, enlace de la compra (shareUrl) en el mensaje solo con correo real; 975 pruebas; ver `BITACORA.md`.
> 20-12 03:20 · claude-code · iOS admin y promotor v2 en main (`6caa4f0e`): Hoy con ventas por hora, operación del evento (M1/M6/M11/avísame/M8), cupones, equipo, estado de cuenta, cancelar orden, correos de relleno; sin compilar ni capturar al escribir esto; ver `BITACORA.md` 03:20.
> 20-12 03:10 · claude-code · Admin y Promotor Android ola 3 en main sin desplegar ni capturar (Hoy v2, gestionar el evento M1/M2/M5/M6/M8/M11 + avisos de venta, M7 cancelar orden, M9 equipo, syntheticEmail; 968 pruebas verdes en clon limpio); guion en `C:\dev\datos\capataz\boletera-app\2026-12-20-ola3-admin-android\GUION-CAPTURAS.md`; ver `BITACORA.md`.
> 20-12 03:10 · claude-code · taquilla: `shareUrl` en el cobro y `taquilla/orders/:id/share-link`, sin publicar; ver `BITACORA.md` (ojo: ventas sin correo no ven el QR).
> 20-12 03:00 · claude-code · Taquilla Android ola 2 en main sin desplegar ni capturar (T1 boletos por WhatsApp/correo, T2 comprador, T3 anular con PIN, T4 reenviar, T5 sin señal con cola, T8 apartados, T9 escáner en Entregar); 962 pruebas; guion de capturas en datos/capataz/…/2026-12-20-ola2-taquilla-android; ver `BITACORA.md`.
> 20-12 02:45 · claude-code · api.blackticketapp.com sin portero (Adam «si»); tienda, panel y taquilla siguen con candado; ver `BITACORA.md`.
> 20-12 03:30 · claude-code · «avísame cuando abra la venta» en main sin publicar (migración `sale_alerts`, correo apagado); ver `BITACORA.md`.
> 20-12 03:10 · claude-code · API ola 3 en main sin publicar (metrics/today, metrics/pending, syntheticEmail); ver `BITACORA.md`.
> 20-12 02:40 · claude-code · API ola 2 en main sin publicar (mejor lugar como propuesta, accesible, seguir; migración `follows`); ver `BITACORA.md`.
> 20-12 02:05 · claude-code · Puerta Android v2 en main sin desplegar: veredicto a pantalla completa, sonido/vibración por veredicto, elegir mi puerta (`zoneId`, PUERTA EQUIVOCADA, rebotes en vivo), lector HID, código a mano, deshacer entrada, zoom/enfoque, sin señal con «Sincronizar»; clon limpio: 893 pruebas verdes y assembleDebug ✓; capataz sin capturas (no 10); ver `BITACORA.md` 02:05.
> 20-12 01:45 · claude-code · API ola 1 en main sin publicar (`2eb131b9`: auth/me, contraseña, titular, reparto, rebotes por puerta) y CI con base sombra; ver `BITACORA.md`.
> 20-12 01:45 · claude-code · tiendas: flujos `android-play.yml`, `ios-testflight.yml`, `ios-revision.yml` + secretos cargados + llave de subida (`C:\dev\secrets\boletera-store`); builds firmadas verdes (runs 50595493522 y 50595495632); NO enviado a revisión: faltan dominio público, privacidad/términos finales, soporte, cuenta de revisión y capturas; ver `BITACORA.md` 01:45 y `apps/mobile-native/store/`.
> 20-12 01:15 · claude-code · `fa0ba1c7` en producción (7 funciones de la app + migración push_devices); servidor con 5.4 GB libres, el próximo despliegue necesita 6; ver `BITACORA.md`.
> 20-12 01:30 · claude-code · API: cartera con estado del evento, puertas, versión mínima y refresh, favoritos, PushDevice (migración), deshacer entrada, avisos y cortesías por correo con candado `BUYER_EMAILS_ENABLED` (sin desplegar); ver `BITACORA.md`.
> 19-12 23:55 · claude-code · `ab33c705` en producción (entrar con código al correo + diseño del teléfono de main); respaldo `antes-login-codigo`; 8.4 GB libres; ver `BITACORA.md`.
> 20-12 03:00 · claude-code · teléfono ronda 6 (`9f0111b8`…`ab33c705`): pie de app, cabecera solo marca, hoja de compra baja, equipo como Ajustes; revisores r5 panel 6.8, tienda 6.3; ver `BITACORA.md` 03:00. Sin desplegar.
> 20-12 01:30 · claude-code · teléfono rondas 4 y 5 (`07d851ad`…`285c0ae5`): un solo precio en buscador, escáner, ficha, tarjetas parejas, órdenes y organización; revisores panel 6.3, tienda 5.5; ver `BITACORA.md` 01:30. Sin desplegar.
> 19-12 23:59 · claude-code · teléfono ronda 3: listas nativas (recintos, artistas, equipo), escáner con jsQR (aprobado por Adam), ficha a sangre; ver `BITACORA.md` 23:59. Sin desplegar.
> 19-12 22:20 · claude-code · apps nativas Fase 0 del rediseño v2 en main sin desplegar: `bt-mobile.tokens.json` → `BtTokens.kt`/`BtTokens.swift` (`pnpm tokens:movil`), 145 íconos Phosphor en Android e iOS (`pnpm iconos:movil`, `ICONOS.md`), candado `pnpm lint:movil` y `check-movil` en CI; gradle 776 pruebas verdes, ningún cambio visible; iOS sin compilar (falta CI); ver `BITACORA.md`.
> 19-12 23:30 · claude-code · teléfono ronda 2 (`4e9906d4` órdenes como lista, `8ddbba11` escáner/cifras/filtros/barra): revisores tienda 3.5 y panel 3.5; siguen footer web, arte demo repetido, recintos/artistas/equipo como filas, hero a sangre, mapa de compra; ver `BITACORA.md` 22:30.
> 19-12 22:30 · claude-code · web en el teléfono como app (2/10 de Adam): tienda con barra inferior y cabecera de un renglón, compra con zona más barata elegida, panel con lupa/chips/cifras 2×2 y escáner continuo arriba (`c46534f7`, `b73a8956`, `d97bfd72` sin desplegar); falta órdenes/equipo como filas, salto de pantalla intermedia, boleto sin contraseña y `jsqr` (sí de Adam); ver `BITACORA.md`.
> 19-12 21:30 · claude-code · app Android ronda 7b en main sin desplegar (`963fbf2c`, `c9900ba6`): Entrar/Crear acostado, 2.0 y tableta, fecha arriba, Mis abonos, Notificaciones y ✓ en el mapa; 761 pruebas verdes; el resto es de estilo y espera el sistema visual v2; ver `BITACORA.md`.

> 19-12 19:30 · claude-code · `29d198c0` en producción: código de 6 dígitos para ver el QR con el enlace del correo; asunto sin código en main (sale en el siguiente despliegue); ver `BITACORA.md`.

> 19-12 19:30 · claude-code · app iOS ronda 7 del capataz en main sin desplegar (HEAD iOS `4d39829`, build verde 50559958552): 286 IDs revisados con capturas (203 cerrado, 63 abierto, 0 GRAVE), franja de escenario reemplaza la píldora de MAPA-R6-09, ADM-R7-02 abierto MENOR; capturas en `C:\dev\datos\capataz\boletera-app\2026-12-20-r7-ios`; ver `BITACORA.md`.
> 19-12 19:00 · claude-code · boletos: código de 6 dígitos al correo para ver el QR con el enlace y título debajo del arte (`a430b241` sin desplegar, espera sí de Adam); ver `BITACORA.md`.

> 19-12 18:40 · claude-code · `22ef1d1e` en producción con correo por Brevo (llave en el .env local y del servidor); respaldo `antes-brevo`; servidor con 2.3 GB libres; ver `BITACORA.md`.

> 19-12 18:40 · claude-code · app Android ronda 7 del capataz en main sin desplegar (taquilla: dinero y 2.0/acostado; puerta; promotor; comprador/admin; mapa con asientos para lector): 754 pruebas verdes; falta vista desde el asiento (decide Adam), formularios de Común y tabletas; ver `BITACORA.md`.

> 19-12 16:30 · claude-code · capataz 11 tamaños: tienda a 1640 px en 2K, un solo dorado, panel sin zoom y órdenes de 12 en 12 (`3c17399d` sin desplegar); tienda se audita compilada en 3041; ver `BITACORA.md`.

> 19-12 15:30 · claude-code · correos, PDF y QR web con la marca Black Ticket en main sin desplegar (ya no dicen «BOLETERA»); temas por evento y apps pendientes; ver `BITACORA.md`.
> 19-12 14:45 · claude-code · correo por la API de Brevo en main sin desplegar; dominio blackticketapp.com autenticado (SPF/DKIM/DMARC en Cloudflare) y remitente «Black Ticket <noreply@blackticketapp.com>»; prueba entregada a Adam; falta su sí para poner `BREVO_API_KEY` en el `.env` del servidor y desplegar; ver `BITACORA.md`.
> 19-12 14:25 · claude-code · desplegada `dc617046` (seguridad rondas 1–4 + main de los otros hilos); respaldo `blackticket-20261219-antes-seguridad.dump`; servidor con 2.3 GB libres: liberar con el sí de Adam antes del próximo despliegue.
> 19-12 08:00 · claude-code · panel y tienda «impresionante»: funciones (sesiones, órdenes paginadas y ordenables, Ctrl+K, campana, eliminar cuenta, esqueletos) y rondas 1–2 del capataz (tienda 8.2, panel 7.1) en main sin desplegar; ver `BITACORA.md`.

> 19-12 11:55 · claude-code · app Android ronda 6 del capataz en main sin desplegar: regla común de ventana (tableta = letra +15 %, dos paneles solo acostada), Entrar/Crear cuenta y Pago en dos columnas acostado, Boletos maestro-detalle en tableta, admin con pestañas reales, taquilla a letra 2.0, mapa y En vivo de la puerta con una sola base de cifras (paridad iOS); 695 pruebas verdes y `assembleDebug` ✓; sin captura ni emulador; abiertos y lo de API/Adam en `BITACORA.md`.

> 19-12 11:15 · claude-code · app Android ronda 5 del capataz en main sin desplegar: taquilla (total confirmado por el servidor, quiosco, dos paneles), mapa, comprador (estados honestos), puerta (veredictos con matriz de pruebas, motivo junto al botón, demo solo en debug), promotor y admin; 653 pruebas verdes y `assembleDebug` ✓; lo de API y decisiones de Adam está en `BITACORA.md`.

> 19-12 04:55 · claude-code · app iOS ronda 6 del capataz en main sin desplegar: TQ5-01 (total de tarjeta/mixto confirmado por el servidor), TQ3-12 (taquilla iPad como mostrador), mapa (letreros, precio con centavos, ocupado/apartado, «Elegir asientos» en iPad vertical corregido en 2845c6e) y el resto de la ronda 5; compilar ✓ en CI (1825 pruebas) y capturas en `2026-12-19-r6-ios` con INDICE; abiertos: contraseña sin puntos en la captura, mapa en iPhone horizontal/letra grande, Wallet y vista desde el asiento sin hacer; ver `BITACORA.md`.

> 19-12 02:30 · claude-code · seguridad en 3 rondas en main sin desplegar (b581d63, a89a4d0, f40202b): prod corre NODE_ENV=staging, usar `isDevRuntime()`/`demoPaymentsAllowed()`; 962 pruebas en verde; pendientes y el 403 de comisiones para ADMIN en `BITACORA.md`.

> 19-12 01:50 · claude-code · hiperpulida «Pro» del panel y la tienda en main sin desplegar (tokens `--bt-pro-*` en theme.scss, capas al final de frame/controls/dashboard, TicketButton/Field por densidad); eje del tablero ordenado; espera sí de Adam y capataz; ver `BITACORA.md`.

> 18-12 18:00 · claude-code · app iOS ronda 5 del capataz: GRAVE y MEDIO de la ronda 4 en main (TQ4-01 parcial: la causa está en `calculate-cart` del API, propuesta en `BITACORA.md`); compilar ✓ en CI y capturas en `2026-12-18-r5-ios`; el capturador de comprador en iPhone horizontal se detiene en 5 capturas; sin Wallet ni despliegue.

> 18-12 13:35 · claude-code · app iOS ronda 4 del capataz: BLOQUEO/GRAVE de la ronda 3 corregidos en main salvo los parciales de la bitácora (mapa, pie fijo, rojo destructivo, taquilla, puerta); compilar ✓ en CI y capturas en `2026-12-14-r4-ios`; sin Wallet ni re-auditoría; ver `BITACORA.md`.

> 18-12 13:25 · claude-code · main f206569 en producción (reintento, promotores, columna fija, lector de planos); servidor con 5.2 GB libres; ver `BITACORA.md`.

> 18-12 17:50 · claude-code · pago incrustado desplegado y llave cambiada; 6 commits en main sin desplegar (esperan sí de Adam); correo sin proveedor; ver `BITACORA.md`.

> 18-12 07:15 · claude-code · base de Palco4 cargada, catálogo, chat de recintos, Compradores y Promotores; pago incrustado apagado hasta el sí de Adam: ver `BITACORA.md`.

> 18-12 02:15 · claude-code · editor de planos y archivo en 10/10; falta el sí de Adam para desplegar y luego cargar el historial: ver `BITACORA.md`.

> 17-12 23:40 · claude-code · un evento con muchas fechas: ver `BITACORA.md` (modelo, rutas y pendientes de iOS).
>
> 17-12 22:50 · claude-code · historial de Palco4 y planos guardados: ver `BITACORA.md` (motor, datos, endpoints y pendientes).

- **Último turno:** claude-code
- **Fecha:** 2026-12-16
- **Rama:** main
- **Tarea:** motor de conceptos de cobro ($500 ⇒ $558): calculadora única en `apps/api/src/common/charges`, reglas `ChargeRule` (migración 20261216110000, solo en la base demo), admin Dinero → Conceptos de cobro con simulador, estado de cuenta del promotor. Comisión al promotor 0 % por omisión (Adam, 16-12; sale de las líneas de cobro, migración 20261216140000). Detalle y pendientes en `BITACORA.md` (16-12 01:15 y 01:25).


- **Precios (25-12, 04:40 México, claude-code):** cambio de precio de zona probado hasta el cobro y «desde/hasta» corregido, en main sin publicar. Precio por forma de pago: diseño enseñado, espera el sí de Adam. Detalle en `BITACORA.md`.

## 02-01-2027 · Ronda 30 (10 automático) y revisión a ojo 16

- Ronda 30 (`2027-01-02_1007`, sobre `49958753`): 10 automático, 0 tachones, 1 a ojo, 3 exceptuados por Adam.
- Revisión a ojo 16: teléfono 8.5, computadora 9.5, sin graves.
- Corregido en `3aea24a2`: «Puntos de venta» vacío centrado acostado (texto más corto); títulos de la ficha de recinto a 24 px en teléfono; selector de ciudad de Buscar centrado en su caja; los dos carteles anchos de la portada en teléfono con la misma proporción; boleto acostado con 20 px parejos; «Te quedan» y el aviso de demostración a 29 px como las tarjetas de CLABE; «Confirma tu correo» y «Transferir» con el mismo margen de 28; iconos de políticas a plomo con el título; «36 libres de 36» en un renglón a 820.
- Verificado: 9 estilos con formato y compilación (Buscar solo se cambió en Git: el archivo del disco es ajeno). Falta verlo en pantalla.
- Referencias: ninguna aplica (ajustes de margen). Paridad: Web hecho · API no aplica · Android e iOS no aplica (estilos de la tienda web).
- Pendiente: ronda 31 y revisión 17; con 10 a ojo, publicar. En vivo sigue `79997cc4`.

## 2027-01-02 09:36 México · Ronda 29 y revisión a ojo 15 (claude-code)

- Ronda 29 (`C:\dev\datos\capataz\black-ticket-main\2027-01-02_0855`) sobre `fb611d1f`: **10 automático**, 0 tachones.
- Revisión a ojo 15: teléfono 9, computadora 9.5; sin graves. Corregido en `53abb5e9`: las tarjetas de la ficha (zonas, recinto,
  acerca, políticas) llevan un solo margen interior (`--aire`: 40 / 28 / 20 px); carrito, «Falta un paso» y membresía a 28 px
  como el pago (20 en teléfono); Vender con la separación de los pagos; mensaje de los estados vacíos acostados en un renglón.
- Estilos compilan; sin cambios de código. Paridad: Web hecho; API, Android e iOS no aplica. Referencias: ninguna aplica (medidas).
- Pendiente: ronda 30 y revisión 16; con 10 a ojo, publicar. En vivo sigue `79997cc4`.

## 2027-01-02 08:26 México · Ronda 28 y revisión a ojo 14 (claude-code)

- Ronda 28 (`C:\dev\datos\capataz\black-ticket-main\2027-01-02_0743`) sobre `6ff77ff9`: **10 automático**, 0 tachones.
- Revisión a ojo 14: teléfono 8, computadora 9; sin graves. Corregido en `fc6711c7`: nombre del evento a 20 px con la misma letra
  en carrito, pago, orden y reventa (en la tienda de siempre el carrito no la llevaba: la regla estaba solo en la tienda grande); título
  «Carrito» (antes «Tu apartado», se partía en dos renglones en el teléfono); Buscar, Cuenta y Cartelera a la altura de las demás;
  grises secundarios de la tienda en un solo tono cálido (#a8a29a); pago de reventa, membresía y abono con las columnas del pago de boletos;
  estados vacíos acostados al centro; caja del evento en asientos acostado con aire parejo.
- Decidido: título dentro de la tarjeta en Vender y portadas; franja de foto en Entrar; legales con columna de lectura al centro en tableta.
- Pruebas: web pasan, tipos sin errores, estilos compilan. Paridad: Web hecho; API, Android e iOS no aplica (solo estilos y un título).
  Referencias: ninguna aplica (ajustes de medida).
- Pendiente: ronda 29 y revisión 15; con 10 a ojo, publicar (Adam, 01-01: «Va, acaba, por favor»). En vivo sigue `79997cc4`.

## 2027-01-02 · Tienda: ronda 27 y revisión a ojo 13 (hora de México)

- Ronda 27 (`2027-01-02_0617`, commit `034a1a9e`): **10 automático**. Revisión 13: 8.5 en teléfono y 8.5 en tableta y computadora, sin fallas graves.
- Corregido en el commit anterior a esta entrada: todos los títulos de página con el mismo ancho y aire de letra (112 %, -0.03em, 800); Buscar sin resplandor y a la altura de las demás páginas; estados vacíos con el dibujo a un lado con el teléfono acostado (`TicketState`, también lo usan panel y caja); plazos de pago en abonos y membresías (los mismos 12 h y 24 h del pago de boletos); un plan sin beneficios ya no muestra la sección vacía; nombre del evento con la misma letra en carrito, pago, orden y reventa; foto de reventa fundida con su tarjeta; «Cerrar sesión» igual que «Cambiar contraseña»; datos del evento en el paso SPEI de tableta y teléfono.
- API: el estado de una compra de reventa ahora trae fecha, zona y recinto del evento (`event`), y la página de pago los muestra. Es un campo nuevo; no quita nada.
- Pruebas: 323 de la web y 17 de reventa pasan; tipos de web y API sin errores. Panel y caja no se vieron en pantalla.
- Nada publicado: en vivo sigue `79997cc4`.
- Paridad: Web hecho · API hecho · Android e iOS no aplica (la app de compradores va en su propio hilo; el campo nuevo no le estorba).
- Referencias: ninguna aplica (ajustes de medidas).
- Pendiente: ronda 28 y revisión 14; con 10 a ojo, publicar.

## 2027-01-02 · Tienda: rondas 25 y 26, revisiones a ojo 11 y 12 (hora de México)

- Ronda 25: 6.9 por un solo aviso («la compra no avanza» a 1366). Repetido cinco veces sobre la misma copia, las cinco llegaron al pago: fue la PC lenta. Ronda 26 (`2027-01-02_0456`, commit `34ad87ab`): **10 automático**, 0 tachones.
- Revisión a ojo 11: teléfono 8.5, tableta y computadora 9. Revisión 12: teléfono 9.4, tableta y computadora 8.5. Ninguna falla grave en las dos.
- `ea70ee31` y `34ad87ab` corrigen la 11: títulos parejos con el teléfono acostado, 404 con el botón a la vista, «Concierto» en todas partes, botones del plano del mismo alto, pasos de la compra a la misma altura, radio 24, correo completo en compra ajena.
- El commit siguiente corrige la 12: portada y haces fundidos con el fondo real (#08080a; antes se usó #09090b por error), foto de la ficha sin la raya de abajo en teléfono, plazos de cada forma de pago en teléfono, horas sin «h» en todos los carteles, índice legal a la altura del aviso, título de «Vender boleto», botones de «Mis datos», altura de Entrar y Buscar acostado.
- Decidido: en tableta los pasos de la compra van en su propio renglón (título, pasos y reloj juntos no caben).
- Pruebas: 323 de la web, tipos y estilos pasan. Nada publicado: en vivo sigue `79997cc4`.
- Paridad: Web hecho · API no aplica · Android e iOS no aplica (son arreglos de la tienda web).
- Referencias: ninguna aplica (ajustes de medidas).
- Pendiente: ronda 27 y revisión 13; con 10 a ojo, publicar (Adam ya dijo que sí para cuando llegue a 10).

## 2027-01-01, 20:10 (México) · claude-code — Camino al 10 de la tienda: rondas 20 a 24 y revisiones a ojo 8.ª a 10.ª

- **Decisión de Adam (vigente):** publicar cuando llegue a 10 («Y luego esperas a que llegue a 10 todo, ¿va?», «Va, acaba, por favor»). En vivo sigue `79997cc4`; nada nuevo publicado.
- **Medición automática:** ronda 20, 8.8 (legales con letra de 17 px); 21 (`efe01033`), 22 (`b71e6cd7`) y 24 (`4ae27e8c`): 10/10; 23 (`6ec3f7f4`): 9.4 (foto 3D estirada a 844 y un h3 en reventa), corregida.
- **A ojo (revisores que no escribieron el código), teléfono / tableta y computadora:** 8.ª 8.5/8.5, 9.ª 9/8.5, 10.ª 8.5/8.8. Ninguna falla grave en la 10.ª; su lista quedó corregida en código y falta verla en fotos.
- **Cambios del tramo:** títulos de sección de la ficha en letra normal; conmutador de vistas de 44 px; imagen de 2560 para la vista 3D; fotos de prueba que esperan a que la imagen termine de pintar (`decode()`), porque en Safari la vista 3D salía negra.
- **Último lote (`4ba124ef`, `d16ee027`, `9db71b4b`, `ed01480f`):** sin ruta «Inicio / X» en las páginas de primer nivel (`Crumbs` devuelve null ahí); 404 con luz dorada que se funde con la página; barra de compra sin cuadro gris cuando el evento no trae foto; compra ajena o inexistente con el estado vacío común; buscar con un solo tamaño de título.
- **Fechas cortas:** `packages/ui/src/lib/format.ts` ya no deja pasar «12 de dic» (lo escribe la ICU nueva); siempre «Sáb 12 dic». Alcanza también a panel, taquilla, correos y PDF, que usan el mismo formateador.
- **Verificado:** 323 pruebas de la web, tipos y estilos sin errores. Panel, taquilla y API no se probaron aparte por el cambio de fechas.
- **Pendiente:** ronda 25, 11.ª revisión a ojo y, con 10, publicar con `infra/servidor/desplegar.sh` (`CENTUMPAY_LIVE=0`).
- Paridad: Web hecho (sin publicar) · API hecho (solo formato de fecha, sin publicar) · Android e iOS no aplica (acomodo de la web). Referencias: ninguna aplica (ajustes de pantallas existentes).

## 2027-01-01, 16:00 (México) · claude-code — Camino al 10 de la tienda: rondas 17 a 20 y séptima revisión a ojo

- **Decisión de Adam (vigente):** publicar cuando llegue a 10 («Y luego esperas a que llegue a 10 todo, ¿va?», «Va, acaba, por favor»). En vivo sigue `79997cc4`; nada nuevo publicado.
- **Medición automática:** rondas 17 (`19f8872b`), 18 (`7119bd76`) y 19 (`14531486`): 10/10, sin hallazgos. Ronda 20 sobre `3ad6330a`, corriendo.
- **A ojo (revisores que no escribieron el código):** sexta, teléfono 6 y tableta/computadora 8; séptima, teléfono 8 y tableta/computadora 7.5. Las dos listas quedaron corregidas.
- **Lo más grave:** en iPhone (WebKit) los carteles grandes de la portada tapaban su nombre y fecha; `subgrid` con `aspect-ratio` falla en Safari, ahora llevan alto fijo (`14531486`). El capataz mide con Chromium y no lo ve: hay que mirar siempre las fotos de la Táctil. Quedó prueba en `tienda-cuenta.spec.ts`.
- **Fotos de la Táctil:** `cargarLoDiferido` (`e2e/tactil/comprobaciones.ts`) recorre la página y espera las imágenes; antes salían íconos vacíos.
- **Otros cambios:** vista 3D sin la etiqueta «VIP» pegada ni líneas sueltas; ficha con foto del alto de la tarjeta; recinto sin columna vacía; día y hora en las tarjetas; recintos y buscar caben en teléfono acostado. Hilo de diseño: cabeceras de compra, login centrado, legales, días contados por calendario, recomendados con arte.
- **Pendiente:** ronda 20, octava revisión a ojo y, con 10, publicar con `infra/servidor/desplegar.sh` (`CENTUMPAY_LIVE=0`).
- Paridad: Web hecho (sin publicar) · API no aplica · Android e iOS no aplica (cambios de acomodo de la web). Referencias: ninguna aplica (ajustes de una pantalla existente).

## 2027-01-01 (México) — Camino al 10 de la tienda: rondas 14 a 16 y dos revisiones a ojo

- **Decisión de Adam:** «Y luego esperas a que llegue a 10 todo, ¿va?» y «Va, acaba, por favor»: se publica solo cuando la tienda llegue a 10. Nada nuevo publicado; en vivo sigue `79997cc4`.
- **Medición:** ronda 14 (`0e79b459`) con un bloqueo que era de la copia; ronda 15 (`cfcb20ec`) 9.8; ronda 16 (`632a17dd`) 9.7, 0 bloqueos, 0 graves, 2 menores (entrar en monitor y foto de portada a 3440), corregidos después. A ojo por un tercero: 6 y luego 7 de 10.
- **Elegir lugares:** clave con zona y precio, letra de fila en la orilla con las butacas desvanecidas, zonas que no muerden sus filas, todo en una pantalla con el teléfono acostado, escenario rotulado en el plano chico (`5bb14a1e`, `d2d928d0`, `7303dddf`, `b449ec4c`).
- **Recintos:** el plano usa los colores con que se vende la función y «Ciudad de México, CDMX» ya no se repite (`lib/tienda/region.ts`).
- **Portada:** títulos y precios parejos por renglón (subgrid), foto acotada en ultrawide (`632a17dd`, `f06f2312`, `b449ec4c`).
- **API, arte del evento:** la variante `web` guarda hasta 3200 px si la foto da (`0a496c60`). Los eventos ya guardados conservan 1920 hasta regenerar su arte.
- **Compra, cuenta, membresías, reventa y entrar** (hilo de diseño): `8db98fdf`, `c88bd89b`, `37878ecc`, `66dbd9fd`.
- **Prueba:** el botón de pagar pedía 100 % visible y medía 99.99 %; ahora 99 %. Táctil de `632a17dd` en verde.
- **Pendiente:** ronda 17 y sexta revisión a ojo de `66dbd9fd` en adelante; publicar al 10; la referencia de SPEI dice «BOLETERA …» (`packages/payments/src/banorte/payworks.ts:173`), falta que cobros confirme si algo la lee; medir panel y caja en vivo con la sesión de Adam.
- **Paridad:** Web hecho sin publicar; API hecho sin publicar (arte 3200); Android e iOS no aplica (pantallas web). Referencias: ninguna aplica (pulido de pantallas existentes).

## 2026-12-30 (noche, México) · Segunda medición de la tienda oscura: 3 graves automáticos y 6 de 10 a ojo

- Se midió main `4d944714` en 11 tamaños y 19 páginas, sin publicar: 3 graves y 6 menores (antes 14 y 28, con el calendario incluido). Quedan: foco invisible en Buscar de 820 a 1180, foto ampliada en portada a 1180 y 1366, y título más grande en membresías, abonos y reventa desde 820.
- Segundo revisor independiente, con las fotos de la corrida 52854938110: 6 de 10. Pagar, el QR y la CLABE quedan fuera de la primera pantalla. Lista completa enviada al hilo de diseño.
- Sin ver todavía: selector de asientos en la compra, pestañas de la cuenta y errores. Se pidieron esas fotos.
- Informe: `C:\dev\datos\capataz\black-ticket-main\2026-12-30_1715`.
- Esperan a Adam: fondo oscuro, nombre grande de portada, dorado más intenso de «Elegir lugares» y datos legales. No se publica sin 10 y sin su sí.
- Paridad: Web pendiente; API, Android e iOS no aplica (solo medición). Referencias: ninguna aplica (medición).

## 2026-12-30 (tarde, México) · Medición de la tienda oscura con siete páginas más: todavía no es 10

- Se midió main `3f66f4e2` en 11 tamaños, sin publicar. `b6975062` suma a la copia: recuperar contraseña, membresías, abonos, reventa, calendario, términos y privacidad.
- Las 13 páginas de antes: 0 graves. Las nuevas traen graves: título más grande en membresías, abonos y reventa; renglones muy largos en privacidad; hueco a 844 en membresías y abonos (por confirmar); aviso legal enorme a 360. `/calendario` no cuenta: redirige y la copia no lo sigue.
- Revisión independiente a ojo, con pago, pedido y cuenta (fotos de la corrida 52803914299): 9 graves y 12 menores o de gusto. Lo principal: pasos de compra con cuatro diseños, dos negros de fondo, QR y CLABE fuera de la primera pantalla. Lista enviada al hilo de diseño.
- Informe: `C:\dev\datos\capataz\black-ticket-main\2026-12-30_1524`.
- Pendiente: corregir y repetir. Adam no ha aprobado el fondo oscuro ni el nombre grande de la portada, y faltan sus datos legales (razón social, domicilio, contacto, plazos de reembolso). No se publica sin 10 y sin su sí.
- Paridad: Web pendiente (correcciones de diseño); API, Android e iOS no aplica (solo medición). Referencias: ninguna aplica (medición).

## 30-12-2026 16:54 UTC · claude-code (hilo de recintos) · Novena medición de la tienda (main sin publicar): solo quedan decisiones de Adam

- **Sobre `70316545`, 13 páginas en 11 tamaños:** 0 graves y 4 menores de diseño: nombre del evento en la portada (tres tamaños) y foto de portada de 1920 px. Informe: `C:\dev\datos\capataz\black-ticket-main\2026-12-30_1034\`. Aparte, 53 avisos de navegación y compra sobre la copia, que no abre otras páginas: eso se comprueba en vivo.
- **A ojo (390, 820, 844 y 1366):** sin nada que corregir. En esta ronda no hubo revisor independiente.
- **Foto de portada:** no se arregla con código. Casi todos los carteles guardados en el servidor miden 900x1200 o 1800x750; hacen falta originales más grandes.
- **Cómo se mide sin publicar:** `tactil.yml` con proyecto `espejo` guarda las páginas de main y el capataz las mide en la laptop, sin levantar la tienda.
- **Espera a Adam:** aprobar el nombre grande de la portada; si toda la tienda va oscura; su sí para publicar; entrar al panel y a la caja en vivo para medirlos.
- **Sin publicar.** **Paridad:** no aplica (solo medición). **Referencias:** ninguna aplica.

## 20-12-2026 01:45 (claude-code): teléfono a 10, ronda 8

- Commits f95ba129…31eb43c5 en main, sin desplegar. Detalle en BITACORA.md.
- Capturas: scripts en `C:\dev\datos\proyectos-claude\black-ticket\hiperpulida\movil` (`relogin.cjs` renueva la
  sesión demo del panel; `warn.cjs` adelanta el reloj para ver el aviso de sesión; `r9/capturar.cjs` usa
  `events/clasico-regio` porque `noche-indie-cdmx` ya pasó y ahora no se vende).
- Siguiente: revisar r9 con revisores frescos, corregir y repetir; capataz automático con todos los anchos.

## 20-12-2026 01:10 (claude-code): teléfono a 10, ronda 7 y procesos

- Ver BITACORA 20-12 01:10. Commits 7bf9df84…ac4c9ab0 en main, sin desplegar. API local en :4000 con `dist` nuevo.
- Siguiente: revisar r7 (`C:\dev\datos\proyectos-claude\black-ticket\hiperpulida\movil\r7`), mapa táctil, recuperar boletos de invitado.

## 18-12-2026 18:20 · claude-code · taquilla: cotización con canal y cambio del servidor

- `54399dc` en main sin desplegar: `pricing.controller.ts` (`quoteScope`), `taquilla-pos.service.ts` (cambio tras
  crear la orden), taquilla web `venta/page.tsx` y Android `TaquillaApi.cotizar` mandan `channel: TAQUILLA`.
- Pruebas nuevas: `pricing.controller.channel.spec.ts`, `taquilla-pos.change.spec.ts`.
- `tsc` de la API marca 8 errores en `sales-history.service.ts`: cliente Prisma local viejo (no es de este cambio).
- Producción: 0 órdenes de taquilla. Desplegado `blackticket:cea3285` (respaldo `antes-taquilla`), anterior
  `10ff4ee`. Servidor con 4.5 GB libres: limpiar antes del próximo despliegue.

## 18-12-2026 16:45 · claude-code · cupos aplicados en prod; SheetSelect flotante, en producción (10ff4ee)

- Producción: cupos homologados (respaldo `blackticket-20261218-antes-cupos.dump`); imagen sigue en `ea994d4`.
- Main sin desplegar: `5bbbf0d` (Solo suites / cupo abierto en el panel), `0f57e48` (SheetSelect flotante, opciones
  de alto automático, buscador con foco, Esc/clic fuera), `20b31df` (fechas de gráficas en el teléfono).
- Prueba local: `next dev` del admin en 3001 con `NEXT_DIST_DIR=.next-selector` y la sesión del capataz; scripts de
  Playwright en la carpeta de capturas no versionada.
- 23:55 UTC: desplegado `blackticket:10ff4ee` con el sí de Adam (respaldo `antes-selector`); anterior `ea994d4`
  para volver atrás. Revisado en producción a 1440 y 390.

## 18-12-2026 16:20 · claude-code · ea994d4 en producción; cupos v2 con bloqueadas

- Producción: blackticket:ea994d4 (portadas sin 429). Respaldo `blackticket-20261218-antes-fotos.dump`.
- Cupos v2: `unificaZonas` resta `bloqueados` y toma el cupo solo de las ventas donde la zona se ofreció.
  Aplicar (cuando Adam diga sí): respaldo, luego desde la laptop con túnel a bt-postgres
  `node --import tsx scripts/homologar-historial.ts --informe x.json --bloqueados <carpeta propuesta>/bloqueados.json --aplicar`.
  `scripts/` no va dentro de la imagen de la API.

## 18-12-2026 15:55 · claude-code · fotos (429) y cupos del historial

- `f374d73`: portadas sin límite de peticiones (`@SkipThrottle({ burst: true, default: true })`). Sin desplegar.
- Cupos: `scripts/lib/historial-zonas.ts` (unificaZonas), importador lo usa, `scripts/homologar-historial.ts --informe x.json [--aplicar]`.
  Ensayado en copia: 176 eventos cambian, vendidos 300,274 iguales. NO aplicado en producción: espera sí de Adam.
- Para aplicar: respaldo pg_dump, scp de los scripts no hace falta (van en la imagen? no: scripts/ no está en la
  imagen de la API) → correr desde la laptop por túnel a bt-postgres o copiar `packages/database` al contenedor.

## Turno 16-12 15:30 (México) · claude-code · IA de «Crear evento» a nivel profesional (v2)

- Pedido de Adam: «obvio debemos tener ia mucho más profesional».
- **Medición primero:** `apps/api/eval/event-ai/` trae 12 casos reales con lo que se espera de cada uno (`casos.json`),
  el generador de carteles (`carteles.py`) y el evaluador (`correr.mjs`, llama a `/events/ai/draft`). Los casos cubren
  texto suelto, WhatsApp desordenado, gira de 3 ciudades, doble función, preventa, festival, familiar, texto sin hora,
  instrucción inyectada y cartel contra texto. La v1 sacó 90/98 (91.8 %); la v2 saca **111/111 (100 %)** con Haiku.
- **API (`apps/api/src/modules/event-ai`):** dos pasos. (1) `extract`: solo datos, cada uno con su cita
  (`evidence`: cartel / texto / deducido / falta), funciones múltiples, fases de venta y nota de precios. (2) `write`:
  la descripción se escribe solo con los datos ya validados y `groundCopy` borra cualquier frase con una cifra que no
  esté en los datos o con relleno. Además: nombres en MAYÚSCULAS a tipo título (`smartCase`), título sin fecha ni
  recinto (`cleanTitle`), aviso si el cartel dice «sábado» y la fecha cae en domingo, avisos sin repetir. Crear arma
  un evento por función (gira) y sus fases de venta (preventa y venta general).
- **Admin (`/events/new/ia`):** bajo cada dato dice de dónde salió («Del cartel: «…»», «Deducido: …», «No venía:
  complétalo»), lista «Otras funciones» con fecha y recinto, «Fases de venta» editables, la nota de precios y el botón
  «Crear 3 borradores» cuando es gira.
- **Verificado:** 25 pruebas de jest en verde, tsc de API y admin limpio, eval 111/111, prueba de punta a punta en la
  base demo (cartel de gira → 3 borradores creados; quedan en la demo local, no en producción).
- **Capataz** (ronda 2, informe `C:\dev\datos\capataz\black-ticket-crear-con-ia\2026-12-16_1528\INFORME.md`):
  0/10 general, pero ningún tachón cae en esta pantalla; todos son del marco del admin (barra lateral, buscador,
  ligas de recintos a 23 px), que trabaja el hilo del capataz. No se despliega nada.
- **No aplica / pendiente:** el cartel como imagen del evento necesita almacenamiento de archivos (hoy solo hay URL).
  Android/iOS: la app del promotor no crea eventos todavía.

## Turno 16-12 15:05 (México) · claude-code · «Crear evento con IA» (primer hueco P0 frente a Palco4)

- Pedido de Adam (por el hilo de Palco4): «comienza la implementación y date ideas de qué nos falta para hacer los
  procesos más eficientes y rápidos y fáciles… y sí, borra el evento». El evento de prueba 2984 de Palco4 se borró.
- **API:** módulo `apps/api/src/modules/event-ai` (`POST /events/ai/draft` y `POST /events/ai/create`, roles
  PROMOTER/ADMIN/SUPER_ADMIN). Lee un cartel (JPG/PNG/WebP ≤ ~700 KB) o texto con Haiku por la puerta (salida JSON,
  sin inventar datos) y, si la IA falla, con reglas propias (fechas en español, horas, `Zona $1,800`, recinto, +18).
  Crear deja el evento en DRAFT con todas sus zonas, puertas, artistas (principal y abridores), categoría, género,
  edad mínima y `metadata.aiDraft`; valida que el cupo no pase el aforo y usa la zona horaria del recinto.
- **Admin:** `/events/new/ia` (pegar texto o subir cartel → revisar en una pantalla → «Crear borrador»), liga desde
  «Crear evento» y miga «Con IA». El cartel se reduce en el navegador a 1280 px.
- **Ideas:** `docs/IDEAS-PROCESOS-RAPIDOS.md` (20, por proceso).
- Verificado: jest event-ai 15/15 y event-management (55 en total), tsc de API y admin, eslint del módulo, prettier.
  Prueba real en la demo con una API aparte en :4010 y un admin en :3011: la IA leyó un cartel de prueba en ~7 s y
  creó el borrador. Capataz de `/events/new/ia`: mi contenido sin tachones; quedan 101 del marco del admin en teléfono
  (menú lateral, objetivos de 36 px, ⌘K) que lleva el hilo del capataz. Nada desplegado.
- Pendiente: paridad móvil (la app de promotor aún no crea eventos; cuando lo haga, usar la cámara con este mismo
  endpoint); siguientes P0: productos y extras, plantillas de precios y cupos con precio escalonado.

## Turno 16-12 01:55 (México) · claude-code · salas y accesos sin nombres de personas

- Adam (07:46 UTC): «Luis en esta empresa no es nadie… ahorita no hay como un personal asignado, solo estamos
  generando el software». «Luis Aguilar» venía de un prompt de otra plataforma.
- Cambiado por roles: `docs/SALAS-Y-ACCESOS.md` (círculo CUENTA = «encargado de cuenta y equipo de soporte de Black
  Ticket»), `client-hub/room-policy.spec.ts` (`luis` → `encargado`), ejemplo de `bulk-plan.ts` y su prueba («Ana López»
  → «Coordinador de staff»). Prompts de IA, pantallas, bitácora y relevo ya no tenían nombres.
- Fuera del repo: base `blackticket_demo` (cuenta `luis.salas@prueba.test` → `cuenta.salas@prueba.test`, «Encargado de
  cuenta»; demo de promotor, supervisor y puerta con nombre de rol) y el seeder local
  `C:\dev\secrets\seeders\boletera\seed.ts` (mismos tres). Se dejaron nombres inventados de compradores en pruebas de
  otros módulos (no son personal).
- Verificado: jest client-hub 60/60, tsc de API 0, eslint y prettier limpios. Capturas retomadas (24) en
  `C:\dev\datos\proyectos-claude\black-ticket\salas-2026-12-16\` con `galeria.html`; las anteriores en
  `salas-2026-12-16-antes-sin-nombres\`. Nada desplegado.
- Después (pedido del hilo): «TicketOS» → «Black Ticket» en el menú lateral y la miga de pan del admin (y dos comentarios); capturas retomadas.

## Turno 16-12 01:45 (México) · claude-code · salas por evento y accesos del cliente

- Commits: cf0fdd6 (Prisma + API `client-hub` + `docs/SALAS-Y-ACCESOS.md`), 087d9bc (admin, promotor, taquilla),
  y este. Migración `20261216130000_salas_y_accesos` solo en `blackticket_demo`.
- Rutas: `/client-hub/inbox|rooms|events/:id/room(/threads|/members)|threads/:id(/messages|/protocol|/summary)|
  clients(/:orgId(/accounts(/preview)))|accounts/mine|me/account|me/password|accounts/:id(/reveal|/password)`.
  Promotor entra con `@PromoterPortal()`; el servidor filtra (404 a lo ajeno).
- Env nuevo: `VAULT_KEY` (32 bytes hex/base64) y `VAULT_KEY_VERSION`; documentado en `.env.example`. Sin ella no hay
  bóveda. Para producción: generar, guardar en `C:\dev\secrets\boletera` y subir por SSH.
- Choques: `catalog.ts` lo commiteó otro hilo en 78a2e2f con mis dos líneas (Lo tuyo, Salas y accesos); en
  `schema.prisma` y `app.module.ts` subí solo mis líneas. El cliente Prisma generado (`packages/database/generated`)
  no lo commiteé porque mezcla cambios de otros hilos.
- Pruebas: `pnpm --filter api exec jest src/modules/client-hub` (60). Capturas: `C:\dev\datos\proyectos-claude\
  black-ticket\salas-2026-12-16\`.
- Siguiente: paridad Android/iOS (sala, «Lo tuyo», soporte de taquilla y puerta), capataz completo, notificaciones
  push de «te escribieron».

## Turno 16-12 08:10 (México) · claude-code · automatizaciones, conciliación Banorte, taquilla con color

- Commits: 15b98c0/8f56550 (taquilla color), f8cc5f8 (conciliación), 78a2e2f (automatizaciones + arreglos de dinero),
  4306ee2 (Dinero en teléfono). Migración `20261216120000_automation_runs` aplicada solo a `blackticket_demo`.
- Demo: `pwsh -File C:\dev\temporal\boletera-demo\sin-docker\prender-oculto.ps1 -Solo api|apps|worker|todo`
  (sin ventana; logs en esa carpeta). La API de :4000 corre el `dist` nuevo (rebuild 16-12).
- MENORES abiertos de la revisión fría (no arreglados): `completeOrder` lee sin bloqueo y actualiza sin condición de
  estado (admisión general podría tomar un HELD ajeno si `expire-holds` falló >24 h); conciliación toma 500 candidatos
  por `createdAt asc` (preventa >500 SPEI/OXXO en 48 h se atrasa); el `catch` de conciliación pisa metadata del intent;
  buzón de avisos fuera de la transacción del cobro; `payment.pending` reenviado desde el buzón sin enlace de acceso;
  `offerNext` de lista de espera sin condición (dos barridos pueden avisar dos veces); recordatorios con `take: 5000`;
  `expire-pending-orders` no filtra por canal.
- Siguiente: capataz completo admin y taquilla; color con sentido en admin/puerta; log de webhooks Banorte entrantes.

## Turno 16-12 01:15 (México) · claude-code · motor de conceptos de cobro

- Código: `common/charges/*` (tipos, valores por omisión, `computeCharges`, herencia, reembolsos, reventa, congelado de
  líneas, `ChargeRulesService` con caché de 30 s, `EventStatementService`); `pricing-rates.ts` (`chargesFor`,
  `priceBreakdown` sin campos internos); `pricing.service`, `orders.service`, discovery, inventory, Profeco y reventa
  pasan canal, forma de pago, MSI y oferta; endpoints `pricing/charge-rules*`, `pricing/events/:id/fiscal|statement`,
  `promoter/events/:id/statement(.csv)`.
- Admin: `dinero/_ticket/ConceptosSection.tsx`, `charges.ts`, `conceptos.module.scss`; `components/event-numbers/Statement.tsx`.
- Para probar en local sin tocar los servidores de otras sesiones: `NEXT_DIST_DIR` en `apps/admin/next.config.ts`
  permite una segunda copia del admin; la API se compila a una carpeta aparte con `tsc -p tsconfig.build.json --outDir`.
- Ojo: la API carga `.env` con override; para otra copia hay que precargar dotenv sin override.

## Turno 14-12 17:05 (México) · claude-code · web: promotor Ventas cruzadas, selector de evento, textos largos del admin

- En main: 886b3f9, e44297a, 9e1e779. Nada desplegado. Detalle en `BITACORA.md` (entrada 14-12 14:00–17:05).
- API nueva: `GET /promoter/events/:eventId/sales-matrix`. Las apps aún no la usan (paridad pendiente en Android e iOS).
- Sigue: tienda (títulos recortados en portada, compra, cuenta), supervisor, puerta, capataz completo y capturas para Adam.
- La API local en :4000 corre `dist` reconstruido contra `blackticket_demo`; web, admin y taquilla son de otro hilo.

## Turno 14-12 13:45 (México) · claude-code · iOS ronda 3 del capataz (barra, BLOQUEO/GRAVE de iOS, capturas r3)

- En main (iOS, todo con trailer `Agente: claude-code`): 4faa6fe, 9abef32, 409712c, 9093f43, 67ab12b, 9c0b814, ad8b737,
  dd0e87f, 9fda7a5, e767d8c, f026544, 132f983, ddc0da0, c2ebbf3, abbd1b3, d53c98f, 3058223. Nada desplegado ni subido a
  tiendas (el capataz no ha dado 10/10 a iOS).
- Pruebas: `ios-build.yml` 49208509874 (132f983) 1196 pruebas y 49214545282 (c2ebbf3) 1199 pruebas, 0 fallas. Se
  usaron las 6 rondas de compilación permitidas. abbd1b3 solo compiló en las corridas de capturas; d53c98f y 3058223
  son solo capturador. Prueba editada: `testSinHaceCuantoNoTocaTextosSinEl` (esperaba «p. m..», ahora «p. m.»).
- Código nuevo clave: `ContenidoConBarraInferior` (la barra de pestañas ocupa su renglón; se esconde con riel,
  teclado y `.ocultaBarraInferior()`), `ReglasVeredicto.compactaDebajoDe = 400` (veredicto de Puerta compacto
  acostado), `ApoyoDeHistorialView` en `PuertaComunView.swift`, `TaquillaEntregarView` en dos paneles con el teléfono
  acostado, `UI/Comun/Adaptable.swift` y `AdaptableEquipo.swift` para el iPad.
- Capturador (`BlackTicketUITests/CapturasUITests.swift`): `predicadoDeTexto` (espacio normal, fino o fijo),
  `franjaDeLaLista`/`deslizarLista`/`tarjetaDeEventoALaVista` (panel correcto del iPad acostado), `asegurarDigitos`,
  `cerrarHoja` con comprobación por pantalla, foco del correo con reintentos. Si el grupo `iphone-vertical` completo
  pasa de 120 min, se corta: partirlo con `perfiles`.
- Capturas: `C:\dev\datos\capataz\boletera-app\2026-12-13-r3-ios\` (454 PNG, `INDICE.md` con procedencia por perfil y
  variante). Corridas 49215014998, 49222554948, 49225872345, 49368068177 (`855687a`, letra grande de promotor, taquilla y puerta en iPhone vertical).
- Falta (de iOS): Apple Wallet (COMP-07, certificado de pases y decisión de Adam); AUTH-07/COMP-13 (logo 3D y arte de
  evento); PR-14 (neto: no hay dato en el API); TQ-14 (QR en Entregar); PU-17 (decisión de Adam); PU-21 y PU-22; MENORES
  TQ-18, PU-23, PU-24, PU-26. Android: PU-07 (`ReglasPuerta.kt`). TQ-04: IVA sobre precio sin cargo, duda para la contadora.
- Defecto abierto (iPhone horizontal): el error de «Entrar» y los campos de «Crear cuenta» paso 1 quedan bajo el botón
  fijo (`auth-entrar-errores`, `auth-crear-cuenta-paso1-lleno`). Arreglo probable: en `MarcoAcceso`, con la cabecera
  `.minima`, dar al formulario un inset inferior igual a la altura del botón y desplazar al campo con error.
- Siguiente: revisor fresco sobre los commits; re-capturar solo lo que cambie.

## Turno 13-12 22:45 (México) · claude-code · revisión de todo lo pedido: buscador, promotor y abonos en línea

- Commits: ed70c0e (artistas reales en `smart-search.suggest` y `discovery.suggest`), c4c4b0a
  (`promoter-portal/events/:eventId/buyer-types`), cb4a769 (abonos en línea en API + migración 20261214030000),
  3ac4f7f (web `/abonos` y `/abonos/pago/[publicId]`).
- Abonos: `SeasonCheckoutService` es un `ExternalChargeHandler` de tipo `season` (copia del de membresías). Cupo:
  `soldQuantity lte max - qty` en `activate`; si no cabe, `season_pass.sold_out` y reembolso pendiente.
- Probar la API desde `src/` sin tocar la de :4000: preload que cambia el puerto a 4010, ignora el `.env` de la raíz
  (`NODE_ENV=production`) y deja `REDIS_URL=''` (sin Redis el candado de idempotencia niega el cobro).
- Base local `boletera` al día con las migraciones de main (16 aplicadas el 13-12).
- Falta: abonos en Android e iOS; (`/abonos` ya visto: la API de :4000 usa la base `blackticket_demo`, donde está el abono `temporada-2027-demo`); carga 5k/20k.

## Turno 13-12 22:20 (México) · claude-code · admin sin relleno, cartelera de eventos, puerta por día, 3D pasada 7

- En main: eccdba3 y 650a20d. Nada desplegado; Adam no ha dado el sí.
- `catalog.ts`: `hidden: true` oculta la entrada del menú sin quitar la ruta ni el permiso. `eventItems` trae «Órdenes».
- `events/page.tsx` + `events.module.scss`: cartelera; pasado = `COMPLETED` o inicio hace más de 6 h.
- `components/event-numbers/BuyerTypes.tsx` (se pinta con 2 tipos o más) y `DoorDays` en `EventNumbers.tsx`.
- API: `summary` devuelve `door: [{ day, entries, exits }]` (lecturas válidas de `TicketScan`; salida = `reason = 'EXIT'`).
- 3D: grada con `py > 2.2·k` es losa de `pitch·4`, no columna al piso.
- Siguiente: leer la medición de tienda (`cap-tienda.json` del scratchpad), volver a medir admin y taquilla, 3D en
  teléfono, medición final y capturas para Adam. Apps: pintar tipo de comprador y puerta por día en el promotor.

## Turno 13-12 18:20 (México) · claude-code · iOS: mapa nativo del recinto (paridad con Android 0ca7782)

- **Entregado:** f35733e y 004f02b en main. `ios-build.yml` verde, run **49182906239, 1032 pruebas** (940 + 92 nuevas).
  Detalle en `BITACORA.md` (13-12, 18:20).
- **Dónde está:** lógica pura en `apps/mobile-native/ios/BlackTicket/Data/Mapa*.swift` (`MapaRecinto`, `MapaCamara`,
  `MapaZonas`, `MapaLetreros`, `MapaSeleccion`, `MapaEstado`); UI en `UI/Comprador/Mapa/` (`MapaRecintoView`,
  `MapaControl`, `MapaGestos`, `MapaPintura`, `MapaPiezas`, `MapaDeFicha`); integración en `EventoModelo`,
  `EventoDetalleView` (una columna / dos paneles), `EventoZonasView`, `EventoBarraAccion`, `ApiComprador`
  (`eventoConMapa`, `paginaDeAsientos`, `apartar` con `asientos`) y `CompraTextos.asientoTomado`.
- **Reglas que no se tocan:** la regla de negocio sigue en la API; zona = oferta con `section.slug == offer.zone`; sin
  WKWebView; los gestos son una capa UIKit para que el arrastre de un dedo en «Ver todo» pase al ScrollView.
- **No se pudo:** ver la pantalla (sin Mac/simulador local). Pendiente: capturas con `ios-capturas.yml` (otra sesión;
  no se tocó `BlackTicketUITests`, `scripts` ni ese workflow) y revisión del capataz; 60 fps sin medir.
- **No tocado:** Android, API, web, paquetes, `stash@{0}` (autostash previo).

## Turno 13-12 (tarde-noche, 17:20 México) · claude-code · iOS: capturas reales del simulador en GitHub Actions

- **Entregado:** `C:\dev\datos\capataz\boletera-app\2026-12-13-r2-ios\` con 340 PNG y `INDICE.md` (conteos por perfil y variante,
  qué no se pudo y por qué, hallazgos). Perfiles: auth, comprador, admin, promotor, taquilla, puerta. Variantes: iPhone 16 Pro
  vertical, horizontal, letra grande (todos), oscuro (solo admin) e iPad Pro 11 vertical y horizontal. Barra de estado a 9:41.
- **Cómo se sacan:** `gh workflow run ios-capturas.yml --ref main` (opcional `-f grupos=iphone-vertical,iphone-horizontal,ipad`
  y `-f perfiles=taquilla,...`). `.github/workflows/ios-capturas.yml` (macos-15, un job por grupo + `reunir`): compila la app
  DEBUG, levanta **el API real del repo** en el runner (Postgres 16 por brew en 5433, Redis, migraciones, API Nest en
  `localhost:4001`) y las UITests (`apps/mobile-native/ios/BlackTicketUITests/CapturasUITests.swift`) inician sesión con cada
  cuenta de prueba y recorren las pantallas. Sin modo demo en la app. Scripts: `apps/mobile-native/ios/scripts/{api-ci.sh,capturas-ios.sh,simulador-capturas.py}`.
- **Decisión sobre la siembra:** el `seed.ts` real con cuentas y contraseñas vive fuera de GitHub (regla 10 y AGENTS.md). Por eso se
  creó `packages/database/scripts/seed-ci.ts`: datos obviamente falsos (ci.example.com), contraseña inventada en cada corrida
  (`CI_SEED_PASSWORD`, enmascarada, nunca en el repo) y se niega a correr si `DATABASE_URL` no es localhost. Adam debe confirmar
  que le parece bien este motor sin datos.
- **Corridas:** base `49169036896` (verde, commit 9eac0d9, app con la ronda 3 y 7a68b7e de la otra sesión). Taquilla de `49174187273`
  (verde, 95d7a30; misma app, la prueba ahora sigue la hoja «Retomaste el turno»). Las anteriores (`49147174859`, etc.) quedaron en
  `datos\capataz\boletera-app\_pruebas-ios-2026-12-13\` y no se usan.
- **Cambios míos en la app (solo `#if DEBUG`):** `SessionStore.swift` (argumento `-BT_REINICIAR_SESION` limpia sesión y `taquilla.*`),
  `PuertaEscanerView.swift` (campo de demostración arriba con `-BT_DEMO_PUERTA_CAMPO 1`). Nada de lo que ve el usuario cambió.
- **Seguridad respetada:** no se compró, cobró, registró, entregó ni transfirió nada. Las hojas de cobro se abren y se cancelan;
  «Cerrar ese turno y abrir uno nuevo» nunca se toca.
- **No se pudo capturar:** (1) hojas de cobro efectivo y tarjeta en iPhone vertical y letra grande: el botón «Cobrar $…» queda
  tapado por la barra de pestañas (defecto de la app); (2) admin letra grande: tarjeta del evento bajo la barra (sin ficha ni
  zonas del evento en esa variante); (3) comprador letra grande: primera tarjeta de «Música» bajo la barra (se usa otra);
  (4) admin iPad vertical: una de las tarjetas no se pudo tocar, pero otra abrió la ficha (13 capturas); (5) admin iPhone
  horizontal: la ficha del evento no se abrió (10 capturas; no se sabe si es defecto de la app o de la detección).
- **Hallazgos para el capataz** (detalle y archivos en `INDICE.md`): la barra de abajo tapa Entrada/Salida de Puerta y los botones
  «Cobrar» y «Cerrar caja» de Taquilla en iPhone vertical y letra grande (iPad ya usa riel y no pasa); causa probable
  `MarcoConBarra` con `safeAreaInset` frente a contenido que llega al borde; en letra grande la barra parte «Órdenes»; en Puerta
  horizontal el error de cámara se dibuja sobre los botones y el veredicto es más alto que la pantalla; en iPad vertical el texto
  de error se sale del visor; texto técnico «Usa ?from=…» visible en Admin · Órdenes. **No se cambió el código visible de la app:**
  pide el visto bueno de Adam.
- **Commits de este trabajo (todos en main):** 63bf9fd, f83a474, 39d6a9c, 807510f, a14992c, 7189b50, 0ce56bc, 6a07943, fedb5e3,
  2dadb6b, 301cc02, ec53c34, 95d7a30 (más este RELEVO y la bitácora).
- **Notado, no tocado:** `stash@{0}` ("autostash", de un `pull --rebase --autostash` fallido de este arnés) guarda cambios de
  otra sesión (Android/web); los archivos se restauraron a mano y el stash sigue sin borrarse (no hay orden de Adam). Hay cambios
  sin commit de otra sesión en `apps/admin`, `apps/web`, `apps/taquilla` y un `MapaRecinto.swift` nuevo en iOS: no son de este turno.
- **Pendiente:** que el capataz califique las capturas; decidir con Adam si se arregla la barra (iPhone) y los defectos 3 y 4;
  repetir `ios-capturas.yml` tras cada ronda de diseño iOS.

## Turno 13-12 19:50 (México) · claude-code · admin a 9.7 y mapas 3D, pasada 6

- En main, sin desplegar: ee0634a, 6e874eb, e234057 (admin, rondas 11 a 13) y e13cd38 (mapas 3D, pasada 6). Detalle en `BITACORA.md` (entrada 19:50).
- Admin: 9.7/10 en los 11 tamaños (informe `2026-12-13_1856`). Falta volver a medir tras la ronda 13 y resolver `canon-filas` de /orders en tablet.
- Siguiente paso: levantar Docker y los servidores (API 4000, web 3040, admin 3001, taquilla 3002), medir admin, arreglar tienda (carrusel a 820/844), confirmar taquilla y seguir con el 3D (fondo del recinto). Al cerrar: capturas de todo y lista de faltantes para Adam.
- No tocar el capataz (`capataz.mjs`, `lib/`). No desplegar sin el sí de Adam y 10/10.

## Turno 13-12 17:30 (México) · claude-code · capataz rondas 9 y 10 del admin y mapas 3D

- En main, sin desplegar: 405f1aa, a0150f0, 6417d6f, a24fb6b. Detalle en `BITACORA.md` (entrada 17:30).
- Admin: la medición tras la ronda 9 dio 0/10 por datos de prueba largos; la ronda 10 (a24fb6b) lo corrige en
  `events/_ticket/frame.module.scss` (bloque final), `orders/page.tsx`, `dashboard/*`, `shell.module.scss`,
  `staff/staff.module.scss`. Medición nueva en curso: log `capataz-r11-admin.log` en el scratchpad de la sesión; el
  informe queda en `C:\dev\datos\capataz\black-ticket-admin\<fecha>`.
- Mapas 3D (`packages/venue-3d`): `SectionNameLabels.tsx` nuevo. El paquete solo tiene `check-types`.
- No editar `C:\dev\scripts\capataz\capataz.mjs` ni `lib/`: el rigor se logra corrigiendo, no tocando la herramienta.
- Sigue: leer la medición, tienda, taquilla, mapas 3D (teatro, teléfono, fondo), medición completa y revisión a ojo.

## Turno 13-12 15:35 (México) · claude-code · iOS: promotor, taquilla y puerta (paridad con 307a157)

- En main: 7a68b7e. Solo `apps/mobile-native/ios/` (BlackTicket y BlackTicketTests). **Run verde 49164793891: compila y 940
  pruebas pasan.** Reglas puras nuevas, con pruebas: `Data/ReglasPuerta.swift` (tono y palabras del veredicto, código
  `BT-XXXXXX`, hora del historial, chip y estado de envío, función y cifras recordadas, medidas del veredicto),
  `UI/Comun/AdaptableEquipo.swift` (riel desde 600, topes de columna, teclado de 4 filas de 56 a 96 pt, tinta del avatar),
  `Data/TaquillaApertura.swift` (campo decimal y estados de Abrir caja) y `Data/SesionVencida.swift`.
- Pantallas: `MarcoConBarra` ahora es adaptable (riel o barra); Abrir caja mide el alto libre y cambia a campo si el
  teclado no cabe; veredicto de la puerta reescrito (ámbar sin comprobar, ícono, «Toca para cerrar», hoja 0.86 con letra
  grande); Entrar dice «Tu sesión venció» con el correo y sin «Crea tu cuenta» (`SessionStore.sesionVencidaInfo`).
- Pruebas existentes: solo cambió una expectativa de `PuertaRonda2Tests` (el código sin señal ahora es `BT-USAR01`, mismo
  formato que el resto). Nada se debilitó.
- Quedó igual a propósito: el botón «Abrir caja» (las UITests del otro agente lo buscan) y el aviso verde `avisoDeEntrada`
  del comprador. `stash@{0}` sigue sin tocar.
- iOS no se pudo ver en simulador desde aquí: falta la ronda de capturas del capataz (`ios-capturas.yml`).

## Turno 13-12 13:30 (México) · claude-code · app: Apple/Google, eliminar cuenta, claves de puerta y ronda 3

- Decisiones de Adam (13-12): Apple y Google sí; SMS después; firma del QR sin señal con claves solo del día; comprador
  en oscuro; proyecto de Google Cloud «Black Ticket» con «Mi cuenta de facturación de Maps»; nada a revisión de tiendas
  hasta 10/10.
- En main, sin desplegar: aa8bafa (Android ronda 3 + búsqueda por nombre en `admin/orders`), 3fc1461 (API:
  `POST /auth/social/nonce|google|apple|identities`, `DELETE /auth/me`, manifiesto `?keys=1`; migración
  `20261213161951_user_identity`, solo agrega; variables `GOOGLE_CLIENT_IDS`, `APPLE_AUDIENCES`,
  `SOCIAL_NONCE_REQUIRED`), deb9ab6 (Android: Google con Credential Manager, eliminar cuenta, puerta con claves; 369
  pruebas) y 4d54cdb (iOS: lo mismo + ronda 3; run verde 49155900975 con 886 pruebas).
- Revisión en frío del API: 10 hallazgos cerrados. Queda fuera: el SSO web `loginWithOauth` liga por correo a cualquier
  rol (mismo riesgo, ticket aparte).
- Consolas (hecho en el Chrome de Adam): Apple App ID `mx.boletera.mobile` con Sign in with Apple; Google Cloud
  `black-ticket-517618` con clientes web, iOS y Android de pruebas. Identificadores en
  `C:\dev\secrets\boletera\google-apple-login.md`; puestos en `apps/api/.env` local y en `~/.gradle/gradle.properties`
  (`GOOGLE_WEB_CLIENT_ID`). Google quedó en modo Prueba: para publicar faltan dominio y aviso de privacidad. Falta el
  cliente Android de producción (SHA-1 de la llave de subida y de Play).
- Capataz: ronda 2 Comprador 5.5, Entrar 6.0, Admin 5.5 (`C:\dev\datos\capataz\boletera-app\2026-12-13-r2`). Faltan
  capturas y revisión de promotor, taquilla y puerta, iOS en simulador (`ios-capturas.yml`) y la ronda 3 de capturas.
- Pendiente: correo y WhatsApp de soporte reales (Adam); acceso de promotor a un evento demo; subida a TestFlight/Play
  interna desde Actions cuando haya 10/10; `stash@{0}` (autostash de las 11:30) es duplicado ya recuperado: revisar y tirar.
- Lección: no correr `git pull --autostash` mientras un agente escribe.

## Turno 13-12 (tarde) · claude-code · iOS: ronda 2 llevada a SwiftUI

- En main: 73ce6e8 (base común) y f8c9b9e (comprador, admin, promotor, taquilla, puerta y sonido/háptica del equipo).
  Todo en `apps/mobile-native/ios/`. Se compila y prueba solo en Actions (`ios-build.yml`); no hay Mac.
  **Run verde 49101423226: compila y 646 pruebas pasan** (antes 376). https://github.com/AdamPark7014/BOLETERA-app/actions/runs/49101423226
- Base: letra Archivo (copias con nombre PostScript único en `Resources/Fonts`), escala de 7 tamaños con Dynamic Type,
  componentes únicos (`ComponentesBT.swift`), pantalla de arranque negra con B dorada, Entrar y Crear cuenta con errores
  por campo, Perfil de los 5 perfiles, Apariencia (Automático/Claro/Oscuro) y admin oscuro. iPad y teléfono horizontal
  habilitados (`TARGETED_DEVICE_FAMILY` 1,2).
- Pendiente iOS: `DELETE /auth/me` (hoy «Eliminar mi cuenta» abre un correo a soporte), verificar el celular por código,
  Google/Apple, correo y WhatsApp de soporte reales (`SOPORTE_EMAIL`/`SOPORTE_WHATSAPP` en `project.yml`), firma del QR
  sin señal en la puerta (el manifiesto no trae clave), búsqueda con IA (token 401), `cashierId` en `session/start`.
- Nada subido a TestFlight ni a tiendas; falta revisión a ojo del capataz en simulador.

## Turno 13-12 08:30 (México) · claude-code · app móvil nativa, ronda 2 del capataz

- En main: 089d024/777ee21 (ícono 3D aprobado por Adam: boleto negro con filo dorado, con cuerpo; Android adaptativo +
  monocromo, iOS AppIcon 1024) y dbc8057 (ronda 2 en Android: base común `ui/comun`, letra Archivo, splash negro, Perfil
  con eliminar cuenta y Legal, y arreglos de comprador, admin/promotor, taquilla y puerta; API: `admin/orders` con
  filtros y admisión manual sin acentos `access.names.ts`). 229 pruebas Android, 34 jest y tsc en verde. Sin desplegar.
- Ronda 1 (capturas en `C:\dev\datos\capataz\boletera-app\2026-12-13-r1\REVISION-*.md`): Comprador 4.5, Admin 4.5,
  Promotor 5.0, Taquilla 5.0, Puerta 5.5. Ronda 2: capturas con matriz completa en curso; luego revisores frescos.
- Lección: un solo agente maneja el emulador (5554 = AVD nexara_phone); cuatro a la vez se pisaron y agotaron la RAM.
- Decisiones pendientes de Adam: firma del QR sin señal (el manifiesto no trae clave por boleto); dar acceso de
  promotor a un evento demo para capturarlo; endpoint DELETE /auth/me; SMS del celular; Google/Apple; soporte real
  (correo/WhatsApp); referencia de tarjeta y `usedAt` en el API; `getEventManifest` sin filtro por organización.
- iOS: paridad de la ronda 2 en curso (se compila en Actions, ios-build.yml).

## Turno 13-12 01:00 · claude-code · rediseño para teléfono

- En main (acd9c00), sin desplegar: admin con barra inferior y tarjetas, taquilla con letra de quiosco, tienda con una
  sola escala. Detalle y pendientes en BITACORA.md (entrada del 13-12 01:00). Falta la segunda medición del capataz.

## 12-12-2026 (claude-code): promotor por evento, admin sin relleno y favicon

- Regla de Adam: el admin interno ve todos los eventos y su margen; desde cada evento crea el usuario del promotor,
  que ve solo ese evento, en 5 módulos y sin cargo por servicio, comisión ni IVA. Dos dominios, sin subdominios.
- Base: modelo `EventPromoterAccess` (eventId, userId, createdById, revokedAt), migración
  `20261213100000_event_promoter_access` (solo agrega). Tras `prisma generate`, correr
  `packages/database/scripts/sync-prisma-client.mjs` (o `pnpm --filter @boletera/database prisma:generate`), si no el
  API en `dist` no ve el modelo nuevo.
- API `modules/promoter-portal`: `GET /promoter/events`, `GET /promoter/events/:id/summary` (sin `internal` para
  PROMOTER), `GET /promoter/events/:id/sales.csv`; `GET|POST /events/:id/promoters`, `POST …/:userId/password`,
  `DELETE …/:userId` (solo ADMIN/SUPER_ADMIN). `RolesGuard` y `PermissionsGuard` niegan a PROMOTER toda ruta sin
  `@PromoterPortal()`. Las cortesías ya no las emite PROMOTER y solo en eventos de la organización de quien las
  emite. El dinero del portal excluye `channel = COURTESY`. Revisión en frío hecha; hallazgos atendidos.
- Admin: `/promotor` (5 módulos, pestañas abajo en el teléfono), `components/event-numbers/EventNumbers.tsx`,
  secciones de evento `numeros` («Ventas y margen», cap `finance.view`) y `promotores` (cap `org.manage`).
  `PlatformShell` y el login mandan a PROMOTER a `/promotor`; `permissions.ts` PROMOTER = []. Menú sin Organización,
  Marca, Llaves de API, Plan y módulos ni Bitácora; pasarela solo súper admin. `lib/web-url.ts#publicAsset` para
  portadas relativas (la tienda corre en :3040). Favicon nuevo (B del logo) en admin, taquilla y tienda; generador
  `C:\dev\scripts\capataz\_bt-favicon.mjs`. Capturas: `_bt-promotor.mjs`.
- Capataz (auditoría completa 12-12): tienda 0/10, admin 0/10, taquilla sin medir (no estaba prendida). Corregido:
  tarjetas con recinto en 2 renglones, folios de órdenes, portadas 404 del admin, barra de guardar en Equipo.
  Pendiente: re-auditar y seguir (tamaños y familias de letra, imágenes estiradas, CLS, tarjeta huérfana, carrusel).
- Pendiente: desplegar (sí de Adam; la migración y el cambio de permisos de PROMOTER aplican al desplegar).

## 12-12-2026 (claude-code): colores de zona y lista corta

- Regla de Adam: libre en gris, ocupado (y su público) con el color de la zona. `venue-3d`: `seatInstanceColor`,
  `FREE_GRAY`, `personColors(zone, hash, body, head)` usado también por `StandingCrowd`. Web `SeatMapViewer#fillAt`.
- `zone-family.ts`: `zoneFamily` devuelve `note` (visibilidad) y separa el número final («Platea 103»); `withoutNote`.
- Página de butacas: API `SEAT_PAGE_MAX` 5,000 y web `SEAT_PAGE_LIMIT` 5,000 (la API vieja recorta a 2,000, compatible).
- `recinto.py`: teatro con palcos altos → cámara sobre la luneta en el eje del escenario.

## 12-12-2026 (claude-code): pulido de mapas, deformar en el editor y portadas de Blender

- `project.ts`: giro autorado → `π − yaw` con volteo hacia el escenario; prueba de 0 de espaldas en `smoke-template-spacing.cjs`.
- `venue-engine/src/section-transform.ts`: `transformSection`, `sectionFrame` (marco con −v al escenario), `makeTransformer`
  (ancho/fondo/inclinar/curvar medido desde la primera fila; curva negativa limitada para no doblar), `faceSectionToStage`.
  Giro puro conserva `blocks`; deformar los quita. `seat-index.ts`: casco de butacas si la sección no trae `shape`.
- Admin `SeatMapEditor.tsx`: herramienta `'transform'` (`xf`, `xfBaseRef`, `previewTransform`, `applyTransform` con
  comando snapshot desde `mapBefore`, `cancelTransform`, `xformOverlay`, drag `mode: 'xform'`), `fitAll` al abrir.
  `SeatCanvasLayer.drawSections`: etiquetas cortas sin encimarse. Prueba: `C:\dev\scripts\capataz\_bt-deformar.mjs <dir> <venueId> [w h]`.
- Blender: `tools/render-blender/recinto.py` y `portadas.sh` (Blender en `C:\Program Files\Blender Foundation\Blender 5.3`).
- Visor 3D: `overlayTop`/`overlayBottom` fuera de `.canvas`.
- Pendiente: desplegar (sí de Adam), render de Degollado en picada, tipografía de la ficha.

## 12-12-2026 (claude-code): mapa desde un plano con IA

- `venue-engine/src/plan-venue.ts`: `PlanBrief`/`PlanZone`, `sanitizePlanBrief` (rechaza basura), `generateFromPlan`
  (filas en arco alrededor del foco del escenario, niveles, zonas GA con `capacity`, recorte al aforo exacto, cupo de
  silla de ruedas con `ensureAccessibleSpaces` + lo que falte en la zona mayor). Prueba en `smoke-template-spacing.cjs`.
- API: `POST /venues/:venueId/layout/from-plan` (ADMIN, SUPER_ADMIN, VENUE_MANAGER; 6/min) → `{mapData, brief}` sin
  guardar. `venue-ai.ts#readPlanWithAi`: Haiku, `effort` medium y luego low, thinking adaptive, `max_tokens` 8000,
  75 s; puntos como `{x,y}` enteros. `main.ts`: `bodyParser:false` y json de 12 MB solo en `/venues/*/layout`.
  La puerta tenía tope 1,024 para boletera: subido a 8,192 en PUERTA-IA-app. Sonnet no está permitido para boletera.
- Admin: `SeatMapEditor` prop `onReadPlan` y bloque `createGroup`; `panels/PlanImportPanel.tsx` y `PlanMapPreview.tsx`
  (canvas). También en `VenueBuilder`/`TemplatesPanel`. `lib/platform-api.ts#readVenuePlan`.
- 3D: `PhoneLights.tsx` (prop `phones` en `InstancedSeats` y `StandingCrowd`, solo en concierto sin modo calor),
  focos de sala en `VenueArchitecture`, pista más oscura y hasta 6,000 personas en calidad alta.
- Prueba de punta a punta: `C:\dev\scripts\capataz\_bt-plano-e2e.mjs <dir> <plano.png> <aforo>` (no guarda).
- Pendiente: capataz del editor de mapas completo (0/10 por el panel lateral y la lista de secciones heredados).

## 12-12-2026 (claude-code): demo completa en recintos reales

- `real-venues.ts`: `arena-cdmx-concierto`, `arena-monterrey-{deportes,concierto}`, `teatro-metropolitan`,
  `teatro-degollado`, `auditorio-citibanamex[-pista]`. Ayudantes `roundedRectPath`, `fillRing` (palcos con `boxEvery`,
  `metadata.box`), `trimCheapest` (recorta del escalón más barato), `gaZone` (sección sin butacas con `capacity` y
  `shape.points`). `migrate.ts#hydrateSection` conserva `capacity` (sin él la pista desaparecía).
- Siembra: `seed-recintos-reales.ts#migrarEventosDemo` (mapa `MIGRACIONES` de recinto viejo → real; ofertas creadas
  llevan la descripción «Zona del plano real»; boletos `RV-…`). Para la demo: `DATABASE_URL` con la base
  `blackticket_demo` (el `.env` de `packages/database` apunta a `boletera`, que tiene otro esquema). `@boletera/venue-engine`
  se resuelve a `dist` desde scripts: compilar antes (`seed:recintos` ya lo hace).
- `venue-3d`: `StandingCrowd.tsx` (`GaZone3D`, `mapToWorldFromSeats`), `SportsCourt.tsx` (escenario `kind: 'field'`),
  modo de calor `'occupancy'`, props `gaZones` y `onPickGaZone`. `bowlLayout.ts` ahora pasa `depth` y `kind` del escenario.
- Web: `EventPurchaseClient#editProposal` (propuesta → selección del mapa), `SeatMapViewer` prop `onPickGaZone`,
  `useInventoryFeed` con reintento en 429 y 125 ms entre páginas.
- Pendiente: backlog de `investigacion-profunda-2026-12-12/INVESTIGACION.md`; ocupación también en el 2D; Android.

## 12-12-2026 (claude-code): 3D realista

- `venue-3d/src`: `VenueArchitecture.tsx` (edificio desde `venueBounds(butacas)`; muro y cinta con `BackSide`, la cinta
  con `repeat.x` negativo para que el texto no salga al revés; techo y señales solo con la cámara dentro),
  `ConcertStage.tsx` (pantalla LED en canvas a 15 fps, haces con `ShaderMaterial` aditivo; frente del escenario = +z),
  `seatGeometry.ts` (tapiz y estructura fusionados; el asiento mira a −z), `SceneEffects.tsx`, `quality.ts`
  (`low` teléfono: sin AO, sin reflejo, sin sombras). `InstancedSeats` pinta público en SOLD/HELD (`crowd`).
  `shotFor` usa `bounds` para «Arriba» y «De lado». Se quitaron `VenueShell`, `StageBlock` y `SectionPlates`.
- Dependencias: `@react-three/postprocessing` 3.0.4 (la 3.2 pide fiber ≥ 9.7; aquí hay 9.6.1) y `postprocessing`.
  `pnpm add` falla en `postinstall` si la API tiene tomado el cliente de Prisma: usar `pnpm install --ignore-scripts`.
- Demo: `BT_DEMO_VENDIDO=0.4` en `seed-recintos-reales.ts`; portadas 4K en `apps/web/public/demo/portadas`
  (`BT_DEMO_PORTADAS_URL` antepone dominio). Scripts: `C:\dev\scripts\capataz\tomas-3d-boletera.mjs` (tomas y fps) y
  `portada-3d-boletera.mjs` (render a 3840×1600). Chrome headless con `--use-angle=d3d11` sí usa la GPU.
- Ficha: `.hero::after` filo dorado tenue (capataz «se funde» a 844), `sizes` 400vw en teléfono, `object-position`
  62 % en pantallas bajas. Capataz 9/10 sin graves; quedan menores del canon (título 104 px, rejilla, pesos, ancho
  en monitor) que esperan la decisión de tipografía de Adam.
- Pendiente: Android sin 3D; GNP 360 con escenario central real; NO desplegado (Adam debe confirmar).

## 12-12-2026 (claude-code): «mejor lugar» con punto focal

- `apps/api/src/modules/inventory/best-seats.ts`: `pickBestSeats` (bloque seguido por fila, castigo 0.12 por butaca
  suelta, sueltas por puntaje si no hay juntas), `scoreSeats` (viewQuality o cercanía `minDist/d` ×0.7 + frente ×0.3),
  `stageFocalPoint` (centro del escenario del `EventSeatMap.snapshotData.venue.stage`). Pruebas en `best-seats.spec.ts`.
- `inventory.service.ts#createBestAvailableHold` lee TODAS las butacas de la oferta (libres y ocupadas) con `seat.x/y/
  viewQuality`; sin butacas libres suficientes → 400; responde `together` y `viewScore` (0–100 dentro de la zona).
- Web `EventPurchaseClient.tsx`: estado `proposal`, `acceptProposal`, `retryProposal` (pide antes de soltar),
  `dropProposal`, efecto que libera al cambiar zona/cantidad/modo, `scrollIntoView` al aparecer; estilos `.proposal*`.
- Android `BuyerApi.parseHold`: etiqueta estructurada primero. Falta vista desde el asiento en Android.
- Pendiente: imágenes pre-renderizadas por grupo de butacas (estudio §3), GNP como un recinto con dos configuraciones.

## 12-12-2026 (claude-code): recintos reales y 3D completo

- `venue-engine/src/real-venues.ts`: `generateRealVenue('auditorio-metropolitano'|'auditorio-gnp-concierto'|
  'auditorio-gnp-360')`, 44 u/m, recorta al aforo oficial (5,634 / 7,500 / 10,500). `smoke-template-spacing.cjs`
  prueba espaciado y aforo exacto.
- `project.ts`: `MAX_SEATS_3D=60000`, `seatSize` estimado, `elevScale` proporcional, escenario con `height`.
- `venue-3d`: `Venue3DViewer` usa `InstancedSeats` (tamaño por `seatSize`, risers por butaca, LOD apagado). NO poner
  `vertexColors` en materiales instanciados (three 0.170 los pinta negros/grises). Color de sección antes que el gris.
- Web: `lib/zone-family.ts` agrupa «Familia · 103»; `EventStage` y `EventPurchaseClient` (lista plegable y
  `.viewSwitch` Plano | Vista 3D, mapa también en «Mejor lugar»).
- Siembra demo: `packages/database/scripts/seed-recintos-reales.ts` (DATABASE_URL de la demo; ~22 s).
- Pendiente: mejor lugar con punto focal (`inventory.service.ts:828` ordena alfabético), GNP como un recinto con dos
  configuraciones, Gran VIP 101/201 del Metropolitano, vista desde el asiento pre-renderizada. Estudio en
  `C:\dev\datos\proyectos-claude\black-ticket\estudio-boleteras-2026-12-12\ESTUDIO.md`.

## 11-12-2026 (claude-code): capataz por rol

- `capataz.config.json` con grupos comprador, admin, admin-entrada, taquilla, taquilla-entrada (sesiones en
  `%LOCALAPPDATA%/capataz/sesiones/black-ticket-{admin,taquilla}.json`). Ronda 7: sin bloqueos en ningún rol.
- Commits 694122f y ea0c779: borde de campo `$bt-control-border` (3:1), controles admin 40/48 px, taquilla con
  tokens de letra ≥16 px y grises a 7:1 en `apps/taquilla/app/globals.scss`, tablas del admin apiladas en teléfono
  (`frame.module.scss`), `/settings` redirige en `next.config.ts`, menú lateral del admin con zona de scroll propia.
- Esperan a Adam: tipografía (Roboto = «genérica», tope 8.9) y barra inferior del admin en teléfono (maqueta antes).
- Fotos demo de Unsplash a 1200 px: el capataz las ve estiradas en portada a 1536.

## 11-12-2026 (claude-code): vista 3D y editor con IA

- 3D (`33617b3`): `reactStrictMode: false` en web (r3f perdía WebGL al remontar en desarrollo), luces locales,
  vistas Libre/Arriba/De lado/Sentarme en `Venue3DViewer.tsx`, mismos tonos que el 2D.
- Editor (`aa92593`): `venue-layout/venue-ai.ts` (Claude por la puerta, JSON acotado) con respaldo en
  `suggestTemplateFromPrompt`; teatro escalable por aforo y zonas. La puerta da 401 hasta que Adam ponga la llave.
- **Pendiente:** festival con aforo fijo y Pista GA como butacas; rondas del capataz por rol; abonos con cobro.

## 11-12-2026 (claude-code): mapa 2D rehecho

- `venue-engine/layout-templates.ts`: `pack()` asigna `priceRank` por nombre y deja escenario con `depth`/`kind`;
  `generateArenaTemplate` en abanico de 170° alrededor del escenario con Pista al frente; estadio con cancha
  (`kind: 'field'`). `shared/types.ts`: `SeatMapStage.depth/kind`, `SeatMapSection.priceRank`.
- Web: `seat-renderer.ts` (círculos sin giro, `computeRowEnds` para letras de fila en las orillas),
  `SeatMapViewer.tsx` (escenario con profundidad, cancha, `--map-ratio` para el alto en teléfono, `fitPadding`),
  `useMapGestures.ts` (`FitPadding`), `zone-tones.ts` (`PRICE_TIERS`: mismo precio, mismo color).
- Prueba: `venue-engine` ahora tiene `test` = `tsc && node scripts/smoke-template-spacing.cjs` (choques < 14 y
  butacas dentro del escenario). `view-quality.test.ts` sigue sin correr nadie.
- `seed.ts` (fuera de Git) fija el precio por escalón y copia `priceRank` y `venue` al snapshot.
- **Pendiente:** teatro/estadio/festival en navegador, vista 3D, editor sin código con IA, rondas del capataz
  (`capataz.config.json` en la raíz).

## 11-12-2026 (claude-code): abonos sin compra pública y demo sin Docker

- `POST /season/purchase/:id` (público, COMPLETED sin cobro, cupo leído fuera de la transacción) se quitó. Ahora
  `POST /season/org/:orgId/:passId/sell` con `JwtAuthGuard + RolesGuard + OrgAccessGuard`, roles ADMIN, SUPER_ADMIN,
  TAQUILLA, TAQUILLA_SUPERVISOR, TAQUILLA_ADMIN; `SeasonService.sellAtCounter` valida con `validateSale` (1–20),
  verifica que el abono sea de la organización, toma cupo con `updateMany` condicionado (`soldQuantity <= max - qty`,
  409 si no) y audita `SEASON_PASS_SOLD_AT_COUNTER`. Pruebas en `season.service.spec.ts`. Ningún cliente usaba la ruta.
- **Pendiente:** compra en línea del comprador con cobro (PENDING → cobro externo como `MembershipCheckoutService`,
  handler `season` en `registerExternalCharge`, vencimiento que libere cupo); botón de venta en taquilla/admin.
- **Demo sin Docker:** base `blackticket_demo` en el Postgres 17 nativo (5432), `prender.ps1` en
  `C:\dev\temporal\boletera-demo\sin-docker`. Sin Redis (Bull no procesa; el reto antibots no se puede emitir).

## 29-11-2026 (claude-code): tipos de comprador y artistas

Spec: `.ai/TIPOS-COMPRADOR-Y-ARTISTAS-SPEC.md`. Migración `20261129100000_buyer_types_and_artists`.

- **Tipos de comprador** (`EventBuyerType`: nombre, % 1–100, zonas, máximo por compra, «solo con un general», nota
  para la puerta). Toda la regla en `apps/api/src/common/buyer-types.ts` (reparto, validación con 400 en español,
  división del importe por tipo con cargo e IVA proporcionales, nunca por encima de lo cotizado al apartar) y
  `common/order-item-picker.ts` (cada boleto emitido va a la partida de su zona que no esté llena; antes era un mapa
  de una partida por zona). Lo usan la orden, `POST /pricing/calculate-cart` y el cobro (`payment.service`).
  `OrderItem` copia nombre y nota del tipo. Salidas: ficha pública (`buyerTypes`, `offers[].buyerTypePrices`),
  cartera (`buyerType`), PDF y correo («Platea · Niño»), recibo de taquilla y puerta (`ticketType` con el tipo y
  `doorNote` a revisar). Admin: CRUD en `/events/manage/:id/buyer-types`.
- **Artistas** (`Artist` por organización, `EventArtist` estelar/abridor con orden). Admin: `/artists` y
  `PUT /events/manage/:id/artists`. Público: `/discovery/artists`, `/discovery/artists/:slug`, `artists` en la ficha.
  Web: `/artistas`, `/artistas/[slug]`, «Con …» en la ficha, `performer` en JSON-LD, sitemap y pie.
- **Pantallas:** web (checkout «¿Quiénes van?», ficha, artistas, detalle de orden y tarjetas QR con «Tipo»), admin
  (página Artistas; pestañas Artistas y Tipos de comprador en la edición del evento, hecho por un subagente),
  taquilla (selector de tipos en la venta, cotiza con `calculate-cart`; nota en ámbar en el escáner) y Android
  (subagente: precios por tipo en la ficha, selector en `CheckoutScreen`, pantalla de artista, tipo en boletos).
- **Verificado:** API 380 pruebas; Android 41 pruebas + build; en la demo (API y web desde el código): compra real con
  3 boletos, combinación inválida rechazada con mensaje y botón de pagar bloqueado, orden con partidas general/Niño/
  INAPAM correctas, pago demo emitiendo A1–A2 a la general y A3 al Niño, tarjeta QR con «Tipo: Niño»; admin: alta de
  «Estudiante» desde el formulario (201) y borrado de artista con eventos rechazado (409 con mensaje).
- **Pendiente:** reporte de ventas por tipo; artistas en el buscador; Android no deja elegir tipos en el pago de
  lista de espera (cobra general); la web pide `/orders/:id/wallet` sin la credencial del invitado (403, ya pasaba
  antes); iOS no existe.
- **Decisión de Adam (29-11):** el descuento por tipo SÍ se suma a la preventa y al código (sobre el precio ya
  rebajado); fijado con una prueba en `common/buyer-types.spec.ts`.
- **Para la demo:** `api-demo.ps1` del turno pinta las variables con env-pin y borra las llaves de Banorte para que la
  pasarela quede en modo demo (con llaves de Banorte queda «real sin configurar» y el pago no confirma).

## 28-11-2026 (claude-code): lote frente a Eticket

Estudio que lo originó: `C:\dev\datos\proyectos-claude\black-ticket\estudio-eticket-2026-11-28\ESTUDIO.md`.

- **Seguridad (grave, sin producción):** `GET /discovery/events/:slug` devolvía `...event` con la organización
  completa (cuenta, CLABE, RFC, `settings` con el hash del PIN del gerente), toda la `metadata` (campañas, reglas de
  precio) y en las zonas `soldQuantity`/`restrictedCards`. Ahora es una respuesta campo por campo
  (`discovery/public-event.ts` + `discovery.public-event.spec.ts`). Web y Android solo usaban campos que siguen.
- **Edad:** `policies.minAge` y `policies.ticketFromAge` en `metadata.eventPolicies` (sin migración), validadas 0–99 en
  `updateEvent`; el API manda `policies.ageSummary` armado con `agePolicySummary` de `@boletera/shared`. La edad por
  zona (`Offer.minAge`, ya existía) se avisa si es más estricta. Admin: dos campos en Políticas del evento.
- **Taquilla y puntos de venta:** columna `Venue.boxOfficeHours` (migración `20261128190000_venue_box_office_hours`),
  campo en el admin de recintos, `GET /discovery/points-of-sale` (recintos con horario y eventos próximos, por
  ciudad), página `/puntos-de-venta`, enlace en el pie y en la ficha.
- **WhatsApp de atención:** `siteContent.supportWhatsapp` (Marca en el admin; el API rechaza números inválidos y
  normaliza con `normalizeWhatsapp`). La ficha recibe `supportWhatsapp` y muestra «Dudas por WhatsApp». Sin número, no
  hay botón: hoy ningún tenant lo tiene; Adam debe poner el número real en Ajustes → Marca.
- **Compartir:** `ShareEventButton` (hoja del sistema en celular, copia el enlace en escritorio).
- **Mapa:** «Elegir por lista» ya no se corta en la esquina redondeada; el marco toma el alto del mapa (antes, en
  teléfono, el mapa medía más que el marco y la lista quedaba oculta).
- **Android:** mismos datos en la ficha (edad, taquilla, edad por zona), Compartir y WhatsApp con intents, pantalla
  `PointsOfSaleScreen` (desde la ficha y desde Cuenta). Nueva propiedad de compilación `WEB_BASE_URL` (README).
- **Verificado:** API 41 pruebas de discovery/event-management, shared 25, Android `EventExtrasTest` + build;
  web en la demo (API y web desde el código, base de la demo) a 1440 y 375/390: ficha, puntos de venta, pie, sin
  errores de consola. Capturas en `C:\dev\temporal\estudio-boletia-2026-11-28\verificacion-lote`.
- **Para levantar el API contra la demo:** el API carga sus `.env` con `override: true` (`src/load-env.ts`); hay que
  usar `NODE_OPTIONS=-r C:/dev/temporal/boletera-audit/env-pin.cjs` con `PIN_KEYS`, o lee la base del 5432. Tras
  cambiar `schema.prisma`, `pnpm --filter @boletera/database run prisma:generate` con el API apagado (si no, falla el
  sync por el motor bloqueado).
- **Verificaciones del repo, arreglos ajenos al lote (venían del rescate del 22-11):** formato de 6 archivos (3D y
  docs), `for (;;)` en `BuyerAssistant.tsx` (lint) y `venue-engine/tsconfig.json` excluye `*.test.ts` (TS5097 rompía
  tipos y el build, y con él las pruebas). **Ojo:** `view-quality.test.ts` no lo corre ningún script y falla «butaca de
  frente al escenario puntúa alto» con `node --test`; queda para quien lleve el 3D.
- **Pendiente:** número real de WhatsApp; horarios reales de taquilla por recinto; imágenes Docker de la demo son del
  21-11 (no traen este lote). Sin desplegar (no hay producción).

## 25-11-2026 (claude-code): sembradores con cuentas fuera del repo público

- `packages/database/scripts/seed.ts`, `seed.js` y su mapa dejan de versionarse (pedido de Adam). Siguen en disco y
  `pnpm db:seed` funciona igual en esta laptop; copia en `C:/dev/secrets/seeders/boletera`. `seed-permissions.ts` se queda.
- En otra máquina hay que copiar ese archivo. La CI no siembra. Sin desplegar.
- Pendiente: un pendiente anterior sobre datos de ejemplo (detalle fuera del repo).

## Hecho

- **Reto antibots alineado al API (PoW + clearanceToken):**
  - Web: `HumanChallenge.tsx` resuelve PoW con `salt:challengeId:counter`, pide `clearanceToken`; `EventPurchaseClient` pasa el reto del 428 y limpia `pendingChallenge` al resolver.
  - Android: `HumanChallenge.kt` / `BuyerApi` / `ApiClient` / `MainActivity` usan `clearanceToken` + `IssuedPowChallenge`; tests unitarios actualizados.
  - Docs: `OPERACION-ONSALE.md` y `apps/mobile-native/README.md` (paridad fases 0–2 en Android; buscador NL pendiente en app).
- **Typecheck API:** `inventory.controller.release.spec.ts` inyecta el 6.º mock (`HumanChallengeService`) que faltaba tras el WIP de rescate.
- **Smart-search (módulo del WIP 7a02dd1):** nuevos `query-filters.spec.ts` y `smart-search.service.spec.ts` (consulta corta, assistantAvailable, rate limit 429).
- **Verificación:** API 30 pruebas (human-challenge + release + interpreter + filters + service) en verde; `check-types` api+web OK; Android `HumanChallengeTest` BUILD SUCCESSFUL. **Sin push remoto.**

## A medias

- Auto-reintento de hold en web tras resolver el reto (Android sí reintenta; web deja el `clearanceToken` y el comprador vuelve a apartar).
- Ollama saturado por flota noche: `implement` MCP/shell hizo timeout; tickets locales + drafts en `.ai/drafts/noche-22-*` para los specs nuevos.
- RELEVO histórico anterior (rediseño 14–21 nov) sigue siendo contexto; este archivo refleja el estado vivo del turno.

## Siguiente

- Medición de carga 5k/20k con el código de Fase 2 (`docs/OPERACION-ONSALE.md`).
- Buscador NL / asistente en Android (web ya tiene `/buscar` + smart-search).
- iOS: no hay proyecto (`apps/mobile-native` solo Android).
- Wallet Apple/Google; Turnstile en cliente web si `HUMAN_CHALLENGE_PROVIDER=turnstile`.
- Eval smart-search (`node apps/api/src/modules/smart-search/eval/run.mjs`) cuando haya hueco en Ollama/CI local.

## No tocar

- (22-11) Push a `origin` esa noche: ya se subió el 25-11; no aplica a turnos nuevos.
- `apps/mobile-native/android/.kotlin/` (artefacto local).
- `apps/api/.env.local` y `.env`: son de otra configuración local; no editarlos para apuntar a la demo (usar env-pin).
- Carpetas protegidas / secretos / deploy.
- No matar la flota Ollama de otros productos.

## Paridad al cierre

Lote del 29-11 (tipos de comprador y artistas):

| Plataforma | Estado |
|---|---|
| API | Hecho: modelos, reglas, cotización, orden, emisión por partida, puerta, recibo, artistas; 380 pruebas |
| Web | Hecho: checkout con tipos, precios por tipo en la ficha, `/artistas`, tipo en boletos; verificado en la demo |
| Admin | Hecho: página Artistas, pestañas Artistas y Tipos de comprador; alta y error 409 verificados en la demo |
| Taquilla | Hecho: tipos en la venta y nota en el escáner (tipos en verde; sin prueba en pantalla) |
| Android | Hecho: ficha, selector en el pago, pantalla de artista, tipo en boletos; 41 pruebas (sin prueba en pantalla) |
| iOS | No aplica — no hay proyecto nativo |

Lote del 28-11:

| Plataforma | Estado |
|---|---|
| Web | Hecho: ficha con Compartir, WhatsApp, edad y taquilla; `/puntos-de-venta`; mapa corregido |
| API | Hecho: ficha pública filtrada, políticas de edad, `points-of-sale`, `boxOfficeHours`, WhatsApp |
| Android | Hecho: mismas piezas + `PointsOfSaleScreen`; build y pruebas en verde |
| iOS | No aplica — no hay proyecto nativo |
| Admin | Hecho: edades del evento, horario de taquilla, WhatsApp en Marca (sin captura visual; tipos en verde) |

- **Cierre relevo:** 2026-11-29 claude-code.
