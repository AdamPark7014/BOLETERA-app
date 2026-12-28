import type { Metadata } from 'next';
import Link from 'next/link';
import { comun as c } from '@/components/inicio/Campo';
import { Marco } from '@/components/inicio/Marco';
import { PantallaEstado } from '@/components/inicio/PantallaEstado';
import { tiendaGrande } from '@/lib/tienda/interruptor';

export const metadata: Metadata = {
  title: 'Página no encontrada | Black Ticket',
  robots: { index: false },
};

export default async function NotFound() {
  const grande = await tiendaGrande();
  return (
    <Marco sinPie transparente>
      <PantallaEstado
        kicker={grande ? undefined : 'Error 404'}
        dorado={grande}
        matiz={grande ? 38 : undefined}
        titulo="No encontramos esta página"
        texto="La dirección no existe o el evento ya terminó. Busca lo que quieras ver desde la cartelera."
        acciones={
          grande ? (
            <div className="btg btg-suelto">
              <Link href="/" className="btn btn-oro btn-gr">
                Ir a la cartelera
              </Link>
              <Link href="/buscar" className="btn btn-vidrio btn-gr">
                Buscar un evento
              </Link>
            </div>
          ) : (
            <Link href="/" className={`${c.btn} ${c.btnChamp} ${c.lg}`}>
              Ir a la cartelera
            </Link>
          )
        }
      />
    </Marco>
  );
}
