import dns from 'dns/promises';
import { getSecret } from '../config/secrets';
import { logger } from '../utils/logger';

const BREVO_API_BASE = 'https://api.brevo.com/v3';

const INTERNAL_TAG_RE = /^(board|item|subboard|subitem|step|parcours|camp|tpl):/i;

export function parseTemplateTags(rawTag?: string): string[] {
  if (!rawTag) return [];
  return Array.from(
    new Set(
      String(rawTag)
        .split(/[,;|]+/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0 && !INTERNAL_TAG_RE.test(s))
    )
  );
}

// Caches mémoire courts pour accélérer le Hub sans jamais afficher de données obsolètes
const ACCOUNT_CACHE_TTL_MS = 120_000;
const TEMPLATES_CACHE_TTL_MS = 120_000;
const WEBHOOKS_CACHE_TTL_MS = 120_000;
const INSIGHTS_CACHE_TTL_MS = 35_000;

let accountCache: { ts: number; data: BrevoAccountStatus } | null = null;
let templatesCache: { ts: number; data: BrevoTemplateSummary[] } | null = null;
let webhooksCache: { ts: number; data: SafeBrevoWebhookSummary[] } | null = null;
let insightsCache: { ts: number; data: BrevoInsightsResult } | null = null;
let insightsInflight: Promise<BrevoInsightsResult> | null = null;

export function invalidateBrevoInsightsCache(): void {
  insightsCache = null;
}

export function invalidateBrevoTemplatesCache(): void {
  templatesCache = null;
}

export interface BrevoEmailAttachment {
  name: string;
  content?: string;
  url?: string;
}

export interface SendBrevoTemplateEmailInput {
  toEmail: string;
  toName?: string;
  templateId: number;
  params: Record<string, string>;
  boardId: string;
  itemId: string;
  extraTags?: string[];
  attachment?: BrevoEmailAttachment[];
}

export interface SendBrevoTemplateEmailResult {
  messageId: string;
}

const RETRYABLE_BREVO_HTTP_STATUSES = new Set([429, 502, 503, 504]);

export function isRetryableBrevoStatus(status: number): boolean {
  return RETRYABLE_BREVO_HTTP_STATUSES.has(status);
}

/**
 * Envoie un e-mail via l'API Transactionnelle Brevo (POST /v3/smtp/email).
 * Ne crée/pousse JAMAIS le destinataire dans les contacts Brevo (respecte la limite des 500 contacts Starter).
 * Embarque systématiquement les tags ["board:<boardId>", "item:<itemId>"] pour le routage webhook sans BDD.
 * Effectue 1 retry automatique (800 ms) uniquement sur erreur transitoire explicite (429 / 502 / 503 / 504)
 * où Brevo a garanti ne pas avoir accepté l'envoi (zéro risque de doublon).
 */
export async function sendTransactionalTemplateEmail(
  input: SendBrevoTemplateEmailInput
): Promise<SendBrevoTemplateEmailResult> {
  const apiKey = getSecret('BREVO_API_KEY');

  const extraTags = (input.extraTags || [])
    .map((t) => String(t || '').trim())
    .filter((t) => t.length > 0);

  // IMPORTANT API Brevo : passer `tags[]` sur POST /v3/smtp/email écrase le tag par défaut du template.
  // On récupère donc le(s) tag(s) configuré(s) sur le template Brevo pour les préserver automatiquement !
  let templateTags: string[] = [];
  try {
    const tpls = await listBrevoTemplates(false);
    const tpl = tpls.find((t) => t.id === input.templateId);
    if (tpl?.tags?.length) {
      templateTags = tpl.tags;
    }
  } catch {
    // non bloquant
  }

  const allTags = Array.from(
    new Set([`board:${input.boardId}`, `item:${input.itemId}`, ...templateTags, ...extraTags])
  );

  const payload = {
    to: [
      {
        email: input.toEmail.trim(),
        ...(input.toName && input.toName.trim() ? { name: input.toName.trim() } : {}),
      },
    ],
    templateId: input.templateId,
    params: input.params,
    tags: allTags,
    ...(input.attachment && input.attachment.length > 0 ? { attachment: input.attachment } : {}),
  };

  const payloadJson = JSON.stringify(payload);
  let response = await fetch(`${BREVO_API_BASE}/smtp/email`, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      'api-key': apiKey,
    },
    body: payloadJson,
  });

  if (!response.ok && isRetryableBrevoStatus(response.status)) {
    const retryAfterRaw = Number(response.headers?.get?.('retry-after'));
    const waitMs =
      Number.isFinite(retryAfterRaw) && retryAfterRaw >= 0
        ? Math.min(3_000, Math.round(retryAfterRaw * 1_000))
        : 800;
    logger.warn('Brevo HTTP transitoire sur /smtp/email — 1 tentative de relance sûre', {
      status: response.status,
      waitMs,
      templateId: input.templateId,
    });
    if (waitMs > 0) {
      await new Promise((r) => setTimeout(r, waitMs));
    }
    response = await fetch(`${BREVO_API_BASE}/smtp/email`, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'api-key': apiKey,
      },
      body: payloadJson,
    });
  }

  if (!response.ok) {
    let errorDetail = `HTTP ${response.status}`;
    try {
      const errBody = (await response.json()) as { code?: string; message?: string };
      if (errBody?.code || errBody?.message) {
        errorDetail = `${response.status} (${errBody.code || 'brevo_error'}): ${errBody.message || ''}`.trim();
      }
    } catch {
      // Ignore parse error
    }
    logger.error('Échec envoi transactionnel Brevo', {
      boardId: input.boardId,
      itemId: input.itemId,
      templateId: input.templateId,
      error: errorDetail,
    });
    throw new Error(`Brevo API error: ${errorDetail}`);
  }

  const data = (await response.json()) as { messageId?: string };
  invalidateBrevoInsightsCache();
  return { messageId: data.messageId || '' };
}

export interface BrevoAccountStatus {
  ok: boolean;
  statusCode: number;
  plans: Array<{
    type: string;
    creditsType?: string;
    credits?: number;
  }>;
}

/**
 * Vérifie la connexion Brevo et retourne uniquement le statut et les quotas restants (zéro secret).
 */
export async function checkBrevoAccount(forceRefresh = false): Promise<BrevoAccountStatus> {
  if (!forceRefresh && accountCache && Date.now() - accountCache.ts < ACCOUNT_CACHE_TTL_MS) {
    return accountCache.data;
  }
  const apiKey = getSecret('BREVO_API_KEY');

  const response = await fetch(`${BREVO_API_BASE}/account`, {
    method: 'GET',
    headers: {
      accept: 'application/json',
      'api-key': apiKey,
    },
  });

  if (!response.ok) {
    return { ok: false, statusCode: response.status, plans: [] };
  }

  const data = (await response.json()) as {
    plan?: Array<{ type?: string; creditsType?: string; credits?: number }>;
  };

  const plans = (data.plan || []).map((p) => ({
    type: String(p.type || 'unknown'),
    creditsType: p.creditsType ? String(p.creditsType) : undefined,
    credits: typeof p.credits === 'number' ? p.credits : undefined,
  }));

  const result: BrevoAccountStatus = { ok: true, statusCode: response.status, plans };
  accountCache = { ts: Date.now(), data: result };
  return result;
}

export interface BrevoTemplateSummary {
  id: number;
  name: string;
  subject: string;
  tag: string;
  tags: string[];
  isActive: boolean;
  modifiedAt: string;
}

/**
 * Liste les templates transactionnels Brevo (lecture seule, aucun secret exposé) + leurs tags Brevo.
 */
