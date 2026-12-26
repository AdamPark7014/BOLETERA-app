/** Textos de la etiqueta de una butaca. El precio llega ya final (con cargos e IVA): aquí solo se escribe. */
export function textoPrecio(precio: number, moneda = 'MXN'): string {
  const redondo = Math.round(precio * 100) / 100;
  // «$558» y «$558.50»: los centavos solo cuando los hay, igual que en la app.
  const cifra = redondo.toLocaleString('es-MX', {
    minimumFractionDigits: Number.isInteger(redondo) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `$${cifra}${moneda === 'MXN' ? '' : ` ${moneda}`}`;
}

export function textoAccion(tactil: boolean, elegida: boolean): string {
  return `${tactil ? 'Toca' : 'Clic'} para ${elegida ? 'quitar' : 'elegir'}`;
}
