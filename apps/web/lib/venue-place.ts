/**
 * «Recinto · Ciudad» sin repetir: si el nombre del recinto ya dice la ciudad («Arena Ciudad de México»), la
 * ciudad no se vuelve a escribir.
 */
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function cityIfNew(name?: string | null, city?: string | null): string {
  const c = city?.trim();
  if (!c) return '';
  if (name && fold(name).includes(fold(c))) return '';
  return c;
}

export function venuePlace(name?: string | null, city?: string | null, sep = ' · '): string {
  return [name?.trim(), cityIfNew(name, city)].filter(Boolean).join(sep);
}
