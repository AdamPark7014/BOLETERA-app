// Diccionario del Inicio. La tienda hoy habla un solo idioma (español de México); el diccionario va aparte para que
// un idioma nuevo sea un archivo más y no una búsqueda de cadenas por los componentes.

import { numero } from './fechas.ts';

export type Idioma = 'es';
export const IDIOMA: Idioma = 'es';

const es = {
  saltar: 'Saltar al contenido',
  marca: 'Black Ticket',
  inicioAria: 'Black Ticket, inicio',

  // Encabezado
  navAria: 'Navegación principal',
  misBoletos: 'Mis boletos',
  entrar: 'Entrar',
  cuenta: 'Mi cuenta',
  cuentaDe: (nombre: string) => `Cuenta de ${nombre}`,
  buscar: 'Buscar',
  buscarAria: 'Buscar eventos',
  temaAria: 'Cambiar tema claro u oscuro',
  temaOscuro: 'Cambiar a tema oscuro',
  temaClaro: 'Cambiar a tema claro',
  ciudad: 'Ciudad',
  todasLasCiudades: 'Todas las ciudades',
  ciudadAria: (c: string) => `Ciudad: ${c}`,
  membresias: 'Membresías',

  // Héroe
  heroeAria: (ciudad: string | null) =>
    ciudad ? `Eventos destacados en ${ciudad}` : 'Eventos destacados',
  slideAria: (n: number, total: number, titulo: string) => `${n} de ${total}: ${titulo}`,
  elegirDestacado: 'Elegir destacado',
  anterior: 'Anterior',
  siguiente: 'Siguiente',
  pausar: 'Pausar el cambio automático',
  reanudar: 'Reanudar el cambio automático',
  comprar: 'Comprar boletos',
  verEvento: 'Ver evento',
  verRecinto: 'Ver el recinto',
  desde: 'Desde',
  precioFinal: 'precio final con cargos e IVA',
  lugaresDisponibles: (n: number) => (n === 1 ? 'lugar disponible' : 'lugares disponibles'),
  ultimoLugar: 'Último lugar',
  ultimosPrefijo: 'Últimos',
  lugaresPlural: 'lugares',
  verEventoDe: (titulo: string) => `Ver ${titulo}`,
  agotado: 'Agotado',
  guardar: 'Guardar',
  guardado: 'Guardado',
  quitarGuardado: 'Quitar de guardados',
  compartir: 'Compartir',
  enlaceCopiado: 'Enlace copiado',
  noSePudoCopiar: 'No se pudo copiar el enlace',
  fotoCredito: (c: string) => c,

  // Buscador y categorías
  buscarEtiqueta: 'Qué',
  buscarPlaceholder: 'Artista, evento o recinto',
  buscarQue: 'Qué buscas',
  dondeEtiqueta: 'Dónde',
  cuandoEtiqueta: 'Cuándo',
  cualquierFecha: 'Cualquier fecha',
  estaSemana: 'Esta semana',
  esteFinDeSemana: 'Este fin de semana',
  esteMes: 'Este mes',
  categoriasAria: 'Categorías',

  // Secciones
  proximosDias: (ciudad: string | null) =>
    ciudad ? `Próximos días en ${ciudad}` : 'Próximos días',
  loProximo: (ciudad: string | null) => (ciudad ? `Lo próximo en ${ciudad}` : 'Lo próximo'),
  estaSemanaTitulo: 'Esta semana',
  proximosTitulo: 'Próximos eventos',
  filtrarDia: 'Filtrar por día',
  todos: 'Todos',
  verTodos: 'Ver todos los eventos',
  verMas: (n: number) => (n === 1 ? 'Ver 1 evento más' : `Ver ${numero(n)} eventos más`),
  hoy: 'Hoy',
  mananaDia: 'Mañana',
  enDias: (n: number) => (n === 1 ? 'Mañana' : `En ${n} días`),
  enSemanas: (n: number) => (n === 1 ? 'En 1 semana' : `En ${n} semanas`),
  fechas: (n: number) => `${n} fechas`,
  ultimos: 'Últimos boletos',
  preventa: 'Preventa',
  verEventoAria: (titulo: string, cuando: string) => `${titulo}, ${cuando}`,

  // Banda del recinto
  recintoEn3d: 'Recinto en 3D',
  recintoTitulo1: 'Elige tu lugar',
  recintoTitulo2: 'viendo el recinto.',
  recintoTexto:
    'Gira la sala, compara el precio de cada zona y mira cómo se ve desde tu asiento antes de pagar.',
  zonasAria: (recinto: string) => `Zonas de ${recinto}`,
  libres: (n: number) => (n === 1 ? '1 libre' : `${numero(n)} libres`),
  probarCon: (recinto: string) => `Probar con ${recinto}`,
  vistaDesdeAsiento: 'Vista desde un asiento',
  vistaDesdeAsientoAlt:
    'Vista del escenario desde un asiento de la sala, con las butacas al frente',
  vistaDesde: 'Desde tu lugar',

  // Lo que viene
  loQueViene: 'Lo que viene',
  paraApartar: (n: number, ciudades: string) =>
    ciudades
      ? n === 1
        ? `Una fecha para ir apartando: ${ciudades}.`
        : `${numeroEnLetras(n)} fechas para ir apartando: ${ciudades}.`
      : n === 1
        ? 'Una fecha para ir apartando.'
        : `${numeroEnLetras(n)} fechas para ir apartando.`,
  proximosMeses: 'Próximos meses',

  // Categorías
  explorar: 'Explorar',
  porCategoria: 'Por categoría',

  // Membresía
  membresiaKick: 'Membresía',
  membresiaTitulo: (tier: string) => `Membresía ${tier}`,
  verPlanes: 'Ver planes',
  pagaCon: 'Tarjeta · SPEI · OXXO',
  miembro: 'Miembro',
  alMes: 'al mes',
  alAnio: 'al año',
  desdePrecio: 'Desde',

  // Pie
  pieAria: 'Pie de página',
  pieLema: 'Boletos para lo que sí quieres ver. Elige tu lugar viendo el recinto.',
  pieEventos: 'Eventos',
  pieMarca: 'Black Ticket',
  pieAyuda: 'Ayuda',
  abonos: 'Abonos de temporada',
  reventa: 'Reventa oficial',
  puntos: 'Puntos de venta',
  recintos: 'Recintos',
  artistas: 'Artistas',
  ciudades: 'Ciudades',
  centroAyuda: 'Centro de ayuda',
  terminos: 'Términos',
  privacidad: 'Aviso de privacidad',
  eliminarCuenta: 'Eliminar mi cuenta',
  precios: 'Precios en MXN. Cargo por servicio e IVA incluidos en el precio final.',
  derechos: (anio: number) => `© ${anio} Black Ticket`,

  // Barra inferior del teléfono
  barraAria: 'Navegación',
  barraInicio: 'Inicio',
  barraBuscar: 'Buscar',
  barraBoletos: 'Boletos',
  barraPerfil: 'Perfil',

  // Estados
  cargando: 'Cargando la cartelera',
  errorTitulo: 'No pudimos cargar la cartelera',
  errorTexto: 'Revisa tu conexión e inténtalo de nuevo. Tus boletos y tu cuenta no se afectan.',
  reintentar: 'Reintentar',
  vacioTitulo: (ciudad: string | null) =>
    ciudad ? `Aún no hay eventos en ${ciudad}` : 'Aún no hay eventos a la venta',
  vacioTexto: 'Cuando se publiquen, los verás aquí.',
  vacioCiudad: 'Prueba con otra ciudad o mira toda la cartelera.',
  verTodasCiudades: 'Ver todas las ciudades',
  resultadosPara: (q: string, ciudad: string | null) =>
    `Resultados para «${q}»${ciudad ? ` en ${ciudad}` : ''}`,
  sinResultados: 'Sin resultados. Prueba con otro artista o ciudad.',
  cuentaEliminada:
    'Tu cuenta se eliminó y borramos tus datos personales. Gracias por haber usado Black Ticket.',
  sinFoto: 'Sin foto',
};

