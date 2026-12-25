import Link from 'next/link';
import type { Pregunta } from '@/lib/tienda/ficha-grande';
import { Bloque } from './Bloque';
import { clasesFicha as g } from '@/lib/tienda/hojas-grande';

export function Preguntas({ lista }: { lista: Pregunta[] }) {
  return (
    <Bloque id="preguntas" titulo="Preguntas frecuentes">
      <div className={g.preguntas}>
        {lista.map((q) => (
          <details key={q.p} name="ficha">
            <summary>{q.p}</summary>
            <p>{q.r}</p>
          </details>
        ))}
      </div>
      <Link href="/ayuda" className={g.ver}>
        Más en Ayuda
      </Link>
    </Bloque>
  );
}
