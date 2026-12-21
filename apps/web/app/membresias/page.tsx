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
          <section className={styles.emptyPlans} aria-labelledby="sin-planes">
            <div className={styles.emptyHead}>
              <h2 id="sin-planes" className={styles.emptyTitle}>
                Por ahora no hay planes a la venta
              </h2>
              <p className={styles.emptyLead}>
                Cuando se abra uno lo verás aquí. Esto es lo que trae la membresía.
              </p>
            </div>
            <ul className={styles.emptyPerks}>
              <li>
                <strong>Preventa</strong>
                <span>Compra antes que el público general.</span>
              </li>
              <li>
                <strong>Beneficios</strong>
                <span>Ventajas en los eventos seleccionados.</span>
              </li>
              <li>
                <strong>Todo en una cuenta</strong>
                <span>Tus boletos y tu membresía juntos.</span>
              </li>
            </ul>
            <div className={styles.emptyActions}>
              <Link href="/" className={styles.emptyAction}>
                Ver la cartelera
              </Link>
              <Link href="/abonos" className={styles.emptyGhost}>
                Ver abonos de temporada
              </Link>
            </div>
          </section>
        ) : (
          <PlanesClient plans={state.plans} />
        )}
      </main>
    </>
  );
}
