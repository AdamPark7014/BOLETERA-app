'use client';

// Al entrar a un evento, un artista o un recinto, su foto y su nombre ya se conocen (los traía la tarjeta que se tocó):
// se enseñan al momento en lugar de un recuadro negro, y la página los sustituye cuando llega.

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { AbrirArriba } from '@/app/events/[slug]/AbrirArriba';
import { fuentesInicio } from '@/components/inicio/fuentes';
import { Logo } from './Barra';
import { Hojas } from './Hojas';

type Tocado = {
  ruta: string;
  titulo: string;
  src: string;
  mayor: string | null;
  foco: string;
};

let tocado: Tocado | null = null;

/** La más ancha de `srcset`, para afinar la miniatura de una lista. */
function laMayor(img: HTMLImageElement): string | null {
  const fuentes = img.srcset
    .split(',')
    .map((x) => x.trim().split(/\s+/))
    .map(([url, w]) => ({ url: url ?? '', w: parseInt(w ?? '', 10) || 0 }))
    .filter((x) => x.url && x.w);
  fuentes.sort((a, b) => b.w - a.w);
  return fuentes.find((x) => x.w <= 1600)?.url ?? fuentes[0]?.url ?? null;
}

const recordar = (ruta: string, titulo: string, img: HTMLImageElement) => {
  tocado = {
    ruta,
    titulo,
    src: img.currentSrc,
    mayor: laMayor(img),
    foco: getComputedStyle(img).objectPosition,
  };
};

function anotar(ev: MouseEvent) {
  const enlace = (ev.target as Element | null)?.closest?.(
    'a[href*="/events/"], a[href*="/artistas/"], a[href*="/venues/"]'
  );
  if (!(enlace instanceof HTMLAnchorElement)) return;
  // Artista y recinto: solo su tarjeta completa. Una liga de texto tomaría la foto de lo que la rodea.
  if (!enlace.pathname.startsWith('/events/')) {
    const img = enlace.querySelector('img');
    const nombre = enlace.querySelector('h3, b')?.textContent?.trim();
    if (img?.currentSrc && nombre) recordar(enlace.pathname, nombre, img);
    return;
  }
  // La tarjeta es el enlace o quien lo envuelve: la primera caja con foto y título.
  let caja: Element | null = enlace;
  for (let i = 0; caja && i < 5; i++, caja = caja.parentElement) {
    const img = caja.querySelector('img');
    // El encabezado de la tarjeta; si no trae, la primera negrita con letras (la del día del mes no sirve).
    const titulo = (
      caja.querySelector('h1, h2, h3, h4') ??
      [...caja.querySelectorAll('b')].find((b) => /\p{L}{3}/u.test(b.textContent ?? ''))
    )?.textContent?.trim();
    if (img?.currentSrc && titulo) {
      recordar(enlace.pathname, titulo, img);
      return;
    }
    if (caja.tagName === 'SECTION') return;
  }
}

/** Se monta en las pantallas de la tienda en grande. */
export function RecordarEvento() {
  useEffect(() => {
    document.addEventListener('click', anotar, true);
    return () => document.removeEventListener('click', anotar, true);
  }, []);
  return null;
}

export function Anticipo({ respaldo }: { respaldo: ReactNode }) {
  const ruta = usePathname();
  const [visto] = useState(() => (tocado?.ruta === ruta ? tocado : null));
  const [afinada, setAfinada] = useState<string | null>(null);

  useEffect(() => {
    if (!visto?.mayor || visto.mayor === visto.src) return;
    const img = new Image();
    img.onload = () => setAfinada(visto.mayor);
    img.src = visto.mayor;
    return () => {
      img.onload = null;
    };
  }, [visto]);

  if (!visto) return respaldo;
  if (!ruta.startsWith('/events/')) {
    return (
      <AnticipoFicha
        recinto={ruta.startsWith('/venues/')}
        nombre={visto.titulo}
        src={afinada ?? visto.src}
        foco={visto.foco}
      />
    );
  }
  const [nombre, ...resto] = visto.titulo.split(' · ');
  return (
    <div className={`btg btg-trozo ${fuentesInicio}`} data-pagina="interior">
      <Hojas />
      <AbrirArriba />
      {/* La franja del logotipo ya en su sitio: sin ella la foto saltaba hacia abajo al llegar la ficha. */}
      <header className="hdr solido">
        <div className="hdr-in">
          <Logo />
        </div>
      </header>
      <section className="ev-hero ev-anticipo" aria-busy="true" data-bt-portada="">
        <div className="foto">
          {/* eslint-disable-next-line @next/next/no-img-element -- es la imagen que ya está en caché */}
          <img src={afinada ?? visto.src} alt="" style={{ objectPosition: visto.foco }} />
        </div>
        <div className="ev-in w">
          <div className="ev-txt">
            <h1 data-titulo-previo="" data-largo={nombre!.length > 22 ? '' : undefined}>
              {nombre}
            </h1>
            {resto.length ? <p className="ev-gira">{resto.join(' · ')}</p> : null}
            <p className="ev-cargando" role="status">
              Cargando fechas y lugares…
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

/** La cabecera de artista o de recinto, con las mismas clases que la página para que nada brinque al llegar. */
function AnticipoFicha({
  recinto,
  nombre,
  src,
  foco,
}: {
  recinto: boolean;
  nombre: string;
  src: string;
  foco: string;
}) {
  // eslint-disable-next-line @next/next/no-img-element -- es la imagen que ya está en caché
  const imagen = <img src={src} alt="" style={{ objectPosition: foco }} />;
  return (
    <div className={`btg ${fuentesInicio}`} data-pagina="interior">
      <Hojas />
      <AbrirArriba />
      <header className="hdr solido">
        <div className="hdr-in">
          <Logo />
        </div>
      </header>
      <section className="l-hero l-anticipo" aria-busy="true">
        <div className="l-hero-in w">
          <div className="l-hero-txt">
            <nav className="l-migas" aria-label="Ruta">
              <Link href="/">Inicio</Link>
            </nav>
            <span className="kicker">{recinto ? 'Recinto' : 'Artista'}</span>
            <h1
              data-titulo-previo=""
              className={nombre.split(/\s+/).some((p) => p.length > 10) ? 'largo' : undefined}
            >
              {nombre}
            </h1>
            <p className="l-bajada ev-cargando" role="status">
              Cargando fechas…
            </p>
          </div>
          {recinto ? (
            <div className="l-hero-plano">{imagen}</div>
          ) : (
            <div className="l-hero-foto">
              <div className="foto">{imagen}</div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
