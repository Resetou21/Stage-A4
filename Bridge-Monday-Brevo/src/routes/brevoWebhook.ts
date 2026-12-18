import crypto from 'crypto';
import { Router, Request, Response } from 'express';
import { getSecret } from '../config/secrets';
import { invalidateBrevoInsightsCache, invalidateCampaignEventsCache } from '../services/brevo';
import { applyBrevoTrackingEvent, BrevoTrackingUpdate } from '../services/monday';
import { recordUnsubscribedEmail, recordWebhookStepEvent } from '../services/prospectionStore';
import { logger } from '../utils/logger';

export const brevoWebhookRouter = Router();

interface BrevoWebhookPayload {
  event?: string;
  email?: string;
  tags?: string[];
  tag?: string;
  link?: string;
  ts_event?: number;
  ts?: number;
  'message-id'?: string;
  messageId?: string;
}

function normalizeWebhookEvent(rawEvent: string): BrevoTrackingUpdate['event'] | null {
  if (
    rawEvent === 'opened' ||
    rawEvent === 'unique_opened' ||
    rawEvent === 'first_opening' ||
    rawEvent === 'proxy_open' ||
    rawEvent === 'unique_proxy_open' ||
    rawEvent === 'unique_proxy_opened' ||
    rawEvent === 'loaded_by_proxy'
  ) {
    return 'unique_opened';
  }
  if (rawEvent === 'click' || rawEvent === 'clicks') return 'click';
  if (
    rawEvent === 'hard_bounce' ||
    rawEvent === 'hard_bounces' ||
    rawEvent === 'invalid_email' ||
    rawEvent === 'invalid' ||
    rawEvent === 'blocked'
  ) {
    return 'hard_bounce';
  }
  if (
    rawEvent === 'unsubscribed' ||
    rawEvent === 'unsubscribe' ||
    rawEvent === 'spam' ||
    rawEvent === 'complaint'
  ) {
    return 'unsubscribed';
  }
  return null;
}

function safeCompareSecret(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function isAuthorizedRequest(req: Request): boolean {
  let expectedSecret: string;
  try {
    expectedSecret = getSecret('BREVO_WEBHOOK_SECRET');
  } catch {
    logger.error('BREVO_WEBHOOK_SECRET non configuré');
    return false;
  }

  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token && safeCompareSecret(token, expectedSecret)) {
      return true;
    }
  }

  const querySecret = req.query.secret;
  if (typeof querySecret === 'string' && querySecret.trim().length > 0) {
    if (safeCompareSecret(querySecret.trim(), expectedSecret)) {
      return true;
    }
  }

  return false;
}

function extractRoutingFromTags(payload: BrevoWebhookPayload): {
  boardId?: string;
  itemId?: string;
  subboardId?: string;
  subitemId?: string;
  stepId?: string;
  campaignId?: string;
} {
  const tags: string[] = [];
  if (Array.isArray(payload.tags)) {
    tags.push(...payload.tags.map((t) => String(t).trim()));
  }
  if (typeof payload.tag === 'string' && payload.tag.trim()) {
    tags.push(...payload.tag.split(',').map((t) => t.trim()));
  }

  let boardId: string | undefined;
  let itemId: string | undefined;
  let subboardId: string | undefined;
  let subitemId: string | undefined;
  let stepId: string | undefined;
  let campaignId: string | undefined;

  for (const tag of tags) {
    if (tag.startsWith('board:')) {
      const val = tag.slice('board:'.length).trim();
      if (/^\d+$/.test(val)) boardId = val;
    } else if (tag.startsWith('item:')) {
      const val = tag.slice('item:'.length).trim();
      if (/^\d+$/.test(val)) itemId = val;
    } else if (tag.startsWith('subboard:')) {
      const val = tag.slice('subboard:'.length).trim();
      if (/^\d+$/.test(val)) subboardId = val;
    } else if (tag.startsWith('subitem:')) {
      const val = tag.slice('subitem:'.length).trim();
      if (/^\d+$/.test(val)) subitemId = val;
    } else if (tag.startsWith('step:')) {
      const val = tag.slice('step:'.length).trim();
      if (val) stepId = val;
    } else if (tag.startsWith('camp:')) {
      const val = tag.slice('camp:'.length).trim();
      if (val) campaignId = val;
    }
  }

  return { boardId, itemId, subboardId, subitemId, stepId, campaignId };
}

/**
 * POST /brevo-webhook
 * Déclenchée par les webhooks transactionnels Brevo.
 * Sécurisée par BREVO_WEBHOOK_SECRET (Authorization: Bearer <secret> ou ?secret=<secret>).
 */
