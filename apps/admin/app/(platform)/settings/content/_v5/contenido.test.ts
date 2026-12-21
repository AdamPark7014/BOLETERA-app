import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cuerpoDe,
  enlaceValido,
  huella,
  leerContenido,
  primerProblema,
  problemasDe,
  resumenDeCambios,
  whatsappEtiqueta,
  whatsappNormalizado,
} from './contenido.ts';

const crudo = () => ({
  heroSlides: [
    { url: 'https://ejemplo.mx/a.jpg', label: 'Daniel Boaventura', alt: 'En el escenario' },
    { url: '', label: 'sin url', alt: '' },
  ],
  curatedCards: [
    {
      title: 'Conciertos',
      subtitle: 'Los más esperados',
      href: '/eventos?categoria=conciertos',
      image: 'https://e.mx/c.jpg',
    },
    { title: '', subtitle: 'sin título', href: '/x', image: 'https://e.mx/x.jpg' },
  ],
  cityImages: { Puebla: 'https://e.mx/p.jpg', Monterrey: '' },
  heroHeadline: 'Vive los eventos',
  heroSubcopy: 'Boletos oficiales',
  supportWhatsapp: '522221234567',
});

test('se lee el contenido y se descartan filas sin enlace o sin título', () => {
  const c = leerContenido(crudo());
  assert.equal(c.portada.length, 1);
  assert.equal(c.tarjetas.length, 1);
  assert.deepEqual(c.ciudades, [{ city: 'Puebla', url: 'https://e.mx/p.jpg' }]);
  assert.equal(c.titular, 'Vive los eventos');
  assert.deepEqual(leerContenido(null).portada, []);
});

test('el cuerpo no manda textos opcionales vacíos y arma las ciudades como mapa', () => {
  const c = leerContenido(crudo());
  const cuerpo = cuerpoDe({ ...c, titular: '  ', whatsapp: '' });
  assert.equal('heroHeadline' in cuerpo, false);
  assert.equal('supportWhatsapp' in cuerpo, false);
  assert.deepEqual(cuerpo.cityImages, { Puebla: 'https://e.mx/p.jpg' });
  assert.equal(huella(c), huella(leerContenido(crudo())));
  assert.notEqual(huella(c), huella({ ...c, subtitulo: 'otro' }));
});

test('el WhatsApp se entiende como lo entiende la API', () => {
  assert.equal(whatsappNormalizado('222 123 4567'), '522221234567');
  assert.equal(whatsappNormalizado('+52 1 222 123 4567'), '522221234567');
  assert.equal(whatsappNormalizado('12345'), null);
  assert.equal(whatsappEtiqueta('522221234567'), '+52 222 123 4567');
  assert.equal(whatsappEtiqueta('2221234567'), '+52 222 123 4567');
  assert.equal(whatsappEtiqueta(''), '—');
});

test('solo se aceptan direcciones web o rutas del sitio', () => {
  assert.equal(enlaceValido('https://ejemplo.mx/a.jpg'), true);
  assert.equal(enlaceValido('/eventos?categoria=teatro'), true);
  assert.equal(enlaceValido('javascript:alert(1)'), false);
  assert.equal(enlaceValido('//otro.com/x'), false);
  assert.equal(enlaceValido('ejemplo.mx/a.jpg'), false);
  assert.equal(enlaceValido('   '), false);
});

test('los problemas salen junto al campo y el resumen cuenta los demás', () => {
  const c = leerContenido(crudo());
  assert.deepEqual(problemasDe(c), {});
  const roto = {
    ...c,
    whatsapp: '123',
    portada: [{ url: 'ftp://x', label: '', alt: '' }],
    tarjetas: [{ title: '', subtitle: '', href: 'javascript:x', image: '' }],
  };
  const p = problemasDe(roto);
  assert.ok(
    p.whatsapp &&
      p['portada.0.url'] &&
      p['tarjeta.0.title'] &&
      p['tarjeta.0.href'] &&
      p['tarjeta.0.image']
  );
  assert.match(primerProblema(p) ?? '', /Faltan 4 más/);
  assert.equal(primerProblema({}), null);
  assert.ok(problemasDe({ ...c, portada: [] }).portada);
});

test('el resumen dice qué parte cambió', () => {
  const c = leerContenido(crudo());
  assert.equal(resumenDeCambios(c, { ...c, titular: 'Otro' }), 'Se actualizó: portada');
  assert.equal(
    resumenDeCambios(c, { ...c, whatsapp: '2229998888', ciudades: [] }),
    'Se actualizó: WhatsApp, fotos por ciudad'
  );
  assert.equal(resumenDeCambios(c, c), 'Contenido guardado');
});
