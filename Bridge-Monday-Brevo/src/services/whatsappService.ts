import { SecureStorage } from '@mondaycom/apps-sdk';
import { getOptionalSecret, getSecret } from '../config/secrets';
import { createItemUpdate, mondayGraphQL } from './monday';
import { logger } from '../utils/logger';

export const WHATSAPP_GRAPH_API_VERSION = 'v25.0';
const WHATSAPP_GRAPH_BASE = `https://graph.facebook.com/${WHATSAPP_GRAPH_API_VERSION}`;

// Tableaux Monday officiels (espace Enchantement salarié — 8288835)
export const BOARD_WHATSAPP_MESSAGES_ID = '5108574626';
export const BOARD_SALARIES_ID = '5108574616';

export const WHATSAPP_WINDOW_24H_MS = 24 * 60 * 60 * 1000;
export const WHATSAPP_STATE_STORAGE_KEY = 'gf_whatsapp_state_v1';
export const DEFAULT_SANDBOX_TEMPLATE = {
  name: 'hello_world',
  languageCode: 'en_US',
} as const;

const WHATSAPP_MSG_COLS = {
  salarie: 'text_mm9eesg2',
  phone: 'text_mm9e4qyw',
  statut: 'color_mm9epdm8',
} as const;

const SALARIES_COLS = {
  phone: 'text_mm9esavp',
} as const;

export type WhatsAppMessageStatus = 'sent' | 'delivered' | 'read' | 'failed';
export type WhatsAppSendType = 'template' | 'text';
export type WhatsAppErrorCode =
  | 'invalid_phone'
  | 'opted_out_stop'
  | 'recipient_not_allowlisted'
  | 'window_24h_closed'
  | 'empty_text'
  | 'text_too_long'
  | 'meta_sandbox_not_allowed'
  | 'meta_template_not_found'
  | 'meta_window_closed'
  | 'meta_token_expired'
  | 'meta_api_error';

interface TrackedWhatsAppMessage {
  messageId: string;
  boardId: string;
  itemId?: string;
  recipientPhone: string;
  sendType: WhatsAppSendType;
  templateName?: string;
  status: WhatsAppMessageStatus;
  updatedAt: string;
}

export interface InboundWindowRecord {
  at: string; // ISO timestamp
  senderName?: string;
  lastTextPreview?: string;
}

export interface PersistedWhatsAppState {
  version: 1;
  optedOutPhones: Record<string, string>; // normalizedPhone -> ISO timestamp STOP
  lastInboundByPhone: Record<string, InboundWindowRecord>; // normalizedPhone -> last inbound record
}

const STATUS_RANK: Record<WhatsAppMessageStatus, number> = {
  sent: 1,
  delivered: 2,
  read: 3,
  failed: 4,
};

const STATUS_TO_MONDAY_LABEL: Record<WhatsAppMessageStatus, string> = {
  sent: 'Envoyé WhatsApp',
  delivered: 'Reçu WhatsApp',
  read: 'Lu WhatsApp',
  failed: 'Échec WhatsApp',
};

const MAX_IN_MEMORY_WA_IDS = 5000;
const MAX_PERSISTED_INBOUND_ENTRIES = 5000;
const STATE_CACHE_TTL_MS = 15_000;

const trackedMessages = new Map<string, TrackedWhatsAppMessage>();
const optedOutPhones = new Map<string, string>();
const lastInboundByPhone = new Map<string, InboundWindowRecord>();
const processedIncomingMessageIds = new Set<string>();

let lastStateSyncAt = 0;
let stateWriteChain: Promise<void> = Promise.resolve();
let secureStorageSingleton: InstanceType<typeof SecureStorage> | null | undefined = undefined;

function getSecureStorage(): InstanceType<typeof SecureStorage> | null {
  if (secureStorageSingleton !== undefined) return secureStorageSingleton;
  try {
    secureStorageSingleton = new SecureStorage();
    return secureStorageSingleton;
  } catch {
    secureStorageSingleton = null;
    return null;
  }
}

function setTrackedMessageBounded(messageId: string, entry: TrackedWhatsAppMessage): void {
  if (!trackedMessages.has(messageId) && trackedMessages.size >= MAX_IN_MEMORY_WA_IDS) {
    const oldestKey = trackedMessages.keys().next().value;
    if (oldestKey !== undefined) trackedMessages.delete(oldestKey);
  }
  trackedMessages.set(messageId, entry);
}

function addProcessedIncomingBounded(messageId: string): void {
  if (!processedIncomingMessageIds.has(messageId) && processedIncomingMessageIds.size >= MAX_IN_MEMORY_WA_IDS) {
    const oldestKey = processedIncomingMessageIds.values().next().value;
    if (oldestKey !== undefined) processedIncomingMessageIds.delete(oldestKey);
  }
  processedIncomingMessageIds.add(messageId);
}

function pruneInboundMapIfNeeded(): void {
  if (lastInboundByPhone.size <= MAX_PERSISTED_INBOUND_ENTRIES) return;
  const sorted = Array.from(lastInboundByPhone.entries()).sort((a, b) =>
    String(a[1].at || '').localeCompare(String(b[1].at || ''))
  );
  const toRemove = sorted.length - MAX_PERSISTED_INBOUND_ENTRIES;
  for (let i = 0; i < toRemove; i++) {
    lastInboundByPhone.delete(sorted[i][0]);
  }
}

export interface WhatsAppStorageAdapter {
  get: (key: string) => Promise<PersistedWhatsAppState | null>;
  set: (key: string, value: PersistedWhatsAppState) => Promise<void>;
}

