import { TicketSkeleton } from '@boletera/ui';
import { SiteHeader } from '@/components/SiteHeader';
import hub from '@/app/hub.module.scss';
import styles from './hub-loading.module.scss';

/**
 * Esqueleto de las páginas de lista (artistas, recintos, ciudades, categorías, reventa, abonos):
 * título y una cuadrícula con la altura final de las tarjetas, para que nada salte al llegar.
 */
export function HubLoading({ label, tiles = 6 }: { label: string; tiles?: number }) {
  return (
    <>
      <SiteHeader />
      <main id="contenido" tabIndex={-1} className={hub.page} aria-busy="true">
        <div className={styles.head}>
          <TicketSkeleton height={40} width={280} radius={10} label={label} />
          <TicketSkeleton height={18} width={200} radius={6} />
        </div>
        <div className={styles.grid}>
          {Array.from({ length: tiles }, (_, i) => (
            <TicketSkeleton key={i} height={260} radius={20} />
          ))}
        </div>
      </main>
    </>
  );
}
