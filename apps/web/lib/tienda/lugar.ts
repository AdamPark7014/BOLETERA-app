/** «Balcón · A · 6» se lee «Balcón, fila A, asiento 6»; la fila y el asiento no se parten entre renglones. */
export function lugar(seat: string): string {
  const partes = seat.split(' · ');
  if (partes.length !== 3) return seat;
  return `${partes[0]}, fila\u00a0${partes[1]}, asiento\u00a0${partes[2]}`;
}
