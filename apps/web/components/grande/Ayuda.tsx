import Link from 'next/link';
import tienda from '@/components/tienda/tienda6.module.scss';
import s from './grande.module.scss';

// Solo lo que la tienda ya hace (ver `/ayuda` y la política de reembolsos). Nada de promesas nuevas.
const COMPRA = [
  {
    icono: 'boletos',
    titulo: 'Precio final',
    texto: 'El precio que ves ya trae cargo por servicio e IVA.',
  },
  {
    icono: 'como_llegar',
    titulo: 'Ve tu lugar',
    texto: 'Escoge zona y asiento en el plano; los recintos con vista 3D te enseñan el escenario.',
  },
  {
    icono: 'calendario',
    titulo: 'Boleto en tu teléfono',
    texto: 'Muestra el código QR en el celular o impreso desde el PDF.',
  },
] as const;

const PREGUNTAS = [
  {
    p: '¿Cómo pago?',
    r: 'Con Banorte: tarjeta, SPEI u OXXO, según lo que habilite cada evento.',
  },
  {
    p: '¿Me apartan los lugares mientras pago?',
    r: 'Sí, unos minutos. Si se agota el tiempo vuelven a quedar libres y hay que elegirlos otra vez.',
  },
  {
    p: '¿Y si se cancela o cambia la fecha?',
    r: 'Si se cancela, se devuelve el 100 % por el mismo medio de pago. Si se reprograma, tu boleto sigue valiendo y puedes pedir la devolución dentro del plazo publicado.',
  },
  {
    p: '¿Qué hago si hay mala señal en la puerta?',
    r: 'Abre tus boletos antes de llegar. Cada código sirve una sola vez.',
  },
];

/** «Compra con calma»: tres promesas que ya se cumplen y las preguntas de siempre. */
export function CompraConCalma() {
  return (
    <section id="ayuda-compra" className={`${tienda.w} ${s.sec}`} aria-labelledby="ayuda-t">
      <header className={s.cab}>
        <h2 id="ayuda-t" className={`${tienda.d} ${s.titulo}`}>
          Compra con calma
        </h2>
        <Link href="/ayuda" className={s.ver}>
          Ir a Ayuda
        </Link>
      </header>
      <ul className={s.promesas}>
        {COMPRA.map((c) => (
          <li key={c.titulo}>
            <img
              className={tienda.icoClaro}
              src={`/tienda/ico-${c.icono}-claro.webp`}
              alt=""
              width={56}
              height={56}
              loading="lazy"
            />
            <img
              className={tienda.icoOscuro}
              src={`/tienda/ico-${c.icono}-oscuro.webp`}
              alt=""
              width={56}
              height={56}
              loading="lazy"
            />
            <h3>{c.titulo}</h3>
            <p>{c.texto}</p>
          </li>
        ))}
      </ul>
      <div className={s.preguntas}>
        {PREGUNTAS.map((q) => (
          <details key={q.p} name="compra">
            <summary>{q.p}</summary>
            <p>{q.r}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
