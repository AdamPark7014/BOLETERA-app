import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ResaleOfferStatus, ResaleStatus } from '@prisma/client';
import { Decimal } from '@prisma/client/runtime/library';
import { ResaleService } from './resale.service';

/**
 * Reventa: solo el dueño publica y solo el vendedor acepta, rechaza o cancela.
 * Antes cualquiera con sesión podía publicar un boleto ajeno por su código,
 * ofertar $1 y aceptarse la oferta.
 */
describe('ResaleService · dueño del boleto y del anuncio', () => {
  const ticket = {
    id: 't1',
    status: 'SOLD',
    orderItemId: 'oi1',
    buyerEmail: 'Duena@Ejemplo.mx',
    orderItem: { order: { userId: 'u-duena' } },
    offer: { basePrice: new Decimal(500) },
    event: {
      id: 'e1',
      allowResale: true,
      organization: { resaleCommission: null, settings: null },
    },
  };

  function build() {
    const ticketUpdate = jest.fn().mockResolvedValue({ id: 't1' });
    const tx = {
      resaleOffer: { update: jest.fn() },
      resaleListing: { update: jest.fn() },
      ticket: { update: ticketUpdate },
      order: { create: jest.fn().mockResolvedValue({ id: 'o1' }) },
    };
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          email: 'duena@ejemplo.mx',
          emailVerified: true,
          role: 'CUSTOMER',
        }),
      },
      ticket: {
        findUnique: jest.fn().mockResolvedValue(ticket),
        findFirst: jest.fn().mockResolvedValue(ticket),
        update: jest.fn(),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      resaleListing: {
        create: jest.fn().mockResolvedValue({ id: 'l1' }),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
      resaleOffer: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'of1',
          listingId: 'l1',
          status: ResaleOfferStatus.PENDING,
          buyerId: 'u-otro',
          buyerEmail: 'otro@ejemplo.mx',
          offerPrice: new Decimal(1),
          listing: {
            sellerId: 'u-duena',
            status: ResaleStatus.ACTIVE,
            ticketId: 't1',
            fee: new Decimal(0),
            currency: 'MXN',
            ticket: { eventId: 'e1', event: { organizationId: 'org1' } },
          },
        }),
        update: jest.fn(),
        create: jest.fn(),
      },
      ticketTransfer: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    };
    return { service: new ResaleService(prisma as never), prisma, ticketUpdate };
  }

  it('un tercero no puede publicar un boleto ajeno por su código', async () => {
    const { service, prisma } = build();
    await expect(
      service.createListing({
        ticketCode: 'BLT-1',
        askingPrice: 500,
        sellerId: 'u-otro',
        sellerEmail: 'otro@ejemplo.mx',
      })
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.resaleListing.create).not.toHaveBeenCalled();
  });

  it('la dueña publica por su cuenta; por correo solo si la compra fue de invitada', async () => {
    const { service, prisma } = build();
    await service.createListing({ ticketId: 't1', askingPrice: 500, sellerId: 'u-duena' });
    // La orden tiene dueña: otra cuenta con el mismo correo (en otras mayúsculas) no publica.
    await expect(
      service.createListing({
        ticketId: 't1',
        askingPrice: 500,
        sellerId: 'u-invitada',
        sellerEmail: 'duena@ejemplo.mx',
      })
    ).rejects.toBeInstanceOf(ForbiddenException);
    // Compra de invitada (sin cuenta en la orden): con el correo sin verificar no basta.
    prisma.ticket.findUnique.mockResolvedValueOnce({
      ...ticket,
      orderItem: { order: { userId: null } },
    });
    prisma.user.findUnique.mockResolvedValueOnce({
      email: 'duena@ejemplo.mx',
      emailVerified: false,
      role: 'CUSTOMER',
    });
    await expect(
      service.createListing({ ticketId: 't1', askingPrice: 500, sellerId: 'u-invitada' })
    ).rejects.toBeInstanceOf(ForbiddenException);
    // Verificado, publica quien tenga ese correo.
    prisma.ticket.findUnique.mockResolvedValueOnce({
      ...ticket,
      orderItem: { order: { userId: null } },
    });
    await service.createListing({
      ticketId: 't1',
      askingPrice: 500,
      sellerId: 'u-invitada',
      sellerEmail: 'duena@ejemplo.mx',
    });
    expect(prisma.resaleListing.create).toHaveBeenCalledTimes(2);
  });

  it('quien ya regaló el boleto no lo puede revender', async () => {
    const { service, prisma } = build();
    prisma.ticketTransfer.findFirst.mockResolvedValueOnce({ toUserId: 'u-nuevo' });
    await expect(
      service.createListing({ ticketId: 't1', askingPrice: 500, sellerId: 'u-duena' })
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('código como objeto de Prisma: 400', async () => {
    const { service, prisma } = build();
    await expect(
      service.createListing({
        ticketCode: { startsWith: 'BLT-' } as never,
        askingPrice: 500,
        sellerId: 'u-otro',
      })
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.ticket.findFirst).not.toHaveBeenCalled();
  });

  it('si el boleto cambió al publicar, el anuncio se retira', async () => {
    const { service, prisma } = build();
    prisma.ticket.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      service.createListing({ ticketId: 't1', askingPrice: 500, sellerId: 'u-duena' })
    ).rejects.toThrow(/cambió/);
    expect(prisma.resaleListing.update).toHaveBeenCalledWith({
      where: { id: 'l1' },
      data: { status: ResaleStatus.CANCELLED },
    });
  });

  it('con las ofertas abiertas, quien vende no recibe el código nuevo del boleto', async () => {
    process.env.RESALE_OFFERS_ENABLED = '1';
    try {
      const { service, ticketUpdate } = build();
      ticketUpdate.mockResolvedValue({ id: 't1', code: 'BLT-NUEVO', offerId: 'o', keyEpoch: 1 });
      const result = await service.acceptOffer('of1', 'u-duena');
      expect(JSON.stringify(result)).not.toContain('BLT-NUEVO');
      expect(result.transferTicket).toMatchObject({ id: 't1', code: null, transferred: true });
    } finally {
      delete process.env.RESALE_OFFERS_ENABLED;
    }
  });

  it('solo el vendedor acepta; aceptar sin cobro está cerrado', async () => {
    const { service, ticketUpdate } = build();
    await expect(service.acceptOffer('of1', 'u-otro')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.acceptOffer('of1', 'u-duena')).rejects.toBeInstanceOf(ForbiddenException);
    expect(ticketUpdate).not.toHaveBeenCalled();
  });

  it('solo el vendedor rechaza o cancela, y nadie oferta por lo suyo', async () => {
    const { service, prisma } = build();
    prisma.resaleOffer.findUnique.mockResolvedValueOnce({
      id: 'of1',
      listing: { sellerId: 'u-duena' },
    });
    await expect(service.rejectOffer('of1', 'u-otro')).rejects.toBeInstanceOf(ForbiddenException);

    prisma.resaleListing.findUnique.mockResolvedValueOnce({
      id: 'l1',
      sellerId: 'u-duena',
      status: ResaleStatus.ACTIVE,
      ticketId: 't1',
    });
    await expect(service.cancelListing('l1', 'u-otro')).rejects.toBeInstanceOf(ForbiddenException);

    prisma.resaleListing.findUnique.mockResolvedValueOnce({
      id: 'l1',
      sellerId: 'u-duena',
      status: ResaleStatus.ACTIVE,
      askingPrice: new Decimal(500),
    });
    await expect(
      service.makeOffer({
        listingId: 'l1',
        offerPrice: 1,
        buyerId: 'u-duena',
        buyerEmail: 'duena@ejemplo.mx',
      })
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  describe('retirar el anuncio', () => {
    function withListing(paying: number, cancelled: number) {
      const { service, prisma } = build();
      const tx = {
        resaleCheckout: { count: jest.fn().mockResolvedValue(paying) },
        resaleListing: { updateMany: jest.fn().mockResolvedValue({ count: cancelled }) },
        ticket: { update: jest.fn() },
      };
      prisma.resaleListing.findUnique.mockResolvedValue({
        id: 'l1',
        sellerId: 'u-duena',
        status: ResaleStatus.ACTIVE,
        ticketId: 't1',
      });
      (prisma as unknown as { $transaction: unknown }).$transaction = (
        fn: (t: typeof tx) => unknown
      ) => fn(tx);
      return { service, tx };
    }

    it('no se puede mientras alguien lo está pagando', async () => {
      const { service, tx } = withListing(1, 1);
      await expect(service.cancelListing('l1', 'u-duena')).rejects.toThrow('Alguien está pagando');
      expect(tx.resaleListing.updateMany).not.toHaveBeenCalled();
      expect(tx.ticket.update).not.toHaveBeenCalled();
    });

    it('si se vendió en ese instante, no lo pisa ni toca el boleto', async () => {
      const { service, tx } = withListing(0, 0);
      await expect(service.cancelListing('l1', 'u-duena')).rejects.toThrow('ya no está activo');
      expect(tx.ticket.update).not.toHaveBeenCalled();
    });

    it('sin nadie pagando, lo retira y regresa el boleto', async () => {
      const { service, tx } = withListing(0, 1);
      await service.cancelListing('l1', 'u-duena');
      expect(tx.ticket.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: { status: 'SOLD', resalePrice: null } })
      );
    });
  });
});
