/**
 * Bloqueo compartido del desplazamiento de la página (menús y hojas en el teléfono).
 *
 * Antes cada marco guardaba el `overflow` que veía y lo devolvía al cerrar. Con dos marcos anidados (MarcoV5 y
 * AdminFrame) el segundo guardaba el «hidden» del primero y, según el orden de limpieza, la página quedaba sin
 * desplazarse para siempre (Adam, 25-12: «no puedo hacer scroll, se queda fijo»). Aquí se cuenta quién bloquea y solo
 * se suelta cuando el último cierra; el valor original se guarda una sola vez.
 */
let bloqueos = 0;
let original = '';

export function bloquearScroll(): () => void {
  if (typeof document === 'undefined') return () => {};
  if (bloqueos === 0) {
    original = document.body.style.overflow === 'hidden' ? '' : document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  bloqueos += 1;
  let suelto = false;
  return () => {
    if (suelto) return;
    suelto = true;
    bloqueos = Math.max(0, bloqueos - 1);
    if (bloqueos === 0) document.body.style.overflow = original;
  };
}
