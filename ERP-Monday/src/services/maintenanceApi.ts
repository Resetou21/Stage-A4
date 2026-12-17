import monday, { clearErpApiCache } from './monday';
import type { ParsedSupplierOrder } from './supplierPdfParser';
import type { Machine } from '../types';

/**
 * Détermine de manière robuste si un ticket de réparation est clôturé / réparé.
 * Gère les variantes avec/sans accent ("réparée", "reparee", "réparé", etc.)
 */
export function isTicketRepaired(status?: string, groupTitle?: string): boolean {
  if (!status && !groupTitle) return false;
  const s = `${status || ''} ${groupTitle || ''}`.toLowerCase();
  return (
    s.includes('réparée') ||
    s.includes('reparee') ||
    s.includes('réparé') ||
    s.includes('repare') ||
    s.includes('resolu') ||
    s.includes('résolu') ||
    s.includes('conforme')
  );
}

const GENERIC_EQUIPMENT_STOP_WORDS = new Set([
  'aspirateur',
  'autolaveuse',
  'monobrosse',
  'balayeuse',
  'injecteur',
  'extracteur',
  'nettoyeur',
  'karcher',
  'chariot',
  'brosse',
  'filtre',
  'cable',
  'flexible',
  'machine',
  'materiel',
  'vehicule',
  'atelier',
  'facility',
  'groupe',
  'service',
  'en service',
  'reparation',
  'panne',
  'curative',
  'preventive',
  'oui',
  'non',
  'vnc',
  'h2o',
]);

/**
 * Détection intelligente de la machine reliée à un ticket de réparation.
 * Fonctionne par ID relationnel direct, nom exact, code modèle précis ou numéro de machine.
 */
