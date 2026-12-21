import type { CSSProperties } from 'react';
import type { Metadata } from 'next';
import { FotoEvento } from '@/components/inicio/Arte';
import { Logo } from '@/components/inicio/Logo';
import { Marco } from '@/components/inicio/Marco';
import { cargarCartelesArte } from '@/lib/inicio/marco';
import { pageTitleMetadata } from '@/lib/seo';
import styles from './login.module.scss';

export async function generateMetadata(): Promise<Metadata> {
  return pageTitleMetadata('Entrar');
}

const POSICION = [styles.c1, styles.c2, styles.c3];

/** Entrar, crear cuenta y recuperar la contraseña: arte de tres carteles reales a un lado, el formulario al otro. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  // Con arte propio, carteles verticales; con la imagen de siempre (un banner apaisado) la ficha es apaisada, porque
  // recortada a cartel vertical se amplía y sale borrosa.
  const carteles = await cargarCartelesArte(3);
  const estilo = { '--ev-h': carteles[0]?.tono.h ?? 38 } as CSSProperties;
  return (
    <Marco sinPie activa="perfil">
      <div className={styles.lgn} style={estilo}>
        <aside
          className={styles.lgArt}
          data-vacio={carteles.length === 0 ? '' : undefined}
          aria-hidden="true"
        >
          <div className={styles.lgGlow} />
          <div className={styles.lgCol}>
            {carteles.map((c, i) => (
              <FotoEvento
                key={c.id}
                foto={c.foto}
                fuentes={[{ variante: 'card', sizes: '(max-width: 720px) 150px, 27vw' }]}
                legado={{ ancho: 900, alto: 675, sizes: '(max-width: 720px) 240px, 40vw' }}
                className={`${POSICION[i]} ${c.foto.tipo === 'legado' ? styles.hor : ''}`}
                prioridad={i === 0}
              />
            ))}
          </div>
          <div className={styles.lgLg}>
            <Logo variante="tinta" tam={carteles.length === 0 ? 64 : 40} />
          </div>
        </aside>
        {children}
      </div>
    </Marco>
  );
}
