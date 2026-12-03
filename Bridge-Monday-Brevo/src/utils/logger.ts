/**
 * Logger sécurisé : ne jamais logguer de clés API, tokens, variables d'env ou headers HTTP complets.
 */
const REDACTED_KEYS = ['api-key', 'authorization', 'token', 'secret', 'password', 'brevo_api_key', 'monday_api_token'];

function sanitizeMeta(meta?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!meta) return undefined;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    const lower = key.toLowerCase();
    if (REDACTED_KEYS.some((k) => lower.includes(k))) {
      clean[key] = '[REDACTED]';
    } else if (value instanceof Error) {
      clean[key] = value.message;
    } else {
      clean[key] = value;
    }
  }
  return clean;
}

export const logger = {
  info(message: string, meta?: Record<string, unknown>): void {
    const safe = sanitizeMeta(meta);
    console.log(JSON.stringify({ level: 'info', ts: new Date().toISOString(), message, ...(safe ? { meta: safe } : {}) }));
  },
  warn(message: string, meta?: Record<string, unknown>): void {
    const safe = sanitizeMeta(meta);
    console.warn(JSON.stringify({ level: 'warn', ts: new Date().toISOString(), message, ...(safe ? { meta: safe } : {}) }));
  },
  error(message: string, meta?: Record<string, unknown>): void {
    const safe = sanitizeMeta(meta);
    console.error(JSON.stringify({ level: 'error', ts: new Date().toISOString(), message, ...(safe ? { meta: safe } : {}) }));
  },
};
