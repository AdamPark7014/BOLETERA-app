// Qué recintos se dibujan a cielo abierto en el 3D: sin muros ni techo. El dato no viene del API; se saca del nombre.

const ABIERTO =
  /\b(explanada|estadio|parque|plaza|alameda|anfiteatro|velaria|aut[oó]dromo|hip[oó]dromo|playa|jard[ií]n(es)?|aire libre|los fuertes)(?![\p{L}\p{N}])/iu;
/** Una plaza comercial o un teatro que se llama «del Parque» sí tienen techo. */
const TECHADO = /\b(teatro|auditorio|arena|domo|carpa|sal[oó]n|plaza comercial)(?![\p{L}\p{N}])/iu;

export function esAireLibre(nombre: string | null | undefined): boolean {
  return Boolean(nombre) && ABIERTO.test(nombre!) && !TECHADO.test(nombre!);
}
