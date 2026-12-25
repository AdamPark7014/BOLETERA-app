import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { createClient, RedisClientType } from 'redis';

/**
 * Libera un candado SOLO si el token coincide con el del dueño registrado.
 *
 * F1-15: el `del()` ciego anterior permitía que cualquiera borrara el candado
 * de otro comprador. Escenario real: A toma el asiento, el worker/B hace DEL,
 * C entra y ambos creen tener el mismo asiento. GET+DEL desde Node no sirve
 * (no es atómico); Lua se ejecuta como una única operación en el servidor.
 */
const RELEASE_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end`;

/** Alarga el candado solo si el token es el nuestro. */
const REFRESH_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("expire", KEYS[1], ARGV[2])
else
  return 0
end`;

/** INCRBY + EXPIRE atómicos: separados, una caída entre ambos deja la clave eterna. */
const INCR_WITH_TTL_LUA = `
local value = redis.call("incrby", KEYS[1], ARGV[1])
redis.call("expire", KEYS[1], ARGV[2])
return value`;

/** DECRBY con suelo en cero: un contador negativo regalaría cupo infinito. */
const DECR_FLOOR_LUA = `
local value = redis.call("decrby", KEYS[1], ARGV[1])
if value <= 0 then
  redis.call("del", KEYS[1])
  return 0
end
return value`;

/** GET + DEL atómico: uso único (reto antibots). Solo una petición gana la llave. */
const GET_AND_DEL_LUA = `
local v = redis.call("get", KEYS[1])
if v then redis.call("del", KEYS[1]) end
return v`;

/**
 * `ACQUIRED` = el candado es nuestro.
 * `TAKEN`    = otro lo tiene (conflicto real de negocio).
 * `UNAVAILABLE` = Redis no responde; el llamador decide si degrada o falla.
 *
 * Distinguir `TAKEN` de `UNAVAILABLE` es el punto: el booleano anterior los
 * mezclaba y por eso el candado era "best-effort" sin que nadie lo notara.
 */