interface WhatsAppServiceDeps {
  fetchFn: typeof fetch;
  mondayGraphQLFn: typeof mondayGraphQL;
  createItemUpdateFn: typeof createItemUpdate;
  storageAdapter: WhatsAppStorageAdapter;
  nowFn: () => number;
}

const defaultStorageAdapter: WhatsAppStorageAdapter = {
  async get(key: string): Promise<PersistedWhatsAppState | null> {
    const st = getSecureStorage();
    if (!st) return null;
    try {
      const val = await st.get<PersistedWhatsAppState>(key);
      if (val && typeof val === 'object') return val;
      return null;
    } catch (err) {
      logger.warn('SecureStorage.get WhatsApp state fallback mémoire', {
        key,
        error: err instanceof Error ? err.message : 'unknown',
      });
      return null;
    }
  },
  async set(key: string, value: PersistedWhatsAppState): Promise<void> {
    const st = getSecureStorage();
    if (!st) return;
    try {
      await st.set(key, value as any);
    } catch (err) {
      logger.warn('SecureStorage.set WhatsApp state échec', {
        key,
        error: err instanceof Error ? err.message : 'unknown',
      });
    }
  },
};

const defaultDeps: WhatsAppServiceDeps = {
  fetchFn: (...args) => fetch(...args),
  mondayGraphQLFn: (...args) => mondayGraphQL(...args),
  createItemUpdateFn: (...args) => createItemUpdate(...args),
  storageAdapter: defaultStorageAdapter,
  nowFn: () => Date.now(),
};

let deps: WhatsAppServiceDeps = { ...defaultDeps };

export function __setWhatsAppTestDeps(overrides?: Partial<WhatsAppServiceDeps>): void {
  deps = { ...defaultDeps, ...(overrides || {}) };
}

export function __resetWhatsAppStateForTests(options?: { keepDeps?: boolean }): void {
  trackedMessages.clear();
  optedOutPhones.clear();
  lastInboundByPhone.clear();
  processedIncomingMessageIds.clear();
  lastStateSyncAt = 0;
  stateWriteChain = Promise.resolve();
  if (!options?.keepDeps) {
    deps = { ...defaultDeps };
  }
}

function mergePersistedIntoMemory(remote: PersistedWhatsAppState | null): void {
  if (!remote || typeof remote !== 'object') return;
  if (remote.optedOutPhones && typeof remote.optedOutPhones === 'object') {
    for (const [phone, iso] of Object.entries(remote.optedOutPhones)) {
      const norm = normalizeWhatsAppPhone(phone);
      if (norm && typeof iso === 'string' && !optedOutPhones.has(norm)) {
        optedOutPhones.set(norm, iso);
      }
    }
  }
  if (remote.lastInboundByPhone && typeof remote.lastInboundByPhone === 'object') {
    for (const [phone, rec] of Object.entries(remote.lastInboundByPhone)) {
      const norm = normalizeWhatsAppPhone(phone);
      if (!norm || !rec || typeof rec.at !== 'string') continue;
      const cur = lastInboundByPhone.get(norm);
      if (!cur || Date.parse(rec.at) > Date.parse(cur.at)) {
        lastInboundByPhone.set(norm, {
          at: rec.at,
          ...(rec.senderName ? { senderName: String(rec.senderName).slice(0, 80) } : {}),
          ...(rec.lastTextPreview ? { lastTextPreview: String(rec.lastTextPreview).slice(0, 120) } : {}),
        });
      }
    }
    pruneInboundMapIfNeeded();
  }
}

function snapshotMemoryState(): PersistedWhatsAppState {
  pruneInboundMapIfNeeded();
  const optedOutObj: Record<string, string> = {};
  for (const [phone, iso] of optedOutPhones.entries()) {
    optedOutObj[phone] = iso;
  }
  const inboundObj: Record<string, InboundWindowRecord> = {};
  for (const [phone, rec] of lastInboundByPhone.entries()) {
    inboundObj[phone] = rec;
  }
  return {
    version: 1,
    optedOutPhones: optedOutObj,
    lastInboundByPhone: inboundObj,
  };
}

/**
 * Recharge l'état persistant WhatsApp (optedOutPhones + fenêtre 24h) depuis SecureStorage
 * avec un cache court (15 s) pour rester synchronisé entre instances Monday Code.
 */
export async function ensureWhatsAppStateLoaded(force = false): Promise<void> {
  const now = deps.nowFn();
  if (!force && lastStateSyncAt > 0 && now - lastStateSyncAt < STATE_CACHE_TTL_MS) {
    return;
  }
  const remote = await deps.storageAdapter.get(WHATSAPP_STATE_STORAGE_KEY);
  mergePersistedIntoMemory(remote);
  lastStateSyncAt = deps.nowFn();
}

async function persistWhatsAppStateMutation(mutator: () => void): Promise<void> {
  const op = stateWriteChain.then(async () => {
    const remote = await deps.storageAdapter.get(WHATSAPP_STATE_STORAGE_KEY);
    mergePersistedIntoMemory(remote);
    mutator();
    const nextState = snapshotMemoryState();
    await deps.storageAdapter.set(WHATSAPP_STATE_STORAGE_KEY, nextState);
    lastStateSyncAt = deps.nowFn();
  });
  stateWriteChain = op.then(
    () => undefined,
    () => undefined
  );
  await op;
}

export class WhatsAppApiError extends Error {
  statusCode: number;
  errorCode: WhatsAppErrorCode;
  metaErrorCode?: number;
  metaSubcode?: number;
  userMessage: string;

