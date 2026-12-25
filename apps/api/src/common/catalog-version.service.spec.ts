import { Controller } from '@nestjs/common';
import type { CallHandler, ExecutionContext } from '@nestjs/common';
import { firstValueFrom, of, throwError } from 'rxjs';
import { StaleCache } from '../modules/discovery/stale-cache';
import { CatalogChangeInterceptor } from './catalog-change.interceptor';
import { CatalogVersionService } from './catalog-version.service';

function memoryRedis(up = true) {
  const store = new Map<string, number>();
  return {
    get: jest.fn(async (key: string) => (up && store.has(key) ? String(store.get(key)) : null)),
    incrementWithTtl: jest.fn(async (key: string, amount: number) => {
      if (!up) return null;
      store.set(key, (store.get(key) ?? 0) + amount);
      return store.get(key)!;
    }),
  };
}

const prisma = (organizationId: string | null) => ({
  event: { findUnique: jest.fn(async () => (organizationId ? { organizationId } : null)) },
});

describe('CatalogVersionService', () => {
  it('un cambio de evento cambia el sello de su tienda y no el de otra', async () => {
    const versions = new CatalogVersionService(memoryRedis() as never, prisma('org-a') as never);
    const [a, b] = [await versions.stamp('org-a'), await versions.stamp('org-b')];
    await versions.markEventChanged('ev-1');
    expect(await versions.stamp('org-a')).not.toBe(a);
    expect(await versions.stamp('org-b')).toBe(b);
  });

  it('un cambio general (o de un evento que ya no está) cambia todas', async () => {
    const versions = new CatalogVersionService(memoryRedis() as never, prisma(null) as never);
    const b = await versions.stamp('org-b');
    await versions.markEventChanged('borrado');
    expect(await versions.stamp('org-b')).not.toBe(b);
  });

  it('sin Redis el cambio se ve igual en este proceso', async () => {
    const versions = new CatalogVersionService(
      memoryRedis(false) as never,
      prisma('org-a') as never
    );
    const a = await versions.stamp('org-a');
    await versions.markEventChanged('ev-1');
    expect(await versions.stamp('org-a')).not.toBe(a);
  });

  it('otra instancia del API ve el cambio por Redis', async () => {
    const redis = memoryRedis();
    const writer = new CatalogVersionService(redis as never, prisma('org-a') as never);
    const reader = new CatalogVersionService(redis as never, prisma('org-a') as never);
    const before = await reader.stamp('org-a');
    await writer.markOrganizationChanged('org-a');
    expect(await reader.stamp('org-a')).not.toBe(before);
  });
});

describe('CatalogChangeInterceptor', () => {
  @Controller('events/manage')
  class Panel {}
  @Controller('taquilla')
  class Box {}

  function run(
    request: { method: string; user?: { role: string } },
    controller: object = Panel,
    handler: CallHandler = { handle: () => of('ok') }
  ) {
    const markAllChanged = jest.fn(async () => undefined);
    const interceptor = new CatalogChangeInterceptor({ markAllChanged } as never);
    const context = {
      getType: () => 'http',
      getClass: () => controller,
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    return { markAllChanged, result: firstValueFrom(interceptor.intercept(context, handler)) };
  }

  it('lo que guarda el equipo invalida', async () => {
    for (const role of ['ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'VENUE_MANAGER']) {
      const { markAllChanged, result } = run({ method: 'PATCH', user: { role } });
      expect(await result).toBe('ok');
      expect(markAllChanged).toHaveBeenCalledTimes(1);
    }
  });

  it('leer, comprar y cobrar en taquilla no', async () => {
    const cases = [
      run({ method: 'GET', user: { role: 'ADMIN' } }),
      run({ method: 'POST' }),
      run({ method: 'POST', user: { role: 'CUSTOMER' } }),
      run({ method: 'POST', user: { role: 'TAQUILLA' } }),
      run({ method: 'POST', user: { role: 'ADMIN' } }, Box),
    ];
    for (const { markAllChanged, result } of cases) {
      await result;
      expect(markAllChanged).not.toHaveBeenCalled();
    }
  });

  it('si la operación falla a medias, invalida y deja pasar el error', async () => {
    const { markAllChanged, result } = run({ method: 'POST', user: { role: 'ADMIN' } }, Panel, {
      handle: () => throwError(() => new Error('a medias')),
    });
    await expect(result).rejects.toThrow('a medias');
    expect(markAllChanged).toHaveBeenCalledTimes(1);
  });
});

describe('StaleCache con versión', () => {
  it('con otra versión no entrega lo anterior', async () => {
    const cache = new StaleCache<number>(60_000, 120_000);
    let loads = 0;
    const load = async () => ++loads;
    expect(await cache.get('k', load, 'v1')).toBe(1);
    expect(await cache.get('k', load, 'v1')).toBe(1);
    expect(await cache.get('k', load, 'v2')).toBe(2);
  });

  it('una carga que empezó antes del cambio no pisa la nueva', async () => {
    const cache = new StaleCache<string>(60_000, 120_000);
    let release!: () => void;
    const slow = cache.get(
      'k',
      () => new Promise<string>((resolve) => (release = () => resolve('viejo'))),
      'v1'
    );
    expect(await cache.get('k', async () => 'nuevo', 'v2')).toBe('nuevo');
    release();
    expect(await slow).toBe('viejo');
    expect(await cache.get('k', async () => 'otro', 'v2')).toBe('nuevo');
  });
});
