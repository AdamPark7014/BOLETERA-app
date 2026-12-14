import { Suspense } from 'react';
import { SiteHeader } from '@/components/SiteHeader';
import { API_BASE as API, getTenantHostHeaders } from '@/lib/api';
import { fetchTenantCurrent } from '@/lib/tenant';
import { StageArt } from '@boletera/ui';
import purchase from '@/components/purchase/purchase.module.scss';
import styles from '../membresias/membresias.module.scss';
import { AbonosClient } from './AbonosClient';
import type { PublicPass } from './types';

type PassesState = { kind: 'ok'; passes: PublicPass[] } | { kind: 'error'; message: string };

/** Abonos a la venta de la organización del sitio. Sin sesión: lo público del abono. */
async function loadPasses(slug: string): Promise<PassesState> {
  try {
    const res = await fetch(`${API}/season/public/${encodeURIComponent(slug)}`, {
      headers: await getTenantHostHeaders(),
      cache: 'no-store',
    });
    if (!res.ok) return { kind: 'error', message: 'No pudimos cargar los abonos.' };
    const data = (await res.json()) as { passes?: PublicPass[] };
    return { kind: 'ok', passes: data.passes ?? [] };
  } catch {
    return { kind: 'error', message: 'No pudimos cargar los abonos. Revisa la conexión.' };
  }
}

export default async function AbonosPage() {
  const tenant = await fetchTenantCurrent();
  const state = await loadPasses(tenant.slug);

  return (
    <>
      <SiteHeader />
      <main id="contenido" tabIndex={-1} className={styles.page}>
        <section className={styles.hero}>
          <StageArt seed="abonos-temporada" fade={false} className={styles.heroArt} />
          <span className={styles.heroShade} />
          <div className={styles.heroCopy}>
            <h1 className={styles.heroTitle}>Abonos de temporada</h1>
          </div>
        </section>

        {state.kind === 'error' ? (
          <div className={purchase.error} role="alert">
            <span>{state.message}</span>
          </div>
        ) : (
          <Suspense fallback={null}>
            <AbonosClient passes={state.passes} />
          </Suspense>
        )}
      </main>
    </>
  );
}