  constructor(params: {
    message: string;
    statusCode: number;
    errorCode: WhatsAppErrorCode;
    metaErrorCode?: number;
    metaSubcode?: number;
    userMessage: string;
  }) {
    super(params.message);
    this.name = 'WhatsAppApiError';
    this.statusCode = params.statusCode;
    this.errorCode = params.errorCode;
    this.metaErrorCode = params.metaErrorCode;
    this.metaSubcode = params.metaSubcode;
    this.userMessage = params.userMessage;
  }
}

export function mapMetaWhatsAppError(
  httpStatus: number,
  code?: number,
  rawMessage?: string,
  subcode?: number
): WhatsAppApiError {
  const safeRaw = String(rawMessage || 'Erreur Meta').slice(0, 300);
  const detail = `${httpStatus} (code ${code ?? '?'}) : ${safeRaw}`;
  if (code === 131030) {
    return new WhatsAppApiError({
      message: `WhatsApp Cloud API error: ${detail}`,
      statusCode: 400,
      errorCode: 'meta_sandbox_not_allowed',
      metaErrorCode: 131030,
      metaSubcode: subcode,
      userMessage:
        'Destinataire non autorisé dans le Sandbox Meta (#131030). Ajoutez ce numéro dans la liste blanche de test sur developers.facebook.com.',
    });
  }
  if (code === 132001) {
    return new WhatsAppApiError({
      message: `WhatsApp Cloud API error: ${detail}`,
      statusCode: 400,
      errorCode: 'meta_template_not_found',
      metaErrorCode: 132001,
      metaSubcode: subcode,
      userMessage:
        'Template WhatsApp ou langue introuvable (#132001). Vérifiez le nom du modèle et le code langue (ex. hello_world en en_US).',
    });
  }
  if (code === 131047) {
    return new WhatsAppApiError({
      message: `WhatsApp Cloud API error: ${detail}`,
      statusCode: 422,
      errorCode: 'meta_window_closed',
      metaErrorCode: 131047,
      metaSubcode: subcode,
      userMessage:
        'Fenêtre de 24 h expirée côté Meta (#131047). Envoyez d’abord un modèle (template) d’amorce ; la réponse du destinataire rouvrira 24 h de messages libres.',
    });
  }
  if (code === 190 || httpStatus === 401) {
    return new WhatsAppApiError({
      message: `WhatsApp Cloud API error: ${detail}`,
      statusCode: 401,
      errorCode: 'meta_token_expired',
      metaErrorCode: code ?? 190,
      metaSubcode: subcode,
      userMessage:
        'Token Meta WhatsApp expiré ou invalide (#190). Renouvelez WHATSAPP_TOKEN dans Monday Code (token temporaire 24h ou System User permanent).',
    });
  }
  return new WhatsAppApiError({
    message: `WhatsApp Cloud API error: ${detail}`,
    statusCode: httpStatus >= 400 && httpStatus < 500 ? 400 : 502,
    errorCode: 'meta_api_error',
    metaErrorCode: code,
    metaSubcode: subcode,
    userMessage: `Erreur Meta WhatsApp (${code ? `#${code}` : `HTTP ${httpStatus}`}) : ${safeRaw}`,
  });
}

/**
 * Normalise un numéro au format E.164 sans "+" (attendu par Meta Cloud API : ex. 33612345678).
 * Gère les formats français courants : "06 12 34 56 78", "+33 6...", "+33 (0)6...", "0033 06...".
 */
export function normalizeWhatsAppPhone(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  let clean = trimmed.replace(/[^\d+]/g, '');
  if (!clean) return '';
  if (clean.startsWith('+')) clean = clean.slice(1).replace(/\D/g, '');
  else if (clean.startsWith('00')) clean = clean.slice(2).replace(/\D/g, '');
  else clean = clean.replace(/\D/g, '');

  // Retire le 0 national français conservé après l'indicatif 33 (ex: "+33 (0)6..." -> "3306..." -> "336...")
  if (/^330[1-9]\d{8}$/.test(clean)) {
    clean = `33${clean.slice(3)}`;
  } else if (/^0[1-9]\d{8}$/.test(clean)) {
    clean = `33${clean.slice(1)}`;
  }
  return clean;
}

export function isValidWhatsAppE164(normalized: string): boolean {
  if (!/^[1-9]\d{9,14}$/.test(normalized)) return false;
  if (normalized.startsWith('33') && normalized.length !== 11) return false;
  return true;
}

