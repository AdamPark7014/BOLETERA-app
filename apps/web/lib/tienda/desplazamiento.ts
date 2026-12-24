// Dónde queda la página al abrir la ficha del evento. Sin imports: se prueba con node --test.

export type DestinoAlAbrir =
  | { tipo: 'quieta' }
  | { tipo: 'arriba' }
  | { tipo: 'ancla'; id: string };

/**
 * Next 16 no sube sola la ficha al llegar desde otra pantalla: su manejador de scroll toma la hoja de estilos que React
 * pasa al <head>, no encuentra nada visible a su lado y se rinde, así que abría a media altura.
 * Solo se mueve al navegar dentro de la app: en una carga completa o con «atrás» y «adelante» manda el navegador.
 */
export function destinoAlAbrir(p: {
  navegando: boolean;
  porHistorial: boolean;
  hash: string;
}): DestinoAlAbrir {
  if (!p.navegando || p.porHistorial) return { tipo: 'quieta' };
  const id = p.hash.replace(/^#/, '');
  if (!id || id === 'top') return { tipo: 'arriba' };
  return { tipo: 'ancla', id };
}
