import Link from 'next/link';
import { categoryLabel } from '@/lib/event-display';
import g from './ficha-grande.module.scss';

/** Inicio / categoría / género: dónde está parado quien llegó de un enlace. */
export function Ruta({ category, genre }: { category?: string | null; genre?: string | null }) {
  return (
    <nav className={g.ruta} aria-label="Ruta">
      <ol>
        <li>
          <Link href="/">Inicio</Link>
        </li>
        {category ? (
          <li>
            <Link href={`/categoria/${encodeURIComponent(category)}`}>
              {categoryLabel(category)}
            </Link>
          </li>
        ) : null}
        {genre ? <li aria-current="page">{genre}</li> : null}
      </ol>
    </nav>
  );
}
