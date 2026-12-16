import { Router } from 'express';
import { mondayGraphQL } from '../services/monday';
import { logger } from '../utils/logger';

export const chantiersEmailSanitizerRouter = Router();

const BOARD_CHANTIERS_ID = '1976599627';
const COL_EMAIL_DROPDOWN = 'dropdown_mkrbwbya';
const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const SINGLE_CLEAN_EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

// Cooldown anti-écho (évite de relire immédiatement le webhook généré par notre propre écriture)
const recentlyCleaned = new Map<string, number>();
const COOLDOWN_MS = 15_000;

// File d'attente séquentielle pour éviter RESOURCE_LOCKED (423) lors d'un import Woneet massif
let sanitizeQueue: Promise<void> = Promise.resolve();

function enqueueSequential<T>(task: () => Promise<T>): Promise<T> {
  const result = sanitizeQueue.then(task, task);
  sanitizeQueue = result.then(
    () => undefined,
    () => undefined
  );
  return result;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Cache court des labels du dropdown_mkrbwbya (ID -> libellé exact)
let dropdownLabelCache: { ts: number; map: Map<number, string> } | null = null;
const CACHE_TTL_MS = 2 * 60 * 1000;

async function getDropdownLabelMap(forceRefresh = false): Promise<Map<number, string>> {
  if (!forceRefresh && dropdownLabelCache && Date.now() - dropdownLabelCache.ts < CACHE_TTL_MS) {
    return dropdownLabelCache.map;
  }

  const query = `query {
    boards(ids: [${BOARD_CHANTIERS_ID}]) {
      columns(ids: ["${COL_EMAIL_DROPDOWN}"]) {
        id
        settings_str
      }
    }
  }`;

  const data = await mondayGraphQL<{
    boards?: Array<{ columns?: Array<{ id: string; settings_str?: string }> }>;
  }>(query);

  const settingsStr = data.boards?.[0]?.columns?.[0]?.settings_str || '{}';
  const map = new Map<number, string>();
  try {
    const parsed = JSON.parse(settingsStr) as {
      labels?: Array<{ id: number; name?: string; label?: string }>;
    };
    for (const l of parsed.labels || []) {
      const text = String(l.name ?? l.label ?? '');
      map.set(Number(l.id), text);
    }
  } catch {
    // ignore
  }

  dropdownLabelCache = { ts: Date.now(), map };
  return map;
}

export interface EmailSanitizeAnalysis {
  needsUpdate: boolean;
  originalTags: string[];
  cleanedLabels: string[];
  invalidTagsPreserved: string[];
}

export function analyzeEmailTags(rawTags: string[]): EmailSanitizeAnalysis {
  let needsUpdate = false;
  const cleanedLabels: string[] = [];
  const seenLower = new Set<string>();
  const invalidTagsPreserved: string[] = [];

  const pushUnique = (label: string) => {
    const key = label.toLowerCase();
    if (!seenLower.has(key)) {
      seenLower.add(key);
      cleanedLabels.push(label);
    }
  };

  for (const raw of rawTags) {
    const s = String(raw || '');
    const trimmed = s.trim();
    if (!trimmed) {
      needsUpdate = true;
      continue;
    }

    // Déjà un tag unique et parfaitement propre (aucun espace, saut de ligne, virgule ou point-virgule)
    if (s === trimmed && SINGLE_CLEAN_EMAIL_REGEX.test(trimmed)) {
      pushUnique(trimmed);
      continue;
    }

    // Extraction de toutes les adresses e-mail valides présentes dans ce tag
    const matches = trimmed.match(EMAIL_REGEX) || [];
    if (matches.length >= 1) {
      needsUpdate = true;
      for (const m of matches) {
        pushUnique(m.toLowerCase());
      }
    } else {
      // Tag non-mail (ex. "/" ou faute sans @ comme "baron.scales.fr") : on ne supprime JAMAIS la donnée
      invalidTagsPreserved.push(s);
      pushUnique(s);
    }
  }

  // Vérifie si la déduplication elle-même a modifié le nombre de tags
  if (!needsUpdate && cleanedLabels.length !== rawTags.length) {
    needsUpdate = true;
  }

  return {
    needsUpdate,
    originalTags: rawTags,
    cleanedLabels,
    invalidTagsPreserved,
  };
}

async function writeDropdownLabelsWithRetry(itemId: string, labels: string[]): Promise<void> {
  const mutation = `mutation ($boardId: ID!, $itemId: ID!, $val: JSON!) {
    change_column_value(
      board_id: $boardId
      item_id: $itemId
      column_id: "${COL_EMAIL_DROPDOWN}"
      value: $val
      create_labels_if_missing: true
    ) {
      id
      name
    }
  }`;

  const val = JSON.stringify({ labels });

  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      await mondayGraphQL(mutation, {
        boardId: BOARD_CHANTIERS_ID,
        itemId: String(itemId),
        val,
      });
      return;
    } catch (err: any) {
      const msg = String(err?.message || '');
      const isLocked =
        msg.includes('RESOURCE_LOCKED') ||
        msg.includes('locked') ||
        msg.includes('423') ||
        msg.includes('429');
      if (isLocked && attempt < 4) {
        await sleep(1500 * attempt);
        continue;
      }
      throw err;
    }
  }
}

