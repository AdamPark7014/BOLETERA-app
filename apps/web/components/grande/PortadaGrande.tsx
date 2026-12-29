import Link from 'next/link';
import { partesFecha } from '@/lib/inicio/fechas';
import type { DatosGrande } from '@/lib/tienda/grande-cargar';
import { lugarDe, type Destacada, type Portada, type Tarjeta } from '@/lib/tienda/portada';
import { focoCss } from '@/components/inicio/Arte';
import { fotoDeAnuncio } from '@/lib/tienda/portada-curar';
import { Barra, type CategoriaBarra } from './Barra';
import { Buscador } from './Buscador';
import { Calendario } from './Calendario';
import { opcionesDeFecha } from './fechas-opciones';
import { Heroe, type Diapositiva } from './Heroe';
import type { NombreIcono } from './iconos';
import { categoriaDe, colorDe, hrefBuscar, hrefCategoria, enOrdenDeMenu } from './nombres';
import { Rejilla } from './ListaEventos';
import { Pie } from './Pie';
import { columnasDePie } from './pie-columnas';
import { Preventas } from './Preventas';
import { RaizGrande } from './RaizGrande';
import {
  Artistas,
  Ayuda,
  Categorias,
  Ciudades,
  Giras,
  MasComprados,
  Recintos,
  Seccion,
  Ultimos,
} from './Secciones';
import { Semana } from './Semana';

/** Más destacados tapan la foto con sus tarjetas; los demás salen en las secciones de abajo. */
const EN_HEROE = 4;

function diapositiva(d: Destacada): Diapositiva {
  const cat = categoriaDe(d.clave);
  const titulo = [d.titulo.primero, d.titulo.grande].filter(Boolean).join(' ');
  return {
    id: d.id,
    href: d.href,
    hrefFechas: `/events/${d.slug}#fechas`,
    titulo,
    linea: d.titulo.sub || d.genero,
    kicker: d.preventa ? `${cat.uno} · preventa` : cat.uno,
    icono: cat.icono,
    color: colorDe(d.clave),
    fechas: d.cuando,
    variasFechas: d.fechas > 1,
    lugar: d.lugar,
    corto: [cat.uno, d.fecha.dia + ' ' + d.fecha.mes].join(' · '),
    precio: d.precio,
    moneda: d.moneda,
    preventa: d.preventa,
    agotado: d.agotado,
    cerrado: d.cerrado,
    muestra: d.muestra,
    foto: d.foto,
    focoWeb: d.focoWeb,
    focoTel: d.focoPhone,
    focoTab: focoCss(d.foto, 'poster'),
  };
}

function categoriasDeBarra(p: Portada): CategoriaBarra[] {
  const de = new Map<string, Tarjeta>(p.muestrario.map((t) => [t.clave, t]));
  return p.categorias.map((c) => {
    const t = de.get(c.clave);
    return {
      clave: c.clave,
      generos: c.generos,
      destacado: t
        ? {
            href: t.href,
            titulo: t.titulo,
            linea: [t.cuando, lugarDe(t)].filter(Boolean).join(' · '),
            muestra: t.muestra,
            foto: fotoDeAnuncio(t.foto),
          }
        : null,
    };
  });
}

