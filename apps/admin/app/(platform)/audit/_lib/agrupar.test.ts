import assert from 'node:assert/strict';
import test from 'node:test';
import { agruparPorDia, type Movimiento } from './agrupar.ts';

const mov = (id: string, mas: Partial<Movimiento> = {}): Movimiento => ({
  id,
  cuando: '2026-12-25T21:02:00.000Z',
  dia: '2026-12-25',
  accion: 'Aviso de lista de espera',
  alerta: false,
  quien: 'Sistema',
  sobre: 'Gran Gala',
  ...mas,
});

test('junta los repetidos del día aunque vengan intercalados', () => {
  const [dia] = agruparPorDia([
    mov('1'),
    mov('2', { accion: 'Apartados liberados', quien: 'Cajero' }),
    mov('3', { sobre: 'Otro evento' }),
    mov('4', { accion: 'Apartados liberados', quien: 'Cajero' }),
  ]);
  assert.deepEqual(
    dia!.grupos.map((g) => [g.accion, g.movimientos.length, g.sobre.length]),
    [
      ['Aviso de lista de espera', 2, 2],
      ['Apartados liberados', 2, 1],
    ]
  );
});

test('no junta días, personas ni alertas distintas, y no pierde ninguno', () => {
  const todos = [
    mov('1', { alerta: true }),
    mov('2', { alerta: true }),
    mov('3', { quien: 'Ana' }),
    mov('4', { dia: '2026-12-24' }),
  ];
  const dias = agruparPorDia(todos);
  assert.deepEqual(
    dias.map((d) => d.grupos.length),
    [3, 1]
  );
  assert.equal(dias.flatMap((d) => d.grupos.flatMap((g) => g.movimientos)).length, todos.length);
});
