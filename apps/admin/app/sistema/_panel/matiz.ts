/** Un evento sin foto lleva el color de su categoría, el mismo de la tienda. */
const MATIZ: Readonly<Record<string, number>> = {
  MUSIC: 224,
  THEATER: 345,
  SPORTS: 145,
  COMEDY: 296,
  STANDUP: 296,
  FAMILY: 188,
  FESTIVAL: 20,
};

export const matizDeCategoria = (categoria: string | null | undefined): number =>
  MATIZ[categoria?.toUpperCase() ?? ''] ?? 262;
