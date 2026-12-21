import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  ICON_HEAD_MAX,
  ICON_HEAD_MIN,
  VARIANTS,
  iconHeadFraction,
  isGroupShot,
  planIconCover,
  type Rect,
} from './art-crops';
import { consensusReadings, withHeadShapes, type ArtVisionResult } from './art-vision';

/**
 * Lecturas REALES de la IA de los 8 casos de prueba (sin la foto): ver `fixtures/lecturas-ia.json`. Las pruebas
 * del recorte salen de ellas y no dependen de cada corrida de la IA, que cambia la caja de la cara hasta ~0.09
 * del alto y a veces «ve» una segunda cabeza donde hay un arreglo de flores.
 */
type Corrida = { origen: string; lecturas: ArtVisionResult[] };
type Caso = {
  slug: string;
  titulo: string;
  foto: { width: number; height: number } | null;
  corridas: Corrida[];
};
const fixture = JSON.parse(
  readFileSync(join(__dirname, 'fixtures', 'lecturas-ia.json'), 'utf8')
) as { casos: Caso[] };

const icon = VARIANTS.find((v) => v.name === 'icon')!;

/** Lo que el pipeline hace con las lecturas de una pasada: head-shape y, con varias, consenso. */
function focalOf(caso: Caso, corrida: Corrida) {
  const src = caso.foto!;
  const shaped = corrida.lecturas.map((l) => withHeadShapes(l, src.width, src.height));
  return (
    shaped.length > 1 ? withHeadShapes(consensusReadings(shaped), src.width, src.height) : shaped[0]
  ).focal;
}

function iconWindow(
  caso: Caso,
  corrida: Corrida
): { win: Rect; focal: ReturnType<typeof focalOf> } {
  const src = caso.foto!;
  const focal = focalOf(caso, corrida);
  const win = planIconCover(src, focal, icon.ratio, icon.focus, {
    faceFraction: icon.faceFraction,
    groupFaceFraction: icon.faceFraction,
    group: isGroupShot(focal),
  });
  return { win, focal };
}

