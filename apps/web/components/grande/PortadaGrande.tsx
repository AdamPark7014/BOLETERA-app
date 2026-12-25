import { claveDia, partesFecha } from '@/lib/inicio/fechas';
import type { DatosGrande } from '@/lib/tienda/grande-cargar';
import type { Destacada, Portada, Tarjeta } from '@/lib/tienda/portada';
import { Barra, type CategoriaBarra } from './Barra';
import { Buscador, type OpcionFecha } from './Buscador';
import { Calendario } from './Calendario';
import { Heroe, type Diapositiva } from './Heroe';
import type { NombreIcono } from './iconos';
import { categoriaDe } from './nombres';
import { Pie } from './Pie';
import { columnasDePie } from './pie-columnas';
import { Preventas } from './Preventas';
import { RaizGrande } from './RaizGrande';
import {
  App,
  Artistas,
  Ayuda,
  Categorias,
  Ciudades,
  Familia,
  Giras,
  MasComprados,
  Recintos,
  Teatro,
  Ultimos,
} from './Secciones';
import { Semana } from './Semana';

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
    fechas: d.cuando,
    lugar: d.lugar,
    corto: [cat.uno, d.fecha.dia + ' ' + d.fecha.mes].join(' · '),
    precio: d.precio,
    moneda: d.moneda,
    preventa: d.preventa,
    agotado: d.agotado,
    muestra: d.muestra,
    foto: d.foto,
    focoWeb: d.focoWeb,
    focoTel: d.focoPhone,
  };
}

/** Las opciones de «Fecha» del buscador, con los días de México. */
function opcionesDeFecha(ahora: Date): OpcionFecha[] {
  const hoy = claveDia(ahora);
  const [a = 0, m = 1, d = 1] = hoy.split('-').map(Number);
  const dia = (mas: number) => new Date(Date.UTC(a, m - 1, d + mas)).toISOString().slice(0, 10);
  const semana = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
  const sabado = semana === 0 ? -1 : 6 - semana;
  const meses = [1, 2, 3].map((k) => {
    const primero = new Date(Date.UTC(a, m - 1 + k, 1, 18));
    const p = partesFecha(primero);
    const clave = primero.toISOString().slice(0, 7);
    const ultimo = new Date(Date.UTC(a, m + k, 0)).toISOString().slice(0, 10);
    return { valor: clave, texto: `${p.mesLargo} ${p.anio}`, desde: `${clave}-01`, hasta: ultimo };
  });
  return [
    {
      valor: 'finde',
      texto: 'Este fin de semana',
      desde: dia(Math.max(0, sabado)),
      hasta: dia(sabado + 1),
    },
    { valor: 'semana', texto: 'Esta semana', desde: hoy, hasta: dia(6) },
    ...meses,
  ];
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
            linea: [t.cuando, t.recinto].filter(Boolean).join(' · '),
            muestra: t.muestra,
            foto: t.foto,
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
      ['preventas', 'Preventas abiertas', 'campana'],
      ['ultimos', 'Últimos lugares', 'boleto'],
      ['familia', 'Para niños', 'globo'],
      ['recintos', 'Planos 3D', 'cubo'],
      ['giras', 'Giras', 'nota'],
    ] as [string, string, NombreIcono][]
  )
    .filter(([id]) => hay(id))
    .map(([id, texto, icono]) => ({ id, texto, icono }));
  const muestra = p.muestrario.some((t) => t.muestra) || p.hero.some((h) => h.muestra);

  return (
    <RaizGrande pagina="portada">
      <Barra
        pagina="portada"
        categorias={categoriasDeBarra(p)}
        ciudades={p.ciudades.map((c) => ({ nombre: c.nombre, cuenta: c.cuenta }))}
        ciudad={p.ciudadPropia}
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
          <Heroe diapositivas={p.hero.map(diapositiva)} />
        ) : (
          <section className="w" style={{ paddingTop: 160 }}>
            <h1>Pronto habrá eventos</h1>
            <p>Todavía no hay funciones a la venta.</p>
          </section>
        )}
        <Buscador
          ciudades={p.ciudades.map((c) => c.nombre)}
          ciudad={p.ciudadPropia}
          fechas={fechas}
          categorias={p.categorias.map((c) => c.clave)}
          atajos={atajos}
        />
        {p.categorias.length ? <Categorias lista={p.categorias} /> : null}
        {p.semana ? (
          <Semana key={p.semana.ciudad} datos={p.semana} ahora={ahora.toISOString()} />
        ) : null}
        {p.masComprados.length ? <MasComprados lista={p.masComprados} /> : null}
        {p.preventas.length ? <Preventas lista={p.preventas} ahora={ahora.toISOString()} /> : null}
        {p.calendario ? (
          <Calendario
            key={ciudad ?? 'todo'}
            datos={p.calendario}
            ciudad={ciudad}
            categorias={p.categorias.map((c) => c.clave)}
          />
        ) : null}
        {p.ciudades.length >= 2 ? <Ciudades lista={p.ciudades} propia={p.ciudadPropia} /> : null}
        {p.recintos.length ? <Recintos lista={p.recintos} /> : null}
        {p.artistas.length ? <Artistas lista={p.artistas} /> : null}
        {giras ? <Giras destacada={p.destacada} otras={p.giras} /> : null}
        {p.teatro.length ? <Teatro lista={p.teatro} /> : null}
        {p.familia.length ? <Familia lista={p.familia} /> : null}
        {p.ultimos.length ? <Ultimos lista={p.ultimos} /> : null}
        {p.hero.length >= 2 ? <App eventos={p.hero} /> : null}
        <Ayuda />
      </main>
      <Pie
        columnas={columnasDePie({
          categorias: p.categorias,
          ciudades: p.ciudades,
          recintos: p.recintos,
          finde: fechas[0],
        })}
        anio={Number(partesFecha(ahora).anio)}
        muestra={muestra}
      />
    </RaizGrande>
  );
}
