import * as XLSX from 'xlsx';
import QRCode from 'qrcode';
import { bridgeFetch } from './bridgeFetch';

export const SANITAIRE_BRIDGE_BASE = 'https://d9981-service-29717078-ec134457.eu.monday.app';

// Tableaux de TEST dédiés dans l'espace "Guillaume TEST" (7890396) -> dossier "🧪 Test Tournée Sanitaire" (3540501)
export const BOARD_SANITAIRE_SITES_ID = 5110133797;
export const BOARD_SANITAIRE_PASSAGES_ID = 5110133798;
export const BOARD_SANITAIRE_ANOMALIES_ID = 5110133801;

export const SITE_COL = {
  code: 'text_mma1pys9',
  secteur: 'color_mma175ke',
  ordre: 'numeric_mma1b9mw',
  statut: 'color_mma1tf85',
  saison: 'color_mma1kff2',
  passagesJour: 'color_mma165gg',
  creneau: 'color_mma1xqn6',
  joursActifs: 'text_mma1qtsb',
  tel02: 'text_mma199xd',
  emailClient: 'text_mma1kt4m',
  consigne: 'text_mma1fxb4',
  dernierPassage: 'text_mma16wfx',
  remarqueDernier: 'long_text_mma1ts3m',
  lienQr: 'link_mma118mb',
} as const;

export const PASSAGE_COL = {
  code: 'text_mma1r738',
  sanitaire: 'text_mma1tqr0',
  secteur: 'color_mma1fzck',
  date: 'date_mma1aqt0',
  heure: 'text_mma1trvw',
  passage: 'color_mma1sk2d',
  salarie: 'text_mma19eqs',
  resultat: 'color_mma1vegs',
  anomalies: 'text_mma1kwmw',
  sdf: 'boolean_mma16gg9',
  tag: 'boolean_mma1fft9',
  ferme: 'boolean_mma1ztx1',
  commentaire: 'long_text_mma1z6e0',
  photo: 'file_mma152qt',
} as const;

export const ANOMALY_COL = {
  code: 'text_mma1v31p',
  sanitaire: 'text_mma1v8cd',
  secteur: 'color_mma1rrn',
  type: 'color_mma1gtst',
  detail: 'text_mma1mx1m',
  statut: 'color_mma1v2qb',
  date: 'date_mma1ypnr',
  heure: 'text_mma1v7xw',
  salarie: 'text_mma18hs4',
  commentaire: 'long_text_mma1yg47',
  photo: 'file_mma1ha5r',
} as const;

export const SECTEUR_OPTIONS = [
  'Saint-Nazaire',
  'Pornichet',
  'Trignac',
  'La Baule',
  'St-André-des-Eaux',
  'St-Malo-de-Guersac',
] as const;

export const STATUT_SITE_OPTIONS = ['Actif', 'En pause'] as const;
export const SAISON_SITE_OPTIONS = ["Toute l'année", 'Été uniquement', 'Hiver uniquement'] as const;
export const PASSAGES_JOUR_OPTIONS = ['1 passage', '2 passages', '3 passages'] as const;
export const CRENEAU_OPTIONS = ['Matin', 'Matin + Après-midi', 'Après-midi'] as const;
export const ANOMALY_STATUT_OPTIONS = ['Nouveau', 'Client prévenu', 'En cours', 'Résolu'] as const;

export interface SanitaireSite {
  id: string;
  code: string;
  name: string;
  secteur: string;
  ordre: number;
  statut: string;
  saison: string;
  passagesJour: number;
  passagesJourLabel: string;
  creneau: string;
  joursActifs: string;
  tel02: string;
  emailClient: string;
  consigne: string;
  dernierPassage: string;
  remarqueDernier: string;
  qrUrl: string;
}

export interface SanitairePassage {
  id: string;
  name: string;
  code: string;
  sanitaire: string;
  secteur: string;
  date: string; // YYYY-MM-DD
  heure: string; // HH:MM
  passageNum: number;
  passageLabel: string;
  salarie: string;
  resultat: string;
  anomalies: string;
  sdf: boolean;
  tag: boolean;
  ferme: boolean;
  commentaire: string;
  photoUrl: string;
}

export interface SanitaireAnomaly {
  id: string;
  name: string;
  code: string;
  sanitaire: string;
  secteur: string;
  type: string;
  detail: string;
  statut: string;
  date: string;
  heure: string;
  salarie: string;
  commentaire: string;
  photoUrl: string;
  statusChangedAt?: string;
  resolvedAt?: string;
}

export interface SanitaireDashboardData {
  sites: SanitaireSite[];
  passages: SanitairePassage[];
  anomalies: SanitaireAnomaly[];
}

export function buildSanitaireQrUrl(code: string): string {
  return `${SANITAIRE_BRIDGE_BASE}/sanitaire/${encodeURIComponent(code.trim().toUpperCase())}`;
}

