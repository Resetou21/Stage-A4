/**
 * Wrapper transparent autour du SDK Monday (`monday.api`) pour le Hub Global :
 * 1. Déduplication des requêtes identiques en vol (si 3 modules demandent le même tableau au démarrage -> 1 seul appel API).
 * 2. Cache mémoire court (45 s) sur les requêtes de lecture (invalidé automatiquement à la moindre mutation ou sur clic Actualiser).
 * 3. Retry automatique avec backoff exponentiel sur erreurs transitoires Monday (`COMPLEXITY_BUDGET_EXHAUSTED`, `429`, `RESOURCE_LOCKED`).
 * 4. Point d'entrée unique prêt pour la future migration `@mondaydotcomorg/api`.
 */

const READ_CACHE_TTL_MS = 45 * 1000;
const MAX_CACHE_ENTRIES = 120;

interface CacheEntry {
  ts: number;
  data: any;
}

const readCache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<any>>();

export function invalidateMondayReadCache(): void {
  readCache.clear();
}

function buildCacheKey(query: string, options?: any): string {
  const normalizedQuery = String(query || '').replace(/\s+/g, ' ').trim();
  let varsStr = '';
  if (options?.variables !== undefined) {
    try {
      varsStr = JSON.stringify(options.variables);
    } catch {
      varsStr = String(options.variables);
    }
  }
  return `${normalizedQuery}::${varsStr}`;
}

function isRetryableMondayError(errOrRes: any): boolean {
  const raw =
    typeof errOrRes === 'string'
      ? errOrRes
      : Array.isArray(errOrRes?.errors)
        ? errOrRes.errors.map((e: any) => `${e?.message || ''} ${e?.extensions?.code || ''}`).join(' ')
        : `${errOrRes?.message || ''} ${errOrRes?.name || ''} ${errOrRes?.status || ''}`;
  const up = raw.toUpperCase();
  return (
    up.includes('COMPLEXITY_BUDGET_EXHAUSTED') ||
    up.includes('MINUTE_RATE_LIMIT') ||
    up.includes('RATE_LIMIT') ||
    up.includes('RESOURCE_LOCKED') ||
    up.includes('429') ||
    up.includes('502') ||
    up.includes('503') ||
    up.includes('504') ||
    up.includes('INTERNAL_SERVER_ERROR') ||
    up.includes('FAILED TO FETCH') ||
    up.includes('LOAD FAILED') ||
    up.includes('NETWORKERROR') ||
    up.includes('ERR_NETWORK') ||
    up.includes('NETWORK_CHANGED') ||
    up.includes('TIMEOUT')
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitForOnlineOrDelay(ms: number): Promise<void> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined' || navigator.onLine !== false) {
    return sleep(ms);
  }
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      window.removeEventListener('online', onBack);
      clearTimeout(timer);
      resolve();
    };
    const onBack = () => {
      // Petit délai après retour réseau pour laisser le Wi-Fi/DNS se stabiliser
      setTimeout(done, 350);
    };
    const timer = setTimeout(done, Math.max(ms, 4500));
    window.addEventListener('online', onBack, { once: true });
  });
}

async function callWithRetry(rawApi: (q: string, o?: any) => Promise<any>, query: string, options?: any): Promise<any> {
  const delays = [550, 1500, 3000];
  let lastErr: unknown;

  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      const res = await rawApi(query, options);
      if (res?.errors?.length && isRetryableMondayError(res) && attempt < delays.length) {
        await waitForOnlineOrDelay(delays[attempt]);
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (isRetryableMondayError(err) && attempt < delays.length) {
        await waitForOnlineOrDelay(delays[attempt]);
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

export function createSmartMondayClient<T extends Record<string, any>>(rawMonday: T): T {
  const rawApi = rawMonday.api.bind(rawMonday);

  const smartApi = async (query: string, options?: any): Promise<any> => {
    const trimmed = String(query || '').trim();
    const isMutation = /^mutation\b/i.test(trimmed);

    // Toute écriture invalide immédiatement le cache lecture pour garantir des données 100 % fraîches
    if (isMutation) {
      invalidateMondayReadCache();
      return callWithRetry(rawApi, query, options);
    }

    // Ne jamais cacher `query { me { ... } }` (isolation stricte d'identité entre comptes)
    const isIdentityQuery = /\bme\s*\{/i.test(trimmed);
    if (isIdentityQuery) {
      return callWithRetry(rawApi, query, options);
    }

    const key = buildCacheKey(trimmed, options);
    const now = Date.now();
    const hit = readCache.get(key);
    if (hit && now - hit.ts < READ_CACHE_TTL_MS) {
      return hit.data;
    }

    const existingPromise = inFlight.get(key);
    if (existingPromise) {
      return existingPromise;
    }

    const promise = callWithRetry(rawApi, query, options)
      .then((res) => {
        // Ne cacher que les réponses saines (sans erreurs GraphQL)
        if (res && !res.errors?.length && !res.error_message) {
          if (readCache.size >= MAX_CACHE_ENTRIES) {
            const oldestKey = readCache.keys().next().value;
            if (oldestKey) readCache.delete(oldestKey);
          }
          readCache.set(key, { ts: Date.now(), data: res });
        }
        return res;
      })
      .finally(() => {
        inFlight.delete(key);
      });

    inFlight.set(key, promise);
    return promise;
  };

  return new Proxy(rawMonday, {
    get(target, prop, receiver) {
      if (prop === 'api') return smartApi;
      const value = Reflect.get(target, prop, receiver);
      return typeof value === 'function' ? (value as (...args: any[]) => any).bind(target) : value;
    },
  });
}
