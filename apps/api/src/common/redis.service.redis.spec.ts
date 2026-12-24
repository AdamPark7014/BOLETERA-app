import { randomUUID } from 'node:crypto';
import { RedisService } from './redis.service';

/**
 * Contra un Redis DE VERDAD: los scripts Lua (candado con dueño, contador con TTL, contador con suelo, leer y
 * borrar de una vez) no se pueden probar con un doble, porque el doble no ejecuta Lua ni es atómico.
 *
 * Se salta sin `REDIS_TEST_URL`. En CI la da el servicio `redis` (paso «Candados y contadores, Redis real»),
 * en una base aparte (`/15`) para no pisar nada. En la laptop no hay Redis (ni Docker): corre solo en CI.
 */
const url = process.env.REDIS_TEST_URL;
const describeRedis = url ? describe : describe.skip;

describeRedis('RedisService contra Redis real', () => {
  let redis: RedisService;
  const p = `prueba:${randomUUID()}:`;

  beforeAll(async () => {
    process.env.REDIS_URL = url;
    redis = new RedisService();
    const hasta = Date.now() + 10_000;
    while (!redis.isReady && Date.now() < hasta) await new Promise((r) => setTimeout(r, 50));
    expect(redis.isReady).toBe(true);
  });

  afterAll(async () => {
    redis.onModuleDestroy();
    await new Promise((r) => setTimeout(r, 100));
  });

  it('100 compradores a la vez por el mismo asiento: exactamente uno se lo lleva', async () => {
    const key = `${p}asiento:A-1`;
    const tokens = Array.from({ length: 100 }, () => randomUUID());
    const res = await Promise.all(tokens.map((t) => redis.acquireLock(key, t, 30)));
    expect(res.filter((r) => r === 'ACQUIRED')).toHaveLength(1);
    expect(res.filter((r) => r === 'TAKEN')).toHaveLength(99);
    const dueno = tokens[res.indexOf('ACQUIRED')];
    expect(await redis.get(key)).toBe(dueno);
  });

  it('solo el dueño libera su candado; otro token no lo borra', async () => {
    const key = `${p}asiento:B-2`;
    expect(await redis.acquireLock(key, 'dueno', 30)).toBe('ACQUIRED');
    expect(await redis.releaseLock(key, 'otro')).toBe(false);
    expect(await redis.get(key)).toBe('dueno');
    expect(await redis.releaseLock(key, 'dueno')).toBe(true);
    expect(await redis.get(key)).toBeNull();
    expect(await redis.acquireLock(key, 'siguiente', 30)).toBe('ACQUIRED');
  });

  it('el candado vence solo con su TTL', async () => {
    const key = `${p}asiento:C-3`;
    expect(await redis.acquireLock(key, 'a', 1)).toBe('ACQUIRED');
    await new Promise((r) => setTimeout(r, 1300));
    expect(await redis.acquireLock(key, 'b', 30)).toBe('ACQUIRED');
  });

  it('contador con TTL: suma atómica con 50 a la vez y la clave no queda eterna', async () => {
    const key = `${p}cupo`;
    const vals = await Promise.all(
      Array.from({ length: 50 }, () => redis.incrementWithTtl(key, 2, 60))
    );
    expect(Math.max(...(vals as number[]))).toBe(100);
    expect(new Set(vals).size).toBe(50);
    expect(await redis.get(key)).toBe('100');
  });

  it('el contador no baja de cero y al llegar a cero se borra', async () => {
    const key = `${p}cupo-baja`;
    await redis.incrementWithTtl(key, 3, 60);
    await redis.decrement(key, 2);
    expect(await redis.get(key)).toBe('1');
    await redis.decrement(key, 5);
    expect(await redis.get(key)).toBeNull();
    expect(await redis.incrementWithTtl(key, 1, 60)).toBe(1);
  });

  it('reto de un solo uso: de 20 que lo piden a la vez, solo uno lo obtiene', async () => {
    const key = `${p}reto`;
    expect(await redis.setJson(key, { ok: 1 }, 60)).toBe(true);
    const res = await Promise.all(
      Array.from({ length: 20 }, () => redis.takeJson<{ ok: number }>(key))
    );
    expect(res.filter((r) => r?.ok === 1)).toHaveLength(1);
    expect(await redis.get(key)).toBeNull();
  });

  it('sala de espera: llegar dos veces no te manda al final', async () => {
    const key = `${p}fila`;
    await redis.zAdd(key, 1, 'ana', 60);
    await redis.zAdd(key, 2, 'beto', 60);
    await redis.zAdd(key, 3, 'ana', 60);
    expect(await redis.zRank(key, 'ana')).toBe(0);
    expect(await redis.zRank(key, 'beto')).toBe(1);
    expect(await redis.zCard(key)).toBe(2);
  });

  it('existingKeys distingue los asientos apartados de los libres', async () => {
    await redis.acquireLock(`${p}x:1`, 't', 30);
    const set = await redis.existingKeys([`${p}x:1`, `${p}x:2`]);
    expect([...set]).toEqual([`${p}x:1`]);
  });
});
