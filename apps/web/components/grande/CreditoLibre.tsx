import { licenciaEnCredito, type CreditoLibre as Datos } from '@/lib/tienda/credito';

const fuera = { target: '_blank', rel: 'noreferrer noopener' } as const;

/** El crédito corto que manda la API, con su licencia enlazada. */
export function CreditoTexto({ credito }: { credito: string }) {
  const l = licenciaEnCredito(credito);
  if (!l) return <>{credito}</>;
  return (
    <>
      {l.antes}
      <a href={l.url} {...fuera}>
        {l.licencia}
      </a>
      {l.despues}
    </>
  );
}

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