function phonesMatch(a: string, b: string): boolean {
  const na = normalizeWhatsAppPhone(a);
  const nb = normalizeWhatsAppPhone(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  // Tolérance derniers 9 chiffres (ex. 0612345678 vs 33612345678)
  return na.length >= 9 && nb.length >= 9 && na.slice(-9) === nb.slice(-9);
}

export function isWhatsAppDryRunEnabled(): boolean {
  const raw = String(getOptionalSecret('WHATSAPP_DRY_RUN') || '').trim().toLowerCase();
  return raw === 'true' || raw === '1' || raw === 'yes' || raw === 'on';
}

export function getWhatsAppAllowedRecipients(): string[] {
  const raw = String(getOptionalSecret('WHATSAPP_ALLOWED_RECIPIENTS') || '').trim();
  if (!raw) return [];
  const out = new Set<string>();
  // Séparateurs virgule / point-virgule / retour ligne (jamais l'espace, pour accepter "06 48 84 91 41")
  for (const part of raw.split(/[,;\r\n]+/)) {
    const norm = normalizeWhatsAppPhone(part);
    if (isValidWhatsAppE164(norm)) out.add(norm);
  }
  return Array.from(out);
}

export function isRecipientAllowedByAllowlist(normalizedPhone: string): boolean {
  const allowlist = getWhatsAppAllowedRecipients();
  if (allowlist.length === 0) return true;
  return allowlist.includes(normalizedPhone);
}

export function isOptedOutWhatsAppPhone(phone: string): boolean {
  const norm = normalizeWhatsAppPhone(phone);
  return Boolean(norm && optedOutPhones.has(norm));
}

export function markWhatsAppPhoneOptOut(phone: string): void {
  const norm = normalizeWhatsAppPhone(phone);
  if (norm) optedOutPhones.set(norm, new Date(deps.nowFn()).toISOString());
}

export async function recordWhatsAppPhoneOptOut(phone: string): Promise<void> {
  const norm = normalizeWhatsAppPhone(phone);
  if (!norm) return;
  const iso = new Date(deps.nowFn()).toISOString();
  await persistWhatsAppStateMutation(() => {
    optedOutPhones.set(norm, iso);
  });
}

export async function recordWhatsAppInboundInteraction(params: {
  phone: string;
  eventTimestampMs?: number;
  senderName?: string;
  textPreview?: string;
}): Promise<void> {
  const norm = normalizeWhatsAppPhone(params.phone);
  if (!norm) return;
  const nowMs = deps.nowFn();
  const effectiveMs =
    typeof params.eventTimestampMs === 'number' &&
    Number.isFinite(params.eventTimestampMs) &&
    params.eventTimestampMs > 0
      ? Math.min(params.eventTimestampMs, nowMs)
      : nowMs;
  const iso = new Date(effectiveMs).toISOString();

  await persistWhatsAppStateMutation(() => {
    const existing = lastInboundByPhone.get(norm);
    if (!existing || Date.parse(iso) >= Date.parse(existing.at)) {
      lastInboundByPhone.set(norm, {
        at: iso,
        ...(params.senderName ? { senderName: String(params.senderName).slice(0, 80) } : {}),
        ...(params.textPreview ? { lastTextPreview: String(params.textPreview).slice(0, 120) } : {}),
      });
      pruneInboundMapIfNeeded();
    }
  });
}

export interface WhatsAppRecipientStatus {
  ok: true;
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
  recommendedMode: 'text' | 'template' | 'blocked_stop' | 'blocked_allowlist' | 'invalid_phone';
  defaultSandboxTemplate: { name: string; languageCode: string };
}

export async function getWhatsAppRecipientStatus(rawPhone: string): Promise<WhatsAppRecipientStatus> {
  await ensureWhatsAppStateLoaded();
  const normalized = normalizeWhatsAppPhone(rawPhone);
  const validPhone = isValidWhatsAppE164(normalized);
  const allowlist = getWhatsAppAllowedRecipients();
  const allowlistActive = allowlist.length > 0;
  const allowedByAllowlist = validPhone ? !allowlistActive || allowlist.includes(normalized) : false;
  const dryRun = isWhatsAppDryRunEnabled();

  const optedOutAt = validPhone ? optedOutPhones.get(normalized) || null : null;
  const optedOut = Boolean(optedOutAt);

  const inbound = validPhone ? lastInboundByPhone.get(normalized) : undefined;
  const lastInboundMs = inbound?.at ? Date.parse(inbound.at) : Number.NaN;
  const nowMs = deps.nowFn();
  const expiresMs = Number.isFinite(lastInboundMs) ? lastInboundMs + WHATSAPP_WINDOW_24H_MS : Number.NaN;
  const remainingMs = Number.isFinite(expiresMs) ? Math.max(0, expiresMs - nowMs) : 0;
  const windowOpen = remainingMs > 0;

  let recommendedMode: WhatsAppRecipientStatus['recommendedMode'] = 'template';
  if (!validPhone) recommendedMode = 'invalid_phone';
  else if (optedOut) recommendedMode = 'blocked_stop';
  else if (!allowedByAllowlist) recommendedMode = 'blocked_allowlist';
  else if (windowOpen) recommendedMode = 'text';

  return {
    ok: true,
    phone: normalized,
    validPhone,
    optedOut,
    optedOutAt,
    allowlistActive,
    allowedByAllowlist,
    dryRun,
    windowOpen,
    lastInboundAt: inbound?.at || null,
    windowExpiresAt: Number.isFinite(expiresMs) ? new Date(expiresMs).toISOString() : null,
    remainingMs,
    remainingMinutes: Math.ceil(remainingMs / 60_000),
    recommendedMode,
    defaultSandboxTemplate: { ...DEFAULT_SANDBOX_TEMPLATE },
  };
}

export function getWhatsAppGlobalStatus() {
  const allowlist = getWhatsAppAllowedRecipients();
  const bridgeSecret = getOptionalSecret('BRIDGE_API_SECRET') || '';
  return {
    ok: true,
    graphApiVersion: WHATSAPP_GRAPH_API_VERSION,
    dryRun: isWhatsAppDryRunEnabled(),
    allowlistActive: allowlist.length > 0,
    allowlistCount: allowlist.length,
    apiSecretSeparated: bridgeSecret.length >= 8,
    defaultSandboxTemplate: { ...DEFAULT_SANDBOX_TEMPLATE },
  };
}

export function isStopKeywordMessage(rawText: string): boolean {
  const cleaned = String(rawText || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[!?.:;,\s]+/g, ' ')
    .trim();
  if (!cleaned) return false;
  return (
    cleaned === 'stop' ||
    cleaned === 'arret' ||
    cleaned === 'arreter' ||
    cleaned === 'desinscrire' ||
    cleaned === 'desinscription' ||
    cleaned === 'unsubscribe' ||
    cleaned === 'stop whatsapp' ||
    cleaned.startsWith('stop ')
  );
}

export interface SendWhatsAppTemplateInput {
  to: string;
  templateName?: string;
  languageCode?: string;
  bodyParams?: string[];
  components?: Array<Record<string, unknown>>;
  boardId?: string;
  itemId?: string;
}

export interface SendWhatsAppTextInput {
  to: string;
  text: string;
  previewUrl?: boolean;
  boardId?: string;
  itemId?: string;
}

export interface SendWhatsAppResult {
  ok: boolean;
  type: WhatsAppSendType;
  dryRun?: boolean;
  messageId: string;
  to: string;
  templateName?: string;
  languageCode?: string;
  windowOpen?: boolean;
}

async function validateRecipientPreSend(rawTo: string): Promise<string> {
  await ensureWhatsAppStateLoaded();
  const to = normalizeWhatsAppPhone(rawTo);
  if (!isValidWhatsAppE164(to)) {
    throw new WhatsAppApiError({
      message: 'Numéro de téléphone destinataire invalide (format international attendu, ex. 33612345678).',
      statusCode: 400,
      errorCode: 'invalid_phone',
      userMessage: 'Numéro de téléphone invalide : format attendu 06/07 (10 chiffres) ou E.164 (ex. 33612345678).',
    });
  }

  if (isOptedOutWhatsAppPhone(to)) {
    throw new WhatsAppApiError({
      message: 'Envoi bloqué : ce numéro a demandé son désabonnement (STOP).',
      statusCode: 409,
      errorCode: 'opted_out_stop',
      userMessage: 'Envoi bloqué : ce destinataire a envoyé STOP (désinscrit).',
    });
  }

  if (!isRecipientAllowedByAllowlist(to)) {
    throw new WhatsAppApiError({
      message: `Envoi bloqué : le destinataire ***${to.slice(-4)} n'est pas dans WHATSAPP_ALLOWED_RECIPIENTS.`,
      statusCode: 403,
      errorCode: 'recipient_not_allowlisted',
      userMessage:
        'Mode test sécurisé actif : ce numéro ne figure pas dans la liste blanche de test autorisée (WHATSAPP_ALLOWED_RECIPIENTS).',
    });
  }

  return to;
}

async function callMetaMessagesApi(payload: Record<string, unknown>): Promise<string> {
  const token = getSecret('WHATSAPP_TOKEN');
  const phoneNumberId = getSecret('WHATSAPP_PHONE_NUMBER_ID');

  const response = await deps.fetchFn(`${WHATSAPP_GRAPH_BASE}/${encodeURIComponent(phoneNumberId)}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    let errCode: number | undefined;
    let errSubcode: number | undefined;
    let errMsg = `HTTP ${response.status}`;
    try {
      const errBody = (await response.json()) as {
        error?: { message?: string; code?: number; error_subcode?: number };
      };
      if (errBody?.error) {
        errCode = errBody.error.code;
        errSubcode = errBody.error.error_subcode;
        if (errBody.error.message) errMsg = errBody.error.message;
      }
    } catch {
      // ignore
    }
    throw mapMetaWhatsAppError(response.status, errCode, errMsg, errSubcode);
  }

  const data = (await response.json()) as {
    messages?: Array<{ id?: string }>;
  };
  return String(data.messages?.[0]?.id || '').trim();
}

/**
 * Envoie un message modèle (Template) via l'API Meta WhatsApp Cloud (v25.0).
 * Supporte `hello_world` (en_US) par défaut pour valider le flux Sandbox de bout en bout.
 */
export async function sendWhatsAppTemplateMessage(
  input: SendWhatsAppTemplateInput
): Promise<SendWhatsAppResult> {
  const to = await validateRecipientPreSend(input.to);

  const templateName = (input.templateName || DEFAULT_SANDBOX_TEMPLATE.name).trim();
  const languageCode = (
    input.languageCode || (templateName === 'hello_world' ? 'en_US' : 'fr')
  ).trim();

  if (isWhatsAppDryRunEnabled()) {
    const dryId = `wamid.DRY_RUN_${deps.nowFn()}_${Math.random().toString(36).slice(2, 7)}`;
    logger.info('DRY_RUN WhatsApp template simulé (aucun appel Meta)', {
      to: `***${to.slice(-4)}`,
      templateName,
      languageCode,
      messageId: dryId,
    });
    return {
      ok: true,
      type: 'template',
      dryRun: true,
      messageId: dryId,
      to,
      templateName,
      languageCode,
    };
  }

  const components: Array<Record<string, unknown>> = Array.isArray(input.components)
    ? [...input.components]
    : [];

  if (components.length === 0 && Array.isArray(input.bodyParams) && input.bodyParams.length > 0) {
    components.push({
      type: 'body',
      parameters: input.bodyParams.map((text) => ({
        type: 'text',
        text: String(text ?? ''),
      })),
    });
  }

  const payload: Record<string, unknown> = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to,
    type: 'template',
    template: {
      name: templateName,
      language: { code: languageCode },
      ...(components.length > 0 ? { components } : {}),
    },
  };

  const messageId = await callMetaMessagesApi(payload);
  const boardId = String(input.boardId || BOARD_WHATSAPP_MESSAGES_ID);

  if (messageId) {
    setTrackedMessageBounded(messageId, {
      messageId,
      boardId,
      itemId: input.itemId ? String(input.itemId) : undefined,
      recipientPhone: to,
      sendType: 'template',
      templateName,
      status: 'sent',
      updatedAt: new Date(deps.nowFn()).toISOString(),
    });
  }

  if (input.itemId) {
    try {
      await setWhatsAppMondayStatus(boardId, String(input.itemId), STATUS_TO_MONDAY_LABEL.sent);
      void deps
        .createItemUpdateFn(
          String(input.itemId),
          `💬 Template WhatsApp « ${templateName} » envoyé via Meta Cloud API vers +${to}`
        )
        .catch(() => undefined);
    } catch (err) {
      logger.warn('Synchro Monday post-envoi WhatsApp ignorée', {
        itemId: input.itemId,
        error: err instanceof Error ? err.message : 'unknown_error',
      });
    }
  }

  logger.info('Message template WhatsApp envoyé avec succès', {
    to: `***${to.slice(-4)}`,
    templateName,
    languageCode,
    messageId: messageId || null,
  });

  return {
    ok: true,
    type: 'template',
    messageId,
    to,
    templateName,
    languageCode,
  };
}

/**
 * Envoie un message en texte libre (type: "text") via Meta WhatsApp Cloud API.
 * Exige impérativement que la fenêtre de service client de 24 h soit ouverte pour ce numéro
 * (sinon renvoie HTTP 422 / errorCode "window_24h_closed" avant tout appel Meta).
 */
export async function sendWhatsAppTextMessage(
  input: SendWhatsAppTextInput
): Promise<SendWhatsAppResult> {
  const to = await validateRecipientPreSend(input.to);
  const text = String(input.text || '').trim();

  if (!text) {
    throw new WhatsAppApiError({
      message: 'Le contenu du message texte (champ "text") est requis.',
      statusCode: 400,
      errorCode: 'empty_text',
      userMessage: 'Veuillez rédiger un message avant de cliquer sur Envoyer.',
    });
  }

  if (text.length > 4096) {
    throw new WhatsAppApiError({
      message: `Message texte trop long (${text.length} caractères, max 4096).`,
      statusCode: 400,
      errorCode: 'text_too_long',
      userMessage: 'Le message dépasse la limite WhatsApp de 4 096 caractères.',
    });
  }

  // Vérification stricte de la fenêtre de 24 h (issue du dernier message entrant persistant)
  const status = await getWhatsAppRecipientStatus(to);
  if (!status.windowOpen) {
    throw new WhatsAppApiError({
      message: `Fenêtre de service client de 24 h fermée pour ***${to.slice(-4)} — template d'amorce requis.`,
      statusCode: 422,
      errorCode: 'window_24h_closed',
      userMessage:
        'Fenêtre de 24 h fermée : un modèle (template) d’amorce doit d’abord être envoyé. Dès que le destinataire y répond, la saisie libre est débloquée pendant 24 h.',
    });
  }

  if (isWhatsAppDryRunEnabled()) {
    const dryId = `wamid.DRY_RUN_TXT_${deps.nowFn()}_${Math.random().toString(36).slice(2, 7)}`;
    logger.info('DRY_RUN WhatsApp texte libre simulé (aucun appel Meta)', {
      to: `***${to.slice(-4)}`,
      length: text.length,
      messageId: dryId,
    });
    return {
      ok: true,
      type: 'text',
      dryRun: true,
      messageId: dryId,
      to,
      windowOpen: true,
    };
  }

  const payload: Record<string, unknown> = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to,
    type: 'text',
    text: {
      preview_url: Boolean(input.previewUrl),
      body: text,
    },
  };

  const messageId = await callMetaMessagesApi(payload);
  const boardId = String(input.boardId || BOARD_WHATSAPP_MESSAGES_ID);

  if (messageId) {
    setTrackedMessageBounded(messageId, {
      messageId,
      boardId,
      itemId: input.itemId ? String(input.itemId) : undefined,
      recipientPhone: to,
      sendType: 'text',
      status: 'sent',
      updatedAt: new Date(deps.nowFn()).toISOString(),
    });
  }

  if (input.itemId) {
    try {
      await setWhatsAppMondayStatus(boardId, String(input.itemId), STATUS_TO_MONDAY_LABEL.sent);
      void deps
        .createItemUpdateFn(
          String(input.itemId),
          `💬 Message WhatsApp libre envoyé via Meta Cloud API vers +${to} :\n« ${text.slice(0, 600)} »`
        )
        .catch(() => undefined);
    } catch (err) {
      logger.warn('Synchro Monday post-envoi WhatsApp texte ignorée', {
        itemId: input.itemId,
        error: err instanceof Error ? err.message : 'unknown_error',
      });
    }
  }

  logger.info('Message texte libre WhatsApp envoyé avec succès', {
    to: `***${to.slice(-4)}`,
    length: text.length,
    messageId: messageId || null,
  });

  return {
    ok: true,
    type: 'text',
    messageId,
    to,
    windowOpen: true,
  };
}

