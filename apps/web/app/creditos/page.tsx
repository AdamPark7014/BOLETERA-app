import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PaginaGrande } from '@/components/grande/CabezaGrande';
import { CreditoLibre, CreditoTexto } from '@/components/grande/CreditoLibre';
import { FOTO_CATEGORIA, FOTO_CIUDAD, type FotoFija } from '@/components/grande/fotos';
import { categoriaDe } from '@/components/grande/nombres';
import { pageTitleMetadata } from '@/lib/seo';
import { creditosDeEventos, urlDeLicencia, type CreditoDeEvento } from '@/lib/tienda/credito';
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
async function fotosDeEventos() {
  const primera = await intentar<Encontrados>('/discovery/search?limit=100&page=1');
  if (!primera) return [];
  const resto = await Promise.all(
    Array.from({ length: Math.min(primera.pages ?? 1, 5) - 1 }, (_, i) =>
      intentar<Encontrados>(`/discovery/search?limit=100&page=${i + 2}`)
    )
  );
  return creditosDeEventos([primera, ...resto].flatMap((p) => p?.items ?? []));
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

export default async function Page() {
  if (!(await tiendaGrande())) notFound();
  const [deEventos, deArtistas] = await Promise.all([fotosDeEventos(), fotosDeArtistas()]);
  return (
    <PaginaGrande>
      <section className="w creditos">
        <h1>Créditos de fotos</h1>
        <p>
          Fotos de categorías y ciudades: de Wikimedia Commons, recortadas y reducidas. El crédito
          de la foto de cada evento aparece en su ficha.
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
        {deEventos.length ? (
          <>
            <h2>Fotos de los eventos</h2>
            <Renglones lista={deEventos} base="/events" />
          </>
        ) : null}
        {deArtistas.length ? (
          <>
            <h2>Fotos de los artistas</h2>
            <Renglones lista={deArtistas} base="/artistas" />
          </>
        ) : null}
      </section>
    </PaginaGrande>
  );
}
