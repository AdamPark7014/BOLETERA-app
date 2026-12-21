// Credenciales de las pruebas de carga: salen SIEMPRE del entorno (o del .env de la raíz, ignorado por Git).
// No hay valores por omisión a propósito: una clave escrita aquí viviría en un repo público.
export function requerir(nombre) {
  const valor = process.env[nombre];
  if (!valor) {
    throw new Error(
      `Falta la variable de entorno ${nombre}. Defínela en el entorno o en el .env de la raíz del repo ` +
        '(ignorado por Git); los valores locales están en C:\\dev\\secrets\\seeders\\black-ticket\\e2e-load.env.'
    );
  }
  return valor;
}