const qrDataUrlCache = new Map<string, string>();

export async function generateQrDataUrl(targetUrl: string, size = 240): Promise<string> {
  const key = `${size}|${targetUrl}`;
  const cached = qrDataUrlCache.get(key);
  if (cached) return cached;
  const url = await QRCode.toDataURL(targetUrl, {
    width: size,
    margin: 2,
    color: { dark: '#0B2D48', light: '#FFFFFF' },
    errorCorrectionLevel: 'M',
  });
  qrDataUrlCache.set(key, url);
  return url;
}

export function buildQrImageUrl(targetUrl: string, size = 240): string {
  return qrDataUrlCache.get(`${size}|${targetUrl}`) || '';
}

export function getTodayParisIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function parsePassagesNum(label: string): number {
  const m = String(label || '').match(/(\d)/);
  return m ? Math.min(3, Math.max(1, Number(m[1]))) : 1;
}

async function fetchBoardItemsAll(monday: any, boardId: number): Promise<any[]> {
  const all: any[] = [];
  let cursor: string | null = null;
  let guard = 0;

  while (guard < 12) {
    guard++;
    const query = cursor
      ? `query ($cursor: String!) {
          next_items_page(limit: 250, cursor: $cursor) {
            cursor
            items {
              id
              name
              updated_at
              assets { id public_url name }
              column_values { id text value }
            }
          }
        }`
      : `query ($boardId: [ID!]!) {
          boards(ids: $boardId) {
            items_page(limit: 250) {
              cursor
              items {
                id
                name
                updated_at
                assets { id public_url name }
                column_values { id text value }
              }
            }
          }
        }`;

    const resp = await monday.api(query, {
      variables: cursor ? { cursor } : { boardId: [String(boardId)] },
    });
    const page = cursor ? resp?.data?.next_items_page : resp?.data?.boards?.[0]?.items_page;
    const items = page?.items || [];
    all.push(...items);
    cursor = page?.cursor || null;
    if (!cursor || items.length === 0) break;
  }

  return all;
}

function formatIsoParisDateTime(rawIso?: string | null): string {
  if (!rawIso) return '';
  const d = new Date(rawIso);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  return `${get('day')}/${get('month')}/${get('year')} à ${get('hour')}:${get('minute')}`;
}

function extractStatusChangedIso(it: any, colId: string): string {
  const cv = (it?.column_values || []).find((c: any) => c.id === colId);
  if (cv?.value) {
    try {
      const parsed = typeof cv.value === 'string' ? JSON.parse(cv.value) : cv.value;
      if (parsed && typeof parsed.changed_at === 'string' && parsed.changed_at.trim()) {
        return parsed.changed_at.trim();
      }
    } catch {
      // ignore malformed value JSON
    }
  }
  return typeof it?.updated_at === 'string' ? it.updated_at.trim() : '';
}

function mapColMap(it: any): Map<string, string> {
  const m = new Map<string, string>();
  for (const cv of it?.column_values || []) {
    m.set(cv.id, String(cv.text || '').trim());
  }
  return m;
}

