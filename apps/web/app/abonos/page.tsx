import { Suspense } from 'react';
import { Marco } from '@/components/inicio/Marco';
import { API_BASE as API, getTenantHostHeaders } from '@/lib/api';
import { fetchTenantCurrent } from '@/lib/tenant';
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
  // El año de la temporada que dice el primer abono; sin él, el de su primera función, y si no, el año en curso.
  const anio =
    (state.kind === 'ok' ? /\d{4}/.exec(state.passes[0]?.seasonLabel ?? '')?.[0] : null) ??
    (state.kind === 'ok' ? state.passes[0]?.events[0]?.startsAt?.slice(0, 4) : null) ??
    String(new Date().getFullYear());

  return (
    <Marco>
      <div className={styles.px}>
        <div className={styles.wrap}>
          <section className={styles.mh} aria-labelledby="ah">
            <div>
              <p className={`${styles.kick} ${styles.gold}`}>Temporada</p>
              <h1 id="ah">Abonos de temporada</h1>
              <p className={styles.mhL}>Tu lugar en todas las funciones con un solo pago.</p>
            </div>
            <div className={styles.abSt} aria-hidden="true">
              {/* El boleto de atrás solo lleva «ABONO»: el de adelante lo tapa por abajo, y un año o un recinto a medio ver parecen un recorte. */}
              <div className={styles.abTk}>
                <span>ABONO</span>
                <i />
              </div>
              <div className={`${styles.abTk} ${styles.b}`}>
                <span>ABONO</span>
                <b>{anio}</b>
                <i />
                <em>{state.kind === 'ok' ? (state.passes[0]?.venue?.name ?? '') : ''}</em>
              </div>
            </div>
          </section>

          {state.kind === 'error' ? (
            <div className={styles.aviso} role="alert">
              {state.message}
            </div>
          ) : (
            <Suspense fallback={null}>
              <AbonosClient passes={state.passes} />
            </Suspense>
          )}
        </div>
      </div>
    </Marco>
  );
}
