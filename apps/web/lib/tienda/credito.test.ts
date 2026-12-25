import assert from 'node:assert/strict';
import { test } from 'node:test';
import { creditoLibre, urlDeLicencia, creditosDeEventos, licenciaEnCredito } from './credito.ts';

test('cada licencia Creative Commons tiene su página', () => {
  assert.equal(urlDeLicencia('CC BY-SA 4.0'), 'https://creativecommons.org/licenses/by-sa/4.0/');
  assert.equal(urlDeLicencia('CC BY 2.0'), 'https://creativecommons.org/licenses/by/2.0/');
  assert.equal(urlDeLicencia('CC0'), 'https://creativecommons.org/publicdomain/zero/1.0/');
  assert.equal(urlDeLicencia('Arte oficial'), null);
});

test('el crédito completo sale de los campos o del texto corto, y solo si hay original y licencia', () => {
  const url = 'https://commons.wikimedia.org/wiki/File:X.jpg';
  assert.deepEqual(creditoLibre({ credit: 'Ana · CC BY 2.0', pageUrl: url }), {
    autor: 'Ana',
    licencia: 'CC BY 2.0',
    licenciaUrl: 'https://creativecommons.org/licenses/by/2.0/',
    url,
  });
  assert.equal(creditoLibre({ author: 'Ana', license: 'CC0', pageUrl: url })?.autor, 'Ana');
  assert.equal(creditoLibre({ credit: 'Promotora X', pageUrl: url }), null);
  assert.equal(creditoLibre({ credit: 'Ana · CC BY 2.0' }), null);
});

test('créditos de eventos: uno por foto, sin «Foto:», con la licencia enlazable', () => {
  const lista = creditosDeEventos([
    { slug: 'a', title: 'A', artwork: { credit: 'Foto: Zoe · CC BY-SA 4.0 (ajustada)' } },
    { slug: 'b', title: 'B', artwork: { credit: 'Foto: Zoe · CC BY-SA 4.0 (ajustada)' } },
    { slug: 'c', title: 'C', artwork: { credit: 'Ana · CC0' } },
    { slug: 'd', title: 'D', artwork: null },
  ]);
  assert.deepEqual(
    lista.map((c) => [c.slug, c.credito]),
    [
      ['c', 'Ana · CC0'],
      ['a', 'Zoe · CC BY-SA 4.0 (ajustada)'],
    ]
  );
  assert.deepEqual(licenciaEnCredito(lista[1]!.credito), {
    antes: 'Zoe · ',
    licencia: 'CC BY-SA 4.0',
    url: 'https://creativecommons.org/licenses/by-sa/4.0/',
    despues: ' (ajustada)',
  });
  assert.equal(licenciaEnCredito('Cortesía de la producción'), null);
});