/**
 * Met à jour la colonne Statut envoi sur le tableau Accompagnements & Messages WhatsApp (5108574626).
 */
async function setWhatsAppMondayStatus(
  boardId: string,
  itemId: string,
  statusLabel: string
): Promise<void> {
  const mutation = `mutation ($boardId: ID!, $itemId: ID!, $vals: JSON!) {
    change_multiple_column_values(
      board_id: $boardId,
      item_id: $itemId,
      column_values: $vals,
      create_labels_if_missing: true
    ) {
      id
    }
  }`;

  const vals: Record<string, unknown> = {
    [WHATSAPP_MSG_COLS.statut]: { label: statusLabel },
  };

  await deps.mondayGraphQLFn(mutation, {
    boardId: String(boardId),
    itemId: String(itemId),
    vals: JSON.stringify(vals),
  });
}

interface MondayPagedBoardItem {
  id: string;
  name: string;
  state?: string;
  column_values?: Array<{ id: string; text?: string | null }>;
}

/**
 * Lit toutes les pages actives d'un tableau Monday via curseur `next_items_page`
 * (évite de rater les salariés ou historiques au-delà de 200/250 lignes).
 */
async function fetchAllBoardItemsPaged(
  boardId: string,
  columnIds: string[],
  maxPages = 10
): Promise<MondayPagedBoardItem[]> {
  const colsLiteral = columnIds.map((id) => `"${id}"`).join(', ');
  const firstQuery = `query ($boardId: [ID!]!) {
    boards(ids: $boardId) {
      items_page(limit: 250) {
        cursor
        items {
          id
          name
          state
          column_values(ids: [${colsLiteral}]) {
            id
            text
          }
        }
      }
    }
  }`;

  const firstData = await deps.mondayGraphQLFn<{
    boards?: Array<{
      items_page?: {
        cursor?: string | null;
        items?: MondayPagedBoardItem[];
      };
    }>;
  }>(firstQuery, { boardId: [boardId] });

  const allItems: MondayPagedBoardItem[] = [];
  const firstPage = firstData.boards?.[0]?.items_page;
  if (Array.isArray(firstPage?.items)) {
    for (const it of firstPage.items) {
      if (!it.state || it.state === 'active') allItems.push(it);
    }
  }

  let cursor = firstPage?.cursor ? String(firstPage.cursor) : null;
  let pageCount = 1;

  while (cursor && pageCount < maxPages) {
    const nextQuery = `query ($cursor: String!) {
      next_items_page(limit: 250, cursor: $cursor) {
        cursor
        items {
          id
          name
          state
          column_values(ids: [${colsLiteral}]) {
            id
            text
          }
        }
      }
    }`;

    const nextData = await deps.mondayGraphQLFn<{
      next_items_page?: {
        cursor?: string | null;
        items?: MondayPagedBoardItem[];
      };
    }>(nextQuery, { cursor });

    const pageItems = nextData.next_items_page?.items || [];
    for (const it of pageItems) {
      if (!it.state || it.state === 'active') allItems.push(it);
    }
    const nextCursor = nextData.next_items_page?.cursor ? String(nextData.next_items_page.cursor) : null;
    if (!nextCursor || nextCursor === cursor) break;
    cursor = nextCursor;
    pageCount += 1;
  }

  return allItems;
}

