/** A small least-recently-used map with a fixed capacity. */
export class LruCache<K, V> {
  private readonly map = new Map<K, V>();

  constructor(private readonly capacity: number) {}

  get size(): number {
    return this.map.size;
  }

  get(key: K): V | undefined {
    const value = this.map.get(key);
    if (value !== undefined) {
      this.map.delete(key);
      this.map.set(key, value);
    }
    return value;
  }

  peek(key: K): V | undefined {
    return this.map.get(key);
  }

  set(key: K, value: V): void {
    this.map.delete(key);
    this.map.set(key, value);
    while (this.map.size > this.capacity) {
      const oldest = this.map.keys().next();
      if (oldest.done) break;
      this.map.delete(oldest.value);
    }
  }

  delete(key: K): void {
    this.map.delete(key);
  }

  deleteWhere(predicate: (key: K) => boolean): void {
    for (const key of [...this.map.keys()]) {
      if (predicate(key)) this.map.delete(key);
    }
  }

  clear(): void {
    this.map.clear();
  }
}

interface Inflight<V> {
  promise: Promise<V>;
  controller: AbortController;
  waiters: number;
  stale: boolean;
}

function abortError(): Error {
  const error = new Error('Aborted');
  error.name = 'AbortError';
  return error;
}

/**
 * LRU cache that also coalesces concurrent requests for the same key. The underlying
 * work is aborted only once every caller waiting on it has aborted.
 */
export class CoalescingCache<V> {
  private readonly values: LruCache<string, V>;
  private readonly inflight = new Map<string, Inflight<V>>();

  constructor(capacity: number) {
    this.values = new LruCache(capacity);
  }

  peek(key: string): V | undefined {
    return this.values.get(key);
  }

  get(key: string, compute: (signal: AbortSignal) => Promise<V>, signal?: AbortSignal): Promise<V> {
    const cached = this.values.get(key);
    if (cached !== undefined) return Promise.resolve(cached);
    if (signal?.aborted) return Promise.reject(abortError());

    let entry = this.inflight.get(key);
    if (!entry) {
      const controller = new AbortController();
      const holder: { entry?: Inflight<V> } = {};
      const promise = compute(controller.signal).then(
        (value) => {
          if (this.inflight.get(key) === holder.entry) this.inflight.delete(key);
          // Results started before an invalidation are not stored.
          if (!holder.entry?.stale && !controller.signal.aborted) this.values.set(key, value);
          return value;
        },
        (error: unknown) => {
          if (this.inflight.get(key) === holder.entry) this.inflight.delete(key);
          throw error;
        },
      );
      // Avoid unhandled rejections when every waiter has gone away.
      promise.catch(() => undefined);
      entry = { promise, controller, waiters: 0, stale: false };
      holder.entry = entry;
      this.inflight.set(key, entry);
    }

    const current = entry;
    current.waiters++;
    if (!signal) return current.promise;

    return new Promise<V>((resolve, reject) => {
      let done = false;
      const onAbort = () => {
        if (done) return;
        done = true;
        current.waiters--;
        if (current.waiters <= 0) {
          current.controller.abort();
          if (this.inflight.get(key) === current) this.inflight.delete(key);
        }
        reject(abortError());
      };
      signal.addEventListener('abort', onAbort, { once: true });
      current.promise.then(
        (value) => {
          if (done) return;
          done = true;
          signal.removeEventListener('abort', onAbort);
          resolve(value);
        },
        (error: unknown) => {
          if (done) return;
          done = true;
          signal.removeEventListener('abort', onAbort);
          reject(error);
        },
      );
    });
  }

  /** Drops cached values whose key matches; in-flight work finishing later is not stored. */
  invalidate(predicate: (key: string) => boolean = () => true): void {
    this.values.deleteWhere(predicate);
    for (const [key, entry] of [...this.inflight]) {
      if (predicate(key)) {
        entry.stale = true;
        this.inflight.delete(key);
        if (entry.waiters <= 0) entry.controller.abort();
      }
    }
  }

  get size(): number {
    return this.values.size;
  }
}

export function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'AbortError' || (error.name === 'GitError' && (error as { kind?: string }).kind === 'aborted'))
  );
}
