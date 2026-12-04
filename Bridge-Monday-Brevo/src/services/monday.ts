import {
  BoardColumnMap,
  TrackingStatusLabel,
  buildAndCacheBoardColumns,
  getCachedBoardColumns,
  normalizeColumnTitle,
  shouldUpgradeTrackingStatus,
} from '../config/columns';
import { getSecret } from '../config/secrets';
import { logger } from '../utils/logger';

const MONDAY_API_URL = 'https://api.monday.com/v2';
const MONDAY_API_VERSION = '2024-10';

interface MondayGraphQLResponse<T> {
  data?: T;
  errors?: Array<{ message?: string }>;
}

export async function mondayGraphQL<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
  const token = getSecret('MONDAY_API_TOKEN');

  const response = await fetch(MONDAY_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: token,
      'API-Version': MONDAY_API_VERSION,
    },
    body: JSON.stringify({ query, ...(variables ? { variables } : {}) }),
  });

  if (!response.ok) {
    throw new Error(`Monday API HTTP ${response.status}`);
  }

  const json = (await response.json()) as MondayGraphQLResponse<T>;
  if (json.errors && json.errors.length > 0) {
    const msg = json.errors.map((e) => e.message || 'GraphQL error').join(' | ');
    throw new Error(`Monday GraphQL error: ${msg}`);
  }

  if (!json.data) {
    throw new Error('Monday API returned empty data');
  }

  return json.data;
}

export async function getBoardColumnMap(boardId: string, forceRefresh = false): Promise<BoardColumnMap> {
  if (!forceRefresh) {
    const cached = getCachedBoardColumns(boardId);
    if (cached) return cached;
  }

  const query = `query ($boardId: [ID!]!) {
    boards(ids: $boardId) {
      id
      columns {
        id
        title
        type
      }
    }
  }`;

  const data = await mondayGraphQL<{
    boards?: Array<{ id: string; columns?: Array<{ id: string; title: string; type: string }> }>;
  }>(query, { boardId: [String(boardId)] });

  const board = data.boards?.[0];
  if (!board) {
    throw new Error(`Tableau Monday introuvable : ${boardId}`);
  }

  return buildAndCacheBoardColumns(boardId, board.columns || []);
}

export interface MondayItemContext {
  boardId: string;
  itemId: string;
  itemName: string;
  email: string;
  interlocuteur: string;
  site: string;
  templateId: number | null;
  optOut: boolean;
  statutTracking: string;
  nbClics: number;
  columns: BoardColumnMap;
}

function extractEmail(cv?: { text?: string | null; value?: string | null }): string {
  if (!cv) return '';
  if (cv.value) {
    try {
      const parsed = JSON.parse(cv.value) as { email?: string };
      if (parsed?.email && parsed.email.includes('@')) {
        return parsed.email.trim();
      }
    } catch {
      // ignore
    }
  }
  const text = String(cv.text || '').trim();
  const match = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return match ? match[0].trim() : '';
}

export async function getItemContext(boardId: string, itemId: string): Promise<MondayItemContext> {
  const columns = await getBoardColumnMap(boardId);

  const query = `query ($itemId: [ID!]!) {
    items(ids: $itemId) {
      id
      name
      column_values {
        id
        type
        text
        value
      }
    }
  }`;

  const data = await mondayGraphQL<{
    items?: Array<{
      id: string;
      name: string;
      column_values?: Array<{ id: string; type: string; text?: string | null; value?: string | null }>;
    }>;
  }>(query, { itemId: [String(itemId)] });

  const item = data.items?.[0];
  if (!item) {
    throw new Error(`Item Monday introuvable : board=${boardId}, item=${itemId}`);
  }

  const byId = new Map<string, { id: string; type: string; text?: string | null; value?: string | null }>();
  for (const cv of item.column_values || []) {
    byId.set(cv.id, cv);
  }

  const readText = (colId?: string): string => (colId ? String(byId.get(colId)?.text || '').trim() : '');

  const email = extractEmail(columns.ids.email ? byId.get(columns.ids.email) : undefined);
  const interlocuteur = readText(columns.ids.interlocuteur);
  const site = readText(columns.ids.site) || item.name;

  const rawTemplate = readText(columns.ids.templateId);
  const parsedTemplate = rawTemplate ? Number.parseInt(rawTemplate, 10) : Number.NaN;
  const templateId = Number.isFinite(parsedTemplate) && parsedTemplate > 0 ? parsedTemplate : null;

  const optOutRaw = normalizeColumnTitle(readText(columns.ids.optOut));
  const optOut = optOutRaw === 'oui' || optOutRaw === 'yes' || optOutRaw === 'true' || optOutRaw === 'v';

  const statutTracking = readText(columns.ids.statutTracking);

  const rawClicks = readText(columns.ids.nbClics);
  const parsedClicks = rawClicks ? Number.parseInt(rawClicks, 10) : 0;
  const nbClics = Number.isFinite(parsedClicks) && parsedClicks >= 0 ? parsedClicks : 0;

  return {
    boardId: String(boardId),
    itemId: String(itemId),
    itemName: item.name,
    email,
    interlocuteur,
    site,
    templateId,
    optOut,
    statutTracking,
    nbClics,
    columns,
  };
}

