const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

/** El estado repite la ciudad («Puebla, Puebla») o es su sigla («Ciudad de México, CDMX»). */
export function mismaRegion(city: string, state: string): boolean {
  const c = fold(city);
  const s = fold(state);
  return c === s || (s === 'cdmx' && c.includes('ciudad de mexico'));
}