export function findMachineForTicket(
  ticket: { machineId?: string; machineName?: string; name?: string },
  machinesList: Machine[]
): Machine | undefined {
  // 1. Priorité absolue : lien direct via colonne relation Monday (100% fiable)
  if (ticket.machineId) {
    const direct = machinesList.find((m) => String(m.id) === String(ticket.machineId));
    if (direct) return direct;
  }

  const raw = `${ticket.machineName || ''} ${ticket.name || ''}`.toLowerCase();
  const clean = raw
    .replace(/^(r[ée]paration|panne|intervention|curative?)\s*[-–:]\s*/gi, '')
    .replace(/\s*[-–]\s*\d{2}[\/\-]\d{2}[\/\-]\d{2,4}.*$/g, '')
    .trim();

  if (!clean || clean.length < 3) return undefined;

  // 2. Match par numéro de machine explicite en début de libellé (ex: "12 - ", "74 - ")
  const numMatch = clean.match(/^(\d{1,3})\s*[-–]/) || clean.match(/\bmachine\s*(?:n°|#)?\s*(\d{1,3})\b/i);
  if (numMatch) {
    const code = numMatch[1];
    const byCode = machinesList.find(
      (m) => m.name.trim().startsWith(`${code} -`) || m.name.trim().startsWith(`${code}-`)
    );
    if (byCode) return byCode;
  }

  // 3. Match exact sur le nom complet de la machine
  const exact = machinesList.find((m) => m.name.toLowerCase().trim() === clean);
  if (exact) return exact;

  // 4. Match sur le nom de machine sans son code numérique (uniquement si ce n'est pas un mot générique comme "aspirateur")
  for (const m of machinesList) {
    const mNorm = m.name.toLowerCase().trim();
    const mNoCode = mNorm.replace(/^\d+\s*[-–]\s*/, '').trim();
    if (mNoCode.length >= 6 && !GENERIC_EQUIPMENT_STOP_WORDS.has(mNoCode)) {
      if (clean.includes(mNoCode)) {
        return m;
      }
    }
  }

  // 5. Match sur les codes modèles distinctifs (au moins 4 caractères, non génériques)
  const modelToken = clean.match(/\b([a-z]{1,4}\s?\d{2,4}[a-z]{0,3})\b/i)?.[0]?.replace(/\s+/g, '') || '';
  if (modelToken.length >= 4 && !GENERIC_EQUIPMENT_STOP_WORDS.has(modelToken.toLowerCase())) {
    for (const m of machinesList) {
      const mNorm = m.name.toLowerCase().replace(/\s+/g, '');
      if (mNorm.includes(modelToken.toLowerCase())) {
        return m;
      }
    }
  }

  return undefined;
}

export const MAINTENANCE_BOARD_IDS = {
  LISTE_MACHINES: '5106585240',
  REFERENTIEL_POINTS: '5107261391',
  FICHE_CONTROLE: '5107262948',
  REPARATION_MACHINES: '5106693291',
  PLANNING: '5106585296',
  COMMUNICATION_ANIMATRICES: '5044808167',
  TABLEAU_COMPLET_CHANTIER: '1976599627',
  PARC_VEHICULES: '5092005027',
  LISTE_SALARIES: '5108574616',
  ACCOMPAGNEMENTS_SALARIES: '5108574626',
} as const;

export const COMMUNICATION_GROUP_ID = 'group_mkzb19j1';

export const SECTEUR_RESPONSABLES = [
  'Natacha THOMAS',
  'Emilie TOBIE',
  'Ketty PAULIN',
] as const;

export const MONTH_COLUMN_IDS: Record<number, { id: string; label: string; short: string }> = {
  1: { id: 'boolean_mm8tw6vh', label: 'Janvier', short: 'Jan' },
  2: { id: 'boolean_mm8t9qw9', label: 'Février', short: 'Fév' },
  3: { id: 'boolean_mm8tq7wc', label: 'Mars', short: 'Mar' },
  4: { id: 'boolean_mm8tbh9d', label: 'Avril', short: 'Avr' },
  5: { id: 'boolean_mm8t3vm5', label: 'Mai', short: 'Mai' },
  6: { id: 'boolean_mm8tp8x7', label: 'Juin', short: 'Juin' },
  7: { id: 'boolean_mm8tjh3w', label: 'Juillet', short: 'Juil' },
  8: { id: 'boolean_mm8ttrt3', label: 'Août', short: 'Août' },
  9: { id: 'boolean_mm8td8pj', label: 'Septembre', short: 'Sept' },
  10: { id: 'boolean_mm8tk93x', label: 'Octobre', short: 'Oct' },
  11: { id: 'boolean_mm8tf8cp', label: 'Novembre', short: 'Nov' },
  12: { id: 'boolean_mm8t4bz2', label: 'Décembre', short: 'Déc' },
};

export interface TechnicienLabel {
  name: string;
  color?: string;
  border?: string;
}

export const DEFAULT_TECHNICIEN_LABELS: TechnicienLabel[] = [
  { name: 'Christophe', color: '#39A9DC', border: '#3989B7' },
  { name: 'Guillaume', color: '#00c875', border: '#00b461' },
  { name: 'Technicien Externe', color: '#fdab3d', border: '#e99729' },
];

let cachedTechnicienLabels: TechnicienLabel[] | null = null;

export async function fetchTechnicienStatusLabels(forceRefresh = false): Promise<TechnicienLabel[]> {
  if (!forceRefresh && cachedTechnicienLabels && cachedTechnicienLabels.length > 0) {
    return cachedTechnicienLabels;
  }
  try {
    const res: any = await (monday as any).api(
      `query GetTechnicienColumn($boardId: [ID!]) {
        boards(ids: $boardId) {
          columns {
            id
            title
            type
            settings_str
          }
        }
      }`,
      { variables: { boardId: [MAINTENANCE_BOARD_IDS.FICHE_CONTROLE] } }
    );
    const cols: any[] = res?.data?.boards?.[0]?.columns || [];
    const techCol = cols.find(
      (c) =>
        c.id === 'color_mm91aa35' ||
        (c.title && c.title.toLowerCase().includes('technicien'))
    );
    if (techCol?.settings_str) {
      const parsed = JSON.parse(techCol.settings_str);
      const labelsObj = parsed?.labels || {};
      const colorsObj = parsed?.labels_colors || {};
      const list: TechnicienLabel[] = [];
      for (const [key, name] of Object.entries(labelsObj)) {
        const strName = String(name || '').trim();
        if (!strName) continue;
        const lower = strName.toLowerCase();
        if (lower === 'test' || lower.startsWith('testet') || lower.includes('testtest')) {
          continue;
        }
        const colorData = colorsObj[key] || {};
        list.push({
          name: strName,
          color: colorData.color || '#39A9DC',
          border: colorData.border || '#3989B7',
        });
      }
      if (list.length > 0) {
        const existingNames = new Set(list.map((l) => l.name.toLowerCase()));
        for (const def of DEFAULT_TECHNICIEN_LABELS) {
          if (!existingNames.has(def.name.toLowerCase())) {
            list.push(def);
          }
        }
        cachedTechnicienLabels = list;
        return list;
      }
    }
  } catch (err) {
    console.warn('Erreur récupération étiquettes technicien depuis Monday:', err);
  }
  return DEFAULT_TECHNICIEN_LABELS;
}

export function setCachedTechnicienLabels(labels: TechnicienLabel[]): void {
  cachedTechnicienLabels = labels;
}

export interface ReferentielSubItem {
  id: string;
  name: string;
  categories?: {
    controle: boolean;
    nettoyage: boolean;
    usee: boolean;
    cassee: boolean;
  };
}

export interface ReferentielPoint {
  id: string;
  name: string;
  groupTitle: string;
  groupId: string;
  categories?: {
    controle: boolean;
    nettoyage: boolean;
    usee: boolean;
    cassee: boolean;
  };
  subitems?: ReferentielSubItem[];
}

export interface PieceChangeeEntry {
  piece: string;
  date: string; // YYYY-MM-DD
}

export function serializePiecesChangees(entries?: PieceChangeeEntry[]): string {
  if (!Array.isArray(entries) || entries.length === 0) return '';
  return entries
    .map((e) => {
      const piece = (e.piece || '').trim();
      const date = (e.date || '').trim();
      if (!piece) return '';
      return date ? `${date} | ${piece}` : piece;
    })
    .filter(Boolean)
    .join('\n');
}

export function parsePiecesChangees(rawText?: string, fallbackDate?: string): PieceChangeeEntry[] {
  if (!rawText || !rawText.trim()) return [];
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const out: PieceChangeeEntry[] = [];
  for (const line of lines) {
    const clean = line.replace(/^[•\-*]\s*/, '').trim();
    if (!clean) continue;
    const matchIso = clean.match(/^(\d{4}-\d{2}-\d{2})\s*\|\s*(.+)$/);
    if (matchIso) {
      out.push({ date: matchIso[1], piece: matchIso[2].trim() });
      continue;
    }
    const matchFr = clean.match(/^(\d{2})\/(\d{2})\/(\d{4})\s*[-|:]\s*(.+)$/);
    if (matchFr) {
      out.push({ date: `${matchFr[3]}-${matchFr[2]}-${matchFr[1]}`, piece: matchFr[4].trim() });
      continue;
    }
    out.push({ date: fallbackDate || '', piece: clean });
  }
  return out;
}

/**
 * Extrait une date saisie à la main (ex: "05/12/2026", "5/12/26", "2026-12-05")
 * depuis le texte tapé par le technicien. Si aucune date n'est saisie, utilise fallbackDate.
 */
export function extractManualPieceEntry(rawInput: string, fallbackDate: string): PieceChangeeEntry | null {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) return null;

  let detectedDate = fallbackDate;
  let pieceLabel = trimmed;

  const frMatch = trimmed.match(/(?:\(\s*)?(?:le\s+)?(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})(?:\s*\))?/i);
  const isoMatch = trimmed.match(/(?:\(\s*)?(\d{4})-(\d{2})-(\d{2})(?:\s*\))?/);

  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    if (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31) {
      detectedDate = `${y}-${m}-${d}`;
      pieceLabel = trimmed.replace(isoMatch[0], ' ').replace(/^[\s\-|:]+|[\s\-|:]+$/g, '').replace(/\s{2,}/g, ' ').trim();
    }
  } else if (frMatch) {
    const dayNum = Number(frMatch[1]);
    const monthNum = Number(frMatch[2]);
    let yearStr = frMatch[3];
    if (yearStr.length === 2) yearStr = `20${yearStr}`;
    if (monthNum >= 1 && monthNum <= 12 && dayNum >= 1 && dayNum <= 31 && yearStr.length === 4) {
      detectedDate = `${yearStr}-${String(monthNum).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
      pieceLabel = trimmed.replace(frMatch[0], ' ').replace(/^[\s\-|:]+|[\s\-|:]+$/g, '').replace(/\s{2,}/g, ' ').trim();
    }
  }

  return {
    piece: pieceLabel || trimmed,
    date: detectedDate,
  };
}

export interface FicheControleSubmission {
  machineId: string;
  machineName: string;
  machineType: string;
  machineSite?: string;
  technicienName?: string;
  pastilleConforme?: boolean;
  noteSurDix?: number;
  date: string; // YYYY-MM-DD
  etatGeneral: 'OK' | 'Moyen' | 'Non conforme';
  decisionFinale?: 'Favorable' | 'A voir animatrice' | 'Non conforme';
  categorieIntervention?: string;
  proprete?: 'Propre' | 'Sale';
  entretienRegulier?: 'Entretenue' | 'Négligée';
  ficheSurSite?: 'Oui' | 'Non';
  tempsPasseMinutes?: number;
  heuresCompteur?: number;
  anomaliesText?: string;
  remarqueAnimatrice?: string;
  targetAnimatrice?: string;
  typeReparation?: 'Interne' | 'Fournisseur';
  machineVetuste?: boolean;
  besoinRevisite?: boolean;
  dateRevisite?: string;
  ncActions?: Record<string, string>;
  pointsEvaluations: Record<string, 'OK' | 'Moyen' | 'NC'>;
  piecesChangees?: PieceChangeeEntry[];
  targetTicketId?: string;
  photoFile?: File;
}

export interface RealisedControle {
  id: string;
  name: string;
  machineName: string;
  machineId?: string;
  date: string;
  etatGeneral: string;
  noteSurDix?: number;
  technicienName?: string;
  pastilleConforme?: string;
  decisionFinale?: string;
  categorieIntervention?: string;
  proprete?: string;
  entretienRegulier?: string;
  ficheSurSite?: string;
  tempsPasse?: string;
  anomalies?: string;
  piecesChangees?: PieceChangeeEntry[];
  evaluations?: Record<string, string>;
  dateRevisite?: string;
  besoinRevisite?: boolean;
  photoUrl?: string;
  photoName?: string;
}

type HubColumnType = 'numbers' | 'text' | 'long_text' | 'status' | 'date' | 'checkbox';

interface HubColumnSpec {
  key: string;
  title: string;
  type: HubColumnType;
  matchAny: string[];
}

const FICHE_HUB_SPECS: HubColumnSpec[] = [
  { key: 'noteSurDix', title: 'Note (/10)', type: 'numbers', matchAny: ['note 10', 'note /10', 'note'] },
  { key: 'technicien', title: 'Technicien', type: 'status', matchAny: ['technicien', 'controleur'] },
  { key: 'pastille', title: 'Pastille Facility', type: 'status', matchAny: ['pastille'] },
  { key: 'decision', title: 'Décision finale', type: 'status', matchAny: ['decision'] },
  { key: 'modeReparation', title: 'Mode réparation', type: 'text', matchAny: ['mode reparation'] },
  { key: 'vetuste', title: 'Machine vétuste', type: 'checkbox', matchAny: ['vetuste'] },
  { key: 'revisite', title: 'Revisite demandée', type: 'checkbox', matchAny: ['revisite demandee'] },
  { key: 'dateRevisite', title: 'Date revisite', type: 'date', matchAny: ['date revisite'] },
  { key: 'remarqueResp', title: 'Remarque Resp. Secteur', type: 'long_text', matchAny: ['remarque resp', 'remarque animatrice', 'responsable secteur'] },
  { key: 'piecesChangees', title: 'Pièces changées', type: 'long_text', matchAny: ['pieces changees', 'pieces remplacees', 'piece changee'] },
];

const MACHINE_HUB_SPECS: HubColumnSpec[] = [
  { key: 'derniereNote', title: 'Dernière note (/10)', type: 'numbers', matchAny: ['derniere note'] },
  { key: 'dernierEtat', title: 'Dernier état contrôle', type: 'status', matchAny: ['dernier etat'] },
  { key: 'dateDernierControle', title: 'Date dernier contrôle', type: 'date', matchAny: ['date dernier controle', 'dernier controle'] },
  { key: 'pastille', title: 'Pastille Facility', type: 'status', matchAny: ['pastille'] },
  { key: 'vetuste', title: 'Machine vétuste', type: 'checkbox', matchAny: ['vetuste'] },
  { key: 'prochaineRevisite', title: 'Prochaine revisite', type: 'date', matchAny: ['prochaine revisite', 'date revisite'] },
  { key: 'remarqueResp', title: 'Remarque Resp. Secteur', type: 'long_text', matchAny: ['remarque resp', 'remarque animatrice'] },
];

const REPAIR_HUB_SPECS: HubColumnSpec[] = [
  { key: 'fournisseur', title: 'Fournisseur / Prestataire', type: 'text', matchAny: ['fournisseur', 'prestataire'] },
  { key: 'numeroBon', title: 'N° Bon / OS', type: 'text', matchAny: ['n bon', 'numero bon', 'ordre de service'] },
  { key: 'sousGarantie', title: 'Sous garantie', type: 'checkbox', matchAny: ['sous garantie', 'garantie'] },
  { key: 'site', title: "Site d'intervention", type: 'text', matchAny: ['site d intervention', 'site client'] },
  { key: 'noteControle', title: 'Note (/10) contrôle', type: 'numbers', matchAny: ['note 10 controle', 'note controle', 'note /10'] },
  { key: 'piecesRemplacees', title: 'Pièces remplacées', type: 'long_text', matchAny: ['pieces remplacees'] },
];

const FICHE_SUBITEM_SPECS: HubColumnSpec[] = [
  { key: 'resultat', title: 'Résultat', type: 'status', matchAny: ['resultat', 'statut', 'etat'] },
  { key: 'categorie', title: 'Catégorie', type: 'text', matchAny: ['categorie', 'type'] },
  { key: 'action', title: 'Action / Remarque', type: 'text', matchAny: ['action', 'remarque'] },
];

const hubColumnsPromiseCache: Record<string, Promise<Record<string, string>> | undefined> = {};
const hubColumnsTypeByBoardId: Record<string, Record<string, string>> = {};
const hubColumnLabelsByBoardId: Record<string, Record<string, string[]>> = {};

function normalizeColMatch(str: string): string {
  return (str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Résout intelligemment le libellé d'état à envoyer à Monday selon les étiquettes existantes sur la colonne.
 * Si la colonne contient des libellés personnalisés (ex: "Machine conforme", "usure/surveillanc", "NC arrêt machine"),
 * elle les sélectionne automatiquement sans créer de doublon.
 */
export function resolveBoardStatusLabel(
  boardId: string,
  columnId: string,
  target: 'OK' | 'Moyen' | 'Non conforme'
): string {
  const existingLabels = hubColumnLabelsByBoardId[boardId]?.[columnId] || [];
  const norm = (s: string) =>
    (s || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();

  if (target === 'OK') {
    const found = existingLabels.find((l) => {
      const n = norm(l);
      return n.includes('conforme') || n.includes('vert') || n.includes('ok') || n.includes('favorable') || n.includes('bon');
    });
    return found || 'Machine conforme';
  }

  if (target === 'Moyen') {
    const found = existingLabels.find((l) => {
      const n = norm(l);
      return n.includes('usure') || n.includes('surveill') || n.includes('moyen') || n.includes('orange') || n.includes('revis');
    });
    return found || 'Usure / Surveillance';
  }

  // Non conforme
  const found = existingLabels.find((l) => {
    const n = norm(l);
    return n.includes('nc') || n.includes('arret') || n.includes('non') || n.includes('rouge') || n.includes('panne') || n.includes('repar');
  });
  return found || 'NC arrêt machine';
}

export async function ensureHubBoardColumns(
  boardId: string,
  specs: HubColumnSpec[]
): Promise<Record<string, string>> {
  const cacheKey = `${boardId}:${specs.map((s) => s.key).join(',')}`;
  const cached = hubColumnsPromiseCache[cacheKey];
  if (cached) {
    return cached;
  }

  const run = (async () => {
    const resolved: Record<string, string> = {};
    if (!hubColumnsTypeByBoardId[boardId]) hubColumnsTypeByBoardId[boardId] = {};
    if (!hubColumnLabelsByBoardId[boardId]) hubColumnLabelsByBoardId[boardId] = {};
    try {
      const res: any = await (monday as any).api(
        `query GetHubBoardCols($boardId: [ID!]) {
          boards(ids: $boardId) {
            columns {
              id
              title
              type
              settings_str
            }
          }
        }`,
        { variables: { boardId: [boardId] } }
      );

      const existingCols: Array<{ id: string; title: string; type: string; settings_str?: string }> =
        res?.data?.boards?.[0]?.columns || [];

      for (const ec of existingCols) {
        const colId = String(ec.id);
        hubColumnsTypeByBoardId[boardId][colId] = String(ec.type || '').toLowerCase();
        if (ec.settings_str) {
          try {
            const parsed = JSON.parse(ec.settings_str);
            const labelsObj = parsed.labels || {};
            const labelsList = Object.values(labelsObj)
              .map((l: any) => String(l).trim())
              .filter(Boolean);
            hubColumnLabelsByBoardId[boardId][colId] = labelsList;
          } catch {}
        }
      }

      for (const spec of specs) {
        const targetNorm = normalizeColMatch(spec.title);
        const found = existingCols.find((c) => {
          const cNorm = normalizeColMatch(c.title || '');
          if (cNorm === targetNorm) return true;
          return spec.matchAny.some((m) => cNorm.includes(normalizeColMatch(m)));
        });

        if (found) {
          resolved[spec.key] = String(found.id);
          continue;
        }

        try {
          const createRes: any = await (monday as any).api(
            `mutation CreateHubCol($boardId: ID!, $title: String!, $colType: ColumnType!) {
              create_column(board_id: $boardId, title: $title, column_type: $colType) {
                id
              }
            }`,
            {
              variables: {
                boardId,
                title: spec.title,
                colType: spec.type,
              },
            }
          );
          if (createRes?.data?.create_column?.id) {
            const newId = String(createRes.data.create_column.id);
            resolved[spec.key] = newId;
            hubColumnsTypeByBoardId[boardId][newId] = spec.type;
          }
        } catch (colErr) {
          console.warn(`Colonne "${spec.title}" non créée sur ${boardId}:`, colErr);
        }
      }
    } catch (err) {
      console.warn(`Erreur vérification colonnes Hub sur ${boardId}:`, err);
    }
    return resolved;
  })();

  hubColumnsPromiseCache[cacheKey] = run;
  return run;
}

/**
 * S'assure au chargement que toutes les colonnes dédiées du Hub existent sur les tableaux Monday.
 */
export async function syncAllHubColumns(): Promise<void> {
  await Promise.allSettled([
    ensureHubBoardColumns(MAINTENANCE_BOARD_IDS.FICHE_CONTROLE, FICHE_HUB_SPECS),
    ensureHubBoardColumns(MAINTENANCE_BOARD_IDS.LISTE_MACHINES, MACHINE_HUB_SPECS),
    ensureHubBoardColumns(MAINTENANCE_BOARD_IDS.REPARATION_MACHINES, REPAIR_HUB_SPECS),
  ]);
}

async function discoverExistingFicheSubBoardId(): Promise<string | null> {
  try {
    const res: any = await (monday as any).api(
      `query GetFicheSubBoard($boardId: [ID!]) {
        boards(ids: $boardId) {
          columns {
            id
            type
            settings_str
          }
        }
      }`,
      { variables: { boardId: [MAINTENANCE_BOARD_IDS.FICHE_CONTROLE] } }
    );
    const cols: any[] = res?.data?.boards?.[0]?.columns || [];
    const subtasksCol = cols.find((c) => c.type === 'subtasks');
    if (subtasksCol?.settings_str) {
      const parsed = JSON.parse(subtasksCol.settings_str);
      if (Array.isArray(parsed?.boardIds) && parsed.boardIds[0]) {
        return String(parsed.boardIds[0]);
      }
    }
  } catch {}
  return null;
}

async function createFicheControlSubitems(
  parentItemId: string,
  submission: FicheControleSubmission
): Promise<void> {
  const entries = Object.entries(submission.pointsEvaluations || {});
  if (entries.length === 0) return;

  const buildPayload = (subCols: Record<string, string>, pointName: string, evalStatus: 'OK' | 'Moyen' | 'NC') => {
    const payload: Record<string, any> = {};
    if (subCols.resultat) {
      payload[subCols.resultat] = { label: evalStatus };
    }
    if (subCols.categorie) {
      payload[subCols.categorie] = submission.categorieIntervention || 'Contrôle simple';
    }
    if (subCols.action && evalStatus === 'NC') {
      payload[subCols.action] = submission.ncActions?.[pointName]?.trim() || 'Anomalie à traiter';
    }
    return payload;
  };

  const createSingleSubitem = async (pointName: string, columnValues?: Record<string, any>) => {
    const hasCols = columnValues && Object.keys(columnValues).length > 0;
    const mutation = hasCols
      ? `mutation CreateFicheSub($parentId: ID!, $itemName: String!, $columnValues: JSON!) {
          create_subitem(
            parent_item_id: $parentId,
            item_name: $itemName,
            column_values: $columnValues,
            create_labels_if_missing: true
          ) {
            id
            board { id }
          }
        }`
      : `mutation CreateFicheSubBase($parentId: ID!, $itemName: String!) {
          create_subitem(parent_item_id: $parentId, item_name: $itemName) {
            id
            board { id }
          }
        }`;

    const vars: Record<string, any> = {
      parentId: parentItemId,
      itemName: pointName.slice(0, 250),
    };
    if (hasCols) vars.columnValues = JSON.stringify(columnValues);

    const res: any = await (monday as any).api(mutation, { variables: vars });
    return res?.data?.create_subitem || null;
  };

  let subBoardId = await discoverExistingFicheSubBoardId();
  let subCols: Record<string, string> = subBoardId
    ? await ensureHubBoardColumns(subBoardId, FICHE_SUBITEM_SPECS)
    : {};

  let remainingEntries = entries;

  if (!subBoardId) {
    const [firstName, firstStatus] = entries[0];
    const firstCreated = await createSingleSubitem(firstName);
    if (firstCreated?.board?.id) {
      subBoardId = String(firstCreated.board.id);
      subCols = await ensureHubBoardColumns(subBoardId, FICHE_SUBITEM_SPECS);
      const firstPayload = buildPayload(subCols, firstName, firstStatus);
      if (firstCreated.id && Object.keys(firstPayload).length > 0) {
        await (monday as any).api(
          `mutation UpdateFirstSubitem($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
            change_multiple_column_values(
              board_id: $boardId,
              item_id: $itemId,
              column_values: $columnValues,
              create_labels_if_missing: true
            ) {
              id
            }
          }`,
          {
            variables: {
              boardId: subBoardId,
              itemId: firstCreated.id,
              columnValues: JSON.stringify(firstPayload),
            },
          }
        );
      }
    }
    remainingEntries = entries.slice(1);
  }

  for (let i = 0; i < remainingEntries.length; i += 4) {
    const batch = remainingEntries.slice(i, i + 4);
    await Promise.allSettled(
      batch.map(([ptName, evalStatus]) => createSingleSubitem(ptName, buildPayload(subCols, ptName, evalStatus)))
    );
  }
}

// 0. Vérifier et créer automatiquement les 4 colonnes cases à cocher dans le Référentiel (5107261391) et dans sa table de sous-éléments si présente
let referentielColumnsVerified = false;

export async function ensureReferentielColumnsExist(subBoardId?: string): Promise<void> {
  if (!subBoardId && referentielColumnsVerified) {
    return;
  }
  const targetBoardId = subBoardId || MAINTENANCE_BOARD_IDS.REFERENTIEL_POINTS;
  try {
    const query = `
      query CheckCols($boardId: [ID!]) {
        boards(ids: $boardId) {
          columns {
            id
            title
            type
          }
        }
      }
    `;

    const res: any = await (monday as any).api(query, {
      variables: { boardId: [targetBoardId] },
    });

    const existingCols = res?.data?.boards?.[0]?.columns || [];
    const existingTitles = existingCols.map((c: any) => (c.title || '').toLowerCase().trim());

    const neededColumns = [
      { title: 'Contrôle simple', match: 'contrôle' },
      { title: 'Nettoyage', match: 'nettoyage' },
      { title: 'Pièce usée', match: 'usée' },
      { title: 'Pièce cassée', match: 'cassée' },
    ];

    for (const needed of neededColumns) {
      const exists = existingTitles.some((t: string) => t.includes(needed.match) || t.includes(needed.match.replace('é', 'e')));
      if (!exists) {
        await (monday as any).api(`
          mutation CreateCol($boardId: ID!, $title: String!) {
            create_column(board_id: $boardId, title: $title, column_type: checkbox) {
              id
            }
          }
        `, {
          variables: {
            boardId: targetBoardId,
            title: needed.title,
          },
        });
      }
    }
    if (!subBoardId) {
      referentielColumnsVerified = true;
    }
  } catch (err) {
    console.warn('Erreur vérification colonnes Référentiel:', err);
  }
}

export function classifyPointCategories(pointName: string): {
  controle: boolean;
  nettoyage: boolean;
  usee: boolean;
  cassee: boolean;
} {
  const n = (pointName || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  const isNettoyage =
    /nettoyage|filtre|cuve|propret|odeur|bac|reservoir|suceur|bavette|poussiere|eau\b|lavage|flotteur|lance|buse/i.test(n) &&
    !/c[âa]ble|batterie|commande|timon|prise/i.test(n);

  const isUsee =
    /usure|usee?|brosse|disque|suceur|bavette|roue|roulette|lance|buse|filtre|flexible|tube|tampon|patin|c[âa]ble|batterie|niveau d'huile|fixation du plateau/i.test(n);

  const isCassee =
    /casse|panne|commande|c[âa]ble|batterie|chargeur|flexible|poignee|timon|fixation|fuite|serrage|frein|moteur|pompe|structure|fissur|perc|tiroir|prise|buse/i.test(n);

  return {
    controle: true,
    nettoyage: isNettoyage,
    usee: isUsee,
    cassee: isCassee,
  };
}

let cachedReferentielPoints: ReferentielPoint[] | null = null;

// 1. Récupérer l'intégralité du Référentiel des points de contrôle (groupé par type de machine + sous-éléments + colonnes de catégories)
export async function fetchReferentielPoints(forceRefresh = false): Promise<ReferentielPoint[]> {
  if (!forceRefresh && cachedReferentielPoints && cachedReferentielPoints.length > 0) {
    return cachedReferentielPoints;
  }

  const queryWithSubitems = `
    query GetReferentiel($boardId: [ID!]) {
      boards(ids: $boardId) {
        columns {
          id
          title
          type
        }
        items_page(limit: 500) {
          items {
            id
            name
            group {
              id
              title
            }
            column_values {
              id
              text
              value
              ... on BoardRelationValue {
                linked_item_ids
              }
            }
            subitems {
              id
              name
              board {
                id
                columns {
                  id
                  title
                }
              }
              column_values {
                id
                text
                value
              }
            }
          }
        }
      }
    }
  `;

  let res: any = null;
  try {
    res = await (monday as any).api(queryWithSubitems, {
      variables: { boardId: [MAINTENANCE_BOARD_IDS.REFERENTIEL_POINTS] },
    });
  } catch {
    res = null;
  }

  // Fallback si la requête subitems pose problème sur une ancienne version API
  if (!res?.data?.boards?.[0]) {
    const fallbackQuery = `
      query GetReferentielBase($boardId: [ID!]) {
        boards(ids: $boardId) {
          columns {
            id
            title
            type
          }
          items_page(limit: 500) {
            items {
              id
              name
              group {
                id
                title
              }
              column_values {
                id
                text
                value
              }
            }
          }
        }
      }
    `;
    res = await (monday as any).api(fallbackQuery, {
      variables: { boardId: [MAINTENANCE_BOARD_IDS.REFERENTIEL_POINTS] },
    });
  }

  const board = res?.data?.boards?.[0];
  const cols = board?.columns || [];
  const items = board?.items_page?.items || [];

  const findCategoryCols = (columnsList: any[]) => ({
    controle: columnsList.find((c: any) => c.title.toLowerCase().includes('contrôle') || c.title.toLowerCase().includes('controle'))?.id,
    nettoyage: columnsList.find((c: any) => c.title.toLowerCase().includes('nettoyage'))?.id,
    usee: columnsList.find((c: any) => c.title.toLowerCase().includes('usée') || c.title.toLowerCase().includes('usee'))?.id,
    cassee: columnsList.find((c: any) => c.title.toLowerCase().includes('cassée') || c.title.toLowerCase().includes('cassee') || c.title.toLowerCase().includes('répar') || c.title.toLowerCase().includes('repar'))?.id,
  });

  const parentColsMap = findCategoryCols(cols);

  // Vérifier si un sous-tableau existe déjà et lui ajouter aussi les 4 colonnes s'il en manque
  let subBoardChecked = false;
  for (const it of items) {
    if (!subBoardChecked && Array.isArray(it.subitems) && it.subitems.length > 0 && it.subitems[0]?.board?.id) {
      subBoardChecked = true;
      ensureReferentielColumnsExist(it.subitems[0].board.id).catch(() => {});
    }
  }

  const isColChecked = (columnValues: any[], colId?: string) => {
    if (!colId || !columnValues) return false;
    const cv = columnValues.find((c: any) => c.id === colId);
    let valChecked = false;
    if (cv?.value) {
      try {
        const parsed = typeof cv.value === 'string' ? JSON.parse(cv.value) : cv.value;
        valChecked = parsed?.checked === true || parsed?.checked === 'true' || parsed?.checked === 1;
      } catch {}
    }
    const txt = (cv?.text || '').toLowerCase().trim();
    const txtChecked = txt.includes('v') || txt.includes('true') || txt === '1' || txt.includes('coch');
    return valChecked || txtChecked;
  };

  const mapped: ReferentielPoint[] = items.map((it: any) => {
    const parsedSubitems: ReferentielSubItem[] = Array.isArray(it.subitems)
      ? it.subitems.map((sub: any) => {
          const subCols = sub.board?.columns || [];
          const subColsMap = findCategoryCols(subCols);
          const hasManualCheck =
            isColChecked(sub.column_values, subColsMap.controle) ||
            isColChecked(sub.column_values, subColsMap.nettoyage) ||
            isColChecked(sub.column_values, subColsMap.usee) ||
            isColChecked(sub.column_values, subColsMap.cassee);
          const autoCat = classifyPointCategories(sub.name);
          return {
            id: sub.id,
            name: sub.name,
            categories: hasManualCheck
              ? {
                  controle: isColChecked(sub.column_values, subColsMap.controle),
                  nettoyage: isColChecked(sub.column_values, subColsMap.nettoyage),
                  usee: isColChecked(sub.column_values, subColsMap.usee),
                  cassee: isColChecked(sub.column_values, subColsMap.cassee),
                }
              : autoCat,
          };
        })
      : [];

    const hasParentManualCheck =
      isColChecked(it.column_values, parentColsMap.controle) ||
      isColChecked(it.column_values, parentColsMap.nettoyage) ||
      isColChecked(it.column_values, parentColsMap.usee) ||
      isColChecked(it.column_values, parentColsMap.cassee);
    const parentAutoCat = classifyPointCategories(it.name);

    return {
      id: it.id,
      name: it.name,
      groupTitle: it.group?.title || 'Général',
      groupId: it.group?.id || '',
      categories: hasParentManualCheck
        ? {
            controle: isColChecked(it.column_values, parentColsMap.controle),
            nettoyage: isColChecked(it.column_values, parentColsMap.nettoyage),
            usee: isColChecked(it.column_values, parentColsMap.usee),
            cassee: isColChecked(it.column_values, parentColsMap.cassee),
          }
        : parentAutoCat,
      subitems: parsedSubitems.length > 0 ? parsedSubitems : undefined,
    };
  });

  cachedReferentielPoints = mapped;
  return mapped;
}

// Trouver les points de contrôle qui correspondent à un type de machine ET à la catégorie d'intervention
export function filterPointsByMachineType(
  points: ReferentielPoint[],
  machineType: string,
  selectedCategory?: string
): ReferentielPoint[] {
  const typeLower = (machineType || '').toLowerCase().trim();

  // Mapping intelligent du type de machine vers le groupe du référentiel (via ID de groupe et/ou titre)
  let targetGroupId = '';
  let targetGroupTitle = '';

  if (typeLower.includes('autolaveuse')) {
    targetGroupId = 'group_mm8td794'; // Autolaveuse
    targetGroupTitle = 'autolaveuse';
  } else if (typeLower.includes('monobrosse') || typeLower.includes('balayeuse')) {
    targetGroupId = 'group_mm8tcssq'; // Monobrosse
    targetGroupTitle = 'monobrosse';
  } else if (typeLower.includes('aspirateur') || typeLower.includes('injecteur') || typeLower.includes('moquette')) {
    targetGroupId = 'group_mm8t56kz'; // Aspirateur (groupe contenant les points d'aspiration)
    targetGroupTitle = 'aspirateur';
  } else if (
    typeLower.includes('haute pression') ||
    typeLower.includes('hp') ||
    typeLower.includes('vapeur') ||
    typeLower.includes('pompe') ||
    typeLower.includes('pulvérisateur') ||
    typeLower.includes('eau pure')
  ) {
    targetGroupId = 'group_mm8tket6'; // Nettoyeur HP / Pression
    targetGroupTitle = 'haute pression';
  } else if (
    typeLower.includes('chariot') ||
    typeLower.includes('manutention') ||
    typeLower.includes('escabeau') ||
    typeLower.includes('échafaudage')
  ) {
    targetGroupId = 'group_mm8tkaq1'; // Chariot / Manutention
    targetGroupTitle = 'chariot';
  }

  // 1. Filtrage prioritaire par Group ID (garantit le match même si les groupes ont le même nom dans Monday)
  let basePoints: ReferentielPoint[] = [];
  if (targetGroupId) {
    basePoints = points.filter((p) => p.groupId === targetGroupId);
  }
  if (basePoints.length === 0 && targetGroupTitle) {
    basePoints = points.filter((p) => p.groupTitle.toLowerCase().includes(targetGroupTitle));
  }
  if (basePoints.length === 0) {
    const fallback = points.filter((p) => p.groupTitle.toLowerCase().includes('autolaveuse') || p.groupId === 'group_mm8td794');
    basePoints = fallback.length > 0 ? fallback : points;
  }

  // 2. Filtrage par Catégorie d'intervention si spécifiée
  if (selectedCategory && basePoints.length > 0) {
    const catLower = selectedCategory.toLowerCase();
    let matchingCat: 'controle' | 'nettoyage' | 'usee' | 'cassee' = 'controle';
    if (catLower.includes('nettoyage')) matchingCat = 'nettoyage';
    else if (catLower.includes('usée') || catLower.includes('usee')) matchingCat = 'usee';
    else if (catLower.includes('cassée') || catLower.includes('cassee') || catLower.includes('répar')) matchingCat = 'cassee';

    if (matchingCat === 'controle') {
      return basePoints;
    }

    const filtered: ReferentielPoint[] = basePoints.flatMap((p) => {
      const parentTagged = Boolean(p.categories && p.categories[matchingCat]);
      const matchingSubitems = p.subitems?.filter((s) => s.categories && s.categories[matchingCat]);
      if (parentTagged || (matchingSubitems && matchingSubitems.length > 0)) {
        const pointCopy: ReferentielPoint = {
          ...p,
          ...(p.subitems ? { subitems: matchingSubitems && matchingSubitems.length > 0 ? matchingSubitems : p.subitems } : {}),
        };
        return [pointCopy];
      }
      return [];
    });

    if (filtered.length > 0) {
      return filtered;
    }
  }

  return basePoints;
}

// 2. Récupérer les contrôles déjà réalisés (Fiche de contrôle 5107262948)
export async function fetchRealisedControles(): Promise<RealisedControle[]> {
  const query = `
    query GetControles($boardId: [ID!]) {
      boards(ids: $boardId) {
        items_page(limit: 500) {
          items {
            id
            name
            assets {
              id
              name
              public_url
              url
            }
            column_values {
              id
              text
              value
              ... on BoardRelationValue {
                linked_item_ids
              }
            }
          }
        }
      }
    }
  `;

  try {
    const res: any = await (monday as any).api(query, {
      variables: { boardId: [MAINTENANCE_BOARD_IDS.FICHE_CONTROLE] },
    });

    const ficheCols = await ensureHubBoardColumns(MAINTENANCE_BOARD_IDS.FICHE_CONTROLE, FICHE_HUB_SPECS);

    const items = res?.data?.boards?.[0]?.items_page?.items || [];
    return items
      .map((it: any) => {
        const getCol = (id: string) => it.column_values?.find((c: any) => c.id === id)?.text || '';
        const getLongText = (id: string) => {
          const col = it.column_values?.find((c: any) => c.id === id);
          if (col?.text && String(col.text).trim()) return String(col.text);
          if (col?.value) {
            try {
              const parsed = JSON.parse(col.value);
              if (parsed?.text) return String(parsed.text);
            } catch {}
          }
          return '';
        };
        const getDateVal = (id: string) => {
          const col = it.column_values?.find((c: any) => c.id === id);
          if (col?.value) {
            try {
              const parsed = JSON.parse(col.value);
              if (parsed?.date) return parsed.date;
            } catch {}
          }
          return col?.text || '';
        };

        const dateStr = getDateVal('date_mm8txw52');
        const etat = getCol('color_mm8tmqfc') || 'OK';
        const machineRelCol = it.column_values?.find((c: any) => c.id === 'board_relation_mm8txvw9');
        const machineText = machineRelCol?.text || '';
        let linkedMachineId: string | undefined = Array.isArray(machineRelCol?.linked_item_ids) && machineRelCol.linked_item_ids[0]
          ? String(machineRelCol.linked_item_ids[0])
          : undefined;
        if (!linkedMachineId && machineRelCol?.value) {
          try {
            const parsedRel = JSON.parse(machineRelCol.value);
            const firstId = parsedRel?.linkedPulseIds?.[0]?.linkedPulseId;
            if (firstId) linkedMachineId = String(firstId);
          } catch {}
        }
        const rawNote = ficheCols.noteSurDix ? getCol(ficheCols.noteSurDix) : '';
        const parsedNote = rawNote !== '' && !Number.isNaN(Number(rawNote)) ? Number(rawNote) : undefined;
        const rawPieces = ficheCols.piecesChangees ? getLongText(ficheCols.piecesChangees) : '';
        const parsedPieces = parsePiecesChangees(rawPieces, dateStr);
        const photoUrl = it.assets?.[0]?.public_url || it.assets?.[0]?.url || undefined;
        const photoName = it.assets?.[0]?.name || undefined;

        return {
          id: it.id,
          name: it.name,
          machineName: machineText || it.name,
          machineId: linkedMachineId,
          date: dateStr,
          etatGeneral: etat,
          noteSurDix: parsedNote,
          technicienName: ficheCols.technicien ? getCol(ficheCols.technicien) || undefined : undefined,
          pastilleConforme: ficheCols.pastille ? getCol(ficheCols.pastille) || undefined : undefined,
          decisionFinale: ficheCols.decision ? getCol(ficheCols.decision) || undefined : undefined,
          categorieIntervention: getCol('dropdown_mm8ty165') || 'Contrôle simple',
          proprete: getCol('color_mm8thp7f') || 'Propre',
          entretienRegulier: getCol('color_mm8t1swv') || 'Entretenue',
          ficheSurSite: getCol('color_mm8tqegk') || 'Oui',
          tempsPasse: getCol('numeric_mm8tg9cz'),
          anomalies: getCol('long_text_mm8tjqkm'),
          piecesChangees: parsedPieces.length > 0 ? parsedPieces : undefined,
          dateRevisite: getDateVal('date_mm91kevt') || (ficheCols.dateRevisite ? getDateVal(ficheCols.dateRevisite) : undefined),
          besoinRevisite: Boolean(it.column_values?.find((c: any) => c.id === 'boolean_mm919t2y')?.value || (ficheCols.revisite ? it.column_values?.find((c: any) => c.id === ficheCols.revisite)?.value : false)),
          photoUrl,
          photoName,
        };
      })
      .filter((c: RealisedControle) => c.date); // Seulement ceux qui ont une date valide
  } catch (err) {
    console.warn('Erreur lors du chargement des fiches de contrôle:', err);
    return [];
  }
}

/**
 * Upload d'une photo / fichier sur une colonne type 'file' de Monday.com
 * Supporte le mode direct via SDK monday.api ou multipart via /v2/file
 */
export async function uploadFileToMonday(
  itemId: string | number,
  columnId: string,
  file: File
): Promise<boolean> {
  const mutation = `mutation ($file: File!) {
    add_file_to_column(item_id: ${itemId}, column_id: "${columnId}", file: $file) {
      id
      name
      url
    }
  }`;

  // 1. Essai via SDK monday.api
  try {
    const res: any = await (monday as any).api(mutation, {
      variables: { file },
    });
    if (res?.data?.add_file_to_column?.id) {
      return true;
    }
  } catch (sdkErr) {
    console.warn('Tentative monday.api échouée, fallback multipart fetch:', sdkErr);
  }

  // 2. Fallback direct via fetch https://api.monday.com/v2/file
  try {
    let token = '';
    try {
      const sessionRes: any = await (monday as any).get('sessionToken');
      token = sessionRes?.data || '';
    } catch {
      // ignore
    }

    const formData = new FormData();
    formData.append('query', mutation);
    formData.append('variables[file]', file);

    const headers: Record<string, string> = {
      'API-Version': '2024-04',
    };
    if (token) {
      headers['Authorization'] = token;
    }

    const res = await fetch('https://api.monday.com/v2/file', {
      method: 'POST',
      headers,
      body: formData,
    });
    const json = await res.json();
    if (json?.data?.add_file_to_column?.id) {
      return true;
    }
  } catch (fetchErr) {
    console.warn('Erreur fallback fetch /v2/file:', fetchErr);
  }

  return false;
}

// 2b. Mettre à jour la colonne "Pièces changées" sur une fiche de contrôle existante (suppression d'une erreur saisie)
export async function updateFicheControlePiecesChangees(
  controleId: string,
  remainingPieces: PieceChangeeEntry[]
): Promise<{ success: boolean; error?: string }> {
  try {
    const ficheCols = await ensureHubBoardColumns(MAINTENANCE_BOARD_IDS.FICHE_CONTROLE, FICHE_HUB_SPECS);
    if (!ficheCols.piecesChangees) {
      return { success: false, error: 'Colonne Pièces changées introuvable sur Fiche de Contrôle.' };
    }
    const serialized = serializePiecesChangees(remainingPieces);
    const colValues = {
      [ficheCols.piecesChangees]: { text: serialized },
    };
    const mutation = `
      mutation UpdateFichePieces($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
        change_multiple_column_values(
          board_id: $boardId,
          item_id: $itemId,
          column_values: $columnValues
        ) {
          id
        }
      }
    `;
    const res: any = await (monday as any).api(mutation, {
      variables: {
        boardId: MAINTENANCE_BOARD_IDS.FICHE_CONTROLE,
        itemId: controleId,
        columnValues: JSON.stringify(colValues),
      },
    });
    if (res?.errors?.length) {
      return { success: false, error: res.errors[0]?.message || 'Erreur API Monday' };
    }
    return { success: true };
  } catch (err: any) {
    console.error('Erreur mise à jour pièces changées:', err);
    return { success: false, error: err?.message || 'Erreur inconnue' };
  }
}

// 3. Soumettre une Fiche de Contrôle (créer un item dans 5107262948)
export async function submitFicheControle(submission: FicheControleSubmission): Promise<{
  success: boolean;
  id?: string;
  resolvedRepairsCount?: number;
  error?: string;
}> {
  try {
    const formattedDate = submission.date;
    const itemName = `Contrôle - ${submission.machineName} - ${formattedDate}`;

    // Résolution intelligente de l'état général cible
    const etatRaw = (submission.etatGeneral || '').toLowerCase();
    const targetEtat: 'OK' | 'Moyen' | 'Non conforme' =
      etatRaw.includes('rouge') || etatRaw.includes('non') || etatRaw === 'nc' || etatRaw.includes('arret') || etatRaw.includes('arrêt') || etatRaw.includes('panne')
        ? 'Non conforme'
        : etatRaw.includes('orange') || etatRaw.includes('moyen') || etatRaw.includes('usure') || etatRaw.includes('surveill')
        ? 'Moyen'
        : 'OK';

    const ficheCols = await ensureHubBoardColumns(MAINTENANCE_BOARD_IDS.FICHE_CONTROLE, FICHE_HUB_SPECS);
    const ficheEtatLabel = resolveBoardStatusLabel(
      MAINTENANCE_BOARD_IDS.FICHE_CONTROLE,
      'color_mm8tmqfc',
      targetEtat
    );
    const etatLabel = ficheEtatLabel;

    // Préparation des valeurs de colonnes sur Fiche de Contrôle (5107262948)
    const columnValuesObj: Record<string, any> = {
      date_mm8txw52: { date: formattedDate },
      color_mm8tmqfc: { label: ficheEtatLabel },
      // 4 critères d'inspection terrain
      dropdown_mm8ty165: { labels: [submission.categorieIntervention || 'Contrôle simple'] },
      color_mm8thp7f: { label: submission.proprete || 'Propre' },
      color_mm8t1swv: { label: submission.entretienRegulier || 'Entretenue' },
      color_mm8tqegk: { label: submission.ficheSurSite || 'Oui' },
    };

    if (ficheCols.noteSurDix && submission.noteSurDix !== undefined) {
      columnValuesObj[ficheCols.noteSurDix] = submission.noteSurDix;
    }
    if (ficheCols.technicien && submission.technicienName?.trim()) {
      const techColType = hubColumnsTypeByBoardId[MAINTENANCE_BOARD_IDS.FICHE_CONTROLE]?.[ficheCols.technicien];
      const cleanTech = submission.technicienName.trim();
      columnValuesObj[ficheCols.technicien] =
        techColType === 'status' || techColType === 'color' ? { label: cleanTech } : cleanTech;
    }
    if (ficheCols.pastille) {
      columnValuesObj[ficheCols.pastille] = {
        label: submission.pastilleConforme !== false ? 'Conforme' : 'Non conforme',
      };
    }
    if (ficheCols.decision && submission.decisionFinale) {
      const decLabel =
        submission.decisionFinale === 'A voir animatrice'
          ? 'À voir Resp. Secteur'
          : submission.decisionFinale;
      columnValuesObj[ficheCols.decision] = { label: decLabel };
    }
    if (ficheCols.modeReparation && submission.typeReparation) {
      columnValuesObj[ficheCols.modeReparation] = submission.typeReparation;
    }
    if (ficheCols.vetuste) {
      columnValuesObj[ficheCols.vetuste] = submission.machineVetuste ? { checked: 'true' } : null;
    }
    if (ficheCols.revisite) {
      columnValuesObj[ficheCols.revisite] = submission.besoinRevisite ? { checked: 'true' } : null;
    }
    if (ficheCols.dateRevisite && submission.besoinRevisite && submission.dateRevisite) {
      columnValuesObj[ficheCols.dateRevisite] = { date: submission.dateRevisite };
    }
    if (ficheCols.remarqueResp && submission.remarqueAnimatrice?.trim()) {
      columnValuesObj[ficheCols.remarqueResp] = { text: submission.remarqueAnimatrice.trim() };
    }
    const serializedPieces = serializePiecesChangees(submission.piecesChangees);
    if (ficheCols.piecesChangees && serializedPieces) {
      columnValuesObj[ficheCols.piecesChangees] = { text: serializedPieces };
    }

    if (submission.tempsPasseMinutes !== undefined && submission.tempsPasseMinutes > 0) {
      columnValuesObj.numeric_mm8tg9cz = submission.tempsPasseMinutes;
    }

    if (submission.heuresCompteur !== undefined && submission.heuresCompteur > 0) {
      // numeric_mm8v3mw : Heures compteur sur Fiche de Contrôle (5107262948)
      columnValuesObj.numeric_mm8v3mw = submission.heuresCompteur;
    }

    // Récapitulatif des anomalies pour faciliter l'automatisation Monday vers Réparations
    const ncList = Object.entries(submission.pointsEvaluations)
      .filter(([_, st]) => st === 'NC')
      .map(([pt]) => {
        const customAction = submission.ncActions?.[pt]?.trim();
        return customAction
          ? `• NON CONFORME : ${pt}\n  ➜ Action à entreprendre : ${customAction}`
          : `• NON CONFORME : ${pt}`;
      });

    const moyenList = Object.entries(submission.pointsEvaluations)
      .filter(([_, st]) => st === 'Moyen')
      .map(([pt]) => `• À SURVEILLER (Moyen) : ${pt}`);

    // Récapitulatif complet de la fiche pour Monday
    let fullAnomaliesText = '';

    if (submission.technicienName || submission.noteSurDix !== undefined || submission.pastilleConforme !== undefined) {
      fullAnomaliesText += `SYNTHÈSE DU CONTRÔLE TECHNIQUE :\n`;
      fullAnomaliesText += `• Technicien : ${submission.technicienName || 'Christophe'}\n`;
      fullAnomaliesText += `• Pastille Facility : ${submission.pastilleConforme !== false ? 'Conforme' : 'Non conforme / Manquante'}\n`;
      if (submission.noteSurDix !== undefined) {
        fullAnomaliesText += `• Note état général : ${submission.noteSurDix}/10\n`;
      }
      if (submission.decisionFinale) {
        const decisionText =
          submission.decisionFinale === 'A voir animatrice'
            ? 'À voir avec le Responsable de Secteur'
            : submission.decisionFinale;
        fullAnomaliesText += `• Décision à l'issue : ${decisionText}\n`;
      }
      if (submission.machineVetuste) {
        fullAnomaliesText += `• Vétusté : Machine vétuste (demande de renouvellement)\n`;
      }
      if (submission.besoinRevisite && submission.dateRevisite) {
        fullAnomaliesText += `• Revisite programmée le : ${submission.dateRevisite}\n`;
      }
      if (submission.typeReparation) {
        fullAnomaliesText += `• Mode réparation : ${submission.typeReparation === 'Fournisseur' ? 'Intervention fournisseur (machine 500 kg / lourde)' : 'Réparation en interne'}\n`;
      }
      fullAnomaliesText += `\n`;
    }

    if (submission.remarqueAnimatrice?.trim()) {
      fullAnomaliesText += `📢 MESSAGE & ALERTE POUR LE RESPONSABLE DE SECTEUR :\n${submission.remarqueAnimatrice.trim()}\n\n`;
    }

    if (submission.piecesChangees && submission.piecesChangees.length > 0) {
      const piecesLines = submission.piecesChangees
        .filter((p) => p.piece?.trim())
        .map((p) => `• ${p.piece.trim()}${p.date ? ` (changée le ${p.date})` : ''}`);
      if (piecesLines.length > 0) {
        fullAnomaliesText += `🔧 PIÈCES CHANGÉES :\n${piecesLines.join('\n')}\n\n`;
      }
    }

    if (ncList.length > 0) {
      fullAnomaliesText += `ACTIONS CURATIVES À ENTREPRENDRE (POINTS NON CONFORMES) :\n${ncList.join('\n')}\n\n`;
    }
    if (moyenList.length > 0) {
      fullAnomaliesText += `POINTS À SURVEILLER (MOYEN) :\n${moyenList.join('\n')}\n\n`;
    }
    if (submission.anomaliesText?.trim()) {
      fullAnomaliesText += `REMARQUES COMPLÉMENTAIRES :\n${submission.anomaliesText.trim()}`;
    }

    if (fullAnomaliesText.trim()) {
      columnValuesObj.long_text_mm8tjqkm = { text: fullAnomaliesText.trim() };
    }

    // Liaison relationnelle machine vers Liste des machines
    if (submission.machineId) {
      columnValuesObj.board_relation_mm8txvw9 = {
        item_ids: [Number(submission.machineId)],
      };
    }

    // Mapping des points vers les 7 colonnes statuts d'organes de la fiche de contrôle
    // Règle de priorité des statuts : 'NC' > 'Moyen' > 'OK'
    const statusPriority = { NC: 3, Moyen: 2, OK: 1 };
    const organStatuses: Record<string, 'OK' | 'Moyen' | 'NC'> = {};

    const updateOrganStatus = (colKey: string, newStatus: 'OK' | 'Moyen' | 'NC') => {
      const current = organStatuses[colKey];
      if (!current || statusPriority[newStatus] > statusPriority[current]) {
        organStatuses[colKey] = newStatus;
      }
    };

    for (const [pointName, evalStatus] of Object.entries(submission.pointsEvaluations)) {
      const pLower = pointName.toLowerCase();

      // 1. Bavettes / Suceurs
      if (pLower.includes('suceur') || pLower.includes('bavette')) {
        updateOrganStatus('color_mm8tnjtd', evalStatus);
      }
      // 2. État des brosses
      if (pLower.includes('brosse') || pLower.includes('plateau')) {
        updateOrganStatus('color_mm8t6n09', evalStatus);
      }
      // 3. Filtres et cuves
      if (pLower.includes('filtre') || pLower.includes('cuve') || pLower.includes('aspiration') || pLower.includes('turbine')) {
        updateOrganStatus('color_mm8tkhav', evalStatus);
      }
      // 4. État des batteries / câbles
      if (pLower.includes('batterie') || pLower.includes('câble') || pLower.includes('cable') || pLower.includes('chargeur')) {
        updateOrganStatus('color_mm8tbmpe', evalStatus);
      }
      // 5. Roues & Roulettes (NEW)
      if (pLower.includes('roue') || pLower.includes('roulette') || pLower.includes('chariot')) {
        updateOrganStatus('color_mm8vmnff', evalStatus);
      }
      // 6. Flexibles, Lances & Buses (NEW)
      if (pLower.includes('flexible') || pLower.includes('lance') || pLower.includes('buse') || pLower.includes('tube') || pLower.includes('raccord')) {
        updateOrganStatus('color_mm8v31da', evalStatus);
      }
      // 7. Commandes & Mécanique (NEW)
      if (
        pLower.includes('commande') ||
        pLower.includes('timon') ||
        pLower.includes('poignée') ||
        pLower.includes('poignee') ||
        pLower.includes('moteur') ||
        pLower.includes('electrovanne') ||
        pLower.includes('électrovanne') ||
        pLower.includes('pompe') ||
        pLower.includes('réservoir') ||
        pLower.includes('reservoir') ||
        pLower.includes('huile') ||
        pLower.includes('mécanique') ||
        pLower.includes('mecanique')
      ) {
        updateOrganStatus('color_mm8vkxty', evalStatus);
      }
    }

    // Injecter les statuts finaux calculés dans columnValuesObj
    for (const [colId, st] of Object.entries(organStatuses)) {
      columnValuesObj[colId] = { label: st };
    }

    const mutation = `
      mutation CreateFiche($boardId: ID!, $itemName: String!, $columnValues: JSON!) {
        create_item(board_id: $boardId, item_name: $itemName, column_values: $columnValues, create_labels_if_missing: true) {
          id
        }
      }
    `;

    const res: any = await (monday as any).api(mutation, {
      variables: {
        boardId: MAINTENANCE_BOARD_IDS.FICHE_CONTROLE,
        itemName,
        columnValues: JSON.stringify(columnValuesObj),
      },
    });

    if (res?.data?.create_item?.id) {
      const createdId = res.data.create_item.id;

      // Upload optionnel de la photo anomalie sur la fiche de contrôle (file_mm951jqy)
      if (submission.photoFile) {
        try {
          await uploadFileToMonday(createdId, 'file_mm951jqy', submission.photoFile);
        } catch (photoErr) {
          console.warn('Erreur upload photo sur fiche de contrôle:', photoErr);
        }
      }

      // Créer les sous-éléments détaillés des points contrôlés sur la Fiche de Contrôle (évite 100 colonnes sur le tableau parent)
      try {
        await createFicheControlSubitems(String(createdId), submission);
      } catch (subErr) {
        console.warn('Erreur création sous-éléments points contrôlés:', subErr);
      }

      // Mettre à jour les colonnes récapitulatives de la machine dans Liste des machines (5106585240)
      if (submission.machineId) {
        try {
          const machineCols = await ensureHubBoardColumns(MAINTENANCE_BOARD_IDS.LISTE_MACHINES, MACHINE_HUB_SPECS);
          const machineUpdates: Record<string, any> = {};

          if (submission.heuresCompteur !== undefined && submission.heuresCompteur > 0) {
            machineUpdates.numeric_mm8v97ja = submission.heuresCompteur; // Heures compteur (dernier relevé)
          }
          if (machineCols.derniereNote && submission.noteSurDix !== undefined) {
            machineUpdates[machineCols.derniereNote] = submission.noteSurDix;
          }
          if (machineCols.dernierEtat) {
            const machineEtatLabel = resolveBoardStatusLabel(
              MAINTENANCE_BOARD_IDS.LISTE_MACHINES,
              machineCols.dernierEtat,
              targetEtat
            );
            machineUpdates[machineCols.dernierEtat] = { label: machineEtatLabel };
          }
          if (machineCols.dateDernierControle && formattedDate) {
            machineUpdates[machineCols.dateDernierControle] = { date: formattedDate };
          }
          if (machineCols.pastille) {
            machineUpdates[machineCols.pastille] = {
              label: submission.pastilleConforme !== false ? 'Conforme' : 'Non conforme',
            };
          }
          if (machineCols.vetuste) {
            machineUpdates[machineCols.vetuste] = submission.machineVetuste ? { checked: 'true' } : null;
          }
          if (machineCols.prochaineRevisite && submission.besoinRevisite && submission.dateRevisite) {
            machineUpdates[machineCols.prochaineRevisite] = { date: submission.dateRevisite };
          }
          if (machineCols.remarqueResp && submission.remarqueAnimatrice?.trim()) {
            machineUpdates[machineCols.remarqueResp] = { text: submission.remarqueAnimatrice.trim() };
          }

          if (Object.keys(machineUpdates).length > 0) {
            await (monday as any).api(
              `mutation UpdateMachineSummary($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
                change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $columnValues, create_labels_if_missing: true) {
                  id
                }
              }`,
              {
                variables: {
                  boardId: MAINTENANCE_BOARD_IDS.LISTE_MACHINES,
                  itemId: submission.machineId,
                  columnValues: JSON.stringify(machineUpdates),
                },
              }
            );
          }
        } catch (machineSyncErr) {
          console.warn('Erreur mise à jour synthèse machine sur Liste des machines:', machineSyncErr);
        }
      }

      // =========================================================================
      // GESTION DU CYCLE DE VIE DES RÉPARATIONS CURATIVES (TABLEAU 4 - 5106693291)
      // =========================================================================
      const ncEntries = Object.entries(submission.pointsEvaluations).filter(([_, st]) => st === 'NC');
      let resolvedRepairsCount = 0;

      const isNonConforme =
        ncEntries.length > 0 ||
        submission.decisionFinale === 'Non conforme' ||
        targetEtat === 'Non conforme' ||
        (submission.etatGeneral && (submission.etatGeneral.toLowerCase().includes('rouge') || submission.etatGeneral.toLowerCase().includes('non')));

      if (isNonConforme && submission.machineId) {
        try {
          const repairExtraCols = await ensureHubBoardColumns(MAINTENANCE_BOARD_IDS.REPARATION_MACHINES, REPAIR_HUB_SPECS);
          const repairItemName = `Réparation Curative - ${submission.machineName} - ${formattedDate}`;
          const repairDescriptionText = ncEntries.length > 0
            ? ncEntries
                .map(([pt]) => {
                  const customAction = submission.ncActions?.[pt]?.trim();
                  return customAction ? `☐ ${pt} : ${customAction}` : `☐ ${pt} (Non conforme)`;
                })
                .join('\n')
            : [
                `☐ Contrôle technique non conforme (Résultat: ${submission.etatGeneral || 'Rouge'})`,
                submission.decisionFinale ? `☐ Décision: ${submission.decisionFinale}` : '',
                submission.typeReparation ? `☐ Mode de réparation: ${submission.typeReparation === 'Fournisseur' ? 'Fournisseur agréé' : 'Interne'}` : '',
                moyenList.length > 0 ? `\nPoints à surveiller :\n${moyenList.join('\n')}` : '',
                submission.anomaliesText?.trim() ? `\nRemarques : ${submission.anomaliesText.trim()}` : '',
              ].filter(Boolean).join('\n');

          const allRepairs = await fetchRepairTickets();
          const existingOpenTicket = allRepairs.find((t) => {
            if (String(t.machineId || '') !== String(submission.machineId)) return false;
            const stNorm = normalizeLabelMatch(t.status);
            const grpNorm = normalizeLabelMatch(t.groupTitle || '');
            return !stNorm.includes('repare') && !grpNorm.includes('repare');
          });

          if (existingOpenTicket) {
            // Un ticket curatif est déjà ouvert : actualiser la checklist et la date sans créer de doublon
            const repairColValues: Record<string, any> = {
              date_mm8g4vq6: { date: formattedDate },
              color_mm8vp2nd: { label: 'À traiter' },
              text_mm8vhwst: repairDescriptionText,
            };
            await (monday as any).api(
              `mutation UpdateExistingRepair($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
                change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $columnValues, create_labels_if_missing: true) {
                  id
                }
              }`,
              {
                variables: {
                  boardId: MAINTENANCE_BOARD_IDS.REPARATION_MACHINES,
                  itemId: existingOpenTicket.id,
                  columnValues: JSON.stringify(repairColValues),
                },
              }
            );
            await syncMachineRepairLifecycleStatus(submission.machineId, 'En réparation');
            if (submission.photoFile) {
              try {
                await uploadFileToMonday(existingOpenTicket.id, 'file_mm95gtnd', submission.photoFile);
              } catch (photoErr) {
                console.warn('Erreur upload photo ticket existant:', photoErr);
              }
            }
          } else {
            // Aucun ticket ouvert : création normale du ticket curatif
            const repairColValues: Record<string, any> = {
              board_relation_mm8gc4mh: { item_ids: [Number(submission.machineId)] },
              color_mm8gs7c7: { label: 'Curative' },
              date_mm8g4vq6: { date: formattedDate },
              color_mm8vp2nd: { label: 'À traiter' },
              text_mm8vhwst: repairDescriptionText,
            };

            if (repairExtraCols.fournisseur) {
              repairColValues[repairExtraCols.fournisseur] =
                submission.typeReparation === 'Fournisseur' ? 'Fournisseur agréé' : `Interne (${submission.technicienName || 'Christophe'})`;
            }
            if (repairExtraCols.site && submission.machineSite?.trim()) {
              repairColValues[repairExtraCols.site] = submission.machineSite.trim();
            }
            if (repairExtraCols.noteControle && submission.noteSurDix !== undefined) {
              repairColValues[repairExtraCols.noteControle] = submission.noteSurDix;
            }

            const repairMeta = await fetchRepairBoardMeta();
            const repairMutation = repairMeta.inRepairGroupId
              ? `
                mutation CreateRepairWithGroup($boardId: ID!, $groupId: String, $itemName: String!, $columnValues: JSON!) {
                  create_item(board_id: $boardId, group_id: $groupId, item_name: $itemName, column_values: $columnValues, create_labels_if_missing: true) {
                    id
                  }
                }
              `
              : `
                mutation CreateRepair($boardId: ID!, $itemName: String!, $columnValues: JSON!) {
                  create_item(board_id: $boardId, item_name: $itemName, column_values: $columnValues, create_labels_if_missing: true) {
                    id
                  }
                }
              `;

            const repairVars: Record<string, any> = {
              boardId: MAINTENANCE_BOARD_IDS.REPARATION_MACHINES,
              itemName: repairItemName,
              columnValues: JSON.stringify(repairColValues),
            };
            if (repairMeta.inRepairGroupId) {
              repairVars.groupId = repairMeta.inRepairGroupId;
            }

            const repairRes: any = await (monday as any).api(repairMutation, {
              variables: repairVars,
            });

            // Post d'un compte-rendu formaté dans la bulle d'activité Monday de l'item de réparation
            if (repairRes?.data?.create_item?.id) {
              await syncMachineRepairLifecycleStatus(submission.machineId, 'En réparation');
              const repairItemId = repairRes.data.create_item.id;
              if (submission.photoFile) {
                try {
                  await uploadFileToMonday(repairItemId, 'file_mm95gtnd', submission.photoFile);
                } catch (photoErr) {
                  console.warn('Erreur upload photo nouveau ticket réparation:', photoErr);
                }
              }
              const updateHtml = `🔧 <b>Intervention curative générée automatiquement suite au contrôle technique du ${formattedDate}</b><br><br>` +
                `<b>Technicien :</b> ${submission.technicienName || 'Christophe'}<br>` +
                `<b>Machine :</b> ${submission.machineName} (${submission.machineType})<br>` +
                `<b>État général :</b> ${etatLabel} ${submission.noteSurDix !== undefined ? `(${submission.noteSurDix}/10)` : ''}<br>` +
                `<b>Catégorie d'intervention :</b> ${submission.categorieIntervention || 'Contrôle simple'}<br>` +
                `<b>Mode de réparation :</b> ${submission.typeReparation === 'Fournisseur' ? '🏭 Fournisseur agréé (machine 500 kg / lourde)' : '🔧 En interne par l\'équipe'}<br>` +
                `<b>Propreté :</b> ${submission.proprete || 'Propre'} | <b>Entretien :</b> ${submission.entretienRegulier || 'Entretenue'} | <b>Fiche site :</b> ${submission.ficheSurSite || 'Oui'}<br><br>` +
                (submission.remarqueAnimatrice?.trim() ? `<div style="background:#FFF8EC;border-left:4px solid #F7AC37;padding:8px 12px;margin:8px 0;">📢 <b>Alerte / Remarque pour le Responsable de Secteur :</b><br>${submission.remarqueAnimatrice.trim()}</div><br>` : '') +
                `<b>Points & anomalies détectés :</b><br>` +
                (ncEntries.length > 0
                  ? ncEntries
                      .map(([pt]) => {
                        const act = submission.ncActions?.[pt]?.trim() || 'À diagnostiquer et réparer';
                        return `• <b>${pt}</b> : <span style="color:#e2445c;font-weight:bold;">NC</span> ➔ <i>${act}</i>`;
                      })
                      .join('<br>')
                  : `• <b>Décision du contrôle technique :</b> <span style="color:#e2445c;font-weight:bold;">Non conforme / À réparer</span><br>` +
                    (moyenList.length > 0 ? `<br><b>Points à surveiller relevés :</b><br>${moyenList.join('<br>')}` : '')
                ) +
                (submission.anomaliesText?.trim() ? `<br><br><b>Remarques complémentaires :</b><br>${submission.anomaliesText.trim()}` : '');

              await (monday as any).api(`
                mutation PostUpdate($itemId: ID!, $body: String!) {
                  create_update(item_id: $itemId, body: $body) {
                    id
                  }
                }
              `, {
                variables: {
                  itemId: repairItemId,
                  body: updateHtml,
                },
              });
            }
          }
        } catch (repairErr) {
          console.warn('Erreur lors de la gestion de la réparation curative:', repairErr);
        }
      } else if (submission.machineId && !isNonConforme) {
        // =========================================================================
        // MACHINE CONFORME / RÉPARÉE (0 point non conforme)
        // Clôture automatique de tous les tickets curatifs ouverts pour cette machine
        // et remise immédiate de la machine "En service" sur Liste des machines
        // =========================================================================
        try {
          const resRes = await resolveRepairTicketsForMachine(submission.machineId, {
            formattedDate,
            machineName: submission.machineName,
            machineSite: submission.machineSite,
            targetTicketId: submission.targetTicketId,
            technicienName: submission.technicienName,
            noteSurDix: submission.noteSurDix,
          });
          resolvedRepairsCount = resRes.resolvedCount;
        } catch (resErr) {
          console.warn('Erreur clôture automatique des réparations:', resErr);
        }
      }

      // =========================================================================
      // COMMUNICATION AUTOMATIQUE VERS LE RESPONSABLE DE SECTEUR (FICHE + MACHINE + ALERTE 5044808167)
      // =========================================================================
      if (submission.remarqueAnimatrice?.trim() || submission.decisionFinale === 'A voir animatrice') {
        try {
          const alertText =
            submission.remarqueAnimatrice?.trim() ||
            `Décision contrôle : ${submission.decisionFinale || 'À voir avec le Responsable de Secteur'}`;
          await sendMaintenanceAlert({
            recipientPerson: submission.targetAnimatrice?.trim() || 'Natacha THOMAS',
            machineName: submission.machineName,
            siteName: submission.machineSite,
            message: alertText,
            senderName: submission.technicienName || 'Christophe',
          });
        } catch (alertErr) {
          console.warn('Erreur envoi alerte vers Communication animatrices:', alertErr);
        }
      }
      if (
        submission.machineId &&
        (submission.remarqueAnimatrice?.trim() ||
          submission.decisionFinale === 'A voir animatrice' ||
          submission.machineVetuste ||
          submission.besoinRevisite)
      ) {
        try {
          const decisionLabel =
            submission.decisionFinale === 'A voir animatrice'
              ? 'À voir avec le Responsable de Secteur'
              : submission.decisionFinale;
          const animUpdateHtml =
            `📢 <b>Compte-rendu Contrôle Technique (${formattedDate}) — ${submission.technicienName || 'Christophe'}</b><br><br>` +
            `<b>Note état général :</b> ${submission.noteSurDix ?? 8}/10 (${etatLabel})<br>` +
            `<b>Pastille Facility :</b> ${submission.pastilleConforme !== false ? '✅ Conforme' : '⚠️ Non conforme / Manquante'}<br>` +
            (decisionLabel ? `<b>Décision :</b> ${decisionLabel}<br>` : '') +
            (submission.machineVetuste ? `<b>⚠️ Vétusté :</b> Machine jugée trop vieille / vétuste (renouvellement recommandé)<br>` : '') +
            (submission.besoinRevisite && submission.dateRevisite ? `<b>🔄 Revisite programmée le :</b> ${submission.dateRevisite}<br>` : '') +
            (submission.remarqueAnimatrice?.trim()
              ? `<br><div style="background:#FFF8EC;border-left:4px solid #F7AC37;padding:8px 12px;"><b>💬 Message pour le Responsable de Secteur :</b><br>${submission.remarqueAnimatrice.trim()}</div>`
              : '');

          await (monday as any).api(`
            mutation PostMachineAnimUpdate($itemId: ID!, $body: String!) {
              create_update(item_id: $itemId, body: $body) {
                id
              }
            }
          `, {
            variables: {
              itemId: submission.machineId,
              body: animUpdateHtml,
            },
          });
        } catch (animErr) {
          console.warn('Erreur post remarque animatrice sur machine:', animErr);
        }
      }

      return { success: true, id: createdId, resolvedRepairsCount };
    }
    return { success: false, error: res?.errors?.[0]?.message || 'Erreur inconnue lors de la création.' };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erreur réseau lors de la soumission.' };
  }
}