export async function updateItemColumns(
  boardId: string,
  itemId: string,
  columnValues: Record<string, unknown>
): Promise<void> {
  if (Object.keys(columnValues).length === 0) return;

  const mutation = `mutation ($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
    change_multiple_column_values(
      board_id: $boardId,
      item_id: $itemId,
      column_values: $columnValues,
      create_labels_if_missing: true
    ) {
      id
    }
  }`;

  await mondayGraphQL(mutation, {
    boardId: String(boardId),
    itemId: String(itemId),
    columnValues: JSON.stringify(columnValues),
  });
}

export async function setSendStatus(
  boardId: string,
  itemId: string,
  statusLabel: 'Envoyé' | 'Erreur',
  columns?: BoardColumnMap
): Promise<void> {
  const colMap = columns || (await getBoardColumnMap(boardId));
  const colId = colMap.ids.statutEnvoi;
  if (!colId) {
    logger.warn('Colonne "Statut Envoi" absente sur le tableau', { boardId, itemId });
    return;
  }
  const payload: Record<string, unknown> = {
    [colId]: { label: statusLabel },
  };
  if (statusLabel === 'Envoyé' && colMap.ids.dateEnvoi) {
    payload[colMap.ids.dateEnvoi] = formatMondayDateFromUnix();
  }
  await updateItemColumns(boardId, itemId, payload);
}

export interface BrevoTrackingUpdate {
  event: 'unique_opened' | 'click' | 'hard_bounce' | 'unsubscribed';
  link?: string;
  tsEvent?: number;
}

function formatMondayDateFromUnix(tsEvent?: number): { date: string; time: string } {
  const dateObj = typeof tsEvent === 'number' && Number.isFinite(tsEvent)
    ? new Date(tsEvent > 1e12 ? tsEvent : tsEvent * 1000)
    : new Date();
  const iso = dateObj.toISOString();
  return {
    date: iso.slice(0, 10),
    time: iso.slice(11, 19),
  };
}

export async function applyBrevoTrackingEvent(
  boardId: string,
  itemId: string,
  update: BrevoTrackingUpdate
): Promise<{ updatedFields: string[]; skippedDowngrade: boolean }> {
  const ctx = await getItemContext(boardId, itemId);
  const { ids } = ctx.columns;
  const payload: Record<string, unknown> = {};
  const updatedFields: string[] = [];
  let skippedDowngrade = false;

  const targetStatusMap: Record<BrevoTrackingUpdate['event'], TrackingStatusLabel> = {
    unique_opened: 'Ouvert',
    click: 'Cliqué',
    unsubscribed: 'Désinscrit',
    hard_bounce: 'Mail invalide',
  };
  const nextStatus = targetStatusMap[update.event];

  // 1. Statut Tracking (jamais rétrograder Cliqué/Désinscrit vers Ouvert)
  if (ids.statutTracking) {
    if (shouldUpgradeTrackingStatus(ctx.statutTracking, nextStatus)) {
      payload[ids.statutTracking] = { label: nextStatus };
      updatedFields.push('Statut Tracking');
    } else {
      skippedDowngrade = true;
    }
  }

  // 2. Incrément Nb Clics + Dernier lien cliqué sur click
  if (update.event === 'click') {
    if (ids.nbClics) {
      payload[ids.nbClics] = String(ctx.nbClics + 1);
      updatedFields.push('Nb Clics');
    }
    if (ids.dernierLienClique && update.link && update.link.trim()) {
      const url = update.link.trim();
      payload[ids.dernierLienClique] = { url, text: url };
      updatedFields.push('Dernier lien cliqué');
    }
  }

  // 3. Date dernière interaction (avec heure UTC)
  if (ids.dateDerniereInteraction) {
    const dt = formatMondayDateFromUnix(update.tsEvent);
    payload[ids.dateDerniereInteraction] = { date: dt.date, time: dt.time };
    updatedFields.push('Date dernière interaction');
  }

  // 4. Opt-out -> Oui automatique sur unsubscribed ou hard_bounce
  if ((update.event === 'unsubscribed' || update.event === 'hard_bounce') && ids.optOut) {
    payload[ids.optOut] = { label: 'Oui' };
    updatedFields.push('Opt-out');
  }

  if (Object.keys(payload).length > 0) {
    await updateItemColumns(boardId, itemId, payload);
  }

  return { updatedFields, skippedDowngrade };
}
