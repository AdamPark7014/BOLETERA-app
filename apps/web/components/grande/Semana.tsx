'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { precioCorto } from '@/lib/tienda/precio';
import { aptoAlFrente } from '@/lib/tienda/portada-curar';
import { enFinDeSemana, type Portada } from '@/lib/tienda/portada';
import { unirConPunto } from '@/lib/tienda/separadores';
import { Foto } from './Foto';
import { Ico } from './iconos';
import { colorDe, hrefBuscar } from './nombres';
import { Accion, Muestra, Nombre } from './comunes';

/** «Esta semana cerca de ti»: ciudad y día arriba, un destacado de foto alta y la lista a un lado. */
export function Semana({
  datos,
  ahora,
  enGrande,
}: {
  datos: NonNullable<Portada['semana']>;
  /** Momento del servidor: el fin de semana se calcula igual en los dos lados. */
  ahora: string;
  /** El que abre la foto grande de arriba. */
  enGrande: string[];
}) {
  const router = useRouter();
  const [dia, setDia] = useState('');
  const lista = datos.eventos.filter((e) =>
    !dia ? true : dia === 'finde' ? enFinDeSemana(e.dia, new Date(ahora)) : e.dia === dia
  );
  // En «Toda la semana» cada espectáculo sale una vez; sus demás funciones están en el día que toca.
  const vistos = new Set<string>();
  const [primero, ...resto] = aptoAlFrente(
    dia ? lista : lista.filter((e) => !vistos.has(e.titulo) && Boolean(vistos.add(e.titulo))),
    enGrande
  );
  const dias = [{ clave: '', etiqueta: 'Toda la semana' }, ...datos.dias];
  const etiqueta = dias.find((d) => d.clave === dia)?.etiqueta ?? '';

  return (
    <section className="sec w" id="semana" aria-labelledby="semana-t">
      <div className="sec-hd">
        <div>
          <h2 id="semana-t">Esta semana cerca de ti</h2>
          <p aria-live="polite">
            {etiqueta} en {datos.ciudad}
            {/* La semana llega con un tope de 30: en el tope no se sabe cuántas son. */}
            {datos.eventos.length < 30
              ? `: ${lista.length} ${lista.length === 1 ? 'función' : 'funciones'}`
              : ''}
            . <Link href={hrefBuscar({ city: datos.ciudad })}>Ver todo en {datos.ciudad}</Link>
          </p>
        </div>
        {datos.ciudades.length > 1 ? (
          <div
            className="chips"
            id="semana-ciudades"
            role="group"
            aria-label="Ciudad"
            data-scroll-x
          >
            {datos.ciudades.map((c) => (
              <button
                key={c}
                type="button"
                className="chip"
                aria-pressed={c === datos.ciudad}
                onClick={() => {
                  setDia('');
                  router.push(`/?city=${encodeURIComponent(c)}`, { scroll: false });
                }}
              >
                {c === 'Ciudad de México' ? 'CDMX' : c}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div className="pestanas" role="group" aria-label="Día" data-scroll-x>
        {dias.map((d) => (
          <button
            key={d.clave || 'todos'}
            type="button"
            aria-pressed={d.clave === dia}
            onClick={() => setDia(d.clave)}
          >
            {d.etiqueta}
          </button>
        ))}
      </div>
      <div className="semana">
        {primero ? (
          <>
            <article className="estelar hov">
              <Foto
                foto={primero.foto}
                titulo={primero.titulo}
                hue={primero.hue}
                sizes="(max-width: 1099px) 100vw, 52vw"
                amplia="52vw"
                ancho={1100}
              />
              {primero.muestra ? (
                <span
                  className="ejemplo"
                  style={{ alignSelf: 'flex-start', marginBottom: '.7rem' }}
                >
                  Ejemplo
                </span>
              ) : null}
              <h3>
                <Nombre titulo={primero.titulo} />
              </h3>
              <div className="meta">
                <span>
                  <Ico id="cal" />
                  {primero.diaSem} {primero.diaNum} {primero.mes} · {primero.hora}&nbsp;h
                </span>
                <span>
                  <Ico id="pin" />
                  {primero.recinto}
                </span>
              </div>
              <div className="acciones">
                <Link className="btn btn-oro btn-gr" href={primero.href} prefetch={false}>
                  {primero.agotado || primero.cerrado
                    ? 'Ver evento'
                    : primero.precio !== null
                      ? `Comprar desde ${precioCorto(primero.precio, primero.moneda)}`
                      : 'Comprar boletos'}
                </Link>
              </div>
            </article>
            <ul className="lista">
              {resto.slice(0, 12).map((e) => (
                <li key={e.id}>
                  <Link className={`fila ${colorDe(e.clave)}`} href={e.href} prefetch={false}>
                    <Foto
                      foto={e.foto}
                      titulo={e.titulo}
                      hue={e.hue}
                      sizes="100px"
                      clase="mini"
                      ancho={240}
                    >
                      <span className="fecha-b">
                        <small>{e.diaSem}</small>
                        <b>{e.diaNum}</b>
                      </span>
                    </Foto>
                    <div>
                      <h3>
                        <Nombre titulo={e.titulo} />
                      </h3>
                      <p>
                        {unirConPunto([`${e.hora}\u00A0h`, e.recinto])} <Muestra si={e.muestra} />
                      </p>
                    </div>
                    <div className="precio">
                      {e.agotado ? (
                        <span>Agotado</span>
                      ) : e.precio !== null ? (
                        <span>
                          desde <b>{precioCorto(e.precio, e.moneda)}</b>
                        </span>
                      ) : null}
                      <Accion e={e} />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="vacio">
            Ese día no hay funciones en {datos.ciudad}. Prueba con toda la semana.
          </p>
        )}
      </div>
    </section>
  );
}
