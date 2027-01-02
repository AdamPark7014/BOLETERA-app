import Link from 'next/link';
import { TicketState } from '@boletera/ui';
import { comun as c } from '@/components/inicio/Campo';
import { Icono } from '@/components/inicio/Icono';
import { Marco } from '@/components/inicio/Marco';
import { TarjetaMembresia } from '@/components/inicio/TarjetaMembresia';
import { IconoModulo } from '@/components/tienda/IconoModulo';
import { API_BASE as API, getTenantHostHeaders } from '@/lib/api';
import { fetchTenantCurrent } from '@/lib/tenant';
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

const SIN_PLANES = [
  {
    icono: 'ticket',
    titulo: 'Preventa',
    texto: 'Compra antes que el público general.',
  },
  {
    icono: 'crown-fill',
    titulo: 'Beneficios',
    texto: 'Ventajas en los eventos seleccionados.',
  },
  {
    icono: 'user-circle',
    titulo: 'Todo en una cuenta',
    texto: 'Tus boletos y tu membresía juntos.',
  },
] as const;

export default async function MembresiasPage() {
  const tenant = await fetchTenantCurrent();
  const state = await loadPlans(tenant.slug);
  const sinPlanes = state.kind === 'ok' && state.plans.length === 0;

  return (
    <Marco>
      <div className={styles.px}>
        <div className={styles.wrap}>
          <section className={`${styles.mh} ${sinPlanes ? styles.vacH : ''}`} aria-labelledby="mh">
            <div>
              <h1 id="mh">Membresía Black</h1>
              {!sinPlanes ? (
                <>
                  <p className={styles.mhL}>Preventa, accesos y beneficios en cada evento.</p>
                  <p className={styles.mhM}>
                    <Icono nombre="credit-card" tam={18} />
                    Tarjeta · SPEI · OXXO
                  </p>
                </>
              ) : null}
            </div>
            <TarjetaMembresia nombrePlan="Membresía Black" />
          </section>

          {state.kind === 'error' ? (
            <div className={styles.aviso} role="alert">
              {state.message}
            </div>
          ) : sinPlanes ? (
            <section className={styles.emp} aria-labelledby="sin-planes">
              <TicketState
                icon={<IconoModulo id="tarjeta" tam={96} />}
                title="Por ahora no hay planes a la venta"
                body="Cuando se abra uno lo verás aquí."
                action={
                  <div className={styles.empA}>
                    <Link href="/" className={`${c.btn} ${c.line}`}>
                      Ver la cartelera
                    </Link>
                    <Link href="/abonos" className={`${c.btn} ${c.line}`}>
                      Ver abonos de temporada
                    </Link>
                  </div>
                }
              />
              <h2 id="sin-planes" className={styles.sh}>
                Lo que trae la membresía
              </h2>
              <ul className={`${styles.bfs} ${styles.empP}`}>
                {SIN_PLANES.map((p) => (
                  <li key={p.titulo}>
                    <i className={styles.ib}>
                      <Icono nombre={p.icono} tam={24} />
                    </i>
                    <div>
                      <b>{p.titulo}</b>
                      <span>{p.texto}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : (
            <PlanesClient plans={state.plans} />
          )}
        </div>
      </div>
    </Marco>
  );
}
