import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import sharp from 'sharp';
import { resolveArtFile } from './art-store';
import { EventArtController } from './event-art.controller';
import { decodeUpload, type EventArtService } from './event-art.service';
import { isPromoterCopy } from './external-image';

const imagen = (lado: number, alpha: number) =>
  sharp({
    create: { width: lado, height: lado, channels: 4, background: { r: 200, g: 30, b: 60, alpha } },
  })
    .png()
    .toBuffer();

const cuerpo = async (use: string, lado: number, alpha = 1) => ({
  use,
  mediaType: 'image/png',
  data: (await imagen(lado, alpha)).toString('base64'),
});

describe('foto de artista y logo subidos desde el teléfono', () => {
  let dir: string;
  const controller = new EventArtController({} as EventArtService);

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'bt-subida-'));
    process.env.ART_DIR = dir;
  });
  afterEach(() => {
    delete process.env.ART_DIR;
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  it('la foto del artista queda como JPG propio y el arte automático no la pisa', async () => {
    const { url } = await controller.uploadImage('PROMOTER', await cuerpo('artista', 600));
    expect(url).toMatch(/^\/media\/art\/externa-[0-9a-f]{12}\/web-clean\.jpg$/);
    expect(isPromoterCopy(url)).toBe(true);
  });

  it('un logo transparente conserva la transparencia y se puede servir', async () => {
    const { url } = await controller.uploadImage('ADMIN', await cuerpo('logo', 120, 0.2));
    expect(url).toMatch(/web-clean\.webp$/);
    const [, , , set, file] = url.split('/');
    const served = await resolveArtFile(set, file, undefined);
    expect(served?.contentType).toBe('image/webp');
    expect((await sharp(readFileSync(served!.path)).metadata()).hasAlpha).toBe(true);
    expect(await resolveArtFile(set, 'web-clean.jpg', undefined)).toBeNull();
  });

  it('una imagen del sitio la sube un administrador y nadie más', async () => {
    await expect(
      controller.uploadImage('PROMOTER', await cuerpo('sitio', 600))
    ).rejects.toBeInstanceOf(ForbiddenException);
    const { url } = await controller.uploadImage('ADMIN', await cuerpo('sitio', 600));
    expect(url).toMatch(/^\/media\/art\/externa-[0-9a-f]{12}\/web-clean\.jpg$/);
  });

  it('el logo solo lo cambia un administrador', async () => {
    await expect(
      controller.uploadImage('PROMOTER', await cuerpo('logo', 600))
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('lo que no es imagen, es muy chico o no dice para qué es se rechaza', async () => {
    const falso = {
      use: 'artista',
      mediaType: 'image/png',
      data: Buffer.from('<svg onload="alert(1)"/>').toString('base64'),
    };
    for (const malo of [falso, await cuerpo('artista', 50), await cuerpo('otro', 600), undefined])
      await expect(controller.uploadImage('ADMIN', malo)).rejects.toBeInstanceOf(
        BadRequestException
      );
    expect(decodeUpload({ mediaType: 'image/svg+xml', data: 'AAAA' })).toBeNull();
    expect(readdirSync(dir)).toEqual([]);
  });
});