export async function fetchSanitaireDashboardData(monday: any): Promise<SanitaireDashboardData> {
  const [rawSites, rawPassages, rawAnomalies] = await Promise.all([
    fetchBoardItemsAll(monday, BOARD_SANITAIRE_SITES_ID),
    fetchBoardItemsAll(monday, BOARD_SANITAIRE_PASSAGES_ID),
    fetchBoardItemsAll(monday, BOARD_SANITAIRE_ANOMALIES_ID),
  ]);

  const sites: SanitaireSite[] = rawSites
    .map((it) => {
      const m = mapColMap(it);
      const code = (m.get(SITE_COL.code) || '').toUpperCase();
      const passagesLabel = m.get(SITE_COL.passagesJour) || '1 passage';
      return {
        id: String(it.id),
        code,
        name: String(it.name || '').trim(),
        secteur: m.get(SITE_COL.secteur) || 'Saint-Nazaire',
        ordre: Number(m.get(SITE_COL.ordre) || '99') || 99,
        statut: m.get(SITE_COL.statut) || 'Actif',
        saison: m.get(SITE_COL.saison) || "Toute l'année",
        passagesJour: parsePassagesNum(passagesLabel),
        passagesJourLabel: passagesLabel,
        creneau: m.get(SITE_COL.creneau) || 'Matin',
        joursActifs: m.get(SITE_COL.joursActifs) || 'Lun,Mar,Mer,Jeu,Ven,Sam,Dim',
        tel02: m.get(SITE_COL.tel02) || '',
        emailClient: m.get(SITE_COL.emailClient) || '',
        consigne: m.get(SITE_COL.consigne) || '',
        dernierPassage: m.get(SITE_COL.dernierPassage) || '',
        remarqueDernier: m.get(SITE_COL.remarqueDernier) || '',
        qrUrl: code ? buildSanitaireQrUrl(code) : `${SANITAIRE_BRIDGE_BASE}/sanitaire`,
      };
    })
    .sort((a, b) => a.secteur.localeCompare(b.secteur, 'fr') || a.ordre - b.ordre || a.code.localeCompare(b.code));

  const passages: SanitairePassage[] = rawPassages
    .map((it) => {
      const m = mapColMap(it);
      const pLabel = m.get(PASSAGE_COL.passage) || '1er passage';
      const pNum = pLabel.startsWith('3') ? 3 : pLabel.startsWith('2') ? 2 : 1;
      const photoUrl = it?.assets?.[0]?.public_url || '';
      return {
        id: String(it.id),
        name: String(it.name || ''),
        code: (m.get(PASSAGE_COL.code) || '').toUpperCase(),
        sanitaire: m.get(PASSAGE_COL.sanitaire) || String(it.name || ''),
        secteur: m.get(PASSAGE_COL.secteur) || '',
        date: m.get(PASSAGE_COL.date) || '',
        heure: m.get(PASSAGE_COL.heure) || '',
        passageNum: pNum,
        passageLabel: pLabel,
        salarie: m.get(PASSAGE_COL.salarie) || '',
        resultat: m.get(PASSAGE_COL.resultat) || 'RAS',
        anomalies: m.get(PASSAGE_COL.anomalies) || '',
        sdf: (m.get(PASSAGE_COL.sdf) || '').toLowerCase() === 'v',
        tag: (m.get(PASSAGE_COL.tag) || '').toLowerCase() === 'v',
        ferme: (m.get(PASSAGE_COL.ferme) || '').toLowerCase() === 'v',
        commentaire: m.get(PASSAGE_COL.commentaire) || '',
        photoUrl,
      };
    })
    .sort((a, b) => `${b.date} ${b.heure}`.localeCompare(`${a.date} ${a.heure}`));

  const anomalies: SanitaireAnomaly[] = rawAnomalies
    .map((it) => {
      const m = mapColMap(it);
      const photoUrl = it?.assets?.[0]?.public_url || '';
      const statut = m.get(ANOMALY_COL.statut) || 'Nouveau';
      const changedIso = extractStatusChangedIso(it, ANOMALY_COL.statut);
      const statusChangedAt = formatIsoParisDateTime(changedIso);
      return {
        id: String(it.id),
        name: String(it.name || ''),
        code: (m.get(ANOMALY_COL.code) || '').toUpperCase(),
        sanitaire: m.get(ANOMALY_COL.sanitaire) || String(it.name || ''),
        secteur: m.get(ANOMALY_COL.secteur) || '',
        type: m.get(ANOMALY_COL.type) || 'Anomalie',
        detail: m.get(ANOMALY_COL.detail) || '',
        statut,
        date: m.get(ANOMALY_COL.date) || '',
        heure: m.get(ANOMALY_COL.heure) || '',
        salarie: m.get(ANOMALY_COL.salarie) || '',
        commentaire: m.get(ANOMALY_COL.commentaire) || '',
        photoUrl,
        statusChangedAt: statusChangedAt || undefined,
        resolvedAt: statut === 'Résolu' && statusChangedAt ? statusChangedAt : undefined,
      };
    })
    .sort((a, b) => `${b.date} ${b.heure}`.localeCompare(`${a.date} ${a.heure}`));

  return { sites, passages, anomalies };
}

export async function createSanitaireSite(
  monday: any,
  input: {
    code: string;
    name: string;
    secteur: string;
    ordre: number;
    statut: string;
    saison: string;
    passagesJourLabel: string;
    creneau: string;
    joursActifs?: string;
    tel02: string;
    emailClient: string;
    consigne: string;
  }
): Promise<string> {
  const cleanCode = input.code.trim().toUpperCase();
  const qrUrl = buildSanitaireQrUrl(cleanCode);
  const cols: Record<string, unknown> = {
    [SITE_COL.code]: cleanCode,
    [SITE_COL.secteur]: { label: input.secteur },
    [SITE_COL.ordre]: String(input.ordre || 1),
    [SITE_COL.statut]: { label: input.statut || 'Actif' },
    [SITE_COL.saison]: { label: input.saison || "Toute l'année" },
    [SITE_COL.passagesJour]: { label: input.passagesJourLabel || '1 passage' },
    [SITE_COL.creneau]: { label: input.creneau || 'Matin' },
    [SITE_COL.joursActifs]: (input.joursActifs || 'Lun,Mar,Mer,Jeu,Ven,Sam,Dim').trim(),
    [SITE_COL.tel02]: input.tel02.trim(),
    [SITE_COL.emailClient]: input.emailClient.trim(),
    [SITE_COL.consigne]: input.consigne.trim(),
    [SITE_COL.lienQr]: { url: qrUrl, text: `QR ${cleanCode}` },
  };
  const resp = await monday.api(
    `mutation ($boardId: ID!, $name: String!, $cols: JSON!) {
      create_item(board_id: $boardId, item_name: $name, column_values: $cols, create_labels_if_missing: true) { id }
    }`,
    {
      variables: {
        boardId: String(BOARD_SANITAIRE_SITES_ID),
        name: input.name.trim(),
        cols: JSON.stringify(cols),
      },
    }
  );
  if (resp?.errors?.length) {
    throw new Error(resp.errors.map((e: any) => e.message).join(' | '));
  }
  const id = resp?.data?.create_item?.id;
  if (!id) throw new Error('Création du sanitaire refusée par Monday (vérifiez vos droits d’édition).');
  return String(id);
}

