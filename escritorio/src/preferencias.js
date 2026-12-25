'use strict';
const fs = require('node:fs');
const path = require('node:path');

/** Lo propio de esta computadora. Aquí nunca va una contraseña ni una sesión. */
const INICIALES = {
  preparada: false,
  impresora: null,
  esTermica: true,
  abrirCajon: true,
  abrirConWindows: false,
  pantallaCompleta: false,
};

function limpiar(datos) {
  const limpio = { ...INICIALES };
  if (!datos || typeof datos !== 'object') return limpio;
  if (typeof datos.impresora === 'string' && datos.impresora.trim())
    limpio.impresora = datos.impresora;
  for (const [clave, inicial] of Object.entries(INICIALES)) {
    if (typeof inicial === 'boolean' && typeof datos[clave] === 'boolean')
      limpio[clave] = datos[clave];
  }
  return limpio;
}

function crearPreferencias(carpeta) {
  const archivo = path.join(carpeta, 'caja.json');
  let actuales;
  try {
    actuales = limpiar(JSON.parse(fs.readFileSync(archivo, 'utf8')));
  } catch {
    actuales = limpiar(null); // Primera vez, o archivo dañado por un apagón: se vuelve a preparar la caja.
  }
  return {
    leer: () => ({ ...actuales }),
    guardar(cambios) {
      actuales = limpiar({ ...actuales, ...cambios });
      fs.mkdirSync(carpeta, { recursive: true });
      // Se escribe aparte y se renombra: si se va la luz a la mitad, queda el archivo anterior completo.
      fs.writeFileSync(`${archivo}.nuevo`, JSON.stringify(actuales, null, 2));
      fs.renameSync(`${archivo}.nuevo`, archivo);
      return { ...actuales };
    },
  };
}

module.exports = { crearPreferencias };
