import { monday } from '@api/BoardSDK';
import { normalizePhoneForWhatsApp } from './accompagnement';

export const WHATSAPP_BRIDGE_URL = 'https://d9981-service-29717078-ec134457.eu.monday.app';

export type WhatsAppSendType = 'template' | 'text';

export type WhatsAppRecommendedMode =
  | 'text'
  | 'template'
  | 'blocked_stop'
  | 'blocked_allowlist'
  | 'invalid_phone';

export interface WhatsAppRecipientStatus {
  ok: boolean;
  phone: string;
  validPhone: boolean;
  optedOut: boolean;
  optedOutAt: string | null;
  allowlistActive: boolean;
  allowedByAllowlist: boolean;
  dryRun: boolean;
  windowOpen: boolean;
  lastInboundAt: string | null;
  windowExpiresAt: string | null;
  remainingMs: number;
  remainingMinutes: number;
  recommendedMode: WhatsAppRecommendedMode;
  defaultSandboxTemplate: { name: string; languageCode: string };
}

export interface WhatsAppSendResult {
  ok: boolean;
  type: WhatsAppSendType;
  dryRun?: boolean;
  messageId: string;
  to: string;
  templateName?: string;
  languageCode?: string;
  windowOpen?: boolean;
}

export interface WhatsAppTemplateOption {
  id: string;
  name: string;
  languageCode: string;
  label: string;
  description: string;
  isCustom?: boolean;
}

export const WHATSAPP_TEMPLATE_OPTIONS: WhatsAppTemplateOption[] = [
  {
    id: 'hello_world__en_US',
    name: 'hello_world',
    languageCode: 'en_US',
    label: 'hello_world (en_US — Modèle d’amorce Sandbox Meta)',
    description:
      'Modèle officiel actif en test. Dès que le salarié y répond sur WhatsApp, la fenêtre libre de 24 h s’ouvre automatiquement.',
  },
  {
    id: 'custom',
    name: '',
    languageCode: 'fr',
    label: 'Autre modèle Meta approuvé (nom personnalisé)',
    description:
      'Pour un modèle français validé dans Meta WhatsApp Manager (ex. accompagnement_salarie en fr).',
    isCustom: true,
  },
];

export class WhatsAppBridgeError extends Error {
  statusCode: number;
  errorCode: string;
  metaErrorCode: number | null;

  constructor(params: {
    message: string;
    statusCode: number;
    errorCode?: string;
    metaErrorCode?: number | null;
  }) {
    super(params.message);
    this.name = 'WhatsAppBridgeError';
    this.statusCode = params.statusCode;
    this.errorCode = params.errorCode || 'unknown_error';
    this.metaErrorCode = params.metaErrorCode ?? null;
  }
}

let cachedSessionToken: { value: string; fetchedAt: number } | null = null;
const SESSION_TOKEN_TTL_MS = 2 * 60 * 1000;

async function getMondaySessionToken(forceRefresh = false): Promise<string | null> {
  if (!forceRefresh && cachedSessionToken && Date.now() - cachedSessionToken.fetchedAt < SESSION_TOKEN_TTL_MS) {
    return cachedSessionToken.value;
  }
  try {
    const token = await Promise.race<string | null>([
      (monday as any)
        .get('sessionToken')
        .then((res: any) => (typeof res?.data === 'string' && res.data.trim() ? res.data.trim() : null))
        .catch(() => null),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1200)),
    ]);
    if (token) {
      cachedSessionToken = { value: token, fetchedAt: Date.now() };
      return token;
    }
  } catch {
    // ignore
  }
  return null;
}

export function prefetchMondaySessionToken(): void {
  void getMondaySessionToken(false);
}

async function bridgeAuthedFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const buildInit = (token: string | null): RequestInit => {
    const headers = new Headers(init.headers || {});
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    return { ...init, headers };
  };

  const token = await getMondaySessionToken(false);
  const res = await fetch(url, buildInit(token));
  if (res.status === 401 && token) {
    const fresh = await getMondaySessionToken(true);
    if (fresh && fresh !== token) {
      return fetch(url, buildInit(fresh));
    }
  }
  return res;
}

