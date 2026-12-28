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

/** Y su dibujo: con el mismo boleto en todos, la lista no se distinguía de un vistazo. */
const GLIFO: Readonly<Record<string, string>> = {
  MUSIC: 'music-notes',
  THEATER: 'mask-happy',
  SPORTS: 'basketball',
  COMEDY: 'microphone-stage',
  STANDUP: 'microphone-stage',
  FAMILY: 'users-three',
  FESTIVAL: 'sun',
};

export const glifoDeCategoria = (categoria: string | null | undefined): string =>
  GLIFO[categoria?.toUpperCase() ?? ''] ?? 'ticket';

export const matizDeCategoria = (categoria: string | null | undefined): number =>
  MATIZ[categoria?.toUpperCase() ?? ''] ?? 262;