/**
 * Recherche l'élément le plus récent correspondant à un numéro de téléphone sur le tableau WhatsApp (5108574626)
 * avec pagination curseur complète (`next_items_page`).
 */
async function findLatestWhatsAppMessageItemByPhone(
  phone: string
): Promise<{ itemId: string; name: string; currentStatus: string } | null> {
  const items = await fetchAllBoardItemsPaged(BOARD_WHATSAPP_MESSAGES_ID, [
    WHATSAPP_MSG_COLS.phone,
    WHATSAPP_MSG_COLS.statut,
  ]);

  // Parcours inverse pour récupérer l'envoi le plus récent (hors lignes "Modèle")
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    const phoneText = it.column_values?.find((c) => c.id === WHATSAPP_MSG_COLS.phone)?.text || '';
    const statutText = it.column_values?.find((c) => c.id === WHATSAPP_MSG_COLS.statut)?.text || '';
    if (statutText.toLowerCase().includes('modèle') || statutText.toLowerCase().includes('modele')) {
      continue;
    }
    if (phonesMatch(phoneText, phone)) {
      return {
        itemId: String(it.id),
        name: String(it.name || ''),
        currentStatus: statutText,
      };
    }
  }
  return null;
}

/**
 * Recherche un salarié dans l'annuaire RH (5108574616) par numéro de téléphone
 * avec pagination curseur complète (`next_items_page`).
 */
