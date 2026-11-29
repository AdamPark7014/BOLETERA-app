# Spec: tipos de comprador y página por artista (29-11-2026)

Origen: comparación con Eticket (`C:\dev\datos\proyectos-claude\black-ticket\estudio-eticket-2026-11-28\ESTUDIO.md`),
brechas 2 y 3. Lote 1 (WhatsApp, compartir, edad, puntos de venta) ya en `dd63e16`.

## Qué verá Adam funcionando

1. En cada zona, además del precio general, precios como «Niño −50 %» o «INAPAM −30 %». Al pagar, el comprador dice
   cuántos de cada tipo; el total baja solo en esos boletos. En la puerta el escáner avisa «Niño: verificar edad» o
   «INAPAM: pedir credencial».
2. Cada artista tiene su página (`/artistas/<nombre>`) con foto, biografía y todas sus fechas; desde cada evento se
   llega a ella, y Google entiende quién se presenta (datos estructurados `performer`).

## Tipos de comprador

**Modelo.** `EventBuyerType` por evento: `name` («Niño», «INAPAM», «Estudiante»), `discountPercent` (1–100),
`offerIds` (zonas donde aplica; vacío = todas), `maxPerOrder` (opcional), `requiresGeneral` (solo con al menos un
boleto general en la misma compra), `doorNote` (lo que la puerta debe revisar: «Credencial INAPAM vigente»),
`isActive`, `sortOrder`. El tipo general no es fila: es el precio de la zona.
`OrderItem` guarda `buyerTypeId`, `buyerTypeName` y `buyerTypeDoorNote` (copia: si después se renombra o borra el
tipo, el boleto vendido conserva lo que se vendió).

**Precio (lo calcula el API).** Se cotiza la zona como hoy (precio dinámico, promoción, tope de lo cotizado al
apartar). El precio por boleto de un tipo es el general × (1 − %); cargo e IVA bajan en la misma proporción porque son
porcentaje del subtotal. Nunca sube respecto a lo cotizado al apartar (PROFECO). Una partida por zona y tipo.

**Emisión.** Al cobrar, cada boleto apartado se asigna a una partida de su zona hasta llenar su cantidad (antes había
una sola partida por zona). La revisión «se pagaron N y se emitieron N» sigue por partida.

**Roles.** Crear/editar tipos: PROMOTER, ADMIN, SUPER_ADMIN (como el resto de la edición del evento, empresa del
token). Elegir tipo: cualquier comprador (web, app) y el cajero de taquilla.

**Lectores del dato.** Ficha pública (precios por tipo), cotización del carrito, orden, boleto (web, PDF, correo,
app), puerta (escáner), reportes de venta del evento (pendiente: conteo por tipo), reventa (el precio original del
boleto ya sale de la partida).

**Reglas.** Validación en el servidor con 400 claro: el tipo es del evento, está activo y aplica a esa zona; la
suma de tipos no rebasa lo apartado; `maxPerOrder`; `requiresGeneral`. Cortesías: el tipo no cambia nada (total 0).

## Artistas

**Modelo.** `Artist` por organización: `name`, `slug` único, `bio`, `image`, `genre`, `website`, `instagram`,
`spotify`. `EventArtist` (evento, artista, `role` HEADLINER/SUPPORT, `sortOrder`).

**API.** Admin: CRUD de artistas (borrar solo sin eventos) y `PUT /events/manage/:id/artists`. Público:
`GET /discovery/artists` (con fechas próximas, para la lista) y `GET /discovery/artists/:slug` (artista y sus eventos
públicos próximos); la ficha del evento trae `artists`.

**Pantallas.** Web: `/artistas` y `/artistas/[slug]` con el diseño de recintos; en la ficha «Con: …»; `performer` en
JSON-LD; sitemap. Admin: página Artistas y sección Artistas en la edición del evento. Android: artistas en la ficha y
pantalla de artista con sus fechas.

## Decisiones

- **Confirmada por Adam (29-11):** el descuento por tipo se suma a la preventa o al código de promoción (se aplica
  sobre el precio ya rebajado). La fija la prueba «se suma a la preventa o al código» de `common/buyer-types.spec.ts`.

Tomadas por omisión (Adam puede cambiarlas):

- Los tipos son por evento, no globales de la organización: cada promotor decide sus descuentos.
- El artista es de la organización, no un catálogo global.

## Hecho = …

API con pruebas (precio por tipo, tope, validaciones, emisión por partida, puerta, artistas, empresa); admin para
crear tipos y artistas; web y Android mostrando y eligiendo; taquilla eligiendo tipo; escáner mostrando la nota;
verificación en la demo a 1440 y 390 px; RELEVO y paridad. Pendiente declarado: reporte de ventas por tipo,
artistas en el buscador, iOS (no hay proyecto).