export async function listBrevoTemplates(forceRefresh = false): Promise<BrevoTemplateSummary[]> {
  if (!forceRefresh && templatesCache && Date.now() - templatesCache.ts < TEMPLATES_CACHE_TTL_MS) {
    return templatesCache.data;
  }
  const apiKey = getSecret('BREVO_API_KEY');

  const response = await fetch(`${BREVO_API_BASE}/smtp/templates?limit=100&sort=desc`, {
    method: 'GET',
    headers: {
      accept: 'application/json',
      'api-key': apiKey,
    },
  });

  if (!response.ok) {
    throw new Error(`Brevo templates HTTP ${response.status}`);
  }

  const data = (await response.json()) as {
    templates?: Array<{
      id?: number;
      name?: string;
      subject?: string;
      tag?: string;
      isActive?: boolean;
      modifiedAt?: string;
      htmlContent?: string;
      sender?: { name?: string; email?: string };
      replyTo?: string;
    }>;
  };

  const nowTs = Date.now();
  const list = (data.templates || [])
    .filter((t) => typeof t.id === 'number')
    .map((t) => {
      const id = Number(t.id);
      const rawTag = String(t.tag || '').trim();
      const name = String(t.name || `Template #${id}`).trim();
      const subject = String(t.subject || '').trim();
      const tags = parseTemplateTags(rawTag);
      const isActive = Boolean(t.isActive);
      const modifiedAt = String(t.modifiedAt || '');

      if (typeof t.htmlContent === 'string' && t.htmlContent.length > 0) {
        templatePreviewCache.set(id, {
          ts: nowTs,
          data: {
            id,
            name,
            subject,
            htmlContent: t.htmlContent,
            senderName: String(t.sender?.name || 'GROUPE FACILITY').trim(),
            senderEmail: String(t.sender?.email || '').trim(),
            replyTo: String(t.replyTo || '').trim(),
            isActive,
            tag: rawTag,
            tags,
            modifiedAt,
          },
        });
      }

      return {
        id,
        name,
        subject,
        tag: rawTag,
        tags,
        isActive,
        modifiedAt,
      };
    })
    .sort((a, b) => Number(b.isActive) - Number(a.isActive) || b.id - a.id);

  templatesCache = { ts: nowTs, data: list };
  return list;
}

export interface BrevoContactEventItem {
  date: string;
  event: string;
  subject: string;
  tag: string;
  link: string;
  messageId?: string;
}

export interface BrevoContactInsight {
  email: string;
  openCount: number;
  distinctOpenedCount: number;
  clickCount: number;
  tags: string[];
  history: BrevoContactEventItem[];
}

export interface BrevoMessageTrackingSummary {
  messageId: string;
  email: string;
  subject: string;
  sentAt?: string;
  delivered?: boolean;
  opened: boolean;
  appleMppOpen?: boolean;
  clicked: boolean;
  unsubscribed?: boolean;
  spamComplaint?: boolean;
  bounced?: boolean;
  softBounce?: boolean;
  hardBounce?: boolean;
  openCount: number;
  clickCount: number;
  firstOpenedAt?: string;
  lastClickedAt?: string;
  lastLink?: string;
}

export interface BrevoInsightsResult {
  tags: string[];
  templateTags: string[];
  templateTagsById: Record<number, string[]>;
  lists: Array<{ id: number; name: string; totalSubscribers: number }>;
  byEmail: Record<string, BrevoContactInsight>;
  byMessageId: Record<string, BrevoMessageTrackingSummary>;
}

/**
 * Récupère l'historique d'ouvertures/clics par email et par messageId + les tags des templates & listes Brevo
 * (avec cache court de 35 s invalidé automatiquement à chaque envoi ou webhook).
 */
export async function fetchBrevoInsights(forceRefresh = false): Promise<BrevoInsightsResult> {
  if (!forceRefresh && insightsCache && Date.now() - insightsCache.ts < INSIGHTS_CACHE_TTL_MS) {
    return insightsCache.data;
  }
  if (!forceRefresh && insightsInflight) {
    return insightsInflight;
  }

  const run = (async (): Promise<BrevoInsightsResult> => {
    const apiKey = getSecret('BREVO_API_KEY');
    const headers = { accept: 'application/json', 'api-key': apiKey };

    const [eventsRes, listsRes, templates] = await Promise.all([
      fetch(`${BREVO_API_BASE}/smtp/statistics/events?limit=500&sort=desc`, { method: 'GET', headers }).catch(() => null),
      fetch(`${BREVO_API_BASE}/contacts/lists?limit=50&offset=0`, { method: 'GET', headers }).catch(() => null),
      listBrevoTemplates(forceRefresh).catch(() => [] as BrevoTemplateSummary[]),
    ]);

    const tagSet = new Set<string>();
    const templateTagSet = new Set<string>();
    const templateTagsById: Record<number, string[]> = {};
    for (const tpl of templates) {
      if (tpl.tags.length > 0) {
        templateTagsById[tpl.id] = tpl.tags;
        tpl.tags.forEach((t) => {
          templateTagSet.add(t);
          tagSet.add(t);
        });
      }
    }

    const byEmail: Record<string, BrevoContactInsight> = {};
    const distinctOpenKeysByEmail = new Map<string, Set<string>>();
    const byMessageId: Record<string, BrevoMessageTrackingSummary> = {};

    if (eventsRes && eventsRes.ok) {
      const evData = (await eventsRes.json()) as {
        events?: Array<{
          email?: string;
          date?: string;
          subject?: string;
          event?: string;
          tag?: string;
          link?: string;
          messageId?: string;
        }>;
      };

      for (const ev of evData.events || []) {
        const email = String(ev.email || '').trim().toLowerCase();
        if (!email) continue;

        const cleanTags = parseTemplateTags(ev.tag);
        const cleanTag = cleanTags.join(', ');
        cleanTags.forEach((t) => tagSet.add(t));

        if (!byEmail[email]) {
          byEmail[email] = {
            email,
            openCount: 0,
            distinctOpenedCount: 0,
            clickCount: 0,
            tags: [],
            history: [],
          };
        }
        if (!distinctOpenKeysByEmail.has(email)) {
          distinctOpenKeysByEmail.set(email, new Set<string>());
        }

        const entry = byEmail[email];
        const evType = String(ev.event || '').toLowerCase();
        const msgId = String(ev.messageId || '').trim();
        const subject = String(ev.subject || '').trim();
        const dateStr = String(ev.date || '');
        const linkStr = String(ev.link || '');

        const isOpen =
          evType === 'opened' ||
          evType === 'unique_opened' ||
          evType === 'first_opening' ||
          evType === 'proxy_open' ||
          evType === 'unique_proxy_open' ||
          evType === 'unique_proxy_opened' ||
          evType === 'loaded_by_proxy';
        const isClick = evType === 'clicks' || evType === 'click';

        if (isOpen) {
          entry.openCount += 1;
          distinctOpenKeysByEmail.get(email)!.add(msgId || `subj:${subject.toLowerCase()}` || dateStr.slice(0, 10));
        } else if (isClick) {
          entry.clickCount += 1;
          // Un clic prouve aussi que le mail a été ouvert (même si les images/pixel étaient bloqués)
          distinctOpenKeysByEmail.get(email)!.add(msgId || `subj:${subject.toLowerCase()}` || dateStr.slice(0, 10));
        }

        const isDelivered = evType === 'delivered';
        const isAppleMpp =
          evType === 'proxy_open' ||
          evType === 'unique_proxy_open' ||
          evType === 'unique_proxy_opened' ||
          evType === 'loaded_by_proxy';
        const isSpam = evType === 'spam' || evType === 'complaint';
        const isUnsub = evType === 'unsubscribed' || evType === 'unsubscribe' || isSpam;
        const isSoftBounce = evType === 'soft_bounce' || evType === 'softbounces' || evType === 'deferred';
        const isHardBounce =
          evType === 'hard_bounce' ||
          evType === 'hardbounces' ||
          evType === 'hard_bounces' ||
          evType === 'invalid_email' ||
          evType === 'blocked' ||
          evType === 'error';
        const isBounce = isSoftBounce || isHardBounce;

        if (msgId) {
          if (!byMessageId[msgId]) {
            byMessageId[msgId] = {
              messageId: msgId,
              email,
              subject,
              delivered: false,
              opened: false,
              appleMppOpen: false,
              clicked: false,
              unsubscribed: false,
              spamComplaint: false,
              bounced: false,
              softBounce: false,
              hardBounce: false,
              openCount: 0,
              clickCount: 0,
            };
          }
          const m = byMessageId[msgId];
          if (subject && !m.subject) m.subject = subject;
          if (isDelivered) {
            m.delivered = true;
          } else if (isOpen) {
            m.delivered = true;
            m.opened = true;
            if (isAppleMpp) m.appleMppOpen = true;
            m.openCount += 1;
            if (!m.firstOpenedAt || dateStr < m.firstOpenedAt) m.firstOpenedAt = dateStr;
          } else if (isClick) {
            m.delivered = true;
            m.clicked = true;
            m.opened = true;
            m.clickCount += 1;
            if (!m.lastClickedAt || dateStr > m.lastClickedAt) m.lastClickedAt = dateStr;
            if (linkStr && !m.lastLink) m.lastLink = linkStr;
          } else if (isUnsub) {
            m.unsubscribed = true;
            if (isSpam) m.spamComplaint = true;
          } else if (isBounce) {
            m.bounced = true;
            if (isSoftBounce) m.softBounce = true;
            if (isHardBounce) m.hardBounce = true;
          }
        }

        for (const t of cleanTags) {
          if (!entry.tags.includes(t)) entry.tags.push(t);
        }
        if (entry.history.length < 40) {
          entry.history.push({
            date: dateStr,
            event: String(ev.event || ''),
            subject,
            tag: cleanTag,
            link: linkStr,
            ...(msgId ? { messageId: msgId } : {}),
          });
        }
      }

      for (const [email, keys] of distinctOpenKeysByEmail.entries()) {
        if (byEmail[email]) {
          byEmail[email].distinctOpenedCount = keys.size;
        }
      }
    }

    const lists: Array<{ id: number; name: string; totalSubscribers: number }> = [];
    if (listsRes && listsRes.ok) {
      const lData = (await listsRes.json()) as {
        lists?: Array<{ id?: number; name?: string; totalSubscribers?: number }>;
      };
      for (const l of lData.lists || []) {
        if (typeof l.id === 'number') {
          const name = String(l.name || `Liste #${l.id}`).trim();
          const subs = Number(l.totalSubscribers || 0);
          lists.push({ id: l.id, name, totalSubscribers: subs });
          if (name && subs > 0) tagSet.add(name);
        }
      }
    }

    const result: BrevoInsightsResult = {
      tags: Array.from(tagSet).sort((a, b) => a.localeCompare(b, 'fr')),
      templateTags: Array.from(templateTagSet).sort((a, b) => a.localeCompare(b, 'fr')),
      templateTagsById,
      lists,
      byEmail,
      byMessageId,
    };
    insightsCache = { ts: Date.now(), data: result };
    return result;
  })();

  insightsInflight = run;
  try {
    return await run;
  } finally {
    if (insightsInflight === run) insightsInflight = null;
  }
}

