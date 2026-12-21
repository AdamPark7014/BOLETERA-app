import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ACCION_ACCESO_OCUPADO_BOLETOS,
  ACCION_ACCESO_OCUPADO_ORDEN,
  ACCION_ACCESO_OCUPADO_REVISAR,
  TEXTO_ACCESO_OCUPADO,
} from './conflicto-orden.ts';

/**
 * Regla de la tienda (coordinador, 21-12): «no se cobró» / «ningún cargo» solo puede decirse cuando el SERVIDOR lo
 * confirma (orden FAILED o CANCELLED, pasarela demo). Un 409, un `?result=cancel`, un temporizador del navegador o
 * un intento anterior en curso no lo prueban: ahí se dice «sigue en proceso, revisa Mis boletos».
 *
 * Esta prueba recorre el código de la tienda y falla si aparece una de esas frases fuera de los lugares revisados.
 * Para añadir una, hay que explicar en `PERMITIDAS` qué confirma el servidor en ese punto.
 */
const raiz = fileURLToPath(new URL('../../', import.meta.url));

const FRASES = [/no se (te )?cobr[óo]/i, /no se (te )?ha cobrado/i, /ning[úu]n cargo/i];

/** archivo → { veces, porqué lo confirma el servidor } */
const PERMITIDAS: Record<string, { veces: number; porque: string }> = {
  'app/checkout/page.tsx': {
    veces: 1,
    porque: 'Aviso de modo demostración: la pasarela demo la declara el servidor y no cobra.',
  },
  'app/orders/[publicId]/pago/page.tsx': {
    veces: 2,
    porque:
      'El de «Pago cancelado» solo sale con `cargoDescartado` (pasarela demo, orden FAILED o CANCELLED según el servidor); ' +
      'el de «Tu tarjeta no pasó» solo con orderMeta.status === FAILED.',
  },
  'app/resale/pago/[publicId]/page.tsx': {
    veces: 1,
    porque: 'Solo con checkout.status === FAILED (el servidor da el pago por rechazado).',
  },
  'components/inicio/PagoCheckout.tsx': {
    veces: 1,
    porque: 'Solo con compra.status === FAILED (el servidor da el pago por rechazado).',
  },
};

function archivos(dir: string): string[] {
  return (readdirSync(dir, { recursive: true, encoding: 'utf8' }) as string[])
    .map((r) => r.replaceAll('\\', '/'))
    .filter((r) => /\.(ts|tsx)$/.test(r) && !/\.test\.tsx?$/.test(r))
    .filter((r) => !r.includes('node_modules/') && !r.includes('.next'));
}

function coincidencias(texto: string): number {
  return texto
    .split(/\r?\n/)
    .filter((linea) => !/^\s*(\/\/|\*|\/\*)/.test(linea))
    .reduce((n, linea) => n + (FRASES.some((f) => f.test(linea)) ? 1 : 0), 0);
}

test('ningún mensaje promete «no se cobró» sin que el servidor lo confirme', () => {
  const encontrados: Record<string, number> = {};
  for (const carpeta of ['app', 'components', 'lib']) {
    for (const rel of archivos(`${raiz}${carpeta}`)) {
      const ruta = `${carpeta}/${rel}`;
      const n = coincidencias(readFileSync(`${raiz}${ruta}`, 'utf8'));
      if (n > 0) encontrados[ruta] = n;
    }
  }
  const esperados = Object.fromEntries(Object.entries(PERMITIDAS).map(([k, v]) => [k, v.veces]));
  assert.deepEqual(
    encontrados,
    esperados,
    'Hay un mensaje nuevo (o uno quitado) que habla de «no se cobró»/«ningún cargo»: justifícalo en PERMITIDAS'
  );
});

test('el aviso de «compra anterior en proceso» dice lo que debe y no afirma nada del cobro', () => {
  assert.equal(
    TEXTO_ACCESO_OCUPADO,
    'Tu compra anterior sigue en proceso. Revisa Mis boletos antes de volver a pagar.'
  );
  for (const frase of FRASES) assert.doesNotMatch(TEXTO_ACCESO_OCUPADO, frase);
  assert.equal(ACCION_ACCESO_OCUPADO_REVISAR, 'Revisar otra vez');
  assert.equal(ACCION_ACCESO_OCUPADO_BOLETOS, 'Ir a Mis boletos');
  assert.equal(ACCION_ACCESO_OCUPADO_ORDEN, 'Ver mi compra');
});

test('la traducción de errores usa ese texto para ORDER_ACCESS_BUSY', () => {
  const fuente = readFileSync(`${raiz}lib/api-errors.ts`, 'utf8');
  assert.match(fuente, /message: TEXTO_ACCESO_OCUPADO/);
});
