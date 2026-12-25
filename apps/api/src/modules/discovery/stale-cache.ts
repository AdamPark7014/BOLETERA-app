/**
 * Caché corta en memoria del proceso con un solo recálculo por llave. Vencida pero reciente, se entrega la
 * anterior y se recalcula por detrás: la portada no espera a la base cada pocos segundos. Con otra `version`
 * (cambió un precio, la venta o una fecha) lo guardado ya no vale y se espera a lo nuevo.
 */
export class StaleCache<T> {
  private readonly entries = new Map<
    string,
    { at: number; version: string; value?: T; pending?: Promise<T> }
  >();

  constructor(
    private readonly ttlMs: number,
    private readonly maxStaleMs: number,
    private readonly maxKeys = 100
  ) {}

  get(key: string, loader: () => Promise<T>, version = ''): Promise<T> {
    const found = this.entries.get(key);
    const entry = found?.version === version ? found : undefined;
    const age = entry ? Date.now() - entry.at : Infinity;
    if (entry?.value !== undefined && age < this.ttlMs) return Promise.resolve(entry.value);
    const pending = entry?.pending ?? this.refresh(key, loader, version);
    if (entry?.value !== undefined && age < this.maxStaleMs) {
      pending.catch(() => undefined);
      return Promise.resolve(entry.value);
    }
    return pending;
  }

  private refresh(key: string, loader: () => Promise<T>, version: string): Promise<T> {
    const found = this.entries.get(key);
    const current = found?.version === version ? found : { at: 0, version };
    const run = loader().then(
      (value) => {
        // Si mientras tanto cambió la versión, esta carga ya es vieja: no se guarda.
        if (this.entries.get(key)?.version !== version) return value;
        this.entries.delete(key);
        this.entries.set(key, { at: Date.now(), version, value });
        // La más antigua sale primero (Map conserva el orden de inserción).
        for (const old of this.entries.keys()) {
          if (this.entries.size <= this.maxKeys) break;
          this.entries.delete(old);
        }
        return value;
      },
      (error) => {
        const stored = this.entries.get(key);
        if (stored?.pending === run) stored.pending = undefined;
        throw error;
      }
    );
    current.pending = run;
    this.entries.set(key, current);
    return run;
  }
}