export interface SafeBrevoWebhookSummary {
  id: number;
  description: string;
  host: string;
  path: string;
  events: string[];
}

/**
 * Liste les webhooks transactionnels configurés sur Brevo sans JAMAIS exposer de secret/query string.
 */
export async function listBrevoWebhooksSafe(forceRefresh = false): Promise<SafeBrevoWebhookSummary[]> {
  if (!forceRefresh && webhooksCache && Date.now() - webhooksCache.ts < WEBHOOKS_CACHE_TTL_MS) {
    return webhooksCache.data;
  }
  const apiKey = getSecret('BREVO_API_KEY');
  const response = await fetch(`${BREVO_API_BASE}/webhooks?type=transactional`, {
    method: 'GET',
    headers: {
      accept: 'application/json',
      'api-key': apiKey,
    },
  });
  if (!response.ok) return [];
  const data = (await response.json()) as {
    webhooks?: Array<{ id?: number; description?: string; url?: string; events?: string[] }>;
  };
  const list = (data.webhooks || []).map((w) => {
    let host = '';
    let path = '';
    try {
      const parsed = new URL(String(w.url || ''));
      host = parsed.hostname;
      path = parsed.pathname;
    } catch {
      host = 'invalid-url';
    }
    return {
      id: Number(w.id || 0),
      description: String(w.description || ''),
      host,
      path,
      events: Array.isArray(w.events) ? w.events.map(String) : [],
    };
  });
  webhooksCache = { ts: Date.now(), data: list };
  return list;
}

export interface DomainDeliverabilityStatus {
  domain: string;
  checkedAt: string;
  brevoCodeOk: boolean;
  dkim1Ok: boolean;
  dkim2Ok: boolean;
  dmarcOk: boolean;
  dmarcRecord: string;
  spfOk: boolean;
  spfRecord: string;
  recommendedSpfPatch: string;
}

let deliverabilityCache: { ts: number; data: DomainDeliverabilityStatus } | null = null;

/**
 * Audit DNS live (lecture seule) de groupefacility.fr : Brevo verification, DKIM (brevo1/brevo2), DMARC et SPF.
 */
export async function checkDomainDeliverability(
  domain = 'groupefacility.fr',
  forceRefresh = false
): Promise<DomainDeliverabilityStatus> {
  if (!forceRefresh && deliverabilityCache && Date.now() - deliverabilityCache.ts < 5 * 60_000) {
    return deliverabilityCache.data;
  }

  const [rootTxt, dmarcTxt, dkim1Cname, dkim2Cname] = await Promise.all([
    dns.resolveTxt(domain).catch(() => [] as string[][]),
    dns.resolveTxt(`_dmarc.${domain}`).catch(() => [] as string[][]),
    dns.resolveCname(`brevo1._domainkey.${domain}`).catch(() => [] as string[]),
    dns.resolveCname(`brevo2._domainkey.${domain}`).catch(() => [] as string[]),
  ]);

  const flatRoot = rootTxt.map((parts) => parts.join(''));
  const flatDmarc = dmarcTxt.map((parts) => parts.join(''));

  const brevoCodeOk = flatRoot.some((t) => /^brevo-code:/i.test(t.trim()));
  const spfRecord = flatRoot.find((t) => /^v=spf1\b/i.test(t.trim())) || '';
  const spfOk = /\binclude:spf\.(brevo|sendinblue)\.com\b/i.test(spfRecord);
  const dmarcRecord = flatDmarc.find((t) => /^v=DMARC1\b/i.test(t.trim())) || '';
  const dmarcOk = Boolean(dmarcRecord);
  const dkim1Ok = dkim1Cname.some((c) => /dkim\.brevo\.com/i.test(c));
  const dkim2Ok = dkim2Cname.some((c) => /dkim\.brevo\.com/i.test(c));

  const recommendedSpfPatch = spfRecord
    ? spfOk
      ? spfRecord
      : spfRecord.replace(/(\s+[-~?]?all)\s*$/i, ' include:spf.brevo.com$1')
    : 'v=spf1 include:spf.brevo.com include:spf.protection.outlook.com ~all';

  const result: DomainDeliverabilityStatus = {
    domain,
    checkedAt: new Date().toISOString(),
    brevoCodeOk,
    dkim1Ok,
    dkim2Ok,
    dmarcOk,
    dmarcRecord,
    spfOk,
    spfRecord,
    recommendedSpfPatch,
  };
  deliverabilityCache = { ts: Date.now(), data: result };
  return result;
}