export function formatRemainingWindowFr(remainingMinutes: number): string {
  if (!Number.isFinite(remainingMinutes) || remainingMinutes <= 0) return 'Expirée';
  const hours = Math.floor(remainingMinutes / 60);
  const mins = remainingMinutes % 60;
  if (hours <= 0) return `${mins} min`;
  if (mins === 0) return `${hours} h`;
  return `${hours} h ${String(mins).padStart(2, '0')} min`;
}

export function formatWhatsAppBridgeErrorFr(err: unknown): {
  title: string;
  detail: string;
  tone: 'danger' | 'warning';
} {
  if (err instanceof WhatsAppBridgeError) {
    if (err.errorCode === 'opted_out_stop' || err.statusCode === 409) {
      return {
        title: 'Salarié désinscrit (STOP)',
        detail: err.message || 'Ce numéro a envoyé STOP. Envois WhatsApp bloqués automatiquement.',
        tone: 'danger',
      };
    }
    if (err.errorCode === 'recipient_not_allowlisted' || err.statusCode === 403) {
      return {
        title: 'Mode test sécurisé — Numéro hors liste blanche',
        detail:
          err.message ||
          'Seuls les numéros autorisés dans WHATSAPP_ALLOWED_RECIPIENTS peuvent recevoir un message API pendant la phase de test.',
        tone: 'warning',
      };
    }
    if (
      err.errorCode === 'window_24h_closed' ||
      err.errorCode === 'meta_window_closed' ||
      err.statusCode === 422
    ) {
      return {
        title: 'Fenêtre 24 h fermée — modèle d’amorce requis',
        detail:
          err.message ||
          'Envoyez d’abord le modèle d’amorce. Dès que le salarié répond, la saisie libre est ouverte pendant 24 h.',
        tone: 'warning',
      };
    }
    if (err.errorCode === 'meta_token_expired' || err.metaErrorCode === 190 || err.statusCode === 401) {
      return {
        title: 'Authentification Meta ou Monday expirée (401)',
        detail:
          err.metaErrorCode === 190
            ? 'Le jeton Meta WHATSAPP_TOKEN a expiré (#190). Renouvelez-le dans Monday Code Secrets.'
            : err.message || 'Session Monday invalide : rechargez la page et réessayez.',
        tone: 'danger',
      };
    }
    if (err.errorCode === 'meta_sandbox_not_allowed' || err.metaErrorCode === 131030) {
      return {
        title: 'Numéro hors Sandbox Meta (#131030)',
        detail: err.message,
        tone: 'warning',
      };
    }
    if (err.statusCode === 429) {
      return {
        title: 'Limite d’envois atteinte (429)',
        detail: 'Patientez une minute avant de renvoyer un message.',
        tone: 'warning',
      };
    }
    return {
      title: `Envoi impossible (HTTP ${err.statusCode})`,
      detail: err.message,
      tone: 'danger',
    };
  }

  return {
    title: 'Erreur réseau / Bridge injoignable',
    detail: err instanceof Error ? err.message : 'Vérifiez votre connexion et réessayez.',
    tone: 'danger',
  };
}

export async function fetchWhatsAppRecipientStatus(rawPhone: string): Promise<WhatsAppRecipientStatus> {
  const normalized = normalizePhoneForWhatsApp(rawPhone);
  const url = `${WHATSAPP_BRIDGE_URL}/whatsapp/status?phone=${encodeURIComponent(normalized || rawPhone.trim())}`;
  const res = await bridgeAuthedFetch(url, { method: 'GET' });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new WhatsAppBridgeError({
      message: data?.error || `Erreur vérification statut WhatsApp (HTTP ${res.status})`,
      statusCode: res.status,
      errorCode: data?.errorCode,
      metaErrorCode: data?.metaErrorCode ?? null,
    });
  }
  return data as WhatsAppRecipientStatus;
}

export async function sendWhatsAppViaBridge(payload: {
  to: string;
  type: WhatsAppSendType;
  text?: string;
  templateName?: string;
  languageCode?: string;
  boardId?: string;
  itemId?: string;
}): Promise<WhatsAppSendResult> {
  const res = await bridgeAuthedFetch(`${WHATSAPP_BRIDGE_URL}/whatsapp/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    throw new WhatsAppBridgeError({
      message: data?.error || `Échec de l’envoi WhatsApp (HTTP ${res.status})`,
      statusCode: res.status,
      errorCode: data?.errorCode,
      metaErrorCode: data?.metaErrorCode ?? null,
    });
  }
  return data as WhatsAppSendResult;
}
