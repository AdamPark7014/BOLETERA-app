import Link from 'next/link';
import { fotoArtista, type ArtistaPortada } from '@/lib/tienda/grande';
import { Marco } from '../comunes';
import { Bloque } from './Bloque';
import g from './ficha-grande.module.scss';

export type EnEscena = {
  name: string;
  slug: string;
  role?: 'HEADLINER' | 'SUPPORT';
  image?: string | null;
  genre?: string | null;
  artwork?: ArtistaPortada['artwork'];
};

/** «En escena»: el cartel completo, cuando son dos o más. */
export function Escena({ artistas }: { artistas: EnEscena[] }) {
  if (artistas.length < 2) return null;
  return (
    <Bloque id="escena" titulo="En escena">
      <ul className={g.escena}>
        {artistas.map((a) => (
          <li key={a.slug}>
            <Link href={`/artistas/${a.slug}`} className={g.persona}>
              <Marco
                foto={fotoArtista({ ...a, upcomingCount: 0 })}
                hue={a.artwork?.eventHue ?? 38}
                variante="icon"
                sizes="(max-width: 760px) 45vw, 220px"
                legado={{ ancho: 440, alto: 440 }}
                className={g.retrato}
                sinFoto={<span className={g.inicial}>{a.name.slice(0, 1).toUpperCase()}</span>}
              />
              <b>{a.name}</b>
              <span>{a.role === 'SUPPORT' ? 'Invitado' : (a.genre ?? 'Estelar')}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Bloque>
  );
}
