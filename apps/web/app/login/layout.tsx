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
  // Solo con arte propio: la imagen de siempre es un banner apaisado y recortada a cartel vertical sale borrosa.
  const carteles = await cargarCartelesArte(3, true);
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
                legado={{ ancho: 600, alto: 750, sizes: '(max-width: 720px) 150px, 27vw' }}
                className={POSICION[i]}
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
