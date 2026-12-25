'use strict';

/** Avisos con dos respuestas, de uno en uno: dos recibos que fallan son dos avisos seguidos, no uno encima del otro. */
function crearAvisos(alCambiar) {
  const fila = [];
  let folio = 0;
  return {
    actual: () => (fila[0] ? { ...fila[0].aviso } : null),
    /** `true` es el botón principal, `false` el otro y `null` que se arrepintió (solo en avisos con `volver`). */
    preguntar: (aviso) =>
      new Promise((resolver) => {
        folio += 1;
        fila.push({ aviso: { ...aviso, id: folio }, resolver });
        alCambiar();
      }),
    /** El folio evita que un doble toque conteste también el aviso siguiente. */
    responder(id, acepta) {
      if (fila[0]?.aviso.id !== id) return;
      const { aviso, resolver } = fila.shift();
      resolver(acepta === null && aviso.volver ? null : acepta === true);
      alCambiar();
    },
  };
}

module.exports = { crearAvisos };
