import Link from 'next/link';
import { fotoArtista, type ArtistaPortada } from '@/lib/tienda/grande';
import { Marco } from '../comunes';
import { inicialesDe } from '../Foto';
import { Bloque } from './Bloque';
import { clasesFicha as g } from '@/lib/tienda/hojas-grande';

export type EnEscena = {
  name: string;
  slug: string;
  role?: 'HEADLINER' | 'SUPPORT';
  image?: string | null;
  genre?: string | null;
  artwork?: ArtistaPortada['artwork'];
};

/** «En escena»: quién se presenta, con su foto. */
export function Escena({ artistas }: { artistas: EnEscena[] }) {
  if (artistas.length === 0) return null;
  return (
    <Bloque id="escena" titulo="En escena">
      <ul className={g.escena} data-uno={artistas.length === 1 ? '' : undefined}>
        {artistas.map((a) => (
          <li key={a.slug}>
            <Link href={`/artistas/${a.slug}`} className={g.persona}>
              <Marco
                foto={fotoArtista({ ...a, upcomingCount: 0 })}
                hue={a.artwork?.eventHue ?? 38}
                variante="icon"
                sizes={
                  artistas.length === 1
                    ? '(max-width: 480px) 130px, 260px'
                    : '(max-width: 760px) 45vw, 220px'
                }
                legado={{ ancho: 440, alto: 440 }}
                className={g.retrato}
                sinFoto={<span className={g.inicial}>{inicialesDe(a.name)}</span>}
              />
              <b>{a.name}</b>
              <span>{a.role === 'SUPPORT' ? 'Invitado' : (a.genre ?? 'Estelar')}</span>
              {artistas.length === 1 ? (
                <span className={g.personaVer}>Ver artista y sus fechas</span>
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
    </Bloque>
  );
}
