import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SeatMapData } from '@boletera/shared';
// Se importa el archivo del motor, no el paquete: el índice del paquete usa importaciones sin extensión que `node --test` no resuelve.
import {
  applySeatProps,
  canRedo,
  canUndo,
  EMPTY_HISTORY,
  pushCommand,
  redo,
  undo,
  undoLabel,
} from '../../../../../../packages/venue-engine/src/edit-ops.ts';

// Red de seguridad del editor del plano antes de moverle la interfaz: deshacer y rehacer cambian el plano de verdad.
const plano = {
  sections: [
    {
      id: 's1',
      name: 'VIP',
      color: '#d4af37',
      seats: [
        { id: 'a1', label: 'A1', row: 'A', x: 0, y: 0, tier: 'standard' },
        { id: 'a2', label: 'A2', row: 'A', x: 10, y: 0, tier: 'standard' },
      ],
    },
  ],
} as unknown as SeatMapData;

test('deshacer devuelve el plano anterior y rehacer lo vuelve a aplicar', () => {
  const { map: editado, before } = applySeatProps(plano, new Set(['a1']), { tier: 'premium' });
  let historia = pushCommand(EMPTY_HISTORY, {
    kind: 'seat-props',
    label: 'Cambiar a premium',
    before,
    after: { tier: 'premium' },
  });
  assert.equal(canUndo(historia), true);
  assert.equal(undoLabel(historia), 'Cambiar a premium');
  assert.equal(editado.sections[0]!.seats[0]!.tier, 'premium');

  const atras = undo(editado, historia);
  historia = atras.history;
  assert.equal(atras.map.sections[0]!.seats[0]!.tier, 'standard');
  assert.equal(canUndo(historia), false);
  assert.equal(canRedo(historia), true);

  const adelante = redo(atras.map, historia);
  assert.equal(adelante.map.sections[0]!.seats[0]!.tier, 'premium');
  assert.equal(canRedo(adelante.history), false);
});

test('un cambio nuevo después de deshacer descarta lo que se podía rehacer', () => {
  const uno = pushCommand(EMPTY_HISTORY, {
    kind: 'snapshot',
    label: 'Uno',
    before: plano,
    after: plano,
  });
  const atras = undo(plano, uno).history;
  const dos = pushCommand(atras, { kind: 'snapshot', label: 'Dos', before: plano, after: plano });
  assert.equal(canRedo(dos), false);
  assert.equal(undoLabel(dos), 'Dos');
});

test('sin historial, deshacer y rehacer no tocan el plano', () => {
  assert.equal(undo(plano, EMPTY_HISTORY).map, plano);
  assert.equal(redo(plano, EMPTY_HISTORY).map, plano);
});
