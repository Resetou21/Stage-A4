import crypto from 'crypto';
import { Router, Request, Response } from 'express';
import { getSecret } from '../config/secrets';
import { applyBrevoTrackingEvent, BrevoTrackingUpdate } from '../services/monday';
import { logger } from '../utils/logger';

export const brevoWebhookRouter = Router();

interface BrevoWebhookPayload {
  event?: string;
  tags?: string[];
  tag?: string;
  link?: string;
  ts_event?: number;
  ts?: number;
}

const SUPPORTED_EVENTS = new Set<BrevoTrackingUpdate['event']>([
  'unique_opened',
  'click',
  'hard_bounce',
  'unsubscribed',
]);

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

function extractBoardAndItemFromTags(payload: BrevoWebhookPayload): { boardId?: string; itemId?: string } {
  const tags: string[] = [];
  if (Array.isArray(payload.tags)) {
    tags.push(...payload.tags.map((t) => String(t).trim()));
  }
  if (typeof payload.tag === 'string' && payload.tag.trim()) {
    tags.push(...payload.tag.split(',').map((t) => t.trim()));
  }

  let boardId: string | undefined;
  let itemId: string | undefined;

  for (const tag of tags) {
    if (tag.startsWith('board:')) {
      const val = tag.slice('board:'.length).trim();
      if (/^\d+$/.test(val)) boardId = val;
    } else if (tag.startsWith('item:')) {
      const val = tag.slice('item:'.length).trim();
      if (/^\d+$/.test(val)) itemId = val;
    }
  }

  return { boardId, itemId };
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

  if (!SUPPORTED_EVENTS.has(rawEvent as BrevoTrackingUpdate['event'])) {
    logger.info('Événement Brevo ignoré (non suivi)', { event: rawEvent || 'unknown' });
    return res.status(200).json({ ok: true, ignored: true, event: rawEvent });
  }

  const { boardId, itemId } = extractBoardAndItemFromTags(payload);
  if (!boardId || !itemId) {
    logger.info('Webhook Brevo sans tags board:/item: — ignoré', { event: rawEvent });
    return res.status(200).json({ ok: true, ignored: true, reason: 'missing_routing_tags' });
  }

  try {
    const result = await applyBrevoTrackingEvent(boardId, itemId, {
      event: rawEvent as BrevoTrackingUpdate['event'],
      link: typeof payload.link === 'string' ? payload.link : undefined,
      tsEvent: typeof payload.ts_event === 'number' ? payload.ts_event : payload.ts,
    });

    logger.info('Webhook Brevo appliqué dans Monday', {
      boardId,
      itemId,
      event: rawEvent,
      updatedFields: result.updatedFields,
      skippedDowngrade: result.skippedDowngrade,
    });

    return res.status(200).json({
      ok: true,
      boardId,
      itemId,
      event: rawEvent,
      updatedFields: result.updatedFields,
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
