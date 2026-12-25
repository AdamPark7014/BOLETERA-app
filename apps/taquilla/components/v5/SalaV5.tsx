'use client';

import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { Glifo } from './Glifos';
import { ajusteCifra, ESCALONES } from './venta-helpers';
import s from '../../app/venta/venta.module.scss';

export type ChipV5 = {
  key: string;
  nombre: string;
  /** Escalón de tono (0 = más caro y claro): el mismo del plano. */
  escalon: number;
  precio: string;
  /** El precio es el más bajo de varias secciones: se pinta «desde». */
  desde?: boolean;
  libres: string;
  activa: boolean;
  agotada: boolean;
  /** Número 1–9 para elegirla con teclado en la etapa «sección». */
  numero?: number;
};

export type BarraV5 = {
  /** «Tu selección» o «Apartados para esta caja». */
  etiqueta: string;
  /** Texto principal: «Platea baja · Fila F · asientos 11 y 12». `destacado` va en champaña. */
  resumen: string;
  destacado?: string;
  cantidad: number;
  onMenos: () => void;
  onMas: () => void;
  menosOff: boolean;
  masOff: boolean;
  menosTitulo: string;
  masTitulo: string;
  /** «2 × $1,500.00» */
  unitario: string;
  total: string;
  /** Botón extra (Apartar N). */
  extra?: ReactNode;
};

/**
 * La sala: el recuadro oscuro con luz del matiz del evento donde se elige. Es solo el marco (cabecera, leyenda, chips
 * de zona y barra «Tu selección»); lo de en medio (plano, secciones, recibo) llega como `children`.
 */