describe('lecturas reales de la IA: el ícono de cada caso', () => {
  const conFoto = fixture.casos.filter((c) => c.foto && c.corridas.length);

  it('la fixture trae los 8 casos y los de foto tienen lecturas', () => {
    expect(fixture.casos.map((c) => c.slug)).toEqual([
      'boaventura',
      'artista-mx',
      'banda',
      'homonimo',
      'equipo-seleccion',
      'equipo-club-sin-imagen-libre',
      'obra',
      'sin-nada',
    ]);
    expect(conFoto.map((c) => c.slug)).toEqual(['boaventura', 'artista-mx', 'banda', 'obra']);
  });

  it('con un protagonista, la cabeza ocupa entre 40 y 60 % del alto del ícono (o la foto no da más)', () => {
    for (const caso of conFoto) {
      for (const corrida of caso.corridas) {
        const { win, focal } = iconWindow(caso, corrida);
        const frac = iconHeadFraction(caso.foto!, focal, win);
        const label = `${caso.slug} / ${corrida.origen}`;
        // Pareja o grupo (cabezas en la misma fila): el ícono abarca a dos y la cabeza queda más chica.
        const esPareja = isGroupShot(focal) && frac < ICON_HEAD_MIN;
        const limitadoPorLaFoto = win.width >= Math.min(caso.foto!.width, caso.foto!.height) - 1;
        const dentro = frac >= ICON_HEAD_MIN - 0.005 && frac <= ICON_HEAD_MAX + 0.005;
        expect([label, dentro || esPareja || limitadoPorLaFoto]).toEqual([label, true]);
      }
    }
  });

  it('con un solo protagonista nunca baja de 40 % de cabeza (salvo foto de grupo)', () => {
    for (const caso of conFoto.filter((c) => c.slug !== 'obra')) {
      for (const corrida of caso.corridas) {
        const { win, focal } = iconWindow(caso, corrida);
        const frac = iconHeadFraction(caso.foto!, focal, win);
        expect([`${caso.slug} / ${corrida.origen}`, frac >= ICON_HEAD_MIN - 0.005]).toEqual([
          `${caso.slug} / ${corrida.origen}`,
          true,
        ]);
      }
    }
  });

  it('Boaventura v9 (segunda cabeza falsa a la misma altura aproximada) ya no abre el ícono a medio cuerpo', () => {
    const boaventura = fixture.casos.find((c) => c.slug === 'boaventura')!;
    const v9 = boaventura.corridas.find((c) => c.origen === 'casos-v9-final')!;
    const focal = focalOf(boaventura, v9);
    // La cabeza falsa está a más de una cabeza de distancia vertical: no es la misma fila, no es un grupo.
    expect(focal.faces?.length).toBe(2);
    expect(isGroupShot(focal)).toBe(false);
    // Antes la pareja daba 18 % de cabeza (la v9 que Adam vio mal): ahora es el protagonista, 40 %.
    const { win } = iconWindow(boaventura, v9);
    expect(iconHeadFraction(boaventura.foto!, focal, win)).toBeGreaterThanOrEqual(0.395);
    expect(win.width).toBeLessThan(boaventura.foto!.width * 0.6);
  });

  it('los íconos de Boaventura de todas las corridas (antes y después del arreglo, v8 y v9) son equivalentes', () => {
    const boaventura = fixture.casos.find((c) => c.slug === 'boaventura')!;
    const items = boaventura.corridas.map((c) => ({ c, ...iconWindow(boaventura, c) }));
    expect(items.length).toBeGreaterThanOrEqual(19);
    const widths = items.map((i) => i.win.width);
    expect(Math.max(...widths) / Math.min(...widths)).toBeLessThanOrEqual(1.25);
    // Todos arrancan arriba (la cabeza toca el borde de la foto) y centran la cabeza dentro de la ventana.
    for (const { c, win, focal } of items) {
      const faceCx = (focal.face!.x + focal.face!.w / 2) * boaventura.foto!.width;
      const rel = (faceCx - win.left) / win.width;
      expect([c.origen, win.top]).toEqual([c.origen, 0]);
      // La cara queda entre 35 y 75 % del ancho (con aire hacia donde mira, que es la izquierda).
      expect([c.origen, rel > 0.35 && rel < 0.75]).toEqual([c.origen, true]);
    }
    // Las ventanas se parecen entre sí: centros a menos de un tercio de su ancho.
    const centers = items.map((i) => i.win.left + i.win.width / 2);
    const mean = centers.reduce((a, b) => a + b, 0) / centers.length;
    for (const [k, cx] of centers.entries()) {
      expect([items[k].c.origen, Math.abs(cx - mean) < widths[k] / 3]).toEqual([
        items[k].c.origen,
        true,
      ]);
    }
  });

  it('el consenso quita la cabeza que una sola lectura inventa y conserva la persistente', () => {
    const boaventura = fixture.casos.find((c) => c.slug === 'boaventura')!;
    for (const corrida of boaventura.corridas.filter((c) => c.lecturas.length >= 2)) {
      const focal = focalOf(boaventura, corrida);
      // Nunca más de una cabeza de más (la persistente), y jamás una que solo vio una lectura de varias.
      expect((focal.faces?.length ?? 1) - 1).toBeLessThanOrEqual(1);
    }
  });

  it('el grupo de la obra conserva sus cinco cabezas y su ícono de pareja', () => {
    const obra = fixture.casos.find((c) => c.slug === 'obra')!;
    const { win, focal } = iconWindow(obra, obra.corridas[0]);
    expect(focal.faces!.length).toBeGreaterThanOrEqual(4);
    expect(isGroupShot(focal)).toBe(true);
    expect(iconHeadFraction(obra.foto!, focal, win)).toBeGreaterThanOrEqual(0.15);
  });

  it('Alejandro Fernández: la foto es de 750 px de ancho, el ícono no da más (cabeza grande)', () => {
    const alejandro = fixture.casos.find((c) => c.slug === 'artista-mx')!;
    const { win } = iconWindow(alejandro, alejandro.corridas[0]);
    expect(win.width).toBe(750);
  });
});