/** Portada de la tienda «en grande»: cada sección sale solo si hay datos que la llenen. */
export function PortadaGrande({
  datos,
  cuentaEliminada,
}: {
  datos: DatosGrande;
  cuentaEliminada: boolean;
}) {
  const { portada: p, ciudad, ahora } = datos;
  const fechas = opcionesDeFecha(ahora);
  const giras = Boolean(p.destacada) || p.giras.length > 0;
  const secciones = [
    p.categorias.length > 0 && 'categorias',
    p.semana && 'semana',
    p.preventas.length > 0 && 'preventas',
    p.calendario && 'calendario',
    p.recintos.length > 0 && 'recintos',
    giras && 'giras',
    p.familia.length > 0 && 'familia',
    p.ultimos.length > 0 && 'ultimos',
  ].filter((x): x is string => Boolean(x));
  const hay = (id: string) => secciones.includes(id);
  const atajos = (
    [
      ['semana', 'Esta semana', 'reloj'],
      ['preventas', 'Preventas', 'campana'],
      ['ultimos', 'Últimos lugares', 'boleto'],
      ['familia', 'Para niños', 'globo'],
      ['recintos', 'Planos 3D', 'cubo'],
      ['giras', 'Giras', 'nota'],
    ] as [string, string, NombreIcono][]
  )
    .filter(([id]) => hay(id))
    // Lo familiar tiene su página (aquí repetía los mismos eventos) y los recintos no salen en el teléfono.
    .map(([id, texto, icono]) => ({
      id,
      texto,
      icono,
      href: id === 'familia' ? hrefCategoria('FAMILY') : id === 'recintos' ? '/venues' : `#${id}`,
    }));
  // «Este fin de semana», como en la maqueta, pero con los resultados ya filtrados por esos dos días.
  const finde = fechas[0];
  if (finde && atajos[0]?.id === 'semana')
    atajos[0] = {
      ...atajos[0],
      texto: 'Este fin de semana',
      href: hrefBuscar({ from: finde.desde, to: finde.hasta }),
    };
  const muestra = p.muestrario.some((t) => t.muestra) || p.hero.some((h) => h.muestra);

  return (
    <RaizGrande pagina="portada">
      <Barra
        pagina="portada"
        categorias={categoriasDeBarra(p)}
        ciudades={p.ciudades.map((c) => ({ nombre: c.nombre, cuenta: c.cuenta }))}
        ciudad={ciudad}
        secciones={secciones}
      />
      <main data-grande id="contenido" tabIndex={-1}>
        {cuentaEliminada ? (
          <p
            className="w"
            role="status"
            style={{ paddingTop: 140, position: 'relative', zIndex: 5 }}
          >
            Tu cuenta se eliminó.
          </p>
        ) : null}
        {p.hero.length ? (
          <Heroe diapositivas={p.hero.slice(0, EN_HEROE).map(diapositiva)} />
        ) : (
          <section className="w" style={{ paddingTop: 160 }}>
            <h1>Pronto habrá eventos</h1>
            <p>Todavía no hay funciones a la venta.</p>
          </section>
        )}
        <Buscador
          ciudades={p.ciudades.map((c) => c.nombre)}
          // Solo la que la persona eligió: si no, buscar un artista de otra ciudad no hallaría nada.
          ciudad={ciudad}
          fechas={fechas}
          categorias={p.categorias.map((c) => c.clave)}
          atajos={atajos}
        />
        {!p.semana && datos.proximos.length >= 4 ? (
          <Seccion
            id="proximos"
            titulo="Próximos eventos"
            sub={`Lo que viene ${ciudad ? `en ${ciudad}` : 'en todo México'}. Los precios ya incluyen cargos.`}
            lado={
              <Link
                className="ver"
                href={ciudad ? hrefBuscar({ city: ciudad }) : '/buscar'}
                prefetch={false}
              >
                Ver todos
              </Link>
            }
          >
            <Rejilla eventos={datos.proximos} ahora={ahora} cuatro />
          </Seccion>
        ) : null}
        {p.categorias.length ? <Categorias lista={p.categorias} ciudad={ciudad} /> : null}
        {p.semana ? (
          <Semana
            key={p.semana.ciudad}
            datos={p.semana}
            ahora={ahora.toISOString()}
            enGrande={p.hero.slice(0, 1).map((h) => h.tituloCompleto)}
          />
        ) : null}
        {p.masComprados.length ? (
          <MasComprados lista={p.masComprados} calendario={Boolean(p.calendario)} />
        ) : null}
        {p.preventas.length ? <Preventas lista={p.preventas} ahora={ahora.toISOString()} /> : null}
        <div className="con-cal">
          {p.calendario ? (
            <Calendario
              key={ciudad ?? 'todo'}
              datos={p.calendario}
              ciudad={ciudad}
              categorias={enOrdenDeMenu(p.categorias).map((c) => c.clave)}
            />
          ) : null}
        </div>
        <div className="solo-ancho solo-escritorio">
          {p.ciudades.length >= 2 ? (
            <Ciudades lista={p.ciudades} propia={p.ciudadPropia} elegida={Boolean(ciudad)} />
          ) : null}
          {p.recintos.length ? <Recintos lista={p.recintos} /> : null}
          {p.artistas.length ? <Artistas lista={p.artistas} /> : null}
        </div>
        {giras ? <Giras destacada={p.destacada} otras={p.giras} /> : null}
        {p.ultimos.length ? <Ultimos lista={p.ultimos} /> : null}
        {/* `App` (Secciones) entra aquí cuando la app esté en las tiendas: anunciar «Próximamente» no ayuda a comprar. */}
        <Ayuda />
      </main>
      <Pie
        columnas={columnasDePie({
          categorias: p.categorias,
          ciudades: datos.ciudadesPie,
          recintos: datos.recintosPie,
          finde: fechas[0],
        })}
        anio={Number(partesFecha(ahora).anio)}
        muestra={muestra}
      />
    </RaizGrande>
  );
}
