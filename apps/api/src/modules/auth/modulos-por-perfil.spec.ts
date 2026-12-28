import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { Reflector } from '@nestjs/core';
import type { ExecutionContext, Type } from '@nestjs/common';
import { MODULOS_POR_PERFIL, modulosDe, type ModuloDeTrabajo } from '@boletera/shared';
import { AccessController } from '../access/access.controller';
import { AdminController } from '../admin/admin.controller';
import { CustomersController } from '../admin/customers.controller';
import { BillingController } from '../billing/billing.controller';
import { ClientHubController } from '../client-hub/client-hub.controller';
import { ArtistsController } from '../event-management/artists.controller';
import { EventManagementController } from '../event-management/event-management.controller';
import { MetricsController } from '../metrics/metrics.controller';
import { OrganizationController } from '../organization/organization.controller';
import { PaymentController } from '../payment/payment.controller';
import { ChargeRulesController } from '../pricing/charge-rules.controller';
import {
  EventPromotersController,
  PromoterPortalController,
} from '../promoter-portal/promoter-portal.controller';
import { SeasonController } from '../season/season.controller';
import { TaquillaPosController } from '../taquilla-pos/taquilla-pos.controller';
import { AuthService } from './auth.service';
import { RolesGuard } from './roles.guard';

type Ruta = [controlador: Type<unknown>, metodo: string];

/** La ruta que abre cada módulo: si el servidor le dice que no a un rol, ese módulo no se le puede enseñar. */
const RUTA: Record<ModuloDeTrabajo, Ruta> = {
  'admin.hoy': [MetricsController, 'today'],
  'admin.eventos': [AdminController, 'events'],
  'admin.calendario': [EventManagementController, 'getEventCalendar'],
  'admin.recintos': [AdminController, 'venues'],
  'admin.inventario': [MetricsController, 'inventory'],
  'admin.ordenes': [AdminController, 'orders'],
  'admin.reembolsos': [PaymentController, 'listRefunds'],
  'admin.compradores': [CustomersController, 'list'],
  'admin.reportes': [MetricsController, 'executive'],
  'admin.liquidaciones': [MetricsController, 'settlements'],
  'admin.conciliacion': [PaymentController, 'getReconciliation'],
  'admin.comisiones': [ChargeRulesController, 'list'],
  'admin.facturacion': [BillingController, 'getProfile'],
  'admin.salas': [ClientHubController, 'inbox'],
  'admin.equipo': [OrganizationController, 'team'],
  'admin.pagos': [AdminController, 'payouts'],
  'admin.cajas': [TaquillaPosController, 'openSessions'],
  'admin.artistas': [ArtistsController, 'list'],
  'admin.promotores': [EventPromotersController, 'list'],
  'admin.abonos': [SeasonController, 'list'],
  'admin.marca': [AdminController, 'getBranding'],
  'promotor.eventos': [PromoterPortalController, 'events'],
  'promotor.salas': [ClientHubController, 'inbox'],
  'taquilla.vender': [TaquillaPosController, 'startSession'],
  'taquilla.entregar': [TaquillaPosController, 'willcallLookup'],
  'puerta.escanear': [AccessController, 'scan'],
};

const guardia = new RolesGuard(new Reflector());

function deja(rol: string, [controlador, metodo]: Ruta): boolean {
  const handler = (controlador.prototype as Record<string, unknown>)[metodo];
  if (typeof handler !== 'function') throw new Error(`${controlador.name}.${metodo} no existe`);
  return guardia.canActivate({
    getHandler: () => handler,
    getClass: () => controlador,
    switchToHttp: () => ({ getRequest: () => ({ user: { role: rol } }) }),
  } as unknown as ExecutionContext);
}

const casos = Object.entries(MODULOS_POR_PERFIL).flatMap(([id, roles]) =>
  roles.map((rol) => [id as ModuloDeTrabajo, rol] as const)
);

