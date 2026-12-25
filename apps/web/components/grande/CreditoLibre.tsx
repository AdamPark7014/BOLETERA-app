import type { CreditoLibre as Datos } from '@/lib/tienda/credito';

const fuera = { target: '_blank', rel: 'noreferrer noopener' } as const;

/** «Autor · CC BY-SA 4.0 · original · recortada», con sus tres enlaces. */
export function CreditoLibre({ c }: { c: Datos }) {
  return (
    <>
      <a href={c.url} {...fuera}>
        {c.autor}
      </a>{' '}
      ·{' '}
      <a href={c.licenciaUrl} {...fuera}>
        {c.licencia}
      </a>{' '}
      ·{' '}
      <a href={c.url} {...fuera}>
        original
      </a>{' '}
      · recortada
    </>
  );
}
