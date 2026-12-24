# Plan de implementación: tienda, taquilla, panel y 3D nuevo (24-12-2026)

Estado: **esperando el sí de Adam**. Nada de esto está programado. La propuesta visual está en la galería
«Black Ticket · propuesta de tienda, taquilla y panel» (versión `1798115544-d6a0`), con las maquetas HTML en
`C:\dev\datos\proyectos-claude\black-ticket\visor3d-2026-12-24\propuesta-taquilla\`.

Reglas que mandan en todas las partes: solo `main`, un commit por parte, total siempre final (con cargos e IVA),
cifras reales y nada inventado, sin Docker en la laptop, capataz 10/10 con la matriz completa antes de desplegar,
paridad Android/iOS escrita al cerrar.

## Parte 1. 3D nuevo sobre `bc373293` (lista en copia aparte)

- Copia integrada: `C:\dev\datos\proyectos-claude\black-ticket\visor3d-2026-12-24\integracion\` (sin `node_modules`).
- Base del 3D nuevo: `bc373293^`. Fusión de tres vías con la Ronda 11:
  - `butaca.ts` y `Venue3DViewer.tsx`: sin conflictos.
  - `Publico.tsx`: se toma el sombreador nuevo y se portan las manchas de la Ronda 11 (`vMota`, luz `pow(vEsc, 0.7)`).
  - `arenaPlantilla.ts`, `huecoCancha.ts`, `SportsCourt.tsx`, `HacesPista.tsx` y `escenario.test.mjs`: tal cual la Ronda 11.
  - Nuevos: `gentePintada.ts`, `AtmosferaEscenario.tsx`, `Musicos.tsx`, `arte/cercanos.ts`, `arte/musicos.ts`.
  - Cambiados además: `Butacas.tsx`, `EscenarioSala.tsx`, `SceneEffects.tsx`, `SectionNameLabels.tsx`, `index.ts`,
    `visor3d/src/tipos.ts`, `visor3d/src/main.tsx`.
- Verificado en la copia: `tsc --noEmit` de venue-3d en 0; pruebas del visor 82 de 83 (1 omitida, la de la base local);
  render de arena (gradas bajas y túneles de la Ronda 11), pista y vista desde el asiento sin errores de sombreador.
- Peso del paquete `visor3d.js`: main 2,021 KB (761 gzip, 661 brotli) → integrado 2,516 KB (1,090 gzip, 940 brotli).
  Sube 278 KB en brotli, casi todo por `arte/cercanos.ts` (258 KB) y `arte/musicos.ts` (273 KB) en base64.
  Antes de subir: pasarlos a archivos binarios que se pidan solo al abrir la vista desde un asiento o el escenario con
  elenco, para que la primera carga quede como hoy.
- Al integrar en main: aplicar la copia, `pnpm --filter @boletera/venue-3d` tipos, pruebas del visor, regenerar los
  paquetes de Android (`assets/visor3d`) e iOS, y que la portada mande `publicoModo: 'lleno'`.

## Parte 2. Tienda: portada, ficha y elegir lugar

- `apps/web/app/page.tsx` (portada con el recinto 3D real y cartelera), `apps/web/app/events/[slug]/EventFicha.tsx`,
  `EventStage.tsx`, `EventPurchaseClient.tsx` y sus `.module.scss`.
- Elegir lugar: recinto a pantalla completa, una fila de controles (volver, evento, zona, cantidad), empieza vacío,
  total final solo tras escoger, vista de ejemplo del lugar.
- Datos: los del API (precio `minPriceAllIn`), sin descripción ni puertas inventadas.

## Parte 3. Taquilla

- `apps/taquilla/app/venta/page.tsx`, `components/v5/SalaV5.tsx`, `CobroV5.tsx`, `ShellV5.tsx`.
- Mejor disponible con `GET /inventory/:eventId/best-available` (ya existe): cantidad, zona, Cobrar.
- Plano grande: al tocar una zona se acerca con letra de fila y número; vendido con ✕, tuyo blanco con aro.
- Discretos y sin quitar: Buscar (F3, `/buscar`), Entregar (F4, `/willcall`), Corte (`/corte`), descuento con PIN,
  últimas ventas. Venta terminada con cambio, reimprimir y nueva venta.
- Ojo: hay cambios sin commitear de otro agente en `apps/taquilla` (`ShellV5.tsx`, `lib/pos.ts`, `offline-queue.ts`…):
  esperar a que se commiteen antes de tocar esos archivos.

## Parte 4. Panel

- `apps/admin/app/(platform)/dashboard/_v5/TableroV5.tsx` y la ficha `events/[id]/page.tsx` con sus paneles.
- Barra lateral a toda la altura, íconos 3D aprobados (`IconoModulo`), dos columnas parejas, contenido centrado en
  monitores, teléfono con barra inferior. Cifras desde los endpoints que ya usa el tablero (sin llamadas nuevas).

## Parte 5. Apps

- Android e iOS: mismo orden de pantallas y los mismos datos del API; el visor nuevo entra con la Parte 1.

## Verificación y despliegue

- Por parte: lint, formato, tipos y pruebas del paquete tocado; capataz 10/10 en todas las pantallas e idiomas.
- Imagen por GitHub Actions `imagen-servidor.yml`, `desplegar.sh --solo-api` y luego `--resto`, con el sí de Adam.
- `97270abc` (campana y tablero más ligeros) sale con el siguiente despliegue.
