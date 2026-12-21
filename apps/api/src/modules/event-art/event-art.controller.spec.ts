import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { NotFoundException } from '@nestjs/common';
import { EventArtController } from './event-art.controller';
import type { EventArtService } from './event-art.service';

function fakeRes() {
  const sent: { body?: Buffer; headers: Record<string, string> } = { headers: {} };
  const res = {
    setHeader: (k: string, v: string) => {
      sent.headers[k] = v;
    },
    send: (b: Buffer) => {
      sent.body = b;
    },
  };
  return { res: res as never, sent };
}

describe('EventArtController · foto original', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'bt-art-ctl-'));
    process.env.ART_DIR = dir;
  });
  afterEach(() => {
    delete process.env.ART_DIR;
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      // carpeta temporal del sistema
    }
  });

  it('entrega la foto original reducida a 1280 px y solo a quien tiene el evento', async () => {
    const setId = 'abcdefghij1234567890';
    mkdirSync(join(dir, setId), { recursive: true });
    const big = await sharp({
      create: { width: 3000, height: 2000, channels: 3, background: '#223' },
    })
      .jpeg()
      .toBuffer();
    writeFileSync(join(dir, setId, 'source.jpg'), big);
    const art = { artworkOf: jest.fn().mockResolvedValue({ id: setId }) };
    const controller = new EventArtController(art as unknown as EventArtService);
    const { res, sent } = fakeRes();
    await controller.sourceImage('org1', 'ev1', res);
    expect(art.artworkOf).toHaveBeenCalledWith('org1', 'ev1');
    expect(sent.headers['Content-Type']).toBe('image/jpeg');
    const meta = await sharp(sent.body!).metadata();
    expect(meta.width).toBe(1280);
    expect(meta.height).toBe(853);
  });

  it('un evento de otra organización o sin foto guardada da 404', async () => {
    const art = { artworkOf: jest.fn() };
    const controller = new EventArtController(art as unknown as EventArtService);
    const { res } = fakeRes();
    art.artworkOf.mockResolvedValueOnce(undefined);
    await expect(controller.sourceImage('org2', 'ev1', res)).rejects.toBeInstanceOf(
      NotFoundException
    );
    art.artworkOf.mockResolvedValueOnce({ id: 'abcdefghij1234567891' });
    await expect(controller.sourceImage('org1', 'ev1', res)).rejects.toBeInstanceOf(
      NotFoundException
    );
    art.artworkOf.mockResolvedValueOnce(null);
    await expect(controller.sourceImage('org1', 'ev1', res)).rejects.toBeInstanceOf(
      NotFoundException
    );
  });
});
