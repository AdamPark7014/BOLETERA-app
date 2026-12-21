import { cargarMarco } from '@/lib/inicio/marco';
import { BarraInferior, type PestanaBarra } from './BarraInferior';
import { Encabezado } from './Encabezado';
import { InicioRaiz } from './InicioRaiz';
import { Pie } from './Pie';

/**
 * Marco de las pantallas de la tienda que no son el Inicio (Buscar, Entrar, Reventa, Membresías, Abonos, lista de
 * espera y la página que no existe): la misma letra, encabezado, pie y barra de abajo del Inicio, y el contenido en medio.
 * El pie viejo del layout raíz se oculta solo cuando hay un `data-marco` en la página.
 */
export async function Marco({
  children,
  activa = 'ninguna',
  ciudad = null,
  sinPie = false,
  transparente = false,
}: {
  children: React.ReactNode;
  activa?: PestanaBarra;
  ciudad?: string | null;
  sinPie?: boolean;
  /** Encabezado transparente sobre una portada oscura (404, error); sólido a los 60 px. */
  transparente?: boolean;
}) {
  const m = await cargarMarco();
  return (
    <InicioRaiz>
      <Encabezado
        ciudad={ciudad}
        ciudades={m.ciudades}
        categorias={m.navCategorias}
        hayMembresias={m.hayMembresias}
        solido={!transparente}
      />
      <main id="contenido" tabIndex={-1} data-marco="">
        {children}
      </main>
      {sinPie ? null : (
        <Pie
          categorias={m.navCategorias}
          hayMembresias={m.hayMembresias}
          anio={new Date().getFullYear()}
        />
      )}
      <BarraInferior activa={activa} />
    </InicioRaiz>
  );
}
