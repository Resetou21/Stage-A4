import 'dotenv/config';
import { EnvironmentVariablesManager, SecretsManager } from '@mondaycom/apps-sdk';

export type SecretName =
  | 'BREVO_API_KEY'
  | 'MONDAY_API_TOKEN'
  | 'BREVO_WEBHOOK_SECRET'
  | 'WHATSAPP_TOKEN'
  | 'WHATSAPP_PHONE_NUMBER_ID'
  | 'WHATSAPP_WABA_ID'
  | 'WHATSAPP_VERIFY_TOKEN'
  | 'WHATSAPP_APP_SECRET'
  | 'WHATSAPP_DRY_RUN'
  | 'WHATSAPP_ALLOWED_RECIPIENTS'
  | 'MONDAY_SIGNING_SECRET'
  | 'BRIDGE_API_SECRET'
  | 'BRIDGE_STRICT_JWT'
  | 'EXTRA_ALLOWED_ORIGINS';

const SECRET_CACHE_TTL_MS = 60_000;

let secretsManagerInstance: SecretsManager | null = null;
let envManagerInstance: EnvironmentVariablesManager | null = null;
const memoryCache = new Map<SecretName, { value: string; expiresAt: number }>();

function getSecretsManager(): SecretsManager | null {
  if (secretsManagerInstance) return secretsManagerInstance;
  try {
    secretsManagerInstance = new SecretsManager();
    return secretsManagerInstance;
  } catch {
    return null;
  }
}

function getEnvManager(): EnvironmentVariablesManager | null {
  if (envManagerInstance) return envManagerInstance;
  try {
    envManagerInstance = new EnvironmentVariablesManager();
    return envManagerInstance;
  } catch {
    return null;
  }
}

/**
 * Lit un secret sur Monday Code en vérifiant successivement :
 * 1. SecretsManager (/secrets-v2 — onglet Secrets Monday Code)
 * 2. EnvironmentVariablesManager (/secrets — onglet Environment Variables / code:env)
 * 3. process.env (fichier .env en local)
 *
 * Utilise un cache TTL court (60s) + relecture fraîche (`invalidate: true`) à l'expiration
 * afin qu'un secret ajouté ou tourné soit pris en compte proprement.
 */
export function getSecret(name: SecretName): string {
  const now = Date.now();
  const cached = memoryCache.get(name);
  if (cached && cached.expiresAt > now) {
    return cached.value;
  }

  let value: string | undefined;

  const secretMgr = getSecretsManager();
  if (secretMgr) {
    try {
      const fromSecrets = secretMgr.get(name, { invalidate: true });
      if (typeof fromSecrets === 'string' && fromSecrets.trim().length > 0) {
        value = fromSecrets.trim();
      }
    } catch {
      // Hors environnement Monday Code : bascule silencieuse
    }
  }

  if (!value) {
    const envMgr = getEnvManager();
    if (envMgr) {
      try {
        const fromEnvMgr = envMgr.get(name, { invalidate: true });
        if (typeof fromEnvMgr === 'string' && fromEnvMgr.trim().length > 0) {
          value = fromEnvMgr.trim();
        }
      } catch {
        // Hors environnement Monday Code : bascule silencieuse
      }
    }
  }

  if (!value) {
    const fromEnv = process.env[name];
    if (typeof fromEnv === 'string' && fromEnv.trim().length > 0) {
      value = fromEnv.trim();
    }
  }

  if (!value) {
    memoryCache.delete(name);
    throw new Error(`Secret manquant : ${name}`);
  }

  memoryCache.set(name, { value, expiresAt: now + SECRET_CACHE_TTL_MS });
  return value;
}

export function getOptionalSecret(name: SecretName): string | undefined {
  try {
    return getSecret(name);
  } catch {
    return undefined;
  }
}

export function clearSecretCacheForTests(): void {
  memoryCache.clear();
}
