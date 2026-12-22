import { getSecret } from '../config/secrets';
import { createItemUpdate, mondayGraphQL } from './monday';
import { logger } from '../utils/logger';

export const WHATSAPP_GRAPH_API_VERSION = 'v25.0';
const WHATSAPP_GRAPH_BASE = `https://graph.facebook.com/${WHATSAPP_GRAPH_API_VERSION}`;

// Tableaux Monday officiels (espace Enchantement salarié — 8288835)
export const BOARD_WHATSAPP_MESSAGES_ID = '5108574626';
export const BOARD_SALARIES_ID = '5108574616';

const WHATSAPP_MSG_COLS = {
  salarie: 'text_mm9eesg2',
  phone: 'text_mm9e4qyw',
  statut: 'color_mm9epdm8',
} as const;

const SALARIES_COLS = {
  phone: 'text_mm9esavp',
} as const;

export type WhatsAppMessageStatus = 'sent' | 'delivered' | 'read' | 'failed';

interface TrackedWhatsAppMessage {
  messageId: string;
  boardId: string;
  itemId?: string;
  recipientPhone: string;
  templateName?: string;
  status: WhatsAppMessageStatus;
  updatedAt: string;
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
const trackedMessages = new Map<string, TrackedWhatsAppMessage>();
const optedOutPhones = new Set<string>();
const processedIncomingMessageIds = new Set<string>();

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

interface WhatsAppServiceDeps {
  fetchFn: typeof fetch;
  mondayGraphQLFn: typeof mondayGraphQL;
  createItemUpdateFn: typeof createItemUpdate;
}

const defaultDeps: WhatsAppServiceDeps = {
  fetchFn: (...args) => fetch(...args),
  mondayGraphQLFn: (...args) => mondayGraphQL(...args),
  createItemUpdateFn: (...args) => createItemUpdate(...args),
};

let deps: WhatsAppServiceDeps = { ...defaultDeps };

export function __setWhatsAppTestDeps(overrides?: Partial<WhatsAppServiceDeps>): void {
  deps = { ...defaultDeps, ...(overrides || {}) };
}

export function __resetWhatsAppStateForTests(): void {
  trackedMessages.clear();
  optedOutPhones.clear();
  processedIncomingMessageIds.clear();
  deps = { ...defaultDeps };
}

export class WhatsAppApiError extends Error {
  statusCode: number;
  metaErrorCode?: number;
  metaSubcode?: number;
  userMessage: string;

