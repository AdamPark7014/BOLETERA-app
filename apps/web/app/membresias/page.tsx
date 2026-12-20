import Link from 'next/link';
import { SiteHeader } from '@/components/SiteHeader';
import { API_BASE as API, getTenantHostHeaders } from '@/lib/api';
import { fetchTenantCurrent } from '@/lib/tenant';
import { StageArt } from '@boletera/ui';
import purchase from '@/components/purchase/purchase.module.scss';
import styles from './membresias.module.scss';
import { PlanesClient } from './PlanesClient';
import type { PublicPlan } from './types';

type PlansState =
  | { kind: 'ok'; plans: PublicPlan[]; organization: string }
  | { kind: 'error'; message: string };

/** Planes activos de la organización del sitio. Sin sesión: lo público del plan. */
async function loadPlans(slug: string): Promise<PlansState> {
  try {
    const res = await fetch(`${API}/memberships/public/${encodeURIComponent(slug)}/plans`, {
      headers: await getTenantHostHeaders(),
      cache: 'no-store',
    });
    if (!res.ok) {
      return {
        kind: 'error',
        message: 'No pudimos cargar los planes.',
      };
    }
    const data = (await res.json()) as { organization?: { name?: string }; plans?: PublicPlan[] };
    return { kind: 'ok', plans: data.plans ?? [], organization: data.organization?.name ?? '' };
  } catch {
    return { kind: 'error', message: 'No pudimos cargar los planes. Revisa la conexión.' };
  }
}

export default async function MembresiasPage() {
  const tenant = await fetchTenantCurrent();
  const state = await loadPlans(tenant.slug);

  return (
    <>
      <SiteHeader />
      <main id="contenido" tabIndex={-1} className={styles.page}>
        <section className={styles.hero}>
          <StageArt seed="membresia-black" fade={false} className={styles.heroArt} />
          <span className={styles.heroShade} />
          <div className={styles.heroCopy}>
            <h1 className={styles.heroTitle}>Membresía Black</h1>
          </div>
        </section>

        {state.kind === 'error' ? (
          <div className={purchase.error} role="alert">
            <span>{state.message}</span>
          </div>
        ) : state.plans.length === 0 ? (
          <div className={styles.emptyPlans}>
            <p className={styles.emptyTitle}>Por ahora no hay planes a la venta</p>
            <ul className={styles.emptyPerks}>
              <li>Preventa antes que el público general</li>
              <li>Beneficios en eventos seleccionados</li>
              <li>Tus boletos y tu membresía en la misma cuenta</li>
            </ul>
            <Link href="/" className={styles.emptyAction}>
              Ver la cartelera
            </Link>
          </div>
        ) : (
          <PlanesClient plans={state.plans} />
        )}
      </main>
    </>
  );
}
