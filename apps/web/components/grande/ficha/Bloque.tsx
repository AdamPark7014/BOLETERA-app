import type { ReactNode } from 'react';
import t from '@/components/tienda/tienda.module.scss';
import { clasesFicha as g } from '@/lib/tienda/hojas-grande';

/** Sección de la ficha «en grande»: ancla para las pestañas, título y una línea opcional. */
export function Bloque({
  id,
  titulo,
  sub,
  children,
}: {
  id: string;
  titulo: string;
  sub?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className={`${t.envoltura} ${g.bloque}`} aria-labelledby={`${id}-t`}>
      <header className={g.cab}>
        <h2 id={`${id}-t`} className={g.titulo}>
          {titulo}
        </h2>
        {sub ? <p className={g.sub}>{sub}</p> : null}
      </header>
      {/* En su propio contenedor: si React manda el contenido aparte (respuesta grande), no queda junto a un hermano. */}
      <div>{children}</div>
    </section>
  );
}
