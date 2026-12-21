// RANURAS PROVISIONALES: las imágenes 3D del recinto y los iconos de categoría. Son los únicos archivos que se
// cambian cuando salgan los renders y los iconos definitivos: ningún componente escribe una de estas rutas.
//
// - Los renders del recinto son los del auditorio de la maqueta (sin personas). Cuando el 3D nuevo esté listo, se
//   reemplazan los dos archivos de `public/inicio/` o se cambian estas rutas.
// - Los iconos de categoría son los iconos de módulo v5 en 3D (`public/iconos-v5/<id>-<claro|oscuro>-<64|128|192>.webp`,
//   catálogo en `iconos.json`). El cuadro ocupa ~83 % del lienzo. Una categoría sin icono aquí se dibuja con el mosaico
//   genérico de boleto (ver `PorCategoria` y `Buscar`).

export const RANURAS = {
  /** Vista aérea de la sala, apaisada. Pinta el fondo de la banda «Recinto en 3D». */
  recintoAerea: { src: '/inicio/recinto-3d-aerea.jpg', ancho: 1536, alto: 960 },
  /** Vista desde un asiento, vertical: el «teléfono» de la banda. */
  recintoAsiento: { src: '/inicio/recinto-3d-asiento.jpg', ancho: 804, alto: 1748 },
  /** Carpeta de los iconos v5 y la parte del lienzo que ocupa el cuadro (para pedir el tamaño visible). */
  carpetaIconos: '/iconos-v5',
  llenoIcono: 0.83,
  /** Id del icono v5 de cada categoría de la API (`category`). */
  iconos: {
    MUSIC: 'musica',
    SPORTS: 'deportes',
    THEATER: 'teatro',
    COMEDY: 'comedia',
    FESTIVAL: 'festivales',
    FAMILY: 'familiar',
    CONFERENCE: 'conferencias',
    OTHER: 'otros',
  } as Record<string, string | undefined>,
} as const;
