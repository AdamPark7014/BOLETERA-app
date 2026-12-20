import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { OrganizationService } from './organization.service';
import { AdminService } from '../admin/admin.service';
import { CampaignExecutionService } from '../campaign-execution/campaign-execution.service';
import { EventManagementService } from '../event-management/event-management.service';

/**
 * Auditoría 19-12-2026 (ronda 2): asignación masiva en organización y marca, y
 * campañas/precios que cruzaban organizaciones.
 */
describe('Organización: solo campos de la ficha', () => {
  function build() {
    const prisma = { organization: { update: jest.fn().mockResolvedValue({ id: 'org-a' }) } };
    const audit = { log: jest.fn() };
    const service = new OrganizationService(prisma as never, audit as never);
    return { service, prisma };
  }

  it('descarta kycStatus, settings, slug y cuenta bancaria', async () => {
    const { service, prisma } = build();
    await service.updateOrganization(
      'org-a',
      {
        name: 'Arena',
        kycStatus: 'APPROVED',
        settings: { managerPinHash: 'x' },
        slug: 'otra',
        bankAccountNumber: '123',
      } as never,
      'u1',
      'ADMIN'
    );
    expect(prisma.organization.update.mock.calls[0][0].data).toEqual({ name: 'Arena' });
  });

  it('las comisiones solo las cambia SUPER_ADMIN', async () => {
    const { service, prisma } = build();
    await expect(
      service.updateOrganization('org-a', { commissionRate: 0 }, 'u1', 'ADMIN')
    ).rejects.toBeInstanceOf(ForbiddenException);
    await service.updateOrganization('org-a', { commissionRate: 0.05 }, 'u0', 'SUPER_ADMIN');
    expect(prisma.organization.update.mock.calls[0][0].data).toEqual({ commissionRate: 0.05 });
  });
});

describe('Marca: sin dominio propio ni subdominios de la plataforma', () => {
  function build() {
    const prisma = { tenantTheme: { upsert: jest.fn().mockResolvedValue({}) } };
    const service = new AdminService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never
    );
    return { service, prisma };
  }

  it('descarta customDomain y otros campos', async () => {
    const { service, prisma } = build();
    await service.updateTheme('org-a', {
      primaryColor: '#112233',
      customDomain: 'boletos.otro.com',
      organizationId: 'org-b',
    } as never);
    expect(prisma.tenantTheme.upsert.mock.calls[0][0].update).toEqual({ primaryColor: '#112233' });
    expect(prisma.tenantTheme.upsert.mock.calls[0][0].create.organizationId).toBe('org-a');
  });

  it('rechaza subdominios reservados, colores y logos raros', async () => {
    const { service } = build();
    for (const bad of [
      { subdomain: 'admin' },
      { subdomain: 'api' },
      { subdomain: 'a.b' },
      { primaryColor: 'red;}' },
      { logoUrl: 'javascript:alert(1)' },
    ]) {
      await expect(service.updateTheme('org-a', bad)).rejects.toBeInstanceOf(BadRequestException);
    }
    await expect(service.updateTheme('org-a', { subdomain: 'Arena-Norte' })).resolves.toEqual({});
  });
});

describe('Campañas: solo las de mi organización y sin códigos en público', () => {
  const campaign = {
    id: 'camp_1',
    eventId: 'ev-b',
    name: 'Preventa',
    type: 'presale',
    status: 'ACTIVE',
    startsAt: new Date(Date.now() - 60_000).toISOString(),
    endsAt: new Date(Date.now() + 60_000).toISOString(),
    allocation: 10,
    quantityPerUser: 2,
    discountType: 'percentage',
    discountValue: 10,
    codes: ['PSSECRETO'],
  };

  it('pausar o exportar busca solo en eventos de la organización', async () => {
    const prisma = {
      event: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
    };
    const service = new CampaignExecutionService(prisma as never);
    await expect(service.pauseCampaign('camp_1', 'org-a')).rejects.toThrow(/not found/);
    await expect(service.exportPresaleCodesCsv('camp_1', 'org-a')).rejects.toThrow(/not found/);
    expect(prisma.event.findMany.mock.calls[0][0].where).toEqual({ organizationId: 'org-a' });
    expect(prisma.event.update).not.toHaveBeenCalled();
    // Sin alcance explícito no se busca en ningún lado.
    await expect(service.endCampaign('camp_1')).rejects.toThrow(/not found/);
  });

  it('la lista pública de campañas activas no trae los códigos', async () => {
    const prisma = {
      event: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 'ev-b', metadata: { campaigns: [campaign] } }),
      },
    };
    const service = new CampaignExecutionService(prisma as never);
    const list = await service.getActiveCampaigns('ev-b');
    expect(list).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain('PSSECRETO');
  });
});

describe('Precios masivos: solo eventos de la organización', () => {
  it('ignora eventos de otra organización', async () => {
    const prisma = {
      event: { findFirst: jest.fn().mockResolvedValue(null), update: jest.fn() },
    };
    const Ctor = EventManagementService as unknown as new (p: unknown) => EventManagementService;
    const service = new Ctor(prisma);
    const result = await service.bulkUpdatePricing(['ev-b'], 2, 'org-a');
    expect(prisma.event.findFirst.mock.calls[0][0].where).toEqual({
      id: 'ev-b',
      organizationId: 'org-a',
    });
    expect(prisma.event.update).not.toHaveBeenCalled();
    expect(result).toEqual({ updated: 0 });
    await expect(service.bulkUpdatePricing(['ev-b'], 50, 'org-a')).rejects.toBeInstanceOf(
      BadRequestException
    );
  });
});
