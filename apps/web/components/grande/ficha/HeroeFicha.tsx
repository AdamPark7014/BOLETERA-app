import type { ReactNode, Ref } from 'react';
import { textoFechas } from '@/lib/tienda/funciones';
import { precioCorto } from '@/lib/tienda/precio';
import { fuentesInicio } from '@/components/inicio/fuentes';
import { Ico } from '../iconos';
import { Ruta } from './Ruta';
import type { FichaGrande } from './tipos';

export type ZonaPrecio = {
  clave: string;
  nombre: string;
  desde: number;
  agotada: boolean;
  color: string;
};

const FILAS = 6;

/**
 * El encabezado de la ficha «en grande», como la maqueta aprobada: la foto a todo lo ancho, el nombre enorme, lo que
 * hay que saber y la tabla de precios por zona. En teléfono y tableta la foto va entera arriba y el texto debajo.
 */
export function HeroeFicha({
  ficha,
  foto,
  category,
  genre,
  estado,
  nombre,
  gira,
  con,
  startsAt,
  zona,
  hora,
  lugar,
  edad,
  zonas,
  moneda,
  compra,
  accionesRef,
  onElegir,
  conPlano,
  children,
}: {
  ficha: FichaGrande;
  foto: ReactNode;
  category?: string | null;
  genre?: string | null;
  /** «Agotado», «Últimos lugares», «Próximamente»…; en venta normal no se dice. */
  estado: string | null;
  nombre: string;
  gira?: string | null;
  /** «Con X y Y», si el título no los trae. */
  con: ReactNode;
  startsAt: string;
  zona: string;
  /** «20:00 h · Puertas 19:00»: solo cuando hay una función. */
  hora: string;
  lugar: string;
  edad: string | null;
  zonas: ZonaPrecio[];
  moneda: string;
  /** Se puede comprar ahora. */
  compra: boolean;
  accionesRef: Ref<HTMLDivElement>;
  onElegir: () => void;
  conPlano: boolean;
  /** Cuenta regresiva y «Calendario · Compartir · WhatsApp». */
  children: ReactNode;
}) {
  const varias = ficha.funciones.length > 1;
  const fechas = textoFechas(varias ? ficha.funciones : [startsAt], zona);
  const resto = zonas.length - FILAS;
  const aLaVenta = zonas.filter((z) => !z.agotada).map((z) => z.desde);
  const desde = aLaVenta.length ? precioCorto(Math.min(...aLaVenta), moneda) : null;
  // Lo más barato que todavía se puede comprar va primero; lo agotado, al final.
  const enOrden = [...zonas].sort(
    (a, b) => Number(a.agotada) - Number(b.agotada) || a.desde - b.desde
  );
  return (
    <div className={`btg btg-trozo ${fuentesInicio}`}>
      <section className="ev-hero" aria-labelledby="evento-title" data-bt-portada="">
        <div className="foto">{foto}</div>
        <div className="ev-in w">
          <div className="ev-txt">
            <Ruta category={category} genre={genre} />
            {ficha.muestra || estado || ficha.insignias.length ? (
              <p className="etqs">
                {ficha.muestra ? <span className="ejemplo">Ejemplo</span> : null}
                {estado ? <span className="etq etq-rojo">{estado}</span> : null}
                {ficha.insignias.map((x, i) => (
                  <span key={x} className={i === 0 ? 'etq etq-oro' : 'etq'}>
                    {x}
                  </span>
                ))}
              </p>
            ) : null}
            <h1 id="evento-title" data-largo={nombre.length > 22 ? '' : undefined}>
              {nombre}
            </h1>
            {gira ? <p className="ev-gira">{gira}</p> : null}
            {con ? <p className="ev-con">{con}</p> : null}
            <div className="meta">
              <span>
                <Ico id="cal" />
                {varias || !hora ? fechas : `${fechas} · ${hora}`}
              </span>
              {lugar ? (
                <span>
                  <Ico id="pin" />
                  {lugar}
                </span>
              ) : null}
              {edad ? (
                <span>
                  <Ico id="persona" />
                  {edad}
                </span>
              ) : null}
            </div>
            {compra ? (
              <div className="acciones" ref={accionesRef}>
                {desde ? (
                  <p className="ev-desde">
                    Desde <b>{desde}</b>
                    <small>Precio final, con cargos e IVA</small>
                  </p>
                ) : null}
                {varias ? (
                  <a className="btn btn-oro btn-gr" href="#fechas">
                    <Ico id="boleto" />
                    Elegir fecha y lugares
                  </a>
                ) : (
                  <button type="button" className="btn btn-oro btn-gr" onClick={onElegir}>
                    <Ico id="boleto" />
                    {conPlano ? 'Elegir lugares' : 'Elegir boletos'}
                  </button>
                )}
                {conPlano ? (
                  <a className="btn btn-vidrio btn-gr ev-al-plano" href="#elegir">
                    <Ico id="cubo" />
                    Ver plano y precios
                  </a>
                ) : null}
              </div>
            ) : null}
            {children}
          </div>
          {zonas.length ? (
            <aside className="ev-tarjeta" aria-label="Precio final por zona">
              <p className="t-sub">Precio por boleto · {moneda}</p>
              <ul>
                {enOrden.slice(0, FILAS).map((z) => (
                  <li key={z.clave}>
                    <i style={{ background: z.color }} aria-hidden="true" />
                    <span>{z.nombre}</span>
                    <b>{z.agotada ? 'Agotada' : precioCorto(z.desde, moneda)}</b>
                  </li>
                ))}
              </ul>
              <p className="ev-nota">
                {resto > 0 ? `Y ${resto} ${resto === 1 ? 'zona' : 'zonas'} más. ` : ''}
                Precio final con cargos e IVA.
              </p>
              {compra ? (
                <a className="btn btn-linea" href="#elegir">
                  {conPlano ? 'Ver plano y lugares' : 'Ver zonas y lugares'}
                  <Ico id="flecha" />
                </a>
              ) : null}
            </aside>
          ) : null}
        </div>
      </section>
    </div>
  );
}
