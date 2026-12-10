import { Router, Request, Response } from 'express';
import { mondayGraphQL } from '../services/monday';
import { logger } from '../utils/logger';

export const indicateursClientsRouter = Router();

const BOARD_CHANTIERS_ID = '1976599627';
const GROUP_CHANTIERS_ACTIFS = 'topics';
const COL_C1 = 'color_mkzyz3ay';
const COL_C2 = 'color_mkzyx621';
const COL_C3 = 'color_mkzycd34';

const BOARD_SUIVI_CLIENTS_ID = '5091671233';
const GROUP_SUIVI_CLIENTS = 'topics';
const SUIVI_COLS = {
  date: 'date4',
  star3: 'numeric_mm0gt69j',
  star2: 'numeric_mm0gk17',
  star1: 'numeric_mm0gwjfd',
  bad: 'numeric_mm0g2xfm',
} as const;

const FRENCH_MONTHS = [
  'Janvier',
  'Février',
  'Mars',
  'Avril',
  'Mai',
  'Juin',
  'Juillet',
  'Août',
  'Septembre',
  'Octobre',
  'Novembre',
  'Décembre',
];

export interface StarCountsSnapshot {
  totalActiveChantiers: number;
  star3: number;
  star2: number;
  star1: number;
  bad: number;
}

function normLabel(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’']/g, "'");
}

function isGood(raw: string): boolean {
  return normLabel(raw) === 'globalement bon';
}

function isBad(raw: string): boolean {
  const n = normLabel(raw);
  return n === 'bases non respectees' || n === "plan d'action urgent";
}

/**
 * Calcule le mois cible (par défaut : le mois précédent qui vient de se clôturer,
 * heure de Paris, pour matcher le filtre "Date est Le mois dernier" dans M-Indicateurs clients).
 */
function resolveTargetMonth(overrideYear?: unknown, overrideMonth?: unknown): {
  year: number;
  month: number;
  ymPrefix: string;
  targetDate: string;
  monthLabel: string;
} {
  let year: number;
  let month: number;

  const y = Number(overrideYear);
  const m = Number(overrideMonth);
  if (Number.isInteger(y) && y >= 2020 && y <= 2100 && Number.isInteger(m) && m >= 1 && m <= 12) {
    year = y;
    month = m;
  } else {
    const nowParis = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Paris' }));
    const prevMonthEnd = new Date(nowParis.getFullYear(), nowParis.getMonth(), 0);
    year = prevMonthEnd.getFullYear();
    month = prevMonthEnd.getMonth() + 1;
  }

  const lastDay = new Date(year, month, 0).getDate();
  const mm = String(month).padStart(2, '0');
  const dd = String(lastDay).padStart(2, '0');

  return {
    year,
    month,
    ymPrefix: `${year}-${mm}`,
    targetDate: `${year}-${mm}-${dd}`,
    monthLabel: `${FRENCH_MONTHS[month - 1]} ${year}`,
  };
}

/**
 * Compte les clients 3🌟 / 2🌟 / 1🌟 / 🙁 sur tous les chantiers actifs (groupe topics)
 * avec pagination par curseur (1 à 2 appels API seulement).
 */
