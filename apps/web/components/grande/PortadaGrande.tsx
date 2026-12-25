import { CarteleraTienda } from '@/components/tienda/CarteleraTienda';
import { EncabezadoTienda, PieTienda } from '@/components/tienda/EncabezadoTienda';
import { Escenario, Recinto, SinEventos } from '@/components/tienda/PortadaTienda';
import tienda from '@/components/tienda/tienda6.module.scss';
import { destacadoDe } from '@/lib/inicio/datos';
import { ETIQUETA_CATEGORIA } from '@/lib/inicio/textos';
import {
  artistasEnCartelera,
  calendarioDe,
  candidatosDePortada,
  ciudadesConEventos,
  claveFoto,
  conFotoPrimero,
  conFotoUnica,
  crearRegistro,
  esDeEsteFin,
  facetasVigentes,
  fotoArtista,
  girasDeArtistas,
  girasDeSeries,
  masComprados,
  porCategoria,
  recintosConEventos,
  semanaCerca,
  ultimosLugares,
  vistaDe,
} from '@/lib/tienda/grande';
import type { DatosGrande } from '@/lib/tienda/grande-cargar';
import { Artistas, Giras } from './Artistas';
import { CompraConCalma } from './Ayuda';
import { BuscadorPortada, type Atajo } from './BuscadorPortada';
import { Calendario } from './Calendario';
import { Categorias } from './Categorias';
import { Coleccion, UltimosLugares } from './Colecciones';
import { HeroSigue } from './HeroSigue';
import { Ciudades, Recintos, fotoRecinto } from './Lugares';
import { PieGrande } from './PieGrande';
import { Ranking } from './Ranking';
import { Semana } from './Semana';

/** Con pocos eventos la tienda enseña todo junto; las secciones «en grande» solo tienen sentido con cartelera grande. */
const GRANDE = 12;

// El API todavía no resume el mes por día ni dice «quedan pocos» en la lista (SPEC-DELTA): escondidas hasta entonces.
const CON_CALENDARIO = false;
const CON_ULTIMOS = false;

const etiqueta = (clave: string) => ETIQUETA_CATEGORIA[clave] ?? ETIQUETA_CATEGORIA.OTHER!;

