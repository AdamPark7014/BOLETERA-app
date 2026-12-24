# Fotos de artistas: origen y licencia

Bitácora de cada foto de un artista que usa la tienda, la taquilla, el panel o las apps. Una foto se usa solo si:

- su licencia está clara y permite el uso comercial;
- se le da crédito como pide la licencia;
- no se le quitan marcas ni créditos;
- no se generan ni se modifican caras.

Si un evento no tiene foto con licencia clara, se usa el póster del propio evento. Es regla de Adam, del 24-12-2026: «Las fotos sácalas de internet porfa».

**Pendiente antes de abrir la venta al público:** la licencia de una foto no equivale al permiso del artista para usar su imagen en publicidad. Hay que confirmar con el promotor o el representante que el artista autoriza ese uso. Una licencia CC cubre los derechos del fotógrafo, no el derecho de imagen ni la marca del artista.

## Registro

| Evento | Foto | Autor | Licencia | Condiciones | ¿Apta para vender al público? |
|---|---|---|---|---|---|
| Daniel Boaventura · En Casa Tour (`daniel-boaventura-funcion-de-prueba`) | [File:Daniel_Boaventura.jpg](https://commons.wikimedia.org/wiki/File:Daniel_Boaventura.jpg), original de 3456×5184. Es Daniel en el Jazz Festival Brasil, 22-08-2010. | Naty Tôrres | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | Crédito visible («Foto: Naty Tôrres · CC BY 2.0», con enlace a la ficha de Commons). Si se recorta o se retoca, hay que indicarlo. Sin marca de agua ni crédito que quitar. | Sí en cuanto a la foto (permite uso comercial con crédito). Falta el permiso de imagen del artista (ver arriba). |
| Daniel Boaventura: render del Auditorio Metropolitano con Daniel en la pantalla del escenario (`/tienda/recintos/auditorio-metropolitano/*.webp`) | Obra derivada: la foto del arte del evento en la pantalla del escenario del render 3D (cara sin modificar). Por comprobar que sea exactamente la de Commons antes de abrir. | Naty Tôrres (foto); Black Ticket (render) | CC BY 2.0 (la foto) | Llevar el mismo crédito donde se vea la foto. Solo se usa en el evento de Daniel (`components/tienda/recintos.ts`). | Igual que la anterior. |

### Descartadas

| Foto | Motivo |
|---|---|
| [File:22_-_Daniel_Boaventura_e_esposa_(16945336228).jpg](https://commons.wikimedia.org/wiki/File:22_-_Daniel_Boaventura_e_esposa_(16945336228).jpg). Autor: Renan Katayama, CC BY-SA 2.0. | Sale con su esposa, que es una persona privada. Mide solo 800×534. Además, la licencia CC BY-SA obliga a compartir igual cualquier obra derivada. |

## Otros eventos

Al 24-12-2026 el único evento publicado en producción es la función de prueba de Daniel; lo comprobé en solo lectura con `discovery/events`. Los eventos de la base local de pruebas usan portadas de demostración (`/demo/portadas/*`), y esas no salen al público.

Cada evento real nuevo agrega aquí su renglón antes de publicarse, con:

- enlace a la fuente;
- autor;
- licencia y sus condiciones;
- si es apta para vender al público.

Se toman fotos de Commons con licencia comercial (CC BY, CC BY-SA con cuidado, CC0) o de prensa oficial con permiso escrito, y hay que comprobar que la persona de la foto es el artista. Si no hay ninguna, se usa el póster del evento.
