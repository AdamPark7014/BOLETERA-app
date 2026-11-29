import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { BuyerTypesService } from './buyer-types.service';
import { ArtistsService, artistSlugBase, readArtistInput } from './artists.service';

const audit = { log: jest.fn().mockResolvedValue(undefined) };

describe('BuyerTypesService · empresa y validación', () => {
  function make(eventOrg: string | null) {
    const prisma = {
      event: {
        findFirst: jest.fn(({ where }: { where: { organizationId: string } }) =>
          Promise.resolve(
            eventOrg && where.organizationId === eventOrg
              ? { id: 'evt-1', offers: [{ id: 'platea' }, { id: 'general' }] }
              : null
          )
        ),
      },
      eventBuyerType: {
        create: jest.fn(({ data }) => Promise.resolve({ id: 't1', ...data })),
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      orderItem: { groupBy: jest.fn().mockResolvedValue([]) },
    };
    return { prisma, service: new BuyerTypesService(prisma as never, audit as never) };
  }

  it('otra organización no ve ni crea tipos en el evento', async () => {
    const { service } = make('org-a');
    await expect(service.list('evt-1', 'org-b')).rejects.toThrow(NotFoundException);
    await expect(
      service.create('evt-1', 'org-b', { name: 'Niño', discountPercent: 50 })
    ).rejects.toThrow(NotFoundException);
  });

  it('crea con zonas del evento y deja rastro en bitácora', async () => {
    const { service, prisma } = make('org-a');
    const created = await service.create(
      'evt-1',
      'org-a',
      { name: 'INAPAM', discountPercent: 30, offerIds: ['platea'], doorNote: 'Credencial' },
      'user-1'
    );
    expect(created).toMatchObject({ name: 'INAPAM', discountPercent: 30, offerIds: ['platea'] });
    expect(prisma.eventBuyerType.create.mock.calls[0][0].data.eventId).toBe('evt-1');
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'event.buyer_type_created', organizationId: 'org-a' })
    );
  });

  it('rechaza zonas de otro evento', async () => {
    const { service } = make('org-a');
    await expect(
      service.create('evt-1', 'org-a', { name: 'Niño', discountPercent: 50, offerIds: ['ajena'] })
    ).rejects.toThrow(BadRequestException);
  });

  it('editar o borrar un tipo que no es del evento da 404', async () => {
    const { service } = make('org-a');
    await expect(service.update('evt-1', 'nope', 'org-a', { isActive: false })).rejects.toThrow(
      NotFoundException
    );
    await expect(service.remove('evt-1', 'nope', 'org-a')).rejects.toThrow(NotFoundException);
  });
});

describe('ArtistsService · empresa, slug y reglas', () => {
  it('slug legible sin acentos', () => {
    expect(artistSlugBase('Banda MS de Sergio Lizárraga')).toBe('banda-ms-de-sergio-lizarraga');
    expect(artistSlugBase('¡¡!!')).toBe('artista');
  });

  it('valida datos y convierte @usuario de Instagram en enlace', () => {
    expect(readArtistInput({ name: 'Mon Laferte', instagram: '@monlaferte' }, false)).toMatchObject(
      {
        name: 'Mon Laferte',
        instagram: 'https://instagram.com/monlaferte',
      }
    );
    expect(() => readArtistInput({ name: 'X' }, false)).toThrow('2 a 80');
    expect(() => readArtistInput({ name: 'Banda', website: 'ftp://x' }, false)).toThrow('https://');
  });

  it('crea con slug libre y en la organización del token', async () => {
    const prisma = {
      artist: {
        findUnique: jest.fn().mockResolvedValueOnce({ id: 'otro' }).mockResolvedValueOnce(null),
        create: jest.fn(({ data }) => Promise.resolve({ id: 'a1', ...data })),
      },
    };
    const service = new ArtistsService(prisma as never, audit as never);
    const created = await service.create('org-a', { name: 'Banda Uno' });
    expect(created).toMatchObject({ slug: 'banda-uno-2', organizationId: 'org-a' });
  });

  it('no borra un artista con eventos y no asigna artistas de otra organización', async () => {
    const prisma = {
      artist: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 'a1', name: 'Banda Uno', _count: { events: 2 } }),
        count: jest.fn().mockResolvedValue(1),
      },
      event: { findFirst: jest.fn().mockResolvedValue({ id: 'evt-1' }) },
    };
    const service = new ArtistsService(prisma as never, audit as never);
    await expect(service.remove('org-a', 'a1')).rejects.toThrow(ConflictException);
    await expect(
      service.setEventArtists('evt-1', 'org-a', [{ artistId: 'a1' }, { artistId: 'de-otra-org' }])
    ).rejects.toThrow('no es de tu organización');
    await expect(
      service.setEventArtists('evt-1', 'org-a', [{ artistId: 'a1' }, { artistId: 'a1' }])
    ).rejects.toThrow('repetido');
  });
});
