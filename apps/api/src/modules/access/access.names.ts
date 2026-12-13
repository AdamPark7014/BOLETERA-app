/**
 * Comparación de nombres de la puerta (admisión manual): sin acentos, sin importar mayúsculas ni espacios de más.
 * «José Pérez» y «JOSE  PEREZ» son la misma persona; en la identificación el acento a veces no está y en el
 * boleto sí (o al revés), y no por eso se debe negar el paso.
 */
export function normalizeDoorName(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** true si los dos nombres son el mismo ignorando acentos, mayúsculas y espacios repetidos; nunca con un nombre vacío. */
export function doorNamesMatch(
  expected: string | null | undefined,
  got: string | null | undefined
): boolean {
  const a = normalizeDoorName(expected);
  const b = normalizeDoorName(got);
  return a.length > 0 && a === b;
}
