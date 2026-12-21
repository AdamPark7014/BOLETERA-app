import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  SIN_SOCIAL,
  accesoSocial,
  hayAccesoSocial,
  mensajeSocial,
  nombreProveedor,
} from './social.ts';

const ids = {
  googleClientId: 'web.apps.googleusercontent.com',
  appleServiceId: 'mx.ejemplo.web',
  appleRedirectUri: 'https://ejemplo.mx/login',
};

test('con el servidor activo y los identificadores de la web, salen los dos', () => {
  const a = accesoSocial({ google: true, apple: true }, ids);
  assert.deepEqual(a.google, { clientId: 'web.apps.googleusercontent.com' });
  assert.deepEqual(a.apple, {
    serviceId: 'mx.ejemplo.web',
    redirectUri: 'https://ejemplo.mx/login',
  });
  assert.equal(hayAccesoSocial(a), true);
});

test('si el servidor dice false o no manda el campo, no sale el botón', () => {
  assert.deepEqual(accesoSocial({ google: false, apple: false }, ids), SIN_SOCIAL);
  assert.deepEqual(accesoSocial(null, ids), SIN_SOCIAL);
  assert.deepEqual(accesoSocial(undefined, ids), SIN_SOCIAL);
  assert.deepEqual(accesoSocial({}, ids), SIN_SOCIAL);
  // Un valor que no sea el booleano `true` tampoco cuenta.
  assert.deepEqual(accesoSocial({ google: 'true', apple: 1 }, ids), SIN_SOCIAL);
});

test('sin los identificadores de la web no sale el botón aunque el servidor lo tenga activo', () => {
  assert.deepEqual(accesoSocial({ google: true, apple: true }, {}), SIN_SOCIAL);
  assert.deepEqual(
    accesoSocial({ google: true, apple: true }, { googleClientId: '   ', appleServiceId: 'x' }),
    SIN_SOCIAL
  );
  assert.equal(hayAccesoSocial(SIN_SOCIAL), false);
});

test('Apple pide el Service ID y la URL de retorno; Google puede salir solo', () => {
  const soloGoogle = accesoSocial(
    { google: true, apple: true },
    { googleClientId: ids.googleClientId, appleServiceId: ids.appleServiceId }
  );
  assert.ok(soloGoogle.google);
  assert.equal(soloGoogle.apple, null);
  assert.equal(hayAccesoSocial(soloGoogle), true);
});

test('un proveedor activo en el servidor y el otro no: sale solo el activo', () => {
  const a = accesoSocial({ google: false, apple: true }, ids);
  assert.equal(a.google, null);
  assert.ok(a.apple);
});

test('los mensajes de error van en español y no inventan nada', () => {
  assert.equal(nombreProveedor('apple'), 'Apple');
  assert.match(
    mensajeSocial('google', 503, 'SOCIAL_LOGIN_NOT_CONFIGURED', 'x'),
    /Google no está disponible/
  );
  assert.match(
    mensajeSocial('apple', 500, 'SOCIAL_LOGIN_NOT_CONFIGURED', ''),
    /Apple no está disponible/
  );
  assert.match(mensajeSocial('google', 429, null, null), /Demasiados intentos/);
  assert.equal(
    mensajeSocial(
      'google',
      401,
      'INVALID_ID_TOKEN',
      'No pudimos verificar tu cuenta de Google. Inténtalo de nuevo.'
    ),
    'No pudimos verificar tu cuenta de Google. Inténtalo de nuevo.'
  );
  assert.match(mensajeSocial('apple', 500, null, 'Internal error'), /No pudimos entrar con Apple/);
  assert.match(mensajeSocial('google', 0, null, undefined), /No pudimos entrar con Google/);
});
