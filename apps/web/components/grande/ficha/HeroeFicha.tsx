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

/**
 * El encabezado de la ficha «en grande», como la maqueta aprobada: la foto a todo lo ancho, el nombre enorme, lo que
 * hay que saber y un solo botón: las zonas y sus precios van una vez, justo debajo. En teléfono y tableta la foto va entera arriba y el texto debajo.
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
  limitada = false,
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
  /** El precio «Desde» es de lugares con visibilidad limitada. */
  limitada?: boolean;
  /** Cuenta regresiva y «Calendario · Compartir · WhatsApp». */
  children: ReactNode;
}) {
  const varias = ficha.funciones.length > 1;
  const fechas = textoFechas(varias ? ficha.funciones : [startsAt], zona);
  const aLaVenta = zonas.filter((z) => !z.agotada).map((z) => z.desde);
  const desde = aLaVenta.length ? precioCorto(Math.min(...aLaVenta), moneda) : null;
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
                    <small>
                      Precio final, con cargos e IVA
                      {limitada ? (
                        <span>Ese precio es de lugares con visibilidad limitada</span>
                      ) : null}
                    </small>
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
              </div>
            ) : null}
            {children}
          </div>
        </div>
      </section>
    </div>
  );
}
