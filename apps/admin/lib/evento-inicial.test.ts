import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eventoInicial } from './evento-inicial.ts';

const ahora = Date.parse('2026-12-27T18:00:00Z');
const e = (startsAt: string) => ({ startsAt });

test('el portal abre en el próximo evento y no en el más viejo', () => {
  const lista = [e('2025-01-01T00:00:00Z'), e('2027-02-01T00:00:00Z'), e('2026-12-30T00:00:00Z')];
  assert.equal(eventoInicial(lista, ahora)?.startsAt, '2026-12-30T00:00:00Z');
});

test('el de anoche sigue al frente; sin próximos, el último; sin eventos, nada', () => {
  assert.equal(
    eventoInicial([e('2026-12-27T02:00:00Z'), e('2027-01-05T00:00:00Z')], ahora)?.startsAt,
    '2026-12-27T02:00:00Z'
  );
  assert.equal(
    eventoInicial([e('2025-01-01T00:00:00Z'), e('2026-05-01T00:00:00Z')], ahora)?.startsAt,
    '2026-05-01T00:00:00Z'
  );
  assert.equal(eventoInicial([], ahora), null);
});
