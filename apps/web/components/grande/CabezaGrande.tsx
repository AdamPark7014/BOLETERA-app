// El encabezado y el pie de la tienda en grande en las pantallas que no son la portada. Sus categorías y ciudades salen
// de una lectura en caché; si falla, quedan el logo, el buscador, la cuenta y los enlaces fijos.

import type { ReactNode } from 'react';

import { partesFecha } from '@/lib/inicio/fechas';
import { intentar } from '@/lib/tienda/grande-cargar';
import { hrefCiudad, ordenarCategorias } from '@/lib/tienda/portada';
import { ciudadPropia } from '@/lib/tienda/portada-armar';
import { opcionesDeFecha } from './fechas-opciones';
import { Barra } from './Barra';
import { Pie } from './Pie';
import { columnasDePie } from './pie-columnas';
import { RaizGrande, TrozoGrande } from './RaizGrande';

type Facetas = {
  cities?: { name: string; count: number }[];
  categories?: { key: string; count: number }[];
};

async function leerFacetas() {
  const f = await intentar<Facetas>('/discovery/facets');
  const ciudades = (f?.cities ?? [])
    .filter((c) => c.count > 0)
    .map((c) => ({ nombre: c.name, cuenta: c.count, href: hrefCiudad(c.name) }));
  const categorias = ordenarCategorias(
    (f?.categories ?? []).map((c) => ({
      clave: c.key,
      etiqueta: c.key,
      cuenta: c.count,
      generos: [],
    }))
  );
  return { ciudades, categorias };
}

/** Las mismas columnas que en la portada, con los recintos con más eventos y «Este fin de semana». */
async function columnasCompletas(
  categorias: { clave: string }[],
  ciudades: { nombre: string; href: string }[]
) {
  const recintos =
    await intentar<{ slug: string; name: string; eventCount?: number }[]>('/discovery/venues');
  return columnasDePie({
    categorias,
    ciudades,
    recintos: [...(Array.isArray(recintos) ? recintos : [])]
      .filter((r) => (r.eventCount ?? 0) > 0)
      .sort((a, b) => (b.eventCount ?? 0) - (a.eventCount ?? 0))
      .map((r) => ({ slug: r.slug, nombre: r.name })),
    finde: opcionesDeFecha(new Date())[0],
  });
}

export async function CabezaGrande({ ciudad = null }: { ciudad?: string | null }) {
  const { ciudades, categorias } = await leerFacetas();
  return (
    <TrozoGrande>
      <Barra
        pagina="interior"
        categorias={categorias.map((c) => ({ clave: c.clave, generos: [], destacado: null }))}
        ciudades={ciudades}
        ciudad={ciudadPropia(
          ciudad,
          ciudades.map((c) => c.nombre)
        )}
        secciones={[]}
      />
    </TrozoGrande>
  );
}

/** Una pantalla interior completa: encabezado, contenido y pie, con la hoja de la maqueta. */
export async function PaginaGrande({
  ciudad = null,
  muestra = false,
  children,
}: {
  ciudad?: string | null;
  muestra?: boolean;
  children: ReactNode;
}) {
  const { ciudades, categorias } = await leerFacetas();
  const columnas = await columnasCompletas(categorias, ciudades);
  return (
    <RaizGrande pagina="interior">
      <Barra
        pagina="interior"
        categorias={categorias.map((c) => ({ clave: c.clave, generos: [], destacado: null }))}
        ciudades={ciudades}
        ciudad={ciudadPropia(
          ciudad,
          ciudades.map((c) => c.nombre)
        )}
        secciones={[]}
        tira
      />
      <main id="contenido" tabIndex={-1}>
        {children}
      </main>
      <Pie columnas={columnas} anio={Number(partesFecha(new Date()).anio)} muestra={muestra} />
    </RaizGrande>
  );
}

export async function PieGrande({ muestra = false }: { muestra?: boolean }) {
  const { ciudades, categorias } = await leerFacetas();
  const columnas = await columnasCompletas(categorias, ciudades);
  return (
    <TrozoGrande>
      <Pie columnas={columnas} anio={Number(partesFecha(new Date()).anio)} muestra={muestra} />
    </TrozoGrande>
  );
}