export interface CreateBrandedTemplateInput {
  templateName: string;
  subject: string;
  tag?: string;
  headline: string;
  bodyText: string;
  ctaLabel: string;
  ctaUrl: string;
  signatureName?: string;
  signatureRole?: string;
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildFacilityBrandedHtml(input: CreateBrandedTemplateInput): string {
  const headline = escapeHtml(input.headline.trim());
  const paragraphs = input.bodyText
    .trim()
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map(
      (p) =>
        `<p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:#1E293B;">${escapeHtml(p).replace(/\n/g, '<br />')}</p>`
    )
    .join('\n');

  const ctaLabel = escapeHtml(input.ctaLabel.trim() || 'Découvrir Groupe Facility');
  const ctaUrl = escapeHtml(
    /^https?:\/\//i.test(input.ctaUrl.trim()) ? input.ctaUrl.trim() : 'https://www.groupefacility.fr'
  );
  const sigName = escapeHtml((input.signatureName || 'L’équipe Groupe Facility').trim());
  const sigRole = escapeHtml((input.signatureRole || 'Propreté & Services associés · Loire-Atlantique').trim());

  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(input.subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F1F6FA;font-family:'Segoe UI',Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#F1F6FA;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;width:100%;background-color:#FFFFFF;border-radius:14px;overflow:hidden;border:1px solid #D7EAF5;">
          <!-- Bandeau d'en-tête Groupe Facility (lisible même si images bloquées sur Outlook) -->
          <tr>
            <td style="background-color:#1B4565;padding:20px 28px;border-bottom:4px solid #F7AC37;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td align="left" valign="middle" style="color:#FFFFFF;font-size:20px;font-weight:900;letter-spacing:0.6px;">
                    GROUPE <span style="color:#F7AC37;">FACILITY</span>
                  </td>
                  <td align="right" valign="middle" style="color:#EBF6FC;font-size:11.5px;font-weight:700;letter-spacing:0.4px;">
                    PROPRETÉ &amp; SERVICES ASSOCIÉS
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Visuel JPG compatible Outlook (incite à cliquer « Afficher le contenu » + déclenche le pixel d'ouverture) -->
          <tr>
            <td style="padding:0;line-height:0;font-size:0;background-color:#1B4565;">
              <img src="https://v298446e1525d36d3d322f957b4290909.cdn2.monday.app/images/hero-banner.jpg" alt="Groupe Facility — Propreté & Services associés" width="600" style="display:block;width:100%;max-width:600px;height:145px;object-fit:cover;border:0;color:#FFFFFF;font-size:13px;" />
            </td>
          </tr>

          <!-- Corps du message -->
          <tr>
            <td style="padding:30px 28px 18px 28px;">
              <h1 style="margin:0 0 18px 0;font-size:21px;line-height:1.3;color:#1B4565;font-weight:800;">
                ${headline}
              </h1>
              <p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:#1E293B;">
                Bonjour <strong>{{ params.INTERLOCUTEUR }}</strong>,
              </p>
              ${paragraphs}

              <!-- Bouton CTA haute visibilité compatible Outlook (100 % tracké au clic même sans images) -->
              <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:24px 0 22px 0;">
                <tr>
                  <td align="center" bgcolor="#1B4565" style="border-radius:8px;">
                    <a href="${ctaUrl}" target="_blank" style="display:inline-block;padding:13px 24px;font-size:14px;font-weight:800;color:#FFFFFF;text-decoration:none;border-radius:8px;border:1px solid #1B4565;">
                      ${ctaLabel} &rarr;
                    </a>
                  </td>
                </tr>
              </table>

              <p style="margin:18px 0 4px 0;font-size:14px;color:#1B4565;font-weight:800;">${sigName}</p>
              <p style="margin:0;font-size:12.5px;color:#64748B;">${sigRole}</p>
            </td>
          </tr>

          <!-- Pied de page & désinscription RGPD -->
          <tr>
            <td style="background-color:#F8FBFE;padding:16px 28px;border-top:1px solid #E2EEF6;font-size:11.5px;line-height:1.5;color:#64748B;">
              Cet e-mail professionnel vous est adressé par <strong>Groupe Facility</strong>.<br />
              Si vous ne souhaitez plus recevoir nos messages, vous pouvez
              <a href="{{ unsubscribe }}" style="color:#3989B7;text-decoration:underline;">vous désinscrire en 1 clic</a>.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function resolveDefaultBrevoSender(apiKey: string): Promise<{ name: string; email: string }> {
  try {
    const res = await fetch(`${BREVO_API_BASE}/senders`, {
      method: 'GET',
      headers: { accept: 'application/json', 'api-key': apiKey },
    });
    if (res.ok) {
      const data = (await res.json()) as {
        senders?: Array<{ name?: string; email?: string; active?: boolean }>;
      };
      const active = (data.senders || []).filter((s) => s.active && s.email);
      const facility =
        active.find((s) => String(s.email).toLowerCase().endsWith('@groupefacility.fr')) || active[0];
      if (facility?.email) {
        return {
          name: String(facility.name || 'GROUPE FACILITY').trim(),
          email: String(facility.email).trim(),
        };
      }
    }
  } catch {
    // fallback ci-dessous
  }
  return { name: 'GROUPE FACILITY', email: 'lguillou@groupefacility.fr' };
}

/**
 * Crée directement un template HTML transactionnel actif aux couleurs Groupe Facility sur Brevo
 * (en-tête logo, texte personnalisé, bouton CTA compatible Outlook, lien désinscription et tag Brevo).
 */
export async function createBrandedFacilityTemplate(
  input: CreateBrandedTemplateInput
): Promise<{ id: number; name: string; tag: string }> {
  const apiKey = getSecret('BREVO_API_KEY');
  const sender = await resolveDefaultBrevoSender(apiKey);
  const htmlContent = buildFacilityBrandedHtml(input);
  const cleanTag = String(input.tag || '').trim();

  const payload: Record<string, unknown> = {
    templateName: input.templateName.trim(),
    subject: input.subject.trim(),
    sender,
    htmlContent,
    isActive: true,
    ...(cleanTag ? { tag: cleanTag } : {}),
  };

  const response = await fetch(`${BREVO_API_BASE}/smtp/templates`, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      'api-key': apiKey,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const err = (await response.json()) as { code?: string; message?: string };
      if (err?.message) detail = `${response.status} (${err.code || 'brevo_error'}): ${err.message}`;
    } catch {
      // ignore
    }
    throw new Error(`Création template Brevo impossible : ${detail}`);
  }

  const created = (await response.json()) as { id?: number };
  invalidateBrevoTemplatesCache();
  invalidateBrevoInsightsCache();
  return {
    id: Number(created.id || 0),
    name: input.templateName.trim(),
    tag: cleanTag,
  };
}

export interface SendCustomHtmlEmailInput {
  toEmail: string;
  toName?: string;
  cc?: Array<{ email: string; name?: string }>;
  subject: string;
  htmlContent: string;
  tags?: string[];
  replyTo?: { email: string; name?: string };
  attachment?: Array<{ name: string; content: string }>;
}

/**
 * Envoie un e-mail transactionnel HTML libre via Brevo (ex. alerte fermeture sanitaire instant T ou rapport fin de tournée).
 */
export async function sendCustomHtmlEmail(
  input: SendCustomHtmlEmailInput
): Promise<{ messageId: string }> {
  const apiKey = getSecret('BREVO_API_KEY');
  const sender = await resolveDefaultBrevoSender(apiKey);
  const cleanToEmail = input.toEmail.trim();
  const toLower = cleanToEmail.toLowerCase();
  const cleanCc = Array.isArray(input.cc)
    ? Array.from(
        new Map(
          input.cc
            .map((c) => ({ email: String(c?.email || '').trim(), name: c?.name ? String(c.name).trim() : undefined }))
            .filter((c) => c.email.includes('@') && c.email.toLowerCase() !== toLower)
            .map((c) => [c.email.toLowerCase(), c])
        ).values()
      )
    : [];

  const payload: Record<string, unknown> = {
    sender,
    to: [
      {
        email: cleanToEmail,
        ...(input.toName && input.toName.trim() ? { name: input.toName.trim() } : {}),
      },
    ],
    ...(cleanCc.length > 0
      ? {
          cc: cleanCc.map((c) => ({
            email: c.email,
            ...(c.name ? { name: c.name } : {}),
          })),
        }
      : {}),
    subject: input.subject.trim(),
    htmlContent: input.htmlContent,
    tags: input.tags && input.tags.length > 0 ? input.tags : ['tournee-sanitaire-test'],
    ...(input.replyTo?.email && input.replyTo.email.includes('@')
      ? {
          replyTo: {
            email: input.replyTo.email.trim(),
            ...(input.replyTo.name?.trim() ? { name: input.replyTo.name.trim() } : {}),
          },
        }
      : {}),
    ...(input.attachment && input.attachment.length > 0 ? { attachment: input.attachment } : {}),
  };

  const response = await fetch(`${BREVO_API_BASE}/smtp/email`, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      'api-key': apiKey,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const err = (await response.json()) as { code?: string; message?: string };
      if (err?.message) detail = `${response.status} (${err.code || 'brevo_error'}): ${err.message}`;
    } catch {
      // ignore
    }
    throw new Error(`Envoi e-mail Brevo impossible : ${detail}`);
  }

  const data = (await response.json()) as { messageId?: string };
  return { messageId: data.messageId || '' };
}

export interface BrevoContactTimelineEvent {
  event: string;
  labelFr: string;
  kind: 'open' | 'click' | 'delivered' | 'sent' | 'bounce' | 'unsub' | 'other';
  date: string;
  subject: string;
  messageId: string;
  templateId: number | null;
  tag: string;
  link: string;
  from: string;
}

export interface BrevoContactMessageSummary {
  messageId: string;
  subject: string;
  from: string;
  sentAt: string;
  lastEventAt: string;
  statusLabel: string;
  statusKind: 'click' | 'open' | 'delivered' | 'sent' | 'bounce' | 'unsub';
  openCount: number;
  clickCount: number;
  clickedLinks: string[];
  tags: string[];
}

export interface BrevoContactHistoryResult {
  email: string;
  sentCount: number;
  deliveredCount: number;
  deliveredRate: number;
  uniqueOpenedCount: number;
  uniqueOpenedRate: number;
  uniqueClickedCount: number;
  uniqueClickedRate: number;
  totalOpens: number;
  totalClicks: number;
  isUnsubscribed: boolean;
  isHardBounced: boolean;
  timeline: BrevoContactTimelineEvent[];
  messages: BrevoContactMessageSummary[];
}

function classifyBrevoEvent(evRaw: string): {
  kind: BrevoContactTimelineEvent['kind'];
  labelFr: string;
} {
  const ev = String(evRaw || '').toLowerCase().trim();
  if (ev === 'opened' || ev === 'unique_opened' || ev === 'uniqueopened' || ev === 'proxy_open' || ev === 'first_opening' || ev === 'loadedbyproxy') {
    return { kind: 'open', labelFr: 'E-mail ouvert' };
  }
  if (ev === 'clicks' || ev === 'click') {
    return { kind: 'click', labelFr: 'Lien cliqué' };
  }
  if (ev === 'delivered') {
    return { kind: 'delivered', labelFr: 'E-mail délivré' };
  }
  if (ev === 'requests' || ev === 'request' || ev === 'sent') {
    return { kind: 'sent', labelFr: 'E-mail envoyé' };
  }
  if (ev === 'unsubscribed' || ev === 'unsubscribe') {
    return { kind: 'unsub', labelFr: 'Désinscrit' };
  }
  if (ev.includes('bounce') || ev === 'blocked' || ev === 'invalid' || ev === 'invalid_email' || ev === 'spam' || ev === 'error') {
    return { kind: 'bounce', labelFr: ev.includes('soft') ? 'Soft bounce' : ev === 'spam' ? 'Signalé spam' : 'Non délivré / Erreur' };
  }
  return { kind: 'other', labelFr: evRaw || 'Événement' };
}

/**
 * Récupère la timeline complète façon fiche contact Brevo (GET /v3/smtp/statistics/events?email=...)
 * + 4 KPIs (Envoyés, Délivrés %, Ouvertures uniques %, Clics uniques %) + résumé par e-mail envoyé.
 */
export async function fetchContactBrevoHistory(emailRaw: string): Promise<BrevoContactHistoryResult> {
  const email = String(emailRaw || '').trim().toLowerCase();
  const empty: BrevoContactHistoryResult = {
    email,
    sentCount: 0,
    deliveredCount: 0,
    deliveredRate: 0,
    uniqueOpenedCount: 0,
    uniqueOpenedRate: 0,
    uniqueClickedCount: 0,
    uniqueClickedRate: 0,
    totalOpens: 0,
    totalClicks: 0,
    isUnsubscribed: false,
    isHardBounced: false,
    timeline: [],
    messages: [],
  };
  if (!email || !email.includes('@')) return empty;

  const apiKey = getSecret('BREVO_API_KEY');
  const url = `${BREVO_API_BASE}/smtp/statistics/events?email=${encodeURIComponent(email)}&limit=100&sort=desc`;
  const resp = await fetch(url, {
    method: 'GET',
    headers: { accept: 'application/json', 'api-key': apiKey },
  });

  if (!resp.ok) {
    throw new Error(`Brevo contact history HTTP ${resp.status}`);
  }

  const data = (await resp.json()) as {
    events?: Array<{
      email?: string;
      date?: string;
      subject?: string;
      messageId?: string;
      event?: string;
      tag?: string;
      from?: string;
      link?: string;
      templateId?: number;
    }>;
  };

  const rawEvents = Array.isArray(data?.events) ? data.events : [];
  const timeline: BrevoContactTimelineEvent[] = [];

  const msgMap = new Map<
    string,
    {
      messageId: string;
      subject: string;
      from: string;
      sentAt: string;
      lastEventAt: string;
      delivered: boolean;
      openCount: number;
      clickCount: number;
      bounced: boolean;
      unsub: boolean;
      clickedLinks: Set<string>;
      tags: Set<string>;
    }
  >();

  let isUnsubscribed = false;
  let isHardBounced = false;
  let totalOpens = 0;
  let totalClicks = 0;

  for (const ev of rawEvents) {
    const { kind, labelFr } = classifyBrevoEvent(ev.event || '');
    const cleanTags = parseTemplateTags(ev.tag);
    const msgId = String(ev.messageId || `${ev.subject || 'email'}_${(ev.date || '').slice(0, 10)}`);
    const date = String(ev.date || '');
    const subject = String(ev.subject || '').trim() || '(Sans objet)';
    const from = String(ev.from || '').trim();
    const link = String(ev.link || '').trim();

    timeline.push({
      event: String(ev.event || ''),
      labelFr,
      kind,
      date,
      subject,
      messageId: msgId,
      templateId: typeof ev.templateId === 'number' ? ev.templateId : null,
      tag: cleanTags[0] || '',
      link,
      from,
    });

    let m = msgMap.get(msgId);
    if (!m) {
      m = {
        messageId: msgId,
        subject,
        from,
        sentAt: date,
        lastEventAt: date,
        delivered: false,
        openCount: 0,
        clickCount: 0,
        bounced: false,
        unsub: false,
        clickedLinks: new Set<string>(),
        tags: new Set<string>(),
      };
      msgMap.set(msgId, m);
    }

    if (subject !== '(Sans objet)' && m.subject === '(Sans objet)') m.subject = subject;
    if (from && !m.from) m.from = from;
    if (date && (!m.sentAt || date < m.sentAt)) m.sentAt = date;
    if (date && (!m.lastEventAt || date > m.lastEventAt)) m.lastEventAt = date;
    cleanTags.forEach((t) => m!.tags.add(t));

    if (kind === 'delivered') m.delivered = true;
    else if (kind === 'open') {
      m.delivered = true;
      m.openCount += 1;
      totalOpens += 1;
    } else if (kind === 'click') {
      m.delivered = true;
      m.clickCount += 1;
      totalClicks += 1;
      if (link) m.clickedLinks.add(link);
    } else if (kind === 'unsub') {
      m.unsub = true;
      isUnsubscribed = true;
    } else if (kind === 'bounce') {
      m.bounced = true;
      isHardBounced = true;
    }
  }

  const messages: BrevoContactMessageSummary[] = Array.from(msgMap.values())
    .map((m) => {
      let statusKind: BrevoContactMessageSummary['statusKind'] = 'sent';
      let statusLabel = 'Envoyé';
      if (m.unsub) {
        statusKind = 'unsub';
        statusLabel = 'Désinscrit';
      } else if (m.bounced && !m.delivered) {
        statusKind = 'bounce';
        statusLabel = 'Non délivré';
      } else if (m.clickCount > 0) {
        statusKind = 'click';
        statusLabel = 'Cliqué';
      } else if (m.openCount > 0) {
        statusKind = 'open';
        statusLabel = 'Ouvert';
      } else if (m.delivered) {
        statusKind = 'delivered';
        statusLabel = 'Délivré';
      }
      return {
        messageId: m.messageId,
        subject: m.subject,
        from: m.from,
        sentAt: m.sentAt,
        lastEventAt: m.lastEventAt,
        statusLabel,
        statusKind,
        openCount: m.openCount,
        clickCount: m.clickCount,
        clickedLinks: Array.from(m.clickedLinks),
        tags: Array.from(m.tags),
      };
    })
    .sort((a, b) => (b.lastEventAt || '').localeCompare(a.lastEventAt || ''));

  const sentCount = messages.length;
  const deliveredCount = messages.filter((m) => m.statusKind !== 'bounce' && (m.statusKind !== 'sent' || m.openCount > 0)).length;
  const uniqueOpenedCount = messages.filter((m) => m.openCount > 0 || m.clickCount > 0).length;
  const uniqueClickedCount = messages.filter((m) => m.clickCount > 0).length;

  const pct = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 100) : 0);

