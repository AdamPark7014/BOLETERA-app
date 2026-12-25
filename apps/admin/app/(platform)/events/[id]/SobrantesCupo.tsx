'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useEffect } from 'react';
import { CUPO_CAMBIO } from '@/lib/confirma-cupo';
import { http } from '@/lib/http';
import s from './sobrantes-cupo.module.scss';

type Sobrante = { offerId: string; zona: string; cupo: number; sobran: number };

const lugares = (n: number) => (n === 1 ? '1 lugar' : `${n} lugares`);

/** Se queda en las pantallas del evento mientras haya generales fuera de venta porque sobran por el cupo del plano. */
export function SobrantesCupo() {
  const { id } = useParams<{ id: string }>();
  const client = useQueryClient();
  const clave = ['events', 'sobrantes-cupo', id];
  const { data, refetch } = useQuery({
    queryKey: clave,
    queryFn: ({ signal }) => http<Sobrante[]>(`/events/${id}/sobrantes-cupo`, { signal }),
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  const quitar = useMutation({
    mutationFn: (esperados: number) =>
      http<{ quitados: number }>(`/events/${id}/sobrantes-cupo/quitar`, {
        method: 'POST',
        body: { esperados },
      }),
    onSettled: () => client.invalidateQueries({ queryKey: clave }),
  });

  useEffect(() => {
    const alCambiar = () => void refetch();
    window.addEventListener(CUPO_CAMBIO, alCambiar);
    return () => window.removeEventListener(CUPO_CAMBIO, alCambiar);
  }, [refetch]);

  if (!data?.length) return null;
  const total = data.reduce((n, z) => n + z.sobran, 0);

  async function confirmar() {
    // La cifra que se confirma es la de ahora; si cambia antes de borrar, el API no borra nada.
    const { data: ahora } = await refetch();
    const n = (ahora ?? []).reduce((suma, z) => suma + z.sobran, 0);
    if (!n) return;
    const pregunta = `Se quitan ${lugares(n)} para siempre. No se puede deshacer: subir el cupo ya no los devuelve. ¿Quitarlos?`;
    if (window.confirm(pregunta)) quitar.mutate(n);
  }

  return (
    <aside className={s.aviso} role="status">
      <div className={s.texto}>
        <strong>Sobran {lugares(total)} por el cupo del plano</strong>
        <span>
          {data.map((z) => `${z.zona}: ${z.sobran} (cupo ${z.cupo})`).join(' · ')}. No se venden en
          web, caja ni apps. Si subes el cupo, vuelven.
        </span>
        {quitar.data && quitar.data.quitados < (quitar.variables ?? 0) ? (
          <span>Los que ya tienen lecturas o traspasos se quedan fuera de venta.</span>
        ) : null}
        {quitar.isError ? <span role="alert">{quitar.error.message}</span> : null}
      </div>
      <button type="button" className={s.boton} onClick={() => void confirmar()} disabled={quitar.isPending}>
        {quitar.isPending ? 'Quitando…' : `Quitar ${lugares(total)} (no se puede deshacer)`}
      </button>
    </aside>
  );
}