async function sanitizeSingleChantierItem(itemId: string): Promise<{
  itemId: string;
  itemName?: string;
  updated: boolean;
  reason?: string;
  before?: string[];
  after?: string[];
}> {
  const cleanId = String(itemId || '').trim();
  if (!cleanId) return { itemId: '', updated: false, reason: 'itemId manquant' };

  const lastAt = recentlyCleaned.get(cleanId);
  if (lastAt && Date.now() - lastAt < COOLDOWN_MS) {
    return { itemId: cleanId, updated: false, reason: 'cooldown anti-écho' };
  }

  const query = `query ($ids: [ID!]!) {
    items(ids: $ids) {
      id
      name
      board { id }
      column_values(ids: ["${COL_EMAIL_DROPDOWN}"]) {
        id
        text
        value
      }
    }
  }`;

  const data = await mondayGraphQL<{
    items?: Array<{
      id: string;
      name: string;
      board?: { id?: string };
      column_values?: Array<{ id: string; text?: string | null; value?: string | null }>;
    }>;
  }>(query, { ids: [cleanId] });

  const item = data.items?.[0];
  if (!item) return { itemId: cleanId, updated: false, reason: 'élément introuvable' };
  if (String(item.board?.id || '') !== BOARD_CHANTIERS_ID) {
    return { itemId: cleanId, updated: false, reason: 'tableau différent ignoré' };
  }

  const cv = item.column_values?.[0];
  if (!cv || (!cv.value && !cv.text)) {
    return { itemId: cleanId, itemName: item.name, updated: false, reason: 'colonne vide' };
  }

  let ids: number[] = [];
  if (cv.value) {
    try {
      const parsed = JSON.parse(cv.value) as { ids?: Array<number | string> };
      if (Array.isArray(parsed.ids)) {
        ids = parsed.ids.map(Number).filter((n) => Number.isFinite(n));
      }
    } catch {
      // ignore
    }
  }

  let labelMap = await getDropdownLabelMap(false);
  if (ids.some((id) => !labelMap.has(id))) {
    labelMap = await getDropdownLabelMap(true);
  }

  const rawTags: string[] =
    ids.length > 0
      ? ids.map((id) => labelMap.get(id) ?? '').filter((t) => t.length > 0)
      : String(cv.text || '')
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean);

  const analysis = analyzeEmailTags(rawTags);
  if (!analysis.needsUpdate || analysis.cleanedLabels.length === 0) {
    return {
      itemId: cleanId,
      itemName: item.name,
      updated: false,
      reason: 'déjà propre',
      before: analysis.originalTags,
    };
  }

  recentlyCleaned.set(cleanId, Date.now());
  // Nettoyage mémoire du cache anti-écho
  if (recentlyCleaned.size > 300) {
    const now = Date.now();
    for (const [k, v] of recentlyCleaned.entries()) {
      if (now - v > COOLDOWN_MS * 2) recentlyCleaned.delete(k);
    }
  }

  await writeDropdownLabelsWithRetry(cleanId, analysis.cleanedLabels);
  dropdownLabelCache = null;

  logger.info('E-mails découpés automatiquement sur Tableau complet chantier', {
    itemId: cleanId,
    itemName: item.name,
    before: analysis.originalTags,
    after: analysis.cleanedLabels,
  });

  return {
    itemId: cleanId,
    itemName: item.name,
    updated: true,
    before: analysis.originalTags,
    after: analysis.cleanedLabels,
  };
}