// 4. Mettre à jour une case à cocher d'un mois sur la Liste des machines (5106585240)
export async function toggleMachineMonth(
  machineId: string,
  monthNumber: number,
  isChecked: boolean
): Promise<{ success: boolean; error?: string }> {
  const colMeta = MONTH_COLUMN_IDS[monthNumber];
  if (!colMeta) return { success: false, error: 'Mois invalide' };

  const mutation = `
    mutation UpdateMonth($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
      change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $columnValues) {
        id
      }
    }
  `;

  try {
    const res: any = await (monday as any).api(mutation, {
      variables: {
        boardId: MAINTENANCE_BOARD_IDS.LISTE_MACHINES,
        itemId: machineId,
        columnValues: JSON.stringify({
          [colMeta.id]: isChecked ? { checked: 'true' } : null,
        }),
      },
    });
    if (res?.data?.change_multiple_column_values?.id) {
      return { success: true };
    }
    return { success: false, error: res?.errors?.[0]?.message || 'Erreur Monday' };
  } catch (err: any) {
    console.error('Erreur mise à jour mois machine:', err);
    return { success: false, error: err?.message || 'Erreur réseau' };
  }
}

// 5. Cocher ou décocher l'ensemble des 12 mois en 1 seule opération
export async function setMachineAllMonths(
  machineId: string,
  checkAll: boolean
): Promise<{ success: boolean; error?: string }> {
  const colValuesObj: Record<string, any> = {};
  for (let m = 1; m <= 12; m++) {
    const colId = MONTH_COLUMN_IDS[m].id;
    colValuesObj[colId] = checkAll ? { checked: 'true' } : null;
  }

  const mutation = `
    mutation UpdateAllMonths($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
      change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $columnValues) {
        id
      }
    }
  `;

  try {
    const res: any = await (monday as any).api(mutation, {
      variables: {
        boardId: MAINTENANCE_BOARD_IDS.LISTE_MACHINES,
        itemId: machineId,
        columnValues: JSON.stringify(colValuesObj),
      },
    });
    if (res?.data?.change_multiple_column_values?.id) {
      return { success: true };
    }
    return { success: false, error: res?.errors?.[0]?.message || 'Erreur Monday' };
  } catch (err: any) {
    console.error('Erreur mise à jour tous les mois:', err);
    return { success: false, error: err?.message || 'Erreur réseau' };
  }
}

