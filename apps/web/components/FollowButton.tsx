'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { API_BASE as API } from '@/lib/api';
import { leerMensaje } from '@/lib/api-message';
import { authHeaders, clearSession, getToken } from '@/lib/auth';
import styles from './FollowButton.module.scss';

/**
 * «Seguir» un recinto o un artista (Ticketmaster, DICE y Eventbrite lo traen; el API ya lo tenía en
 * `me/follows` pero la web no tenía botón). Sin sesión lleva a entrar y regresa a esta misma página.
 */
export function FollowButton({
  kind,
  targetId,
  name,
  clase,
  icono,
}: {
  kind: 'VENUE' | 'ARTIST';
  targetId: string;
  name: string;
  /** La tienda nueva trae su propio botón (con ícono); sin esto, el de siempre. */
  clase?: string;
  icono?: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [following, setFollowing] = useState(false);
  const [followers, setFollowers] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const url = `${API}/me/follows/${kind}/${encodeURIComponent(targetId)}`;

  useEffect(() => {
    if (!getToken()) return;
    const controller = new AbortController();
    fetch(url, { headers: authHeaders(), cache: 'no-store', signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((s: { following?: boolean; followers?: number } | null) => {
        if (!s) return;
        setFollowing(Boolean(s.following));
        if (typeof s.followers === 'number') setFollowers(s.followers);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [url]);

  async function toggle() {
    if (!getToken()) {
      router.push(`/login?next=${encodeURIComponent(pathname)}`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, {
        method: following ? 'DELETE' : 'POST',
        headers: authHeaders(),
      });
      if (res.status === 401) {
        clearSession();
        router.push(`/login?next=${encodeURIComponent(pathname)}`);
        return;
      }
      if (!res.ok) {
        setError(await leerMensaje(res, 'No pudimos guardarlo. Inténtalo de nuevo.'));
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        following?: boolean;
        followers?: number;
      };
      setFollowing(data.following ?? !following);
      if (typeof data.followers === 'number') setFollowers(data.followers);
    } catch {
      setError('No pudimos conectarnos. Revisa tu conexión e inténtalo otra vez.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={clase ? undefined : styles.wrap}>
      <button
        type="button"
        className={clase ?? (following ? `${styles.btn} ${styles.on}` : styles.btn)}
        aria-pressed={following}
        aria-label={following ? `Dejar de seguir a ${name}` : `Seguir a ${name}`}
        onClick={() => void toggle()}
        disabled={busy}
      >
        {icono}
        {following ? 'Siguiendo' : 'Seguir'}
      </button>
      {followers ? (
        <span className={styles.count}>
          {followers.toLocaleString('es-MX')} {followers === 1 ? 'seguidor' : 'seguidores'}
        </span>
      ) : null}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