  return {
    email,
    sentCount,
    deliveredCount,
    deliveredRate: pct(deliveredCount, sentCount),
    uniqueOpenedCount,
    uniqueOpenedRate: pct(uniqueOpenedCount, deliveredCount || sentCount),
    uniqueClickedCount,
    uniqueClickedRate: pct(uniqueClickedCount, deliveredCount || sentCount),
    totalOpens,
    totalClicks,
    isUnsubscribed,
    isHardBounced,
    timeline,
    messages,
  };
}

export interface BrevoNativeEmailCampaign {
  id: number;
  name: string;
  subject: string;
  previewText: string;
  status: string; // 'sent' | 'draft' | 'queued' | 'suspended' | ...
  sentDate: string;
  senderName: string;
  senderEmail: string;
  tag: string;
  stats: {
    sent: number;
    delivered: number;
    softBounces: number;
    hardBounces: number;
    uniqueViews: number;
    viewed: number;
    appleMppOpens: number;
    uniqueClicks: number;
    clickers: number;
    unsubscriptions: number;
    complaints: number;
  };
  lists: Array<{
    listId: number;
    name: string;
    sent: number;
    delivered: number;
    uniqueViews: number;
    viewed: number;
    uniqueClicks: number;
    clickers: number;
    unsubscriptions: number;
  }>;
}

