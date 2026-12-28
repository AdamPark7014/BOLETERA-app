import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SeatMapData, SeatMapSection } from '@boletera/shared';
import { aplicarReceta, escenarioArriba, nombreDeZona, type RecetaRecinto } from './plano-real.ts';

/** Zona de `filas` filas × 4 butacas; `y0` es la fila más cercana al escenario y crecen hacia `sentido`. */
function zona(name: string, y0: number, filas: number, sentido: 1 | -1): SeatMapSection {
  const seats = Array.from({ length: filas * 4 }, (_, i) => {
    const f = Math.floor(i / 4);
    return {
      id: `${name}-${i}`,
      label: `${f}-${i % 4}`,
      row: String.fromCharCode(65 + f),
      x: (i % 4) * 22 - 33,
      y: y0 + sentido * f * 38,
    };
  });
  return { id: name, name, slug: name.toLowerCase(), color: '#111111', seats };
}

function mapa(sentido: 1 | -1): SeatMapData {
  return {
    version: 3,
    sections: [
      zona('VIP', sentido * 200, 3, sentido),
      zona('LUNETA', sentido * 400, 2, sentido),
      zona('BALCÓN 501', sentido * 600, 2, sentido),
    ],
    viewport: { width: 400, height: 900, minX: -200, minY: sentido === 1 ? -100 : -800 },
    venue: { stage: { x: -50, y: -20, width: 100, depth: 40, kind: 'stage' }, scale: 44 },
  };
}

const receta: RecetaRecinto = {
  niveles: [
    {
      id: 'baja',
      nombre: 'Planta baja',
      base: 0,
      subePorFila: 0.1,
      grupos: [['^VIP'], ['^LUNETA']],
    },
    { id: 'balcon', nombre: 'Balcón', base: 5, subePorFila: 0.4, grupos: [['^BALC']] },
  ],
};

const altura = (m: SeatMapData, sec: number, fila: string) =>
  m.sections[sec]!.seats.find((s) => s.row === fila)!.elevation;

describe('plano real', () => {
  it('escribe los nombres de zona como se leen', () => {
    assert.equal(nombreDeZona('PALCO 1ER NIVEL DERECHA'), 'Palco 1er Nivel Derecha');
    assert.equal(nombreDeZona('GRAN VIP'), 'Gran VIP');
    assert.equal(nombreDeZona('ZONA DE ANOTACIÓN SUR'), 'Zona de Anotación Sur');
    assert.equal(nombreDeZona('DIAMANTE A2'), 'Diamante A2');
  });

  it('gira el plano completo si el escenario está abajo, sin tocar identificadores', () => {
    const antes = mapa(-1);
    const m = escenarioArriba(antes);
    const stage = m.venue!.stage!;
    assert.ok(m.sections.every((s) => s.seats.every((a) => a.y > stage.y + stage.depth!)));
    assert.deepEqual(
      m.sections.flatMap((s) => s.seats.map((a) => a.id)),
      antes.sections.flatMap((s) => s.seats.map((a) => a.id))
    );
    const v = m.viewport!;
    assert.ok(
      m.sections.every((s) => s.seats.every((a) => a.y > v.minY! && a.y < v.minY! + v.height))
    );
  });

  it('no toca un plano con el escenario arriba ni uno con público alrededor', () => {
    const arriba = mapa(1);
    assert.equal(escenarioArriba(arriba), arriba);
    const centro = { ...arriba, sections: [...arriba.sections, zona('ATRÁS', -200, 9, -1)] };
    assert.equal(escenarioArriba(centro), centro);
  });

  it('sube cada fila desde el escenario y cada grupo sigue donde acabó el anterior', () => {
    for (const sentido of [1, -1] as const) {
      const m = aplicarReceta(mapa(sentido), receta);
      assert.equal(altura(m, 0, 'A'), 0);
      assert.equal(altura(m, 0, 'C'), 8.8); // dos filas de 10 cm
      assert.equal(altura(m, 1, 'A'), 13.2); // sigue en la cuarta fila
      assert.equal(altura(m, 2, 'A'), 220); // 5 m
      assert.equal(altura(m, 2, 'B'), 237.6);
      assert.deepEqual(
        m.venue!.levels!.map((l) => [l.id, l.elevation]),
        [
          ['baja', 0],
          ['balcon', 220],
        ]
      );
      const s = m.sections[2]!.seats[0]!;
      assert.deepEqual(s.position, { x: s.x, y: s.elevation, z: s.y });
      assert.equal(s.levelId, 'balcon');
    }
  });

  it('una zona cuya primera fila no es la del grupo empieza más arriba', () => {
    const [baja, ...otros] = receta.niveles;
    const nombre = mapa(1).sections[1]!.name;
    const m = aplicarReceta(mapa(1), { niveles: [{ ...baja!, desde: { [nombre]: 2 } }, ...otros] });
    assert.equal(altura(m, 1, 'A'), 22); // cuarta fila más dos: 5 × 10 cm
  });

  it('se detiene si una zona no tiene piso en la receta', () => {
    const m = mapa(1);
    m.sections[1]!.name = 'PALCO NUEVO';
    assert.throws(() => aplicarReceta(m, receta), /PALCO NUEVO/);
  });
});
