// Las secciones de la portada «en grande» que no necesitan JavaScript. Cada una sale solo si tiene datos: el umbral ya
// viene aplicado en `portada`.

import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import { numero } from '@/lib/inicio/fechas';
import { precioCorto } from '@/lib/tienda/precio';
import { aptoAlFrente, fotoDeAnuncio } from '@/lib/tienda/portada-curar';
import {
  plegar,
  type Artista,
  type Categoria,
  type Destacada,
  type FechaGira,
  type Gira,
  type Portada,
  type Recinto,
  type Tarjeta,
  type Ultimo,
} from '@/lib/tienda/portada';
import { Flechas } from './Flechas';
import { Fija, Foto } from './Foto';
import { FOTO_CATEGORIA, FOTO_CIUDAD, claveCiudad } from './fotos';
import { Ico } from './iconos';
import { categoriaDe, hrefBuscar, hrefCategoria } from './nombres';
import { Nombre } from './comunes';

const corto = (ciudad: string) => (ciudad === 'Ciudad de México' ? 'CDMX' : ciudad);
const desde = (t: {
  precio: number | null;
  moneda: string;
  agotado?: boolean;
  cerrado?: boolean;
}) =>
  t.agotado
    ? 'Agotado'
    : t.cerrado
      ? 'Venta cerrada'
      : t.precio !== null
        ? `desde\u00a0${precioCorto(t.precio, t.moneda)}`
        : '';
const juntar = (...partes: (string | null | undefined)[]) => partes.filter(Boolean).join(' · ');

export function Seccion({
  id,
  titulo,
  sub,
  lado,
  clase = 'sec w',
  children,
}: {
  id: string;
  titulo: string;
  sub?: string;
  lado?: ReactNode;
  clase?: string;
  children: ReactNode;
}) {
  return (
    <section className={clase} id={id} aria-labelledby={`${id}-t`}>
      <div className="sec-hd">
        <div>
          <h2 id={`${id}-t`}>{titulo}</h2>
          {sub ? <p>{sub}</p> : null}
        </div>
        {lado}
      </div>
      {children}
    </section>
  );
}

const SEIS = ['conciertos', 'teatro', 'deportes', 'comedia', 'familiar', 'festivales'];

export function Categorias({ lista, ciudad }: { lista: Categoria[]; ciudad: string | null }) {
  const clases = lista.map((c) => categoriaDe(c.clave).clase);
  const seis = lista.length === 6 && SEIS.every((c) => clases.includes(c));
  return (
    <Seccion
      id="categorias"
      titulo="Explora por categoría"
      sub="Del concierto en estadio al teatro de cámara: todo en un solo lugar."
    >
      <div className={seis ? 'cats seis' : 'cats'}>
        {lista.map((c) => {
          const d = categoriaDe(c.clave);
          const foto = FOTO_CATEGORIA[c.clave] ?? FOTO_CATEGORIA.CONFERENCE!;
          return (
            <Link
              key={c.clave}
              className={`cat cat-${d.clase}`}
              // Con ciudad elegida la cuenta es de esa ciudad: el enlace lleva a la misma búsqueda.
              href={
                ciudad ? hrefBuscar({ category: c.clave, city: ciudad }) : hrefCategoria(c.clave)
              }
            >
              <Fija foto={foto} sizes="(max-width: 699px) 130vw, (max-width: 1099px) 80vw, 60vw" />
              <Ico id={d.icono} />
              <h3>{d.nombre}</h3>
              <p>
                {numero(c.cuenta)} {c.cuenta === 1 ? 'evento' : 'eventos'}
              </p>
              <div className="subs">
                {c.generos
                  .slice(0, d.clase === 'conciertos' || d.clase === 'festivales' ? 3 : 2)
                  .map((g) => (
                    <span key={g}>{g}</span>
                  ))}
              </div>
            </Link>
          );
        })}
      </div>
    </Seccion>
  );
}

