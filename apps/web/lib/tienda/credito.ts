// Crédito de una foto con licencia libre: autor y original enlazados, licencia enlazada y «recortada». Sin imports.

/** La página de la licencia a partir de su nombre («CC BY-SA 4.0», «CC0»); null si no es una Creative Commons. */
export function urlDeLicencia(licencia: string): string | null {
  const l = licencia.trim();
  if (/^cc0\b/i.test(l)) return 'https://creativecommons.org/publicdomain/zero/1.0/';
  const m = /^cc[ -](by(?:-sa|-nd|-nc|-nc-sa|-nc-nd)?)[ -](\d\.\d)$/i.exec(l);
  return m ? `https://creativecommons.org/licenses/${m[1]!.toLowerCase()}/${m[2]}/` : null;
}

export type CreditoLibre = { autor: string; licencia: string; licenciaUrl: string; url: string };

/** El crédito completo de la foto de un evento, o null si no es de licencia libre (arte oficial: se cita como venga). */
export function creditoLibre(
  fuente:
    | { author?: string; license?: string; pageUrl?: string; credit?: string }
    | null
    | undefined
): CreditoLibre | null {
  if (!fuente) return null;
  // «Autor · CC BY 2.0», como llega el crédito corto.
  const partes = (fuente.credit ?? '').split('·').map((x) => x.trim());
  const licencia = (fuente.license ?? partes[1] ?? '').trim();
  const autor = (fuente.author ?? partes[0] ?? '').replace(/^foto:\s*/i, '').trim();
  const url = (fuente.pageUrl ?? '').trim();
  const licenciaUrl = urlDeLicencia(licencia);
  if (!autor || !licenciaUrl || !/^https?:\/\//i.test(url)) return null;
  return { autor, licencia, licenciaUrl, url };
}

export type CreditoDeEvento = { credito: string; slug: string; titulo: string };

/** Un renglón por foto distinta, a partir de lo que manda la búsqueda: el crédito y un evento que la usa. */
export function creditosDeEventos(
  eventos: { slug: string; title: string; artwork?: { credit?: string | null } | null }[]
): CreditoDeEvento[] {
  const porCredito = new Map<string, CreditoDeEvento>();
  for (const e of eventos) {
    const credito = (e.artwork?.credit ?? '').trim().replace(/^foto:\s*/i, '');
    if (credito && !porCredito.has(credito)) {
      porCredito.set(credito, { credito, slug: e.slug, titulo: e.title });
    }
  }
  return [...porCredito.values()].sort((a, b) => a.credito.localeCompare(b.credito, 'es'));
}

/** Parte «Autor · CC BY 2.0 (ajustada)» para poder enlazar la licencia; lo que no es libre queda tal cual. */
export function licenciaEnCredito(
  credito: string
): { antes: string; licencia: string; url: string; despues: string } | null {
  const m = /\bCC(?:0(?: 1\.0)?|[ -]BY(?:-[A-Z]{2})*[ -]\d\.\d)/i.exec(credito);
  const url = m ? urlDeLicencia(m[0]) : null;
  if (!m || !url) return null;
  return {
    antes: credito.slice(0, m.index),
    licencia: m[0],
    url,
    despues: credito.slice(m.index + m[0].length),
  };
}
