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

/**
 * Wrapper fetch() sécurisé pour tous les appels du Hub Global vers Bridge-Monday-Brevo.
 * Injecte automatiquement le JWT `sessionToken` signé par Monday dans `Authorization: Bearer ...`
 * et rafraîchit le token 1 fois automatiquement en cas de 401.
 */
export async function bridgeFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const buildInit = (token: string | null): RequestInit => {
    const headers = new Headers(init.headers || {});
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    return { ...init, headers };
  };

  const token = await getMondaySessionToken(false);
  const method = String(init.method || 'GET').toUpperCase();
  const isIdempotent = method === 'GET' || method === 'HEAD';

  let res: Response;
  try {
    res = await fetch(input, buildInit(token));
  } catch (netErr) {
    // Micro-bascule Wi-Fi / réseau (ERR_NETWORK_CHANGED) : 1 reprise silencieuse pour les lectures GET
    if (isIdempotent) {
      await new Promise((r) => setTimeout(r, 650));
      res = await fetch(input, buildInit(token));
    } else {
      throw netErr;
    }
  }

  if (res.status === 401 && token) {
    const freshToken = await getMondaySessionToken(true);
    if (freshToken && freshToken !== token) {
      return fetch(input, buildInit(freshToken));
    }
  }

  return res;
}