export function MasComprados({ lista, calendario }: { lista: Tarjeta[]; calendario: boolean }) {
  const puestos = lista.slice(0, 10);
  // En pantallas anchas, junto al número uno van renglones completos (de tres, cuatro o dos); en teléfono, la lista entera.
  let resto = puestos.length - 1;
  while (resto > 2 && resto % 3 !== 0 && resto % 4 !== 0) resto -= 1;
  const cols = resto % 3 === 0 ? 3 : resto % 4 === 0 ? 4 : 2;
  const rejilla = {
    '--cols': cols,
    '--medio': cols === 4 ? 2 : cols,
    '--filas': Math.max(1, resto / cols),
  } as CSSProperties;
  return (
    <Seccion
      id="comprados"
      titulo="Lo más comprado"
      sub="Por boletos vendidos en la tienda."
      lado={
        calendario ? (
          <a className="ver solo-ancho-enlace" href="#calendario">
            Ver calendario
          </a>
        ) : null
      }
    >
      <ol className="rank" style={rejilla}>
        {puestos.map((e, i) => (
          <li key={e.id} data-sobra={i > resto ? '' : undefined}>
            <Link className="pos hov" href={e.href} prefetch={false}>
              {i > 0 ? (
                <span className="num" aria-hidden="true">
                  {i + 1}
                </span>
              ) : null}
              <Foto
                // El número uno va en grande, como un anuncio; el orden del ranking no se mueve.
                foto={i === 0 ? fotoDeAnuncio(e.foto) : e.foto}
                titulo={e.titulo}
                hue={e.hue}
                sizes={
                  i === 0
                    ? '(max-width: 699px) 270vw, (max-width: 1099px) 150vw, 100vw'
                    : '(max-width: 699px) 180px, (max-width: 1099px) 640px, 48vw'
                }
                ancho={i === 0 ? 1100 : 640}
              />
              {i === 0 ? (
                <span className="num" aria-hidden="true">
                  1
                </span>
              ) : null}
              <div>
                <h3>
                  <Nombre titulo={e.titulo} />
                </h3>
                <p>{juntar(e.cuando, corto(e.ciudad))}</p>
                {desde(e) ? <p>{desde(e)}</p> : null}
              </div>
            </Link>
          </li>
        ))}
      </ol>
    </Seccion>
  );
}

export function Ciudades({
  lista,
  propia,
  elegida,
}: {
  lista: Portada['ciudades'];
  propia: string | null;
  /** La persona la escogió: solo entonces se le llama «Tu ciudad». */
  elegida: boolean;
}) {
  const esPropia = (n: string) => Boolean(propia) && plegar(n) === plegar(propia!);
  // Como la maqueta: la capital en grande, la ciudad propia y la que sigue en medianas.
  const grande = lista.find((c) => claveCiudad(c.nombre) === 'ciudad de mexico') ?? lista[0]!;
  const resto = lista.filter((c) => c !== grande);
  const mia = resto.find((c) => esPropia(c.nombre));
  const medianas = [mia ?? resto[0], resto.find((c) => c !== (mia ?? resto[0]))].filter(Boolean);
  const orden = [
    grande,
    ...(medianas as Portada['ciudades']),
    ...resto.filter((c) => !medianas.includes(c)),
  ].slice(0, 10);
  return (
    <Seccion id="ciudades" titulo="Por ciudad" sub="Lo que viene a tu ciudad y a las de al lado.">
      <div className="ciud" data-scroll-x style={{ gridAutoFlow: 'dense' }}>
        {orden.map((c) => {
          const tam = c === grande ? 'gg' : medianas.includes(c) ? 'g' : '';
          const foto = FOTO_CIUDAD[claveCiudad(c.nombre)];
          const sizes = tam ? '(max-width: 699px) 130vw, 65vw' : '(max-width: 699px) 100vw, 32vw';
          return (
            <Link key={c.nombre} className={`cd ${tam}`} href={c.href} prefetch={false}>
              {foto ? (
                <Fija foto={foto} sizes={sizes} />
              ) : (
                <Foto foto={{ tipo: 'ninguna' }} titulo={c.nombre} sizes={sizes} />
              )}
              {elegida && esPropia(c.nombre) ? (
                <span className="etq etq-oro">Tu ciudad</span>
              ) : null}
              <h3>{c.nombre}</h3>
              <p>
                {numero(c.cuenta)} {c.cuenta === 1 ? 'evento' : 'eventos'}
              </p>
            </Link>
          );
        })}
      </div>
    </Seccion>
  );
}

