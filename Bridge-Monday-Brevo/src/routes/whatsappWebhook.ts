import crypto from 'crypto';
import { Router, Request, Response } from 'express';
import { getOptionalSecret, getSecret } from '../config/secrets';
import {
  WHATSAPP_GRAPH_API_VERSION,
  WhatsAppApiError,
  WhatsAppMessageStatus,
  getWhatsAppAllowedRecipients,
  getWhatsAppGlobalStatus,
  getWhatsAppRecipientStatus,
  handleIncomingWhatsAppMessage,
  isWhatsAppDryRunEnabled,
  sendWhatsAppTemplateMessage,
  sendWhatsAppTextMessage,
  syncWhatsAppStatusToMonday,
} from '../services/whatsappService';
import { logger } from '../utils/logger';

export const whatsappWebhookRouter = Router();

const MAX_RECENT_WEBHOOK_EVENTS = 10;
const recentWebhookEvents: Array<{ receivedAt: string; payload: MetaWebhookPayload }> = [];

interface MetaWebhookStatus {
  id?: string;
  status?: string;
  timestamp?: string;
  recipient_id?: string;
  recipient_user_id?: string;
  parent_recipient_user_id?: string;
  errors?: Array<{ code?: number; title?: string; message?: string }>;
}

interface MetaWebhookContact {
  wa_id?: string;
  user_id?: string;
  parent_user_id?: string;
  profile?: { name?: string; username?: string };
}

interface MetaWebhookMessage {
  id?: string;
  from?: string;
  from_user_id?: string;
  from_parent_user_id?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  button?: { text?: string; payload?: string };
  interactive?: {
    button_reply?: { title?: string };
    list_reply?: { title?: string };
  };
}

interface MetaWebhookPayload {
  object?: string;
  entry?: Array<{
    id?: string;
    time?: number;
    changes?: Array<{
      field?: string;
      value?: {
        messaging_product?: string;
        metadata?: { display_phone_number?: string; phone_number_id?: string };
        contacts?: MetaWebhookContact[];
        statuses?: MetaWebhookStatus[];
        messages?: MetaWebhookMessage[];
      };
    }>;
  }>;
}

function safeCompareToken(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function normalizeMetaStatus(raw?: string): WhatsAppMessageStatus | null {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'sent' || s === 'delivered' || s === 'read' || s === 'failed') {
    return s;
  }
  return null;
}

function extractIncomingText(msg: MetaWebhookMessage): string {
  if (msg.text?.body) return String(msg.text.body).trim();
  if (msg.button?.text) return String(msg.button.text).trim();
  if (msg.interactive?.button_reply?.title) return String(msg.interactive.button_reply.title).trim();
  if (msg.interactive?.list_reply?.title) return String(msg.interactive.list_reply.title).trim();
  return msg.type ? `[Message ${msg.type}]` : '';
}

function parseMetaTimestampSeconds(raw?: string): number | undefined {
  if (!raw) return undefined;
  const num = Number(String(raw).trim());
  if (!Number.isFinite(num) || num <= 0) return undefined;
  return num > 1e12 ? Math.floor(num / 1000) : Math.floor(num);
}

/**
 * GET /whatsapp-webhook (alias /whatsapp/webhook)
 * Handshake de vérification obligatoire Meta Cloud API.
 */
function handleWebhookVerify(req: Request, res: Response) {
  const mode = String(req.query['hub.mode'] || '').trim();
  const verifyToken = String(req.query['hub.verify_token'] || '').trim();
  const challenge = String(req.query['hub.challenge'] || '');

  let expectedToken: string;
  try {
    expectedToken = getSecret('WHATSAPP_VERIFY_TOKEN');
  } catch {
    logger.error('WHATSAPP_VERIFY_TOKEN non configuré');
    return res.sendStatus(403);
  }

  if (mode === 'subscribe' && verifyToken && safeCompareToken(verifyToken, expectedToken)) {
    logger.info('Handshake webhook WhatsApp Meta validé');
    return res.status(200).type('text/plain').send(challenge);
  }

  logger.warn('Tentative de vérification webhook WhatsApp refusée (token ou mode invalide)');
  return res.sendStatus(403);
}

/**
 * POST /whatsapp-webhook (alias /whatsapp/webhook)
 * Réception des événements Meta Cloud API (statuses + messages entrants, compatible v25/v27).
 * Répond HTTP 200 immédiatement pour éviter les retries Meta en boucle.
 */
