/**
 * Caché corta en memoria del proceso con un solo recálculo por llave. Vencida pero reciente, se entrega la
 * anterior y se recalcula por detrás: la portada no espera a la base cada pocos segundos.
 */
export class StaleCache<T> {
  private readonly entries = new Map<string, { at: number; value?: T; pending?: Promise<T> }>();

  constructor(
    private readonly ttlMs: number,
    private readonly maxStaleMs: number,
    private readonly maxKeys = 100
  ) {}

  get(key: string, loader: () => Promise<T>): Promise<T> {
    const entry = this.entries.get(key);
    const age = entry ? Date.now() - entry.at : Infinity;
    if (entry?.value !== undefined && age < this.ttlMs) return Promise.resolve(entry.value);
    const pending = entry?.pending ?? this.refresh(key, loader);
    if (entry?.value !== undefined && age < this.maxStaleMs) {
      pending.catch(() => undefined);
      return Promise.resolve(entry.value);
    }
    return pending;
  }

  private refresh(key: string, loader: () => Promise<T>): Promise<T> {
    const current = this.entries.get(key) ?? { at: 0 };
    const run = loader().then(
      (value) => {
        this.entries.delete(key);
        this.entries.set(key, { at: Date.now(), value });
        // La más antigua sale primero (Map conserva el orden de inserción).
        for (const old of this.entries.keys()) {
          if (this.entries.size <= this.maxKeys) break;
          this.entries.delete(old);
        }
        return value;
      },
      (error) => {
        const stored = this.entries.get(key);
        if (stored) stored.pending = undefined;
        throw error;
      }
    );
    current.pending = run;
    this.entries.set(key, current);
    return run;
  }
}