export function SalaV5({
  titulo,
  detalle,
  chips,
  onChip,
  modo,
  barra,
  sinTitulo = false,
  miga,
  children,
}: {
  /** Zona abierta (maqueta 24-12): en lugar de las zonas y el modo, una pastilla «‹ Todo el recinto · VIP · …». */
  miga?: { detalle: string; onVolver: () => void } | null;
  /** La función ya va en la barra superior (maqueta 24-12): sin cabecera, solo las zonas y el modo. */
  sinTitulo?: boolean;
  titulo: string;
  detalle: string;
  chips: ChipV5[];
  onChip: (key: string) => void;
  /** Plano / por cantidad; solo cuando la función tiene plano. */
  modo?: { plano: boolean; onCambiar: (plano: boolean) => void };
  barra: BarraV5 | null;
  children: ReactNode;
}) {
  const tira = chips.length > 4;
  const tiraRef = useRef<HTMLDivElement>(null);
  const activa = chips.find((c) => c.activa && c.key !== '__todas')?.key ?? '';
  // La zona que se vende se desliza a la vista: antes quedaba fuera de la tira y no se veía cuál era.
  useEffect(() => {
    const el = tiraRef.current?.querySelector<HTMLElement>(
      'button[aria-pressed="true"]:not([data-todas])'
    );
    if (!el || !tiraRef.current) return;
    const box = tiraRef.current;
    const izq = el.offsetLeft - box.offsetLeft;
    if (izq < box.scrollLeft || izq + el.offsetWidth > box.scrollLeft + box.clientWidth - 48) {
      box.scrollTo({ left: Math.max(0, izq - 4), behavior: 'smooth' });
    }
  }, [activa]);
  return (
    <section
      className={s.sala}
      aria-label="Sala: elige tus lugares"
      data-sin-titulo={sinTitulo ? '' : undefined}
      data-miga={miga ? '' : undefined}
    >
      {miga ? (
        <button
          type="button"
          className={s.miga}
          onClick={miga.onVolver}
          title="Regresar al recinto (Esc)"
        >
          <span className={s.migaV}>
            <Glifo nombre="atras" size={16} />
            <span className={s.migaLargo}>Todo el recinto</span>
            <span className={s.migaCorto}>Regresar al recinto</span>
          </span>
          <b>{miga.detalle}</b>
        </button>
      ) : null}
      <div className={s.saH} hidden={Boolean(miga)}>
        {sinTitulo ? (
          <h2 className={s.srOnly}>{`${titulo}. ${detalle}`}</h2>
        ) : (
          <div>
            <h2>{titulo}</h2>
            <small>{detalle}</small>
          </div>
        )}
        <div className={s.saR}>
          {modo ? (
            <div className={s.modo} role="group" aria-label="Cómo elegir">
              <button
                type="button"
                aria-pressed={modo.plano}
                onClick={() => modo.onCambiar(true)}
                title="Elegir asientos en el plano (M)"
              >
                En el plano
              </button>
              <button
                type="button"
                aria-pressed={!modo.plano}
                onClick={() => modo.onCambiar(false)}
                title="El sistema aparta lugares juntos (M)"
              >
                Mejor disponible
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {chips.length && !miga ? (
        <div
          ref={tiraRef}
          className={tira ? `${s.zc} ${s.zcTira}` : s.zc}
          data-scroll-x={tira ? '' : undefined}
          style={{ '--n': Math.max(1, Math.min(4, chips.length)) } as CSSProperties}
          role="group"
          aria-label="Zona"
        >
          {chips.map((c) => (
            <button
              key={c.key}
              type="button"
              aria-pressed={c.activa}
              disabled={c.agotada}
              data-todas={c.key === '__todas' ? '' : undefined}
              onClick={() => onChip(c.key)}
            >
              <span className={s.nm}>
                <i className={s[`sw${Math.min(ESCALONES - 1, c.escalon)}`]} />
                <span>{c.nombre}</span>
                {c.numero ? <kbd>{c.numero}</kbd> : null}
              </span>
              {c.precio ? (
                <span className={s.pr}>
                  {c.desde ? <small>desde</small> : null}
                  {c.precio}
                </span>
              ) : null}
              <span className={s.fr}>{c.agotada ? 'Agotada' : c.libres}</span>
            </button>
          ))}
        </div>
      ) : null}

      {children}

      {barra ? (
        <div className={s.selBar}>
          <div className={s.tx}>
            <small>{barra.etiqueta}</small>
            <b title={barra.resumen}>
              {barra.resumen}
              {barra.destacado ? (
                <>
                  {' '}
                  <i>{barra.destacado}</i>
                </>
              ) : null}
            </b>
          </div>
          {barra.extra}
          <div className={s.stp}>
            <button
              type="button"
              aria-label="Quitar un boleto"
              title={barra.menosTitulo}
              disabled={barra.menosOff}
              onClick={barra.onMenos}
            >
              <Glifo nombre="menos" size={22} />
            </button>
            <span aria-live="polite">{barra.cantidad}</span>
            <button
              type="button"
              aria-label="Agregar un boleto"
              title={barra.masTitulo}
              disabled={barra.masOff}
              onClick={barra.onMas}
            >
              <Glifo nombre="mas" size={22} />
            </button>
          </div>
          <div className={s.tot}>
            <small>{barra.unitario}</small>
            <b data-cifra={ajusteCifra(barra.total, 9)}>{barra.total}</b>
          </div>
        </div>
      ) : null}
    </section>
  );
}

/** Lo de en medio cuando no hay nada que elegir todavía (sin función, cargando, sin funciones). */
export function SalaVaciaV5({
  titulo,
  texto,
  icono = 'boleto',
}: {
  titulo: string;
  texto: string;
  icono?: 'boleto' | 'alerta' | 'reloj';
}) {
  return (
    <div className={s.vacia} role="status">
      <span className={s.ico}>
        <Glifo nombre={icono} size={30} />
      </span>
      <h3>{titulo}</h3>
      <p>{texto}</p>
    </div>
  );
}

export type SeccionV5 = {
  id: string;
  nombre: string;
  escalon: number;
  precio: string;
  libres: string;
  agotada: boolean;
  activa: boolean;
  numero?: number;
};

/** Funciones sin plano: las secciones como tarjetas grandes en lugar del mapa. */
export function SeccionesV5({
  secciones,
  onElegir,
}: {
  secciones: SeccionV5[];
  onElegir: (id: string) => void;
}) {
  const pocas = secciones.length <= 6;
  return (
    <div className={pocas ? `${s.saPanel} ${s.saCentro}` : s.saPanel}>
      <div className={pocas ? `${s.secs} ${s.secsGrandes}` : s.secs}>
        {secciones.map((x) => (
          <button
            key={x.id}
            type="button"
            className={x.activa ? `${s.sec} ${s.secOn}` : s.sec}
            aria-pressed={x.activa}
            disabled={x.agotada}
            onClick={() => onElegir(x.id)}
          >
            <span className={s.nm}>
              <i className={s[`sw${Math.min(ESCALONES - 1, x.escalon)}`]} />
              <span>{x.nombre}</span>
              {x.numero ? <kbd>{x.numero}</kbd> : null}
            </span>
            <span className={s.pr}>{x.precio}</span>
            <span className={s.fr}>{x.agotada ? 'Agotada' : x.libres}</span>
          </button>
        ))}
      </div>
      {pocas ? (
        <p className={s.secsPista}>
          Esta función se vende por zona: elige una y cuántos boletos abajo.
        </p>
      ) : null}
    </div>
  );
}
