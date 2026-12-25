import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PaginaGrande } from '@/components/grande/CabezaGrande';
import { CreditoLibre, CreditoTexto } from '@/components/grande/CreditoLibre';
import { FOTO_CATEGORIA, FOTO_CIUDAD, type FotoFija } from '@/components/grande/fotos';
import { categoriaDe } from '@/components/grande/nombres';
import { pageTitleMetadata } from '@/lib/seo';
import { creditosDeEventos, urlDeLicencia, type CreditoDeEvento } from '@/lib/tienda/credito';
import { leerCreditos, type CreditoObra } from '@/lib/tienda/creditos-manifiesto';
import { intentar } from '@/lib/tienda/grande-cargar';
import { tiendaGrande } from '@/lib/tienda/interruptor';

export async function generateMetadata(): Promise<Metadata> {
  return pageTitleMetadata('Créditos de fotos');
}

const CIUDADES: Record<string, string> = {
  'ciudad de mexico': 'Ciudad de México',
  guadalajara: 'Guadalajara',
  monterrey: 'Monterrey',
  puebla: 'Puebla',
  queretaro: 'Querétaro',
  leon: 'León',
  cancun: 'Cancún',
  merida: 'Mérida',
  oaxaca: 'Oaxaca',
  tijuana: 'Tijuana',
};

function lista(): { foto: FotoFija; donde: string }[] {
  const porArchivo = new Map<string, { foto: FotoFija; donde: string }>();
  for (const [clave, foto] of Object.entries(FOTO_CATEGORIA)) {
    if (!porArchivo.has(foto.base)) {
      porArchivo.set(foto.base, { foto, donde: categoriaDe(clave).nombre });
    }
  }
  for (const [clave, foto] of Object.entries(FOTO_CIUDAD)) {
    const donde = CIUDADES[clave];
    if (donde && !porArchivo.has(foto.base)) porArchivo.set(foto.base, { foto, donde });
  }
  return [...porArchivo.values()];
}

type Encontrados = {
  items: Parameters<typeof creditosDeEventos>[0];
  pages?: number;
};

/** Las fotos de los eventos a la venta, para citarlas juntas; si la API no responde, quedan en cada ficha. */
const esMuestra = (slug: string) => slug.startsWith('muestra-');

/** El título de una foto de Wikimedia Commons es el nombre de su archivo. */
const tituloDe = (url: string) =>
  decodeURIComponent(url.split('/File:')[1] ?? '')
    .replace(/_/g, ' ')
    .replace(/\.[a-z]+$/i, '');

async function fotosDeEventos() {
  const primera = await intentar<Encontrados>('/discovery/search?limit=100&page=1');
  if (!primera) return [];
  const resto = await Promise.all(
    Array.from({ length: Math.min(primera.pages ?? 1, 5) - 1 }, (_, i) =>
      intentar<Encontrados>(`/discovery/search?limit=100&page=${i + 2}`)
    )
  );
  // Primero los eventos que no son de muestra: si comparten crédito, el renglón queda a su nombre.
  const eventos = [primera, ...resto].flatMap((p) => p?.items ?? []);
  return creditosDeEventos(
    eventos.sort((a, b) => Number(esMuestra(a.slug)) - Number(esMuestra(b.slug)))
  );
}

async function fotosDeArtistas() {
  const artistas = await intentar<
    { slug: string; name: string; artwork?: { credit?: string | null } | null }[]
  >('/discovery/artists?limit=200');
  return creditosDeEventos(
    (artistas ?? []).map((a) => ({ slug: a.slug, title: a.name, artwork: a.artwork }))
  );
}

function Renglones({ lista, base }: { lista: CreditoDeEvento[]; base: string }) {
  return (
    <ul className="de-eventos">
      {lista.map((c) => (
        <li key={c.credito}>
          <span>
            <CreditoTexto credito={c.credito} />
          </span>
          <a href={`${base}/${c.slug}`}>{c.titulo}</a>
        </li>
      ))}
    </ul>
  );
}