function handleWebhookPost(req: Request, res: Response) {
  const payload = (req.body || {}) as MetaWebhookPayload;

  recentWebhookEvents.unshift({
    receivedAt: new Date().toISOString(),
    payload,
  });
  if (recentWebhookEvents.length > MAX_RECENT_WEBHOOK_EVENTS) {
    recentWebhookEvents.length = MAX_RECENT_WEBHOOK_EVENTS;
  }

  // Toujours acquitter HTTP 200 immédiatement auprès de Meta
  res.status(200).json({ ok: true });

  // Traitement asynchrone non bloquant
  void processMetaWebhookPayload(payload).catch((err) => {
    logger.error('Erreur traitement asynchrone webhook WhatsApp', {
      error: err instanceof Error ? err.message : 'unknown_error',
    });
  });
}

async function processMetaWebhookPayload(payload: MetaWebhookPayload): Promise<void> {
  const entries = Array.isArray(payload.entry) ? payload.entry : [];
  if (entries.length === 0) return;

  for (const entry of entries) {
    const changes = Array.isArray(entry.changes) ? entry.changes : [];
    for (const change of changes) {
      const value = change?.value;
      if (!value) continue;

      // 1. Statuts de livraison (sent, delivered, read, failed)
      const statuses = Array.isArray(value.statuses) ? value.statuses : [];
      for (const st of statuses) {
        const normalized = normalizeMetaStatus(st.status);
        if (!normalized) continue;
        const errDetail = st.errors
          ?.map((e) => e.message || e.title || (e.code ? `code ${e.code}` : ''))
          .filter(Boolean)
          .join(' | ');

        try {
          await syncWhatsAppStatusToMonday({
            messageId: String(st.id || '').trim(),
            recipientPhone: String(st.recipient_id || '').trim(),
            status: normalized,
            errorDetail: errDetail || undefined,
          });
        } catch (err) {
          logger.error('Erreur synchro statut WhatsApp -> Monday', {
            status: normalized,
            error: err instanceof Error ? err.message : 'unknown_error',
          });
        }
      }

      // 2. Messages entrants (réponses ou mot-clé STOP -> Opt-out + fenêtre 24h)
      // Compatible v27.0 (contacts[].user_id / messages[].from_user_id en plus de wa_id / from)
      const messages = Array.isArray(value.messages) ? value.messages : [];
      const contacts = Array.isArray(value.contacts) ? value.contacts : [];
      for (const msg of messages) {
        const rawFrom = String(msg.from || '').trim();
        const rawFromUserId = String(msg.from_user_id || '').trim();
        const contactMatch = contacts.find(
          (c) =>
            (rawFrom && c.wa_id === rawFrom) ||
            (rawFromUserId && c.user_id === rawFromUserId)
        );
        const fromPhone = rawFrom || String(contactMatch?.wa_id || '').trim();
        if (!fromPhone) {
          logger.info('Message entrant WhatsApp ignoré : aucun numéro wa_id/from disponible', {
            hasUserId: Boolean(rawFromUserId),
            messageId: msg.id || null,
          });
          continue;
        }
        const text = extractIncomingText(msg);
        const messageTimestampSec = parseMetaTimestampSeconds(msg.timestamp);

        try {
          await handleIncomingWhatsAppMessage({
            fromPhone,
            senderName: contactMatch?.profile?.name || contactMatch?.profile?.username,
            text,
            messageId: msg.id,
            messageTimestampSec,
          });
        } catch (err) {
          logger.error('Erreur traitement message entrant WhatsApp', {
            error: err instanceof Error ? err.message : 'unknown_error',
          });
        }
      }
    }
  }
}

whatsappWebhookRouter.get('/whatsapp-webhook', handleWebhookVerify);
whatsappWebhookRouter.post('/whatsapp-webhook', handleWebhookPost);
whatsappWebhookRouter.get('/whatsapp/webhook', handleWebhookVerify);
whatsappWebhookRouter.post('/whatsapp/webhook', handleWebhookPost);

/**
 * POST /whatsapp/send (alias /api/whatsapp/send)
 * Envoie soit un message modèle (`type: "template"`, défaut `hello_world` / `en_US`),
 * soit un message en texte libre (`type: "text"`) si la fenêtre de 24 h est ouverte.
 */
