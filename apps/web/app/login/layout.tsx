import type { CSSProperties } from 'react';
import type { Metadata } from 'next';
import { focoCss, FotoEvento } from '@/components/inicio/Arte';
import { Logo } from '@/components/inicio/Logo';
import { Marco } from '@/components/inicio/Marco';
import { API_BASE, getTenantHostHeaders } from '@/lib/api';
import { cargarCartelesArte } from '@/lib/inicio/marco';
import { SIN_SOCIAL, accesoSocial, type AccesoSocial } from '@/lib/inicio/social';
import { pageTitleMetadata } from '@/lib/seo';
import { ProveedorSocial } from './BotonesSocial';
import styles from './login.module.scss';

export async function generateMetadata(): Promise<Metadata> {
  return pageTitleMetadata('Entrar');
}

const POSICION = [styles.c1, styles.c2, styles.c3];

/**
 * Qué botones de «Continuar con…» salen: el servidor los dice en `GET /app/config` y esta web debe tener sus identificadores
 * públicos (variables del servidor de la web: `GOOGLE_WEB_CLIENT_ID`, `APPLE_WEB_SERVICE_ID`, `APPLE_WEB_REDIRECT_URI`).
 * Sin respuesta del servidor o sin identificadores, no sale ninguno: nunca un botón que no puede entrar.
 */
async function leerAccesoSocial(): Promise<AccesoSocial> {
  try {
    // Con las cabeceras del visitante (tienda y su IP): sin ellas el límite del API cuenta todo al servidor web.
    const res = await fetch(`${API_BASE}/app/config`, {
      headers: await getTenantHostHeaders(),
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return SIN_SOCIAL;
    const data = (await res.json()) as { social?: { google?: unknown; apple?: unknown } };
    return accesoSocial(data.social, {
      googleClientId: process.env.GOOGLE_WEB_CLIENT_ID,
      appleServiceId: process.env.APPLE_WEB_SERVICE_ID,
      appleRedirectUri: process.env.APPLE_WEB_REDIRECT_URI,
    });
  } catch {
    return SIN_SOCIAL;
  }
}

/** Entrar, crear cuenta y recuperar la contraseña: arte de tres carteles reales a un lado, el formulario al otro. */
export default async function Layout({ children }: { children: React.ReactNode }) {
  // Con arte propio, carteles verticales; con la imagen de siempre (un banner apaisado) la ficha es apaisada, porque
  // recortada a cartel vertical se amplía y sale borrosa.
  const [carteles, social] = await Promise.all([cargarCartelesArte(3), leerAccesoSocial()]);
  // Un solo cartel con arte propio llena el panel: una ficha suelta se veía perdida. La imagen de siempre no, se amplía.
  const unico = carteles.length === 1 && carteles[0]?.foto.tipo === 'arte' ? carteles[0] : null;
  const alto = unico ? focoCss(unico.foto, 'poster') : null;
  const ancho = unico ? focoCss(unico.foto, 'web') : null;
  const estilo = {
    '--ev-h': carteles[0]?.tono.h ?? 38,
    ...(alto ? { '--fx': alto.x, '--fy': alto.y } : {}),
    ...(ancho ? { '--wx': ancho.x, '--wy': ancho.y } : {}),
  } as CSSProperties;
  return (
    <Marco sinPie activa="perfil">
      <div className={styles.lgMarco}>
        <div className={styles.lgn} style={estilo}>
          <aside
            className={styles.lgArt}
            data-vacio={carteles.length === 0 ? '' : undefined}
            data-unico={unico ? '' : undefined}
            aria-hidden="true"
          >
            <div className={styles.lgGlow} />
            <div className={styles.lgCol}>
              {carteles.map((c, i) => (
                <FotoEvento
                  key={c.id}
                  foto={c.foto}
                  fuentes={
                    unico
                      ? [
                          { variante: 'web', media: '(max-width: 1100px)', sizes: '100vw' },
                          { variante: 'poster', sizes: '(min-width: 2000px) 700px, 52vw' },
                        ]
                      : [{ variante: 'card', sizes: '(max-width: 720px) 100vw, 27vw' }]
                  }
                  legado={{ ancho: 900, alto: 675, sizes: '(max-width: 720px) 100vw, 40vw' }}
                  className={`${POSICION[i]} ${c.foto.tipo === 'legado' ? styles.hor : ''}`}
                  prioridad={i === 0}
                />
              ))}
            </div>
            {/* Con carteles sobra: el logo ya va en la barra de arriba. */}
            {carteles.length === 0 ? (
              <div className={styles.lgLg}>
                <Logo variante="tinta" tam={64} />
              </div>
            ) : null}
          </aside>
          <ProveedorSocial valor={social}>{children}</ProveedorSocial>
        </div>
      </div>
    </Marco>
  );
}