export function Recintos({ lista }: { lista: Recinto[] }) {
  const tresD = lista.some((r) => r.tresD);
  return (
    <Seccion
      id="recintos"
      titulo={tresD ? 'Recintos en 3D' : 'Recintos'}
      sub="Antes de pagar, mira dónde vas a estar sentado."
      lado={
        <Link className="ver" href="/venues" prefetch={false}>
          Ver recintos
        </Link>
      }
    >
      {/* Una sola fila: el catálogo completo está a un toque. */}
      <div className="rec" data-scroll-x>
        {lista.slice(0, 4).map((r) => (
          <Link key={r.slug} className="rc" href={`/venues/${r.slug}`} prefetch={false}>
            <div className="plano">
              {/* eslint-disable-next-line @next/next/no-img-element -- render propio en webp */}
              <img
                src={r.imagen!}
                alt=""
                width={1600}
                height={1000}
                loading="lazy"
                decoding="async"
              />
            </div>
            <div className="cuerpo">
              <div>
                <h3>{r.nombre}</h3>
                <p>{juntar(corto(r.ciudad), r.cupo ? `${numero(r.cupo)} lugares` : '')}</p>
                {r.eventos ? (
                  <p>
                    {r.eventos} {r.eventos === 1 ? 'evento' : 'eventos'}
                  </p>
                ) : null}
              </div>
              {r.tresD ? (
                <span className="ver3d">
                  <Ico id="cubo" />
                  3D
                </span>
              ) : null}
            </div>
          </Link>
        ))}
      </div>
    </Seccion>
  );
}

