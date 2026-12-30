// Textos partidos con «·»: el punto va pegado a lo que le precede y nunca abre un renglón. Sin imports: se prueba con
// node --test.

/** Cambia el espacio de antes de cada «·» por uno que no se corta. */
export function puntoPegado(texto: string): string {
  return texto.replace(/\s+·/g, '\u00A0·');
}

/** «a · b · c» sin las partes vacías y sin renglones que empiecen con «·». */
export function unirConPunto(partes: ReadonlyArray<string | null | undefined | false>): string {
  return puntoPegado(partes.filter(Boolean).join(' · '));
}

/** «Preferente 108»: el número o la letra del final no se queda solo en el renglón de abajo. */
export function sinPartir(nombre: string): string {
  return nombre.replace(/ (\d{1,4}|\p{L})$/u, '\u00A0$1');
}