async function findSalarieItemByPhone(
  phone: string
): Promise<{ itemId: string; name: string } | null> {
  const items = await fetchAllBoardItemsPaged(BOARD_SALARIES_ID, [SALARIES_COLS.phone]);

  for (const it of items) {
    const phoneText = it.column_values?.find((c) => c.id === SALARIES_COLS.phone)?.text || '';
    if (phonesMatch(phoneText, phone)) {
      return { itemId: String(it.id), name: String(it.name || '') };
    }
  }
  return null;
}

/**
 * Traite un statut de livraison WhatsApp (`sent`, `delivered`, `read`, `failed`) reçu par webhook Meta
 * et met à jour le suivi sur Monday.com.
 */
export async function syncWhatsAppStatusToMonday(params: {
  messageId: string;
  recipientPhone: string;
  status: WhatsAppMessageStatus;
  errorDetail?: string;
}): Promise<{ matched: boolean; itemId?: string; skippedDuplicateOrRegression?: boolean }> {
  const { messageId, recipientPhone, status, errorDetail } = params;
  const tracked = messageId ? trackedMessages.get(messageId) : undefined;

  // Empêche toute régression (ex: read -> delivered) ET tout doublon exact sur le même messageId (wamid)
  if (
    tracked &&
    ((status !== 'failed' && STATUS_RANK[status] <= STATUS_RANK[tracked.status]) ||
      (status === 'failed' && tracked.status === 'failed'))
  ) {
    return {
      matched: Boolean(tracked.itemId),
      itemId: tracked.itemId,
      skippedDuplicateOrRegression: true,
    };
  }

  let boardId = tracked?.boardId || BOARD_WHATSAPP_MESSAGES_ID;
  let itemId = tracked?.itemId;

  if (!itemId && recipientPhone) {
    const found = await findLatestWhatsAppMessageItemByPhone(recipientPhone);
    if (found) {
      boardId = BOARD_WHATSAPP_MESSAGES_ID;
      itemId = found.itemId;
    }
  }

  if (tracked) {
    tracked.status = status;
    tracked.updatedAt = new Date(deps.nowFn()).toISOString();
    if (itemId) tracked.itemId = itemId;
  } else if (messageId) {
    setTrackedMessageBounded(messageId, {
      messageId,
      boardId,
      itemId,
      recipientPhone: normalizeWhatsAppPhone(recipientPhone),
      sendType: 'template',
      status,
      updatedAt: new Date(deps.nowFn()).toISOString(),
    });
  }

  if (!itemId) {
    logger.info('Statut WhatsApp reçu sans ligne Monday associée', {
      status,
      recipient: recipientPhone ? `***${recipientPhone.slice(-4)}` : 'unknown',
      messageId: messageId || null,
    });
    return { matched: false };
  }

  const mondayLabel = STATUS_TO_MONDAY_LABEL[status];
  await setWhatsAppMondayStatus(boardId, itemId, mondayLabel);

  if (status === 'failed') {
    void deps
      .createItemUpdateFn(
        itemId,
        `⚠️ Échec livraison WhatsApp${errorDetail ? ` : ${errorDetail}` : ''}`
      )
      .catch(() => undefined);
  } else if (status === 'read') {
    void deps
      .createItemUpdateFn(itemId, `✅ Message WhatsApp lu par le destinataire`)
      .catch(() => undefined);
  }

  logger.info('Statut WhatsApp synchronisé sur Monday', {
    boardId,
    itemId,
    status,
    mondayLabel,
  });

  return { matched: true, itemId };
}

