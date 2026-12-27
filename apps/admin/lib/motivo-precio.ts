type Factor = { code: string; contribution: number };

const SUBE: Record<string, string> = {
  sales_pace: 'Se vende más rápido de lo esperado',
  inventory: 'Quedan pocos lugares',
};
const BAJA: Record<string, string> = {
  sales_pace: 'Se vende más lento de lo esperado',
  time: 'Faltan pocos días y hay muchos lugares libres',
};

/**
 * Por qué se sugiere el cambio, en una frase: el factor que más empuja hacia donde va el precio. Sin cambio, o sin un
 * factor que lo explique, no se inventa un motivo.
 */
export function motivoDelPrecio(
  direccion: 'increase' | 'decrease' | 'hold',
  factores: readonly Factor[]
): string | null {
  if (direccion === 'hold') return null;
  const signo = direccion === 'increase' ? 1 : -1;
  const frases = signo > 0 ? SUBE : BAJA;
  const principal = factores
    .filter((f) => frases[f.code] && (f.contribution - 1) * signo > 0)
    .sort((a, b) => (b.contribution - a.contribution) * signo)[0];
  return principal ? frases[principal.code]! : null;
}
