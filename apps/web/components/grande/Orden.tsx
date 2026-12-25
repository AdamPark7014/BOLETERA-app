'use client';

import { useRouter } from 'next/navigation';
import { hrefCon, ORDEN, type Filtros } from '@/lib/tienda/busqueda';

export function Orden({
  filtros,
  actual,
  opciones,
}: {
  filtros: Filtros;
  actual: string;
  opciones: string[];
}) {
  const router = useRouter();
  return (
    <label className="l-orden">
      <span>Ordenar</span>
      <select
        value={actual}
        onChange={(e) => router.push(hrefCon(filtros, { sort: e.target.value }), { scroll: false })}
      >
        {opciones
          .filter((o) => ORDEN[o])
          .map((o) => (
            <option key={o} value={o}>
              {ORDEN[o]}
            </option>
          ))}
      </select>
    </label>
  );
}
