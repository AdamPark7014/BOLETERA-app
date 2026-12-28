import { duracionTexto, momentos, preguntasDe } from '@/lib/tienda/ficha-grande';
import { fechaConAnio, horaCorta } from '@/lib/tienda/fechas';
import { clasesComunes as enFicha } from '@/lib/tienda/hojas-grande';
import { Escena, type EnEscena } from './Escena';
import { Pestanas, type Seccion } from './Pestanas';
import { Preguntas } from './Preguntas';
import { Reglas } from './Reglas';
import { Show, type Hecho } from './Show';
import type { FichaGrande } from './tipos';
import { clasesFicha as g } from '@/lib/tienda/hojas-grande';

/** Lo que la ficha ya sabe del evento y las secciones nuevas necesitan. */
export type DatosFicha = {
  descripcion: string;
  startsAt: string;
  zona: string;
  /** «hora de Cancún», si no es la de Ciudad de México. */
  nota: string | null;
  doorsAt?: string | null;
  puertas: string | null;
  genero?: string | null;
  clasificacion?: string | null;
  edad?: string | null;
  edadMinima?: number | null;
  reembolsable: boolean;
  condicionesReembolso?: string | null;
  transferible: boolean;
  reventa: boolean;
  taquilla?: string | null;
  artistas: EnEscena[];
};

/** Lo que la ficha no ha dicho aún: el día, la hora y las puertas ya van en la portada y en «El recinto». */
function hechosDe(d: DatosFicha, g_: FichaGrande): Hecho[] {
  const duracion = duracionTexto(g_.durationMinutes);
  const hora = `${fechaConAnio(d.startsAt, d.zona)}, ${horaCorta(d.startsAt, d.zona)}\u00a0h`;
  return [
    ...(d.nota ? [{ etiqueta: 'Inicio', valor: `${hora}\u00A0· ${d.nota}` }] : []),
    ...(duracion ? [{ etiqueta: 'Duración', valor: duracion }] : []),
    ...(d.genero ? [{ etiqueta: 'Género', valor: d.genero }] : []),
    ...(d.clasificacion ? [{ etiqueta: 'Clasificación', valor: d.clasificacion }] : []),
    ...(d.edad ? [{ etiqueta: 'Edad', valor: d.edad }] : []),
  ];
}

/** «Sobre el show» sale con descripción o con al menos dos datos. */
const conShow = (d: DatosFicha, f: FichaGrande) =>
  Boolean(d.descripcion) || hechosDe(d, f).length > 1;

export function PestanasFicha({
  datos,
  ficha,
  compra,
  conMapa,
  recinto,
}: {
  datos: DatosFicha;
  ficha: FichaGrande;
  /** Hay bloque para elegir lugar. */
  compra: boolean;
  conMapa: boolean;
  recinto: boolean;
}) {
  const secciones: Seccion[] = [
    ...(ficha.fechas > 1 ? [{ id: 'fechas', texto: 'Fechas' }] : []),
    ...(compra ? [{ id: 'elegir', texto: conMapa ? 'Plano y precios' : 'Zonas y precios' }] : []),
    ...(conShow(datos, ficha) ? [{ id: 'show', texto: 'El show' }] : []),
    ...(datos.artistas.length > 0 ? [{ id: 'escena', texto: 'En escena' }] : []),
    ...(recinto ? [{ id: 'recinto', texto: 'Recinto' }] : []),
    { id: 'reglas', texto: 'Reglas' },
    { id: 'preguntas', texto: 'Preguntas' },
    ...(ficha.conGira ? [{ id: 'gira', texto: 'Más fechas' }] : []),
  ];
  return <Pestanas secciones={secciones} />;
}

export function AntesDelRecinto({ datos, ficha }: { datos: DatosFicha; ficha: FichaGrande }) {
  return (
    <div className={enFicha.enFicha}>
      <div className={g.par} data-uno={datos.artistas.length === 1 ? '' : undefined}>
        {conShow(datos, ficha) ? (
          <Show descripcion={datos.descripcion} hechos={hechosDe(datos, ficha)} />
        ) : null}
        <Escena artistas={datos.artistas} />
      </div>
    </div>
  );
}

/** La foto del recinto dentro de su tarjeta. */
export function FotoRecinto({ src, nombre }: { src?: string | null; nombre: string }) {
  if (!src) return null;
  const media = src.startsWith('/media/');
  return (
    // eslint-disable-next-line @next/next/no-img-element -- /media ya la entrega a su medida con `?w=`
    <img
      className={g.fotoRecinto}
      src={media ? `${src}?w=960` : src}
      srcSet={media ? `${src}?w=640 640w, ${src}?w=960 960w, ${src} 1600w` : undefined}
      sizes="(max-width: 1100px) 92vw, 760px"
      alt={nombre}
      loading="lazy"
      decoding="async"
    />
  );
}

/** Puertas, inicio y fin aproximado, dentro de la tarjeta del recinto. */
export function Horarios({ datos, ficha }: { datos: DatosFicha; ficha: FichaGrande }) {
  const tarde = momentos(datos.startsAt, datos.doorsAt, ficha.durationMinutes);
  if (!tarde) return null;
  return (
    <ol className={g.momentos} aria-label="Horarios">
      {tarde.map((m) => (
        <li key={m.etiqueta}>
          <b>{horaCorta(m.iso, datos.zona)}</b>
          <span>{m.etiqueta}</span>
        </li>
      ))}
    </ol>
  );
}

export function DespuesDelRecinto({ datos, ficha }: { datos: DatosFicha; ficha: FichaGrande }) {
  return (
    <div className={enFicha.enFicha}>
      <div className={g.par} data-uno="">
        <Reglas
          edadMinima={datos.edadMinima}
          resumenEdad={datos.edad}
          reembolsable={datos.reembolsable}
          condicionesReembolso={datos.condicionesReembolso}
          transferible={datos.transferible}
          reventa={datos.reventa}
        />
        <Preguntas
          lista={preguntasDe({
            holdSeconds: ficha.holdSeconds,
            transferible: datos.transferible,
            reembolsable: datos.reembolsable,
            taquilla: datos.taquilla,
          })}
        />
      </div>
      <div>{ficha.despues}</div>
    </div>
  );
}