async function handleSendWhatsApp(req: Request, res: Response) {
  const to = String(req.body?.to || req.body?.phone || '').trim();
  const explicitType = String(req.body?.type || '').trim().toLowerCase();
  const rawText = req.body?.text ?? req.body?.message ?? req.body?.body;
  const hasExplicitTemplate = Boolean(req.body?.templateName || req.body?.template);
  const sendType: 'template' | 'text' =
    explicitType === 'text'
      ? 'text'
      : explicitType === 'template'
        ? 'template'
        : rawText !== undefined && !hasExplicitTemplate
          ? 'text'
          : 'template';

  const boardId = req.body?.boardId ? String(req.body.boardId).trim() : undefined;
  const itemId = req.body?.itemId ? String(req.body.itemId).trim() : undefined;

  if (!to) {
    return res.status(400).json({
      ok: false,
      errorCode: 'invalid_phone',
      error: 'Champ "to" (numéro destinataire au format international, ex. 33612345678) requis.',
    });
  }

  try {
    if (sendType === 'text') {
      const result = await sendWhatsAppTextMessage({
        to,
        text: String(rawText ?? ''),
        previewUrl: Boolean(req.body?.previewUrl),
        boardId,
        itemId,
      });
      return res.status(200).json(result);
    }

    const templateName = String(req.body?.templateName || req.body?.template || 'hello_world').trim();
    const languageCode = req.body?.languageCode ? String(req.body.languageCode).trim() : undefined;
    const bodyParams = Array.isArray(req.body?.bodyParams)
      ? req.body.bodyParams.map((p: unknown) => String(p ?? ''))
      : undefined;
    const components = Array.isArray(req.body?.components) ? req.body.components : undefined;

    const result = await sendWhatsAppTemplateMessage({
      to,
      templateName,
      languageCode,
      bodyParams,
      components,
      boardId,
      itemId,
    });
    return res.status(200).json(result);
  } catch (err) {
    if (err instanceof WhatsAppApiError) {
      logger.error('Erreur POST /whatsapp/send (Meta/Validation)', {
        statusCode: err.statusCode,
        errorCode: err.errorCode,
        metaErrorCode: err.metaErrorCode ?? null,
        error: err.message,
      });
      return res.status(err.statusCode).json({
        ok: false,
        errorCode: err.errorCode,
        error: err.userMessage,
        metaErrorCode: err.metaErrorCode ?? null,
        rawError: err.message,
      });
    }
    const message = err instanceof Error ? err.message : 'Failed to send WhatsApp message';
    logger.error('Erreur POST /whatsapp/send', { error: message });
    return res.status(500).json({ ok: false, errorCode: 'meta_api_error', error: message });
  }
}

whatsappWebhookRouter.post('/whatsapp/send', handleSendWhatsApp);
whatsappWebhookRouter.post('/api/whatsapp/send', handleSendWhatsApp);

/**
 * GET /whatsapp/status (alias /api/whatsapp/status)
 * Retourne le statut de la fenêtre de 24 h, opt-out (STOP) et allowlist pour un numéro (?phone=...),
 * ou la configuration globale sûre (sans aucun secret) si ?phone est omis.
 */
async function handleGetWhatsAppStatus(req: Request, res: Response) {
  const rawPhone = String(req.query?.phone || req.query?.to || '').trim();
  try {
    if (!rawPhone) {
      return res.status(200).json(getWhatsAppGlobalStatus());
    }
    const status = await getWhatsAppRecipientStatus(rawPhone);
    return res.status(200).json(status);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load WhatsApp status';
    logger.error('Erreur GET /whatsapp/status', { error: message });
    return res.status(500).json({ ok: false, error: message });
  }
}

whatsappWebhookRouter.get('/whatsapp/status', handleGetWhatsAppStatus);
whatsappWebhookRouter.get('/api/whatsapp/status', handleGetWhatsAppStatus);

/**
 * GET /whatsapp/last-event
 * Renvoie en JSON les 10 derniers payloads bruts reçus par POST /whatsapp-webhook (diagnostic Meta).
 */
whatsappWebhookRouter.get('/whatsapp/last-event', (_req: Request, res: Response) => {
  return res.status(200).json({
    ok: true,
    count: recentWebhookEvents.length,
    events: recentWebhookEvents,
  });
});

/**
 * GET /whatsapp/health
 * Vérification rapide (sans exposer aucun secret) de la configuration WhatsApp Cloud API.
 */
whatsappWebhookRouter.get('/whatsapp/health', (_req: Request, res: Response) => {
  const bridgeSecret = getOptionalSecret('BRIDGE_API_SECRET') || '';
  const allowlist = getWhatsAppAllowedRecipients();
  return res.status(200).json({
    ok: true,
    graphApiVersion: WHATSAPP_GRAPH_API_VERSION,
    configured: {
      token: Boolean(getOptionalSecret('WHATSAPP_TOKEN')),
      phoneNumberId: Boolean(getOptionalSecret('WHATSAPP_PHONE_NUMBER_ID')),
      wabaId: Boolean(getOptionalSecret('WHATSAPP_WABA_ID')),
      verifyToken: Boolean(getOptionalSecret('WHATSAPP_VERIFY_TOKEN')),
      appSecretHmac: Boolean(getOptionalSecret('WHATSAPP_APP_SECRET')),
      bridgeApiSecret: bridgeSecret.length >= 8,
      mondaySigningSecret: Boolean(getOptionalSecret('MONDAY_SIGNING_SECRET')),
    },
    safeguards: {
      dryRun: isWhatsAppDryRunEnabled(),
      allowlistActive: allowlist.length > 0,
      allowlistCount: allowlist.length,
      apiSecretSeparated: bridgeSecret.length >= 8,
    },
  });
});
