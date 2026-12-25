import Link from 'next/link';
import { LogoTienda } from '@/components/tienda/EncabezadoTienda';
import tienda from '@/components/tienda/tienda6.module.scss';
import s from './grande.module.scss';

type Enlace = { href: string; texto: string };

function Columna({ titulo, enlaces }: { titulo: string; enlaces: Enlace[] }) {
  if (enlaces.length === 0) return null;
  return (
    <nav aria-label={titulo}>
      <h2>{titulo}</h2>
      <ul>
        {enlaces.map((e) => (
          <li key={e.href}>
            <Link href={e.href}>{e.texto}</Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Pie grande: solo enlaces a páginas que existen y a lo que hay en cartelera. */
export function PieGrande({
  categorias,
  ciudades,
  recintos,
}: {
  categorias: Enlace[];
  ciudades: Enlace[];
  recintos: Enlace[];
}) {
  return (
    <footer className={s.pie}>
      <div className={`${tienda.w} ${s.pieIn}`}>
        <div className={s.pieMarca}>
          <LogoTienda />
          <p>Boletos oficiales con precio final desde el principio.</p>
        </div>
        <Columna titulo="Categorías" enlaces={categorias} />
        <Columna titulo="Ciudades" enlaces={ciudades} />
        <Columna titulo="Recintos" enlaces={recintos} />
        <Columna
          titulo="Tu cuenta"
          enlaces={[
            { href: '/cuenta', texto: 'Mis boletos' },
            { href: '/puntos-de-venta', texto: 'Puntos de venta' },
            { href: '/resale', texto: 'Reventa oficial' },
            { href: '/ayuda', texto: 'Ayuda' },
          ]}
        />
      </div>
      <div className={`${tienda.w} ${s.pieFin}`}>
        <span>© {new Date().getFullYear()} Black Ticket</span>
        <Link href="/terminos">Términos</Link>
        <Link href="/privacidad">Privacidad</Link>
      </div>
    </footer>
  );
}