// Webhook Monday temps réel (déclenché à chaque import Woneet ou édition manuelle de ADRESSE MAIL)
chantiersEmailSanitizerRouter.post('/webhooks/monday-chantiers-emails', async (req, res) => {
  try {
    // Handshake obligatoire de vérification Monday
    if (req.body && typeof req.body.challenge === 'string') {
      return res.status(200).json({ challenge: req.body.challenge });
    }

    const ev = req.body?.event || req.body || {};
    const boardId = String(ev.boardId ?? ev.board_id ?? '');
    if (boardId && boardId !== BOARD_CHANTIERS_ID) {
      return res.status(200).json({ ok: true, skipped: true, reason: 'wrong_board' });
    }

    const colId = String(ev.columnId ?? ev.column_id ?? '');
    if (colId && colId !== COL_EMAIL_DROPDOWN) {
      return res.status(200).json({ ok: true, skipped: true, reason: 'other_column' });
    }

    const itemId = String(ev.pulseId ?? ev.itemId ?? ev.item_id ?? '').trim();
    if (!itemId) {
      return res.status(200).json({ ok: true, skipped: true, reason: 'no_item_id' });
    }

    const outcome = await enqueueSequential(() => sanitizeSingleChantierItem(itemId));
    return res.status(200).json({ ok: true, ...outcome });
  } catch (err: any) {
    logger.warn('Erreur webhook monday-chantiers-emails', {
      error: err instanceof Error ? err.message : String(err),
    });
    // Toujours répondre 200 aux webhooks Monday pour éviter la désactivation automatique
    return res.status(200).json({ ok: false, error: err?.message || 'error' });
  }
});

// Audit lecture seule des tags mal découpés sur Tableau complet chantier
chantiersEmailSanitizerRouter.get('/api/chantiers/emails/preview', async (_req, res) => {
  try {
    const labelMap = await getDropdownLabelMap(true);
    const items: Array<{
      id: string;
      name: string;
      group?: { title?: string };
      column_values?: Array<{ id: string; value?: string | null; text?: string | null }>;
    }> = [];

    let cursor: string | null = null;
    let guard = 0;
    do {
      guard++;
      const q = cursor
        ? `query ($cursor: String!) {
            next_items_page(limit: 500, cursor: $cursor) {
              cursor
              items {
                id name group { title }
                column_values(ids: ["${COL_EMAIL_DROPDOWN}"]) { id value text }
              }
            }
          }`
        : `query {
            boards(ids: [${BOARD_CHANTIERS_ID}]) {
              items_page(limit: 500) {
                cursor
                items {
                  id name group { title }
                  column_values(ids: ["${COL_EMAIL_DROPDOWN}"]) { id value text }
                }
              }
            }
          }`;

      const data: any = await mondayGraphQL<any>(q, cursor ? { cursor } : undefined);
      const page: { cursor?: string | null; items?: typeof items } | undefined = cursor
        ? data.next_items_page
        : data.boards?.[0]?.items_page;
      if (!page?.items?.length) break;
      items.push(...page.items);
      cursor = page.cursor || null;
    } while (cursor && guard < 10);

    const toFix: Array<{
      id: string;
      name: string;
      group: string;
      before: string[];
      after: string[];
    }> = [];
    const invalidFormat: Array<{ id: string; name: string; group: string; tags: string[] }> = [];

    for (const it of items) {
      const cv = it.column_values?.[0];
      if (!cv?.value) continue;
      let ids: number[] = [];
      try {
        ids = (JSON.parse(cv.value)?.ids || []).map(Number).filter(Number.isFinite);
      } catch {
        // ignore
      }
      const rawTags = ids.map((id) => labelMap.get(id) ?? '').filter(Boolean);
      const a = analyzeEmailTags(rawTags);
      if (a.needsUpdate) {
        toFix.push({
          id: String(it.id),
          name: it.name,
          group: it.group?.title || '',
          before: a.originalTags,
          after: a.cleanedLabels,
        });
      }
      if (a.invalidTagsPreserved.length > 0) {
        invalidFormat.push({
          id: String(it.id),
          name: it.name,
          group: it.group?.title || '',
          tags: a.invalidTagsPreserved,
        });
      }
    }

    return res.status(200).json({
      ok: true,
      scanned: items.length,
      toFixCount: toFix.length,
      toFix,
      invalidFormatCount: invalidFormat.length,
      invalidFormat,
    });
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: err?.message || 'Erreur audit e-mails' });
  }
});
