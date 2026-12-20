/** Iniciales para la miniatura cuando no hay foto: dos letras, sin artículos. */
export function initialsOf(name: string): string {
  const words = name
    .split(/\s+/)
    .filter((w) => /^[\p{L}\d]/u.test(w) && !/^(de|del|la|el|los|las|y)$/i.test(w));
  return ((words[0]?.[0] ?? '') + (words[1]?.[0] ?? '')).toUpperCase();
}