async function computeLiveStarCounts(): Promise<StarCountsSnapshot> {
  interface RawItem {
    id: string;
    state?: string;
    column_values?: Array<{ id: string; text?: string | null }>;
  }

  const allItems: RawItem[] = [];

  const firstQuery = `query {
    boards(ids: [${BOARD_CHANTIERS_ID}]) {
      groups(ids: ["${GROUP_CHANTIERS_ACTIFS}"]) {
        items_page(limit: 500) {
          cursor
          items {
            id
            state
            column_values(ids: ["${COL_C1}", "${COL_C2}", "${COL_C3}"]) {
              id
              text
            }
          }
        }
      }
    }
  }`;

  const firstData = await mondayGraphQL<{
    boards?: Array<{
      groups?: Array<{
        items_page?: { cursor?: string | null; items?: RawItem[] };
      }>;
    }>;
  }>(firstQuery);

  const firstPage = firstData.boards?.[0]?.groups?.[0]?.items_page;
  if (firstPage?.items) allItems.push(...firstPage.items);

  let cursor = firstPage?.cursor || null;
  let guard = 0;
  while (cursor && guard < 10) {
    guard++;
    const nextQuery = `query ($cursor: String!) {
      next_items_page(limit: 500, cursor: $cursor) {
        cursor
        items {
          id
          state
          column_values(ids: ["${COL_C1}", "${COL_C2}", "${COL_C3}"]) {
            id
            text
          }
        }
      }
    }`;
    const nextData = await mondayGraphQL<{
      next_items_page?: { cursor?: string | null; items?: RawItem[] };
    }>(nextQuery, { cursor });
    const page = nextData.next_items_page;
    if (page?.items) allItems.push(...page.items);
    cursor = page?.cursor || null;
  }

  let star3 = 0;
  let star2 = 0;
  let star1 = 0;
  let bad = 0;
  let totalActiveChantiers = 0;

  for (const it of allItems) {
    if (it.state && it.state !== 'active') continue;
    totalActiveChantiers++;

    const c1 = it.column_values?.find((c) => c.id === COL_C1)?.text || '';
    const c2 = it.column_values?.find((c) => c.id === COL_C2)?.text || '';
    const c3 = it.column_values?.find((c) => c.id === COL_C3)?.text || '';

    if (isGood(c1) && isGood(c2) && isGood(c3)) {
      star3++;
    } else if (isGood(c1) && isGood(c2)) {
      star2++;
    } else if (isGood(c1)) {
      star1++;
    } else if (isBad(c1)) {
      bad++;
    }
  }

  return { totalActiveChantiers, star3, star2, star1, bad };
}

/**
 * Vérifie si la ligne du mois cible (YYYY-MM) existe déjà dans M-suivi données clients (5091671233).
 */
async function findExistingMonthlyRow(
  ymPrefix: string,
  monthLabel: string
): Promise<{ id: string; name: string; date: string } | null> {
  const query = `query {
    boards(ids: [${BOARD_SUIVI_CLIENTS_ID}]) {
      items_page(limit: 200) {
        items {
          id
          name
          state
          column_values(ids: ["${SUIVI_COLS.date}"]) {
            id
            text
          }
        }
      }
    }
  }`;

  const data = await mondayGraphQL<{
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
  }>(query);

  const normTargetName = normLabel(monthLabel);
  const items = (data.boards?.[0]?.items_page?.items || []).filter(
    (it) => !it.state || it.state === 'active'
  );

  for (const it of items) {
    const dateText = String(it.column_values?.[0]?.text || '').trim();
    if (dateText.startsWith(ymPrefix) || normLabel(it.name) === normTargetName) {
      return { id: String(it.id), name: String(it.name), date: dateText };
    }
  }
  return null;
}

let lastVerifiedYm = '';
let lastFailedAtMs = 0;
let ensureInflight: Promise<void> | null = null;

/**
 * Automatisation 100 % autonome (zéro clic, ~3 appels API / mois maximum) :
 * Dès le 1er de chaque mois, si la ligne du mois qui vient de se terminer n'existe pas encore
 * dans M-suivi données clients (5091671233), la crée automatiquement avec les compteurs figés.
 * Si elle existe déjà, mémorise le mois et ne refait plus aucun appel API jusqu'au mois suivant.
 */