/**
 * Traite un message entrant WhatsApp (réponse salarié/contact ou mot-clé STOP -> Opt-out Monday).
 * - Déduplique les livraisons multiples Meta sur un même messageId (`wamid`).
 * - Mémorise et persiste l'horodatage de dernier message entrant (fenêtre 24 h) dans SecureStorage.
 * - Persiste les désinscriptions STOP dans SecureStorage.
 */
export async function handleIncomingWhatsAppMessage(params: {
  fromPhone: string;
  senderName?: string;
  text: string;
  messageId?: string;
  messageTimestampSec?: number;
}): Promise<{ isOptOut: boolean; matchedItemId?: string; duplicate?: boolean }> {
  const { fromPhone, senderName, text, messageId, messageTimestampSec } = params;
  const cleanMsgId = String(messageId || '').trim();
  if (cleanMsgId) {
    if (processedIncomingMessageIds.has(cleanMsgId)) {
      logger.info('Message entrant WhatsApp dupliqué ignoré (même wamid)', { messageId: cleanMsgId });
      return { isOptOut: false, duplicate: true };
    }
    addProcessedIncomingBounded(cleanMsgId);
  }

  const normPhone = normalizeWhatsAppPhone(fromPhone);
  const eventMs =
    typeof messageTimestampSec === 'number' && Number.isFinite(messageTimestampSec) && messageTimestampSec > 0
      ? messageTimestampSec * 1000
      : deps.nowFn();

  const isOptOut = isStopKeywordMessage(text);
  const displaySender = senderName ? `${senderName} (+${normPhone})` : `+${normPhone}`;

  // Mémorise toujours la fenêtre de 24h (hors STOP où l'opt-out reste prioritaire et bloque les envois)
  await recordWhatsAppInboundInteraction({
    phone: normPhone,
    eventTimestampMs: eventMs,
    senderName,
    textPreview: text.trim().slice(0, 120),
  });

  if (isOptOut) {
    await recordWhatsAppPhoneOptOut(normPhone);
  }

  const [msgItem, salarieItem] = await Promise.all([
    findLatestWhatsAppMessageItemByPhone(fromPhone).catch(() => null),
    findSalarieItemByPhone(fromPhone).catch(() => null),
  ]);

  if (isOptOut) {
    if (msgItem) {
      await setWhatsAppMondayStatus(BOARD_WHATSAPP_MESSAGES_ID, msgItem.itemId, 'Désinscrit (STOP)');
      void deps
        .createItemUpdateFn(
          msgItem.itemId,
          `🛑 Opt-out WhatsApp détecté (« ${text.slice(0, 80)} ») de ${displaySender} — envois bloqués automatiquement.`
        )
        .catch(() => undefined);
    }
    if (salarieItem) {
      void deps
        .createItemUpdateFn(
          salarieItem.itemId,
          `🛑 Demande d'arrêt WhatsApp (STOP) reçue de ${displaySender} — ne plus envoyer de messages WhatsApp.`
        )
        .catch(() => undefined);
    }
    logger.warn('Opt-out WhatsApp (STOP) enregistré et persisté', {
      from: `***${normPhone.slice(-4)}`,
      msgItemId: msgItem?.itemId || null,
      salarieItemId: salarieItem?.itemId || null,
    });
    return { isOptOut: true, matchedItemId: msgItem?.itemId || salarieItem?.itemId };
  }

  const safeText = text.trim().slice(0, 1000);
  const targetItemId = msgItem?.itemId || salarieItem?.itemId;
  if (targetItemId && safeText) {
    await deps.createItemUpdateFn(
      targetItemId,
      `💬 Réponse WhatsApp reçue de ${displaySender} :\n« ${safeText} »`
    );
  }

  logger.info('Message entrant WhatsApp traité (fenêtre 24h mise à jour)', {
    from: `***${normPhone.slice(-4)}`,
    matchedItemId: targetItemId || null,
    length: safeText.length,
  });

  return { isOptOut: false, matchedItemId: targetItemId };
}
