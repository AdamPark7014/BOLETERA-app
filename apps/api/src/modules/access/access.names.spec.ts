import { doorNamesMatch, normalizeDoorName } from './access.names';

describe('Nombres de la puerta (admisión manual)', () => {
  it('ignora acentos, mayúsculas y espacios repetidos', () => {
    expect(doorNamesMatch('José Pérez', 'JOSE  PEREZ')).toBe(true);
    expect(doorNamesMatch('Ana María López', 'ana maria lopez')).toBe(true);
    expect(doorNamesMatch('Muñoz', 'Munoz')).toBe(true);
  });

  it('también cuando el acento está en lo que escribió la puerta y no en el boleto', () => {
    expect(doorNamesMatch('Jose Perez', 'José Pérez')).toBe(true);
  });

  it('sigue rechazando otra persona', () => {
    expect(doorNamesMatch('José Pérez', 'José Ramírez')).toBe(false);
    expect(doorNamesMatch('José Pérez', 'Jose')).toBe(false);
  });

  it('nunca coincide con un nombre vacío', () => {
    expect(doorNamesMatch('', '')).toBe(false);
    expect(doorNamesMatch(null, 'Ana')).toBe(false);
    expect(doorNamesMatch('Ana', '   ')).toBe(false);
  });

  it('quita también la tilde de la ñ y recorta los bordes', () => {
    expect(normalizeDoorName('  Ñandú  Núñez ')).toBe('nandu nunez');
  });
});

import { BadRequestException } from '@nestjs/common';
import { AccessService } from './access.service';

/** El servicio usa la misma comparación: el nombre del boleto lleva acento y el que escribió la puerta no. */
describe('AccessService · admisión manual sin acentos', () => {
  function build(buyerName: string | null) {
    const prisma = {
      event: { findUnique: jest.fn().mockResolvedValue({ organizationId: 'org-a' }) },
      ticket: {
        findFirst: jest.fn().mockResolvedValue({ id: 't1', code: 'BLT-1', buyerName }),
      },
    };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const service = new AccessService(prisma as never, audit as never);
    // La admisión termina en scanTicket (cubierto en otras pruebas): aquí solo se comprueba que se llega a él.
    const scan = jest.spyOn(service, 'scanTicket').mockResolvedValue({ ok: true } as never);
    return { service, scan, audit };
  }

  const base = {
    eventId: 'ev1',
    ticketId: 't1',
    scannedBy: 'u1',
    channel: 'MOBILE',
    scannerOrganizationId: 'org-a',
    scannerRole: 'SCANNER',
  };

  it('deja pasar «José Pérez» cuando la puerta escribió «jose perez»', async () => {
    const { service, scan, audit } = build('José Pérez');
    await service.confirmManualAdmit({ ...base, confirmedName: 'jose perez' });
    expect(scan).toHaveBeenCalledTimes(1);
    expect(audit.log).toHaveBeenCalledTimes(1);
  });

  it('sigue negando el paso con otro nombre y no llama al escaneo', async () => {
    const { service, scan } = build('José Pérez');
    await expect(
      service.confirmManualAdmit({ ...base, confirmedName: 'Pedro Pérez' })
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(scan).not.toHaveBeenCalled();
  });

  it('niega el paso si el boleto no tiene nombre', async () => {
    const { service, scan } = build(null);
    await expect(
      service.confirmManualAdmit({ ...base, confirmedName: 'Ana' })
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(scan).not.toHaveBeenCalled();
  });
});
