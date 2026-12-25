/** Textos de la etiqueta de una butaca. El precio llega ya final (con cargos e IVA): aquí solo se escribe. */
export function textoPrecio(precio: number, moneda = 'MXN'): string {
  const cifra = (Math.round(precio * 100) / 100).toLocaleString('es-MX', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `$${cifra}${moneda === 'MXN' ? '' : ` ${moneda}`}`;
}

export function textoAccion(tactil: boolean, elegida: boolean): string {
  return `${tactil ? 'Toca' : 'Clic'} para ${elegida ? 'quitar' : 'elegir'}`;
}
