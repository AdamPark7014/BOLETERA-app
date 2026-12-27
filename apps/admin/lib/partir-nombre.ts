/** «Artista · Gira» o «Artista — Gira»: el nombre va grande y la gira debajo, como en la tienda. */
export function partirNombre(titulo: string): { nombre: string; gira: string } {
  const m = /^(.+?)\s+[·—–|]\s+(.+)$/u.exec(titulo.trim());
  return m ? { nombre: m[1]!, gira: m[2]! } : { nombre: titulo.trim(), gira: '' };
}
