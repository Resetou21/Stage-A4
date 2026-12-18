import mondaySdk from 'monday-sdk-js';

const monday = mondaySdk();

let cachedToken: { value: string; fetchedAt: number } | null = null;
const TOKEN_TTL_MS = 2 * 60 * 1000;

async function getMondaySessionToken(forceRefresh = false): Promise<string | null> {
  if (!forceRefresh && cachedToken && Date.now() - cachedToken.fetchedAt < TOKEN_TTL_MS) {
    return cachedToken.value;
  }

  try {
    const token = await Promise.race<string | null>([
      monday
        .get('sessionToken')
        .then((res: any) => (typeof res?.data === 'string' && res.data.trim() ? res.data.trim() : null))
        .catch(() => null),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 900)),
    ]);

    if (token) {
      cachedToken = { value: token, fetchedAt: Date.now() };
      return token;
    }
  } catch {
    // Hors iframe Monday ou token indisponible : on ne bloque jamais la requête
  }
  return null;
}

function waitForOnlineBrief(maxWaitMs = 5000): Promise<void> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined' || navigator.onLine !== false) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.removeEventListener('online', onOnline);
      clearTimeout(timer);
      resolve();
    };
    const onOnline = () => setTimeout(finish, 300);
    const timer = setTimeout(finish, maxWaitMs);
    window.addEventListener('online', onOnline, { once: true });
  });
}

function isRetryableStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504;
}

/**
 * Wrapper fetch() sécurisé et résilient aux micro-coupures réseau (`ERR_NETWORK_CHANGED`)
 * pour tous les appels du Hub Global vers Bridge-Monday-Brevo :
 * - Injecte le JWT `sessionToken` signé par Monday dans `Authorization: Bearer ...`
 * - Attend automatiquement le retour réseau en cas de micro-coupure Wi-Fi (zéro F5 nécessaire)
 * - Rejoue jusqu'à 3 fois avec backoff progressif sur les lectures GET/HEAD (500 ms, 1,5 s, 3 s)
 * - Rafraîchit automatiquement le sessionToken 1 fois en cas de 401.
 */
export async function bridgeFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const buildInit = (token: string | null): RequestInit => {
    const headers = new Headers(init.headers || {});
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    return { ...init, headers };
  };

  await waitForOnlineBrief(5000);
  const token = await getMondaySessionToken(false);
  const method = String(init.method || 'GET').toUpperCase();
  const isIdempotent = method === 'GET' || method === 'HEAD';
  const retryDelays = isIdempotent ? [500, 1500, 3000] : [];

  let res: Response | null = null;
  let lastErr: unknown;

  for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
    try {
      res = await fetch(input, buildInit(token));
      if (isIdempotent && isRetryableStatus(res.status) && attempt < retryDelays.length) {
        await new Promise((r) => setTimeout(r, retryDelays[attempt]));
        continue;
      }
      break;
    } catch (netErr) {
      lastErr = netErr;
      if (attempt < retryDelays.length) {
        await waitForOnlineBrief(5000);
        await new Promise((r) => setTimeout(r, retryDelays[attempt]));
        continue;
      }
      // Si micro-coupure pendant une écriture (hors lancement massif) alors que le navigateur était hors ligne :
      // on attend le retour réseau et on ne réessaie PAS les envois `/launch` pour éviter tout doublon d'e-mail.
      const urlStr = String(input || '');
      const isSafePostRetry =
        !isIdempotent &&
        !urlStr.includes('/launch') &&
        !urlStr.includes('/send') &&
        typeof navigator !== 'undefined' &&
        navigator.onLine === false;
      if (isSafePostRetry) {
        await waitForOnlineBrief(6000);
        res = await fetch(input, buildInit(token));
        break;
      }
      throw netErr;
    }
  }

  if (!res) {
    throw lastErr || new Error('Réseau momentanément indisponible.');
  }

  if (res.status === 401 && token) {
    const freshToken = await getMondaySessionToken(true);
    if (freshToken && freshToken !== token) {
      return fetch(input, buildInit(freshToken));
    }
  }

  return res;
}