const fuera = { target: '_blank', rel: 'noreferrer noopener' } as const;

/** Título y original, autor, licencia y cambios: lo que pide cada licencia libre. */
function Obras({ obras }: { obras: CreditoObra[] }) {
  return (
    <ul className="obras">
      {obras.map((o) => (
        <li key={o.clave}>
          <b>{o.nombre}</b>
          <a href={o.url} {...fuera}>
            {o.titulo}
          </a>
          <span>
            de{' '}
            {o.autorUrl ? (
              <a href={o.autorUrl} {...fuera}>
                {o.autor}
              </a>
            ) : (
              o.autor
            )}{' '}
            ·{' '}
            <a href={o.licenciaUrl} {...fuera}>
              {o.licencia}
            </a>{' '}
            · {o.cambios}
          </span>
        </li>
      ))}
    </ul>
  );
}

export default async function Page() {
  if (!(await tiendaGrande())) notFound();
  const [deEventos, deArtistas, obras] = await Promise.all([
    fotosDeEventos(),
    fotosDeArtistas(),
    leerCreditos(process.env.TIENDA_CREDITOS),
  ]);
  // Las fotos de muestra que ya van completas en el manifiesto no se repiten en las listas cortas del API.
  const citados = new Set(obras ? [...obras.eventos, ...obras.recintos].map((o) => o.autor) : []);
  const faltan = (l: CreditoDeEvento[]) =>
    l.filter((c) => !(esMuestra(c.slug) && citados.has(c.credito.split('·')[0]!.trim())));
  const [otrosEventos, otrosArtistas] = [faltan(deEventos), faltan(deArtistas)];
  return (
    <PaginaGrande>
      <section className="w creditos">
        <h1>Créditos de fotos</h1>
        <p>
          Fotos de categorías y ciudades: de Wikimedia Commons, recortadas y reducidas. Las fotos de
          los eventos que piden crédito están en esta misma página.
        </p>
        <ul>
          {lista().map(({ foto, donde }) => (
            <li key={foto.base}>
              {/* eslint-disable-next-line @next/next/no-img-element -- ya viene en webp */}
              <img
                src={`${foto.base}-${foto.anchos[0]}.webp`}
                width={foto.ancho}
                height={foto.alto}
                alt=""
                loading="lazy"
                decoding="async"
              />
              <b>{donde}</b>
              <span>«{tituloDe(foto.url)}»</span>
              <span>
                <CreditoLibre
                  c={{
                    autor: foto.autor,
                    licencia: foto.licencia,
                    licenciaUrl: urlDeLicencia(foto.licencia)!,
                    url: foto.url,
                  }}
                />
              </span>
            </li>
          ))}
        </ul>
        {obras ? (
          <>
            <h2>Fotos de la muestra</h2>
            <p>
              De Wikimedia Commons. Todas se muestran recortadas y redimensionadas; las versiones
              recortadas o retocadas de obras CC BY-SA se ofrecen bajo la misma licencia que la
              original. Las personas y lugares que aparecen no son los artistas ni recintos de la
              muestra, y sus autores no respaldan este sitio ni sus eventos. Los retratos de varios
              artistas ficticios son imágenes generadas para la muestra.
            </p>
            <Obras obras={obras.eventos} />
            {obras.recintos.length ? (
              <>
                <h2>Fotos de los recintos</h2>
                <Obras obras={obras.recintos} />
              </>
            ) : null}
          </>
        ) : null}
        {otrosEventos.length ? (
          <>
            <h2>Fotos de los eventos</h2>
            <Renglones lista={otrosEventos} base="/events" />
          </>
        ) : null}
        {otrosArtistas.length ? (
          <>
            <h2>Fotos de los artistas</h2>
            <Renglones lista={otrosArtistas} base="/artistas" />
          </>
        ) : null}
      </section>
    </PaginaGrande>
  );
}
