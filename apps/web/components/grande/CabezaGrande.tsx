// El encabezado y el pie de la tienda en grande en las pantallas que no son la portada. Sus categorías y ciudades salen
// de una lectura en caché; si falla, quedan el logo, el buscador, la cuenta y los enlaces fijos.

import type { ReactNode } from 'react';

import { partesFecha } from '@/lib/inicio/fechas';
import { intentar } from '@/lib/tienda/grande-cargar';
import { hrefCiudad, ordenarCategorias } from '@/lib/tienda/portada';
import { ciudadPropia } from '@/lib/tienda/portada-armar';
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
      />
      <main id="contenido" tabIndex={-1}>
        {children}
      </main>
      <Pie
        columnas={columnasDePie({ categorias, ciudades })}
        anio={Number(partesFecha(new Date()).anio)}
        muestra={muestra}
      />
    </RaizGrande>
  );
}

export async function PieGrande({ muestra = false }: { muestra?: boolean }) {
  const { ciudades, categorias } = await leerFacetas();
  return (
    <TrozoGrande>
      <Pie
        columnas={columnasDePie({ categorias, ciudades })}
        anio={Number(partesFecha(new Date()).anio)}
        muestra={muestra}
      />
    </TrozoGrande>
  );
}
