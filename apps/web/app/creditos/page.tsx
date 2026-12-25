import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PaginaGrande } from '@/components/grande/CabezaGrande';
import { creditoFoto, FOTO_CATEGORIA, FOTO_CIUDAD, type FotoFija } from '@/components/grande/fotos';
import { categoriaDe } from '@/components/grande/nombres';
import { pageTitleMetadata } from '@/lib/seo';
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

export default async function Page() {
  if (!(await tiendaGrande())) notFound();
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
              <span>{creditoFoto(foto)}</span>
            </li>
          ))}
        </ul>
      </section>
    </PaginaGrande>
  );
}
