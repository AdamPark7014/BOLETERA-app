import { TicketSkeleton } from '@boletera/ui';
import { SiteHeader } from '@/components/SiteHeader';
import { ScriptTema } from '@/components/tienda/ScriptTema';
import { TiendaRaiz } from '@/components/tienda/TiendaRaiz';
import f from './ficha.module.scss';

/** Esqueleto del evento con las alturas finales: portada y «dock». */
export default function EventLoading() {
  return (
    <>
      <SiteHeader />
      <ScriptTema />
      <main id="contenido" tabIndex={-1}>
        <TiendaRaiz tono={{ h: 38, k: 0.42 }}>
          <div className={f.pagina}>
            <div className={f.portada} aria-hidden="true">
              <div className={f.fondo} />
            </div>
            <div className={f.dockEnv} style={{ padding: '0 var(--tv-gut)' }}>
              <TicketSkeleton height={520} radius={36} label="Cargando el evento" />
            </div>
          </div>
        </TiendaRaiz>
      </main>
    </>
  );
}
