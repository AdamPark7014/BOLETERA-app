'use client';

/**
 * Pagó y no recibió: si el servidor puede entregarle sus boletos (`GET admin/orders/:id/entrega`), «Entregar boletos»
 * es el botón principal y «Ver venta» el segundo. Sin la ruta (API anterior), sin permiso (la API contesta 403) o si
 * solo queda reembolsar, se ven los botones de siempre, con el porqué; si fue porque su lugar ya se vendió, «Reembolsar»
 * pasa a ser el principal. No cobra: el cobro ya está hecho.
 */
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminApi, ApiError } from '@/lib/api';

type Revision = {
  puedeEntregar: boolean;
  aviso: string | null;
  /** Por qué ya no se pueden entregar. */
  motivo?: string | null;
  lugares?: { libre: boolean }[];
};

const pideConfirmar = (e: unknown): e is ApiError =>
  e instanceof ApiError && (e.body as { code?: string } | null)?.code === 'CONFIRMAR';

export function BotonesEntrega({
  token,
  ordenId,
  ver,
  reembolsar,
  children,
}: {
  token: string | null;
  ordenId: string;
  /** A dónde lleva «Ver venta». */
  ver: string;
  /** A dónde lleva «Reembolsar»; sin permiso para devolver, no llega. */
  reembolsar?: string;
  /** Los botones de siempre. */
  children: ReactNode;
}) {
  const cliente = useQueryClient();
  const ruta = `/admin/orders/${ordenId}/entrega`;
  const revision = useQuery({
    queryKey: ['sistema', 'entrega', ordenId],
    queryFn: () => adminApi<Revision>(ruta, token as string, { silent: true }),
    enabled: Boolean(token),
    retry: false,
  });
  const [aviso, setAviso] = useState<string | null>(null);
  const entregar = useMutation({
    mutationFn: (confirmado: boolean) =>
      adminApi<unknown>(ruta, token as string, {
        method: 'POST',
        body: JSON.stringify({ confirmado }),
      }),
    onSuccess: () => {
      setAviso(null);
      void cliente.invalidateQueries();
    },
    onError: (e) => {
      setAviso(pideConfirmar(e) ? e.message : null);
      // Si mientras tanto dejó de poderse (el lugar se vendió), la tarjeta vuelve a preguntar.
      if (!pideConfirmar(e)) void revision.refetch();
    },
  });
  const motivo = revision.data?.puedeEntregar ? null : (revision.data?.motivo ?? null);
  // Su lugar ya es de alguien más: lo único que lo resuelve es devolverle el dinero.
  const soloDevolver = Boolean(
    motivo && reembolsar && revision.data?.lugares?.some((l) => !l.libre)
  );
  const salida = soloDevolver ? (
    <div className="botones">
      <Link href={reembolsar!} className="btn pri">
        Reembolsar
      </Link>
      <Link href={ver} className="btn">
        Ver venta
      </Link>
    </div>
  ) : (
    children
  );
  if (!revision.data?.puedeEntregar && !entregar.isError) {
    return (
      <>
        {motivo ? <p className="sub">{motivo}</p> : null}
        {salida}
      </>
    );
  }

  const error = entregar.error && !pideConfirmar(entregar.error) ? entregar.error.message : null;
  return (
    <>
      {aviso ? (
        <p className="aviso" role="alert">
          <span>
            <b>{aviso}</b>
          </span>
        </p>
      ) : null}
      {error ? (
        <p className="aviso mal" role="alert">
          <span>
            <b>No se entregaron</b>
            <span>{error}</span>
          </span>
        </p>
      ) : null}
      {revision.data?.puedeEntregar ? (
        <div className="botones">
          <button
            type="button"
            className="btn pri"
            disabled={entregar.isPending}
            onClick={() => entregar.mutate(Boolean(aviso))}
          >
            {entregar.isPending ? 'Entregando…' : aviso ? 'Sí, entregar' : 'Entregar boletos'}
          </button>
          <Link href={ver} className="btn">
            Ver venta
          </Link>
        </div>
      ) : (
        salida
      )}
    </>
  );
}
