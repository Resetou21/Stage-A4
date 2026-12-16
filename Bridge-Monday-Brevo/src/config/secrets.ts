import 'dotenv/config';
import { SecretsManager } from '@mondaycom/apps-sdk';

export type SecretName =
  | 'BREVO_API_KEY'
  | 'MONDAY_API_TOKEN'
  | 'BREVO_WEBHOOK_SECRET'
  | 'WHATSAPP_TOKEN'
  | 'WHATSAPP_PHONE_NUMBER_ID'
  | 'WHATSAPP_WABA_ID'
  | 'WHATSAPP_VERIFY_TOKEN'
  | 'WHATSAPP_APP_SECRET'
  | 'MONDAY_SIGNING_SECRET'
  | 'BRIDGE_API_SECRET'
  | 'BRIDGE_STRICT_JWT'
  | 'EXTRA_ALLOWED_ORIGINS';

let secretsManagerInstance: SecretsManager | null = null;
const memoryCache = new Map<SecretName, string>();

function getSecretsManager(): SecretsManager | null {
  if (secretsManagerInstance) return secretsManagerInstance;
  try {
    secretsManagerInstance = new SecretsManager();
    return secretsManagerInstance;
  } catch {
    return null;
  }
}

/**
 * Lit un secret via SecretsManager (@mondaycom/apps-sdk) sur Monday Code,
 * avec fallback automatique sur process.env pour les tests locaux.
 */
export function getSecret(name: SecretName): string {
  const cached = memoryCache.get(name);
  if (cached) return cached;

  let value: string | undefined;

  const manager = getSecretsManager();
  if (manager) {
    try {
      const fromSdk = manager.get(name, { invalidate: false });
      if (typeof fromSdk === 'string' && fromSdk.trim().length > 0) {
        value = fromSdk.trim();
      }
    } catch {
      // Hors environnement Monday Code : bascule silencieuse vers process.env
    }
  }

  if (!value) {
    const fromEnv = process.env[name];
    if (typeof fromEnv === 'string' && fromEnv.trim().length > 0) {
      value = fromEnv.trim();
    }
  }

  if (!value) {
    throw new Error(`Secret manquant : ${name}`);
  }

  memoryCache.set(name, value);
  return value;
}

export function getOptionalSecret(name: SecretName): string | undefined {
  try {
    return getSecret(name);
  } catch {
    return undefined;
  }
}
