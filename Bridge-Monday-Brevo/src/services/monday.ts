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
  extraParams: Record<string, string>;
  attachments: Array<{ name: string; url: string }>;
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
      assets {
        id
        name
        public_url
      }
      column_values {
        id
        type
        text
        value
        column {
          title
        }
      }
    }
  }`;

  const data = await mondayGraphQL<{
    items?: Array<{
      id: string;
      name: string;
      assets?: Array<{ id: string; name?: string | null; public_url?: string | null }>;
      column_values?: Array<{
        id: string;
        type: string;
        text?: string | null;
        value?: string | null;
        column?: { title?: string | null };
      }>;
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

  // Extraction dynamique des colonnes métier utiles aux templates Brevo (ex. Email 1 Onboarding Léa)
  const extraParams: Record<string, string> = {};
  for (const cv of item.column_values || []) {
    const val = String(cv.text || '').trim();
    if (!val) continue;
    const t = normalizeColumnTitle(cv.column?.title || '');
    if (t.includes('animateur') || t.includes('responsable secteur') || t.includes('responsable de secteur')) {
      if (t.includes('tel') || t.includes('phone')) extraParams.ANIMATEUR_TEL = val;
      else if (t.includes('photo')) extraParams.ANIMATEUR_PHOTO = val;
      else if (!extraParams.ANIMATEUR_NOM) extraParams.ANIMATEUR_NOM = val;
    } else if (t.includes('horaire') || t.includes('jours') || t.includes('intervenant') || t.includes('agent')) {
      if (!extraParams.AGENTS_JOURS_HORAIRES) extraParams.AGENTS_JOURS_HORAIRES = val;
    } else if (t.includes('contrat') || t.includes('frequence') || t.includes('perimetre')) {
      if (!extraParams.CONTRAT_RESUME) extraParams.CONTRAT_RESUME = val;
    } else if (t.includes('telephone') || t === 'tel') {
      if (!extraParams.TELEPHONE) extraParams.TELEPHONE = val;
    } else if (t.includes('adresse')) {
      if (!extraParams.ADRESSE) extraParams.ADRESSE = val;
    }
  }

  const attachments: Array<{ name: string; url: string }> = (item.assets || [])
    .filter((a) => Boolean(a?.public_url && a?.name))
    .map((a) => ({ name: String(a.name).trim(), url: String(a.public_url).trim() }));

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
    extraParams,
    attachments,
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

/**
 * Ajoute un commentaire d'historique horodaté dans le fil Updates de l'élément Monday
 * (permet de conserver la trace complète lorsque plusieurs templates différents sont envoyés sur une même fiche).
 */
export async function createItemUpdate(itemId: string, body: string): Promise<void> {
  const clean = body.trim();
  if (!clean) return;
  const mutation = `mutation ($itemId: ID!, $body: String!) {
    create_update(item_id: $itemId, body: $body) {
      id
    }
  }`;
  await mondayGraphQL(mutation, { itemId: String(itemId), body: clean });
}

const ensuredSubboards = new Set<string>();

/**
 * Vérifie que le sous-tableau (sous-éléments) possède bien toutes les colonnes de tracking Brevo
 * et crée uniquement celles qui manquent (sans jamais supprimer ni altérer l'existant).
 */
export async function ensureSubitemTrackingColumns(subboardId: string): Promise<BoardColumnMap> {
  let colMap = await getBoardColumnMap(subboardId, !ensuredSubboards.has(subboardId));
  if (ensuredSubboards.has(subboardId)) return colMap;

  const requiredCols: Array<{
    key: keyof BoardColumnMap['ids'];
    title: string;
    columnType: 'numbers' | 'status' | 'date' | 'link';
  }> = [
    { key: 'templateId', title: 'ID Template', columnType: 'numbers' },
    { key: 'statutEnvoi', title: 'Statut Envoi', columnType: 'status' },
    { key: 'dateEnvoi', title: "Date d'envoi", columnType: 'date' },
    { key: 'statutTracking', title: 'Statut Tracking', columnType: 'status' },
    { key: 'nbClics', title: 'Nb Clics', columnType: 'numbers' },
    { key: 'dernierLienClique', title: 'Dernier lien cliqué', columnType: 'link' },
    { key: 'dateDerniereInteraction', title: 'Date dernière interaction', columnType: 'date' },
  ];

  let createdAny = false;
  for (const spec of requiredCols) {
    if (colMap.ids[spec.key]) continue;
    try {
      const mut = `mutation ($boardId: ID!, $title: String!, $colType: ColumnType!) {
        create_column(board_id: $boardId, title: $title, column_type: $colType) {
          id
          title
          type
        }
      }`;
      await mondayGraphQL(mut, {
        boardId: String(subboardId),
        title: spec.title,
        colType: spec.columnType,
      });
      createdAny = true;
    } catch (err) {
      logger.warn('Création colonne sous-élément ignorée', {
        subboardId,
        title: spec.title,
        error: err instanceof Error ? err.message : 'unknown',
      });
    }
  }

  if (createdAny) {
    colMap = await getBoardColumnMap(subboardId, true);
  }
  ensuredSubboards.add(subboardId);
  return colMap;
}

export interface CreatedEmailSubitem {
  subitemId: string;
  subboardId: string;
  columns: BoardColumnMap;
}

function formatSubitemTimestampFr(date = new Date()): string {
  try {
    return date.toLocaleString('fr-FR', {
      timeZone: 'Europe/Paris',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
}

/**
 * Crée 1 sous-élément dédié sous la fiche prospect pour tracer individuellement un e-mail envoyé.
 * Son ID + boardId sont ensuite embarqués dans les tags Brevo (`subboard:<id>`, `subitem:<id>`).
 */
export async function createEmailTrackingSubitem(input: {
  parentItemId: string;
  templateId: number;
  stepLabel?: string;
  parcoursName?: string;
}): Promise<CreatedEmailSubitem | null> {
  try {
    const stamp = formatSubitemTimestampFr();
    const parts = [`Template #${input.templateId}`];
    if (input.stepLabel && input.stepLabel.trim()) parts.push(input.stepLabel.trim());
    if (input.parcoursName && input.parcoursName.trim()) parts.push(input.parcoursName.trim());
    const subitemName = `${parts.join(' — ')} (${stamp})`.slice(0, 240);

    const mutation = `mutation ($parentId: ID!, $name: String!) {
      create_subitem(parent_item_id: $parentId, item_name: $name) {
        id
        board {
          id
        }
      }
    }`;

    const data = await mondayGraphQL<{
      create_subitem?: { id?: string; board?: { id?: string } };
    }>(mutation, {
      parentId: String(input.parentItemId),
      name: subitemName,
    });

    const subitemId = String(data.create_subitem?.id || '').trim();
    const subboardId = String(data.create_subitem?.board?.id || '').trim();
    if (!subitemId || !subboardId) return null;

    const columns = await ensureSubitemTrackingColumns(subboardId);
    return { subitemId, subboardId, columns };
  } catch (err) {
    logger.warn('Impossible de créer le sous-élément de tracking mail (non bloquant)', {
      parentItemId: input.parentItemId,
      templateId: input.templateId,
      error: err instanceof Error ? err.message : 'unknown',
    });
    return null;
  }
}

