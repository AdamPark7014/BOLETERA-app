import { Prisma } from '@prisma/client';
import { isLocalDatabase, ownsImage, parseArgs, runBackfill } from './art-backfill';

const events = [
  { id: 'e1', organizationId: 'o1', title: 'Sin imagen', image: null },
  {
    id: 'e2',
    organizationId: 'o1',
    title: 'Cartel del promotor',
    image: 'https://cdn.promotor.mx/cartel.jpg',
  },
  { id: 'e3', organizationId: 'o2', title: 'Cartel viejo nuestro', image: '/media/posters/x.jpg' },
];

function fakes() {
  const eventFind = jest.fn().mockResolvedValue(events);
  const artistFind = jest
    .fn()
    .mockResolvedValue([{ id: 'a1', organizationId: 'o1', name: 'Artista', image: null }]);
  const buildForEvent = jest.fn().mockImplementation(async (_o: string, id: string) => ({
    artwork: id === 'e3' ? null : { v: 1 },
    notes: id === 'e3' ? ['No se pudo'] : [],
  }));
  const buildForArtist = jest.fn().mockResolvedValue({ artwork: { v: 1 }, notes: [] });
  return {
    db: { event: { findMany: eventFind }, artist: { findMany: artistFind } },
    builder: { buildForEvent, buildForArtist },
    eventFind,
    artistFind,
    buildForEvent,
    buildForArtist,
  };
}

describe('art-backfill', () => {
  it('por omisión solo mira: no genera nada y dice qué haría y qué respeta', async () => {
    const f = fakes();
    const report = await runBackfill(f.db, f.builder, { apply: false });
    expect(report.dryRun).toBe(true);
    expect(report.toBuild).toBe(2);
    expect(report.respected).toBe(1);
    expect(report.rows.find((r) => r.id === 'e2')?.action).toBe('respetar');
    expect(f.buildForEvent).not.toHaveBeenCalled();
    expect(f.buildForArtist).not.toHaveBeenCalled();
    expect(f.artistFind).not.toHaveBeenCalled();
  });

  it('solo toma los que no tienen arte y, por omisión, los eventos vigentes', async () => {
    const f = fakes();
    await runBackfill(f.db, f.builder, { apply: false, orgId: 'o1', limit: 5 });
    const args = f.eventFind.mock.calls[0][0];
    expect(args.where.artwork).toEqual({ equals: Prisma.DbNull });
    expect(args.where.organizationId).toBe('o1');
    expect(args.where.status.in).toEqual(['DRAFT', 'SCHEDULED', 'LIVE', 'RESCHEDULED']);
    expect(args.take).toBe(5);
    await runBackfill(f.db, f.builder, { apply: false, allStatus: true });
    expect(f.eventFind.mock.calls[1][0].where.status).toBeUndefined();
  });

  it('con apply genera uno por uno con pausa, respeta la imagen del promotor y cuenta fallas', async () => {
    const f = fakes();
    const sleeps: number[] = [];
    const report = await runBackfill(
      f.db,
      f.builder,
      { apply: true, artists: true, pauseMs: 1234 },
      async (ms) => {
        sleeps.push(ms);
      }
    );
    expect(f.buildForEvent.mock.calls.map((c) => c[1])).toEqual(['e1', 'e3']);
    expect(f.buildForArtist).toHaveBeenCalledWith('o1', 'a1');
    expect(report.built).toBe(2);
    expect(report.failed).toBe(1);
    expect(report.rows.find((r) => r.id === 'e3')).toMatchObject({
      result: 'sin-arte',
      note: 'No se pudo',
    });
    expect(sleeps).toEqual([1234, 1234]);
  });

  it('un error de un evento no detiene a los demás', async () => {
    const f = fakes();
    f.buildForEvent.mockRejectedValueOnce(new Error('sin red'));
    const report = await runBackfill(f.db, f.builder, { apply: true, pauseMs: 0 });
    expect(report.rows.find((r) => r.id === 'e1')).toMatchObject({
      result: 'error',
      note: 'sin red',
    });
    expect(f.buildForEvent).toHaveBeenCalledTimes(2);
  });

  it('lee las opciones de la línea de comandos', () => {
    expect(parseArgs([])).toMatchObject({ apply: false });
    expect(
      parseArgs(['--apply', '--org', 'o9', '--limit', '7', '--artists', '--pause-ms', '500'])
    ).toMatchObject({
      apply: true,
      orgId: 'o9',
      limit: 7,
      artists: true,
      pauseMs: 500,
    });
    expect(parseArgs(['--apply', '--dry-run']).apply).toBe(false);
    expect(ownsImage('/media/art/x.jpg')).toBe(true);
    expect(ownsImage('https://otro.com/a.jpg')).toBe(false);
  });

  it('--apply solo se permite contra la base local', () => {
    expect(isLocalDatabase('postgresql://u:p@127.0.0.1:5432/boletera')).toBe(true);
    expect(isLocalDatabase('postgresql://u:p@localhost:5432/boletera?schema=public')).toBe(true);
    expect(isLocalDatabase('postgresql://u:p@[::1]:5432/boletera')).toBe(true);
    expect(isLocalDatabase('postgresql://u:p@db.produccion.example.com:5432/boletera')).toBe(false);
    expect(isLocalDatabase('postgresql://u:p@10.0.0.5:5432/boletera')).toBe(false);
    expect(isLocalDatabase('basura')).toBe(false);
    expect(isLocalDatabase(undefined)).toBe(false);
  });
});