export type LockOutcome = 'ACQUIRED' | 'TAKEN' | 'UNAVAILABLE';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: RedisClientType;
  private subscriber: RedisClientType | null = null;
  private lastErrorLoggedAt = 0;

  constructor() {
    this.client = createClient({
      url: process.env.REDIS_URL || 'redis://localhost:6379',
    });
    // node-redis emite 'error' en cada reconexión fallida; sin listener el
    // proceso muere por unhandled 'error' event.
    this.client.on('error', (error: Error) => this.logError(error));
    void this.client.connect().catch((error: Error) => {
      this.logError(error);
      this.logger.warn('Redis no disponible — los holds dependen sólo del CAS en BD');
    });
  }

  private logError(error: Error) {
    const now = Date.now();
    if (now - this.lastErrorLoggedAt < 30_000) return; // no inundar el log
    this.lastErrorLoggedAt = now;
    this.logger.error(`Redis: ${error.message}`);
  }

  get isReady(): boolean {
    return this.client.isReady;
  }

  /**
   * Toma un candado exclusivo con token de propiedad (SET NX EX).
   * El token debe conservarse para poder liberarlo con `releaseLock`.
   */
  async acquireLock(key: string, token: string, ttlSeconds: number): Promise<LockOutcome> {
    if (!this.client.isReady) return 'UNAVAILABLE';
    try {
      const result = await this.client.set(key, token, { NX: true, EX: ttlSeconds });
      return result === 'OK' ? 'ACQUIRED' : 'TAKEN';
    } catch (error) {
      this.logError(error as Error);
      return 'UNAVAILABLE';
    }
  }

  /** Borra el candado sólo si seguimos siendo su dueño. Devuelve true si lo borró. */
  async releaseLock(key: string, token: string): Promise<boolean> {
    if (!this.client.isReady) return false;
    try {
      const result = await this.client.eval(RELEASE_LOCK_LUA, {
        keys: [key],
        arguments: [token],
      });
      return Number(result) === 1;
    } catch (error) {
      this.logError(error as Error);
      return false;
    }
  }

  /** Alarga el candado sólo si seguimos siendo su dueño (al renovar un apartado). */
  async refreshLock(key: string, token: string, ttlSeconds: number): Promise<boolean> {
    if (!this.client.isReady) return false;
    try {
      const result = await this.client.eval(REFRESH_LOCK_LUA, {
        keys: [key],
        arguments: [token, String(ttlSeconds)],
      });
      return Number(result) === 1;
    } catch (error) {
      this.logError(error as Error);
      return false;
    }
  }

  /** Nuevo TTL para una clave que ya existe (el cupo de la sesión al renovar). */
  async expire(key: string, ttlSeconds: number): Promise<void> {
    if (!this.client.isReady) return;
    try {
      await this.client.expire(key, ttlSeconds);
    } catch (error) {
      this.logError(error as Error);
    }
  }

  /** Contador con TTL (cupos por sesión). Devuelve el valor tras incrementar, o null si Redis no está. */
  async incrementWithTtl(key: string, amount: number, ttlSeconds: number): Promise<number | null> {
    if (!this.client.isReady) return null;
    try {
      const result = await this.client.eval(INCR_WITH_TTL_LUA, {
        keys: [key],
        arguments: [String(amount), String(ttlSeconds)],
      });
      return Number(result);
    } catch (error) {
      this.logError(error as Error);
      return null;
    }
  }

  /** Decrementa un contador sin bajar de cero. */
  async decrement(key: string, amount: number): Promise<void> {
    if (!this.client.isReady) return;
    try {
      await this.client.eval(DECR_FLOOR_LUA, { keys: [key], arguments: [String(amount)] });
    } catch (error) {
      this.logError(error as Error);
    }
  }

  /** Guarda metadatos serializables con TTL (p. ej. la ficha lateral de un hold). */
  async setJson(key: string, value: unknown, ttlSeconds: number): Promise<boolean> {
    if (!this.client.isReady) return false;
    try {
      const result = await this.client.set(key, JSON.stringify(value), { EX: ttlSeconds });
      return result === 'OK';
    } catch (error) {
      this.logError(error as Error);
      return false;
    }
  }

  async getJson<T>(key: string): Promise<T | null> {
    const raw = await this.get(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  /** Lee y borra JSON de forma atómica (reto de un solo uso). */
  async takeJson<T>(key: string): Promise<T | null> {
    if (!this.client.isReady) return null;
    try {
      const result = await this.client.eval(GET_AND_DEL_LUA, { keys: [key] });
      if (result == null || result === undefined) return null;
      return JSON.parse(String(result)) as T;
    } catch (error) {
      this.logError(error as Error);
      return null;
    }
  }

  async get(key: string): Promise<string | null> {
    if (!this.client.isReady) return null;
    try {
      return await this.client.get(key);
    } catch (error) {
      this.logError(error as Error);
      return null;
    }
  }

  /** De las claves pedidas, las que existen. Sin Redis devuelve vacío: decide el CAS de la base. */
  async existingKeys(keys: string[]): Promise<Set<string>> {
    if (!keys.length || !this.client.isReady) return new Set();
    try {
      const values = await this.client.mGet(keys);
      return new Set(keys.filter((_, i) => values[i] != null));
    } catch (error) {
      this.logError(error as Error);
      return new Set();
    }
  }

  /** SET key value EX ttl — raw string (payment idempotency blobs, etc.). */
  async setEx(key: string, value: string, ttlSeconds: number): Promise<boolean> {
    if (!this.client.isReady) return false;
    try {
      const result = await this.client.set(key, value, { EX: ttlSeconds });
      return result === 'OK';
    } catch (error) {
      this.logError(error as Error);
      return false;
    }
  }

  /**
   * Borrado sin comprobación de propiedad. NO usar para candados de asiento
   * (usa `releaseLock`); sólo para claves auxiliares que nos pertenecen.
   */
  async del(key: string): Promise<void> {
    if (!this.client.isReady) return;
    try {
      await this.client.del(key);
    } catch (error) {
      this.logError(error as Error);
    }
  }

  /**
   * Publica un aviso en un canal (Pub/Sub). Es «dispara y olvida»: si Redis no está,
   * no hay a quién avisar y quien publica sigue con su cambio local.
   */
  async publish(channel: string, message: string): Promise<boolean> {
    if (!this.client.isReady) return false;
    try {
      await this.client.publish(channel, message);
      return true;
    } catch (error) {
      this.logError(error as Error);
      return false;
    }
  }

  /**
   * Se suscribe a un canal (Pub/Sub) con una conexión propia —una conexión en modo
   * suscriptor no puede hacer otros comandos—. node-redis se vuelve a suscribir solo
   * cuando se reconecta.
   */
  async subscribe(channel: string, handler: (message: string) => void): Promise<boolean> {
    try {
      if (!this.subscriber) {
        const sub = this.client.duplicate();
        sub.on('error', (error: Error) => this.logError(error));
        this.subscriber = sub;
        await sub.connect();
      }
      await this.subscriber.subscribe(channel, (message: string) => {
        try {
          handler(message);
        } catch (error) {
          this.logError(error as Error);
        }
      });
      return true;
    } catch (error) {
      this.logError(error as Error);
      return false;
    }
  }

  /**
   * @deprecated Usa `acquireLock`, que distingue "ocupado" de "Redis caído".
   * Se mantiene para no romper llamadores fuera de este módulo.
   */
  /**
   * Conjuntos ordenados — sala de espera.
   *
   * La posición en la fila es el rango dentro del conjunto: `ZRANK` la resuelve
   * en O(log n) sin leer la base y sin recorrer nada, que es lo que permite
   * sostener el sondeo de decenas de miles de personas a la vez.
   */
  async zAdd(key: string, score: number, member: string, ttlSeconds: number): Promise<boolean> {
    if (!this.client.isReady) return false;
    // NX: llegar dos veces no te reordena ni te manda al final de la fila.
    await this.client.zAdd(key, [{ score, value: member }], { NX: true });
    await this.client.expire(key, ttlSeconds);
    return true;
  }

  /** Posición 0-indexada, o `null` si no está en la fila. */
  async zRank(key: string, member: string): Promise<number | null> {
    if (!this.client.isReady) return null;
    const rank = await this.client.zRank(key, member);
    return rank === null || rank === undefined ? null : Number(rank);
  }

  async zCard(key: string): Promise<number> {
    if (!this.client.isReady) return 0;
    return Number(await this.client.zCard(key));
  }

  async zRem(key: string, member: string): Promise<void> {
    if (this.client.isReady) await this.client.zRem(key, member);
  }

  async setHold(key: string, value: string, ttlSeconds: number): Promise<boolean> {
    return (await this.acquireLock(key, value, ttlSeconds)) === 'ACQUIRED';
  }

  onModuleDestroy() {
    void this.client.quit().catch(() => undefined);
    void this.subscriber?.quit().catch(() => undefined);
  }
}
