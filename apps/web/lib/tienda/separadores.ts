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