export function Artistas({ lista }: { lista: Artista[] }) {
  return (
    <section className="sec" id="artistas" aria-labelledby="artistas-t">
      <div className="w">
        <div className="sec-hd">
          <div>
            <h2 id="artistas-t">Artistas en gira</h2>
            <p>Sigue a quien te gusta y entérate primero.</p>
          </div>
          <Flechas carril="art" />
        </div>
      </div>
      <div className="carril art w" id="art" data-scroll-x>
        {lista.map((a) => (
          <Link key={a.slug} className="ar hov" href={`/artistas/${a.slug}`} prefetch={false}>
            <Foto
              foto={a.foto}
              titulo={a.nombre}
              sizes="(max-width: 1699px) 300px, 370px"
              ancho={500}
            />
            <h3>{a.nombre}</h3>
            <p>{a.detalle}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}

function BotonFecha({ f }: { f: FechaGira }) {
  if (f.estado === 'agotado' || f.estado === 'cerrado') {
    return (
      <span className="btn btn-linea btn-ch" aria-disabled="true">
        {f.estado === 'agotado' ? 'Agotado' : 'Venta cerrada'}
      </span>
    );
  }
  return (
    <Link
      className={`btn ${f.estado === 'preventa' ? 'btn-linea' : 'btn-oro'} btn-ch`}
      href={f.href}
      prefetch={false}
    >
      {f.estado === 'preventa' ? 'Preventa' : 'Comprar'}
    </Link>
  );
}

export function Giras({ destacada, otras }: { destacada: Portada['destacada']; otras: Gira[] }) {
  return (
    <Seccion
      id="giras"
      titulo="Giras con varias fechas"
      sub="Si no puedes en una ciudad, quizá sí en la siguiente."
    >
      {destacada ? (
        <div className="gira">
          <div className="gira-foto">
            <Foto
              foto={destacada.foto}
              titulo={destacada.nombre}
              // La foto cubre un hueco más alto que ella: se piden los píxeles del recorte, no los del ancho.
              sizes="(max-width: 1099px) 130vw, 84vw"
              amplia="84vw"
              ancho={1200}
            />
            <h3>{destacada.nombre}</h3>
            <p>
              {destacada.fechas} {destacada.fechas === 1 ? 'fecha' : 'fechas'}
              {destacada.ciudades.length
                ? ` en ${destacada.ciudades.length} ${destacada.ciudades.length === 1 ? 'ciudad' : 'ciudades'}`
                : ''}
            </p>
          </div>
          <ul className="fechas">
            {destacada.lista.map((f) => (
              <li key={f.id}>
                <span className="d-b">
                  <b>{f.diaNum}</b>
                  <small>{f.mes}</small>
                </span>
                <div>
                  <h4>{f.ciudad}</h4>
                  <p>{juntar(f.recinto, f.noches > 1 ? `${f.noches}\u00a0noches` : '')}</p>
                  {f.precio !== null ? <p>desde {precioCorto(f.precio, f.moneda)}</p> : null}
                  {f.estado === 'ultimos' ? <em className="quedan">Últimos lugares</em> : null}
                </div>
                <BotonFecha f={f} />
              </li>
            ))}
            {destacada.fechas > 4 ? (
              <li
                className="todas"
                data-sobran={destacada.fechas > destacada.lista.length || undefined}
              >
                <Link className="ver" href={destacada.href} prefetch={false}>
                  Ver las {destacada.fechas} fechas <Ico id="flecha" />
                </Link>
              </li>
            ) : null}
          </ul>
        </div>
      ) : null}
      {otras.length ? (
        <div className="giras-mas">
          {otras.slice(0, 3).map((g) => (
            <Link key={g.clave} className="gm hov" href={g.href} prefetch={false}>
              <Foto
                foto={g.foto}
                titulo={g.nombre}
                sizes="(min-width: 700px) and (max-width: 1099px) 420px, 160px"
                ancho={420}
              />
              <div>
                <h3>{g.nombre}</h3>
                <p>
                  {juntar(
                    `${g.fechas} fechas`,
                    g.ciudades.length > 1 ? `${g.ciudades.length} ciudades` : g.ciudades[0]
                  )}
                </p>
              </div>
              <Ico id="flecha" />
            </Link>
          ))}
        </div>
      ) : null}
    </Seccion>
  );
}

export function Teatro({ lista }: { lista: Tarjeta[] }) {
  return (
    <Seccion
      id="teatro"
      titulo="Cartelera de teatro"
      sub="Musicales, drama, danza y ópera con varias funciones."
      lado={
        <Link className="ver" href={hrefCategoria('THEATER')} prefetch={false}>
          Ver todo el teatro
        </Link>
      }
    >
      <div className="carril cartelera" data-scroll-x>
        {lista.slice(0, 7).map((e) => (
          <Link key={e.id} className="cartel hov" href={e.href} prefetch={false}>
            <div className="arte">
              <Foto
                foto={e.foto}
                titulo={e.titulo}
                hue={e.hue}
                sizes="(max-width: 1099px) 360px, 20vw"
                ancho={600}
              />
              {e.genero ? <span>{e.genero}</span> : null}
              <h3>
                <Nombre titulo={e.titulo} />
              </h3>
            </div>
            <div className="info">
              <span>
                {e.cuando}
                <br />
                {[e.recinto, corto(e.ciudad)].filter(Boolean).join(', ')}
              </span>
              <b>
                {e.agotado
                  ? 'Agotado'
                  : e.cerrado
                    ? 'Venta cerrada'
                    : e.precio !== null
                      ? `desde ${precioCorto(e.precio, e.moneda)}`
                      : ''}
              </b>
            </div>
          </Link>
        ))}
      </div>
    </Seccion>
  );
}

export function Familia({ lista }: { lista: Tarjeta[] }) {
  const [primero, ...otros] = aptoAlFrente(lista);
  if (!primero) return null;
  // Ninguna foto da para ir en grande: la tarjeta lleva a la categoría con su foto fija, no un cartel vacío, y los
  // eventos van completos en la lista.
  const fija = primero.foto.tipo === 'ninguna' ? FOTO_CATEGORIA.FAMILY : undefined;
  const resto = fija ? lista : otros;
  return (
    <section className="sec w" id="familia" aria-labelledby="familia-t">
      <div className="familia">
        <div className="fam-gr hov">
          {fija ? (
            <Fija foto={fija} sizes="(max-width: 699px) 160vw, (max-width: 1099px) 100vw, 70vw" />
          ) : (
            <Foto
              foto={primero.foto}
              titulo={primero.titulo}
              hue={primero.hue}
              sizes="(max-width: 1099px) 100vw, 56vw"
              ancho={1200}
            />
          )}
          <h2 id="familia-t">Planes para toda la familia</h2>
          <p>
            {fija
              ? 'Circo, títeres y espectáculos para ir con niños.'
              : `${primero.titulo} en ${[primero.recinto, primero.ciudad].filter(Boolean).join(', ')}. ${primero.cuando}.`}
          </p>
          <div className="acciones">
            <Link
              className="btn btn-oro btn-gr"
              href={fija ? hrefCategoria('FAMILY') : primero.href}
              prefetch={false}
            >
              {fija
                ? 'Ver todo lo familiar'
                : primero.precio !== null && !primero.agotado
                  ? `Comprar desde ${precioCorto(primero.precio, primero.moneda)}`
                  : 'Ver evento'}
            </Link>
          </div>
        </div>
        <div className="fam-lista">
          {resto.slice(0, 3).map((e) => (
            <Link key={e.id} className="fam-it hov" href={e.href} prefetch={false}>
              <Foto
                foto={e.foto}
                titulo={e.titulo}
                hue={e.hue}
                sizes="(max-width: 699px) 200px, 420px"
                ancho={420}
              />
              <div>
                <h3>
                  <Nombre titulo={e.titulo} />
                </h3>
                <p>{juntar(e.cuando, [e.recinto, corto(e.ciudad)].filter(Boolean).join(', '))}</p>
                <p>{juntar(e.genero, desde(e))}</p>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

export function Ultimos({ lista }: { lista: Ultimo[] }) {
  return (
    <Seccion id="ultimos" titulo="Últimos lugares" sub="Eventos con muy pocos boletos libres.">
      <ul className="ult">
        {lista.slice(0, 12).map((e) => (
          <li key={e.id}>
            <Link className="ul hov" href={e.href} prefetch={false}>
              <Foto foto={e.foto} titulo={e.titulo} hue={e.hue} sizes="90px" ancho={200} />
              <div>
                <h3>
                  <Nombre titulo={e.titulo} />
                </h3>
                <p>{juntar(e.cuando, [e.recinto, corto(e.ciudad)].filter(Boolean).join(', '))}</p>
                <div className="zonas">
                  {e.zonas.map((z) => (
                    <span key={z}>{z}</span>
                  ))}
                  <em>{e.quedan === 1 ? 'Queda 1 boleto' : `Quedan ${e.quedan} boletos`}</em>
                </div>
                {e.precio !== null ? <p>desde {precioCorto(e.precio, e.moneda)}</p> : null}
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </Seccion>
  );
}

/** Dibujo de un código, claramente de ejemplo (no lleva a ningún lado). */
function CodigoEjemplo() {
  let s = 7;
  const puntos: ReactNode[] = [];
  for (let y = 0; y < 17; y += 1) {
    for (let x = 0; x < 17; x += 1) {
      s = (s * 73 + 29) % 251;
      if (s % 2 === 0) {
        puntos.push(<rect key={`${x}-${y}`} x={x} y={y} width=".92" height=".92" />);
      }
    }
  }
  return (
    <svg viewBox="0 0 17 17" aria-hidden="true" fill="#1c170c">
      {puntos}
    </svg>
  );
}

export function App({ eventos }: { eventos: Destacada[] }) {
  return (
    <section className="sec w" id="app" aria-labelledby="app-t">
      <div className="app">
        <div>
          <h2 id="app-t">Tu boleto en el teléfono</h2>
          <p>
            La app de Black Ticket guarda tus boletos y te muestra tu lugar en el plano del recinto.
          </p>
          <ul>
            <li>
              <Ico id="boleto" />
              Boletos a la mano
            </li>
            <li>
              <Ico id="cubo" />
              Tu asiento dentro del plano del recinto
            </li>
            <li>
              <Ico id="campana" />
              Avisos de tus artistas
            </li>
          </ul>
          <div className="tiendas">
            {['App Store', 'Google Play'].map((t) => (
              <span key={t}>
                <Ico id="telefono" />
                <span>
                  <small>Próximamente en</small>
                  <b>{t}</b>
                </span>
              </span>
            ))}
          </div>
        </div>
        <div className="cels">
          {eventos.slice(0, 2).map((e) => (
            <div key={e.id} className="cel" aria-hidden="true">
              <div className="isla" />
              <Foto foto={e.foto} titulo={e.tituloCompleto} sizes="260px" ancho={520} />
              <h4>{e.tituloCompleto}</h4>
              <p>
                {e.fecha.diaSem} {e.fecha.dia} {e.fecha.mes} · {e.fecha.hora}&nbsp;h
                <br />
                {e.lugar}
              </p>
              <div className="qr">
                <CodigoEjemplo />
                <small>Código de ejemplo</small>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

const PUNTOS = [
  [
    'cubo',
    'Ves tu lugar antes de pagar',
    'Cuando el evento tiene plano, eliges zona y asiento sobre él.',
  ],
  [
    'reloj',
    'Apartado mientras pagas',
    'Tus asientos se reservan unos minutos mientras completas la compra.',
  ],
  [
    'boleto',
    'Boleto en el teléfono',
    'Enseñas el código QR desde el celular o impreso desde el PDF.',
  ],
  [
    'escudo',
    'Si se cancela, reembolso',
    'El 100 % por el mismo medio de pago, sin que tengas que pedirlo.',
  ],
] as const;

const PREGUNTAS = [
  [
    '¿Cómo recibo mis boletos?',
    'Al confirmar verás tu orden y puedes descargar el PDF con el código QR. También quedan en «Mis boletos».',
  ],
  [
    '¿Cómo entro al evento?',
    'Presenta el código QR desde el celular o impreso. Cada código sirve una sola vez.',
  ],
  ['¿Cómo puedo pagar?', 'Con Banorte: tarjeta, SPEI u OXXO, según lo que habilite cada evento.'],
  [
    '¿Qué pasa si se reprograma?',
    'Tu boleto sigue siendo válido y puedes pedir la devolución dentro del plazo publicado.',
  ],
  [
    '¿Y si se cancela?',
    'El reembolso es del 100 % y se hace por el mismo medio de pago, sin que tengas que pedirlo.',
  ],
  [
    '¿Organizas eventos?',
    'Desde el panel creas eventos, revisas órdenes y tramitas reembolsos; la taquilla es para vender en el recinto.',
  ],
] as const;

export function Ayuda() {
  return (
    <Seccion
      id="ayuda"
      titulo="Compra con calma"
      sub="Lo que necesitas saber antes, durante y después de tu compra."
      lado={
        <Link className="ver" href="/ayuda" prefetch={false}>
          Centro de ayuda
        </Link>
      }
    >
      <div className="ayuda solo-ancho-enlace">
        {PUNTOS.map(([i, t, p]) => (
          <div key={t} className="ay">
            <Ico id={i} />
            <div>
              <h3>{t}</h3>
              <p>{p}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="faq">
        {PREGUNTAS.map(([p, r]) => (
          <details key={p}>
            <summary>
              {p}
              <Ico id="mas" />
            </summary>
            <p>{r}</p>
          </details>
        ))}
      </div>
    </Seccion>
  );
}
