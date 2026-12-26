import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { resolveArtFile } from './art-store';
import { ownsImage } from './art-backfill';
import { EventArtService, isOurs } from './event-art.service';
import { copyExternalImage, isExternalImage, isPromoterCopy, publicLookup } from './external-image';
import { UnsafeUrlError, isPrivateAddress } from './safe-fetch';

const publicIp = async () => ['93.184.216.34'];
const answer =
  (body: Buffer, type = 'image/png'): typeof fetch =>
  async () =>
    new Response(new Uint8Array(body), { status: 200, headers: { 'content-type': type } });
const photo = (width = 900, height = 600) =>
  sharp({ create: { width, height, channels: 3, background: '#884422' } })
    .withExif({ IFD0: { Copyright: 'dato-de-origen' } })
    .png()
    .toBuffer();

describe('imagen externa del promotor', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'bt-externa-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('la copia a /media, sin metadatos, y se sirve en los anchos de siempre', async () => {
    const opts = { dir, resolve: publicIp, fetchImpl: answer(await photo()) };
    const url = await copyExternalImage(' https://fotos.ejemplo.com/cartel.png?v=2 ', opts);
    expect(url).toMatch(/^\/media\/art\/externa-[0-9a-f]{12}\/web-clean\.jpg$/);
    const [, , , set, file] = url.split('/');
    const served = await resolveArtFile(set, file, undefined, dir);
    const meta = await sharp(served!.path).metadata();
    expect([meta.format, meta.width, meta.height, meta.exif]).toEqual([
      'jpeg',
      900,
      600,
      undefined,
    ]);
    expect((await resolveArtFile(set, 'web-clean.webp', 640, dir))?.contentType).toBe('image/webp');
    // El mismo contenido da la misma ruta y no deja otra carpeta ni temporales.
    expect(await copyExternalImage('https://otro.ejemplo.com/x', opts)).toBe(url);
    expect(readdirSync(dir)).toEqual([set]);
    expect(readdirSync(join(dir, set)).filter((f) => f.includes('.tmp'))).toEqual([]);
  });

  it('no baja de direcciones, puertos ni nombres internos', async () => {
    const fetchImpl = jest.fn(answer(await photo()));
    for (const url of [
      'http://fotos.ejemplo.com/a.png',
      'https://127.0.0.1/a.png',
      'https://[::1]/a.png',
      'https://2130706433/a.png',
      'https://localhost/a.png',
      'https://bt-redis/a.png',
      'https://fotos.ejemplo.com:6379/a.png',
      'https://u:p@fotos.ejemplo.com/a.png',
      'file:///etc/passwd',
    ])
      await expect(
        copyExternalImage(url, { dir, resolve: publicIp, fetchImpl })
      ).rejects.toBeInstanceOf(UnsafeUrlError);
    await expect(
      copyExternalImage('https://interno.ejemplo.com/a.png', {
        dir,
        resolve: async () => ['93.184.216.34', '10.0.0.8'],
        fetchImpl,
      })
    ).rejects.toThrow(/privada/);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(readdirSync(dir)).toEqual([]);
  });

  it('una redirección hacia adentro se corta', async () => {
    const fetchImpl = (async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'https://169.254.169.254/latest' },
      })) as typeof fetch;
    await expect(
      copyExternalImage('https://fotos.ejemplo.com/a.png', { dir, resolve: publicIp, fetchImpl })
    ).rejects.toThrow(/IP/);
  });

  it('la conexión revisa la dirección otra vez, aunque la primera revisión haya pasado', async () => {
    const error = await new Promise((done) =>
      publicLookup('localhost', { all: false }, (e) => done(e))
    );
    expect(error).toBeInstanceOf(UnsafeUrlError);
    // Sin `fetchImpl`: pasa por la conexión de verdad con un nombre que apunta a la propia máquina.
    await expect(
      copyExternalImage('https://a.localhost/a.png', { dir, resolve: publicIp })
    ).rejects.toThrow();
  });

  it('un archivo que dice ser imagen y no lo es no se guarda', async () => {
    await expect(
      copyExternalImage('https://fotos.ejemplo.com/a.png', {
        dir,
        resolve: publicIp,
        fetchImpl: answer(Buffer.from('<svg onload="alert(1)"/>')),
      })
    ).rejects.toThrow(/imagen válida/);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('la copia sigue siendo del promotor: ni el arte automático ni el relleno la pisan', () => {
    const copia = '/media/art/externa-0123456789ab/web-clean.jpg';
    expect(isPromoterCopy(copia)).toBe(true);
    expect(isExternalImage(copia)).toBe(false);
    expect(isOurs(copia, { aiArt: {} }, true)).toBe(false);
    expect(isOurs('https://fotos.ejemplo.com/a.png', {}, true)).toBe(false);
    expect(ownsImage(copia)).toBe(false);
    expect(isOurs('/media/art/abcd1234-k3x9/poster-titled.jpg', {}, false)).toBe(true);
  });

  it('direcciones que no son internet pública', () => {
    for (const ip of [
      '198.18.0.1',
      '192.0.0.8',
      '::ffff:7f00:1',
      '::ffff:127.0.0.1',
      '64:ff9b::7f00:1',
      '2002:7f00:1::',
      'fe90::1',
      'ff02::1',
      'no-es-ip',
    ])
      expect(isPrivateAddress(ip)).toBe(true);
    expect(isPrivateAddress('2606:4700::1111')).toBe(false);
  });
});

describe('copiar las imágenes externas de un evento', () => {
  it('si no se puede traer, el enlace se queda y guardar el evento no falla', async () => {
    const event = {
      image: 'https://10.0.0.1/a.png',
      bannerImage: '/media/art/abc-def/web-clean.jpg',
    };
    const updateMany = jest.fn();
    const prisma = { event: { findFirst: jest.fn(async () => event), updateMany } };
    const service = new EventArtService(prisma as never, {} as never);
    // No se pudo traer: el enlace se queda y no lanza.
    await expect(service.copyExternalImages('org1', 'e1')).resolves.toBe(0);
    expect(updateMany).not.toHaveBeenCalled();
    expect(prisma.event.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'e1', organizationId: 'org1' } })
    );
  });
});
