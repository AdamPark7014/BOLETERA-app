import type { EventoApi } from '@/lib/tienda/portada';
import { onePerEvent } from '@/lib/event-dates';
import { intentar } from '@/lib/tienda/grande-cargar';
import { vigentes } from '@/lib/inicio/datos';
import { Rejilla } from './ListaEventos';
import { Ver } from './PaginaListas';
import { TrozoGrande } from './RaizGrande';

/** Bajo un apartado vacío: los próximos cuatro eventos. La hoja lo esconde cuando sí hay boletos apartados. */
export async function SigueViendo() {
  const ahora = new Date();
  const lote = await intentar<EventoApi[]>('/discovery/events?limit=24');
  if (!Array.isArray(lote)) return null;
  const proximos = onePerEvent(vigentes(lote, ahora) as EventoApi[]).slice(0, 4);
  if (!proximos.length) return null;
  return (
    <div className="bgc-sigue">
      <TrozoGrande iconos={false}>
        <section className="w" aria-labelledby="sigue-t">
          <div className="sec-hd">
            <h2 id="sigue-t">Próximos eventos</h2>
            <Ver href="/buscar" texto="Ver todos" />
          </div>
          <Rejilla eventos={proximos} ahora={ahora} cuatro />
        </section>
      </TrozoGrande>
    </div>
  );
}
