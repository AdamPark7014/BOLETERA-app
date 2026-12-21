import { textos } from '@/lib/inicio/textos';
import type { InicioDatos } from '@/lib/inicio/tipos';
import { Banda3D } from './Banda3D';
import { BarraInferior } from './BarraInferior';
import { Buscar } from './Buscar';
import { Cartel } from './Cartel';
import { Comportamientos } from './Comportamientos';
import { Encabezado } from './Encabezado';
import { EstaSemana } from './EstaSemana';
import { HeroeEstado } from './Estados';
import { Heroe } from './Heroe';
import { LoQueViene } from './LoQueViene';
import { Marquesina } from './Marquesina';
import { Membresia } from './Membresia';
import { Pie } from './Pie';
import { PorCategoria } from './PorCategoria';
import styles from './inicio.module.scss';

/**
 * El Inicio nuevo de la tienda. Cada sección sale de lo que dio la API y se omite si no hay con qué llenarla;
 * ninguna se queda vacía. Orden: héroe, buscador, esta semana, recinto en 3D, lo que viene, por categoría, membresía.
 */
export function Inicio({
  datos,
  cuentaEliminada,
}: {
  datos: InicioDatos;
  cuentaEliminada: boolean;
}) {
  const t = textos();
  const anio = new Date(datos.ahoraIso).getFullYear();
  const conHeroe = datos.estado === 'ok' && !datos.resultados && datos.destacados.length > 0;
  const nombresCiudades = datos.ciudades.map((c) => c.nombre);

  return (
    <>
      <Comportamientos />
      <Encabezado
        ciudad={datos.ciudad}
        ciudades={datos.ciudades}
        categorias={datos.navCategorias}
        hayMembresias={datos.hayMembresias}
        // Con resultados de búsqueda la página abre en claro; con héroe (o el aviso oscuro de vacío/error) el encabezado va transparente.
        solido={Boolean(datos.resultados)}
      />
      <main id="contenido" tabIndex={-1}>
        {cuentaEliminada ? (
          // Tras borrar la cuenta se llega aquí con ?cuenta=eliminada: sin este aviso quedaba la duda.
          <p className={styles.notice} role="status">
            {t.cuentaEliminada}
          </p>
        ) : null}

        {datos.resultados ? (
          <section
            className={`${styles.sec} ${styles.secTop} ${styles.wrap}`}
            aria-labelledby="inicio-resultados"
          >
            <header className={styles.secH}>
              <div>
                <p className={styles.kick}>{t.buscar}</p>
                <h1 id="inicio-resultados" className={styles.h2}>
                  {datos.resultados.titulo}
                </h1>
              </div>
            </header>
            {datos.estado === 'error' ? (
              <p className={styles.vacio}>{t.errorTitulo}</p>
            ) : datos.resultados.eventos.length > 0 ? (
              <div className={styles.grid}>
                {datos.resultados.eventos.map((c) => (
                  <Cartel key={c.id} c={c} />
                ))}
              </div>
            ) : (
              <p className={styles.vacio}>{t.sinResultados}</p>
            )}
          </section>
        ) : conHeroe ? (
          <Heroe destacados={datos.destacados} ciudad={datos.ciudad} />
        ) : (
          <HeroeEstado tipo={datos.estado === 'error' ? 'error' : 'vacio'} ciudad={datos.ciudad} />
        )}

        {datos.estado !== 'error' || datos.ciudades.length > 0 ? (
          <Buscar datos={datos} solapa={!datos.resultados} />
        ) : null}

        {conHeroe ? (
          <>
            <EstaSemana semana={datos.semana} ciudad={datos.ciudad} />
            {datos.recinto ? <Banda3D banda={datos.recinto} /> : null}
            {datos.proximos ? <LoQueViene proximos={datos.proximos} /> : null}
            {datos.categorias.length > 0 ? <PorCategoria categorias={datos.categorias} /> : null}
          </>
        ) : null}

        {datos.membresia ? <Membresia m={datos.membresia} /> : null}
        <Marquesina ciudades={nombresCiudades} />
      </main>
      <Pie categorias={datos.navCategorias} hayMembresias={datos.hayMembresias} anio={anio} />
      <BarraInferior />
    </>
  );
}