// 6. Mettre à jour la case "Maintenance Préventive" ou la Fréquence
export async function updateMachinePreventiveSettings(
  machineId: string,
  settings: { maintenancePreventive?: boolean; frequence?: string }
): Promise<{ success: boolean; error?: string }> {
  const colValuesObj: Record<string, any> = {};

  if (settings.maintenancePreventive !== undefined) {
    colValuesObj.boolean_mm8tv8zy = settings.maintenancePreventive ? { checked: 'true' } : null;
  }
  if (settings.frequence) {
    colValuesObj.color_mm8t3v6z = { label: settings.frequence };
  }

  const mutation = `
    mutation UpdatePreventive($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
      change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $columnValues) {
        id
      }
    }
  `;

  try {
    const res: any = await (monday as any).api(mutation, {
      variables: {
        boardId: MAINTENANCE_BOARD_IDS.LISTE_MACHINES,
        itemId: machineId,
        columnValues: JSON.stringify(colValuesObj),
      },
    });
    if (res?.data?.change_multiple_column_values?.id) {
      return { success: true };
    }
    return { success: false, error: res?.errors?.[0]?.message || 'Erreur Monday' };
  } catch (err: any) {
    console.error('Erreur mise à jour paramètres préventifs:', err);
    return { success: false, error: err?.message || 'Erreur réseau' };
  }
}

// 6b. Mettre à jour le statut d'une machine sur Liste des machines (5106585240)
export async function updateMachineStatus(
  machineId: string,
  newStatus: string
): Promise<{ success: boolean; error?: string }> {
  const mutation = `
    mutation UpdateMachineStatus($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
      change_multiple_column_values(
        board_id: $boardId,
        item_id: $itemId,
        column_values: $columnValues,
        create_labels_if_missing: true
      ) {
        id
      }
    }
  `;

  try {
    const res: any = await (monday as any).api(mutation, {
      variables: {
        boardId: MAINTENANCE_BOARD_IDS.LISTE_MACHINES,
        itemId: machineId,
        columnValues: JSON.stringify({
          color_mm8dremb: { label: newStatus },
        }),
      },
    });
    if (res?.data?.change_multiple_column_values?.id) {
      // Synchronise automatiquement le groupe Monday avec le statut :
      // - "Sortie" ➔ groupe "Machines sortie" (group_mm91aq02)
      // - "En service" / "En réparation" / "À vérifier" ➔ groupe actif "Liste des machines en cours d'utilisation" (topics)
      const isSortie = newStatus.toLowerCase().includes('sortie');
      const targetGroupId = isSortie ? 'group_mm91aq02' : 'topics';
      try {
        await (monday as any).api(
          `mutation MoveMachineGroup($itemId: ID!, $groupId: String!) {
            move_item_to_group(item_id: $itemId, group_id: $groupId) {
              id
            }
          }`,
          {
            variables: {
              itemId: machineId,
              groupId: targetGroupId,
            },
          }
        );
      } catch (moveErr) {
        console.warn('Erreur déplacement de groupe machine:', moveErr);
      }
      clearErpApiCache();
      return { success: true };
    }
    return { success: false, error: formatMondayError(res) };
  } catch (err: any) {
    console.error('Erreur mise à jour statut machine:', err);
    return { success: false, error: err?.message || 'Erreur réseau' };
  }
}

// 6c. Synchronisation automatique du statut machine ("En réparation" <-> "En service") selon les tickets curatifs
async function syncMachineRepairLifecycleStatus(
  machineId: string | undefined,
  desiredStatus: 'En réparation' | 'En service',
  excludeTicketId?: string
): Promise<void> {
  if (!machineId || !/^\d+$/.test(String(machineId).trim())) return;
  try {
    const machineQuery = `
      query GetMachineStatus($ids: [ID!]) {
        items(ids: $ids) {
          id
          column_values(ids: ["color_mm8dremb"]) {
            id
            text
          }
        }
      }
    `;
    const mRes: any = await (monday as any).api(machineQuery, { variables: { ids: [machineId] } });
    const currentStatus = (mRes?.data?.items?.[0]?.column_values?.[0]?.text || '').toLowerCase();
    // Ne jamais modifier une machine explicitement "Sortie" ou "Hors service"
    if (currentStatus.includes('sortie') || currentStatus.includes('hors')) {
      return;
    }

    if (desiredStatus === 'En service') {
      const tickets = await fetchRepairTickets();
      const stillHasOpenTicket = tickets.some((t) => {
        if (excludeTicketId && String(t.id) === String(excludeTicketId)) return false;
        if (String(t.machineId || '') !== String(machineId)) return false;
        const stNorm = normalizeLabelMatch(t.status);
        const grpNorm = normalizeLabelMatch(t.groupTitle || '');
        const isClosed = stNorm.includes('repare') || grpNorm.includes('repare');
        return !isClosed;
      });
      if (stillHasOpenTicket) return;
    }

    await updateMachineStatus(machineId, desiredStatus);
  } catch (err) {
    console.warn('Erreur synchronisation statut machine depuis réparation:', err);
  }
}

// 7. Structure & Récupération des tickets de réparation curatives (Tableau 4 - 5106693291)
export interface RepairChecklistItem {
  id: string;
  label: string;
  action?: string;
  checked: boolean;
}

export interface RepairTicket {
  id: string;
  name: string;
  machineName: string;
  machineId?: string;
  groupId?: string;
  groupTitle?: string;
  date: string;
  updatedAt?: string;
  repairedDate?: string;
  type: string;
  status: string; // 'À traiter' | 'En attente de devis' | 'En cours de réparation' | 'Réparée'
  description: string;
  cost?: number;
  checklist?: RepairChecklistItem[];
  fournisseur?: string;
  numeroBon?: string;
  site?: string;
  underWarranty?: boolean;
  photoUrl?: string;
  photoName?: string;
}

export function parseRepairChecklist(desc: string): RepairChecklistItem[] {
  if (!desc) return [];
  const items: RepairChecklistItem[] = [];
  const lines = desc.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    // Ignorer les tags techniques
    if (/^\[(Co[ûu]t|R[ée]par[ée]e\s+le)/i.test(line)) continue;

    let checked: boolean | null = null;
    let body = '';
    if (line.startsWith('☑') || line.startsWith('✅') || /^\[x\]/i.test(line)) {
      checked = true;
      body = line.replace(/^(☑|✅|\[x\])\s*/i, '').trim();
    } else if (line.startsWith('☐') || /^\[ \]/i.test(line)) {
      checked = false;
      body = line.replace(/^(☐|\[ \])\s*/i, '').trim();
    } else if (line.startsWith('•') || line.startsWith('- ')) {
      checked = false;
      body = line.replace(/^(•|-)\s*/, '').trim();
    }

    if (checked !== null && body) {
      // Ne pas transformer l'entête synthétique en tâche s'il contient ' · ' fournisseur sans ':' et que c'est une ligne courte d'en-tête
      const cleanBody = body.replace(/\s*\(Non conforme\)$/i, '').trim();
      const colonIdx = cleanBody.indexOf(':');
      if (colonIdx > 0 && colonIdx < cleanBody.length - 1) {
        const lbl = cleanBody.slice(0, colonIdx).trim();
        const act = cleanBody.slice(colonIdx + 1).trim();
        items.push({ id: `chk-${i}`, label: lbl, action: act, checked });
      } else {
        items.push({ id: `chk-${i}`, label: cleanBody, checked });
      }
    }
  }
  return items;
}

export function extractCostFromRepairData(
  desc: string,
  colValues: any[],
  boardColumns: Array<{ id: string; title: string; type: string }>
): number | undefined {
  // 1. Recherche prioritaire sur la colonne officielle Monday Montant / Coût / Prix (ex: numeric_mm8g9d6m)
  for (const colMeta of boardColumns) {
    const tNorm = normalizeColMatch(colMeta.title || '');
    if (
      colMeta.id === 'numeric_mm8g9d6m' ||
      tNorm.includes('cout') ||
      tNorm.includes('montant') ||
      tNorm.includes('prix') ||
      tNorm.includes('facture') ||
      tNorm.includes('tarif')
    ) {
      const valObj = colValues?.find((c: any) => c.id === colMeta.id);
      if (valObj?.text) {
        const numStr = String(valObj.text).replace(/[^\d.,-]/g, '').replace(',', '.');
        const v = Number(numStr);
        if (numStr && !Number.isNaN(v)) return v;
      }
    }
  }

  // 2. Tag explicite [Coût: 123.45 €] dans la description (fallback)
  const tagMatch = (desc || '').match(/\[Co[ûu]t\s*:\s*([\d\s.,]+)\s*€?\]/i);
  if (tagMatch) {
    const v = Number(tagMatch[1].replace(/\s+/g, '').replace(',', '.'));
    if (!Number.isNaN(v)) return v;
  }

  // 3. Mention libre dans description ex: "Montant : 250 € HT"
  const freeMatch = (desc || '').match(/(?:co[ûu]t|montant|facture|total\s*ht)\s*[:\-]?\s*([\d\s.,]+)\s*€/i);
  if (freeMatch) {
    const v = Number(freeMatch[1].replace(/\s+/g, '').replace(',', '.'));
    if (!Number.isNaN(v)) return v;
  }

  return undefined;
}

export function extractRepairedDate(desc: string, status: string, groupTitle: string | undefined, updatedAt?: string): string | undefined {
  const tagMatch = (desc || '').match(/\[R[ée]par[ée]e\s+le\s+(\d{4}-\d{2}-\d{2})\]/i);
  if (tagMatch) return tagMatch[1];

  const isRepaired =
    normalizeLabelMatch(status).includes('repare') ||
    normalizeLabelMatch(groupTitle || '').includes('repare');
  if (isRepaired && updatedAt) {
    return updatedAt.slice(0, 10);
  }
  return undefined;
}

export async function fetchRepairTickets(): Promise<RepairTicket[]> {
  const query = `
    query GetRepairs($boardId: [ID!]) {
      boards(ids: $boardId) {
        columns {
          id
          title
          type
        }
        items_page(limit: 500) {
          items {
            id
            name
            updated_at
            assets {
              id
              name
              public_url
              url
            }
            group {
              id
              title
            }
            column_values {
              id
              text
              value
              ... on BoardRelationValue {
                linked_item_ids
              }
            }
          }
        }
      }
    }
  `;

  try {
    const res: any = await (monday as any).api(query, {
      variables: { boardId: [MAINTENANCE_BOARD_IDS.REPARATION_MACHINES] },
    });

    const boardColumns: Array<{ id: string; title: string; type: string }> =
      res?.data?.boards?.[0]?.columns || [];
    const items = res?.data?.boards?.[0]?.items_page?.items || [];

    const findColTextByTitle = (colValues: any[], matchAny: string[]) => {
      for (const cMeta of boardColumns) {
        const norm = normalizeColMatch(cMeta.title || '');
        if (matchAny.some((m) => norm.includes(m))) {
          const val = colValues?.find((cv: any) => cv.id === cMeta.id)?.text || '';
          if (val) return val;
        }
      }
      return '';
    };

    return items.map((it: any) => {
      const colValues = it.column_values || [];
      const getCol = (id: string) => colValues.find((c: any) => c.id === id)?.text || '';
      const getDateVal = (id: string) => {
        const col = colValues.find((c: any) => c.id === id);
        if (col?.value) {
          try {
            const parsed = JSON.parse(col.value);
            if (parsed?.date) return parsed.date;
          } catch {}
        }
        return col?.text || '';
      };

      const dateStr = getDateVal('date_mm8g4vq6');
      const machineRelCol = colValues.find((c: any) => c.id === 'board_relation_mm8gc4mh');
      const machineRel = machineRelCol?.text || '';
      let linkedMachineIds: string[] = Array.isArray(machineRelCol?.linked_item_ids)
        ? machineRelCol.linked_item_ids.map(String)
        : [];
      if (linkedMachineIds.length === 0 && machineRelCol?.value) {
        try {
          const parsedRel = JSON.parse(machineRelCol.value);
          if (Array.isArray(parsedRel?.linkedPulseIds)) {
            linkedMachineIds = parsedRel.linkedPulseIds.map((p: any) => String(p?.linkedPulseId || '')).filter(Boolean);
          }
        } catch {}
      }
      const statusRaw = getCol('color_mm8vp2nd');
      const feuilleOrigine = findColTextByTitle(colValues, ["feuille d'origine", 'feuille origine', 'origine']);
      const anneeColText = findColTextByTitle(colValues, ['année', 'annee']);
      const currentYear = new Date().getFullYear();

      // Année déduite de la date, de la colonne Année, ou du nom de la feuille (ex: "Réparations 2023", "Dédé 2023")
      const yearFromDate = Number((dateStr || '').slice(0, 4));
      const yearFromCol = Number((anneeColText || '').trim());
      const yearMatch = (feuilleOrigine || '').match(/\b(20\d\d)\b/);
      const yearFromFeuille = yearMatch ? Number(yearMatch[1]) : NaN;

      const ticketYear = !isNaN(yearFromDate) && yearFromDate > 2000
        ? yearFromDate
        : (!isNaN(yearFromCol) && yearFromCol > 2000 ? yearFromCol : yearFromFeuille);

      const isPastYear = !isNaN(ticketYear) && ticketYear > 2000 && ticketYear < currentYear;
      const isPastExcelArchive =
        /archive|feuille|2023|2024|d[ée]d[ée]/i.test(feuilleOrigine) ||
        isPastYear;

      // Si le statut est vide ou resté "À traiter" sur une ancienne ligne d'archive (années antérieures ou feuille passée) : classée d'office en "Réparée"
      let statusStr = statusRaw;
      if (!statusStr || statusStr === 'À traiter') {
        if (isPastExcelArchive) {
          statusStr = 'Réparée';
        } else if (!statusStr) {
          statusStr = 'À traiter';
        }
      }

      const desc = getCol('text_mm8vhwst');
      const updatedAt = it.updated_at ? String(it.updated_at) : undefined;
      const repairedDate =
        extractRepairedDate(desc, statusStr, it.group?.title, updatedAt) ||
        (isPastExcelArchive ? (dateStr || (ticketYear ? `${ticketYear}-01-01` : undefined)) : undefined);
      const cost = extractCostFromRepairData(desc, colValues, boardColumns);
      const checklist = parseRepairChecklist(desc);
      const fournisseur = findColTextByTitle(colValues, ['fournisseur', 'prestataire']);
      const numeroBon = findColTextByTitle(colValues, ['numero bon', 'n bon', 'ordre de service']);
      const site = findColTextByTitle(colValues, ['site']);
      const warrantyText = findColTextByTitle(colValues, ['garantie']);
      const underWarranty =
        warrantyText === 'v' ||
        warrantyText.toLowerCase().includes('oui') ||
        warrantyText.toLowerCase().includes('true') ||
        desc.toLowerCase().includes('sous garantie');

      const photoUrl = it.assets?.[0]?.public_url || it.assets?.[0]?.url || undefined;
      const photoName = it.assets?.[0]?.name || undefined;

      return {
        id: it.id,
        name: it.name,
        machineName: machineRel || it.name,
        machineId: linkedMachineIds[0],
        groupId: it.group?.id,
        groupTitle: it.group?.title,
        date: dateStr,
        updatedAt,
        repairedDate,
        type: getCol('color_mm8gs7c7') || 'Curative',
        status: statusStr,
        description: desc,
        cost,
        checklist,
        fournisseur: fournisseur || undefined,
        numeroBon: numeroBon || undefined,
        site: site || undefined,
        underWarranty,
        photoUrl,
        photoName,
      };
    });
  } catch (err) {
    console.warn('Erreur lors du chargement des réparations:', err);
    return [];
  }
}

export function isChristineInvoiceTicket(t: RepairTicket): boolean {
  return (
    String(t.name || '').startsWith('Facture Réparation') ||
    String(t.description || '').includes('Facture réparation déposée')
  );
}

export async function assignMachineToRepairTicket(
  ticketId: string,
  machineId: string,
  machineName: string
): Promise<boolean> {
  const boardId = MAINTENANCE_BOARD_IDS.REPARATION_MACHINES;
  const colVals = JSON.stringify({
    board_relation_mm8gc4mh: { item_ids: [Number(machineId)] },
  });

  const mutation = `
    mutation AssignMachine($boardId: ID!, $itemId: ID!, $colVals: JSON!) {
      change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $colVals) {
        id
      }
    }
  `;

  try {
    await (monday as any).api(mutation, {
      variables: { boardId, itemId: ticketId, colVals },
    });

    try {
      await (monday as any).api(
        `mutation AddAssignUpdate($itemId: ID!, $body: String!) { create_update(item_id: $itemId, body: $body) { id } }`,
        {
          variables: {
            itemId: ticketId,
            body: `✅ Facture déposée par Christine affectée à la machine « ${machineName} » depuis le Hub Parc Matériel (Christophe).`,
          },
        }
      );
    } catch {}

    return true;
  } catch (err) {
    console.error('Erreur affectation machine à la facture:', err);
    return false;
  }
}

export async function moveRepairItemToGroup(
  ticketId: string,
  groupId: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const res: any = await (monday as any).api(
      `mutation MoveRepairGroup($itemId: ID!, $groupId: String!) {
        move_item_to_group(item_id: $itemId, group_id: $groupId) {
          id
        }
      }`,
      {
        variables: {
          itemId: ticketId,
          groupId,
        },
      }
    );
    if (res?.data?.move_item_to_group?.id) {
      return { success: true };
    }
    return { success: false, error: formatMondayError(res) };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erreur déplacement groupe' };
  }
}