export function triggerAutoMonthlySnapshotIfNeeded(): void {
  const target = resolveTargetMonth();
  if (lastVerifiedYm === target.ymPrefix) return;
  if (ensureInflight) return;
  // Backoff 30 min si erreur réseau transitoire pour ne jamais spammer
  if (Date.now() - lastFailedAtMs < 30 * 60_000) return;

  ensureInflight = (async () => {
    try {
      const existing = await findExistingMonthlyRow(target.ymPrefix, target.monthLabel);
      if (existing) {
        lastVerifiedYm = target.ymPrefix;
        logger.info('Suivi mensuel clients déjà présent pour le mois précédent', {
          monthLabel: target.monthLabel,
          itemId: existing.id,
        });
        return;
      }

      const counts = await computeLiveStarCounts();
      const columnValues = JSON.stringify({
        [SUIVI_COLS.date]: { date: target.targetDate },
        [SUIVI_COLS.star3]: String(counts.star3),
        [SUIVI_COLS.star2]: String(counts.star2),
        [SUIVI_COLS.star1]: String(counts.star1),
        [SUIVI_COLS.bad]: String(counts.bad),
      });

      const createMut = `mutation ($boardId: ID!, $groupId: String!, $itemName: String!, $vals: JSON!) {
        create_item(
          board_id: $boardId,
          group_id: $groupId,
          item_name: $itemName,
          column_values: $vals
        ) {
          id
          name
        }
      }`;

      const created = await mondayGraphQL<{ create_item?: { id?: string; name?: string } }>(createMut, {
        boardId: BOARD_SUIVI_CLIENTS_ID,
        groupId: GROUP_SUIVI_CLIENTS,
        itemName: target.monthLabel,
        vals: columnValues,
      });

      lastVerifiedYm = target.ymPrefix;
      logger.info('Snapshot mensuel automatique créé dans M-suivi données clients', {
        itemId: created.create_item?.id || null,
        monthLabel: target.monthLabel,
        targetDate: target.targetDate,
        ...counts,
      });
    } catch (err) {
      lastFailedAtMs = Date.now();
      logger.warn('Échec vérification automatique snapshot mensuel clients', {
        monthLabel: target.monthLabel,
        error: err instanceof Error ? err.message : 'unknown_error',
      });
    } finally {
      ensureInflight = null;
    }
  })();
}

/**
 * GET /api/indicateurs/preview
 * Aperçu 100 % lecture seule des compteurs 3🌟 / 2🌟 / 1🌟 / 🙁 et de l'état du mois précédent.
 */
indicateursClientsRouter.get('/api/indicateurs/preview', async (req: Request, res: Response) => {
  try {
    const target = resolveTargetMonth(req.query.year, req.query.month);
    const [counts, existing] = await Promise.all([
      computeLiveStarCounts(),
      findExistingMonthlyRow(target.ymPrefix, target.monthLabel),
    ]);
    return res.status(200).json({
      ok: true,
      autoSchedulerActive: true,
      lastVerifiedYm: lastVerifiedYm || null,
      target,
      counts,
      existingRow: existing,
    });
  } catch (err) {
    logger.error('Erreur GET /api/indicateurs/preview', {
      error: err instanceof Error ? err.message : 'unknown_error',
    });
    return res.status(500).json({ ok: false, error: 'Failed to compute client star indicators' });
  }
});

const AUTO_TRIGGER_ITEM_NAME = '⏳ Calcul mensuel auto';

/**
 * POST /api/indicateurs/snapshot-mensuel
 * Gère à la fois :
 *  1) Le webhook natif Monday `create_item` déclenché le 1er de chaque mois à 07h00 par l'automatisation native
 *     (qui crée un élément "⏳ Calcul mensuel auto" sur M-suivi données clients -> renommé & rempli en place !).
 *  2) Un appel direct manuel (anti-doublon garanti par mois).
 */