/**
 * Met à jour les colonnes d'envoi du sous-élément mail créé (ID Template, Statut Envoi, Date d'envoi, Nb Clics = 0).
 */
export async function recordSubitemSendResult(input: {
  subboardId: string;
  subitemId: string;
  templateId: number;
  status: 'Envoyé' | 'Erreur';
  columns?: BoardColumnMap;
}): Promise<void> {
  try {
    const colMap = input.columns || (await getBoardColumnMap(input.subboardId));
    const { ids } = colMap;
    const payload: Record<string, unknown> = {};
    if (ids.templateId) payload[ids.templateId] = String(input.templateId);
    if (ids.statutEnvoi) payload[ids.statutEnvoi] = { label: input.status };
    if (input.status === 'Envoyé') {
      if (ids.dateEnvoi) payload[ids.dateEnvoi] = formatMondayDateFromUnix();
      if (ids.nbClics) payload[ids.nbClics] = '0';
    }
    if (Object.keys(payload).length > 0) {
      await updateItemColumns(input.subboardId, input.subitemId, payload);
    }
  } catch (err) {
    logger.warn('Mise à jour colonnes sous-élément mail ignorée', {
      subboardId: input.subboardId,
      subitemId: input.subitemId,
      error: err instanceof Error ? err.message : 'unknown',
    });
  }
}

/**
 * Réconcilie les ouvertures / clics enregistrés par Brevo vers le tableau Monday
 * (filet de sécurité si un événement d'ouverture proxy/unique_opened n'a pas déclenché le webhook).
 */
