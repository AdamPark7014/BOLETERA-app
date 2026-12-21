import type { Metadata } from 'next';
import Link from 'next/link';
import { comun as c } from '@/components/inicio/Campo';
import { Marco } from '@/components/inicio/Marco';
import { PantallaEstado } from '@/components/inicio/PantallaEstado';

export const metadata: Metadata = {
  title: 'Página no encontrada | Black Ticket',
  robots: { index: false },
};

export default function NotFound() {
  return (
    <Marco sinPie transparente>
      <PantallaEstado
        kicker="Error 404"
        titulo="No encontramos esta página"
        texto="La dirección no existe o el evento ya terminó. Busca lo que quieras ver desde la cartelera."
        acciones={
          <Link href="/" className={`${c.btn} ${c.btnChamp} ${c.lg}`}>
            Ir a la cartelera
          </Link>
        }
      />
    </Marco>
  );
}