let brevoCampaignsCache: { ts: number; data: BrevoNativeEmailCampaign[] } | null = null;
let brevoCampaignsInflight: Promise<BrevoNativeEmailCampaign[]> | null = null;
const BREVO_CAMPAIGNS_TTL_MS = 3 * 60_000;

/**
 * Lit les campagnes e-mail créées / envoyées directement dans Brevo (GET /v3/emailCampaigns)
 * avec leurs statistiques officielles exactes (Délivrés, Soft/Hard bounces, Ouvertures uniques/totales/Apple MPP, Clics, Désinscriptions, Spam).
 */
export async function listBrevoEmailCampaigns(forceRefresh = false): Promise<BrevoNativeEmailCampaign[]> {
  if (!forceRefresh && brevoCampaignsCache && Date.now() - brevoCampaignsCache.ts < BREVO_CAMPAIGNS_TTL_MS) {
    return brevoCampaignsCache.data;
  }
  if (!forceRefresh && brevoCampaignsInflight) {
    return brevoCampaignsInflight;
  }
  const run = (async (): Promise<BrevoNativeEmailCampaign[]> => {
    const apiKey = getSecret('BREVO_API_KEY');
    const [campRes, listsRes] = await Promise.all([
      fetch(`${BREVO_API_BASE}/emailCampaigns?limit=30&offset=0&sort=desc&statistics=globalStats`, {
        method: 'GET',
        headers: { accept: 'application/json', 'api-key': apiKey },
      }),
      fetch(`${BREVO_API_BASE}/contacts/lists?limit=50&offset=0`, {
        method: 'GET',
        headers: { accept: 'application/json', 'api-key': apiKey },
      }).catch(() => null),
    ]);

    if (!campRes.ok) {
      logger.warn('Impossible de lister /v3/emailCampaigns', { status: campRes.status });
      return brevoCampaignsCache?.data || [];
    }

    const listNameById = new Map<number, string>();
    if (listsRes && listsRes.ok) {
      try {
        const ld = (await listsRes.json()) as { lists?: Array<{ id?: number; name?: string }> };
        for (const l of ld.lists || []) {
          if (typeof l.id === 'number') listNameById.set(l.id, String(l.name || `Liste #${l.id}`));
        }
      } catch {
        // ignore
      }
    }

    const json = (await campRes.json()) as { campaigns?: any[] };
    const parsed: BrevoNativeEmailCampaign[] = (json.campaigns || []).map((c: any) => {
      const gs = c.statistics?.globalStats || {};
      const byListRaw = c.statistics?.campaignStats || [];
      const lists = Array.isArray(byListRaw)
        ? byListRaw.map((ls: any) => ({
            listId: Number(ls.listId || 0),
            name: listNameById.get(Number(ls.listId || 0)) || `Liste #${ls.listId || '?'}`,
            sent: Number(ls.sent || 0),
            delivered: Number(ls.delivered || 0),
            uniqueViews: Number(ls.uniqueViews || 0),
            viewed: Number(ls.viewed || 0),
            uniqueClicks: Number(ls.uniqueClicks || 0),
            clickers: Number(ls.clickers || 0),
            unsubscriptions: Number(ls.unsubscriptions || 0),
          }))
        : [];

      return {
        id: Number(c.id || 0),
        name: String(c.name || `Campagne #${c.id || ''}`),
        subject: String(c.subject || ''),
        previewText: String(c.previewText || ''),
        status: String(c.status || 'draft'),
        sentDate: String(c.sentDate || c.scheduledAt || c.modifiedAt || c.createdAt || ''),
        senderName: String(c.sender?.name || 'GROUPE FACILITY'),
        senderEmail: String(c.sender?.email || ''),
        tag: String(c.tag || ''),
        stats: {
          sent: Number(gs.sent || 0),
          delivered: Number(gs.delivered || 0),
          softBounces: Number(gs.softBounces || 0),
          hardBounces: Number(gs.hardBounces || 0),
          uniqueViews: Number(gs.uniqueViews || 0),
          viewed: Number(gs.viewed || 0),
          appleMppOpens: Number(gs.appleMppOpens ?? 0),
          uniqueClicks: Number(gs.uniqueClicks || 0),
          clickers: Number(gs.clickers || 0),
          unsubscriptions: Number(gs.unsubscriptions || 0),
          complaints: Number(gs.complaints || 0),
        },
        lists,
      };
    });

    brevoCampaignsCache = { ts: Date.now(), data: parsed };
    return parsed;
  })().finally(() => {
    if (brevoCampaignsInflight === run) brevoCampaignsInflight = null;
  });

  if (!forceRefresh) brevoCampaignsInflight = run;
  return run;
}

// ============================================================================
// SYNCHRO BLACKLIST BREVO + ÉVÉNEMENTS PAR TAG DE CAMPAGNE (2 500+ ÉVÉNEMENTS)
// ============================================================================

export interface BrevoBlockedContactEntry {
  email: string;
  reason: 'unsubscribed' | 'hard_bounce';
  at: string;
}

let brevoBlockedCache: { ts: number; entries: Map<string, BrevoBlockedContactEntry> } | null = null;
let brevoBlockedInflight: Promise<Map<string, BrevoBlockedContactEntry>> | null = null;
const BREVO_BLACKLIST_TTL_MS = 60_000;

export function invalidateBrevoBlacklistCache(): void {
  brevoBlockedCache = null;
}

/**
 * Récupère l'ensemble des adresses bloquées dans Brevo en fusionnant :
 * 1) `/v3/contacts` (`emailBlacklisted: true` -> désabonné RGPD)
 * 2) `/v3/smtp/blockedContacts` (hard bounces et désinscriptions transactionnelles, y compris clients hors base Contacts Brevo)
 * Conserve la distinction exacte `unsubscribed` vs `hard_bounce` pour ne jamais fausser les stats.
 */