/** Portada de la tienda «en grande»: cada sección sale solo si hay datos reales que la llenen. */
export function PortadaGrande({
  datos,
  cuentaEliminada,
}: {
  datos: DatosGrande;
  cuentaEliminada: boolean;
}) {
  const { base, unicos, funciones, ahora } = datos;
  const aviso = cuentaEliminada ? (
    <p className={tienda.w} role="status" style={{ paddingTop: 96 }}>
      Tu cuenta se eliminó.
    </p>
  ) : null;

  if (base.resultados || base.estado !== 'ok' || unicos.length === 0) {
    return (
      <>
        <EncabezadoTienda variante={base.resultados ? 'solido' : 'escenario'} />
        <main data-grande id="contenido" tabIndex={-1} className={tienda.main}>
          {aviso}
          {base.resultados ? (
            <CarteleraTienda
              titulo={base.resultados.titulo}
              eventos={base.resultados.eventos}
              vacio={
                base.estado === 'error'
                  ? 'No pudimos buscar ahora. Intenta de nuevo.'
                  : 'Sin resultados.'
              }
              h1
            />
          ) : (
            <SinEventos error={base.estado === 'error'} />
          )}
        </main>
        <PieTienda />
      </>
    );
  }

  const grande = unicos.length > GRANDE;
  // La foto grande: primero el arte donde se ve a alguien; después, por fecha.
  const candidatos = candidatosDePortada(unicos);
  const principalEv = candidatos[0]!;
  const principal = destacadoDe(principalEv, ahora);
  const registro = crearRegistro();
  registro.tomar(principal.foto, principal.id);

  const categorias = base.navCategorias.map((c) => ({ href: c.href, etiqueta: c.etiqueta }));

  if (!grande) {
    const resto = base.cartelera.filter((c) => c.id !== principal.id);
    return (
      <>
        <EncabezadoTienda variante="escenario" categorias={categorias} />
        <main data-grande id="contenido" tabIndex={-1} className={tienda.main}>
          {aviso}
          <Escenario d={principal} varios={resto.length > 0} />
          {resto.length > 0 ? (
            <CarteleraTienda titulo="Cartelera" eventos={conFotoUnica(resto, registro)} vacio="" />
          ) : base.recinto ? (
            <Recinto banda={base.recinto} d={principal} ahoraIso={base.ahoraIso} />
          ) : null}
          <CompraConCalma />
        </main>
        <PieTienda />
      </>
    );
  }

  const sigue = conFotoUnica(
    candidatos.slice(1, 5).map((e) => vistaDe(e, ahora)),
    registro
  );
  const semana = semanaCerca(unicos, ahora, 24);
  if (semana && semana.eventos[0]?.id === principal.id && semana.eventos.length > 1) {
    // El destacado grande de la semana no repite el de la portada.
    [semana.eventos[0], semana.eventos[1]] = [semana.eventos[1]!, semana.eventos[0]!];
  }
  if (semana) semana.eventos = conFotoUnica(semana.eventos, registro);
  const rankingCrudo = masComprados(datos.tendencias, funciones, ahora);
  const ranking = rankingCrudo ? conFotoUnica(rankingCrudo, registro) : null;
  const calendario = CON_CALENDARIO ? calendarioDe(funciones, ahora, datos.completo) : null;
  // Conteos de funciones por venir (el API cuenta también las pasadas). Si la cartelera no vino completa, sin número.
  const vigentesPorTipo = facetasVigentes(unicos);
  const ciudades = base.ciudad ? null : ciudadesConEventos(vigentesPorTipo);
  // Las fotos se reparten en el orden de la página: cada sección toma las que nadie usó antes.
  const recintos =
    recintosConEventos(datos.recintos)?.map((r) => ({
      ...r,
      foto: registro.tomar(fotoRecinto(r), `recinto:${r.id}`),
    })) ?? null;
  // Artistas en círculos solo si a la mayoría le queda foto propia: un muro de iniciales no dice nada. Sin ella quedan
  // las giras, con sus fechas y ciudades; con ella, las giras traen a los demás.
  const enCartelera = artistasEnCartelera(datos.artistas) ?? [];
  const conFoto = new Set(
    enCartelera.flatMap((a) => {
      const foto = fotoArtista(a);
      return registro.libre(foto, `artista:${a.slug}`) ? [claveFoto(foto)] : [];
    })
  );
  const artistas =
    enCartelera.length > 0 && conFoto.size * 2 >= enCartelera.length
      ? enCartelera.map((a) => ({
          ...a,
          foto: registro.tomar(fotoArtista(a), `artista:${a.slug}`),
        }))
      : null;
  const enGira =
    girasDeArtistas(datos.artistas, { max: artistas ? 30 : 9 }) ?? girasDeSeries(funciones, ahora);
  const otras = enGira?.filter((g) => !artistas?.some((a) => a.slug === g.clave)).slice(0, 9) ?? [];
  const giras =
    otras.length >= 2
      ? otras.map((g) => ({ ...g, foto: registro.tomar(g.foto, `artista:${g.clave}`) }))
      : null;

  // Una fila completa en escritorio: seis carteles o cuatro tarjetas anchas.
  const coleccion = (categoria: string[], minimo: number, max: number) => {
    const lista = porCategoria(unicos, categoria, ahora, { minimo, max: 30 });
    return lista ? conFotoUnica(conFotoPrimero(lista, registro).slice(0, max), registro) : null;
  };
  const teatro = coleccion(['THEATER'], 4, 6);
  const familia = coleccion(['FAMILY'], 3, 4);
  const ultimosCrudos = CON_ULTIMOS ? ultimosLugares(unicos, ahora, { max: 6 }) : null;
  const ultimos = ultimosCrudos ? conFotoUnica(ultimosCrudos, registro) : null;

  const finde = funciones.some((e) => esDeEsteFin(e.startsAt, e.timezone ?? null, ahora));
  const atajos: Atajo[] = [
    ...(finde ? [{ href: '/buscar?q=este+fin+de+semana', texto: 'Este fin de semana' }] : []),
    ...(ultimos ? [{ href: '#ultimos', texto: 'Últimos lugares' }] : []),
    ...(familia ? [{ href: '#familia', texto: 'Para niños' }] : []),
    ...(giras ? [{ href: '#giras', texto: 'Varias fechas' }] : []),
    ...(calendario ? [{ href: '#calendario', texto: 'Calendario' }] : []),
  ];

  return (
    <>
      <EncabezadoTienda variante="escenario" categorias={categorias} />
      <main data-grande id="contenido" tabIndex={-1} className={tienda.main}>
        {aviso}
        <Escenario d={principal} varios sigue={<HeroSigue lista={sigue} />} />
        <BuscadorPortada
          ciudades={base.ciudades.map((c) => c.nombre)}
          categorias={vigentesPorTipo.categories.map((c) => ({
            clave: c.key,
            etiqueta: etiqueta(c.key),
          }))}
          ciudad={base.ciudad}
          atajos={atajos}
        />
        {base.ciudad ? null : <Categorias facetas={vigentesPorTipo} conteos={datos.completo} />}
        {semana ? <Semana datos={semana} /> : null}
        {ranking ? <Ranking lista={ranking} /> : null}
        {calendario ? <Calendario datos={calendario} /> : null}
        {ciudades ? <Ciudades lista={ciudades} conteos={datos.completo} /> : null}
        {recintos ? <Recintos lista={recintos} /> : null}
        {artistas ? <Artistas lista={artistas} /> : null}
        {giras ? <Giras lista={giras} /> : null}
        {teatro ? (
          <Coleccion id="teatro" titulo="En el teatro" href="/categoria/THEATER" lista={teatro} />
        ) : null}
        {familia ? (
          <Coleccion
            id="familia"
            titulo="Para toda la familia"
            href="/categoria/FAMILY"
            lista={familia}
            forma="ancha"
          />
        ) : null}
        {ultimos ? <UltimosLugares lista={ultimos} /> : null}
        <CompraConCalma />
      </main>
      <PieGrande
        categorias={base.navCategorias.map((c) => ({ href: c.href, texto: c.etiqueta }))}
        ciudades={(ciudades ?? []).slice(0, 8).map((c) => ({ href: c.href, texto: c.nombre }))}
        recintos={(recintos ?? [])
          .slice(0, 8)
          .map((r) => ({ href: `/venues/${r.slug}`, texto: r.name }))}
      />
    </>
  );
}
