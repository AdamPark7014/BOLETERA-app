'use client';

/**
 * Reventa, abonos y membresías que se cobraron y no se pudieron entregar. No son órdenes, así que no salen en Ventas:
 * aquí se ven y se cierran cuando la persona ya devolvió el dinero en el portal del banco (el sistema no mueve dinero).
 */

import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Field, TicketButton } from '@boletera/ui';
import { ApiError, adminApi } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import styles from '../../events/_ticket/frame.module.scss';
import { formatCount, formatWhen } from '../../events/_ticket/read';
import bt from '../_bt/bt.module.scss';
import { formatMoney } from '../_ui/format';

type Cobro = {
  tipo: 'reventa' | 'abono' | 'membresia';
  id: string;
  folio: string;
  concepto: string;
  comprador: string;
  correo: string;
  monto: number;
  moneda: string;
  referencia: string | null;
  motivo: string | null;
  desde: string;
};

const TIPO: Record<Cobro['tipo'], string> = {
  reventa: 'Reventa',
  abono: 'Abono',
  membresia: 'Membresía',
};

export function CobrosExternos({
  token,
  role,
  organizationId,
}: {
  token: string;
  role: string | null | undefined;
  organizationId: string | null | undefined;
}) {
  const cliente = useQueryClient();
  const clave = ['cobros-por-devolver', organizationId];
  const cobros = useQuery({
    queryKey: clave,
    queryFn: async () => {
      const [filas, lista] = await Promise.all([
        adminApi<Cobro[]>('/admin/cobros-por-devolver', token),
        // La misma cuenta que «Hoy» y Ventas, y la misma lista que abre el botón.
        adminApi<{ total?: number }>('/admin/orders?status=PENDING_REFUND&limit=1', token),
      ]);
      return { filas, ordenes: lista.total ?? 0 };
    },
  });
  const [abierto, setAbierto] = useState<string | null>(null);
  const [referencia, setReferencia] = useState('');
  const [falta, setFalta] = useState(false);
  const [cerrando, setCerrando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const abrir = (id: string) => {
    if (cerrando) return;
    setAbierto(abierto === id ? null : id);
    setReferencia('');
    setFalta(false);
    setError(null);
  };

  async function cerrar(c: Cobro) {
    if (cerrando) return;
    const reference = referencia.trim();
    if (!reference) {
      setFalta(true);
      return;
    }
    setCerrando(true);
    setError(null);
    setAviso(null);
    try {
      await adminApi(
        `/admin/cobros-por-devolver/${c.tipo}/${encodeURIComponent(c.id)}/devuelto`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({ reference }),
        }
      );
      setAviso(`Devolución registrada: ${c.folio}, ${formatMoney(c.monto, c.moneda)}.`);
      setAbierto(null);
      setReferencia('');
    } catch (e) {
      setError(e instanceof ApiError ? e.userMessage : 'No se registró. Revisa la conexión.');
    } finally {
      setCerrando(false);
      // También si falló: otra persona pudo cerrarlo antes.
      await cliente.invalidateQueries({ queryKey: clave });
    }
  }

  if (cobros.isPending) {
    return (
      <p className={styles.quiet} aria-busy="true">
        Cargando reventa, abonos y membresías.
      </p>
    );
  }
  if (cobros.isError) {
    return (
      <div className={bt.fallo} role="alert">
        <p>No cargaron los cobros de reventa, abonos y membresías.</p>
        <TicketButton variant="secondary" onClick={() => void cobros.refetch()}>
          Reintentar
        </TicketButton>
      </div>
    );
  }

  const { filas, ordenes } = cobros.data;
  if (!filas.length && !ordenes && !aviso) return null;
  const puedeCerrar = hasCapability(role, 'orders.refund');

  return (
    <div className={bt.block}>
      <h2 className={styles.rowTitle}>Cobrado sin entregar</h2>
      {ordenes > 0 ? (
        <Link href="/orders?estado=PENDING_REFUND" className={bt.renglonLiga}>
          <span>
            <b>
              {ordenes === 1
                ? '1 compra cobrada sin boletos'
                : `${formatCount(ordenes)} compras cobradas sin boletos`}
            </b>
            <span>Entrega los boletos o devuelve el dinero.</span>
          </span>
          <span>Ver</span>
        </Link>
      ) : null}
      {filas.map((c) => {
        const open = abierto === c.id;
        return (
          <div key={c.id} className={bt.caso}>
            <button
              type="button"
              className={bt.casoBoton}
              aria-expanded={open}
              onClick={() => abrir(c.id)}
            >
              <span className={bt.casoTexto}>
                <b>{c.concepto}</b>
                <span>
                  {TIPO[c.tipo] ?? 'Cobro'} · {c.folio}
                </span>
              </span>
              <span className={bt.casoCifra}>
                <b>{formatMoney(c.monto, c.moneda)}</b>
              </span>
            </button>
            {open ? (
              <div className={bt.casoDetalle}>
                <div>
                  <Dato rotulo="Comprador">
                    {[c.comprador || 'Sin nombre', c.correo].filter(Boolean).join(' · ')}
                  </Dato>
                  <Dato rotulo="Referencia del cobro">{c.referencia ?? 'Sin referencia'}</Dato>
                  {c.motivo ? <Dato rotulo="Por qué">{c.motivo}</Dato> : null}
                  <Dato rotulo="Espera desde">{formatWhen(c.desde)}</Dato>
                </div>
                {puedeCerrar ? (
                  <>
                    <p className={styles.quiet}>
                      Primero devuelve el dinero en el portal del banco. Aquí solo queda registrado.
                    </p>
                    <Field
                      label="Referencia de la devolución"
                      hint="La que da el banco al devolver."
                      error={falta ? 'Escribe la referencia que dio el banco.' : undefined}
                      maxLength={120}
                      value={referencia}
                      onChange={(e) => {
                        setReferencia(e.target.value);
                        setFalta(false);
                      }}
                    />
                    <div className={bt.actions}>
                      <TicketButton disabled={cerrando} onClick={() => void cerrar(c)}>
                        {cerrando ? 'Registrando' : 'Ya lo devolví'}
                      </TicketButton>
                    </div>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
      {error ? (
        <p className={styles.danger} role="alert">
          {error}
        </p>
      ) : null}
      <p className={styles.quiet} aria-live="polite">
        {aviso}
      </p>
    </div>
  );
}

function Dato({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className={bt.pair}>
      <p className={bt.pairLabel}>{rotulo}</p>
      <p className={bt.pairValue}>{children}</p>
    </div>
  );
}
