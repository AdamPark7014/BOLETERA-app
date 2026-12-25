import test from 'node:test';
import assert from 'node:assert/strict';
import { bajarPaginas } from './lista-puerta.ts';

type Entrada = { id: string; eventId: string };

/** El almacén del navegador y lo que contesta el servidor (un boleto por página), en memoria. */
function puerta() {
  const guardadas = new Map<string, Entrada>([['otro', { id: 'otro', eventId: 'ev2' }]]);
  const servidor = { vendidos: ['a', 'b', 'c'], cortarEnPagina: 0 };
  const bajar = () => {
    let n = 0;
    return bajarPaginas({
      maxPaginas: 10,
      pagina: async (cursor) => {
        n += 1;
        if (n === servidor.cortarEnPagina) throw new Error('sin señal');
        const desde = Number(cursor ?? 0);
        const entries = servidor.vendidos.slice(desde, desde + 1).map((id) => ({ id }));
        const sigue = desde + 1 < servidor.vendidos.length;
        return { entries, nextCursor: sigue ? String(desde + 1) : null };
      },
      guardar: async ({ entries }) => {
        for (const e of entries) guardadas.set(e.id, { ...e, eventId: 'ev1' });
      },
      quitarLoQueNoVino: async (vinieron) => {
        for (const e of [...guardadas.values()]) {
          if (e.eventId === 'ev1' && !vinieron.has(e.id)) guardadas.delete(e.id);
        }
      },
    });
  };
  /** Lo que la puerta sin red deja pasar es lo que sigue guardado. */
  return { servidor, bajar, enLista: (id: string) => guardadas.has(id) };
}

test('un boleto reembolsado deja de estar en la lista al volver a bajarla', async () => {
  const p = puerta();
  await p.bajar();
  assert.equal(p.enLista('b'), true);
  p.servidor.vendidos = ['a', 'c'];
  assert.deepEqual(await p.bajar(), { total: 2, completa: true });
  assert.equal(p.enLista('b'), false);
  assert.equal(p.enLista('a') && p.enLista('c'), true);
  // La lista de otra función no se toca.
  assert.equal(p.enLista('otro'), true);
});

test('una descarga cortada a la mitad no quita nada', async () => {
  const p = puerta();
  await p.bajar();
  p.servidor.vendidos = ['a', 'c'];
  p.servidor.cortarEnPagina = 2;
  await assert.rejects(p.bajar(), /sin señal/);
  for (const id of ['a', 'b', 'c']) assert.equal(p.enLista(id), true);
});

test('si la lista no cabe en el tope de páginas no se quita nada', async () => {
  const p = puerta();
  await p.bajar();
  p.servidor.vendidos = Array.from({ length: 12 }, (_, i) => `n${i}`);
  assert.deepEqual(await p.bajar(), { total: 10, completa: false });
  assert.equal(p.enLista('b'), true);
});
