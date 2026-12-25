import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jsonLdSeguro } from './json-ld.ts';

test('jsonLdSeguro: un nombre no puede cerrar la etiqueta y el dato sigue igual', () => {
  const datos = { name: '</script><script>alert(1)</script>' };
  const texto = jsonLdSeguro(datos);
  assert.equal(texto.includes('<'), false);
  assert.deepEqual(JSON.parse(texto), datos);
});
