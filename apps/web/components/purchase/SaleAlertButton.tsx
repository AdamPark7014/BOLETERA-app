'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { API_BASE } from '@/lib/api';
import { authHeaders, getToken } from '@/lib/auth';
import styles from './SaleAlertButton.module.scss';

type State = 'idle' | 'busy' | 'on';

/**
 * «Avísame cuando abra la venta» (API: /me/sale-alerts). Pide cuenta porque el aviso se guarda por persona;
 * sin sesión lleva a entrar y regresa a esta misma ficha.
 */
export function SaleAlertButton({ eventId }: { eventId: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useState<State>('idle');
  const [message, setMessage] = useState('');

  // Con sesión, ver si ya había pedido el aviso (la lista es la misma que ve en Cuenta).
  useEffect(() => {
    if (!getToken()) return;
    const controller = new AbortController();
    fetch(`${API_BASE}/me/sale-alerts`, { headers: authHeaders(), signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { items?: { eventId: string }[] } | null) => {
        if (data?.items?.some((item) => item.eventId === eventId)) setState('on');
      })
      .catch(() => {});
    return () => controller.abort();
  }, [eventId]);

  async function request(method: 'POST' | 'DELETE') {
    if (!getToken()) {
      router.push(`/login?next=${encodeURIComponent(pathname || '/')}`);
      return;
    }
    setState('busy');
    setMessage('');
    try {
      const res = await fetch(`${API_BASE}/me/sale-alerts/${encodeURIComponent(eventId)}`, {
        method,
        headers: authHeaders(),
      });
      if (res.status === 401) {
        router.push(`/login?next=${encodeURIComponent(pathname || '/')}`);
        return;
      }
      if (!res.ok) throw new Error('fallo');
      const body = (await res.json().catch(() => ({}))) as { saleOpen?: boolean };
      if (method === 'POST' && body.saleOpen) {
        // La venta abrió mientras tanto: la página ya puede vender.
        router.refresh();
        setState('idle');
        return;
      }
      setState(method === 'POST' ? 'on' : 'idle');
    } catch {
      setState(method === 'POST' ? 'idle' : 'on');
      setMessage('No pudimos guardar tu aviso. Revisa tu conexión e inténtalo de nuevo.');
    }
  }

  // El correo del aviso está apagado y no hay push (SPEC-DELTA): no se promete hasta que exista de verdad.
  if (process.env.NEXT_PUBLIC_AVISOS_DE_VENTA !== 'true') return null;

  if (state === 'on') {
    return (
      <div className={styles.done} role="status">
        <strong>Listo, te avisaremos cuando abra la venta.</strong>
        <button type="button" className={styles.link} onClick={() => void request('DELETE')}>
          Quitar aviso
        </button>
      </div>
    );
  }

  return (
    <div className={styles.wrap}>
      <button
        type="button"
        className={styles.button}
        disabled={state === 'busy'}
        onClick={() => void request('POST')}
      >
        {state === 'busy' ? 'Guardando…' : 'Avísame cuando abra la venta'}
      </button>
      {message ? (
        <p className={styles.error} role="alert">
          {message}
        </p>
      ) : null}
    </div>
  );
}