function numeroEnLetras(n: number): string {
  const chico = [
    'Cero',
    'Una',
    'Dos',
    'Tres',
    'Cuatro',
    'Cinco',
    'Seis',
    'Siete',
    'Ocho',
    'Nueve',
    'Diez',
    'Once',
    'Doce',
  ];
  return n >= 0 && n < chico.length ? chico[n]! : String(n);
}

const diccionarios: Record<Idioma, typeof es> = { es };

export type Textos = typeof es;

/** Diccionario del idioma de la tienda. Hoy solo hay español. */
export function textos(idioma: Idioma = IDIOMA): Textos {
  return diccionarios[idioma];
}

/** Etiqueta de cada categoría de la API (plural, como se lee en el menú). */
export const ETIQUETA_CATEGORIA: Record<string, string> = {
  MUSIC: 'Conciertos',
  SPORTS: 'Deportes',
  THEATER: 'Teatro',
  COMEDY: 'Comedia',
  FESTIVAL: 'Festivales',
  FAMILY: 'Familiar',
  CONFERENCE: 'Conferencias',
  WORKSHOP: 'Talleres',
  STANDUP: 'Stand-up',
  CINEMA: 'Cine',
  OTHER: 'Otros eventos',
};

/** Etiqueta en singular para el renglón «Concierto · Pop» de una tarjeta. */
export const ETIQUETA_CATEGORIA_UNA: Record<string, string> = {
  MUSIC: 'Concierto',
  SPORTS: 'Deportes',
  THEATER: 'Teatro',
  COMEDY: 'Comedia',
  FESTIVAL: 'Festival',
  FAMILY: 'Familiar',
  CONFERENCE: 'Conferencia',
  WORKSHOP: 'Taller',
  STANDUP: 'Stand-up',
  CINEMA: 'Cine',
  OTHER: 'Evento',
};

/** Orden de las categorías en el menú, los chips y el mosaico. Las demás van después, por cantidad. */
export const ORDEN_CATEGORIAS = ['MUSIC', 'SPORTS', 'THEATER', 'COMEDY', 'FESTIVAL', 'FAMILY'];