export async function fetchBrevoBlockedEntries(
  forceRefresh = false
): Promise<Map<string, BrevoBlockedContactEntry>> {
  if (!forceRefresh && brevoBlockedCache && Date.now() - brevoBlockedCache.ts < BREVO_BLACKLIST_TTL_MS) {
    return brevoBlockedCache.entries;
  }
  if (!forceRefresh && brevoBlockedInflight) {
    return brevoBlockedInflight;
  }
  const run = (async (): Promise<Map<string, BrevoBlockedContactEntry>> => {
    const apiKey = getSecret('BREVO_API_KEY');
    const headers = { accept: 'application/json', 'api-key': apiKey };
    const result = new Map<string, BrevoBlockedContactEntry>();
    let contactsOk = false;
    let smtpBlockedOk = false;

    try {
      // 1. Contacts marketing blacklistés (`emailBlacklisted: true`)
      let offset = 0;
      const limit = 500;
      for (let page = 0; page < 10; page++) {
        const res = await fetch(`${BREVO_API_BASE}/contacts?limit=${limit}&offset=${offset}`, {
          method: 'GET',
          headers,
        });
        if (!res.ok) break;
        contactsOk = true;
        const json = (await res.json()) as {
          contacts?: Array<{ email?: string | null; emailBlacklisted?: boolean; modifiedAt?: string }>;
        };
        const rows = json.contacts || [];
        for (const c of rows) {
          if (c.emailBlacklisted === true && typeof c.email === 'string' && c.email.includes('@')) {
            const email = c.email.trim().toLowerCase();
            result.set(email, {
              email,
              reason: 'unsubscribed',
              at: String(c.modifiedAt || 'brevo-blacklist'),
            });
          }
        }
        if (rows.length < limit) break;
        offset += limit;
      }

      // 2. Contacts bloqués côté SMTP transactionnel (hard bounces + unsubscribes transactionnels, max limit=100 sur Brevo)
      let smtpOffset = 0;
      const smtpLimit = 100;
      for (let page = 0; page < 10; page++) {
        const res = await fetch(
          `${BREVO_API_BASE}/smtp/blockedContacts?limit=${smtpLimit}&offset=${smtpOffset}`,
          {
            method: 'GET',
            headers,
          }
        );
        if (!res.ok) break;
        smtpBlockedOk = true;
        const json = (await res.json()) as {
          contacts?: Array<{
            email?: string | null;
            blockedAt?: string;
            reason?: string | { code?: string; message?: string };
          }>;
        };
        const rows = json.contacts || [];
        for (const c of rows) {
          if (typeof c.email !== 'string' || !c.email.includes('@')) continue;
          const email = c.email.trim().toLowerCase();
          const rawReason =
            typeof c.reason === 'string'
              ? c.reason
              : String(c.reason?.code || c.reason?.message || '');
          const isUnsub = /unsub|spam|complaint|admin/i.test(rawReason);
          const mappedReason: 'unsubscribed' | 'hard_bounce' = isUnsub ? 'unsubscribed' : 'hard_bounce';
          const prev = result.get(email);
          // Ne jamais rétrograder un désabonnement RGPD en hard_bounce
          if (!prev || (prev.reason !== 'unsubscribed' && mappedReason === 'unsubscribed')) {
            result.set(email, {
              email,
              reason: mappedReason,
              at: String(c.blockedAt || 'brevo-smtp-blocked'),
            });
          }
        }
        if (rows.length < smtpLimit) break;
        smtpOffset += smtpLimit;
      }

      // Si l'un des deux endpoints a échoué temporairement (ex: 429), on conserve les entrées du cache précédent
      if ((!contactsOk || !smtpBlockedOk) && brevoBlockedCache?.entries) {
        for (const [email, entry] of brevoBlockedCache.entries.entries()) {
          if (!result.has(email)) {
            result.set(email, entry);
          }
        }
      }

      if (contactsOk || smtpBlockedOk) {
        brevoBlockedCache = { ts: Date.now(), entries: result };
      }
      return contactsOk || smtpBlockedOk ? result : brevoBlockedCache?.entries || result;
    } catch (err) {
      logger.warn('Impossible de synchroniser la blacklist Brevo', {
        error: err instanceof Error ? err.message : 'unknown',
      });
      return brevoBlockedCache?.entries || result;
    }
  })().finally(() => {
    if (brevoBlockedInflight === run) brevoBlockedInflight = null;
  });

  if (!forceRefresh) brevoBlockedInflight = run;
  return run;
}

/**
 * Compatibilité ascendante : retourne l'ensemble des adresses bloquées/désabonnées Brevo.
 */
export async function fetchBrevoBlacklistedEmails(forceRefresh = false): Promise<Set<string>> {
  const entries = await fetchBrevoBlockedEntries(forceRefresh);
  return new Set(entries.keys());
}

export interface BrevoCampaignTagEventsResult {
  byMessageId: Record<string, BrevoMessageTrackingSummary>;
  byEmail: Record<string, BrevoMessageTrackingSummary>;
  sentEmails: Set<string>;
  sentByStep: Record<string, Set<string>>;
}

const campaignEventsCache = new Map<string, { ts: number; data: BrevoCampaignTagEventsResult }>();
const campaignEventsInflight = new Map<string, Promise<BrevoCampaignTagEventsResult>>();
const CAMPAIGN_EVENTS_TTL_MS = 60_000;

export function invalidateCampaignEventsCache(campaignId?: string): void {
  if (campaignId) {
    campaignEventsCache.delete(String(campaignId).trim());
  } else {
    campaignEventsCache.clear();
  }
}

function createEmptyTagEventsResult(): BrevoCampaignTagEventsResult {
  return { byMessageId: {}, byEmail: {}, sentEmails: new Set<string>(), sentByStep: {} };
}

function applyEventToTrackingSummary(
  m: BrevoMessageTrackingSummary,
  evType: string,
  subject: string,
  dateStr: string,
  linkStr: string
): void {
  if (subject && !m.subject) m.subject = subject;
  if (dateStr && (!m.sentAt || dateStr < m.sentAt)) m.sentAt = dateStr;

  const isDelivered = evType === 'delivered';
  const isAppleMpp =
    evType === 'proxy_open' ||
    evType === 'unique_proxy_open' ||
    evType === 'unique_proxy_opened' ||
    evType === 'loaded_by_proxy';
  const isOpen =
    evType === 'opened' ||
    evType === 'unique_opened' ||
    evType === 'first_opening' ||
    isAppleMpp;
  const isClick = evType === 'clicks' || evType === 'click';
  const isSpam = evType === 'spam' || evType === 'complaint';
  const isUnsub = evType === 'unsubscribed' || evType === 'unsubscribe' || isSpam;
  const isSoftBounce = evType === 'soft_bounce' || evType === 'softbounces';
  const isHardBounce =
    evType === 'hard_bounce' ||
    evType === 'hardbounces' ||
    evType === 'hard_bounces' ||
    evType === 'invalid_email' ||
    evType === 'blocked' ||
    evType === 'error';
  const isBounce = isSoftBounce || isHardBounce;

  if (isDelivered) {
    m.delivered = true;
    if (m.softBounce && !m.hardBounce) {
      m.softBounce = false;
      m.bounced = false;
    }
  } else if (isOpen) {
    m.delivered = true;
    m.opened = true;
    if (isAppleMpp) m.appleMppOpen = true;
    m.openCount += 1;
    if (!m.firstOpenedAt || (dateStr && dateStr < m.firstOpenedAt)) m.firstOpenedAt = dateStr;
  } else if (isClick) {
    m.delivered = true;
    m.clicked = true;
    m.opened = true;
    m.clickCount += 1;
    if (!m.lastClickedAt || (dateStr && dateStr > m.lastClickedAt)) m.lastClickedAt = dateStr;
    if (linkStr && !m.lastLink) m.lastLink = linkStr;
  } else if (isUnsub) {
    m.unsubscribed = true;
    if (isSpam) m.spamComplaint = true;
  } else if (isBounce) {
    if (isHardBounce) {
      m.bounced = true;
      m.hardBounce = true;
    } else if (isSoftBounce && !m.delivered) {
      m.bounced = true;
      m.softBounce = true;
    }
  }
}

/**
 * Récupère l'ensemble des événements Brevo filtrés sur le tag `camp:<campaignId>` (paginé jusqu'à 10 000 événements).
 * Retourne simultanément `byMessageId`, `byEmail` (agrégé tous messageIds confondus) et `sentEmails` (garde anti-doublon multi-instances).
 */
