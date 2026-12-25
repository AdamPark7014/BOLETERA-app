import { TicketSkeleton } from '@boletera/ui';
import { Anticipo } from '@/components/grande/Anticipo';
import { SiteHeader } from '@/components/SiteHeader';
import { ScriptTema } from '@/components/tienda/ScriptTema';
import { TiendaRaiz } from '@/components/tienda/TiendaRaiz';
import { AbrirArriba } from './AbrirArriba';
import f from './ficha.module.scss';

/** Esqueleto del evento con las alturas finales: portada y «dock». */
export default function EventLoading() {
  const esqueleto = (
    <>
      <SiteHeader />
      <ScriptTema />
      <AbrirArriba />
      <main id="contenido" tabIndex={-1}>
        <TiendaRaiz tono={{ h: 38, k: 0.42 }}>
          <div className={f.pagina}>
            {/* `data-bt-portada`: con él el encabezado del teléfono va sobre la foto, igual que en la ficha final;
                sin él ocupaba 53 px en el flujo y toda la página saltaba hacia arriba al llegar el contenido. */}
            <div className={`${f.portada} ${f.portadaEsq}`} data-bt-portada="" aria-hidden="true">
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
  // Tienda en grande: si se llegó tocando una tarjeta, su foto y su título se ven al momento. Si no, el esqueleto.
  return <Anticipo respaldo={esqueleto} />;
}
