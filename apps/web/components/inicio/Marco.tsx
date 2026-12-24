import { EncabezadoTienda } from '@/components/tienda/EncabezadoTienda';
import { InicioRaiz } from './InicioRaiz';
import type { PestanaBarra } from './BarraInferior';

/**
 * Marco de las pantallas de la tienda que no son el Inicio (Buscar, Entrar, Reventa, Membresías, Abonos, lista de
 * espera y la página que no existe): la misma letra y el encabezado único de la tienda. El pie único lo pone el layout.
 */
export async function Marco({
  children,
  transparente = false,
}: {
  children: React.ReactNode;
  /** Se conservan por compatibilidad: la barra de abajo y el pie propio ya no existen. */
  activa?: PestanaBarra;
  ciudad?: string | null;
  sinPie?: boolean;
  /** Encabezado transparente sobre una portada oscura (404, error). */
  transparente?: boolean;
}) {
  return (
    <InicioRaiz>
      <EncabezadoTienda variante={transparente ? 'escenario' : 'solido'} />
      <main id="contenido" tabIndex={-1} data-marco="">
        {children}
      </main>
    </InicioRaiz>
  );
}