export async function fetchBrevoCampaignEventsByTag(
  campaignId: string,
  forceRefresh = false
): Promise<BrevoCampaignTagEventsResult> {
  const cleanId = String(campaignId || '').trim();
  if (!cleanId) return createEmptyTagEventsResult();

  const cached = campaignEventsCache.get(cleanId);
  if (!forceRefresh && cached && Date.now() - cached.ts < CAMPAIGN_EVENTS_TTL_MS) {
    return cached.data;
  }
  if (!forceRefresh) {
    const existingInflight = campaignEventsInflight.get(cleanId);
    if (existingInflight) return existingInflight;
  }

  const run = (async (): Promise<BrevoCampaignTagEventsResult> => {
    const apiKey = getSecret('BREVO_API_KEY');
    const headers = { accept: 'application/json', 'api-key': apiKey };
    const result = createEmptyTagEventsResult();

    try {
      const tagParam = encodeURIComponent(`camp:${cleanId}`);
      const PAGE_LIMIT = 2500;
      const MAX_PAGES = 4;

      for (let page = 0; page < MAX_PAGES; page++) {
        const offset = page * PAGE_LIMIT;
        const res = await fetch(
          `${BREVO_API_BASE}/smtp/statistics/events?tags=${tagParam}&limit=${PAGE_LIMIT}&offset=${offset}&sort=desc`,
          { method: 'GET', headers }
        );
        if (!res.ok) {
          if (page === 0) return cached?.data || result;
          break;
        }
        const evData = (await res.json()) as {
          events?: Array<{
            email?: string;
            date?: string;
            subject?: string;
            event?: string;
            tag?: string;
            link?: string;
            messageId?: string;
          }>;
        };
        const rows = evData.events || [];

        for (const ev of rows) {
          const rawTag = String(ev.tag || '').toLowerCase();
          if (rawTag.includes('test:true')) continue;

          const msgId = String(ev.messageId || '').trim();
          const email = String(ev.email || '').trim().toLowerCase();
          if (!email) continue;

          const evType = String(ev.event || '').toLowerCase();
          const subject = String(ev.subject || '').trim();
          const dateStr = String(ev.date || '');
          const linkStr = String(ev.link || '');

          result.sentEmails.add(email);
          const stepTagMatches = String(ev.tag || '').matchAll(/(?:^|[,;|\s"\[\]])step:([^,;|\s"\[\]]+)/gi);
          for (const sm of stepTagMatches) {
            const sidKey = String(sm[1] || '').trim().toLowerCase();
            if (!sidKey) continue;
            if (!result.sentByStep[sidKey]) result.sentByStep[sidKey] = new Set<string>();
            result.sentByStep[sidKey].add(email);
          }

          if (msgId) {
            if (!result.byMessageId[msgId]) {
              result.byMessageId[msgId] = {
                messageId: msgId,
                email,
                subject,
                sentAt: dateStr || undefined,
                delivered: false,
                opened: false,
                appleMppOpen: false,
                clicked: false,
                unsubscribed: false,
                spamComplaint: false,
                bounced: false,
                softBounce: false,
                hardBounce: false,
                openCount: 0,
                clickCount: 0,
              };
            }
            applyEventToTrackingSummary(result.byMessageId[msgId], evType, subject, dateStr, linkStr);
          }

          if (!result.byEmail[email]) {
            result.byEmail[email] = {
              messageId: msgId,
              email,
              subject,
              sentAt: dateStr || undefined,
              delivered: false,
              opened: false,
              appleMppOpen: false,
              clicked: false,
              unsubscribed: false,
              spamComplaint: false,
              bounced: false,
              softBounce: false,
              hardBounce: false,
              openCount: 0,
              clickCount: 0,
            };
          } else if (msgId && !result.byEmail[email].messageId) {
            result.byEmail[email].messageId = msgId;
          }
          applyEventToTrackingSummary(result.byEmail[email], evType, subject, dateStr, linkStr);
        }

        if (rows.length < PAGE_LIMIT) break;
      }

      campaignEventsCache.set(cleanId, { ts: Date.now(), data: result });
      return result;
    } catch (err) {
      logger.warn('Impossible de récupérer les événements Brevo par tag campagne', {
        campaignId: cleanId,
        error: err instanceof Error ? err.message : 'unknown',
      });
      return cached?.data || result;
    }
  })().finally(() => {
    if (campaignEventsInflight.get(cleanId) === run) {
      campaignEventsInflight.delete(cleanId);
    }
  });

  if (!forceRefresh) campaignEventsInflight.set(cleanId, run);
  return run;
}

export interface BrevoTemplatePreview {
  id: number;
  name: string;
  subject: string;
  htmlContent: string;
  senderName: string;
  senderEmail: string;
  replyTo: string;
  isActive: boolean;
  tag: string;
  tags: string[];
  modifiedAt: string;
}

const templatePreviewCache = new Map<number, { ts: number; data: BrevoTemplatePreview }>();
const TEMPLATE_PREVIEW_TTL_MS = 120_000;

/**
 * Récupère le rendu HTML complet + métadonnées (objet, expéditeur, statut) d'un template transactionnel Brevo
 * pour permettre la prévisualisation visuelle (Ordinateur / Mobile) avant l'envoi.
 */
export async function fetchBrevoTemplatePreview(
  templateId: number,
  forceRefresh = false
): Promise<BrevoTemplatePreview> {
  const id = Math.floor(Number(templateId));
  if (!Number.isFinite(id) || id <= 0) {
    throw new Error('Identifiant de template Brevo invalide.');
  }

  const cached = templatePreviewCache.get(id);
  if (!forceRefresh && cached && Date.now() - cached.ts < TEMPLATE_PREVIEW_TTL_MS) {
    return cached.data;
  }

  const apiKey = getSecret('BREVO_API_KEY');
  const res = await fetch(`${BREVO_API_BASE}/smtp/templates/${id}`, {
    method: 'GET',
    headers: { accept: 'application/json', 'api-key': apiKey },
  });

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const err = (await res.json()) as { code?: string; message?: string };
      if (err?.message) detail = `${res.status} (${err.code || 'brevo_error'}): ${err.message}`;
    } catch {
      // ignore
    }
    throw new Error(`Impossible de charger l'aperçu du template #${id} : ${detail}`);
  }

  const raw = (await res.json()) as {
    id?: number;
    name?: string;
    subject?: string;
    htmlContent?: string;
    sender?: { name?: string; email?: string };
    replyTo?: string;
    isActive?: boolean;
    tag?: string;
    modifiedAt?: string;
  };

  const rawTag = String(raw.tag || '').trim();
  const preview: BrevoTemplatePreview = {
    id: Number(raw.id || id),
    name: String(raw.name || `Template #${id}`).trim(),
    subject: String(raw.subject || '').trim(),
    htmlContent: String(raw.htmlContent || ''),
    senderName: String(raw.sender?.name || 'GROUPE FACILITY').trim(),
    senderEmail: String(raw.sender?.email || '').trim(),
    replyTo: String(raw.replyTo || '').trim(),
    isActive: Boolean(raw.isActive),
    tag: rawTag,
    tags: parseTemplateTags(rawTag),
    modifiedAt: String(raw.modifiedAt || ''),
  };

  templatePreviewCache.set(id, { ts: Date.now(), data: preview });
  return preview;
}

/**
 * Retourne les aperçus HTML de tous les templates Brevo en 1 seul appel (alimente la galerie visuelle façon Brevo).
 */
export async function listAllBrevoTemplatePreviews(
  forceRefresh = false
): Promise<BrevoTemplatePreview[]> {
  const summaries = await listBrevoTemplates(forceRefresh);
  const results: BrevoTemplatePreview[] = [];
  for (const s of summaries) {
    const cached = templatePreviewCache.get(s.id);
    if (cached && cached.data.htmlContent) {
      results.push(cached.data);
    } else {
      try {
        results.push(await fetchBrevoTemplatePreview(s.id, forceRefresh));
      } catch {
        results.push({
          id: s.id,
          name: s.name,
          subject: s.subject,
          htmlContent: '',
          senderName: 'GROUPE FACILITY',
          senderEmail: '',
          replyTo: '',
          isActive: s.isActive,
          tag: s.tag,
          tags: s.tags,
          modifiedAt: s.modifiedAt,
        });
      }
    }
  }
  return results;
}