brevoWebhookRouter.post('/brevo-webhook', async (req: Request, res: Response) => {
  if (!isAuthorizedRequest(req)) {
    logger.warn('POST /brevo-webhook : requête non autorisée');
    return res.status(401).json({ ok: false, error: 'Unauthorized' });
  }

  const payload = (req.body || {}) as BrevoWebhookPayload;
  const rawEvent = String(payload.event || '').trim().toLowerCase();
  const isDeliveredEvent = rawEvent === 'delivered';
  const isSoftBounceEvent = rawEvent === 'soft_bounce' || rawEvent === 'softbounces' || rawEvent === 'deferred';
  const normalizedEvent = normalizeWebhookEvent(rawEvent);

  const { boardId, itemId, subboardId, subitemId, stepId, campaignId } = extractRoutingFromTags(payload);
  const tsNum = typeof payload.ts_event === 'number' ? payload.ts_event : payload.ts;
  const tsIso =
    typeof tsNum === 'number' && Number.isFinite(tsNum)
      ? new Date(tsNum > 1e12 ? tsNum : tsNum * 1000).toISOString()
      : new Date().toISOString();
  const messageId = String(payload['message-id'] || payload.messageId || '').trim() || undefined;
  const recipientEmail = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : undefined;

  // IMPORTANT ARCHITECTURE ANTI-SATURATION :
  // Lors d'un envoi massif (300+ mails), Brevo déclenche des centaines de webhooks `delivered`/`opened`/`click`
  // simultanés. Écrire le stockage complet de campagne à chaque webhook crée un goulot d'étranglement sur
  // Monday SecureStorage. On persiste donc en temps réel UNIQUEMENT les événements RGPD rares (unsubscribed /
  // spam / hard_bounce), et les KPIs de campagne (`delivered`, `opened`, `click`, `soft_bounce`) sont réconciliés
  // instantanément à la lecture via l'API Brevo `/smtp/statistics/events?tags=camp:<id>` (zéro lock, 100 % exact).
  if (recipientEmail && (normalizedEvent === 'unsubscribed' || normalizedEvent === 'hard_bounce')) {
    await recordUnsubscribedEmail(recipientEmail, normalizedEvent, campaignId).catch((e) => {
      logger.warn('Échec enregistrement RGPD désabonnement/bounce sur webhook Brevo', {
        campaignId,
        email: recipientEmail,
        error: e instanceof Error ? e.message : 'unknown',
      });
    });
  }

  if (campaignId) {
    invalidateCampaignEventsCache(campaignId);
  }
  invalidateBrevoInsightsCache();

  if (!normalizedEvent) {
    if (isDeliveredEvent || isSoftBounceEvent) {
      return res.status(200).json({ ok: true, event: rawEvent, campaignId: campaignId || null });
    }
    logger.info('Événement Brevo ignoré (non suivi)', { event: rawEvent || 'unknown' });
    return res.status(200).json({ ok: true, ignored: true, event: rawEvent });
  }

  // Les campagnes de masse (boardId = 0 ou Tableau complet chantier 1976599627) sont suivies 100 % côté Brevo :
  // on n'effectue AUCUNE requête GraphQL Monday sur ces événements (zéro consommation de quota API Monday !).
  if (!boardId || !itemId || boardId === '0' || itemId === '0' || boardId === '1976599627') {
    return res.status(200).json({ ok: true, campaignId: campaignId || null, event: rawEvent });
  }

  try {
    const trackingPayload: BrevoTrackingUpdate = {
      event: normalizedEvent,
      link: typeof payload.link === 'string' ? payload.link : undefined,
      tsEvent: tsNum,
    };

    // 1. Mise à jour de la fiche prospect parente (statut global)
    const result = await applyBrevoTrackingEvent(boardId, itemId, trackingPayload);

    // 2. Mise à jour du sous-élément dédié à CET e-mail précis (suivi multi-templates indépendant !)
    let subitemUpdatedFields: string[] = [];
    if (subboardId && subitemId) {
      try {
        const subRes = await applyBrevoTrackingEvent(subboardId, subitemId, trackingPayload);
        subitemUpdatedFields = subRes.updatedFields;
      } catch (e) {
        logger.warn('Échec mise à jour tracking sous-élément', {
          subboardId,
          subitemId,
          error: e instanceof Error ? e.message : 'unknown',
        });
      }
    }

    // 3. Mise à jour en temps réel de l'enveloppe étape dans le Hub Commercial
    invalidateBrevoInsightsCache();
    await recordWebhookStepEvent({
      boardId,
      itemId,
      stepId,
      event: normalizedEvent === 'unique_opened' ? 'opened' : normalizedEvent,
      link: typeof payload.link === 'string' ? payload.link : undefined,
      messageId,
      tsIso,
    }).catch((e) => {
      logger.warn('Échec mise à jour stepState sur webhook', {
        itemId,
        stepId,
        error: e instanceof Error ? e.message : 'unknown',
      });
    });

    logger.info('Webhook Brevo appliqué dans Monday (parent + sous-élément) + Prospection', {
      boardId,
      itemId,
      subitemId: subitemId || null,
      stepId,
      event: rawEvent,
      normalizedEvent,
      updatedFields: result.updatedFields,
      subitemUpdatedFields,
      skippedDowngrade: result.skippedDowngrade,
    });

    return res.status(200).json({
      ok: true,
      boardId,
      itemId,
      subitemId: subitemId || null,
      stepId: stepId || null,
      event: rawEvent,
      normalizedEvent,
      updatedFields: result.updatedFields,
      subitemUpdatedFields,
      skippedDowngrade: result.skippedDowngrade,
    });
  } catch (err) {
    logger.error('Erreur lors du traitement /brevo-webhook', {
      boardId,
      itemId,
      event: rawEvent,
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return res.status(500).json({ ok: false, error: 'Failed to process Brevo webhook' });
  }
});