  constructor(params: {
    message: string;
    statusCode: number;
    metaErrorCode?: number;
    metaSubcode?: number;
    userMessage: string;
  }) {
    super(params.message);
    this.name = 'WhatsAppApiError';
    this.statusCode = params.statusCode;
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
  const detail = `${httpStatus} (code ${code ?? '?'}) : ${rawMessage || 'Erreur Meta'}`;
  if (code === 131030) {
    return new WhatsAppApiError({
      message: `WhatsApp Cloud API error: ${detail}`,
      statusCode: 400,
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
      metaErrorCode: 132001,
      metaSubcode: subcode,
      userMessage:
        'Template WhatsApp ou langue introuvable (#132001). Vérifiez le nom du modèle et le code langue (ex. hello_world en en_US).',
    });
  }
  if (code === 190 || httpStatus === 401) {
    return new WhatsAppApiError({
      message: `WhatsApp Cloud API error: ${detail}`,
      statusCode: 401,
      metaErrorCode: code ?? 190,
      metaSubcode: subcode,
      userMessage:
        'Token Meta WhatsApp expiré ou invalide (#190). Renouvelez WHATSAPP_TOKEN dans Monday Code (token temporaire 24h ou System User permanent).',
    });
  }
  return new WhatsAppApiError({
    message: `WhatsApp Cloud API error: ${detail}`,
    statusCode: httpStatus >= 400 && httpStatus < 500 ? 400 : 502,
    metaErrorCode: code,
    metaSubcode: subcode,
    userMessage: `Erreur Meta WhatsApp (${code ? `#${code}` : `HTTP ${httpStatus}`}) : ${rawMessage || 'vérifiez la configuration.'}`,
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

export function isOptedOutWhatsAppPhone(phone: string): boolean {
  const norm = normalizeWhatsAppPhone(phone);
  return Boolean(norm && optedOutPhones.has(norm));
}

export function markWhatsAppPhoneOptOut(phone: string): void {
  const norm = normalizeWhatsAppPhone(phone);
  if (norm) optedOutPhones.add(norm);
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

export interface SendWhatsAppResult {
  ok: boolean;
  messageId: string;
  to: string;
  templateName?: string;
  languageCode?: string;
}

/**
 * Envoie un message modèle (Template) via l'API Meta WhatsApp Cloud (v25.0).
 * Supporte `hello_world` (en_US) par défaut pour valider le flux Sandbox de bout en bout.
 */
export async function sendWhatsAppTemplateMessage(
  input: SendWhatsAppTemplateInput
): Promise<SendWhatsAppResult> {
  const to = normalizeWhatsAppPhone(input.to);
  if (!isValidWhatsAppE164(to)) {
    throw new WhatsAppApiError({
      message: 'Numéro de téléphone destinataire invalide (format international attendu, ex. 33612345678).',
      statusCode: 400,
      userMessage: 'Numéro de téléphone invalide : format attendu 06/07 (10 chiffres) ou E.164 (ex. 33612345678).',
    });
  }

  if (isOptedOutWhatsAppPhone(to)) {
    throw new WhatsAppApiError({
      message: 'Envoi bloqué : ce numéro a demandé son désabonnement (STOP).',
      statusCode: 409,
      userMessage: 'Envoi bloqué : ce destinataire a envoyé STOP (désinscrit).',
    });
  }

  const token = getSecret('WHATSAPP_TOKEN');
  const phoneNumberId = getSecret('WHATSAPP_PHONE_NUMBER_ID');

  const templateName = (input.templateName || 'hello_world').trim();
  const languageCode = (
    input.languageCode || (templateName === 'hello_world' ? 'en_US' : 'fr')
  ).trim();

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
  const messageId = String(data.messages?.[0]?.id || '').trim();

  const boardId = String(input.boardId || BOARD_WHATSAPP_MESSAGES_ID);
  if (messageId) {
    setTrackedMessageBounded(messageId, {
      messageId,
      boardId,
      itemId: input.itemId ? String(input.itemId) : undefined,
      recipientPhone: to,
      templateName,
      status: 'sent',
      updatedAt: new Date().toISOString(),
    });
  }

  // Synchronisation optionnelle sur la ligne Monday si itemId est fourni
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
    messageId,
    to,
    templateName,
    languageCode,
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

/**
 * Recherche l'élément le plus récent correspondant à un numéro de téléphone sur le tableau WhatsApp (5108574626).
 */
async function findLatestWhatsAppMessageItemByPhone(
  phone: string
): Promise<{ itemId: string; name: string; currentStatus: string } | null> {
  const query = `query ($boardId: [ID!]!) {
    boards(ids: $boardId) {
      items_page(limit: 200) {
        items {
          id
          name
          state
          column_values(ids: ["${WHATSAPP_MSG_COLS.phone}", "${WHATSAPP_MSG_COLS.statut}"]) {
            id
            text
          }
        }
      }
    }
  }`;

  const data = await deps.mondayGraphQLFn<{
    boards?: Array<{
      items_page?: {
        items?: Array<{
          id: string;
          name: string;
          state?: string;
          column_values?: Array<{ id: string; text?: string | null }>;
        }>;
      };
    }>;
  }>(query, { boardId: [BOARD_WHATSAPP_MESSAGES_ID] });

  const items = (data.boards?.[0]?.items_page?.items || []).filter(
    (it) => !it.state || it.state === 'active'
  );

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
 * Recherche un salarié dans l'annuaire RH (5108574616) par numéro de téléphone.
 */
async function findSalarieItemByPhone(
  phone: string
): Promise<{ itemId: string; name: string } | null> {
  const query = `query ($boardId: [ID!]!) {
    boards(ids: $boardId) {
      items_page(limit: 250) {
        items {
          id
          name
          state
          column_values(ids: ["${SALARIES_COLS.phone}"]) {
            id
            text
          }
        }
      }
    }
  }`;

  const data = await deps.mondayGraphQLFn<{
    boards?: Array<{
      items_page?: {
        items?: Array<{
          id: string;
          name: string;
          state?: string;
          column_values?: Array<{ id: string; text?: string | null }>;
        }>;
      };
    }>;
  }>(query, { boardId: [BOARD_SALARIES_ID] });

  const items = (data.boards?.[0]?.items_page?.items || []).filter(
    (it) => !it.state || it.state === 'active'
  );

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
    tracked.updatedAt = new Date().toISOString();
    if (itemId) tracked.itemId = itemId;
  } else if (messageId) {
    setTrackedMessageBounded(messageId, {
      messageId,
      boardId,
      itemId,
      recipientPhone: normalizeWhatsAppPhone(recipientPhone),
      status,
      updatedAt: new Date().toISOString(),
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
 * Déduplique les livraisons multiples Meta sur un même messageId (`wamid`).
 */
export async function handleIncomingWhatsAppMessage(params: {
  fromPhone: string;
  senderName?: string;
  text: string;
  messageId?: string;
}): Promise<{ isOptOut: boolean; matchedItemId?: string; duplicate?: boolean }> {
  const { fromPhone, senderName, text, messageId } = params;
  const cleanMsgId = String(messageId || '').trim();
  if (cleanMsgId) {
    if (processedIncomingMessageIds.has(cleanMsgId)) {
      logger.info('Message entrant WhatsApp dupliqué ignoré (même wamid)', { messageId: cleanMsgId });
      return { isOptOut: false, duplicate: true };
    }
    addProcessedIncomingBounded(cleanMsgId);
  }

  const isOptOut = isStopKeywordMessage(text);
  const displaySender = senderName ? `${senderName} (+${normalizeWhatsAppPhone(fromPhone)})` : `+${normalizeWhatsAppPhone(fromPhone)}`;

  if (isOptOut) {
    markWhatsAppPhoneOptOut(fromPhone);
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
    logger.warn('Opt-out WhatsApp (STOP) enregistré', {
      from: `***${normalizeWhatsAppPhone(fromPhone).slice(-4)}`,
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

  logger.info('Message entrant WhatsApp traité', {
    from: `***${normalizeWhatsAppPhone(fromPhone).slice(-4)}`,
    matchedItemId: targetItemId || null,
    length: safeText.length,
  });

  return { isOptOut: false, matchedItemId: targetItemId };
}