export async function updateSanitaireSite(
  monday: any,
  itemId: string,
  patch: {
    name?: string;
    secteur?: string;
    ordre?: number;
    statut?: string;
    saison?: string;
    passagesJourLabel?: string;
    creneau?: string;
    joursActifs?: string;
    tel02?: string;
    emailClient?: string;
    consigne?: string;
  }
): Promise<void> {
  const cols: Record<string, unknown> = {};
  if (patch.name !== undefined) cols.name = patch.name.trim();
  if (patch.secteur !== undefined) cols[SITE_COL.secteur] = { label: patch.secteur };
  if (patch.ordre !== undefined) cols[SITE_COL.ordre] = String(patch.ordre);
  if (patch.statut !== undefined) cols[SITE_COL.statut] = { label: patch.statut };
  if (patch.saison !== undefined) cols[SITE_COL.saison] = { label: patch.saison };
  if (patch.passagesJourLabel !== undefined) cols[SITE_COL.passagesJour] = { label: patch.passagesJourLabel };
  if (patch.creneau !== undefined) cols[SITE_COL.creneau] = { label: patch.creneau };
  if (patch.joursActifs !== undefined) cols[SITE_COL.joursActifs] = patch.joursActifs.trim();
  if (patch.tel02 !== undefined) cols[SITE_COL.tel02] = patch.tel02.trim();
  if (patch.emailClient !== undefined) cols[SITE_COL.emailClient] = patch.emailClient.trim();
  if (patch.consigne !== undefined) cols[SITE_COL.consigne] = patch.consigne.trim();

  const resp = await monday.api(
    `mutation ($boardId: ID!, $itemId: ID!, $cols: JSON!) {
      change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $cols, create_labels_if_missing: true) { id }
    }`,
    {
      variables: {
        boardId: String(BOARD_SANITAIRE_SITES_ID),
        itemId: String(itemId),
        cols: JSON.stringify(cols),
      },
    }
  );
  if (resp?.errors?.length) {
    throw new Error(resp.errors.map((e: any) => e.message).join(' | '));
  }
}

export async function updateSanitaireAnomalyStatus(
  monday: any,
  itemId: string,
  statut: string
): Promise<void> {
  const resp = await monday.api(
    `mutation ($boardId: ID!, $itemId: ID!, $cols: JSON!) {
      change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $cols) { id }
    }`,
    {
      variables: {
        boardId: String(BOARD_SANITAIRE_ANOMALIES_ID),
        itemId: String(itemId),
        cols: JSON.stringify({ [ANOMALY_COL.statut]: { label: statut } }),
      },
    }
  );
  if (resp?.errors?.length) {
    throw new Error(resp.errors.map((e: any) => e.message).join(' | '));
  }
}