describe('Módulos por perfil', () => {
  it.each(casos)('%s se le enseña a %s y el servidor lo deja entrar', (id, rol) => {
    expect(deja(rol, RUTA[id])).toBe(true);
  });

  it('la prueba sí distingue un rol que el servidor rechaza', () => {
    expect(deja('TAQUILLA_SUPERVISOR', RUTA['puerta.escanear'])).toBe(false);
    expect(deja('CUSTOMER', RUTA['admin.eventos'])).toBe(false);
  });

  it('un administrador no tiene «Mis boletos» en sus módulos de trabajo', () => {
    const deAdmin = modulosDe('ADMIN').filter((m) => !m.startsWith('comprador.'));
    expect(deAdmin.length).toBeGreaterThan(0);
    expect(deAdmin.some((m) => m.endsWith('.boletos'))).toBe(false);
  });

  it('el comprador y un rol desconocido solo tienen lo suyo', () => {
    for (const rol of ['CUSTOMER', 'ARTIST', 'ROL_NUEVO', null, undefined]) {
      expect(modulosDe(rol)).toEqual(['comprador.cartelera', 'comprador.boletos']);
    }
  });

  it('el gerente de recinto no ve órdenes ni compradores (Adam, 25-12-2026)', () => {
    const suyos = modulosDe('VENUE_MANAGER');
    expect(suyos).toEqual(
      expect.arrayContaining([
        'admin.eventos',
        'admin.recintos',
        'admin.inventario',
        'admin.reportes',
      ])
    );
    const cerrados = [
      'admin.ordenes',
      'admin.reembolsos',
      'admin.compradores',
      'taquilla.entregar',
    ] as const;
    for (const m of cerrados) {
      expect(suyos).not.toContain(m);
      expect(deja('VENUE_MANAGER', RUTA[m])).toBe(false);
    }
    expect(deja('VENUE_MANAGER', [AdminController, 'orderDetail'])).toBe(false);
    expect(deja('VENUE_MANAGER', [AdminController, 'resendEmail'])).toBe(false);
  });

  it('Finanzas ve órdenes, reembolsos, reportes y liquidaciones (Adam, 25-12-2026)', () => {
    expect(modulosDe('FINANCE')).toEqual(
      expect.arrayContaining([
        'admin.ordenes',
        'admin.reembolsos',
        'admin.reportes',
        'admin.liquidaciones',
      ])
    );
  });

  it('GET auth/me manda los módulos del rol', async () => {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'u1',
          email: 'prueba@example.com',
          role: 'FINANCE',
          emailVerified: true,
          organization: null,
        }),
      },
    };
    const permisos = { effectivePermissions: jest.fn().mockResolvedValue(new Set()) };
    const servicio = Object.assign(Object.create(AuthService.prototype), {
      prisma,
      permissions: permisos,
    }) as AuthService;
    expect((await servicio.me('u1'))?.modules).toEqual(modulosDe('FINANCE'));
  });
});

/** La copia sin señal de las apps: líneas «"modo.modulo" … "ROL", "ROL"» entre las dos marcas. */
function copiaDe(archivo: string): Record<string, string[]> {
  const texto = readFileSync(archivo, 'utf8');
  const bloque = /MODULOS-INICIO([\s\S]*?)MODULOS-FIN/.exec(texto)?.[1];
  if (!bloque) throw new Error(`Falta el bloque MODULOS-INICIO…MODULOS-FIN en ${archivo}`);
  const copia: Record<string, string[]> = {};
  for (const linea of bloque.split('\n')) {
    const [id, ...roles] = Array.from(linea.matchAll(/"([^"]+)"/g), (m) => m[1]);
    if (id) copia[id] = roles.sort();
  }
  return copia;
}

const APPS = resolve(__dirname, '../../../../mobile-native');
const copias = [
  ['Android', resolve(APPS, 'android/app/src/main/java/mx/boletera/mobile/data/Perfil.kt')],
  ['iPhone', resolve(APPS, 'ios/BlackTicket/Session/Perfil.swift')],
] as const;

// La imagen del servidor no lleva las apps: ahí no hay nada que comparar.
(existsSync(APPS) ? describe : describe.skip)('La copia de cada app es la misma lista', () => {
  it.each(copias)('%s', (_nombre, archivo) => {
    const oficial = Object.fromEntries(
      Object.entries(MODULOS_POR_PERFIL).map(([id, roles]) => [id, [...roles].sort()])
    );
    expect(copiaDe(archivo)).toEqual(oficial);
  });
});
