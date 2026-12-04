/**
 * Résolution dynamique des column_id Monday à partir des titres de colonnes.
 * Zéro maintenance en multi-tableaux : tout tableau possédant ces titres fonctionne sans modifier le code.
 */

export type LogicalColumnKey =
  | 'email'
  | 'interlocuteur'
  | 'site'
  | 'templateId'
  | 'statutEnvoi'
  | 'statutTracking'
  | 'nbClics'
  | 'dernierLienClique'
  | 'dateEnvoi'
  | 'dateDerniereInteraction'
  | 'optOut';

export interface BoardColumnMap {
  boardId: string;
  fetchedAt: number;
  ids: Partial<Record<LogicalColumnKey, string>>;
  types: Partial<Record<LogicalColumnKey, string>>;
  allByNormalizedTitle: Map<string, { id: string; title: string; type: string }>;
}

const COLUMN_ALIASES: Record<LogicalColumnKey, string[]> = {
  email: ['e-mail', 'email', 'mail', 'adresse mail', 'adresse e-mail'],
  interlocuteur: ['interlocuteur', 'interlocutrice', 'contact', 'prenom', 'nom interlocuteur'],
  site: ['site', 'chantier', 'nom chantier', 'nom du chantier', 'etablissement'],
  templateId: ['id template', 'template id', 'template', 'id modele', 'modele brevo'],
  statutEnvoi: ['statut envoi', 'statut d envoi', 'envoi', 'envoi brevo'],
  statutTracking: ['statut tracking', 'tracking', 'statut brevo', 'suivi mail'],
  nbClics: ['nb clics', 'nombre clics', 'nombre de clics', 'clics'],
  dernierLienClique: ['dernier lien clique', 'lien clique', 'url cliquee', 'dernier lien'],
  dateEnvoi: ['date d envoi', 'date denvoi', 'date envoi', 'envoye le'],
  dateDerniereInteraction: ['date derniere interaction', 'derniere interaction', 'date interaction'],
  optOut: ['opt-out', 'opt out', 'optout', 'desinscrit', 'stop relance'],
};

export function normalizeColumnTitle(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’]/g, ' ')
    .replace(/[^a-z0-9-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const CACHE_TTL_MS = 10 * 60 * 1000; // 10 min par boardId
const boardColumnsCache = new Map<string, BoardColumnMap>();

export function getCachedBoardColumns(boardId: string): BoardColumnMap | null {
  const entry = boardColumnsCache.get(String(boardId));
  if (!entry) return null;
  if (Date.now() - entry.fetchedAt > CACHE_TTL_MS) {
    boardColumnsCache.delete(String(boardId));
    return null;
  }
  return entry;
}

export function buildAndCacheBoardColumns(
  boardId: string,
  rawColumns: Array<{ id: string; title: string; type: string }>
): BoardColumnMap {
  const allByNormalizedTitle = new Map<string, { id: string; title: string; type: string }>();
  for (const col of rawColumns) {
    if (!col?.id || !col?.title) continue;
    allByNormalizedTitle.set(normalizeColumnTitle(col.title), {
      id: String(col.id),
      title: String(col.title),
      type: String(col.type || ''),
    });
  }

  const ids: Partial<Record<LogicalColumnKey, string>> = {};
  const types: Partial<Record<LogicalColumnKey, string>> = {};

  (Object.keys(COLUMN_ALIASES) as LogicalColumnKey[]).forEach((logicalKey) => {
    for (const alias of COLUMN_ALIASES[logicalKey]) {
      const match = allByNormalizedTitle.get(alias);
      if (match) {
        ids[logicalKey] = match.id;
        types[logicalKey] = match.type;
        break;
      }
    }
  });

  const mapped: BoardColumnMap = {
    boardId: String(boardId),
    fetchedAt: Date.now(),
    ids,
    types,
    allByNormalizedTitle,
  };

  boardColumnsCache.set(String(boardId), mapped);
  return mapped;
}

export function clearBoardColumnsCache(boardId?: string): void {
  if (boardId) {
    boardColumnsCache.delete(String(boardId));
  } else {
    boardColumnsCache.clear();
  }
}

/**
 * Ordre de priorité strict du Statut Tracking (ne jamais rétrograder un statut supérieur) :
 * Ouvert (1) < Cliqué (2) < Désinscrit (3) / Mail invalide (3)
 */
export type TrackingStatusLabel = 'Ouvert' | 'Cliqué' | 'Désinscrit' | 'Mail invalide';

const TRACKING_RANK: Record<string, number> = {
  ouvert: 1,
  clique: 2,
  desinscrit: 3,
  'mail invalide': 3,
};

export function shouldUpgradeTrackingStatus(
  currentStatus: string | undefined | null,
  nextStatus: TrackingStatusLabel
): boolean {
  const curRank = TRACKING_RANK[normalizeColumnTitle(currentStatus || '')] ?? 0;
  const nextRank = TRACKING_RANK[normalizeColumnTitle(nextStatus)] ?? 0;
  if (curRank === 0) return true;
  if (nextRank > curRank) return true;
  // Permet de basculer entre états terminaux (ex. Désinscrit / Mail invalide) si besoin
  return curRank === 3 && nextRank === 3 && normalizeColumnTitle(currentStatus || '') !== normalizeColumnTitle(nextStatus);
}