export async function reconcileBoardOpensFromInsights(
  boardId: string,
  byEmail: Record<
    string,
    {
      openCount: number;
      clickCount: number;
      history: Array<{ date: string; event: string; link: string }>;
    }
  >
): Promise<{ checked: number; updated: number }> {
  const colMap = await getBoardColumnMap(boardId);
  const { ids } = colMap;
  if (!ids.email || !ids.statutTracking) return { checked: 0, updated: 0 };

  const neededIds = [
    ids.email,
    ids.statutEnvoi,
    ids.statutTracking,
    ids.dateEnvoi,
    ids.dateDerniereInteraction,
    ids.nbClics,
  ].filter(Boolean) as string[];

  const query = `query ($boardId: [ID!]!, $colIds: [String!]) {
    boards(ids: $boardId) {
      items_page(limit: 200) {
        items {
          id
          column_values(ids: $colIds) {
            id
            text
            value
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
          column_values?: Array<{ id: string; text?: string | null; value?: string | null }>;
        }>;
      };
    }>;
  }>(query, { boardId: [String(boardId)], colIds: neededIds });

  const items = data.boards?.[0]?.items_page?.items || [];
  let checked = 0;
  let updated = 0;

  for (const it of items) {
    const byId = new Map<string, { text?: string | null; value?: string | null }>();
    for (const cv of it.column_values || []) byId.set(cv.id, cv);

    const email = extractEmail(byId.get(ids.email)).toLowerCase();
    if (!email) continue;
    const insight = byEmail[email];
    if (!insight || (insight.openCount === 0 && insight.clickCount === 0)) continue;

    const sendStatus = normalizeColumnTitle(String(byId.get(ids.statutEnvoi || '')?.text || ''));
    if (sendStatus !== 'envoye') continue;

    checked++;
    const curTracking = String(byId.get(ids.statutTracking)?.text || '').trim();
    const curTrackingNorm = normalizeColumnTitle(curTracking);
    // Ne jamais rétrograder ni toucher Désinscrit / Mail invalide / déjà Cliqué
    if (curTrackingNorm === 'clique' || curTrackingNorm === 'desinscrit' || curTrackingNorm === 'mail invalide') {
      continue;
    }

    const sendDateText = String(byId.get(ids.dateEnvoi || '')?.text || '').trim();
    const sendMs = sendDateText ? new Date(sendDateText.replace(' ', 'T')).getTime() : 0;
    // Marge de 2 min avant l'horodatage Monday pour tolérer le décalage horaire/latence
    const cutoffMs = Number.isFinite(sendMs) && sendMs > 0 ? sendMs - 2 * 60 * 1000 : 0;

    let latestClick: { ms: number; link?: string } | null = null;
    let latestOpenMs = 0;

    for (const ev of insight.history || []) {
      const evMs = ev.date ? new Date(ev.date).getTime() : 0;
      if (cutoffMs > 0 && (!Number.isFinite(evMs) || evMs < cutoffMs)) continue;
      const evType = String(ev.event || '').toLowerCase();
      if (evType === 'clicks' || evType === 'click') {
        if (!latestClick || evMs > latestClick.ms) {
          latestClick = { ms: evMs, link: ev.link };
        }
      } else if (
        evType === 'opened' ||
        evType === 'unique_opened' ||
        evType === 'first_opening' ||
        evType === 'proxy_open' ||
        evType === 'unique_proxy_open' ||
        evType === 'loaded_by_proxy'
      ) {
        if (evMs > latestOpenMs) latestOpenMs = evMs;
      }
    }

    const targetStatus: TrackingStatusLabel | null = latestClick
      ? 'Cliqué'
      : latestOpenMs > 0 && curTrackingNorm !== 'ouvert'
        ? 'Ouvert'
        : null;

    if (!targetStatus || !shouldUpgradeTrackingStatus(curTracking, targetStatus)) continue;

    const patch: Record<string, unknown> = {
      [ids.statutTracking]: { label: targetStatus },
    };
    const eventMs = latestClick ? latestClick.ms : latestOpenMs;
    if (ids.dateDerniereInteraction && eventMs > 0) {
      patch[ids.dateDerniereInteraction] = formatMondayDateFromUnix(eventMs);
    }
    await updateItemColumns(boardId, String(it.id), patch);
    updated++;
  }

  return { checked, updated };
}