// 9. Reporter / Déplacer un passage de planning (Tableau Planning 5106585296)
export async function reschedulePlanningEvent(
  eventId: string,
  newFromDate: string,
  newToDate: string
): Promise<{ success: boolean; error?: string }> {
  const mutation = `
    mutation Reschedule($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
      change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $columnValues) {
        id
      }
    }
  `;

  try {
    const res: any = await (monday as any).api(mutation, {
      variables: {
        boardId: '5106585296',
        itemId: eventId,
        columnValues: JSON.stringify({
          timerange_mm8gy9t0: { from: newFromDate, to: newToDate },
        }),
      },
    });

    if (res?.data?.change_multiple_column_values?.id) {
      return { success: true };
    }
    return { success: false, error: res?.errors?.[0]?.message || 'Erreur Monday' };
  } catch (err: any) {
    console.error('Erreur report événement planning:', err);
    return { success: false, error: err?.message || 'Erreur réseau' };
  }
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export interface RepairBoardColumnMeta {
  id: string;
  title: string;
  type: string;
  labels: string[];
}

export interface RepairBoardMeta {
  fileColumnId?: string;
  preferredTypeLabel: string;
  columnsById: Record<string, RepairBoardColumnMeta>;
  inRepairGroupId?: string;
  repairedGroupId?: string;
}

function formatMondayError(errOrRes: any): string {
  const errors =
    errOrRes?.data?.errors ||
    errOrRes?.errors ||
    (Array.isArray(errOrRes?.data) ? errOrRes.data : undefined);
  if (Array.isArray(errors) && errors.length > 0) {
    const details = errors
      .map((e: any) => {
        const msg = e?.message || 'Erreur GraphQL';
        const errData = e?.extensions?.error_data
          ? ` (${JSON.stringify(e.extensions.error_data)})`
          : e?.extensions?.code
          ? ` [${e.extensions.code}]`
          : '';
        return `${msg}${errData}`;
      })
      .join(' · ');
    return details;
  }
  if (errOrRes?.data?.error_message) return String(errOrRes.data.error_message);
  if (errOrRes?.message && errOrRes?.data && typeof errOrRes.data === 'object') {
    const extra = JSON.stringify(errOrRes.data);
    if (extra && extra !== '{}') return `${errOrRes.message} — ${extra.slice(0, 300)}`;
  }
  return errOrRes?.message || 'Erreur Monday inconnue';
}

function extractLabelsFromSettings(settingsStr?: string): string[] {
  if (!settingsStr) return [];
  try {
    const settings = JSON.parse(settingsStr);
    const rawLabels = settings?.labels || {};
    return Object.values(rawLabels)
      .map((v: any) => {
        if (typeof v === 'string') return v;
        if (v && typeof v === 'object' && typeof v.name === 'string') return v.name;
        return '';
      })
      .map((s) => s.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

function normalizeLabelMatch(s: string): string {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function pickBestMatchingLabel(desired: string, available: string[]): string {
  if (!available || available.length === 0) return desired;
  const targetNorm = normalizeLabelMatch(desired);
  const exact = available.find((l) => normalizeLabelMatch(l) === targetNorm);
  if (exact) return exact;
  const partial = available.find(
    (l) => normalizeLabelMatch(l).includes(targetNorm) || targetNorm.includes(normalizeLabelMatch(l))
  );
  return partial || desired;
}

// 10. Inspecter les colonnes et groupes du tableau Réparations (5106693291) : colonne Fichiers, libellés & groupes Machine en réparation / Machine Réparé
export async function fetchRepairBoardMeta(): Promise<RepairBoardMeta> {
  const query = `
    query GetRepairBoardMeta($boardId: [ID!]) {
      boards(ids: $boardId) {
        groups {
          id
          title
        }
        columns {
          id
          title
          type
          settings_str
        }
      }
    }
  `;

  try {
    const res: any = await (monday as any).api(query, {
      variables: { boardId: [MAINTENANCE_BOARD_IDS.REPARATION_MACHINES] },
    });
    const board = res?.data?.boards?.[0];
    const columns: any[] = board?.columns || [];
    const groups: any[] = board?.groups || [];
    const columnsById: Record<string, RepairBoardColumnMeta> = {};

    for (const col of columns) {
      columnsById[col.id] = {
        id: col.id,
        title: col.title || '',
        type: col.type || '',
        labels: extractLabelsFromSettings(col.settings_str),
      };
    }

    const fileCol = columns.find((c) => c.type === 'file');

    let inRepairGroupId: string | undefined;
    let repairedGroupId: string | undefined;
    for (const g of groups) {
      const normTitle = normalizeLabelMatch(g.title || '');
      if (!inRepairGroupId && normTitle.includes('en reparation')) {
        inRepairGroupId = String(g.id);
      } else if (!repairedGroupId && normTitle.includes('repare') && !normTitle.includes('en reparation')) {
        repairedGroupId = String(g.id);
      }
    }

    let preferredTypeLabel = 'Curative';
    const typeLabels = columnsById['color_mm8gs7c7']?.labels || [];
    if (typeLabels.length > 0) {
      const supplierLabel = typeLabels.find((l) => /fournisseur|externe|sav/i.test(l));
      preferredTypeLabel = supplierLabel || pickBestMatchingLabel('Curative', typeLabels);
    }

    return {
      fileColumnId: fileCol?.id,
      preferredTypeLabel,
      columnsById,
      inRepairGroupId,
      repairedGroupId,
    };
  } catch (err) {
    console.warn('Erreur lecture métadonnées tableau Réparations:', err);
    return { preferredTypeLabel: 'Curative', columnsById: {} };
  }
}

export interface SupplierInterventionSubmission {
  order: ParsedSupplierOrder;
  machineId?: string;
  machineName: string;
  existingTicketId?: string;
  finalStatus?: 'Réparée' | 'En cours de réparation' | 'En attente de devis' | 'À traiter';
}

// 11. Enregistrer un acte d'intervention fournisseur (PDF) dans Réparation machines (5106693291) + Machine (5106585240)
export async function submitSupplierIntervention(
  submission: SupplierInterventionSubmission
): Promise<{ success: boolean; id?: string; fileColumnId?: string; error?: string }> {
  const { order, machineId, machineName, existingTicketId } = submission;
  const formattedDate = /^\d{4}-\d{2}-\d{2}$/.test(order.date)
    ? order.date
    : new Date().toISOString().split('T')[0];
  const rawTargetStatus = submission.finalStatus || order.suggestedStatus || 'Réparée';

  const meta = await fetchRepairBoardMeta();
  const repairExtraCols = await ensureHubBoardColumns(MAINTENANCE_BOARD_IDS.REPARATION_MACHINES, REPAIR_HUB_SPECS);
  const hasColMeta = Object.keys(meta.columnsById).length > 0;

  // Résoudre le statut réel existant sur la colonne color_mm8vp2nd
  const statusLabels = meta.columnsById['color_mm8vp2nd']?.labels || [];
  const resolvedStatus = pickBestMatchingLabel(rawTargetStatus, statusLabels);
  const isTargetRepaired = normalizeLabelMatch(resolvedStatus).includes('repare');
  const targetGroupId = isTargetRepaired ? meta.repairedGroupId : meta.inRepairGroupId;

  // Synthèse lisible et essentielle pour la colonne Description panne / Action (le détail complet SAP va dans le fil Monday)
  const conciseHeader = [
    order.supplierName || 'Fournisseur externe',
    order.underWarranty ? 'Sous garantie' : '',
    order.clientAccount ? `Site : ${order.clientAccount}` : '',
    order.replacedParts.length > 0 ? `${order.replacedParts.length} pièce(s) remplacée(s)` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const costTag =
    order.totalHT !== undefined && !Number.isNaN(Number(order.totalHT))
      ? `[Coût: ${Number(order.totalHT).toFixed(2)} €]`
      : order.underWarranty
      ? '[Coût: 0.00 €]'
      : '';
  const repairedTag = isTargetRepaired ? `[Réparée le ${formattedDate}]` : '';

  const mainNote =
    order.technicianNotes?.trim() ||
    order.damageSummary?.trim() ||
    (order.replacedParts.length > 0
      ? order.replacedParts.map((p) => `${p.description} (x${p.quantity})`).join(', ')
      : '');

  const descriptionText = [conciseHeader, mainNote, costTag, repairedTag]
    .filter(Boolean)
    .join('\n')
    .slice(0, 1200);

  const columnValues: Record<string, any> = {};

  if (!hasColMeta || meta.columnsById['color_mm8gs7c7']) {
    columnValues.color_mm8gs7c7 = { label: meta.preferredTypeLabel };
  }
  if (!hasColMeta || meta.columnsById['date_mm8g4vq6']) {
    columnValues.date_mm8g4vq6 = { date: formattedDate };
  }
  if (!hasColMeta || meta.columnsById['color_mm8vp2nd']) {
    columnValues.color_mm8vp2nd = { label: resolvedStatus };
  }
  if (!hasColMeta || meta.columnsById['text_mm8vhwst']) {
    const descColType = meta.columnsById['text_mm8vhwst']?.type;
    columnValues.text_mm8vhwst =
      descColType === 'long_text' ? { text: descriptionText } : descriptionText;
  }
  if (machineId && /^\d+$/.test(String(machineId).trim()) && (!hasColMeta || meta.columnsById['board_relation_mm8gc4mh'])) {
    columnValues.board_relation_mm8gc4mh = { item_ids: [Number(machineId)] };
  }
  if (repairExtraCols.fournisseur && order.supplierName?.trim()) {
    columnValues[repairExtraCols.fournisseur] = order.supplierName.trim();
  }
  if (repairExtraCols.numeroBon && order.orderNumber?.trim()) {
    columnValues[repairExtraCols.numeroBon] = order.orderNumber.trim();
  }
  if (repairExtraCols.sousGarantie) {
    columnValues[repairExtraCols.sousGarantie] = order.underWarranty ? { checked: 'true' } : null;
  }
  if (repairExtraCols.site && order.clientAccount?.trim()) {
    columnValues[repairExtraCols.site] = order.clientAccount.trim();
  }
  if (repairExtraCols.piecesRemplacees && order.replacedParts.length > 0) {
    columnValues[repairExtraCols.piecesRemplacees] = {
      text: order.replacedParts
        .map((p) => `• ${p.articleNumber ? `${p.articleNumber} — ` : ''}${p.description} (Qté : ${p.quantity} ${p.unit})`)
        .join('\n'),
    };
  }

  // Synchroniser la colonne officielle Montant (€) si le total HT est extrait ou saisi
  const parsedSupplierTotalHT =
    order.totalHT !== undefined && !Number.isNaN(Number(order.totalHT))
      ? Number(order.totalHT)
      : order.underWarranty
      ? 0
      : undefined;
  if (parsedSupplierTotalHT !== undefined) {
    let costColId: string | undefined = meta.columnsById['numeric_mm8g9d6m'] ? 'numeric_mm8g9d6m' : undefined;
    if (!costColId) {
      for (const [colId, colMeta] of Object.entries(meta.columnsById)) {
        const norm = normalizeColMatch(colMeta.title || '');
        if (norm.includes('montant') || norm.includes('cout') || norm.includes('prix') || norm.includes('facture') || norm.includes('tarif')) {
          if (colMeta.type === 'numbers' || colMeta.type === 'numeric') {
            costColId = colId;
            break;
          }
        }
      }
    }
    if (costColId) {
      columnValues[costColId] = String(parsedSupplierTotalHT);
    }
  }

  let targetTicketId: string | undefined = existingTicketId;

  try {
    if (existingTicketId) {
      const updateMutation = `
        mutation UpdateRepairFromSupplier($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
          change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $columnValues, create_labels_if_missing: true) {
            id
          }
        }
      `;
      const res: any = await (monday as any).api(updateMutation, {
        variables: {
          boardId: MAINTENANCE_BOARD_IDS.REPARATION_MACHINES,
          itemId: existingTicketId,
          columnValues: JSON.stringify(columnValues),
        },
      });
      if (!res?.data?.change_multiple_column_values?.id) {
        return { success: false, error: formatMondayError(res) };
      }
      targetTicketId = res.data.change_multiple_column_values.id;
      if (targetTicketId && targetGroupId) {
        await moveRepairItemToGroup(targetTicketId, targetGroupId);
      }
    } else {
      const itemTitle = `${order.supplierName || 'Fournisseur'} #${order.orderNumber || formattedDate} - ${machineName}`.slice(0, 250);
      const createMutation = targetGroupId
        ? `
          mutation CreateRepairFromSupplierWithGroup($boardId: ID!, $groupId: String, $itemName: String!, $columnValues: JSON!) {
            create_item(board_id: $boardId, group_id: $groupId, item_name: $itemName, column_values: $columnValues, create_labels_if_missing: true) {
              id
            }
          }
        `
        : `
          mutation CreateRepairFromSupplier($boardId: ID!, $itemName: String!, $columnValues: JSON!) {
            create_item(board_id: $boardId, item_name: $itemName, column_values: $columnValues, create_labels_if_missing: true) {
              id
            }
          }
        `;

      const createVarsBase: Record<string, any> = {
        boardId: MAINTENANCE_BOARD_IDS.REPARATION_MACHINES,
        itemName: itemTitle,
        columnValues: JSON.stringify(columnValues),
      };
      if (targetGroupId) createVarsBase.groupId = targetGroupId;

      let createRes: any = null;
      try {
        createRes = await (monday as any).api(createMutation, {
          variables: createVarsBase,
        });
      } catch (firstErr: any) {
        // Fallback sécurisé : si une colonne optionnelle (relation ou statut) bloque, on réessaie sans board_relation puis en minimal
        console.warn('Premier essai create_item rejeté, tentative fallback:', formatMondayError(firstErr));
        const fallbackValues: Record<string, any> = { ...columnValues };
        delete fallbackValues.board_relation_mm8gc4mh;
        try {
          createRes = await (monday as any).api(createMutation, {
            variables: {
              ...createVarsBase,
              columnValues: JSON.stringify(fallbackValues),
            },
          });
        } catch (secondErr: any) {
          return { success: false, error: formatMondayError(firstErr || secondErr) };
        }
      }

      if (!createRes?.data?.create_item?.id) {
        return { success: false, error: formatMondayError(createRes) };
      }
      targetTicketId = createRes.data.create_item.id;
    }

    // Construction du compte-rendu HTML détaillé (fil d'activité Monday)
    const partsTableHtml =
      order.replacedParts.length > 0
        ? `<br><b>📦 Pièces / Matériaux utilisés (${order.replacedParts.length}) :</b><br>` +
          order.replacedParts
            .map(
              (p) =>
                `• <code>${escapeHtml(p.articleNumber)}</code> — <b>${escapeHtml(p.description)}</b> (Qté : ${escapeHtml(p.quantity)} ${escapeHtml(p.unit)})`
            )
            .join('<br>') +
          '<br>'
        : '';

    const laborHtml =
      order.laborItems.length > 0
        ? `<br><b>⏱️ Main d'œuvre &amp; déplacements :</b><br>` +
          order.laborItems
            .map((l) => `• ${escapeHtml(l.activityType)} : <b>${escapeHtml(l.total)}</b> (${escapeHtml(l.accountingFlag || 'Standard')})`)
            .join('<br>') +
          '<br>'
        : order.laborSummary
        ? `<br><b>⏱️ Temps d'intervention :</b> ${escapeHtml(order.laborSummary)}<br>`
        : '';

    const updateHtml =
      `🏭 <b>Acte d'intervention fournisseur intégré : ${escapeHtml(order.supplierName || 'Fournisseur')}</b>` +
      (order.underWarranty
        ? ` <span style="background:#DCFCE7;color:#166534;padding:2px 8px;border-radius:4px;font-weight:bold;">🛡️ SOUS GARANTIE</span>`
        : '') +
      `<br><br>` +
      `<b>📄 N° Bon d'intervention :</b> ${escapeHtml(order.orderNumber || 'Non précisé')} | <b>📅 Date :</b> ${escapeHtml(order.dateDisplay || formattedDate)}<br>` +
      `<b>🔩 Machine :</b> ${escapeHtml(machineName)}${order.equipmentName ? ` (${escapeHtml(order.equipmentName)})` : ''}<br>` +
      (order.serialNumber ? `<b>🏷️ N° de série :</b> ${escapeHtml(order.serialNumber)}${order.articleNumber ? ` · Réf. article : ${escapeHtml(order.articleNumber)}` : ''}<br>` : '') +
      (order.clientAccount ? `<b>📍 Site d'intervention :</b> ${escapeHtml(order.clientAccount)}${order.siteAddress ? ` — ${escapeHtml(order.siteAddress)}` : ''}<br>` : '') +
      (order.technicianName ? `<b>👷 Technicien fournisseur :</b> ${escapeHtml(order.technicianName)}<br>` : '') +
      `<b>📌 Statut ticket :</b> ${escapeHtml(resolvedStatus)}<br>` +
      (order.totalHT !== undefined && !Number.isNaN(Number(order.totalHT))
        ? `<b>💶 Coût HT :</b> ${Number(order.totalHT).toFixed(2)} €${order.totalTTC ? ` (${Number(order.totalTTC).toFixed(2)} € TTC)` : ''}<br>`
        : '') +
      (order.damageSummary ? `<br><b>🔎 Analyse / Diagnostic :</b><br>${escapeHtml(order.damageSummary)}<br>` : '') +
      partsTableHtml +
      laborHtml +
      (order.technicianNotes
        ? `<br><div style="background:#F0F9FF;border-left:4px solid #0284C7;padding:8px 12px;"><b>📝 Compte-rendu du technicien :</b><br>${escapeHtml(order.technicianNotes)}</div>`
        : '') +
      (order.customerSignature || order.technicianSignature
        ? `<br><b>✍️ Signatures :</b> Client : ${escapeHtml(order.customerSignature || '—')} | Tech : ${escapeHtml(order.technicianSignature || '—')}`
        : '');

    if (targetTicketId) {
      try {
        await (monday as any).api(
          `
          mutation PostSupplierRepairUpdate($itemId: ID!, $body: String!) {
            create_update(item_id: $itemId, body: $body) {
              id
            }
          }
        `,
          {
            variables: {
              itemId: targetTicketId,
              body: updateHtml,
            },
          }
        );
      } catch (updateErr) {
        console.warn('Erreur post compte-rendu sur ticket réparation:', updateErr);
      }
    }

    // Publication miroir dans l'historique de la machine elle-même (Tableau 5106585240)
    // Synchroniser automatiquement le statut de la machine dans Liste des machines (5106585240)
    if (machineId && /^\d+$/.test(String(machineId).trim())) {
      await syncMachineRepairLifecycleStatus(
        machineId,
        isTargetRepaired ? 'En service' : 'En réparation',
        targetTicketId
      );
      try {
        await (monday as any).api(
          `
          mutation PostSupplierMachineUpdate($itemId: ID!, $body: String!) {
            create_update(item_id: $itemId, body: $body) {
              id
            }
          }
        `,
          {
            variables: {
              itemId: machineId,
              body: updateHtml,
            },
          }
        );
      } catch (machineUpdateErr) {
        console.warn('Erreur post historique fournisseur sur machine:', machineUpdateErr);
      }
    }

    return {
      success: true,
      id: targetTicketId,
      fileColumnId: meta.fileColumnId,
    };
  } catch (err: any) {
    console.error('Erreur intégration bon fournisseur:', err);
    return { success: false, error: formatMondayError(err) };
  }
}

export interface TicketUpdateItem {
  id: string;
  textBody: string;
  createdAt: string;
  creatorName: string;
}

// 12. Lire les commentaires / comptes-rendus d'activité d'un ticket Monday
export async function fetchTicketUpdates(ticketId: string): Promise<TicketUpdateItem[]> {
  if (!ticketId) return [];
  const query = `
    query GetTicketUpdates($itemIds: [ID!]) {
      items(ids: $itemIds) {
        id
        updates(limit: 20) {
          id
          text_body
          created_at
          creator {
            name
          }
        }
      }
    }
  `;

  try {
    const res: any = await (monday as any).api(query, {
      variables: { itemIds: [ticketId] },
    });
    const updates = res?.data?.items?.[0]?.updates || [];
    return updates.map((u: any) => ({
      id: String(u.id),
      textBody: u.text_body || '',
      createdAt: u.created_at || '',
      creatorName: u.creator?.name || 'Système Monday',
    }));
  } catch (err) {
    console.warn('Erreur lecture updates ticket:', err);
    return [];
  }
}

// ============================================================================
// 13. CHECKLIST INTERACTIVE SUR RÉPARATION + COÛT + AUTO-PASSAGE À CONFORME
// ============================================================================

export function serializeRepairChecklistDescription(
  originalDesc: string,
  checklist: RepairChecklistItem[],
  options?: { cost?: number; repairedDate?: string }
): string {
  const existingLines = (originalDesc || '').split('\n');
  const preservedPrefixLines = existingLines.filter((raw) => {
    const l = raw.trim();
    if (!l) return false;
    if (/^(☑|✅|\[x\]|☐|\[ \]|•|- )/i.test(l)) return false;
    if (/^\[(Co[ûu]t|R[ée]par[ée]e\s+le)/i.test(l)) return false;
    return true;
  });

  const checklistLines = checklist.map((item) => {
    const icon = item.checked ? '☑' : '☐';
    return item.action ? `${icon} ${item.label} : ${item.action}` : `${icon} ${item.label}`;
  });

  const existingCostMatch = (originalDesc || '').match(/\[Co[ûu]t\s*:\s*([\d\s.,]+)\s*€?\]/i);
  const resolvedCost =
    options && 'cost' in options
      ? options.cost
      : existingCostMatch
      ? Number(existingCostMatch[1].replace(/\s+/g, '').replace(',', '.'))
      : undefined;

  const metaLines: string[] = [];
  if (resolvedCost !== undefined && !Number.isNaN(resolvedCost)) {
    metaLines.push(`[Coût: ${resolvedCost.toFixed(2)} €]`);
  }
  if (options?.repairedDate) {
    metaLines.push(`[Réparée le ${options.repairedDate}]`);
  }

  return [...preservedPrefixLines, ...checklistLines, ...metaLines].join('\n').trim();
}

export async function saveRepairChecklistAndProgress(
  ticket: RepairTicket,
  updatedChecklist: RepairChecklistItem[],
  options?: { cost?: number }
): Promise<{ success: boolean; autoCompleted?: boolean; newStatus?: string; newDescription?: string; error?: string }> {
  try {
    const allChecked = updatedChecklist.length > 0 && updatedChecklist.every((c) => c.checked);
    const todayIso = new Date().toISOString().split('T')[0];
    const newDescription = serializeRepairChecklistDescription(ticket.description, updatedChecklist, {
      cost: options?.cost ?? ticket.cost,
      repairedDate: allChecked ? ticket.repairedDate || todayIso : undefined,
    });

    const meta = await fetchRepairBoardMeta();
    const statusLabels = meta.columnsById['color_mm8vp2nd']?.labels || [];
    const currentlyRepaired = normalizeLabelMatch(ticket.status).includes('repare');
    let targetStatus = ticket.status;
    if (allChecked) {
      targetStatus = pickBestMatchingLabel('Réparée', statusLabels);
    } else if (currentlyRepaired) {
      targetStatus = pickBestMatchingLabel('En cours de réparation', statusLabels);
    }

    const colValues: Record<string, any> = {};
    const descColType = meta.columnsById['text_mm8vhwst']?.type;
    colValues.text_mm8vhwst = descColType === 'long_text' ? { text: newDescription } : newDescription;
    if (targetStatus !== ticket.status || allChecked) {
      colValues.color_mm8vp2nd = { label: targetStatus };
    }

    // Si une colonne Coût existe déjà sur le tableau, la synchroniser aussi
    if (options?.cost !== undefined && !Number.isNaN(options.cost)) {
      let costColId: string | undefined = meta.columnsById['numeric_mm8g9d6m'] ? 'numeric_mm8g9d6m' : undefined;
      if (!costColId) {
        for (const [colId, colMeta] of Object.entries(meta.columnsById)) {
          const norm = normalizeColMatch(colMeta.title || '');
          if (norm.includes('cout') || norm.includes('montant') || norm.includes('prix') || norm.includes('facture') || norm.includes('tarif')) {
            if (colMeta.type === 'numbers' || colMeta.type === 'numeric') {
              costColId = colId;
              break;
            }
          }
        }
      }
      if (costColId) {
        colValues[costColId] = String(options.cost);
      }
    }

    const mutation = `
      mutation UpdateRepairChecklist($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
        change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $columnValues, create_labels_if_missing: true) {
          id
        }
      }
    `;

    const res: any = await (monday as any).api(mutation, {
      variables: {
        boardId: MAINTENANCE_BOARD_IDS.REPARATION_MACHINES,
        itemId: ticket.id,
        columnValues: JSON.stringify(colValues),
      },
    });

    if (!res?.data?.change_multiple_column_values?.id) {
      return { success: false, error: formatMondayError(res) };
    }

    if (allChecked && !currentlyRepaired) {
      if (meta.repairedGroupId) {
        await moveRepairItemToGroup(ticket.id, meta.repairedGroupId);
      }
      await syncMachineRepairLifecycleStatus(ticket.machineId, 'En service', ticket.id);
    } else if (!allChecked && currentlyRepaired) {
      if (meta.inRepairGroupId) {
        await moveRepairItemToGroup(ticket.id, meta.inRepairGroupId);
      }
      await syncMachineRepairLifecycleStatus(ticket.machineId, 'En réparation', ticket.id);
    }

    return {
      success: true,
      autoCompleted: allChecked,
      newStatus: targetStatus,
      newDescription,
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erreur mise à jour checklist' };
  }
}

/**
 * Clôture automatiquement les tickets de réparation curatifs en cours pour une machine
 * lorsque celle-ci passe un contrôle technique favorable / conforme.
 */
export async function resolveRepairTicketsForMachine(
  machineId: string,
  details: {
    formattedDate: string;
    machineName?: string;
    machineSite?: string;
    targetTicketId?: string;
    technicienName?: string;
    noteSurDix?: number;
  }
): Promise<{ resolvedCount: number; resolvedTicketIds: string[] }> {
  if (!machineId && !details.targetTicketId) return { resolvedCount: 0, resolvedTicketIds: [] };

  try {
    const [allTickets, repairMeta] = await Promise.all([
      fetchRepairTickets(),
      fetchRepairBoardMeta(),
    ]);

    const cleanMachineName = (details.machineName || '').toLowerCase().trim();
    const cleanNoCode = cleanMachineName.replace(/^\d+\s*[-–]\s*/, '').trim();
    const cleanSite = (details.machineSite || '').toLowerCase().trim();

    const openTicketsForMachine = allTickets.filter((t) => {
      const stNorm = normalizeLabelMatch(t.status);
      const grpNorm = normalizeLabelMatch(t.groupTitle || '');
      const isClosed = stNorm.includes('repare') || grpNorm.includes('repare');
      if (isClosed) return false;

      // 0. Ticket ciblé explicitement
      if (details.targetTicketId && String(t.id) === String(details.targetTicketId)) return true;

      // 1. Liaison relationnelle directe par ID machine
      if (machineId && t.machineId && String(t.machineId) === String(machineId)) return true;

      const tNorm = `${t.machineName || ''} ${t.name || ''}`.toLowerCase();

      // 2. Correspondance textuelle sur les anciens tickets importés via Excel sans colonne liée
      if (cleanNoCode && cleanNoCode.length >= 3) {
        if (tNorm.includes(cleanNoCode) || (cleanMachineName && tNorm.includes(cleanMachineName))) {
          return true;
        }
      }

      // 3. Correspondance par site client mentionné dans le nom du ticket (ex: "SUPER U", "ARKTEOS")
      if (cleanSite && cleanSite.length >= 4) {
        if (tNorm.includes(cleanSite)) {
          return true;
        }
      }

      return false;
    });

    if (openTicketsForMachine.length === 0) {
      // Aucun ticket ouvert : s'assurer que la machine est En service par sécurité
      if (machineId) {
        await syncMachineRepairLifecycleStatus(machineId, 'En service');
      }
      return { resolvedCount: 0, resolvedTicketIds: [] };
    }

    const resolvedTicketIds: string[] = [];

    for (const ticket of openTicketsForMachine) {
      // 1. Remplacer toutes les cases non cochées ☐ par cochées ☑ dans la description
      const currentDesc = ticket.description || '';
      const updatedDesc = currentDesc.replace(/☐/g, '☑');
      const descWithDate = updatedDesc.includes('[Réparée le')
        ? updatedDesc
        : `${updatedDesc}\n\n[Réparée le ${details.formattedDate} suite au contrôle technique]`.trim();

      const colValues: Record<string, any> = {
        color_mm8vp2nd: { label: 'Réparée' },
      };

      // Si le ticket n'avait pas encore la relation machine (ancien import Excel), l'associer automatiquement
      const effectiveMachineId = ticket.machineId || machineId;
      if (!ticket.machineId && effectiveMachineId) {
        colValues.board_relation_mm8gc4mh = { item_ids: [Number(effectiveMachineId)] };
      }

      if (descWithDate.trim()) {
        const descColType = repairMeta.columnsById['text_mm8vhwst']?.type;
        colValues.text_mm8vhwst = descColType === 'long_text' ? { text: descWithDate } : descWithDate;
      }

      await (monday as any).api(
        `mutation ResolveRepairTicket($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
          change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $columnValues, create_labels_if_missing: true) {
            id
          }
        }`,
        {
          variables: {
            boardId: MAINTENANCE_BOARD_IDS.REPARATION_MACHINES,
            itemId: ticket.id,
            columnValues: JSON.stringify(colValues),
          },
        }
      );

      // 2. Déplacer dans le groupe "Machine Réparé"
      if (repairMeta.repairedGroupId) {
        await moveRepairItemToGroup(ticket.id, repairMeta.repairedGroupId);
      }

      // 3. Publier un compte-rendu dans le fil d'activité Monday de l'item de réparation
      const updateHtml = `✅ <b>Machine contrôlée conforme &amp; remise en service le ${details.formattedDate}</b><br><br>` +
        `<b>Technicien :</b> ${details.technicienName || 'Christophe'}<br>` +
        `<b>Contrôle technique :</b> Favorable ${details.noteSurDix !== undefined ? `(${details.noteSurDix}/10)` : ''}<br>` +
        `Toutes les anomalies curatives ont été levées et validées. Le ticket de réparation est clôturé et la machine est remise <b>En service</b>.`;

      await (monday as any).api(
        `mutation PostRepairResolved($itemId: ID!, $body: String!) {
          create_update(item_id: $itemId, body: $body) {
            id
          }
        }`,
        {
          variables: {
            itemId: ticket.id,
            body: updateHtml,
          },
        }
      );

      resolvedTicketIds.push(ticket.id);
    }

    // 4. Mettre à jour le statut du parc de la machine à 'En service'
    if (machineId) {
      await syncMachineRepairLifecycleStatus(machineId, 'En service');
    }

    return { resolvedCount: resolvedTicketIds.length, resolvedTicketIds };
  } catch (err) {
    console.error('Erreur lors de la résolution automatique des tickets de réparation:', err);
    return { resolvedCount: 0, resolvedTicketIds: [] };
  }
}

/**
 * Met à jour manuellement le statut d'un ticket de réparation (ex: 'Réparée', 'À traiter', 'En cours de réparation').
 * Synchronise automatiquement le groupe Monday, le statut parc machine et la description.
 */
export async function updateRepairTicketStatus(
  ticket: RepairTicket,
  targetStatus: string,
  options?: {
    machineId?: string;
    technicienName?: string;
    formattedDate?: string;
  }
): Promise<{ success: boolean; newStatus?: string; error?: string }> {
  try {
    const today = options?.formattedDate || new Date().toISOString().split('T')[0];
    const meta = await fetchRepairBoardMeta();
    const statusLabels = meta.columnsById['color_mm8vp2nd']?.labels || [];
    const resolvedStatus = pickBestMatchingLabel(targetStatus, statusLabels);
    const isTargetRepaired = normalizeLabelMatch(resolvedStatus).includes('repare');
    const targetGroupId = isTargetRepaired ? meta.repairedGroupId : meta.inRepairGroupId;

    const colValues: Record<string, any> = {
      color_mm8vp2nd: { label: resolvedStatus },
    };

    // Rattachement de la machine si non liée
    const linkedMachineId = ticket.machineId || options?.machineId;
    if (linkedMachineId && !ticket.machineId) {
      colValues.board_relation_mm8gc4mh = { item_ids: [Number(linkedMachineId)] };
    }

    // Mise à jour de la description : cocher les cases si réparée
    const currentDesc = ticket.description || '';
    let updatedDesc = currentDesc;
    if (isTargetRepaired) {
      updatedDesc = updatedDesc.replace(/☐/g, '☑');
      if (!updatedDesc.includes('[Réparée le')) {
        updatedDesc = `${updatedDesc}\n\n[Réparée le ${today}]`.trim();
      }
    } else {
      updatedDesc = updatedDesc.replace(/\n*\[R[ée]par[ée]e\s+le[^\]]+\]/gi, '').trim();
    }

    if (updatedDesc !== currentDesc) {
      const descColType = meta.columnsById['text_mm8vhwst']?.type;
      colValues.text_mm8vhwst = descColType === 'long_text' ? { text: updatedDesc } : updatedDesc;
    }

    const mutation = `
      mutation UpdateTicketStatus($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
        change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $columnValues, create_labels_if_missing: true) {
          id
        }
      }
    `;

    const res: any = await (monday as any).api(mutation, {
      variables: {
        boardId: MAINTENANCE_BOARD_IDS.REPARATION_MACHINES,
        itemId: ticket.id,
        columnValues: JSON.stringify(colValues),
      },
    });

    if (!res?.data?.change_multiple_column_values?.id) {
      return { success: false, error: formatMondayError(res) };
    }

    // Déplacement dans le groupe approprié sur Monday
    if (targetGroupId) {
      await moveRepairItemToGroup(ticket.id, targetGroupId);
    }

    // Synchronisation du statut du parc de la machine
    if (linkedMachineId) {
      await syncMachineRepairLifecycleStatus(
        linkedMachineId,
        isTargetRepaired ? 'En service' : 'En réparation',
        ticket.id
      );
    }

    // Publication d'un mot dans le fil d'activité
    const actionText = isTargetRepaired
      ? `✅ <b>Ticket marqué comme Réparé le ${today}</b>`
      : `🔧 <b>Statut mis à jour : ${resolvedStatus}</b>`;
    const userText = options?.technicienName ? ` par ${options.technicienName}` : '';
    await (monday as any).api(
      `mutation PostStatusChangeUpdate($itemId: ID!, $body: String!) {
        create_update(item_id: $itemId, body: $body) {
          id
        }
      }`,
      {
        variables: {
          itemId: ticket.id,
          body: `${actionText}${userText}`,
        },
      }
    ).catch(() => {});

    return {
      success: true,
      newStatus: resolvedStatus,
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erreur modification statut ticket' };
  }
}

export async function updateRepairCost(
  ticket: RepairTicket,
  newCost: number | undefined
): Promise<{ success: boolean; newDescription?: string; error?: string }> {
  try {
    const checklist = ticket.checklist && ticket.checklist.length > 0 ? ticket.checklist : parseRepairChecklist(ticket.description);
    const newDescription = serializeRepairChecklistDescription(ticket.description, checklist, {
      cost: newCost,
      repairedDate: ticket.repairedDate,
    });
    const meta = await fetchRepairBoardMeta();
    const descColType = meta.columnsById['text_mm8vhwst']?.type;
    const colValues: Record<string, any> = {
      text_mm8vhwst: descColType === 'long_text' ? { text: newDescription } : newDescription,
    };

    // Synchronisation directe de la colonne Montant (€) sur le tableau Monday (numeric_mm8g9d6m)
    let costColId: string | undefined = meta.columnsById['numeric_mm8g9d6m'] ? 'numeric_mm8g9d6m' : undefined;
    if (!costColId) {
      for (const [colId, colMeta] of Object.entries(meta.columnsById)) {
        const norm = normalizeColMatch(colMeta.title || '');
        if (norm.includes('montant') || norm.includes('cout') || norm.includes('prix') || norm.includes('facture') || norm.includes('tarif')) {
          if (colMeta.type === 'numbers' || colMeta.type === 'numeric') {
            costColId = colId;
            break;
          }
        }
      }
    }

    if (costColId) {
      colValues[costColId] = newCost !== undefined && !Number.isNaN(newCost) ? String(newCost) : '';
    }

    const res: any = await (monday as any).api(
      `mutation UpdateRepairCost($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
        change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $columnValues) {
          id
        }
      }`,
      {
        variables: {
          boardId: MAINTENANCE_BOARD_IDS.REPARATION_MACHINES,
          itemId: ticket.id,
          columnValues: JSON.stringify(colValues),
        },
      }
    );

    if (res?.data?.change_multiple_column_values?.id) {
      return { success: true, newDescription };
    }
    return { success: false, error: formatMondayError(res) };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erreur mise à jour coût' };
  }
}

// ============================================================================
// 14. CLÔTURE ANNUELLE MAINTENANCE PRÉVENTIVE (ARCHIVAGE + REMISE À 0 MOIS)
// ============================================================================

export async function clearMachinePreventiveMonths(
  machineIds: string[]
): Promise<{ success: boolean; updatedCount: number; error?: string }> {
  if (machineIds.length === 0) return { success: true, updatedCount: 0 };

  const resetPayload: Record<string, null> = {};
  for (const col of Object.values(MONTH_COLUMN_IDS)) {
    resetPayload[col.id] = null;
  }
  const serialized = JSON.stringify(resetPayload);

  let updatedCount = 0;
  try {
    for (const mId of machineIds) {
      await (monday as any).api(
        `mutation ResetYearMonths($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
          change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $columnValues) {
            id
          }
        }`,
        {
          variables: {
            boardId: MAINTENANCE_BOARD_IDS.LISTE_MACHINES,
            itemId: mId,
            columnValues: serialized,
          },
        }
      );
      updatedCount++;
    }
    return { success: true, updatedCount };
  } catch (err: any) {
    return { success: false, updatedCount, error: err?.message || 'Erreur réinitialisation annuelle' };
  }
}

// ============================================================================
// 15. ALERTES BIDIRECTIONNELLES (ATELIER CHRISTOPHE <-> RESPONSABLES SECTEUR)
// ============================================================================

export interface MaintenanceAlertFile {
  url: string;
  name: string;
  isImage: boolean;
}

export interface MaintenanceAlertMessage {
  id: string;
  title: string;
  message?: string;
  context?: string;
  sender?: string;
  recipient?: string;
  date: string;
  seen: boolean;
  person: string;
  machineName?: string;
  direction: 'to_atelier' | 'to_secteur' | 'other';
  senderLabel?: string;
  files?: MaintenanceAlertFile[];
  fileUrl?: string;
  fileName?: string;
  isImage?: boolean;
}

export async function fetchMaintenanceAlerts(): Promise<MaintenanceAlertMessage[]> {
  const query = `
    query GetMaintenanceAlerts($boardId: [ID!]) {
      boards(ids: $boardId) {
        items_page(limit: 200) {
          items {
            id
            name
            created_at
            group {
              id
              title
            }
            column_values(ids: ["color_mkzat86a", "board_relation_mkwrnhwg", "date_mkwrkqy5", "boolean_mkwrnzkb", "file_mm98hfng"]) {
              id
              text
              value
              ... on FileValue {
                files {
                  ... on FileAssetValue {
                    name
                    asset {
                      url
                      public_url
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  `;

  try {
    const res: any = await (monday as any).api(query, {
      variables: { boardId: [MAINTENANCE_BOARD_IDS.COMMUNICATION_ANIMATRICES] },
    });
    const items = res?.data?.boards?.[0]?.items_page?.items || [];
    const mapped: MaintenanceAlertMessage[] = items.map((it: any) => {
      const getCol = (id: string) => it.column_values?.find((c: any) => c.id === id)?.text || '';
      const vuCol = it.column_values?.find((c: any) => c.id === 'boolean_mkwrnzkb');
      let seen = false;
      if (vuCol?.value) {
        try {
          seen = JSON.parse(vuCol.value)?.checked === true;
        } catch {}
      }
      if (!seen && vuCol?.text === 'v') seen = true;

      const person = getCol('color_mkzat86a');
      const clientOrMachine = getCol('board_relation_mkwrnhwg');
      const dateStr = getCol('date_mkwrkqy5') || it.created_at?.split('T')[0] || '';
      const title = String(it.name || '');
      const titleLower = title.toLowerCase();
      const personLower = person.toLowerCase();

      // Récupération de l'ensemble des pièces jointes / photos (colonne file_mm98hfng)
      const attachedFiles: MaintenanceAlertFile[] = [];
      const fileCol = it.column_values?.find((c: any) => c.id === 'file_mm98hfng');
      if (fileCol) {
        if (fileCol.files && Array.isArray(fileCol.files)) {
          for (const f of fileCol.files) {
            const fName = f.name || '';
            const fUrl = f.asset?.public_url || f.asset?.url || '';
            if (fUrl) {
              const lowerF = (fName || fUrl).toLowerCase();
              const isImg =
                lowerF.endsWith('.png') ||
                lowerF.endsWith('.jpg') ||
                lowerF.endsWith('.jpeg') ||
                lowerF.endsWith('.webp') ||
                lowerF.endsWith('.gif');
              attachedFiles.push({ url: fUrl, name: fName || 'Photo jointe', isImage: isImg });
            }
          }
        }
        if (attachedFiles.length === 0 && fileCol.value) {
          try {
            const parsed = JSON.parse(fileCol.value);
            if (parsed?.files && Array.isArray(parsed.files)) {
              for (const f of parsed.files) {
                const fName = f.name || '';
                const fUrl = f.url || (fileCol.text || '');
                if (fUrl) {
                  const lowerF = (fName || fUrl).toLowerCase();
                  const isImg =
                    lowerF.endsWith('.png') ||
                    lowerF.endsWith('.jpg') ||
                    lowerF.endsWith('.jpeg') ||
                    lowerF.endsWith('.webp') ||
                    lowerF.endsWith('.gif');
                  attachedFiles.push({ url: fUrl, name: fName || 'Photo jointe', isImage: isImg });
                }
              }
            }
          } catch {}
        }
        if (attachedFiles.length === 0 && fileCol.text) {
          const fUrl = fileCol.text;
          const parts = fUrl.split('/');
          const fName = decodeURIComponent(parts[parts.length - 1] || 'Fichier joint');
          const lowerF = (fName || fUrl).toLowerCase();
          const isImg =
            lowerF.endsWith('.png') ||
            lowerF.endsWith('.jpg') ||
            lowerF.endsWith('.jpeg') ||
            lowerF.endsWith('.webp') ||
            lowerF.endsWith('.gif');
          attachedFiles.push({ url: fUrl, name: fName, isImage: isImg });
        }
      }

      const firstFile = attachedFiles[0];
      const fileUrl = firstFile?.url || undefined;
      const fileName = firstFile?.name || undefined;
      const isImage = Boolean(firstFile?.isImage);

      let direction: MaintenanceAlertMessage['direction'] = 'other';
      if (titleLower.startsWith('[parc machines') || titleLower.startsWith('[maintenance')) {
        direction = 'to_secteur';
      } else if (
        titleLower.startsWith('[atelier') ||
        titleLower.includes('[atelier / christophe]') ||
        personLower.includes('christophe') ||
        personLower.includes('atelier')
      ) {
        direction = 'to_atelier';
      }

      // Extraction propre de l'expéditeur réel, du destinataire, du contexte et du message
      let cleanMessage = title;
      let realSender = '';
      let realRecipient = '';
      let detectedContext = clientOrMachine || '';

      const normalizeAnimatrice = (name: string): string => {
        const n = (name || '').toLowerCase();
        if (n.includes('emilie') || n.includes('émilie')) return 'Émilie TOBIE';
        if (n.includes('natacha')) return 'Natacha THOMAS';
        if (n.includes('ketty')) return 'Ketty PAULIN';
        return name.trim();
      };

      if (direction === 'to_atelier') {
        // Message envoyé par une animatrice à Christophe
        realRecipient = 'Christophe (Atelier)';
        // Titre attendu: "[Atelier / Christophe] Emilie (Site : 32 RUE DE LA PAIX...) — mon message"
        const matchAtelier = title.match(/\[(?:Atelier\s*\/\s*Christophe|Atelier)\]\s*([^—\-]+?)\s*[—\-]\s*([\s\S]*)/i);
        if (matchAtelier) {
          const senderAndCtx = matchAtelier[1].trim();
          cleanMessage = matchAtelier[2].trim();

          const ctxMatch = senderAndCtx.match(/^(.*?)\s*\((?:Site\s*:\s*)?(.*?)\)$/i);
          if (ctxMatch) {
            realSender = normalizeAnimatrice(ctxMatch[1].trim());
            if (!detectedContext) detectedContext = ctxMatch[2].trim();
          } else {
            realSender = normalizeAnimatrice(senderAndCtx);
          }
        }
        if (!realSender) {
          if (titleLower.includes('emilie') || titleLower.includes('émilie')) realSender = 'Émilie TOBIE';
          else if (titleLower.includes('natacha')) realSender = 'Natacha THOMAS';
          else if (titleLower.includes('ketty')) realSender = 'Ketty PAULIN';
          else realSender = 'Responsable de Secteur';
        }
      } else {
        // Message envoyé par Christophe vers une animatrice
        realSender = 'Christophe (Atelier)';
        realRecipient = normalizeAnimatrice(person || 'Responsable de Secteur');
        const matchSecteur = title.match(/\[(?:Parc Machines|Maintenance)[^\]]*\]\s*(?:([^—\-]+?)\s*[—\-])?\s*([\s\S]*)/i);
        if (matchSecteur) {
          if (matchSecteur[1] && !detectedContext) {
            detectedContext = matchSecteur[1].trim();
          }
          cleanMessage = matchSecteur[2]?.trim() || title;
        }
      }

      return {
        id: String(it.id),
        title,
        message: cleanMessage,
        context: detectedContext || undefined,
        sender: realSender,
        recipient: realRecipient,
        date: dateStr,
        seen,
        person: direction === 'to_atelier' ? realSender : realRecipient,
        machineName: detectedContext || clientOrMachine || undefined,
        direction,
        files: attachedFiles.length > 0 ? attachedFiles : undefined,
        fileUrl,
        fileName,
        isImage,
      };
    });

    return mapped
      .filter((m) => m.direction === 'to_atelier' || m.direction === 'to_secteur')
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  } catch (err) {
    console.warn('Erreur lecture alertes bidirectionnelles:', err);
    return [];
  }
}

export async function sendMaintenanceAlert(params: {
  recipientPerson: string;
  machineName?: string;
  siteName?: string;
  message: string;
  senderName?: string;
  files?: File[];
  file?: File;
}): Promise<{ success: boolean; id?: string; error?: string }> {
  const todayIso = new Date().toISOString().split('T')[0];
  const prefix = params.senderName ? `[Parc Machines · ${params.senderName}]` : '[Parc Machines]';
  const contextParts = [params.machineName, params.siteName].filter(Boolean).join(' · ');
  const itemTitle = `${prefix} ${contextParts ? `${contextParts} — ` : ''}${params.message}`.slice(0, 240);

  const colValues: Record<string, any> = {
    color_mkzat86a: { label: params.recipientPerson || 'Natacha THOMAS' },
    date_mkwrkqy5: { date: todayIso },
  };

  try {
    const res: any = await (monday as any).api(
      `mutation CreateCommAlert($boardId: ID!, $groupId: String, $itemName: String!, $columnValues: JSON!) {
        create_item(board_id: $boardId, group_id: $groupId, item_name: $itemName, column_values: $columnValues, create_labels_if_missing: true) {
          id
        }
      }`,
      {
        variables: {
          boardId: MAINTENANCE_BOARD_IDS.COMMUNICATION_ANIMATRICES,
          groupId: COMMUNICATION_GROUP_ID,
          itemName: itemTitle,
          columnValues: JSON.stringify(colValues),
        },
      }
    );
    if (res?.data?.create_item?.id) {
      const newItemId = String(res.data.create_item.id);
      const filesToUpload = params.files || (params.file ? [params.file] : []);
      for (const f of filesToUpload) {
        try {
          await uploadFileToMonday(newItemId, 'file_mm98hfng', f);
        } catch (fErr) {
          console.warn('Erreur téléversement pièce jointe alerte:', fErr);
        }
      }
      return { success: true, id: newItemId };
    }
    return { success: false, error: formatMondayError(res) };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erreur envoi alerte' };
  }
}

export async function markMaintenanceAlertSeen(itemId: string): Promise<{ success: boolean; error?: string }> {
  try {
    const res: any = await (monday as any).api(
      `mutation MarkAlertVu($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
        change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $columnValues) {
          id
        }
      }`,
      {
        variables: {
          boardId: MAINTENANCE_BOARD_IDS.COMMUNICATION_ANIMATRICES,
          itemId,
          columnValues: JSON.stringify({ boolean_mkwrnzkb: { checked: 'true' } }),
        },
      }
    );
    if (res?.data?.change_multiple_column_values?.id) {
      return { success: true };
    }
    return { success: false, error: formatMondayError(res) };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erreur acquittement alerte' };
  }
}

export async function archiveMaintenanceAlert(itemId: string): Promise<{ success: boolean; error?: string }> {
  try {
    const res: any = await (monday as any).api(
      `mutation ArchiveMaintenanceAlert($itemId: ID!) {
        archive_item(item_id: $itemId) {
          id
        }
      }`,
      {
        variables: { itemId },
      }
    );
    if (res?.data?.archive_item?.id) {
      return { success: true };
    }
    return { success: false, error: formatMondayError(res) };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erreur suppression alerte' };
  }
}

// ============================================================================
// 16. AFFECTATIONS PARC (PERSONNE / VOITURE / SITE) READ-ONLY
// ============================================================================

export interface MachineAffectation {
  machineId: string;
  machineName: string;
  machineType: string;
  status: string;
  site: string;
  personne: string;
  voiture: string;
  serialNumber: string;
}

let cachedMachineBoardColumnsMeta: Record<string, string> | null = null;

export function setCachedMachineBoardColumnsMeta(map: Record<string, string>): void {
  cachedMachineBoardColumnsMeta = map;
}

export async function fetchMachineBoardColumnsMeta(forceRefresh = false): Promise<Record<string, string>> {
  if (!forceRefresh && cachedMachineBoardColumnsMeta && Object.keys(cachedMachineBoardColumnsMeta).length > 0) {
    return cachedMachineBoardColumnsMeta;
  }
  try {
    const res: any = await (monday as any).api(
      `query GetMachineColsMeta($boardId: [ID!]) {
        boards(ids: $boardId) {
          columns {
            id
            title
          }
        }
      }`,
      { variables: { boardId: [MAINTENANCE_BOARD_IDS.LISTE_MACHINES] } }
    );
    const cols: Array<{ id: string; title: string }> = res?.data?.boards?.[0]?.columns || [];
    const map: Record<string, string> = {};
    for (const c of cols) map[c.id] = c.title;
    cachedMachineBoardColumnsMeta = map;
    return map;
  } catch {
    return cachedMachineBoardColumnsMeta || {};
  }
}

export function extractMachineAffectations(
  machines: any[],
  planningItems: any[],
  colTitlesById: Record<string, string>
): MachineAffectation[] {
  const getCvText = (cv: any): string => String(cv?.text || cv?.display_value || '').trim();

  const matchColByKeywords = (m: any, knownIds: string[], keywords: string[]): string => {
    for (const kId of knownIds) {
      const val = getCvText(m.column_values?.find((c: any) => c.id === kId));
      if (val) return val;
    }
    for (const cv of m.column_values || []) {
      const txt = getCvText(cv);
      if (!txt) continue;
      const titleNorm = normalizeColMatch(colTitlesById[cv.id] || '');
      if (titleNorm && keywords.some((kw) => titleNorm.includes(kw))) {
        return txt;
      }
    }
    return '';
  };

  const isVehicleLabel = (val: string): boolean => {
    const low = normalizeColMatch(val);
    if (!low) return false;
    return (
      /\b(vehicule|voiture|camion|fourgon|utilitaire|kangoo|berlingo|partner|master|trafic|jumpy|boxer|ducato)\b/.test(low) ||
      /^[a-z]{2}\s*\d{3}\s*[a-z]{2}$/.test(low)
    );
  };

  return machines.map((m) => {
    let site = matchColByKeywords(m, ['dropdown_mm8d4vj2', 'board_relation_mm8g9srf', 'dropdown_mm8gh54j'], [
      'site',
      'chantier',
      'client',
      'etablissement',
      'affectation',
      'localisation',
    ]);
    let personne = matchColByKeywords(m, ['lookup_mm8d375q'], [
      'personne',
      'utilisateur',
      'agent',
      'technicien',
      'detenteur',
      'conducteur',
      'responsable',
      'animatrice',
      'animateur',
      'attribue',
      'salarie',
    ]);
    let voiture = matchColByKeywords(m, [], [
      'voiture',
      'vehicule',
      'camion',
      'fourgon',
      'immatriculation',
      'plaque',
      'utilitaire',
    ]);

    // Si la colonne "Site d'affectation" contient un véhicule (ex: "vehicule 32"), le basculer dans Voiture
    if (!voiture && site && isVehicleLabel(site)) {
      voiture = site;
      site = 'À bord véhicule';
    }

    // Enrichir avec d'éventuelles affectations actives trouvées sur Planning (5106585296)
    const mNameNorm = normalizeColMatch(m.name || '');
    for (const ev of planningItems || []) {
      const getEvCol = (id: string) => getCvText(ev.column_values?.find((c: any) => c.id === id));
      const linkedTxt = normalizeColMatch(ev.name || '');
      if (linkedTxt && mNameNorm && (linkedTxt.includes(mNameNorm) || mNameNorm.includes(linkedTxt))) {
        const evPerson = getEvCol('text_mm8jd1am') || getEvCol('lookup_mm8d375q');
        const evSite = getEvCol('dropdown_mm8dr9jz');
        if (!personne && evPerson) personne = evPerson;
        if (!voiture && evSite && isVehicleLabel(evSite)) {
          voiture = evSite;
        } else if (!site && evSite) {
          site = evSite;
        }
      }
    }

    const machineType =
      getCvText(m.column_values?.find((c: any) => c.id === 'color_mm8t2mn5' || c.id === 'color_mm8g45e8')) ||
      matchColByKeywords(m, [], ['type', 'categorie']) ||
      'Matériel';
    const status =
      getCvText(m.column_values?.find((c: any) => c.id === 'color_mm8dremb')) || 'En service';
    const serialNumber = matchColByKeywords(m, [], ['serie', 'serial', 'immat']);

    return {
      machineId: String(m.id),
      machineName: m.name,
      machineType,
      status,
      site: site || 'Non affecté / Dépôt',
      personne: personne || 'Non attribué',
      voiture: voiture || '—',
      serialNumber: serialNumber || '',
    };
  });
}

/**
 * Réassigne le numéro d'une machine détruite / sortie à une machine remplaçante du parc actif.
 * Renomme la machine remplaçante et archive l'ancienne ligne sur Liste des machines (5106585240).
 */
export async function reassignMachineNumber(
  destroyedMachineId: string,
  newMachineId: string,
  facilityNumber: string,
  replacementNewName: string
): Promise<{ success: boolean; error?: string }> {
  try {
    // 1. Renommer la nouvelle machine remplaçante avec le numéro Facility
    await (monday as any).api(
      `mutation RenameNewMachine($boardId: ID!, $itemId: ID!, $newName: String!) {
        change_simple_column_value(board_id: $boardId, item_id: $itemId, column_id: "name", value: $newName) {
          id
        }
      }`,
      {
        variables: {
          boardId: MAINTENANCE_BOARD_IDS.LISTE_MACHINES,
          itemId: newMachineId,
          newName: replacementNewName,
        },
      }
    );

    // 2. Renommer l'ancienne machine détruite pour indiquer son remplacement
    await (monday as any).api(
      `mutation ArchiveDestroyedMachine($boardId: ID!, $itemId: ID!, $newName: String!) {
        change_simple_column_value(board_id: $boardId, item_id: $itemId, column_id: "name", value: $newName) {
          id
        }
      }`,
      {
        variables: {
          boardId: MAINTENANCE_BOARD_IDS.LISTE_MACHINES,
          itemId: destroyedMachineId,
          newName: `[N°${facilityNumber} REMPLACÉ] Sortie`,
        },
      }
    );

    return { success: true };
  } catch (err: any) {
    console.error('Erreur réattribution numéro machine:', err);
    return { success: false, error: err?.message || 'Erreur réseau ou permission' };
  }
}

export const MACHINE_TYPE_OPTIONS = [
  'Autolaveuse',
  'Petite autolaveuse',
  'Monobrosse',
  'Aspirateur',
  'Balayeuse',
  'Nettoyeur haute pression',
  'Injecteur-extracteur / moquette',
  'Eau pure',
  'Souffleur / espaces verts',
  'Lave-linge / sèche-linge',
  'Batteries et chargeurs',
  'Pompe, compresseur, pulvérisateur',
  'Escabeau / échafaudage',
  'Nettoyeur vapeur',
  'Chariot / Manutention',
  'Autre / à vérifier',
] as const;

export const MACHINE_FREQUENCE_OPTIONS = [
  '1 fois par trimestre',
  '1 fois par mois',
  '2 fois par an',
  '1 fois par an',
] as const;

export const MACHINE_STATUS_OPTIONS = [
  'En service',
  'À vérifier',
  'En réparation',
  'Sortie',
] as const;

export const DEFAULT_MACHINE_SUPPLIERS = [
  'DIVERSEY/SOLENIS',
  'GECIDIC NILFISK',
  'NILFISK',
  'KARCHER',
  'DIVERSEY',
  'OSM (numatic)',
  'OSM (Unger)',
  'MECA GARDEN',
  'HAUTEUR 44',
  'BOMA',
  'FAIMAX',
  'ATLANTIC ENERGIE',
  'ROTOWASH France',
  'TIGA',
  'STYLE',
  'LECLERC AUTO',
  'PLANET MENAGER',
  'KAIVAC OSCI',
  'PLG',
  'HAAGA',
  'ECHO',
] as const;

export interface MachineBoardLabelOptions {
  sites: string[];
  serialNumbers: string[];
  fournisseurs: string[];
  supplierColumnType: 'status' | 'dropdown';
  counts: {
    sites: number;
    serialNumbers: number;
    fournisseurs: number;
    accessoires: number;
    observations: number;
  };
}

let cachedMachineLabelOptions: MachineBoardLabelOptions | null = null;
let cachedMachineLabelOptionsTs = 0;

function sanitizeDropdownLabel(raw: string): string {
  return (raw || '')
    .replace(/,/g, ' - ')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveCanonicalLabel(raw: string, existingLabels: string[]): string {
  const cleaned = sanitizeDropdownLabel(raw);
  if (!cleaned) return '';
  const target = cleaned
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const exact = existingLabels.find(
    (lbl) =>
      lbl
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '') === target
  );
  return exact ? exact.trim() : cleaned;
}

/**
 * Charge les étiquettes existantes sur Liste des machines (5106585240)
 * afin d'éviter les doublons de casse sur dropdown_mm8d4vj2 / dropdown_mm8dt337
 * et de proposer tous les fournisseurs et sites déjà créés sur Monday.
 */
export async function fetchMachineBoardLabelOptions(
  force: boolean = false
): Promise<MachineBoardLabelOptions> {
  const CACHE_TTL_MS = 10 * 60 * 1000;
  if (!force && cachedMachineLabelOptions && Date.now() - cachedMachineLabelOptionsTs < CACHE_TTL_MS) {
    return cachedMachineLabelOptions;
  }

  const fallback: MachineBoardLabelOptions = {
    sites: [],
    serialNumbers: [],
    fournisseurs: [...DEFAULT_MACHINE_SUPPLIERS],
    supplierColumnType: 'status',
    counts: {
      sites: 0,
      serialNumbers: 0,
      fournisseurs: DEFAULT_MACHINE_SUPPLIERS.length,
      accessoires: 0,
      observations: 0,
    },
  };

  try {
    const query = `
      query GetMachineBoardLabelOptions($boardId: [ID!]) {
        boards(ids: $boardId) {
          columns(ids: ["dropdown_mm8d4vj2", "dropdown_mm8dt337", "color_mm8db6k2", "color_mm8d1f5p", "color_mm8dzmk2"]) {
            id
            type
            settings_str
          }
        }
      }
    `;
    const res: any = await (monday as any).api(query, {
      variables: { boardId: [MAINTENANCE_BOARD_IDS.LISTE_MACHINES] },
    });

    const cols: Array<{ id: string; type?: string; settings_str?: string }> = res?.data?.boards?.[0]?.columns || [];
    const supplierCol = cols.find((c) => c.id === 'color_mm8db6k2');
    const supplierColumnType: 'status' | 'dropdown' =
      supplierCol?.type === 'dropdown' ? 'dropdown' : 'status';
    const extractLabels = (colId: string): string[] => {
      const col = cols.find((c) => c.id === colId);
      if (!col?.settings_str) return [];
      try {
        const parsed = JSON.parse(col.settings_str);
        const rawLabels = parsed?.labels;
        if (Array.isArray(rawLabels)) {
          return rawLabels
            .map((l: any) => String(l?.name ?? l?.label ?? '').trim())
            .filter(Boolean);
        }
        if (rawLabels && typeof rawLabels === 'object') {
          return Object.values(rawLabels)
            .map((v: any) => String(v || '').trim())
            .filter(Boolean);
        }
      } catch {}
      return [];
    };

    const sites = extractLabels('dropdown_mm8d4vj2');
    const serialNumbers = extractLabels('dropdown_mm8dt337');
    const fournisseurs = extractLabels('color_mm8db6k2');
    const accessoires = extractLabels('color_mm8d1f5p');
    const observations = extractLabels('color_mm8dzmk2');

    const result: MachineBoardLabelOptions = {
      sites,
      serialNumbers,
      fournisseurs: fournisseurs.length > 0 ? fournisseurs : [...DEFAULT_MACHINE_SUPPLIERS],
      supplierColumnType,
      counts: {
        sites: sites.length,
        serialNumbers: serialNumbers.length,
        fournisseurs: fournisseurs.length,
        accessoires: accessoires.length,
        observations: observations.length,
      },
    };
    cachedMachineLabelOptions = result;
    cachedMachineLabelOptionsTs = Date.now();
    return result;
  } catch (err) {
    console.warn('Erreur chargement des étiquettes Liste des machines:', err);
    return cachedMachineLabelOptions || fallback;
  }
}

/**
 * Extrait proprement le descriptif éditable d'une machine (colonne Texte long long_text_mm91kngw)
 * en préservant séparément l'éventuelle ligne technique [SORTIE|...] et en exposant les anciens champs
 * Accessoires (color_mm8d1f5p) et Observations (color_mm8dzmk2) sans risquer de saturer les 40 étiquettes Statut.
 */
export function extractMachineDescriptif(machine: Machine): {
  descriptif: string;
  exitLine: string;
  legacyAccessoires: string;
  legacyObservations: string;
  combinedDisplay: string;
} {
  const getTxt = (colId: string): string => {
    const col = machine.column_values?.find((c) => c.id === colId);
    const val = (col?.text || col?.display_value || '').trim();
    return val === '—' ? '' : val;
  };

  const rawLongText = getTxt('long_text_mm91kngw');
  const exitMatch = rawLongText.match(/\[SORTIE\|[^\]]*\][^\n]*/);
  const exitLine = exitMatch ? exitMatch[0].trim() : '';
  const descriptif = rawLongText.replace(/\[SORTIE\|[^\]]*\][^\n]*/g, '').trim();
  const legacyAccessoires = getTxt('color_mm8d1f5p');
  const legacyObservations = getTxt('color_mm8dzmk2');

  const parts: string[] = [];
  if (descriptif) parts.push(descriptif);
  if (legacyAccessoires && !descriptif.toLowerCase().includes(legacyAccessoires.toLowerCase())) {
    parts.push(`Accessoires : ${legacyAccessoires}`);
  }
  if (legacyObservations && !descriptif.toLowerCase().includes(legacyObservations.toLowerCase())) {
    parts.push(`Obs. : ${legacyObservations}`);
  }

  return {
    descriptif,
    exitLine,
    legacyAccessoires,
    legacyObservations,
    combinedDisplay: parts.join(' • '),
  };
}

export interface CreateMachineParams {
  name: string;
  type: string;
  serialNumber?: string;
  descriptif?: string;
  site?: string;
  statut?: string;
  frequence?: string;
  maintenancePreventive?: boolean;
  pastilleConforme?: boolean;
  heuresCompteur?: number;
  fournisseur?: string;
  dateAchat?: string;
  prixHt?: number;
  chantierId?: string | number; // ID optionnel résolu du Tableau complet chantier
  vehiculeId?: string | number; // ID optionnel résolu du Parc Véhicules
}

export interface UpdateMachineParams {
  machineId: string;
  previousName: string;
  name: string;
  type: string;
  serialNumber?: string;
  previousSerialNumber?: string;
  descriptif?: string;
  previousDescriptif?: string;
  existingExitLine?: string;
  site?: string;
  previousSite?: string;
  statut?: string;
  frequence?: string;
  maintenancePreventive?: boolean;
  pastilleConforme?: boolean;
  pastilleChanged?: boolean;
  fournisseur?: string;
  previousFournisseur?: string;
  dateAchat?: string;
  previousDateAchat?: string;
  prixHt?: number | null;
  previousPrixHt?: string;
  chantierId?: string | number | null;
  vehiculeId?: string | number | null;
}

/**
 * Cache mémoire pour les chantiers du Tableau complet chantier (1976599627)
 */
let cachedChantiersList: Array<{ id: string; name: string }> | null = null;
let cachedChantiersTs = 0;

/**
 * Cache mémoire pour les véhicules du Parc Véhicules (5092005027)
 */
let cachedVehiculesList: Array<{ id: string; name: string; immat: string; number: string }> | null = null;
let cachedVehiculesTs = 0;

/**
 * Charge la liste des chantiers en cours du Tableau complet chantier (1976599627)
 * avec mise en cache mémoire de 10 minutes.
 */
export async function fetchChantiersList(
  force: boolean = false
): Promise<Array<{ id: string; name: string }>> {
  const CACHE_TTL_MS = 10 * 60 * 1000;
  if (!force && cachedChantiersList && Date.now() - cachedChantiersTs < CACHE_TTL_MS) {
    return cachedChantiersList;
  }

  try {
    const query = `
      query GetChantiersList($boardId: [ID!]) {
        boards(ids: $boardId) {
          items_page(limit: 500) {
            items {
              id
              name
            }
          }
        }
      }
    `;
    const res: any = await (monday as any).api(query, {
      variables: { boardId: [MAINTENANCE_BOARD_IDS.TABLEAU_COMPLET_CHANTIER] },
    });

    const items: any[] = res?.data?.boards?.[0]?.items_page?.items || [];
    const chantiers = items
      .map((it) => ({
        id: String(it.id),
        name: String(it.name || '').trim(),
      }))
      .filter((c) => Boolean(c.name));

    if (chantiers.length > 0) {
      cachedChantiersList = chantiers;
      cachedChantiersTs = Date.now();
    }
    return chantiers;
  } catch (err) {
    console.warn('Erreur chargement chantiers pour liaison machine:', err);
    return cachedChantiersList || [];
  }
}

/**
 * Charge la liste des véhicules du Parc Véhicules (5092005027)
 * avec mise en cache mémoire de 10 minutes (100 % dynamique via API Monday).
 */
export async function fetchVehiculesList(
  force: boolean = false
): Promise<Array<{ id: string; name: string; immat: string; number: string }>> {
  const CACHE_TTL_MS = 10 * 60 * 1000;
  if (!force && cachedVehiculesList && cachedVehiculesList.length > 0 && Date.now() - cachedVehiculesTs < CACHE_TTL_MS) {
    return cachedVehiculesList;
  }

  try {
    const query = `
      query GetVehiculesList($boardId: [ID!]) {
        boards(ids: $boardId) {
          items_page(limit: 250) {
            items {
              id
              name
            }
          }
        }
      }
    `;
    const res: any = await (monday as any).api(query, {
      variables: { boardId: [MAINTENANCE_BOARD_IDS.PARC_VEHICULES] },
    });

    const items: any[] = res?.data?.boards?.[0]?.items_page?.items || [];
    const list = items
      .map((it) => {
        const name = String(it.name || '').trim();
        const numMatch = name.match(/#(\d+)/i) || name.match(/(\d+)/);
        const immatMatch = name.match(/([A-Z]{2}[-\s]?[0-9]{3}[-\s]?[A-Z]{2})/i);
        return {
          id: String(it.id),
          name,
          number: numMatch ? numMatch[1] : '',
          immat: immatMatch ? immatMatch[1].replace(/\s+/g, '-').toUpperCase() : '',
        };
      })
      .filter((v) => Boolean(v.name));

    if (list.length > 0) {
      cachedVehiculesList = list;
      cachedVehiculesTs = Date.now();
      return list;
    }
  } catch (err) {
    console.warn('Erreur chargement véhicules via API Monday:', err);
  }

  return cachedVehiculesList || [];
}

/**
 * Normalise une chaîne pour comparaison souple (minuscules, sans accents, sans ponctuation)
 */
export function normalizeChantierName(str: string): string {
  return (str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Recherche une correspondance intelligente entre un libellé de site saisi/sélectionné
 * et les chantiers du Tableau complet chantier.
 */
export function findMatchingChantier(
  siteName: string,
  chantiers: Array<{ id: string; name: string }>
): { id: string; name: string } | null {
  if (!siteName || !siteName.trim() || !chantiers || chantiers.length === 0) return null;

  const rawSite = siteName.trim();
  const normSite = normalizeChantierName(rawSite);
  if (!normSite || normSite.length < 2) return null;

  // Si c'est un véhicule ou groupe facility général, ne pas lier de chantier
  if (
    normSite.startsWith('vehicule') ||
    normSite.startsWith('voiture') ||
    normSite === 'groupe facility' ||
    normSite.includes('machine de pret')
  ) {
    return null;
  }

  // 1. Correspondance exacte normalisée
  const exact = chantiers.find((c) => normalizeChantierName(c.name) === normSite);
  if (exact) return exact;

  // 2. L'un contient l'autre si taille significative (>= 4 caractères)
  if (normSite.length >= 4) {
    const foundChantierContains = chantiers.find((c) => {
      const nc = normalizeChantierName(c.name);
      return nc.length >= 4 && (nc.includes(normSite) || normSite.includes(nc));
    });
    if (foundChantierContains) return foundChantierContains;
  }

  return null;
}

/**
 * Recherche une correspondance intelligente entre un libellé de site (ex: "VEHICULE N°17", "Vehicule N°12 (Christophe)", "vehicule 32")
 * et les véhicules du Parc Véhicules (ex: "#12 | ET-662-KF", "#17 | FD-597-LD").
 */
export function findMatchingVehicule(
  siteName: string,
  vehicules: Array<{ id: string; name: string; immat: string; number: string }>
): { id: string; name: string } | null {
  if (!siteName || !siteName.trim() || !Array.isArray(vehicules) || vehicules.length === 0) return null;

  const raw = siteName.trim();
  const norm = normalizeChantierName(raw);

  // Vérifier si la saisie fait référence à un véhicule
  const isVehiculeKeyword =
    norm.includes('vehicule') ||
    norm.includes('voiture') ||
    norm.includes('camion') ||
    norm.includes('fourgon') ||
    /^n\s*\d+/.test(norm) ||
    /^#\d+/.test(raw) ||
    norm.startsWith('v ');

  if (!isVehiculeKeyword) {
    // Vérifier si une immatriculation explicite est présente
    const immatMatch = raw.match(/([A-Z]{2}[-\s]?[0-9]{3}[-\s]?[A-Z]{2})/i);
    if (immatMatch) {
      const targetImmat = immatMatch[1].replace(/[\s-]+/g, '').toUpperCase();
      const byImmat = vehicules.find(
        (v) => v.immat && v.immat.replace(/[\s-]+/g, '').toUpperCase() === targetImmat
      );
      if (byImmat) return byImmat;
    }
    return null;
  }

  // Extraire le numéro de véhicule (ex: "VEHICULE N°17" => 17, "Vehicule 12 (Christophe)" => 12, "vehicule 32" => 32)
  const numMatch = raw.match(/(?:vehicule|voiture|camion|fourgon|v|#)?\s*(?:n[°o.]?)?\s*(\d{1,3})/i);
  if (numMatch && numMatch[1]) {
    const targetNum = String(parseInt(numMatch[1], 10));
    const byNum = vehicules.find((v) => v.number === targetNum);
    if (byNum) return byNum;
  }

  // Vérifier par immatriculation si présente dans le texte
  const immatMatch = raw.match(/([A-Z]{2}[-\s]?[0-9]{3}[-\s]?[A-Z]{2})/i);
  if (immatMatch) {
    const targetImmat = immatMatch[1].replace(/[\s-]+/g, '').toUpperCase();
    const byImmat = vehicules.find(
      (v) => v.immat && v.immat.replace(/[\s-]+/g, '').toUpperCase() === targetImmat
    );
    if (byImmat) return byImmat;
  }

  return null;
}

/**
 * Crée une nouvelle machine directement sur le tableau Liste des machines (5106585240)
 * dans le groupe actif "Liste des machines en cours d'utilisation".
 * Connecte automatiquement la colonne Chantier (board_relation_mm8gxh6a) si le site correspond,
 * OU la colonne Véhicule (board_relation_mm8g8yw0) si c'est un véhicule !
 *
 * NOTE TECHNIQUE MONDAY : Monday rejette les colonnes de type board_relation lors de create_item.
 * La liaison s'effectue en 2 étapes garanties : création de l'item puis change_multiple_column_values.
 */
export async function createNewMachine(
  params: CreateMachineParams
): Promise<{
  success: boolean;
  id?: string;
  error?: string;
  linkedChantier?: string;
  linkedVehicule?: string;
  appliedSite?: string;
  supplierFallbackToDescriptif?: boolean;
}> {
  try {
    // Résolution canonique des étiquettes existantes pour éviter les doublons de casse
    const labelOpts = await fetchMachineBoardLabelOptions().catch(() => null);

    const colValues: Record<string, any> = {
      color_mm8t2mn5: { label: params.type || 'Autolaveuse' },
      color_mm8dremb: { label: params.statut || 'En service' },
      color_mm8t3v6z: { label: params.frequence || '1 fois par trimestre' },
      color_mm91vxtj: { label: params.pastilleConforme !== false ? 'Conforme' : 'Non conforme' },
    };

    if (params.maintenancePreventive !== false) {
      colValues.boolean_mm8tv8zy = { checked: 'true' };
    }

    let appliedSite = '';
    if (params.site && params.site.trim() && params.site.trim() !== '—') {
      appliedSite = resolveCanonicalLabel(params.site, labelOpts?.sites || []);
      if (appliedSite) {
        colValues.dropdown_mm8d4vj2 = { labels: [appliedSite] };
      }
    }

    if (params.serialNumber && params.serialNumber.trim()) {
      const cleanSerial = resolveCanonicalLabel(params.serialNumber, labelOpts?.serialNumbers || []);
      if (cleanSerial) {
        colValues.dropdown_mm8dt337 = { labels: [cleanSerial] };
      }
    }

    let finalDescriptif = (params.descriptif || '').trim();
    let supplierFallbackToDescriptif = false;
    let pendingSupplierForFallback = '';

    if (params.fournisseur && params.fournisseur.trim()) {
      const existingSuppliers = labelOpts?.fournisseurs || [];
      const canonicalSupplier = resolveCanonicalLabel(params.fournisseur, existingSuppliers);
      if (canonicalSupplier) {
        const isDropdown = labelOpts?.supplierColumnType === 'dropdown';
        const alreadyExists = existingSuppliers.some(
          (s) => normalizeChantierName(s) === normalizeChantierName(canonicalSupplier)
        );
        const isStatusFull = !isDropdown && !alreadyExists && (labelOpts?.counts?.fournisseurs || 0) >= 40;

        if (isStatusFull) {
          supplierFallbackToDescriptif = true;
          if (!finalDescriptif.toLowerCase().includes(canonicalSupplier.toLowerCase())) {
            finalDescriptif = [finalDescriptif, `Fournisseur : ${canonicalSupplier}`].filter(Boolean).join('\n');
          }
        } else {
          pendingSupplierForFallback = canonicalSupplier;
          colValues.color_mm8db6k2 = isDropdown
            ? { labels: [canonicalSupplier] }
            : { label: canonicalSupplier };
        }
      }
    }

    if (finalDescriptif) {
      colValues.long_text_mm91kngw = { text: finalDescriptif };
    }

    if (params.dateAchat && /^\d{4}-\d{2}-\d{2}$/.test(params.dateAchat.trim())) {
      colValues.date_mm8dgqfj = { date: params.dateAchat.trim() };
    }

    if (params.prixHt !== undefined && params.prixHt !== null && !Number.isNaN(params.prixHt)) {
      colValues.numeric_mm8dwtc0 = String(params.prixHt);
    }

    if (params.heuresCompteur !== undefined && !Number.isNaN(params.heuresCompteur)) {
      colValues.numeric_mm8v97ja = String(params.heuresCompteur);
    }

    let linkedChantierName: string | undefined;
    let linkedVehiculeName: string | undefined;
    let targetChantierId = params.chantierId ? String(params.chantierId) : undefined;
    let targetVehiculeId = params.vehiculeId ? String(params.vehiculeId) : undefined;

    // Résolution automatique (véhicule d'abord, y compris par plaque ou #, puis chantier)
    if (appliedSite) {
      if (!targetVehiculeId && !targetChantierId) {
        try {
          const vehicules = await fetchVehiculesList();
          const matchedVeh = findMatchingVehicule(appliedSite, vehicules);
          if (matchedVeh) {
            targetVehiculeId = matchedVeh.id;
            linkedVehiculeName = matchedVeh.name;
          }
        } catch (vErr) {
          console.warn('Erreur résolution véhicule automatique:', vErr);
        }
      }
      if (!targetVehiculeId && !targetChantierId) {
        try {
          const chantiers = await fetchChantiersList();
          const matched = findMatchingChantier(appliedSite, chantiers);
          if (matched) {
            targetChantierId = matched.id;
            linkedChantierName = matched.name;
          }
        } catch (matchErr) {
          console.warn('Erreur résolution chantier automatique:', matchErr);
        }
      }
    }

    const mutation = `
      mutation CreateParcMachine($boardId: ID!, $groupId: String, $itemName: String!, $columnValues: JSON!) {
        create_item(
          board_id: $boardId,
          group_id: $groupId,
          item_name: $itemName,
          column_values: $columnValues,
          create_labels_if_missing: true
        ) {
          id
          name
        }
      }
    `;

    // 1. Création initiale garantie de l'élément (sans relations car Monday refuse board_relation dans create_item)
    let res: any = await (monday as any).api(mutation, {
      variables: {
        boardId: MAINTENANCE_BOARD_IDS.LISTE_MACHINES,
        groupId: 'topics', // Liste des machines en cours d'utilisation
        itemName: params.name.trim(),
        columnValues: JSON.stringify(colValues),
      },
    });

    let newId = res?.data?.create_item?.id ? String(res.data.create_item.id) : null;

    // Filet de sécurité automatique si la colonne Statut Fournisseur atteint 40/40 côté Monday :
    // on relance sans bloquer en basculant le fournisseur dans le Descriptif (Texte long illimité) !
    if (!newId && pendingSupplierForFallback && colValues.color_mm8db6k2) {
      const errTxt = formatMondayError(res).toLowerCase();
      if (errTxt.includes('label') || errTxt.includes('limit') || errTxt.includes('status') || errTxt.includes('40')) {
        delete colValues.color_mm8db6k2;
        supplierFallbackToDescriptif = true;
        if (!finalDescriptif.toLowerCase().includes(pendingSupplierForFallback.toLowerCase())) {
          finalDescriptif = [finalDescriptif, `Fournisseur : ${pendingSupplierForFallback}`]
            .filter(Boolean)
            .join('\n');
        }
        colValues.long_text_mm91kngw = { text: finalDescriptif };
        res = await (monday as any).api(mutation, {
          variables: {
            boardId: MAINTENANCE_BOARD_IDS.LISTE_MACHINES,
            groupId: 'topics',
            itemName: params.name.trim(),
            columnValues: JSON.stringify(colValues),
          },
        });
        newId = res?.data?.create_item?.id ? String(res.data.create_item.id) : null;
      }
    }

    if (!newId) {
      return { success: false, error: formatMondayError(res) };
    }

    // 2. Liaison automatique des relations via change_multiple_column_values
    const relationValues: Record<string, any> = {};
    if (targetChantierId && /^\d+$/.test(targetChantierId)) {
      relationValues.board_relation_mm8gxh6a = { item_ids: [Number(targetChantierId)] };
    }
    if (targetVehiculeId && /^\d+$/.test(targetVehiculeId)) {
      relationValues.board_relation_mm8g8yw0 = { item_ids: [Number(targetVehiculeId)] };
    }

    if (Object.keys(relationValues).length > 0) {
      try {
        const linkMutation = `
          mutation LinkParcRelations($boardId: ID!, $itemId: ID!, $colValues: JSON!) {
            change_multiple_column_values(
              board_id: $boardId,
              item_id: $itemId,
              column_values: $colValues
            ) {
              id
            }
          }
        `;
        await (monday as any).api(linkMutation, {
          variables: {
            boardId: MAINTENANCE_BOARD_IDS.LISTE_MACHINES,
            itemId: newId,
            colValues: JSON.stringify(relationValues),
          },
        });
      } catch (linkErr) {
        console.warn('Erreur lors de la liaison board_relation après création:', linkErr);
      }
    }

    cachedMachineLabelOptions = null;
    clearErpApiCache();

    return {
      success: true,
      id: newId,
      linkedChantier: linkedChantierName,
      linkedVehicule: linkedVehiculeName,
      appliedSite: appliedSite || undefined,
      supplierFallbackToDescriptif,
    };
  } catch (err: any) {
    console.error('Erreur création nouvelle machine:', err);
    return { success: false, error: err?.message || 'Erreur réseau ou permission' };
  }
}

/**
 * Met à jour la fiche complète d'une machine existante sur Liste des machines (5106585240) :
 * légende (nom), N° de série, descriptif / remarques (long_text_mm91kngw en préservant [SORTIE|...]),
 * type, site d'affectation (+ liaisons Chantier / Véhicule), statut, fréquence, pastille, infos achat.
 */
export async function updateMachineDetails(
  params: UpdateMachineParams
): Promise<{ success: boolean; error?: string; appliedSite?: string; supplierFallbackToDescriptif?: boolean }> {
  try {
    const cleanName = params.name.trim();
    if (!cleanName) {
      return { success: false, error: 'La légende / le nom de la machine ne peut pas être vide.' };
    }

    const labelOpts = await fetchMachineBoardLabelOptions().catch(() => null);

    // 1. Renommage sécurisé si la légende a changé
    if (cleanName !== params.previousName.trim()) {
      const renameRes: any = await (monday as any).api(
        `mutation RenameParcMachine($boardId: ID!, $itemId: ID!, $newName: String!) {
          change_simple_column_value(
            board_id: $boardId,
            item_id: $itemId,
            column_id: "name",
            value: $newName
          ) {
            id
            name
          }
        }`,
        {
          variables: {
            boardId: MAINTENANCE_BOARD_IDS.LISTE_MACHINES,
            itemId: params.machineId,
            newName: cleanName,
          },
        }
      );
      if (!renameRes?.data?.change_simple_column_value?.id) {
        return { success: false, error: formatMondayError(renameRes) };
      }
    }

    // 2. Préparation des valeurs de colonnes (syntaxe d'effacement propre par type Monday, sans écraser inutilement les champs vides)
    const colValues: Record<string, any> = {
      color_mm8t2mn5: { label: params.type || 'Autolaveuse' },
      color_mm8dremb: { label: params.statut || 'En service' },
      color_mm8t3v6z: { label: params.frequence || '1 fois par trimestre' },
      boolean_mm8tv8zy: params.maintenancePreventive ? { checked: 'true' } : null,
    };

    // Pastille Facility : ne modifier que si déjà renseignée ou explicitement modifiée par l'utilisateur
    if (params.pastilleChanged !== false) {
      colValues.color_mm91vxtj = { label: params.pastilleConforme !== false ? 'Conforme' : 'Non conforme' };
    }

    // N° de série (dropdown_mm8dt337)
    if (params.serialNumber !== undefined) {
      const cleanSerial = resolveCanonicalLabel(params.serialNumber, labelOpts?.serialNumbers || []);
      const hadSerial = Boolean((params.previousSerialNumber || '').trim());
      if (cleanSerial) {
        colValues.dropdown_mm8dt337 = { labels: [cleanSerial] };
      } else if (hadSerial) {
        colValues.dropdown_mm8dt337 = {};
      }
    }

    // Site d'affectation (dropdown_mm8d4vj2)
    let appliedSite = '';
    if (params.site !== undefined) {
      const rawSite = params.site.trim() === '—' ? '' : params.site.trim();
      appliedSite = rawSite ? resolveCanonicalLabel(rawSite, labelOpts?.sites || []) : '';
      const hadSite = Boolean((params.previousSite || '').trim() && (params.previousSite || '').trim() !== '—');
      if (appliedSite) {
        colValues.dropdown_mm8d4vj2 = { labels: [appliedSite] };
      } else if (hadSite) {
        colValues.dropdown_mm8d4vj2 = {};
      }
    }

    // Descriptif / Remarques (long_text_mm91kngw) + Fournisseur (avec filet de sécurité auto 40/40)
    let cleanDesc = (params.descriptif ?? '').trim();
    const exitLine = (params.existingExitLine || '').trim();
    const hadDesc = Boolean((params.previousDescriptif || '').trim() || exitLine);
    let supplierFallbackToDescriptif = false;
    let pendingSupplierForFallback = '';

    // Infos achat optionnelles (Fournisseur compatible Statut ET Menu déroulant + bascule auto si 40/40)
    if (params.fournisseur !== undefined) {
      const existingSuppliers = labelOpts?.fournisseurs || [];
      const cleanSupplier = resolveCanonicalLabel(params.fournisseur, existingSuppliers);
      const hadSupplier = Boolean((params.previousFournisseur || '').trim());
      if (cleanSupplier) {
        const isDropdown = labelOpts?.supplierColumnType === 'dropdown';
        const alreadyExists = existingSuppliers.some(
          (s) => normalizeChantierName(s) === normalizeChantierName(cleanSupplier)
        );
        const isStatusFull = !isDropdown && !alreadyExists && (labelOpts?.counts?.fournisseurs || 0) >= 40;

        if (isStatusFull) {
          supplierFallbackToDescriptif = true;
          if (!cleanDesc.toLowerCase().includes(cleanSupplier.toLowerCase())) {
            cleanDesc = [cleanDesc, `Fournisseur : ${cleanSupplier}`].filter(Boolean).join('\n');
          }
        } else {
          pendingSupplierForFallback = cleanSupplier;
          colValues.color_mm8db6k2 = isDropdown
            ? { labels: [cleanSupplier] }
            : { label: cleanSupplier };
        }
      } else if (hadSupplier) {
        colValues.color_mm8db6k2 = {};
      }
    }

    if (params.descriptif !== undefined || supplierFallbackToDescriptif) {
      const combined = [exitLine, cleanDesc].filter(Boolean).join('\n');
      if (combined) {
        colValues.long_text_mm91kngw = { text: combined };
      } else if (hadDesc) {
        colValues.long_text_mm91kngw = { text: '' };
      }
    }

    if (params.dateAchat !== undefined) {
      const d = params.dateAchat.trim();
      const hadDate = Boolean((params.previousDateAchat || '').trim());
      if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
        colValues.date_mm8dgqfj = { date: d };
      } else if (hadDate) {
        colValues.date_mm8dgqfj = {};
      }
    }

    if (params.prixHt !== undefined) {
      const hadPrix = Boolean((params.previousPrixHt || '').trim());
      if (params.prixHt !== null && !Number.isNaN(params.prixHt)) {
        colValues.numeric_mm8dwtc0 = String(params.prixHt);
      } else if (hadPrix) {
        colValues.numeric_mm8dwtc0 = '';
      }
    }

    // Mise à jour des liaisons Chantier / Véhicule uniquement si le site a réellement changé
    const siteChanged =
      (params.previousSite || '').trim().toLowerCase() !== (appliedSite || '').trim().toLowerCase();
    if (siteChanged) {
      let targetChantierId =
        params.chantierId && /^\d+$/.test(String(params.chantierId)) ? String(params.chantierId) : '';
      let targetVehiculeId =
        params.vehiculeId && /^\d+$/.test(String(params.vehiculeId)) ? String(params.vehiculeId) : '';

      if (appliedSite && !targetVehiculeId && !targetChantierId) {
        try {
          const vehicules = await fetchVehiculesList();
          const mv = findMatchingVehicule(appliedSite, vehicules);
          if (mv) targetVehiculeId = mv.id;
        } catch {}
        if (!targetVehiculeId) {
          try {
            const chantiers = await fetchChantiersList();
            const mc = findMatchingChantier(appliedSite, chantiers);
            if (mc) targetChantierId = mc.id;
          } catch {}
        }
      }

      if (targetVehiculeId) {
        colValues.board_relation_mm8g8yw0 = { item_ids: [Number(targetVehiculeId)] };
        colValues.board_relation_mm8gxh6a = { item_ids: [] };
      } else if (targetChantierId) {
        colValues.board_relation_mm8gxh6a = { item_ids: [Number(targetChantierId)] };
        colValues.board_relation_mm8g8yw0 = { item_ids: [] };
      } else {
        colValues.board_relation_mm8gxh6a = { item_ids: [] };
        colValues.board_relation_mm8g8yw0 = { item_ids: [] };
      }
    }

    let res: any = await (monday as any).api(
      `mutation UpdateParcMachineDetails($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
        change_multiple_column_values(
          board_id: $boardId,
          item_id: $itemId,
          column_values: $columnValues,
          create_labels_if_missing: true
        ) {
          id
        }
      }`,
      {
        variables: {
          boardId: MAINTENANCE_BOARD_IDS.LISTE_MACHINES,
          itemId: params.machineId,
          columnValues: JSON.stringify(colValues),
        },
      }
    );

    // Filet de sécurité automatique si la colonne Statut Fournisseur bloque à 40/40
    if (!res?.data?.change_multiple_column_values?.id && pendingSupplierForFallback && colValues.color_mm8db6k2) {
      const errTxt = formatMondayError(res).toLowerCase();
      if (errTxt.includes('label') || errTxt.includes('limit') || errTxt.includes('status') || errTxt.includes('40')) {
        delete colValues.color_mm8db6k2;
        supplierFallbackToDescriptif = true;
        if (!cleanDesc.toLowerCase().includes(pendingSupplierForFallback.toLowerCase())) {
          cleanDesc = [cleanDesc, `Fournisseur : ${pendingSupplierForFallback}`].filter(Boolean).join('\n');
        }
        const combined = [exitLine, cleanDesc].filter(Boolean).join('\n');
        colValues.long_text_mm91kngw = { text: combined };
        res = await (monday as any).api(
          `mutation UpdateParcMachineDetailsFallback($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
            change_multiple_column_values(
              board_id: $boardId,
              item_id: $itemId,
              column_values: $columnValues,
              create_labels_if_missing: true
            ) {
              id
            }
          }`,
          {
            variables: {
              boardId: MAINTENANCE_BOARD_IDS.LISTE_MACHINES,
              itemId: params.machineId,
              columnValues: JSON.stringify(colValues),
            },
          }
        );
      }
    }

    if (!res?.data?.change_multiple_column_values?.id) {
      return { success: false, error: formatMondayError(res) };
    }

    // Si le statut passe à "Sortie", déplacer vers "Machines sortie" ; sinon maintenir dans le groupe actif "topics"
    if (params.statut) {
      const targetGroupId = params.statut.toLowerCase().includes('sortie') ? 'group_mm91aq02' : 'topics';
      try {
        await (monday as any).api(
          `mutation SyncMachineGroupOnEdit($itemId: ID!, $groupId: String!) {
            move_item_to_group(item_id: $itemId, group_id: $groupId) {
              id
            }
          }`,
          {
            variables: {
              itemId: params.machineId,
              groupId: targetGroupId,
            },
          }
        );
      } catch (grpErr) {
        console.warn('Erreur synchronisation groupe lors de la modification machine:', grpErr);
      }
    }

    cachedMachineLabelOptions = null;
    clearErpApiCache();

    return { success: true, appliedSite: appliedSite || undefined, supplierFallbackToDescriptif };
  } catch (err: any) {
    console.error('Erreur mise à jour machine:', err);
    return { success: false, error: err?.message || 'Erreur réseau ou permission' };
  }
}

/**
 * Archive (supprime du parc actif) une machine sur Monday (Liste des machines)
 * et archive optionnellement ses tickets de réparation encore ouverts pour garder le plan d'action propre.
 */
export async function archiveMachineFromParc(
  machineId: string,
  extraItemIdsToArchive: string[] = []
): Promise<{ success: boolean; archivedExtra: number; error?: string }> {
  try {
    const res: any = await (monday as any).api(
      `mutation ArchiveMachine($itemId: ID!) {
        archive_item(item_id: $itemId) {
          id
        }
      }`,
      {
        variables: { itemId: machineId },
      }
    );

    if (!res?.data?.archive_item?.id) {
      return { success: false, archivedExtra: 0, error: formatMondayError(res) };
    }

    let archivedExtra = 0;
    for (const extraId of extraItemIdsToArchive) {
      if (!extraId) continue;
      try {
        const tRes: any = await (monday as any).api(
          `mutation ArchiveLinkedItem($itemId: ID!) {
            archive_item(item_id: $itemId) {
              id
            }
          }`,
          {
            variables: { itemId: extraId },
          }
        );
        if (tRes?.data?.archive_item?.id) archivedExtra++;
      } catch {
        // continue même si un élément a déjà été archivé
      }
    }

    clearErpApiCache();
    return { success: true, archivedExtra };
  } catch (err: any) {
    console.error('Erreur suppression/archivage machine:', err);
    return { success: false, archivedExtra: 0, error: err?.message || 'Erreur réseau ou permission' };
  }
}

// =========================================================================
// TRAÇABILITÉ DES MACHINES SORTIES DU PARC (SANS PERTE DE DONNÉES)
// =========================================================================
export interface MachineExitRecord {
  date: string; // YYYY-MM-DD
  reason: string;
  author: string;
  comment: string;
}

export function parseMachineExitInfo(text?: string | null): MachineExitRecord | null {
  if (!text) return null;
  const match = text.match(/\[SORTIE\|(\d{4}-\d{2}-\d{2})\|([^|\]]*)\|([^|\]]*)\]\s*([\s\S]*?)(?=\n\[|$)/);
  if (!match) return null;
  return {
    date: match[1].trim(),
    reason: match[2].trim() || 'Sortie du parc',
    author: match[3].trim() || 'Christophe',
    comment: match[4].trim(),
  };
}

export async function markMachineAsExited(params: {
  machineId: string;
  machineName: string;
  reason: string;
  exitDate: string; // YYYY-MM-DD
  author: string;
  comment?: string;
  existingNote?: string;
  extraItemIdsToArchive?: string[];
}): Promise<{ success: boolean; archivedExtra: number; error?: string }> {
  try {
    const machineCols = await ensureHubBoardColumns(MAINTENANCE_BOARD_IDS.LISTE_MACHINES, MACHINE_HUB_SPECS);
    const cleanReason = (params.reason || 'Hors service').replace(/[|\[\]]/g, '').trim();
    const cleanAuthor = (params.author || 'Christophe').replace(/[|\[\]]/g, '').trim();
    const cleanComment = (params.comment || '').trim();
    const tagLine = `[SORTIE|${params.exitDate}|${cleanReason}|${cleanAuthor}] ${cleanComment}`.trim();
    const prevNote = (params.existingNote || '').replace(/\[SORTIE\|[^\]]*\][^\n]*/g, '').trim();
    const combinedNote = prevNote ? `${tagLine}\n${prevNote}` : tagLine;

    const colUpdates: Record<string, any> = {
      color_mm8dremb: { label: 'Sortie' },
      boolean_mm8tv8zy: null, // Retire de la maintenance préventive active
    };
    if (machineCols.remarqueResp) {
      colUpdates[machineCols.remarqueResp] = { text: combinedNote };
    }
    if (machineCols.prochaineRevisite) {
      colUpdates[machineCols.prochaineRevisite] = null;
    }

    const res: any = await (monday as any).api(
      `mutation MarkMachineExited($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
        change_multiple_column_values(
          board_id: $boardId,
          item_id: $itemId,
          column_values: $columnValues,
          create_labels_if_missing: true
        ) {
          id
        }
      }`,
      {
        variables: {
          boardId: MAINTENANCE_BOARD_IDS.LISTE_MACHINES,
          itemId: params.machineId,
          columnValues: JSON.stringify(colUpdates),
        },
      }
    );

    if (!res?.data?.change_multiple_column_values?.id) {
      return { success: false, archivedExtra: 0, error: formatMondayError(res) };
    }

    // Trace permanente dans l'historique d'activité Monday de la machine
    try {
      const updateHtml =
        `🚪 <b>Machine sortie du parc le ${params.exitDate}</b><br>` +
        `<b>Motif :</b> ${cleanReason}<br>` +
        `<b>Déclarée par :</b> ${cleanAuthor}<br>` +
        (cleanComment ? `<b>Précisions :</b> ${cleanComment}` : '');
      await (monday as any).api(
        `mutation LogMachineExit($itemId: ID!, $body: String!) {
          create_update(item_id: $itemId, body: $body) { id }
        }`,
        { variables: { itemId: params.machineId, body: updateHtml } }
      );
    } catch {}

    let archivedExtra = 0;
    for (const extraId of params.extraItemIdsToArchive || []) {
      if (!extraId) continue;
      try {
        const tRes: any = await (monday as any).api(
          `mutation ArchiveLinkedOnExit($itemId: ID!) { archive_item(item_id: $itemId) { id } }`,
          { variables: { itemId: extraId } }
        );
        if (tRes?.data?.archive_item?.id) archivedExtra++;
      } catch {}
    }

    clearErpApiCache();
    return { success: true, archivedExtra };
  } catch (err: any) {
    console.error('Erreur sortie machine:', err);
    return { success: false, archivedExtra: 0, error: err?.message || 'Erreur réseau ou permission' };
  }
}

// =========================================================================
// GESTION DYNAMIQUE DU RÉFÉRENTIEL POINTS DE CONTRÔLE (5107261391)
// =========================================================================
export function resolveReferentielGroupForType(machineType: string): { groupId: string; groupLabel: string } {
  const t = (machineType || '').toLowerCase();
  if (t.includes('autolaveuse')) return { groupId: 'group_mm8td794', groupLabel: 'Autolaveuse' };
  if (t.includes('monobrosse') || t.includes('balayeuse')) return { groupId: 'group_mm8tcssq', groupLabel: 'Monobrosse' };
  if (t.includes('aspirateur') || t.includes('injecteur') || t.includes('moquette')) return { groupId: 'group_mm8t56kz', groupLabel: 'Aspirateur eau et poussière' };
  if (t.includes('haute pression') || t.includes('hp') || t.includes('vapeur') || t.includes('pompe') || t.includes('pulvérisateur') || t.includes('eau pure') || t.includes('nettoyeur')) {
    return { groupId: 'group_mm8tket6', groupLabel: 'Nettoyeur' };
  }
  if (t.includes('chariot') || t.includes('manutention') || t.includes('escabeau') || t.includes('échafaudage')) {
    return { groupId: 'group_mm8tkaq1', groupLabel: 'Chariot / Manutention' };
  }
  return { groupId: 'group_mm8td794', groupLabel: 'Autolaveuse' };
}

export async function addReferentielPoint(params: {
  groupId: string;
  name: string;
  categories: { controle: boolean; nettoyage: boolean; usee: boolean; cassee: boolean };
}): Promise<{ success: boolean; id?: string; error?: string }> {
  const cleanName = params.name.trim();
  if (!cleanName) return { success: false, error: 'Libellé du point requis.' };

  try {
    const colValues: Record<string, any> = {
      boolean_mm91wwvc: params.categories.controle ? { checked: 'true' } : null,
      boolean_mm91v5z4: params.categories.nettoyage ? { checked: 'true' } : null,
      boolean_mm91sxs9: params.categories.usee ? { checked: 'true' } : null,
      boolean_mm91j2tp: params.categories.cassee ? { checked: 'true' } : null,
    };

    const res: any = await (monday as any).api(
      `mutation AddRefPoint($boardId: ID!, $groupId: String!, $name: String!, $cv: JSON!) {
        create_item(board_id: $boardId, group_id: $groupId, item_name: $name, column_values: $cv) {
          id
          name
        }
      }`,
      {
        variables: {
          boardId: MAINTENANCE_BOARD_IDS.REFERENTIEL_POINTS,
          groupId: params.groupId,
          name: cleanName,
          cv: JSON.stringify(colValues),
        },
      }
    );

    const id = res?.data?.create_item?.id ? String(res.data.create_item.id) : undefined;
    if (!id) return { success: false, error: formatMondayError(res) };

    cachedReferentielPoints = null;
    clearErpApiCache();
    try {
      localStorage.removeItem('parc_referentiel_cache_v1');
      localStorage.removeItem('parc_referentiel_ts_v1');
    } catch {}
    return { success: true, id };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erreur lors de la création du point.' };
  }
}

export async function archiveReferentielPoint(itemId: string): Promise<{ success: boolean; error?: string }> {
  try {
    const res: any = await (monday as any).api(
      `mutation ArchiveRefPoint($itemId: ID!) { archive_item(item_id: $itemId) { id } }`,
      { variables: { itemId } }
    );
    if (!res?.data?.archive_item?.id) {
      return { success: false, error: formatMondayError(res) };
    }
    cachedReferentielPoints = null;
    clearErpApiCache();
    try {
      localStorage.removeItem('parc_referentiel_cache_v1');
      localStorage.removeItem('parc_referentiel_ts_v1');
    } catch {}
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erreur lors du retrait du point.' };
  }
}

// =========================================================================
// LISTE DES SALARIÉS (ENCHANTEMENT SALARIÉ 5108574616) & ALERTE VINCENT
// =========================================================================
export interface SalarieOption {
  id: string;
  name: string;
  phone: string;
  secteur: string;
  chantier: string;
  statut: string;
}

let cachedSalaries: { ts: number; list: SalarieOption[] } | null = null;

export async function fetchSalariesList(force = false): Promise<SalarieOption[]> {
  if (!force && cachedSalaries && Date.now() - cachedSalaries.ts < 10 * 60 * 1000) {
    return cachedSalaries.list;
  }
  try {
    const res: any = await (monday as any).api(
      `query GetSalariesForAlert($boardId: [ID!]) {
        boards(ids: $boardId) {
          items_page(limit: 500) {
            items {
              id
              name
              column_values(ids: ["text_mm9esavp", "color_mm9essp0", "text_mm9efgtq", "color_mm9ea1d9"]) {
                id
                text
              }
            }
          }
        }
      }`,
      { variables: { boardId: [MAINTENANCE_BOARD_IDS.LISTE_SALARIES] } }
    );
    const items: any[] = res?.data?.boards?.[0]?.items_page?.items || [];
    const list: SalarieOption[] = items
      .map((it) => {
        const getC = (id: string) => it.column_values?.find((c: any) => c.id === id)?.text?.trim() || '';
        return {
          id: String(it.id),
          name: String(it.name || '').trim(),
          phone: getC('text_mm9esavp'),
          secteur: getC('color_mm9essp0'),
          chantier: getC('text_mm9efgtq'),
          statut: getC('color_mm9ea1d9'),
        };
      })
      .filter((s) => Boolean(s.name) && s.statut.toLowerCase() !== 'sorti')
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'));

    cachedSalaries = { ts: Date.now(), list };
    return list;
  } catch (err) {
    console.warn('Erreur chargement liste salariés (5108574616):', err);
    return cachedSalaries?.list || [];
  }
}

export async function sendSalarieRuleAlert(params: {
  salarieName: string;
  salariePhone?: string;
  machineName: string;
  machineSite?: string;
  technicienName?: string;
  message: string;
  date: string; // YYYY-MM-DD
  file?: File | null;
  recipientMode?: 'vincent' | 'guillaume_test';
}): Promise<{ success: boolean; accompagnementId?: string; commId?: string; error?: string }> {
  const isTestMode = params.recipientMode === 'guillaume_test';
  const targetUserId = isTestMode ? '118562356' : '102108076'; // Guillaume Daniel (Test) vs Vincent RIVIERE
  const targetLabel = isTestMode ? 'Guillaume Daniel (Test)' : 'Vincent RIVIERE';
  const salName = params.salarieName.trim() || 'Salarié non précisé';
  const sender = params.technicienName?.trim() || 'Christophe';
  const site = params.machineSite?.trim() || 'Non précisé';
  const summary =
    `⚠️ ALERTE NON-RESPECT DES RÈGLES MATÉRIEL (Signalement Atelier)\n` +
    `• Salarié : ${salName}\n` +
    `• Machine : ${params.machineName}\n` +
    `• Site : ${site}\n` +
    `• Signalé par : ${sender} le ${params.date}\n\n` +
    `Détail constaté :\n${params.message.trim() || 'Règles d’entretien ou d’utilisation machine non respectées.'}`;

  let accompagnementId: string | undefined;
  let commId: string | undefined;

  // 1. Trace officielle dans Enchantement Salarié -> Accompagnements (5108574626)
  try {
    const colVals: Record<string, any> = {
      text_mm9eesg2: salName,
      date_mm9e39vd: { date: params.date },
      color_mm9echbq: { label: 'Entretien matériel' },
      long_text_mm9efr78: { text: summary },
      color_mm9epdm8: { label: 'Alerte Direction' },
    };
    if (params.salariePhone?.trim()) {
      colVals.text_mm9e4qyw = params.salariePhone.trim();
    }

    const r1: any = await (monday as any).api(
      `mutation CreateSalarieAlertTrace($boardId: ID!, $name: String!, $cv: JSON!) {
        create_item(board_id: $boardId, item_name: $name, column_values: $cv, create_labels_if_missing: true) {
          id
        }
      }`,
      {
        variables: {
          boardId: MAINTENANCE_BOARD_IDS.ACCOMPAGNEMENTS_SALARIES,
          name: `⚠️ Non-respect règles — ${salName} (${params.machineName})`.slice(0, 240),
          cv: JSON.stringify(colVals),
        },
      }
    );
    if (r1?.data?.create_item?.id) {
      accompagnementId = String(r1.data.create_item.id);
      if (params.file) {
        try {
          await uploadFileToMonday(accompagnementId, 'file_mm9e6pjq', params.file);
        } catch (fErr) {
          console.warn('Upload pièce jointe sur Accompagnements échoué:', fErr);
        }
      }
    }
  } catch (err) {
    console.warn('Erreur création trace Accompagnements Salarié:', err);
  }

  // 2. Alerte dans Communication animatrices (5044808167) à destination de Vincent RIVIERE (ou Guillaume en mode Test)
  try {
    const commTitle = `${isTestMode ? '[TEST Alerte Salarié → Guillaume]' : '[Alerte Salarié → Vincent]'} ${salName} (${params.machineName}) — ${params.message.trim() || 'Non-respect règles matériel'}`.slice(0, 240);
    const commCols: Record<string, any> = {
      color_mkzat86a: { label: targetLabel },
      date_mkwrkqy5: { date: params.date },
    };
    const r2: any = await (monday as any).api(
      `mutation CreateVincentCommAlert($boardId: ID!, $groupId: String!, $name: String!, $cv: JSON!) {
        create_item(board_id: $boardId, group_id: $groupId, item_name: $name, column_values: $cv, create_labels_if_missing: true) {
          id
        }
      }`,
      {
        variables: {
          boardId: MAINTENANCE_BOARD_IDS.COMMUNICATION_ANIMATRICES,
          groupId: COMMUNICATION_GROUP_ID,
          name: commTitle,
          cv: JSON.stringify(commCols),
        },
      }
    );
    if (r2?.data?.create_item?.id) {
      commId = String(r2.data.create_item.id);
      if (params.file) {
        try {
          await uploadFileToMonday(commId, 'file_mm98hfng', params.file);
        } catch (fErr) {
          console.warn('Upload pièce jointe sur Communication échoué:', fErr);
        }
      }
    }
  } catch (err) {
    console.warn('Erreur création alerte Communication Vincent:', err);
  }

  // 3. Notification native Monday (cloche PC + mobile) directement pour Vincent RIVIERE (ou Guillaume en mode Test)
  const targetId = accompagnementId || commId;
  if (targetId) {
    try {
      await (monday as any).api(
        `mutation NotifyVincentRule($userId: ID!, $targetId: ID!, $text: String!) {
          create_notification(user_id: $userId, target_id: $targetId, text: $text, target_type: Project) {
            text
          }
        }`,
        {
          variables: {
            userId: targetUserId,
            targetId,
            text: `${isTestMode ? '🧪 [TEST] ' : ''}⚠️ Alerte Atelier (${sender}) — ${salName} ne respecte pas les règles sur ${params.machineName} (${site}) : ${(params.message || 'Voir détail & pièce jointe').slice(0, 120)}`,
          },
        }
      );
    } catch (nErr) {
      console.warn('Erreur notification native:', nErr);
    }
  }

  return {
    success: Boolean(accompagnementId || commId),
    accompagnementId,
    commId,
    error: !accompagnementId && !commId ? 'Impossible de transmettre l’alerte salarié.' : undefined,
  };
}

/**
 * Efface ou reporte la date de Prochaine revisite (date_mm9195h2) sur Liste des machines (5106585240).
 */
export async function updateMachineRevisiteDate(
  machineId: string,
  nextDate: string | null
): Promise<{ success: boolean; error?: string }> {
  try {
    const colValues = JSON.stringify({
      date_mm9195h2: nextDate ? { date: nextDate } : null,
    });
    const res: any = await (monday as any).api(
      `mutation UpdateRevisite($boardId: ID!, $itemId: ID!, $cv: JSON!) {
        change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $cv) {
          id
        }
      }`,
      {
        variables: {
          boardId: MAINTENANCE_BOARD_IDS.LISTE_MACHINES,
          itemId: machineId,
          cv: colValues,
        },
      }
    );
    if (!res?.data?.change_multiple_column_values?.id) {
      return { success: false, error: formatMondayError(res) };
    }
    clearErpApiCache();
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Erreur mise à jour revisite.' };
  }
}




