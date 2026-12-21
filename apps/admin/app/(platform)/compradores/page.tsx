'use client';

import { Suspense, useDeferredValue, useEffect, useState } from 'react';
import { Field, TicketButton, TicketState, formatDayMonth } from '@boletera/ui';
import { adminDownload } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import {
  listPastBuyers,
  mailingSummary,
  type MailingSummary,
  type PastBuyersPage,
} from '@/lib/sales-history';
import { actionMessage } from '@/lib/user-message';
import { AnonymousView, ApiErrorView, NoOrgView, useSession } from '../events/_shared/api-state';
import { AdminFrame } from '../events/_ticket/AdminFrame';
import { NoAccess } from '../events/_ticket/NoAccess';
import styles from '../events/_ticket/frame.module.scss';
import own from './compradores.module.scss';

export default function CompradoresPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <Buyers />
      </AdminFrame>
    </Suspense>
  );
}

const count = (n: number) => n.toLocaleString('es-MX');

function Buyers() {
  const session = useSession();
  const { token } = session;
  const canSee = hasCapability(session.role, 'org.manage');
  const [query, setQuery] = useState('');
  const q = useDeferredValue(query.trim());
  const [page, setPage] = useState(1);
  const [data, setData] = useState<PastBuyersPage | null>(null);
  const [mailing, setMailing] = useState<MailingSummary | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [nonce, setNonce] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  useEffect(() => {
    if (!token || !canSee) return;
    let alive = true;
    setLoading(true);
    const timer = setTimeout(
      () => {
        listPastBuyers(token, q, page)
          .then((next) => {
            if (!alive) return;
            setData(next);
            setError(null);
          })
          .catch((cause: unknown) => alive && setError(cause))
          .finally(() => alive && setLoading(false));
      },
      q ? 250 : 0
    );
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [token, canSee, q, page, nonce]);

  useEffect(() => {
    if (!token || !canSee) return;
    let alive = true;
    mailingSummary(token)
      .then((next) => alive && setMailing(next))
      .catch((cause: unknown) => alive && setError(cause));
    return () => {
      alive = false;
    };
  }, [token, canSee, nonce]);

  if (session.status === 'anonymous') return <AnonymousView />;
  if (session.status === 'no-org') return <NoOrgView />;
  if (session.status !== 'loading' && !canSee) {
    return (
      <section>
        <header className={styles.sectionHead}>
          <h1 className={styles.sectionTitle}>Compradores</h1>
          <NoAccess />
        </header>
      </section>
    );
  }
  if (error) {
    return (
      <ApiErrorView
        error={error}
        context="abrir los compradores"
        onRetry={() => setNonce((current) => current + 1)}
      />
    );
  }

  async function download() {
    if (!token || downloading) return;
    setDownloading(true);
    setDownloadError(null);
    try {
      await adminDownload('/sales-history/mailing.csv', token, 'correos-black-ticket.csv');
    } catch (cause) {
      setDownloadError(actionMessage(cause, 'No se pudo descargar la lista.'));
    } finally {
      setDownloading(false);
    }
  }

  return (
    <section className={styles.page}>
      <header className={styles.sectionHead}>
        <h1 className={styles.sectionTitle}>Compradores</h1>
        <p className={styles.quiet}>
          Historial de compradores del sistema anterior. Los compradores de ahora están en Órdenes y
          Clientes.
        </p>
      </header>

      <div className={own.mailing}>
        <div>
          <h2 className={styles.panelTitle}>Lista de correo</h2>
          <p className={own.meta}>
            {mailing
              ? `${count(mailing.active)} correos sin repetir · ${count(mailing.optedOut)} no quieren publicidad`
              : 'Contando correos…'}
          </p>
        </div>
        <TicketButton
          variant="secondary"
          disabled={downloading || !mailing?.active}
          onClick={() => void download()}
        >
          {downloading ? 'Descargando…' : 'Descargar correos'}
        </TicketButton>
        {downloadError ? (
          <p className={styles.danger} role="alert">
            {downloadError}
          </p>
        ) : null}
      </div>

      <div className={own.search}>
        <Field
          id="buscar-comprador"
          label="Buscar"
          placeholder="Nombre, correo o teléfono"
          type="search"
          autoComplete="off"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setPage(1);
          }}
        />
      </div>

      {!data ? (
        <div className={styles.stack} aria-busy="true" aria-label="Cargando compradores">
          <div className={styles.skeleton} style={{ height: 320 }} />
        </div>
      ) : data.total === 0 ? (
        <TicketState
          kind="empty"
          title={q ? 'Nadie coincide con esa búsqueda' : 'Todavía no hay compradores guardados'}
          body={
            q
              ? 'Prueba con otro nombre, correo o teléfono.'
              : 'Aquí aparecen los compradores que se importan del sistema anterior.'
          }
        />
      ) : (
        <>
          <p className={own.meta} role="status">
            {count(data.total)} {data.total === 1 ? 'comprador' : 'compradores'}
          </p>
          <ul className={own.list} aria-busy={loading}>
            {data.rows.map((buyer) => {
              const name = [buyer.firstName, buyer.lastName].filter(Boolean).join(' ');
              return (
                <li key={buyer.id} className={own.row}>
                  <span className={own.name}>{name || 'Sin nombre'}</span>
                  <span>{buyer.email ?? 'Sin correo'}</span>
                  <span>{buyer.phone ?? 'Sin teléfono'}</span>
                  <span className={own.since}>
                    {buyer.registeredAt
                      ? `Desde ${formatDayMonth(buyer.registeredAt)} ${buyer.registeredAt.slice(0, 4)}`
                      : ''}
                  </span>
                </li>
              );
            })}
          </ul>
          {data.pages > 1 ? (
            <nav className={own.pages} aria-label="Páginas de compradores">
              <TicketButton
                variant="secondary"
                disabled={page <= 1 || loading}
                onClick={() => setPage(page - 1)}
              >
                Anterior
              </TicketButton>
              <span className={own.meta}>
                {count(data.page)} de {count(data.pages)}
              </span>
              <TicketButton
                variant="secondary"
                disabled={page >= data.pages || loading}
                onClick={() => setPage(page + 1)}
              >
                Siguiente
              </TicketButton>
            </nav>
          ) : null}
        </>
      )}
    </section>
  );
}