indicateursClientsRouter.post('/api/indicateurs/snapshot-mensuel', async (req: Request, res: Response) => {
  try {
    // 1. Handshake obligatoire lors de la création du webhook natif Monday
    if (req.body && typeof req.body.challenge === 'string') {
      logger.info('Handshake webhook Monday (M-suivi données clients) validé');
      return res.status(200).json({ challenge: req.body.challenge });
    }

    // 2. Détection d'un événement webhook natif Monday (create_item)
    const mondayEvent = req.body?.event as
      | { type?: string; pulseId?: string | number; pulseName?: string; boardId?: string | number }
      | undefined;
    const isNativeCreateWebhook = Boolean(mondayEvent && mondayEvent.pulseId);

    if (isNativeCreateWebhook) {
      const pulseName = String(mondayEvent?.pulseName || '').trim();
      // Ignore toute ligne créée manuellement par un humain (ne réagit qu'au déclencheur auto)
      if (!pulseName.toLowerCase().includes('calcul mensuel auto')) {
        return res.status(200).json({ ok: true, skipped: true, reason: 'manual_item_ignored' });
      }
    }

    const triggerItemId = isNativeCreateWebhook ? String(mondayEvent!.pulseId) : '';
    const target = resolveTargetMonth(req.body?.year ?? req.query.year, req.body?.month ?? req.query.month);
    const [counts, existing] = await Promise.all([
      computeLiveStarCounts(),
      findExistingMonthlyRow(target.ymPrefix, target.monthLabel),
    ]);

    const columnValuesObj: Record<string, unknown> = {
      [SUIVI_COLS.date]: { date: target.targetDate },
      [SUIVI_COLS.star3]: String(counts.star3),
      [SUIVI_COLS.star2]: String(counts.star2),
      [SUIVI_COLS.star1]: String(counts.star1),
      [SUIVI_COLS.bad]: String(counts.bad),
    };

    const updateMut = `mutation ($boardId: ID!, $itemId: ID!, $vals: JSON!) {
      change_multiple_column_values(
        board_id: $boardId,
        item_id: $itemId,
        column_values: $vals
      ) {
        id
        name
      }
    }`;

    // Cas A : La ligne de ce mois existe déjà -> mise à jour sans doublon (+ archivage du déclencheur si webhook)
    if (existing && existing.id !== triggerItemId) {
      await mondayGraphQL(updateMut, {
        boardId: BOARD_SUIVI_CLIENTS_ID,
        itemId: existing.id,
        vals: JSON.stringify(columnValuesObj),
      });

      if (triggerItemId) {
        await mondayGraphQL(
          `mutation ($itemId: ID!) { archive_item(item_id: $itemId) { id } }`,
          { itemId: triggerItemId }
        ).catch(() => undefined);
      }

      lastVerifiedYm = target.ymPrefix;
      logger.info('Snapshot mensuel M-suivi données clients mis à jour (anti-doublon)', {
        itemId: existing.id,
        archivedTriggerId: triggerItemId || null,
        monthLabel: target.monthLabel,
        ...counts,
      });

      return res.status(200).json({
        ok: true,
        action: 'updated',
        itemId: existing.id,
        monthLabel: target.monthLabel,
        targetDate: target.targetDate,
        counts,
      });
    }

    // Cas B : Déclenché par l'automatisation mensuelle Monday -> on renomme et remplit la ligne créée en place !
    if (triggerItemId) {
      await mondayGraphQL(updateMut, {
        boardId: BOARD_SUIVI_CLIENTS_ID,
        itemId: triggerItemId,
        vals: JSON.stringify({
          name: target.monthLabel,
          ...columnValuesObj,
        }),
      });

      lastVerifiedYm = target.ymPrefix;
      logger.info('Snapshot mensuel rempli automatiquement via horloge Monday', {
        itemId: triggerItemId,
        monthLabel: target.monthLabel,
        targetDate: target.targetDate,
        ...counts,
      });

      return res.status(200).json({
        ok: true,
        action: 'filled_from_schedule',
        itemId: triggerItemId,
        monthLabel: target.monthLabel,
        targetDate: target.targetDate,
        counts,
      });
    }

    // Cas C : Appel manuel direct et mois absent -> création de la ligne
    const createMut = `mutation ($boardId: ID!, $groupId: String!, $itemName: String!, $vals: JSON!) {
      create_item(
        board_id: $boardId,
        group_id: $groupId,
        item_name: $itemName,
        column_values: $vals
      ) {
        id
        name
      }
    }`;

    const created = await mondayGraphQL<{ create_item?: { id?: string; name?: string } }>(createMut, {
      boardId: BOARD_SUIVI_CLIENTS_ID,
      groupId: GROUP_SUIVI_CLIENTS,
      itemName: target.monthLabel,
      vals: JSON.stringify(columnValuesObj),
    });

    lastVerifiedYm = target.ymPrefix;
    return res.status(200).json({
      ok: true,
      action: 'created',
      itemId: String(created.create_item?.id || ''),
      monthLabel: target.monthLabel,
      targetDate: target.targetDate,
      counts,
    });
  } catch (err) {
    logger.error('Erreur POST /api/indicateurs/snapshot-mensuel', {
      error: err instanceof Error ? err.message : 'unknown_error',
    });
    return res.status(500).json({ ok: false, error: 'Failed to save monthly client star snapshot' });
  }
});

export { AUTO_TRIGGER_ITEM_NAME };
