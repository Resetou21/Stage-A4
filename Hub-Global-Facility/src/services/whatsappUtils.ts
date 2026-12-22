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
    label: 'hello_world (en_US — Modèle Sandbox Meta)',
    description:
      'Modèle officiel d’amorce actif par défaut en test. Dès que le destinataire y répond sur WhatsApp, la fenêtre libre de 24 h s’ouvre.',
  },
  {
    id: 'custom',
    name: '',
    languageCode: 'fr',
    label: 'Autre modèle Meta approuvé (nom personnalisé)',
    description:
      'Pour utiliser un modèle français validé dans Meta WhatsApp Manager (ex. suivi_chantier_facility en fr).',
    isCustom: true,
  },
];

export class WhatsAppClientError extends Error {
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
    this.name = 'WhatsAppClientError';
    this.statusCode = params.statusCode;
    this.errorCode = params.errorCode || 'unknown_error';
    this.metaErrorCode = params.metaErrorCode ?? null;
  }
}

export function normalizePhoneForWhatsAppClient(rawPhone: string): string {
  const trimmed = String(rawPhone || '').trim();
  if (!trimmed) return '';
  let clean = trimmed.replace(/[^\d+]/g, '');
  if (!clean) return '';
  if (clean.startsWith('+')) clean = clean.slice(1).replace(/\D/g, '');
  else if (clean.startsWith('00')) clean = clean.slice(2).replace(/\D/g, '');
  else clean = clean.replace(/\D/g, '');
  if (/^330[1-9]\d{8}$/.test(clean)) return `33${clean.slice(3)}`;
  if (/^0[1-9]\d{8}$/.test(clean)) return `33${clean.slice(1)}`;
  return clean;
}

export function buildWaMeFallbackUrl(rawPhone: string, text?: string): string {
  const clean = normalizePhoneForWhatsAppClient(rawPhone);
  const encoded = text && text.trim() ? `?text=${encodeURIComponent(text.trim())}` : '';
  return clean ? `https://wa.me/${clean}${encoded}` : `https://wa.me/${encoded}`;
}

export function formatRemainingWindowFr(remainingMinutes: number): string {
  if (!Number.isFinite(remainingMinutes) || remainingMinutes <= 0) return 'Expirée';
  const hours = Math.floor(remainingMinutes / 60);
  const mins = remainingMinutes % 60;
  if (hours <= 0) return `${mins} min`;
  if (mins === 0) return `${hours} h`;
  return `${hours} h ${String(mins).padStart(2, '0')} min`;
}

export function formatWhatsAppErrorFr(err: unknown): {
  title: string;
  detail: string;
  tone: 'danger' | 'warning';
} {
  if (err instanceof WhatsAppClientError) {
    if (err.errorCode === 'opted_out_stop' || err.statusCode === 409) {
      return {
        title: 'Destinataire désinscrit (STOP)',
        detail:
          err.message ||
          'Ce numéro a envoyé STOP. Les envois WhatsApp sont bloqués automatiquement (RGPD).',
        tone: 'danger',
      };
    }
    if (err.errorCode === 'recipient_not_allowlisted' || err.statusCode === 403) {
      return {
        title: 'Numéro hors liste blanche de test',
        detail:
          err.message ||
          'Le Bridge est actuellement verrouillé en mode test sécurisé (WHATSAPP_ALLOWED_RECIPIENTS). Seuls les numéros autorisés peuvent recevoir un message.',
        tone: 'warning',
      };
    }
    if (
      err.errorCode === 'window_24h_closed' ||
      err.errorCode === 'meta_window_closed' ||
      err.statusCode === 422
    ) {
      return {
        title: 'Fenêtre libre 24 h fermée — modèle d’amorce requis',
        detail:
          err.message ||
          'Envoyez d’abord un modèle (template) d’amorce. La réponse du destinataire ouvrira automatiquement 24 h de messages libres.',
        tone: 'warning',
      };
    }
    if (err.errorCode === 'meta_token_expired' || err.metaErrorCode === 190 || err.statusCode === 401) {
      return {
        title: 'Authentification expirée ou refusée (401)',
        detail:
          err.metaErrorCode === 190
            ? 'Le jeton Meta WHATSAPP_TOKEN a expiré (#190). Renouvelez-le dans Monday Code (ou passez sur un System User Token permanent).'
            : err.message ||
              'Session Monday non reconnue par le Bridge (vérifiez MONDAY_SIGNING_SECRET ou rechargez la page Monday).',
        tone: 'danger',
      };
    }
    if (err.errorCode === 'meta_sandbox_not_allowed' || err.metaErrorCode === 131030) {
      return {
        title: 'Numéro absent du Sandbox Meta (#131030)',
        detail: err.message,
        tone: 'warning',
      };
    }
    if (err.statusCode === 429) {
      return {
        title: 'Limite d’envois atteinte (429)',
        detail: 'Trop d’envois WhatsApp en peu de temps. Patientez une minute avant de réessayer.',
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
    detail:
      err instanceof Error
        ? err.message
        : 'Impossible de joindre le Bridge WhatsApp. Vérifiez votre connexion et réessayez.',
    tone: 'danger',
  };
}
