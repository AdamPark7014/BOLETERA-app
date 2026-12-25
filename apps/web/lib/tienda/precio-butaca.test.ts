import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { precioFinal } from './ficha.ts';
import { textoAccion, textoPrecio } from '../../../../packages/venue-3d/src/precio.ts';
import { formatTicketAmount } from '../../../../packages/ui/src/lib/format.ts';

// Lo que manda el API para una zona de $950 con cargo e IVA, y lo que cotiza `calculate-cart` por una butaca.
const oferta = { basePrice: '950', allInPrice: 1060.2 };
const cotizacion = { total: '1060.20' };

test('la etiqueta del 3D, el plano 2D y el resumen dicen el mismo precio de la butaca', () => {
  const final = precioFinal(oferta);
  assert.equal(textoPrecio(final), formatTicketAmount(final));
  assert.equal(textoPrecio(final), formatTicketAmount(Number(cotizacion.total)));
  assert.notEqual(textoPrecio(final), textoPrecio(Number(oferta.basePrice)));
});

test('el 2D y el 3D toman el precio de la misma función, el final del API', () => {
  const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), 'utf8');
  assert.match(
    leer('../../app/events/[slug]/EventPurchaseClient.tsx'),
    /price: offer \? precioFinal\(offer\) : undefined/
  );
  assert.match(
    leer('../../components/SeatMapViewer.tsx'),
    /return offer \? precioFinal\(offer\) : 0;/
  );
});

test('en pantalla táctil la etiqueta dice «Toca»', () => {
  assert.equal(textoAccion(true, false), 'Toca para elegir');
  assert.equal(textoAccion(true, true), 'Toca para quitar');
  assert.equal(textoAccion(false, false), 'Clic para elegir');
});