export async function sendSanitaireEndOfTourReport(params: {
  secteurs: string[];
  saison: string;
  salarie: string;
  creneau?: '' | 'Matin' | 'Après-midi';
  tourStartTime?: string;
  toEmail?: string;
  ccEmails?: string;
}): Promise<{
  sentReports: Array<{
    secteur: string;
    toEmail: string;
    ccEmails?: string[];
    pdfFilename?: string;
    done: number;
    total: number;
    anomalies: number;
    creneau?: string;
  }>;
}> {
  const resp = await bridgeFetch(`${SANITAIRE_BRIDGE_BASE}/api/sanitaire/tour/report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await resp.json();
  if (!resp.ok || !data?.ok) {
    throw new Error(data?.error || `Erreur serveur HTTP ${resp.status}`);
  }
  return { sentReports: data.sentReports || [] };
}

export async function downloadSanitaireClientReportPdf(params: {
  secteur: string;
  saison: string;
  salarie?: string;
  creneau?: '' | 'Matin' | 'Après-midi';
  date?: string;
}): Promise<string> {
  const resp = await bridgeFetch(`${SANITAIRE_BRIDGE_BASE}/api/sanitaire/tour/report-pdf`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!resp.ok) {
    let msg = `Erreur serveur HTTP ${resp.status}`;
    try {
      const errData = await resp.json();
      if (errData?.error) msg = errData.error;
    } catch {
      // ignore non-json error body
    }
    throw new Error(msg);
  }
  const blob = await resp.blob();
  const headerName = resp.headers.get('X-Pdf-Filename') || '';
  const fallbackSec = params.secteur
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_');
  const filename = headerName || `Synthese_Tournee_${fallbackSec}_${params.date || getTodayParisIso()}.pdf`;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return filename;
}

export type NameDisplayFormat = 'first_initial' | 'first_only' | 'full';
export type TourDirection = 'normal' | 'inverse';
export type TourOrderMode = 'free' | 'ordered';
export type SeasonMode = 'auto' | 'Hiver' | 'Été';
export type DayKey = 'lun' | 'mar' | 'mer' | 'jeu' | 'ven' | 'sam' | 'dim';

export const DEFAULT_SUMMER_START_MMDD = '04-01';
export const DEFAULT_SUMMER_END_MMDD = '09-30';

export function resolveSanitaireEffectiveSeason(
  cfg?: Pick<SanitaireTourConfig, 'seasonMode' | 'summerStartMmDd' | 'summerEndMmDd' | 'activeSeason'> | null,
  isoDate?: string
): 'Hiver' | 'Été' {
  if (cfg?.seasonMode === 'Été') return 'Été';
  if (cfg?.seasonMode === 'Hiver') return 'Hiver';
  const refIso = isoDate && /^\d{4}-\d{2}-\d{2}$/.test(isoDate) ? isoDate : getTodayParisIso();
  const mmdd = refIso.slice(5, 10);
  const start =
    cfg?.summerStartMmDd && /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(cfg.summerStartMmDd)
      ? cfg.summerStartMmDd
      : DEFAULT_SUMMER_START_MMDD;
  const end =
    cfg?.summerEndMmDd && /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(cfg.summerEndMmDd)
      ? cfg.summerEndMmDd
      : DEFAULT_SUMMER_END_MMDD;
  if (start <= end) {
    return mmdd >= start && mmdd <= end ? 'Été' : 'Hiver';
  }
  return mmdd >= start || mmdd <= end ? 'Été' : 'Hiver';
}

export interface ResponsableTeamConfig {
  id: string;
  responsableName: string;
  sectors: string[];
  agents: string[];
  astreinte: string[];
}

export const DEFAULT_RESPONSABLE_TEAMS: ResponsableTeamConfig[] = [
  {
    id: 'emilie-tobie',
    responsableName: 'Émilie TOBIE',
    sectors: [
      'Saint-Nazaire',
      'Pornichet',
      'Trignac',
      'La Baule',
      'St-André-des-Eaux',
      'St-Malo-de-Guersac',
    ],
    agents: ['Abdel kader', 'Adaeus', 'Mourad', 'Elienai', 'Eddy'],
    astreinte: ['Vania', 'Soroia', 'Catherine', 'Aurélie'],
  },
];

export function getSanitaireOrderModeForSector(
  sectorOrderMode: Record<string, TourOrderMode> | undefined,
  secteur: string
): TourOrderMode {
  const explicit = sectorOrderMode?.[secteur];
  if (explicit === 'free' || explicit === 'ordered') return explicit;
  const norm = String(secteur || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (norm === 'saint nazaire' || norm === 'st nazaire') return 'free';
  return 'ordered';
}

export const DAY_KEYS_ORDER: Array<{ key: DayKey; short: string; letter: string; label: string }> = [
  { key: 'lun', short: 'Lun', letter: 'L', label: 'Lundi' },
  { key: 'mar', short: 'Mar', letter: 'M', label: 'Mardi' },
  { key: 'mer', short: 'Mer', letter: 'M', label: 'Mercredi' },
  { key: 'jeu', short: 'Jeu', letter: 'J', label: 'Jeudi' },
  { key: 'ven', short: 'Ven', letter: 'V', label: 'Vendredi' },
  { key: 'sam', short: 'Sam', letter: 'S', label: 'Samedi' },
  { key: 'dim', short: 'Dim', letter: 'D', label: 'Dimanche' },
];

export function parseJoursActifs(raw: string): DayKey[] {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return DAY_KEYS_ORDER.map((d) => d.key);
  const tokens = trimmed
    .toLowerCase()
    .split(/[,;/\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const matched = DAY_KEYS_ORDER.filter((d) => tokens.some((t) => t.startsWith(d.key))).map((d) => d.key);
  return matched.length > 0 ? matched : DAY_KEYS_ORDER.map((d) => d.key);
}

export function serializeJoursActifs(days: DayKey[]): string {
  const set = new Set(days);
  const ordered = DAY_KEYS_ORDER.filter((d) => set.has(d.key)).map((d) => d.short);
  return ordered.length > 0 ? ordered.join(',') : 'Lun,Mar,Mer,Jeu,Ven,Sam,Dim';
}

export function isSiteActiveOnDay(site: SanitaireSite, dayKey: DayKey): boolean {
  return parseJoursActifs(site.joursActifs).includes(dayKey);
}

export interface SanitaireFormConfig {
  anomalyOptions: string[];
  closureReasons: string[];
  showSdf: boolean;
  showTag: boolean;
  showClosure: boolean;
  showPhoto: boolean;
  showTop6: boolean;
}

export const DEFAULT_FORM_CONFIG: SanitaireFormConfig = {
  anomalyOptions: ['Porte', 'Lumière', "Fuite / Chasse d'eau", 'WC bouché', 'WC bouché débouché', 'Vandalisme'],
  closureReasons: ['WC bouché', "Pas d'électricité", 'Vandalisme', 'Tags injurieux', 'Autre'],
  showSdf: true,
  showTag: true,
  showClosure: true,
  showPhoto: true,
  showTop6: true,
};

export interface SanitaireAgentsConfig {
  mode: 'teams' | 'custom' | 'all_active';
  nameFormat: NameDisplayFormat;
  agents: string[];
  teams?: ResponsableTeamConfig[];
  allowFreeText: boolean;
  updatedAt: string;
  updatedBy?: string;
}

export interface SanitaireAgentsPayload {
  config: SanitaireAgentsConfig;
  effectiveAgents: string[];
  companyActiveAgents: string[];
}

export interface SectorMarketConfig {
  days: DayKey[];
  note: string;
}

export interface SanitaireTourConfig {
  customSectors: string[];
  seasonMode?: SeasonMode;
  summerStartMmDd?: string;
  summerEndMmDd?: string;
  activeSeason?: 'Hiver' | 'Été';
  sectorOrderMode?: Record<string, TourOrderMode>;
  sectorDayDirections: Record<string, Partial<Record<DayKey, TourDirection>>>;
  sectorDayStartCode: Record<string, Partial<Record<DayKey, string>>>;
  defaultTop6: string[];
  sectorTop6: Record<string, string[]>;
  formConfig: SanitaireFormConfig;
  sectorFormConfig?: Record<string, SanitaireFormConfig>;
  siteFormConfig?: Record<string, SanitaireFormConfig>;
  generalInstructions?: string;
  trainingUrl?: string;
  trainingLabel?: string;
  internalReportEmails?: string;
  sectorMarketDays?: Record<string, SectorMarketConfig>;
  updatedAt: string;
  updatedBy?: string;
}

export function matchesSanitaireCreneau(siteCreneau: string, selectedCreneau: 'all' | 'Matin' | 'Après-midi'): boolean {
  if (selectedCreneau === 'all') return true;
  const sc = String(siteCreneau || '').trim().toLowerCase();
  if (!sc) return true;
  if (selectedCreneau === 'Matin') return sc.includes('matin');
  return sc.includes('apr');
}

export async function fetchSanitaireAgentsConfig(): Promise<SanitaireAgentsPayload> {
  const resp = await bridgeFetch(`${SANITAIRE_BRIDGE_BASE}/api/sanitaire/agents`);
  const data = await resp.json();
  if (!resp.ok || !data?.ok) {
    throw new Error(data?.error || `Erreur serveur HTTP ${resp.status}`);
  }
  return {
    config: data.config,
    effectiveAgents: data.effectiveAgents || [],
    companyActiveAgents: data.companyActiveAgents || [],
  };
}

export async function saveSanitaireAgentsConfig(patch: {
  mode?: 'teams' | 'custom' | 'all_active';
  nameFormat?: NameDisplayFormat;
  agents?: string[];
  teams?: ResponsableTeamConfig[];
  allowFreeText?: boolean;
  updatedBy?: string;
}): Promise<SanitaireAgentsPayload> {
  const resp = await bridgeFetch(`${SANITAIRE_BRIDGE_BASE}/api/sanitaire/agents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await resp.json();
  if (!resp.ok || !data?.ok) {
    throw new Error(data?.error || `Erreur serveur HTTP ${resp.status}`);
  }
  return {
    config: data.config,
    effectiveAgents: data.effectiveAgents || [],
    companyActiveAgents: data.companyActiveAgents || [],
  };
}

export async function fetchSanitaireTourConfig(): Promise<{
  today: { dayKey: DayKey; dayLabel: string };
  config: SanitaireTourConfig;
}> {
  const resp = await bridgeFetch(`${SANITAIRE_BRIDGE_BASE}/api/sanitaire/config`);
  const data = await resp.json();
  if (!resp.ok || !data?.ok) {
    throw new Error(data?.error || `Erreur serveur HTTP ${resp.status}`);
  }
  return {
    today: data.today || { dayKey: 'lun', dayLabel: 'Lundi' },
    config: data.config,
  };
}

export async function saveSanitaireTourConfig(patch: {
  customSectors?: string[];
  seasonMode?: SeasonMode;
  summerStartMmDd?: string;
  summerEndMmDd?: string;
  activeSeason?: 'Hiver' | 'Été';
  sectorOrderMode?: Record<string, TourOrderMode>;
  sectorDayDirections?: Record<string, Partial<Record<DayKey, TourDirection>>>;
  sectorDayStartCode?: Record<string, Partial<Record<DayKey, string>>>;
  defaultTop6?: string[];
  sectorTop6?: Record<string, string[]>;
  formConfig?: SanitaireFormConfig;
  sectorFormConfig?: Record<string, SanitaireFormConfig>;
  siteFormConfig?: Record<string, SanitaireFormConfig>;
  generalInstructions?: string;
  trainingUrl?: string;
  trainingLabel?: string;
  internalReportEmails?: string;
  sectorMarketDays?: Record<string, SectorMarketConfig>;
  updatedBy?: string;
}): Promise<SanitaireTourConfig> {
  const resp = await bridgeFetch(`${SANITAIRE_BRIDGE_BASE}/api/sanitaire/config`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await resp.json();
  if (!resp.ok || !data?.ok) {
    throw new Error(data?.error || `Erreur serveur HTTP ${resp.status}`);
  }
  return data.config;
}

export interface FoCommuRow {
  day: number;
  salarie: string;
  heures: string;
  pass1: string;
  pass2: string;
  pass3: string;
  commentaires: string;
}

/**
 * Construit les 31 lignes exactes du cahier papier FO-COMMU003 pour un sanitaire et un mois (YYYY-MM).
 */
export function buildFoCommu003Rows(
  passages: SanitairePassage[],
  siteCode: string,
  yearMonth: string
): FoCommuRow[] {
  const byDay = new Map<number, SanitairePassage[]>();
  for (const p of passages) {
    if (p.code !== siteCode) continue;
    if (!p.date.startsWith(yearMonth)) continue;
    const day = Number(p.date.slice(8, 10));
    if (day >= 1 && day <= 31) {
      const arr = byDay.get(day) || [];
      arr.push(p);
      byDay.set(day, arr);
    }
  }

  const rows: FoCommuRow[] = [];
  for (let day = 1; day <= 31; day++) {
    const list = (byDay.get(day) || []).sort((a, b) => a.passageNum - b.passageNum || a.heure.localeCompare(b.heure));
    const names = Array.from(new Set(list.map((x) => x.salarie).filter(Boolean))).join(' / ');
    const heures = list.map((x) => x.heure).filter(Boolean).join(' · ');
    const p1 = list.find((x) => x.passageNum === 1);
    const p2 = list.find((x) => x.passageNum === 2);
    const p3 = list.find((x) => x.passageNum === 3);
    const fmtPass = (p?: SanitairePassage) => (p ? `${p.heure} · ${p.resultat}` : '');
    const comms = list
      .map((x) => {
        const bits = [
          x.anomalies && x.anomalies !== 'RAS' ? x.anomalies : '',
          x.commentaire,
        ].filter(Boolean);
        return bits.length > 0 ? `[P${x.passageNum}] ${bits.join(' — ')}` : '';
      })
      .filter(Boolean)
      .join(' | ');

    rows.push({
      day,
      salarie: names,
      heures,
      pass1: fmtPass(p1),
      pass2: fmtPass(p2),
      pass3: fmtPass(p3),
      commentaires: comms,
    });
  }
  return rows;
}

export function exportFoCommu003Excel(
  site: SanitaireSite,
  yearMonth: string,
  rows: FoCommuRow[]
): void {
  const sheetData = rows.map((r) => ({
    Jours: r.day,
    'Nom - Prénom': r.salarie,
    Heures: r.heures,
    '1er passage': r.pass1,
    '2e passage': r.pass2,
    '3e passage': r.pass3,
    Commentaires: r.commentaires,
  }));
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sheetData);
  ws['!cols'] = [
    { wch: 7 },
    { wch: 22 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 44 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'FO-COMMU003');
  XLSX.writeFile(wb, `FO-COMMU003_${site.code}_${yearMonth}.xlsx`);
}

function escHtml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Ouvre une fenêtre d'impression PDF fidèle au modèle papier FO-COMMU003 de Groupe Facility.
 */
export function printFoCommu003Pdf(site: SanitaireSite, yearMonth: string, rows: FoCommuRow[]): void {
  const [y, m] = yearMonth.split('-');
  const monthLabel = new Date(Number(y), Number(m) - 1, 1).toLocaleDateString('fr-FR', {
    month: 'long',
    year: 'numeric',
  });
  const bodyRows = rows
    .map(
      (r) => `
      <tr>
        <td style="text-align:center;font-weight:700;width:38px;">${r.day}</td>
        <td style="width:16%;">${escHtml(r.salarie)}</td>
        <td style="width:12%;">${escHtml(r.heures)}</td>
        <td style="width:14%;">${escHtml(r.pass1)}</td>
        <td style="width:14%;">${escHtml(r.pass2)}</td>
        <td style="width:14%;">${escHtml(r.pass3)}</td>
        <td>${escHtml(r.commentaires)}</td>
      </tr>`
    )
    .join('');

  const html = `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <title>FO-COMMU003 — ${escHtml(site.name)} (${escHtml(monthLabel)})</title>
  <style>
    @page { size: A4 landscape; margin: 10mm; }
    body { font-family: Arial, Helvetica, sans-serif; color: #0B2D48; margin: 0; }
    .hdr { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 6px; }
    h1 { margin: 0; font-size: 18px; color: #1B4565; text-align: center; flex: 1; }
    .sub { font-size: 11px; color: #475569; margin-bottom: 8px; display: flex; justify-content: space-between; }
    table { width: 100%; border-collapse: collapse; font-size: 10px; }
    th { background: #F59E0B; color: #fff; padding: 5px 6px; border: 1px solid #D97706; text-align: left; font-size: 10.5px; }
    td { border: 1px solid #F59E0B; padding: 3.5px 6px; height: 15px; color: #0F172A; }
    .foot { margin-top: 8px; display: flex; justify-content: space-between; font-size: 10px; color: #475569; }
  </style>
</head>
<body>
  <div class="hdr">
    <div style="font-size:11px;font-weight:700;">${escHtml(site.secteur)} · ${escHtml(site.code)}</div>
    <h1>Cahier de liaison sanitaires - Pointage mensuel</h1>
    <div style="font-size:11px;font-weight:700;text-transform:capitalize;">${escHtml(monthLabel)}</div>
  </div>
  <div class="sub">
    <div><strong>Sanitaire :</strong> ${escHtml(site.name)}</div>
    <div><strong>Passages prévus :</strong> ${escHtml(site.passagesJourLabel)}/jour (${escHtml(site.creneau)})</div>
  </div>
  <table>
    <thead>
      <tr>
        <th style="text-align:center;">Jours</th>
        <th>Nom - Prénom</th>
        <th>Heures</th>
        <th>1er passage</th>
        <th>2e passage</th>
        <th>3e passage</th>
        <th>Commentaires</th>
      </tr>
    </thead>
    <tbody>${bodyRows}</tbody>
  </table>
  <div class="foot">
    <div>Généré automatiquement depuis le Hub Tournée Sanitaire</div>
    <div><strong>FO-COMMU003 Cahier de liaison sanitaires</strong></div>
    <div><strong>GROUPE FACILITY</strong></div>
  </div>
  <script>window.onload = () => setTimeout(() => window.print(), 250);</script>
</body>
</html>`;

  const w = window.open('', '_blank', 'width=1100,height=780');
  if (w) {
    w.document.open();
    w.document.write(html);
    w.document.close();
  }
}

export async function printQrCodesSheet(sites: SanitaireSite[]): Promise<void> {
  const urls = await Promise.all(sites.map((s) => generateQrDataUrl(s.qrUrl, 240)));
  const cards = sites
    .map(
      (s, i) => `
      <div class="qr-card">
        <div class="sec">${escHtml(s.secteur)} · ${escHtml(s.code)}</div>
        <div class="name">${escHtml(s.name)}</div>
        <img src="${urls[i]}" alt="QR ${escHtml(s.code)}" />
        <div class="hint">1 seul QR Code · 1er / 2e / 3e passage auto (sans compte Monday)</div>
        <div class="url">${escHtml(s.qrUrl)}</div>
      </div>`
    )
    .join('');

  const html = `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <title>Planche QR Codes Sanitaires — Groupe Facility</title>
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    body { font-family: Arial, Helvetica, sans-serif; color: #0B2D48; margin: 0; }
    h1 { text-align: center; font-size: 16px; margin: 0 0 12px; }
    .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; }
    .qr-card { border: 2px solid #0B2D48; border-radius: 12px; padding: 12px; text-align: center; page-break-inside: avoid; }
    .sec { font-size: 11px; font-weight: 800; color: #0097D7; text-transform: uppercase; }
    .name { font-size: 13px; font-weight: 800; margin: 4px 0 8px; min-height: 30px; }
    .qr-card img { width: 170px; height: 170px; display: block; margin: 0 auto 6px; }
    .hint { font-size: 10.5px; font-weight: 700; color: #047857; }
    .url { font-size: 8.5px; color: #64748B; word-break: break-all; margin-top: 3px; }
  </style>
</head>
<body>
  <h1>Planche QR Codes — Tournée Sanitaire Groupe Facility [TEST]</h1>
  <div class="grid">${cards}</div>
  <script>window.onload = () => setTimeout(() => window.print(), 450);</script>
</body>
</html>`;

  const w = window.open('', '_blank', 'width=920,height=780');
  if (w) {
    w.document.open();
    w.document.write(html);
    w.document.close();
  }
}
