import { Router, Request, Response } from 'express';
import { SecureStorage } from '@mondaycom/apps-sdk';
import { mondayGraphQL } from '../services/monday';
import { sendCustomHtmlEmail } from '../services/brevo';
import { getSecret } from '../config/secrets';
import { logger } from '../utils/logger';
import { translateBatchTexts } from './baseDocNotify';
import { generateSanitaireClientReportPdf } from '../services/sanitairePdfReport';

export const sanitairePublicRouter = Router();

// Tableaux de TEST dédiés dans l'espace "Guillaume TEST" (7890396) -> dossier "🧪 Test Tournée Sanitaire" (3540501)
const BOARD_SITES_ID = '5110133797';
const BOARD_PASSAGES_ID = '5110133798';
const BOARD_ANOMALIES_ID = '5110133801';

// Annuaire Salariés Groupe Facility (lecture seule des salariés "En poste")
const BOARD_SALARIES_ID = '5108574616';
const SALARIE_STATUT_COL = 'color_mm9ea1d9';

// Stockage persistant des agents & configuration des tournées (géré depuis le Hub par Émilie / Animatrices)
const KEY_AGENTS_CONFIG = 'sanitaire_agents_config_v1';
const KEY_TOUR_CONFIG = 'sanitaire_tour_config_v1';

export type NameDisplayFormat = 'first_initial' | 'first_only' | 'full';
export type TourDirection = 'normal' | 'inverse';
export type TourOrderMode = 'free' | 'ordered';
export type SeasonMode = 'auto' | 'Hiver' | 'Été';
export type DayKey = 'lun' | 'mar' | 'mer' | 'jeu' | 'ven' | 'sam' | 'dim';

const SITE_COL = {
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

const PASSAGE_COL = {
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

const ANOMALY_COL = {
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

const TOP_6_PRIORITIES = [
  '1. Cuvette, abattant, urinoir & chasse d’eau propres et fonctionnels',
  '2. Lavabo, robinetterie, miroir & sèche-mains impeccables',
  '3. Consommables réapprovisionnés (papier toilette, savon, sacs)',
  '4. Sols balayés, lavés et sans flaques (sécurité glissade)',
  '5. Poubelles vidées, parois & poignées désinfectées (zéro odeur)',
  '6. Sécurité & accès vérifiés (éclairage, serrure PMR, zéro tag / dégradation)',
];

interface MondayRawItem {
  id: string;
  name: string;
  assets?: Array<{ id: string; public_url?: string; name?: string }>;
  column_values: Array<{ id: string; text?: string | null; value?: string | null }>;
}

export interface SanitaireSiteDto {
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
}

export interface SanitairePassageDto {
  id: string;
  code: string;
  sanitaire: string;
  secteur: string;
  date: string;
  heure: string;
  passageNum: number;
  passageLabel: string;
  salarie: string;
  resultat: string;
  anomalies: string;
  sdf: boolean;
  tag: boolean;
  ferme: boolean;
  commentaire: string;
  photoUrl?: string;
}

export interface SanitaireAnomalyDto {
  id: string;
  name: string;
  code: string;
  sanitaire: string;
  secteur: string;
  type: string;
  detail: string;
  statut: string;
  date: string;
  displayDate: string;
  heure: string;
  salarie: string;
  commentaire: string;
  photoUrl?: string;
  isTag: boolean;
  isYesterday: boolean;
  isToday: boolean;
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

export interface SanitaireAgentsConfig {
  mode: 'teams' | 'custom' | 'all_active';
  nameFormat: NameDisplayFormat;
  agents: string[];
  teams: ResponsableTeamConfig[];
  allowFreeText: boolean;
  updatedAt: string;
  updatedBy?: string;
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

export const DEFAULT_ANOMALY_OPTIONS: string[] = [
  'Porte',
  'Lumière',
  "Fuite / Chasse d'eau",
  'WC bouché',
  'WC bouché débouché',
  'Vandalisme',
];

export const DEFAULT_CLOSURE_REASONS: string[] = [
  'WC bouché',
  "Pas d'électricité",
  'Vandalisme',
  'Tags injurieux',
  'Autre',
];

export const DEFAULT_FORM_CONFIG: SanitaireFormConfig = {
  anomalyOptions: [...DEFAULT_ANOMALY_OPTIONS],
  closureReasons: [...DEFAULT_CLOSURE_REASONS],
  showSdf: true,
  showTag: true,
  showClosure: true,
  showPhoto: true,
  showTop6: true,
};

export interface SectorMarketConfig {
  days: DayKey[];
  note: string;
}

export interface SanitaireTourConfig {
  customSectors: string[];
  seasonMode: SeasonMode;
  summerStartMmDd: string; // MM-DD (défaut '04-01' = 1er avril)
  summerEndMmDd: string;   // MM-DD (défaut '09-30' = 30 septembre)
  activeSeason: 'Hiver' | 'Été';
  sectorOrderMode: Record<string, TourOrderMode>;
  sectorDayDirections: Record<string, Partial<Record<DayKey, TourDirection>>>;
  sectorDayStartCode: Record<string, Partial<Record<DayKey, string>>>;
  defaultTop6: string[];
  sectorTop6: Record<string, string[]>;
  formConfig: SanitaireFormConfig;
  sectorFormConfig: Record<string, SanitaireFormConfig>;
  siteFormConfig: Record<string, SanitaireFormConfig>;
  generalInstructions: string;
  trainingUrl: string;
  trainingLabel: string;
  internalReportEmails: string;
  sectorMarketDays: Record<string, SectorMarketConfig>;
  updatedAt: string;
  updatedBy?: string;
}

const DEFAULT_AGENTS_CONFIG: SanitaireAgentsConfig = {
  mode: 'teams',
  nameFormat: 'first_initial',
  agents: [],
  teams: DEFAULT_RESPONSABLE_TEAMS.map((t) => ({
    ...t,
    sectors: [...t.sectors],
    agents: [...t.agents],
    astreinte: [...t.astreinte],
  })),
  allowFreeText: true,
  updatedAt: '',
};

const DEFAULT_TRAINING_LABEL = '🎓 Accès formation & mémo qualité';

const DEFAULT_SUMMER_START_MMDD = '04-01';
const DEFAULT_SUMMER_END_MMDD = '09-30';

function normalizeMmDd(raw: unknown, fallback: string): string {
  const s = String(raw || '').trim();
  if (/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s)) return s;
  return fallback;
}

export function resolveEffectiveSeason(
  cfg: Pick<SanitaireTourConfig, 'seasonMode' | 'summerStartMmDd' | 'summerEndMmDd' | 'activeSeason'>,
  isoDate?: string
): 'Hiver' | 'Été' {
  if (cfg.seasonMode === 'Été') return 'Été';
  if (cfg.seasonMode === 'Hiver') return 'Hiver';
  const refIso = isoDate && /^\d{4}-\d{2}-\d{2}$/.test(isoDate) ? isoDate : getParisNow().isoDate;
  const mmdd = refIso.slice(5, 10);
  const start = normalizeMmDd(cfg.summerStartMmDd, DEFAULT_SUMMER_START_MMDD);
  const end = normalizeMmDd(cfg.summerEndMmDd, DEFAULT_SUMMER_END_MMDD);
  if (start <= end) {
    return mmdd >= start && mmdd <= end ? 'Été' : 'Hiver';
  }
  return mmdd >= start || mmdd <= end ? 'Été' : 'Hiver';
}

const DEFAULT_TOUR_CONFIG: SanitaireTourConfig = {
  customSectors: [],
  seasonMode: 'auto',
  summerStartMmDd: DEFAULT_SUMMER_START_MMDD,
  summerEndMmDd: DEFAULT_SUMMER_END_MMDD,
  activeSeason: 'Hiver',
  sectorOrderMode: {
    'Saint-Nazaire': 'free',
  },
  sectorDayDirections: {},
  sectorDayStartCode: {},
  defaultTop6: [...TOP_6_PRIORITIES],
  sectorTop6: {},
  formConfig: { ...DEFAULT_FORM_CONFIG },
  sectorFormConfig: {},
  siteFormConfig: {},
  generalInstructions: '',
  trainingUrl: '',
  trainingLabel: DEFAULT_TRAINING_LABEL,
  internalReportEmails: '',
  sectorMarketDays: {},
  updatedAt: '',
};

// ============================================================================
// STOCKAGE AGENTS & CONFIG TOURNÉES (SecureStorage + fallback mémoire)
// ============================================================================

const memoryKv = new Map<string, unknown>();
let storageInstance: InstanceType<typeof SecureStorage> | null | undefined = undefined;

function getStorage(): InstanceType<typeof SecureStorage> | null {
  if (storageInstance !== undefined) return storageInstance;
  try {
    storageInstance = new SecureStorage();
    return storageInstance;
  } catch {
    storageInstance = null;
    return null;
  }
}

function cloneDefaultTeams(): ResponsableTeamConfig[] {
  return DEFAULT_RESPONSABLE_TEAMS.map((t) => ({
    ...t,
    sectors: [...t.sectors],
    agents: [...t.agents],
    astreinte: [...t.astreinte],
  }));
}

function normalizeResponsableTeams(raw: unknown): ResponsableTeamConfig[] {
  if (!Array.isArray(raw)) return [];
  const out: ResponsableTeamConfig[] = [];
  const seenIds = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const responsableName = String(obj.responsableName || '').trim().slice(0, 80);
    if (!responsableName) continue;
    const baseId =
      String(obj.id || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '-') ||
      responsableName
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') ||
      `resp-${out.length + 1}`;
    let id = baseId;
    let n = 2;
    while (seenIds.has(id)) {
      id = `${baseId}-${n++}`;
    }
    seenIds.add(id);
    const sectors = Array.isArray(obj.sectors)
      ? Array.from(new Set(obj.sectors.map((s) => String(s || '').trim()).filter(Boolean)))
      : [];
    const agents = Array.isArray(obj.agents)
      ? Array.from(new Set(obj.agents.map((s) => String(s || '').trim()).filter(Boolean)))
      : [];
    const astreinte = Array.isArray(obj.astreinte)
      ? Array.from(new Set(obj.astreinte.map((s) => String(s || '').trim()).filter(Boolean)))
      : [];
    out.push({ id, responsableName, sectors, agents, astreinte });
  }
  return out;
}

async function loadAgentsConfig(): Promise<SanitaireAgentsConfig> {
  const st = getStorage();
  if (st) {
    try {
      const raw = await st.get<SanitaireAgentsConfig>(KEY_AGENTS_CONFIG);
      if (raw && typeof raw === 'object') {
        const nf: NameDisplayFormat =
          raw.nameFormat === 'first_only' || raw.nameFormat === 'full' ? raw.nameFormat : 'first_initial';
        const parsedTeams = normalizeResponsableTeams((raw as any).teams);
        const teams = parsedTeams.length > 0 ? parsedTeams : cloneDefaultTeams();
        const mode: 'teams' | 'custom' | 'all_active' =
          raw.mode === 'custom'
            ? 'custom'
            : raw.mode === 'all_active'
              ? 'all_active'
              : 'teams';
        return {
          mode,
          nameFormat: nf,
          agents: Array.isArray(raw.agents) ? raw.agents.map((s) => String(s || '').trim()).filter(Boolean) : [],
          teams,
          allowFreeText: raw.allowFreeText !== false,
          updatedAt: String(raw.updatedAt || ''),
          updatedBy: raw.updatedBy ? String(raw.updatedBy) : undefined,
        };
      }
    } catch (err) {
      logger.warn('SecureStorage.get sanitaire agents fallback mémoire', { err: String(err) });
    }
  }
  const mem = memoryKv.get(KEY_AGENTS_CONFIG) as SanitaireAgentsConfig | undefined;
  return mem || { ...DEFAULT_AGENTS_CONFIG, teams: cloneDefaultTeams() };
}

async function saveAgentsConfig(cfg: SanitaireAgentsConfig): Promise<void> {
  memoryKv.set(KEY_AGENTS_CONFIG, cfg);
  const st = getStorage();
  if (st) {
    try {
      await st.set(KEY_AGENTS_CONFIG, cfg as any);
    } catch (err) {
      logger.warn('SecureStorage.set sanitaire agents échec', { err: String(err) });
    }
  }
}

function normalizeFormConfig(raw: any): SanitaireFormConfig {
  if (!raw || typeof raw !== 'object') {
    return {
      anomalyOptions: [...DEFAULT_ANOMALY_OPTIONS],
      closureReasons: [...DEFAULT_CLOSURE_REASONS],
      showSdf: true,
      showTag: true,
      showClosure: true,
      showPhoto: true,
      showTop6: true,
    };
  }
  const anomalyOptions: string[] =
    Array.isArray(raw.anomalyOptions) && raw.anomalyOptions.length > 0
      ? Array.from(new Set<string>((raw.anomalyOptions as unknown[]).map((s) => String(s || '').trim()).filter(Boolean)))
      : [...DEFAULT_ANOMALY_OPTIONS];
  const closureReasons: string[] =
    Array.isArray(raw.closureReasons) && raw.closureReasons.length > 0
      ? Array.from(new Set<string>((raw.closureReasons as unknown[]).map((s) => String(s || '').trim()).filter(Boolean)))
      : [...DEFAULT_CLOSURE_REASONS];
  return {
    anomalyOptions,
    closureReasons,
    showSdf: raw.showSdf !== false,
    showTag: raw.showTag !== false,
    showClosure: raw.showClosure !== false,
    showPhoto: raw.showPhoto !== false,
    showTop6: raw.showTop6 !== false,
  };
}

function normalizeFormConfigMap(raw: any, uppercaseKeys = false): Record<string, SanitaireFormConfig> {
  const out: Record<string, SanitaireFormConfig> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw)) {
    const cleanKey = uppercaseKeys ? String(k || '').trim().toUpperCase() : String(k || '').trim();
    if (!cleanKey || !v || typeof v !== 'object') continue;
    out[cleanKey] = normalizeFormConfig(v);
  }
  return out;
}

function resolveFormConfigForSite(
  cfg: SanitaireTourConfig,
  secteur: string,
  code: string
): { formConfig: SanitaireFormConfig; source: 'site' | 'sector' | 'global' } {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (cleanCode && cfg.siteFormConfig?.[cleanCode]) {
    return { formConfig: cfg.siteFormConfig[cleanCode], source: 'site' };
  }
  if (secteur && cfg.sectorFormConfig?.[secteur]) {
    return { formConfig: cfg.sectorFormConfig[secteur], source: 'sector' };
  }
  return { formConfig: cfg.formConfig || DEFAULT_FORM_CONFIG, source: 'global' };
}

const VALID_DAY_KEYS_SET = new Set<DayKey>(['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim']);

function sanitizeSafeHttpUrl(raw: unknown): string {
  const s = String(raw || '').trim().slice(0, 600);
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  return '';
}

function normalizeSectorMarketDays(raw: any): Record<string, SectorMarketConfig> {
  const out: Record<string, SectorMarketConfig> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw)) {
    const cleanKey = String(k || '').trim();
    if (!cleanKey || !v || typeof v !== 'object') continue;
    const rawDays = Array.isArray((v as any).days) ? (v as any).days : [];
    const days = Array.from(
      new Set<DayKey>(
        rawDays
          .map((d: unknown) => String(d || '').trim().toLowerCase() as DayKey)
          .filter((d: DayKey) => VALID_DAY_KEYS_SET.has(d))
      )
    );
    const note = String((v as any).note || '').trim().slice(0, 500);
    if (days.length > 0 || note) {
      out[cleanKey] = { days, note };
    }
  }
  return out;
}

function normalizeSectorOrderMode(raw: any): Record<string, TourOrderMode> {
  const out: Record<string, TourOrderMode> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw)) {
    const cleanKey = String(k || '').trim();
    if (!cleanKey) continue;
    if (v === 'free' || v === 'ordered') out[cleanKey] = v;
  }
  return out;
}

async function loadTourConfig(): Promise<SanitaireTourConfig> {
  const st = getStorage();
  if (st) {
    try {
      const raw = await st.get<SanitaireTourConfig>(KEY_TOUR_CONFIG);
      if (raw && typeof raw === 'object') {
        const defTop6 =
          Array.isArray(raw.defaultTop6) && raw.defaultTop6.length > 0
            ? raw.defaultTop6.map((s) => String(s || '').trim()).filter(Boolean)
            : [...TOP_6_PRIORITIES];
        const seasonMode: SeasonMode =
          (raw as any).seasonMode === 'Été'
            ? 'Été'
            : (raw as any).seasonMode === 'Hiver'
              ? 'Hiver'
              : 'auto';
        const summerStartMmDd = normalizeMmDd((raw as any).summerStartMmDd, DEFAULT_SUMMER_START_MMDD);
        const summerEndMmDd = normalizeMmDd((raw as any).summerEndMmDd, DEFAULT_SUMMER_END_MMDD);
        const computedActiveSeason = resolveEffectiveSeason({
          seasonMode,
          summerStartMmDd,
          summerEndMmDd,
          activeSeason: (raw as any).activeSeason === 'Été' ? 'Été' : 'Hiver',
        });
        return {
          customSectors: Array.isArray(raw.customSectors)
            ? raw.customSectors.map((s) => String(s || '').trim()).filter(Boolean)
            : [],
          seasonMode,
          summerStartMmDd,
          summerEndMmDd,
          activeSeason: computedActiveSeason,
          sectorOrderMode: normalizeSectorOrderMode((raw as any).sectorOrderMode),
          sectorDayDirections:
            raw.sectorDayDirections && typeof raw.sectorDayDirections === 'object' ? raw.sectorDayDirections : {},
          sectorDayStartCode:
            raw.sectorDayStartCode && typeof raw.sectorDayStartCode === 'object' ? raw.sectorDayStartCode : {},
          defaultTop6: defTop6,
          sectorTop6: raw.sectorTop6 && typeof raw.sectorTop6 === 'object' ? raw.sectorTop6 : {},
          formConfig: normalizeFormConfig(raw.formConfig),
          sectorFormConfig: normalizeFormConfigMap(raw.sectorFormConfig, false),
          siteFormConfig: normalizeFormConfigMap(raw.siteFormConfig, true),
          generalInstructions: String(raw.generalInstructions || '').trim().slice(0, 1200),
          trainingUrl: sanitizeSafeHttpUrl(raw.trainingUrl),
          trainingLabel: String(raw.trainingLabel || '').trim().slice(0, 120) || DEFAULT_TRAINING_LABEL,
          internalReportEmails: String((raw as any).internalReportEmails || '').trim().slice(0, 400),
          sectorMarketDays: normalizeSectorMarketDays(raw.sectorMarketDays),
          updatedAt: String(raw.updatedAt || ''),
          updatedBy: raw.updatedBy ? String(raw.updatedBy) : undefined,
        };
      }
    } catch (err) {
      logger.warn('SecureStorage.get sanitaire tour config fallback mémoire', { err: String(err) });
    }
  }
  const mem = memoryKv.get(KEY_TOUR_CONFIG) as SanitaireTourConfig | undefined;
  const fallbackCfg: SanitaireTourConfig =
    mem || {
      ...DEFAULT_TOUR_CONFIG,
      sectorOrderMode: { ...DEFAULT_TOUR_CONFIG.sectorOrderMode },
      defaultTop6: [...TOP_6_PRIORITIES],
      formConfig: normalizeFormConfig(null),
      sectorFormConfig: {},
      siteFormConfig: {},
      sectorMarketDays: {},
    };
  return {
    ...fallbackCfg,
    activeSeason: resolveEffectiveSeason(fallbackCfg),
  };
}

async function saveTourConfig(cfg: SanitaireTourConfig): Promise<void> {
  memoryKv.set(KEY_TOUR_CONFIG, cfg);
  const st = getStorage();
  if (st) {
    try {
      await st.set(KEY_TOUR_CONFIG, cfg as any);
    } catch (err) {
      logger.warn('SecureStorage.set sanitaire tour config échec', { err: String(err) });
    }
  }
}

interface ParsedEmployeeName {
  firstName: string;
  lastName: string;
  fullFormatted: string;
}

function parseEmployeeName(rawName: string): ParsedEmployeeName | null {
  const cleaned = String(rawName || '')
    .replace(/\s*\(test\)\s*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;

  const tokens = cleaned.split(' ');
  const upperPrefix: string[] = [];
  let idx = 0;
  while (idx < tokens.length) {
    const t = tokens[idx];
    const hasLetters = /[A-ZÀ-Ÿa-zà-ÿ]/.test(t);
    if (hasLetters && t === t.toUpperCase()) {
      upperPrefix.push(t);
      idx++;
    } else {
      break;
    }
  }
  const rest = tokens.slice(idx);
  if (upperPrefix.length > 0 && rest.length > 0) {
    const firstName = rest.join(' ');
    const lastName = upperPrefix.join(' ');
    return { firstName, lastName, fullFormatted: `${firstName} ${lastName}` };
  }
  if (tokens.length >= 2) {
    const firstName = tokens[0];
    const lastName = tokens.slice(1).join(' ');
    return { firstName, lastName, fullFormatted: `${firstName} ${lastName}` };
  }
  return { firstName: cleaned, lastName: '', fullFormatted: cleaned };
}

function capitalizeLetters(s: string, count: number): string {
  const letters = s.replace(/[^A-Za-zÀ-ÿ]/g, '');
  if (!letters) return '';
  const slice = letters.slice(0, count);
  return slice.charAt(0).toUpperCase() + slice.slice(1).toLowerCase();
}

/**
 * Formate une liste de salariés selon le format RGPD choisi (défaut : Prénom + Initiale, ex "Emilie T.")
 * avec levée d'ambiguïté automatique en cas d'homonymes (ex "Patricia Ta." / "Patricia Th.").
 */
function formatEmployeesList(parsed: ParsedEmployeeName[], format: NameDisplayFormat): string[] {
  if (format === 'full') {
    return Array.from(new Set(parsed.map((p) => p.fullFormatted))).sort((a, b) =>
      a.localeCompare(b, 'fr', { sensitivity: 'base' })
    );
  }

  // Compter les occurrences par prénom seul et par prénom + 1re initiale
  const firstCounts = new Map<string, number>();
  const firstInit1Counts = new Map<string, number>();

  for (const p of parsed) {
    const fKey = p.firstName.toLowerCase();
    firstCounts.set(fKey, (firstCounts.get(fKey) || 0) + 1);
    const i1 = capitalizeLetters(p.lastName, 1);
    const key1 = `${fKey}|${i1.toLowerCase()}`;
    firstInit1Counts.set(key1, (firstInit1Counts.get(key1) || 0) + 1);
  }

  const out = new Set<string>();
  for (const p of parsed) {
    const fKey = p.firstName.toLowerCase();
    const i1 = capitalizeLetters(p.lastName, 1);
    const key1 = `${fKey}|${i1.toLowerCase()}`;

    if (format === 'first_only') {
      if ((firstCounts.get(fKey) || 0) <= 1 || !p.lastName) {
        out.add(p.firstName);
      } else if ((firstInit1Counts.get(key1) || 0) <= 1) {
        out.add(`${p.firstName} ${i1}.`);
      } else {
        const i2 = capitalizeLetters(p.lastName, 2);
        out.add(`${p.firstName} ${i2}.`);
      }
    } else {
      // first_initial (défaut recommandé : Prénom + Initiale, 2 lettres si collision)
      if (!p.lastName) {
        out.add(p.firstName);
      } else if ((firstInit1Counts.get(key1) || 0) <= 1) {
        out.add(`${p.firstName} ${i1}.`);
      } else {
        const i2 = capitalizeLetters(p.lastName, 2);
        out.add(`${p.firstName} ${i2}.`);
      }
    }
  }

  return Array.from(out).sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' }));
}

let cachedActiveSalaries: { ts: number; parsed: ParsedEmployeeName[] } | null = null;
const ACTIVE_SALARIES_TTL_MS = 5 * 60 * 1000;

async function fetchActiveCompanySalariesRaw(force = false): Promise<ParsedEmployeeName[]> {
  if (!force && cachedActiveSalaries && Date.now() - cachedActiveSalaries.ts < ACTIVE_SALARIES_TTL_MS) {
    return cachedActiveSalaries.parsed;
  }
  try {
    const data = await mondayGraphQL<{
      boards: Array<{ items_page?: { items?: MondayRawItem[] } }>;
    }>(
      `query ($boardId: [ID!]!) {
        boards(ids: $boardId) {
          items_page(limit: 500) {
            items {
              id
              name
              column_values(ids: ["${SALARIE_STATUT_COL}"]) { id text }
            }
          }
        }
      }`,
      { boardId: [BOARD_SALARIES_ID] }
    );
    const items = data.boards?.[0]?.items_page?.items || [];
    const seen = new Set<string>();
    const parsed: ParsedEmployeeName[] = [];
    for (const it of items) {
      const statut = (it.column_values?.[0]?.text || '').trim().toLowerCase();
      if (statut === 'sorti') continue;
      const p = parseEmployeeName(it.name);
      if (p && !seen.has(p.fullFormatted.toLowerCase())) {
        seen.add(p.fullFormatted.toLowerCase());
        parsed.push(p);
      }
    }
    parsed.sort((a, b) => a.fullFormatted.localeCompare(b.fullFormatted, 'fr', { sensitivity: 'base' }));
    cachedActiveSalaries = { ts: Date.now(), parsed };
    return parsed;
  } catch (err) {
    logger.warn('Impossible de lire 👥 Liste des Salariés (5108574616) pour le select sanitaire', {
      err: String(err),
    });
    return cachedActiveSalaries?.parsed || [];
  }
}

function normalizeSectorMatchKey(s: string): string {
  return String(s || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function resolveAgentsForSector(
  config: SanitaireAgentsConfig,
  companyActiveFormatted: string[],
  secteur?: string
): {
  responsableName: string;
  agents: string[];
  astreinte: string[];
  effectiveAgents: string[];
} {
  const teams = Array.isArray(config.teams) && config.teams.length > 0 ? config.teams : cloneDefaultTeams();
  if (config.mode === 'teams' || (config.mode === 'all_active' && teams.length > 0 && !config.updatedAt)) {
    const secNorm = normalizeSectorMatchKey(secteur || '');
    const matched =
      (secNorm
        ? teams.find((t) => t.sectors.some((s) => normalizeSectorMatchKey(s) === secNorm))
        : null) || teams[0];
    if (matched) {
      const agents = Array.from(new Set(matched.agents));
      const astreinte = Array.from(new Set(matched.astreinte.filter((a) => !agents.includes(a))));
      return {
        responsableName: matched.responsableName,
        agents,
        astreinte,
        effectiveAgents: [...agents, ...astreinte],
      };
    }
  }

  if (config.mode === 'custom' && config.agents.length > 0) {
    const effective = Array.from(new Set(config.agents)).sort((a, b) =>
      a.localeCompare(b, 'fr', { sensitivity: 'base' })
    );
    return {
      responsableName: '',
      agents: effective,
      astreinte: [],
      effectiveAgents: effective,
    };
  }

  const merged = Array.from(new Set([...companyActiveFormatted, ...config.agents])).sort((a, b) =>
    a.localeCompare(b, 'fr', { sensitivity: 'base' })
  );
  return {
    responsableName: '',
    agents: merged,
    astreinte: [],
    effectiveAgents: merged,
  };
}

async function resolveAgentsForDropdown(
  includeCompanyList = false,
  secteur?: string
): Promise<{
  config: SanitaireAgentsConfig;
  responsableName: string;
  agents: string[];
  astreinte: string[];
  effectiveAgents: string[];
  companyActiveAgents?: string[];
}> {
  const config = await loadAgentsConfig();
  const parsedCompany = await fetchActiveCompanySalariesRaw();
  const formattedCompany = formatEmployeesList(parsedCompany, config.nameFormat);
  const resolved = resolveAgentsForSector(config, formattedCompany, secteur);

  return {
    config,
    responsableName: resolved.responsableName,
    agents: resolved.agents,
    astreinte: resolved.astreinte,
    effectiveAgents: resolved.effectiveAgents,
    companyActiveAgents: includeCompanyList ? formattedCompany : undefined,
  };
}

// ============================================================================
// UTILITAIRES DATES & MAPPERS MONDAY
// ============================================================================

const DAY_KEYS_FROM_JS: DayKey[] = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];
const DAY_LABELS_FR: Record<DayKey, string> = {
  lun: 'Lundi',
  mar: 'Mardi',
  mer: 'Mercredi',
  jeu: 'Jeudi',
  ven: 'Vendredi',
  sam: 'Samedi',
  dim: 'Dimanche',
};

function getParisNow(): {
  isoDate: string;
  displayDate: string;
  hhmm: string;
  minutesOfDay: number;
  dayKey: DayKey;
  dayLabel: string;
} {
  const now = new Date();
  const fmtDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const fmtTime = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const isoDate = fmtDate.format(now); // YYYY-MM-DD
  const hhmm = fmtTime.format(now).replace('h', ':'); // HH:MM
  const [y, m, d] = isoDate.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  const utcDay = new Date(Date.UTC(y, (m || 1) - 1, d || 1)).getUTCDay();
  const dayKey = DAY_KEYS_FROM_JS[utcDay] || 'lun';
  return {
    isoDate,
    displayDate: `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`,
    hhmm,
    minutesOfDay: (hh || 0) * 60 + (mm || 0),
    dayKey,
    dayLabel: DAY_LABELS_FR[dayKey],
  };
}

export function getOrderModeForSector(
  cfg: Pick<SanitaireTourConfig, 'sectorOrderMode'>,
  secteur: string
): TourOrderMode {
  const explicit = cfg.sectorOrderMode?.[secteur];
  if (explicit === 'free' || explicit === 'ordered') return explicit;
  const norm = normalizeSectorMatchKey(secteur);
  if (norm === 'saint nazaire' || norm === 'st nazaire') return 'free';
  return 'ordered';
}

export function isCallWindowOpenFromMinutes(minutesOfDay: number): boolean {
  return Number.isFinite(minutesOfDay) && minutesOfDay >= 8 * 60;
}

function getDirectionForSectorDay(cfg: SanitaireTourConfig, secteur: string, dayKey: DayKey): TourDirection {
  const d = cfg.sectorDayDirections?.[secteur]?.[dayKey];
  return d === 'inverse' ? 'inverse' : 'normal';
}

function getStartCodeForSectorDay(cfg: SanitaireTourConfig, secteur: string, dayKey: DayKey): string {
  return String(cfg.sectorDayStartCode?.[secteur]?.[dayKey] || '').trim().toUpperCase();
}

function isSiteScheduledOnDay(site: SanitaireSiteDto, dayKey: DayKey): boolean {
  const raw = String(site.joursActifs || '').trim();
  if (!raw) return true;
  const tokens = raw
    .toLowerCase()
    .split(/[,;/\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.length === 0) return true;
  return tokens.some((t) => t.startsWith(dayKey));
}

function orderSectorSitesForDay(
  sites: SanitaireSiteDto[],
  direction: TourDirection,
  startCode?: string
): SanitaireSiteDto[] {
  const sorted = [...sites].sort((a, b) => a.ordre - b.ordre || a.code.localeCompare(b.code));
  const directed = direction === 'inverse' ? [...sorted].reverse() : sorted;
  const cleanStart = String(startCode || '').trim().toUpperCase();
  if (!cleanStart) return directed;
  const idx = directed.findIndex((s) => s.code === cleanStart);
  if (idx <= 0) return directed;
  return [...directed.slice(idx), ...directed.slice(0, idx)];
}

function getTop6ForSector(cfg: SanitaireTourConfig, secteur: string): string[] {
  const custom = cfg.sectorTop6?.[secteur];
  if (Array.isArray(custom) && custom.length > 0) return custom;
  return cfg.defaultTop6.length > 0 ? cfg.defaultTop6 : TOP_6_PRIORITIES;
}

export function getMarketInfoForSectorDay(
  cfg: Pick<SanitaireTourConfig, 'sectorMarketDays'>,
  secteur: string,
  dayKey: DayKey
): { isMarketDay: boolean; note: string } | null {
  const entry = cfg.sectorMarketDays?.[secteur];
  if (!entry || !Array.isArray(entry.days) || !entry.days.includes(dayKey)) {
    return null;
  }
  return {
    isMarketDay: true,
    note: String(entry.note || '').trim(),
  };
}

export function matchesSiteCreneau(siteCreneau: string, selectedCreneau: string): boolean {
  const sel = String(selectedCreneau || '').trim().toLowerCase();
  if (!sel || sel === 'all' || sel.includes('toute')) return true;
  const site = String(siteCreneau || '').trim().toLowerCase();
  if (!site) return true;
  if (sel.includes('matin') && !sel.includes('apr')) {
    return site.includes('matin');
  }
  if (sel.includes('apr')) {
    return site.includes('apr');
  }
  return true;
}

function getYesterdayIso(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

function formatFrDate(iso: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return iso || '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

function parseMinutes(hhmm: string): number | null {
  const m = String(hhmm || '').match(/(\d{1,2})\s*[:hH]\s*(\d{2})/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function escapeHtml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parsePassagesCount(label: string): number {
  const m = String(label || '').match(/(\d)/);
  return m ? Math.min(3, Math.max(1, Number(m[1]))) : 1;
}

function passageLabelFromNum(num: number): '1er passage' | '2e passage' | '3e passage' {
  if (num <= 1) return '1er passage';
  if (num === 2) return '2e passage';
  return '3e passage';
}

function mapRawSite(it: MondayRawItem): SanitaireSiteDto {
  const m = new Map<string, string>();
  for (const cv of it.column_values || []) {
    m.set(cv.id, (cv.text || '').trim());
  }
  const passagesLabel = m.get(SITE_COL.passagesJour) || '1 passage';
  return {
    id: String(it.id),
    code: (m.get(SITE_COL.code) || '').toUpperCase(),
    name: (it.name || '').trim(),
    secteur: m.get(SITE_COL.secteur) || 'Saint-Nazaire',
    ordre: Number(m.get(SITE_COL.ordre) || '99') || 99,
    statut: m.get(SITE_COL.statut) || 'Actif',
    saison: m.get(SITE_COL.saison) || "Toute l'année",
    passagesJour: parsePassagesCount(passagesLabel),
    passagesJourLabel: passagesLabel,
    creneau: m.get(SITE_COL.creneau) || 'Matin',
    joursActifs: m.get(SITE_COL.joursActifs) || 'Lun,Mar,Mer,Jeu,Ven,Sam,Dim',
    tel02: m.get(SITE_COL.tel02) || '',
    emailClient: m.get(SITE_COL.emailClient) || '',
    consigne: m.get(SITE_COL.consigne) || '',
    dernierPassage: m.get(SITE_COL.dernierPassage) || '',
    remarqueDernier: m.get(SITE_COL.remarqueDernier) || '',
  };
}

function mapRawPassage(it: MondayRawItem): SanitairePassageDto {
  const m = new Map<string, string>();
  for (const cv of it.column_values || []) {
    m.set(cv.id, (cv.text || '').trim());
  }
  const pLabel = m.get(PASSAGE_COL.passage) || '1er passage';
  const pNum = pLabel.startsWith('3') ? 3 : pLabel.startsWith('2') ? 2 : 1;
  return {
    id: String(it.id),
    code: (m.get(PASSAGE_COL.code) || '').toUpperCase(),
    sanitaire: m.get(PASSAGE_COL.sanitaire) || it.name,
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
    photoUrl: it.assets?.[0]?.public_url || '',
  };
}

function mapRawAnomaly(it: MondayRawItem, todayIso: string, yesterdayIso: string): SanitaireAnomalyDto {
  const m = new Map<string, string>();
  for (const cv of it.column_values || []) {
    m.set(cv.id, (cv.text || '').trim());
  }
  const type = m.get(ANOMALY_COL.type) || 'Anomalie';
  const date = m.get(ANOMALY_COL.date) || '';
  const detail = m.get(ANOMALY_COL.detail) || '';
  const isTag = type.toLowerCase() === 'tag' || /\btag\b/i.test(detail);
  return {
    id: String(it.id),
    name: (it.name || '').trim(),
    code: (m.get(ANOMALY_COL.code) || '').toUpperCase(),
    sanitaire: m.get(ANOMALY_COL.sanitaire) || it.name,
    secteur: m.get(ANOMALY_COL.secteur) || '',
    type,
    detail,
    statut: m.get(ANOMALY_COL.statut) || 'Nouveau',
    date,
    displayDate: formatFrDate(date),
    heure: m.get(ANOMALY_COL.heure) || '',
    salarie: m.get(ANOMALY_COL.salarie) || '',
    commentaire: m.get(ANOMALY_COL.commentaire) || '',
    photoUrl: it.assets?.[0]?.public_url || '',
    isTag,
    isYesterday: date === yesterdayIso,
    isToday: date === todayIso,
  };
}

async function fetchAllSites(): Promise<SanitaireSiteDto[]> {
  const data = await mondayGraphQL<{
    boards: Array<{ items_page?: { items?: MondayRawItem[] } }>;
  }>(
    `query ($boardId: [ID!]!) {
      boards(ids: $boardId) {
        items_page(limit: 500) {
          items { id name column_values { id text } }
        }
      }
    }`,
    { boardId: [BOARD_SITES_ID] }
  );
  const items = data.boards?.[0]?.items_page?.items || [];
  return items
    .map(mapRawSite)
    .sort((a, b) => a.secteur.localeCompare(b.secteur, 'fr') || a.ordre - b.ordre || a.code.localeCompare(b.code));
}

async function fetchRecentPassages(): Promise<SanitairePassageDto[]> {
  const data = await mondayGraphQL<{
    boards: Array<{ items_page?: { items?: MondayRawItem[] } }>;
  }>(
    `query ($boardId: [ID!]!) {
      boards(ids: $boardId) {
        items_page(limit: 500) {
          items { id name assets { id public_url name } column_values { id text } }
        }
      }
    }`,
    { boardId: [BOARD_PASSAGES_ID] }
  );
  const items = data.boards?.[0]?.items_page?.items || [];
  return items.map(mapRawPassage);
}

async function fetchAllAnomalies(todayIso: string, yesterdayIso: string): Promise<SanitaireAnomalyDto[]> {
  const data = await mondayGraphQL<{
    boards: Array<{ items_page?: { items?: MondayRawItem[] } }>;
  }>(
    `query ($boardId: [ID!]!) {
      boards(ids: $boardId) {
        items_page(limit: 500) {
          items { id name assets { id public_url name } column_values { id text } }
        }
      }
    }`,
    { boardId: [BOARD_ANOMALIES_ID] }
  );
  const items = data.boards?.[0]?.items_page?.items || [];
  return items
    .map((it) => mapRawAnomaly(it, todayIso, yesterdayIso))
    .sort((a, b) => `${b.date} ${b.heure}`.localeCompare(`${a.date} ${a.heure}`));
}

async function uploadBase64PhotoToMonday(params: {
  itemId: string;
  columnId: string;
  dataUrl: string;
  fileName: string;
}): Promise<boolean> {
  try {
    const match = String(params.dataUrl || '').match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!match) return false;
    const mime = match[1];
    const base64 = match[2];
    const buffer = Buffer.from(base64, 'base64');
    if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) return false;

    const token = getSecret('MONDAY_API_TOKEN');
    const form = new FormData();
    const mutation = `mutation ($file: File!) { add_file_to_column(item_id: ${Number(params.itemId)}, column_id: "${params.columnId}", file: $file) { id } }`;
    form.append('query', mutation);
    form.append('map', JSON.stringify({ image: 'variables.file' }));
    form.append('image', new Blob([buffer], { type: mime }), params.fileName);

    const resp = await fetch('https://api.monday.com/v2/file', {
      method: 'POST',
      headers: {
        Authorization: token,
        'API-Version': '2024-10',
      },
      body: form,
    });
    if (!resp.ok) {
      logger.warn('Échec upload photo Monday sanitaire', { status: resp.status, itemId: params.itemId });
      return false;
    }
    return true;
  } catch (err) {
    logger.warn('Exception upload photo Monday sanitaire', { err: String(err) });
    return false;
  }
}

// ============================================================================
// API GESTION DES AGENTS DE LA TOURNÉE SANITAIRE (pour Hub & mobile QR)
// ============================================================================

sanitairePublicRouter.get('/api/sanitaire/agents', async (_req: Request, res: Response) => {
  try {
    const data = await resolveAgentsForDropdown(true);
    return res.status(200).json({
      ok: true,
      config: data.config,
      effectiveAgents: data.effectiveAgents,
      companyActiveAgents: data.companyActiveAgents || [],
    });
  } catch (err: any) {
    logger.error('Erreur GET /api/sanitaire/agents', { message: err?.message });
    return res.status(500).json({ ok: false, error: 'Impossible de charger la liste des agents.' });
  }
});

sanitairePublicRouter.post('/api/sanitaire/agents', async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const prev = await loadAgentsConfig();

    const mode: 'teams' | 'custom' | 'all_active' =
      body.mode === 'teams'
        ? 'teams'
        : body.mode === 'custom'
          ? 'custom'
          : body.mode === 'all_active'
            ? 'all_active'
            : prev.mode;

    const rawAgents: string[] = Array.isArray(body.agents)
      ? body.agents.map((s: unknown) => String(s || '').trim()).filter(Boolean)
      : prev.agents;

    const dedupAgents = Array.from(new Set(rawAgents)).sort((a, b) =>
      a.localeCompare(b, 'fr', { sensitivity: 'base' })
    );

    const parsedTeams = Array.isArray(body.teams) ? normalizeResponsableTeams(body.teams) : prev.teams;
    const teams = parsedTeams.length > 0 ? parsedTeams : cloneDefaultTeams();

    const nameFormat: NameDisplayFormat =
      body.nameFormat === 'first_only' || body.nameFormat === 'full' || body.nameFormat === 'first_initial'
        ? body.nameFormat
        : prev.nameFormat;

    const nextCfg: SanitaireAgentsConfig = {
      mode,
      nameFormat,
      agents: dedupAgents,
      teams,
      allowFreeText: body.allowFreeText !== undefined ? Boolean(body.allowFreeText) : prev.allowFreeText,
      updatedAt: new Date().toISOString(),
      updatedBy: body.updatedBy ? String(body.updatedBy).trim() : prev.updatedBy,
    };

    await saveAgentsConfig(nextCfg);
    const resolved = await resolveAgentsForDropdown(true);

    return res.status(200).json({
      ok: true,
      config: resolved.config,
      effectiveAgents: resolved.effectiveAgents,
      companyActiveAgents: resolved.companyActiveAgents || [],
    });
  } catch (err: any) {
    logger.error('Erreur POST /api/sanitaire/agents', { message: err?.message });
    return res.status(500).json({ ok: false, error: 'Impossible de sauvegarder la liste des agents.' });
  }
});

// ============================================================================
// API CONFIG TOURNÉES, SENS PAR JOUR & TOP 6 PRIORITÉS CLIENT (pour Hub & mobile)
// ============================================================================

sanitairePublicRouter.get('/api/sanitaire/config', async (_req: Request, res: Response) => {
  try {
    const config = await loadTourConfig();
    const { dayKey, dayLabel } = getParisNow();
    return res.status(200).json({
      ok: true,
      today: { dayKey, dayLabel },
      config,
    });
  } catch (err: any) {
    logger.error('Erreur GET /api/sanitaire/config', { message: err?.message });
    return res.status(500).json({ ok: false, error: 'Impossible de charger la configuration des tournées.' });
  }
});

sanitairePublicRouter.post('/api/sanitaire/config', async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const prev = await loadTourConfig();

    const customSectors: string[] = Array.isArray(body.customSectors)
      ? Array.from(
          new Set<string>(
            (body.customSectors as unknown[]).map((s) => String(s || '').trim()).filter(Boolean)
          )
        )
      : prev.customSectors;

    const sectorDayDirections =
      body.sectorDayDirections && typeof body.sectorDayDirections === 'object'
        ? body.sectorDayDirections
        : prev.sectorDayDirections;

    const sectorDayStartCode =
      body.sectorDayStartCode && typeof body.sectorDayStartCode === 'object'
        ? body.sectorDayStartCode
        : prev.sectorDayStartCode;

    const defaultTop6 =
      Array.isArray(body.defaultTop6) && body.defaultTop6.length > 0
        ? body.defaultTop6.map((s: unknown) => String(s || '').trim()).filter(Boolean)
        : prev.defaultTop6;

    const sectorTop6 =
      body.sectorTop6 && typeof body.sectorTop6 === 'object' ? body.sectorTop6 : prev.sectorTop6;

    const formConfig =
      body.formConfig && typeof body.formConfig === 'object'
        ? normalizeFormConfig(body.formConfig)
        : prev.formConfig;

    const sectorFormConfig =
      body.sectorFormConfig && typeof body.sectorFormConfig === 'object'
        ? normalizeFormConfigMap(body.sectorFormConfig, false)
        : prev.sectorFormConfig || {};

    const siteFormConfig =
      body.siteFormConfig && typeof body.siteFormConfig === 'object'
        ? normalizeFormConfigMap(body.siteFormConfig, true)
        : prev.siteFormConfig || {};

    const generalInstructions =
      body.generalInstructions !== undefined
        ? String(body.generalInstructions || '').trim().slice(0, 1200)
        : prev.generalInstructions || '';

    const trainingUrl =
      body.trainingUrl !== undefined ? sanitizeSafeHttpUrl(body.trainingUrl) : prev.trainingUrl || '';

    const trainingLabel =
      body.trainingLabel !== undefined
        ? String(body.trainingLabel || '').trim().slice(0, 120) || DEFAULT_TRAINING_LABEL
        : prev.trainingLabel || DEFAULT_TRAINING_LABEL;

    const internalReportEmails =
      body.internalReportEmails !== undefined
        ? String(body.internalReportEmails || '').trim().slice(0, 400)
        : prev.internalReportEmails || '';

    const sectorMarketDays =
      body.sectorMarketDays && typeof body.sectorMarketDays === 'object'
        ? normalizeSectorMarketDays(body.sectorMarketDays)
        : prev.sectorMarketDays || {};

    const seasonMode: SeasonMode =
      body.seasonMode === 'auto' || body.seasonMode === 'Été' || body.seasonMode === 'Hiver'
        ? body.seasonMode
        : body.activeSeason === 'Été'
          ? 'Été'
          : body.activeSeason === 'Hiver'
            ? 'Hiver'
            : prev.seasonMode || 'auto';

    const summerStartMmDd =
      body.summerStartMmDd !== undefined
        ? normalizeMmDd(body.summerStartMmDd, prev.summerStartMmDd || DEFAULT_SUMMER_START_MMDD)
        : prev.summerStartMmDd || DEFAULT_SUMMER_START_MMDD;

    const summerEndMmDd =
      body.summerEndMmDd !== undefined
        ? normalizeMmDd(body.summerEndMmDd, prev.summerEndMmDd || DEFAULT_SUMMER_END_MMDD)
        : prev.summerEndMmDd || DEFAULT_SUMMER_END_MMDD;

    const activeSeason = resolveEffectiveSeason({
      seasonMode,
      summerStartMmDd,
      summerEndMmDd,
      activeSeason: prev.activeSeason || 'Hiver',
    });

    const sectorOrderMode =
      body.sectorOrderMode && typeof body.sectorOrderMode === 'object'
        ? normalizeSectorOrderMode(body.sectorOrderMode)
        : prev.sectorOrderMode || {};

    const nextCfg: SanitaireTourConfig = {
      customSectors,
      seasonMode,
      summerStartMmDd,
      summerEndMmDd,
      activeSeason,
      sectorOrderMode,
      sectorDayDirections,
      sectorDayStartCode,
      defaultTop6,
      sectorTop6,
      formConfig,
      sectorFormConfig,
      siteFormConfig,
      generalInstructions,
      trainingUrl,
      trainingLabel,
      internalReportEmails,
      sectorMarketDays,
      updatedAt: new Date().toISOString(),
      updatedBy: body.updatedBy ? String(body.updatedBy).trim() : prev.updatedBy,
    };

    await saveTourConfig(nextCfg);
    return res.status(200).json({ ok: true, config: nextCfg });
  } catch (err: any) {
    logger.error('Erreur POST /api/sanitaire/config', { message: err?.message });
    return res.status(500).json({ ok: false, error: 'Impossible de sauvegarder la configuration des tournées.' });
  }
});

// Cache mémoire léger pour la traduction mobile (zéro appel externe sur les mêmes consignes)
const mobileTranslateCache = new Map<string, string>();
const ALLOWED_MOBILE_LANGS = new Set(['en', 'es', 'pt', 'ar', 'ro', 'pl', 'tr', 'uk', 'de', 'it']);

sanitairePublicRouter.post('/api/sanitaire/translate', async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const targetLang = String(body.targetLang || '').trim().toLowerCase();
    if (!ALLOWED_MOBILE_LANGS.has(targetLang)) {
      return res.status(400).json({ ok: false, error: 'Langue non supportée.' });
    }
    const rawTexts: string[] = Array.isArray(body.texts)
      ? body.texts.slice(0, 40).map((t: unknown) => String(t || '').trim().slice(0, 400))
      : [];
    if (rawTexts.length === 0) {
      return res.status(200).json({ ok: true, translations: [] });
    }

    const results = new Array<string>(rawTexts.length);
    const toTranslateIdx: number[] = [];
    const toTranslateTexts: string[] = [];

    rawTexts.forEach((txt, idx) => {
      if (!txt) {
        results[idx] = '';
        return;
      }
      const cacheKey = `${targetLang}|${txt}`;
      const hit = mobileTranslateCache.get(cacheKey);
      if (hit !== undefined) {
        results[idx] = hit;
      } else {
        toTranslateIdx.push(idx);
        toTranslateTexts.push(txt);
      }
    });

    if (toTranslateTexts.length > 0) {
      const translated = await translateBatchTexts(toTranslateTexts, targetLang);
      translated.forEach((tr, i) => {
        const origIdx = toTranslateIdx[i];
        const origTxt = toTranslateTexts[i];
        const cleanTr = String(tr || origTxt);
        results[origIdx] = cleanTr;
        if (mobileTranslateCache.size > 2000) mobileTranslateCache.clear();
        mobileTranslateCache.set(`${targetLang}|${origTxt}`, cleanTr);
      });
    }

    return res.status(200).json({ ok: true, targetLang, translations: results });
  } catch (err: any) {
    logger.warn('Erreur POST /api/sanitaire/translate', { message: err?.message });
    return res.status(500).json({ ok: false, error: 'Traduction temporairement indisponible.' });
  }
});

// ============================================================================
// API JSON PUBLIQUE (mobile QR + Hub Global)
// ============================================================================

sanitairePublicRouter.get('/api/sanitaire/overview', async (_req: Request, res: Response) => {
  try {
    const { isoDate, displayDate, hhmm, minutesOfDay, dayKey, dayLabel } = getParisNow();
    const yesterdayIso = getYesterdayIso(isoDate);
    const [sites, passages, anomalies, tourConfig] = await Promise.all([
      fetchAllSites(),
      fetchRecentPassages(),
      fetchAllAnomalies(isoDate, yesterdayIso),
      loadTourConfig(),
    ]);
    const todayPassages = passages.filter((p) => p.date === isoDate);
    const openAnomaliesByCode: Record<string, number> = {};
    for (const a of anomalies) {
      if (a.statut !== 'Résolu') {
        openAnomaliesByCode[a.code] = (openAnomaliesByCode[a.code] || 0) + 1;
      }
    }
    const allSectors = Array.from(new Set([...sites.map((s) => s.secteur), ...tourConfig.customSectors]));
    const todayDirectionsBySector: Record<string, TourDirection> = {};
    const todayStartCodesBySector: Record<string, string> = {};
    const orderModeBySector: Record<string, TourOrderMode> = {};
    const todayMarketBySector: Record<string, { isMarketDay: boolean; note: string }> = {};
    for (const sec of allSectors) {
      todayDirectionsBySector[sec] = getDirectionForSectorDay(tourConfig, sec, dayKey);
      todayStartCodesBySector[sec] = getStartCodeForSectorDay(tourConfig, sec, dayKey);
      orderModeBySector[sec] = getOrderModeForSector(tourConfig, sec);
      const mInfo = getMarketInfoForSectorDay(tourConfig, sec, dayKey);
      if (mInfo) todayMarketBySector[sec] = mInfo;
    }
    const enrichedSites = sites.map((s) => ({
      ...s,
      scheduledToday: isSiteScheduledOnDay(s, dayKey),
    }));
    return res.status(200).json({
      ok: true,
      today: {
        isoDate,
        displayDate,
        hhmm,
        minutesOfDay,
        callWindowOpen: isCallWindowOpenFromMinutes(minutesOfDay),
        dayKey,
        dayLabel,
      },
      activeSeason: resolveEffectiveSeason(tourConfig, isoDate),
      orderModeBySector,
      sites: enrichedSites,
      todayPassages,
      openAnomaliesByCode,
      todayDirectionsBySector,
      todayStartCodesBySector,
      todayMarketBySector,
      generalInstructions: tourConfig.generalInstructions || '',
      trainingUrl: tourConfig.trainingUrl || '',
      trainingLabel: tourConfig.trainingLabel || DEFAULT_TRAINING_LABEL,
      tourConfig,
      top6: tourConfig.defaultTop6,
    });
  } catch (err: any) {
    logger.error('Erreur GET /api/sanitaire/overview', { message: err?.message });
    return res.status(500).json({ ok: false, error: 'Impossible de charger la tournée sanitaire.' });
  }
});

sanitairePublicRouter.get('/api/sanitaire/site/:code', async (req: Request, res: Response) => {
  try {
    const cleanCode = String(req.params.code || '').trim().toUpperCase();
    const { isoDate, displayDate, hhmm, minutesOfDay, dayKey, dayLabel } = getParisNow();
    const yesterdayIso = getYesterdayIso(isoDate);

    const [sites, passages, anomalies, tourConfig] = await Promise.all([
      fetchAllSites(),
      fetchRecentPassages(),
      fetchAllAnomalies(isoDate, yesterdayIso),
      loadTourConfig(),
    ]);

    const site = sites.find((s) => s.code === cleanCode);
    if (!site) {
      return res.status(404).json({ ok: false, error: `Sanitaire « ${cleanCode} » introuvable.` });
    }

    const resolvedAgents = await resolveAgentsForDropdown(false, site.secteur);
    const activeSeason = resolveEffectiveSeason(tourConfig, isoDate);
    const orderMode = getOrderModeForSector(tourConfig, site.secteur);

    const todayPassages = passages.filter((p) => p.date === isoDate);
    const siteTodayPassages = todayPassages
      .filter((p) => p.code === site.code)
      .sort((a, b) => a.passageNum - b.passageNum);

    const expectedPassages = Math.min(3, Math.max(1, site.passagesJour || 1));
    const alreadyCompletedExpected = siteTodayPassages.length >= expectedPassages;
    const nextPassageNum = Math.min(3, siteTodayPassages.length + 1);
    const nextPassageLabel =
      expectedPassages === 1 && siteTodayPassages.length === 0
        ? 'Passage unique'
        : alreadyCompletedExpected
          ? `${passageLabelFromNum(nextPassageNum)} (suppl.)`
          : `${passageLabelFromNum(nextPassageNum)} (${nextPassageNum}/${expectedPassages})`;

    // Protection anti-double scan accidentel < 15 minutes
    let recentScanWarning: string | null = null;
    if (siteTodayPassages.length > 0) {
      const last = siteTodayPassages[siteTodayPassages.length - 1];
      const lastMin = parseMinutes(last.heure);
      if (lastMin !== null && Math.abs(minutesOfDay - lastMin) < 15) {
        recentScanWarning = `Attention : un scan (« ${last.passageLabel} » par ${last.salarie || 'un agent'}) a déjà été enregistré il y a moins de 15 min à ${last.heure}.`;
      }
    }

    // Anomalies & Tags en cours sur ce sanitaire (Board 3, statut !== 'Résolu')
    const openAnomalies = anomalies.filter((a) => a.code === site.code && a.statut !== 'Résolu');
    const openTags = openAnomalies.filter((a) => a.isTag);
    const openOtherAnomalies = openAnomalies.filter((a) => !a.isTag);

    // Dernier scan enregistré sur ce sanitaire (aujourd'hui ou jour précédent) sur Board 2
    const allSitePassagesSorted = passages
      .filter((p) => p.code === site.code && p.date)
      .sort((a, b) => `${b.date} ${b.heure}`.localeCompare(`${a.date} ${a.heure}`));

    const latestRaw = allSitePassagesSorted[0] || null;
    const lastPassage = latestRaw
      ? {
          ...latestRaw,
          displayDate: formatFrDate(latestRaw.date),
          isToday: latestRaw.date === isoDate,
          isYesterday: latestRaw.date === yesterdayIso,
        }
      : null;

    // Progression du secteur aujourd'hui selon le planning du jour (L-D), le sens et le point de départ
    const todayDirection = getDirectionForSectorDay(tourConfig, site.secteur, dayKey);
    const todayStartCode = getStartCodeForSectorDay(tourConfig, site.secteur, dayKey);
    const sectorActiveSites = sites.filter(
      (s) =>
        s.secteur === site.secteur &&
        s.statut === 'Actif' &&
        (activeSeason === 'Été' ? s.saison !== 'Hiver uniquement' : s.saison !== 'Été uniquement') &&
        (isSiteScheduledOnDay(s, dayKey) || s.code === site.code)
    );
    const orderedSectorSites = orderSectorSitesForDay(sectorActiveSites, todayDirection, todayStartCode);
    const doneCodes = new Set(todayPassages.map((p) => p.code));
    const doneCount = orderedSectorSites.filter((s) => doneCodes.has(s.code)).length;
    const missingSites = orderedSectorSites.filter((s) => !doneCodes.has(s.code));

    const curIdx = orderedSectorSites.findIndex((s) => s.code === site.code);
    const rotatedAfterCurrent =
      curIdx >= 0
        ? [...orderedSectorSites.slice(curIdx + 1), ...orderedSectorSites.slice(0, curIdx)]
        : orderedSectorSites;
    const nextInLoop = orderMode === 'free' ? null : rotatedAfterCurrent.find((s) => !doneCodes.has(s.code)) || null;

    const siteTop6 = getTop6ForSector(tourConfig, site.secteur);
    const resolvedForm = resolveFormConfigForSite(tourConfig, site.secteur, site.code);
    const todayMarketInfo = getMarketInfoForSectorDay(tourConfig, site.secteur, dayKey);

    return res.status(200).json({
      ok: true,
      today: {
        isoDate,
        displayDate,
        hhmm,
        minutesOfDay,
        callWindowOpen: isCallWindowOpenFromMinutes(minutesOfDay),
        yesterdayIso,
        dayKey,
        dayLabel,
      },
      site,
      siteTodayPassages,
      openAnomalies,
      openTags,
      openOtherAnomalies,
      lastPassage,
      agents: resolvedAgents.agents,
      astreinteAgents: resolvedAgents.astreinte,
      responsableName: resolvedAgents.responsableName,
      agentsMode: resolvedAgents.config.mode,
      agentsNameFormat: resolvedAgents.config.nameFormat,
      allowFreeTextAgent: resolvedAgents.config.allowFreeText,
      activeSeason,
      orderMode,
      todayDirection,
      todayStartCode,
      todayMarketInfo,
      generalInstructions: tourConfig.generalInstructions || '',
      trainingUrl: tourConfig.trainingUrl || '',
      trainingLabel: tourConfig.trainingLabel || DEFAULT_TRAINING_LABEL,
      formConfig: resolvedForm.formConfig,
      formConfigSource: resolvedForm.source,
      expectedPassages,
      alreadyCompletedExpected,
      nextPassageNum,
      nextPassageLabel,
      alreadyCompletedAllPasses: siteTodayPassages.length >= 3,
      recentScanWarning,
      sectorProgress: {
        secteur: site.secteur,
        orderMode,
        direction: todayDirection,
        doneCount,
        totalCount: orderedSectorSites.length,
        missingCount: missingSites.length,
        nextSite: nextInLoop
          ? { code: nextInLoop.code, name: nextInLoop.name, ordre: nextInLoop.ordre, consigne: nextInLoop.consigne }
          : null,
      },
      top6: siteTop6,
    });
  } catch (err: any) {
    logger.error('Erreur GET /api/sanitaire/site/:code', { message: err?.message });
    return res.status(500).json({ ok: false, error: 'Service momentanément indisponible.' });
  }
});

sanitairePublicRouter.post('/api/sanitaire/site/:code/submit', async (req: Request, res: Response) => {
  try {
    const cleanCode = String(req.params.code || '').trim().toUpperCase();
    const { isoDate, displayDate, hhmm, dayKey } = getParisNow();
    const yesterdayIso = getYesterdayIso(isoDate);

    const [sites, passages, anomalies, tourConfig] = await Promise.all([
      fetchAllSites(),
      fetchRecentPassages(),
      fetchAllAnomalies(isoDate, yesterdayIso),
      loadTourConfig(),
    ]);

    const site = sites.find((s) => s.code === cleanCode);
    if (!site) {
      return res.status(404).json({ ok: false, error: `Sanitaire « ${cleanCode} » introuvable.` });
    }

    const body = req.body || {};
    const salarie = String(body.salarie || '').trim();
    if (!salarie) {
      return res.status(400).json({ ok: false, error: 'Merci de sélectionner ou renseigner votre Prénom / Nom.' });
    }

    const siteTodayPassages = passages.filter((p) => p.date === isoDate && p.code === site.code);
    const requestedPass = Number(body.passageNum || 0);
    const passageNum =
      requestedPass >= 1 && requestedPass <= 3 ? requestedPass : Math.min(3, siteTodayPassages.length + 1);
    const passageLabel = passageLabelFromNum(passageNum);

    const anomaliesArr: string[] = Array.isArray(body.anomalies)
      ? body.anomalies.map((x: unknown) => String(x || '').trim()).filter(Boolean)
      : [];
    const presenceSdf = Boolean(body.presenceSdf);

    // Nouveau statut tag 4 choix (compatible avec l'ancien booléen tagSignale)
    const rawTagStatus = String(body.tagStatus || '').trim();
    const tagStatus: 'none' | 'still_present' | 'new_tag' | 'removed' =
      rawTagStatus === 'still_present' || rawTagStatus === 'new_tag' || rawTagStatus === 'removed' || rawTagStatus === 'none'
        ? rawTagStatus
        : body.tagSignale
          ? 'new_tag'
          : 'none';

    const tagTaille = String(body.tagTaille || '').trim();
    const tagEmplacement = String(body.tagEmplacement || '').trim();
    const tagInfo = String(body.tagInfo || '').trim();
    const ferme = Boolean(body.ferme);
    const fermetureMotif = String(body.fermetureMotif || '').trim();
    const commentaire = String(body.commentaire || '').trim();
    const photoBase64 = typeof body.photoBase64 === 'string' ? body.photoBase64 : '';

    const requestedResolvedIds: string[] = Array.isArray(body.resolvedAnomalyIds)
      ? body.resolvedAnomalyIds.map((x: unknown) => String(x || '').trim()).filter(Boolean)
      : [];

    if (ferme && !fermetureMotif) {
      return res.status(400).json({ ok: false, error: 'Merci de préciser le motif de fermeture.' });
    }

    // 0. Clôturer dans Board 3 les anomalies de la veille marquées "Résolu" + les tags ouverts si "Tag enlevé"
    const siteOpenAnomalies = anomalies.filter((a) => a.code === site.code && a.statut !== 'Résolu');
    const toResolveMap = new Map<string, SanitaireAnomalyDto>();
    for (const id of requestedResolvedIds) {
      const found = siteOpenAnomalies.find((a) => a.id === id);
      if (found) toResolveMap.set(found.id, found);
    }
    if (tagStatus === 'removed') {
      for (const a of siteOpenAnomalies) {
        if (a.isTag) toResolveMap.set(a.id, a);
      }
    }

    let resolvedCount = 0;
    const resolvedSummaries: string[] = [];
    if (toResolveMap.size > 0) {
      await Promise.all(
        Array.from(toResolveMap.values()).map(async (anom) => {
          try {
            await mondayGraphQL(
              `mutation ($boardId: ID!, $itemId: ID!, $cols: JSON!) {
                change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $cols) { id }
              }`,
              {
                boardId: BOARD_ANOMALIES_ID,
                itemId: anom.id,
                cols: JSON.stringify({ [ANOMALY_COL.statut]: { label: 'Résolu' } }),
              }
            );
            resolvedCount++;
            resolvedSummaries.push(anom.detail || anom.type);
          } catch (err) {
            logger.warn('Échec clôture anomalie veille', { anomId: anom.id, err: String(err) });
          }
        })
      );
    }

    const openTagReference = siteOpenAnomalies.find((a) => a.isTag);
    let tagSummary = '';
    if (tagStatus === 'new_tag') {
      tagSummary = `Nouveau TAG (${[tagTaille, tagEmplacement, tagInfo].filter(Boolean).join(' · ') || 'Signalé'})`;
    } else if (tagStatus === 'still_present') {
      const refDetail = openTagReference?.detail || [tagTaille, tagEmplacement, tagInfo].filter(Boolean).join(' · ');
      tagSummary = `TAG toujours présent${refDetail ? ` (${refDetail})` : ''}`;
    } else if (tagStatus === 'removed') {
      tagSummary = 'TAG enlevé ✅';
    }

    const tagPresentInSite = tagStatus === 'new_tag' || tagStatus === 'still_present';

    const anomaliesText = [
      ...anomaliesArr,
      ...(presenceSdf ? ['Présence SDF'] : []),
      ...(tagSummary ? [tagSummary] : []),
      ...(ferme ? [`FERMETURE : ${fermetureMotif}`] : []),
      ...(resolvedSummaries.length > 0 ? [`Clôturé : ${resolvedSummaries.join(', ')}`] : []),
    ].join(' | ');

    let resultat: 'RAS' | 'Anomalie' | 'Tag signalé' | 'Présence SDF' | 'Fermé' = 'RAS';
    if (ferme) resultat = 'Fermé';
    else if (anomaliesArr.length > 0) resultat = 'Anomalie';
    else if (tagPresentInSite) resultat = 'Tag signalé';
    else if (presenceSdf) resultat = 'Présence SDF';

    // 1. Créer la ligne d'historique FO-COMMU003 dans Board 2 (5110133798)
    const passageName = `${site.name} — ${displayDate} ${hhmm} (${passageLabel})`;
    const passageCols: Record<string, unknown> = {
      [PASSAGE_COL.code]: site.code,
      [PASSAGE_COL.sanitaire]: site.name,
      [PASSAGE_COL.secteur]: { label: site.secteur },
      [PASSAGE_COL.date]: { date: isoDate },
      [PASSAGE_COL.heure]: hhmm,
      [PASSAGE_COL.passage]: { label: passageLabel },
      [PASSAGE_COL.salarie]: salarie,
      [PASSAGE_COL.resultat]: { label: resultat },
      [PASSAGE_COL.anomalies]: anomaliesText || 'RAS',
      [PASSAGE_COL.sdf]: presenceSdf ? { checked: 'true' } : null,
      [PASSAGE_COL.tag]: tagPresentInSite ? { checked: 'true' } : null,
      [PASSAGE_COL.ferme]: ferme ? { checked: 'true' } : null,
      [PASSAGE_COL.commentaire]: commentaire ? { text: commentaire } : null,
    };

    const createdPassage = await mondayGraphQL<{ create_item?: { id: string } }>(
      `mutation ($boardId: ID!, $name: String!, $cols: JSON!) {
        create_item(board_id: $boardId, item_name: $name, column_values: $cols, create_labels_if_missing: true) { id }
      }`,
      {
        boardId: BOARD_PASSAGES_ID,
        name: passageName.slice(0, 240),
        cols: JSON.stringify(passageCols),
      }
    );
    const passageItemId = createdPassage.create_item?.id || '';

    // 2. Mettre à jour "Dernier passage" & "Remarque dernier passage" sur Board 1 (5110133797)
    const dernierLabel = `${displayDate} ${hhmm} · ${passageLabel} · ${resultat} (${salarie})`;
    const remarquePourSuivant = [
      anomaliesText && anomaliesText !== 'RAS' ? `[${resultat}] ${anomaliesText}` : '',
      commentaire,
    ]
      .filter(Boolean)
      .join(' — ');

    await mondayGraphQL(
      `mutation ($boardId: ID!, $itemId: ID!, $cols: JSON!) {
        change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $cols) { id }
      }`,
      {
        boardId: BOARD_SITES_ID,
        itemId: site.id,
        cols: JSON.stringify({
          [SITE_COL.dernierPassage]: dernierLabel,
          [SITE_COL.remarqueDernier]: { text: remarquePourSuivant || `RAS (${displayDate} ${hhmm})` },
        }),
      }
    );

    // 3. Si NOUVELLE anomalie / nouveau tag / SDF / fermeture -> créer une fiche dans Board 3 (5110133801)
    // (Si "Tag toujours présent", pas de doublon dans Board 3 : le ticket ouvert de la veille reste actif !)
    let anomalyItemId = '';
    let closureEmailSent = false;
    const hasNewIncident = ferme || anomaliesArr.length > 0 || tagStatus === 'new_tag' || presenceSdf;

    if (hasNewIncident) {
      const incidentType: 'Fermeture' | 'Anomalie' | 'Tag' | 'Présence SDF' = ferme
        ? 'Fermeture'
        : anomaliesArr.length > 0
          ? 'Anomalie'
          : tagStatus === 'new_tag'
            ? 'Tag'
            : 'Présence SDF';

      if (ferme && site.emailClient && site.emailClient.includes('@')) {
        try {
          const attachments: Array<{ name: string; content: string }> = [];
          const photoMatch = photoBase64.match(/^data:image\/([a-zA-Z0-9.+-]+);base64,(.+)$/);
          if (photoMatch) {
            attachments.push({
              name: `fermeture_${site.code}_${isoDate}.${photoMatch[1] === 'png' ? 'png' : 'jpg'}`,
              content: photoMatch[2],
            });
          }
          const html = `
            <div style="font-family:'Plus Jakarta Sans',Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;border:1px solid #E2E8F0;border-radius:14px;overflow:hidden;background-color:#FFFFFF;">
              <table width="100%" cellpadding="0" cellspacing="0" border="0" role="presentation" style="border-collapse:collapse;">
                <tr>
                  <td bgcolor="#B91C1C" style="background-color:#B91C1C;background-image:linear-gradient(135deg,#991B1B 0%,#B91C1C 100%);color:#FFFFFF;padding:18px 22px;">
                    <div style="font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#FEE2E2;font-weight:700;">Alerte Instant T — Groupe Facility</div>
                    <h2 style="margin:6px 0 0;font-size:20px;color:#FFFFFF;font-family:'Ruda',Arial,sans-serif;">🚨 Fermeture de sanitaire signalée</h2>
                  </td>
                </tr>
              </table>
              <div style="padding:20px 22px;color:#0F172A;font-size:14px;line-height:1.5;">
                <p style="margin-top:0;">Bonjour,</p>
                <p>Notre agent en tournée vient de procéder à la <strong>fermeture temporaire</strong> du sanitaire suivant :</p>
                <table width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;background-color:#F8FAFC;border:1px solid #E2E8F0;margin:14px 0;">
                  <tr><td style="padding:8px 12px;font-weight:700;color:#475569;width:38%;border-bottom:1px solid #E2E8F0;">Sanitaire</td><td style="padding:8px 12px;font-weight:700;border-bottom:1px solid #E2E8F0;">${escapeHtml(site.name)} (${escapeHtml(site.code)})</td></tr>
                  <tr><td style="padding:8px 12px;font-weight:700;color:#475569;border-bottom:1px solid #E2E8F0;">Secteur / Client</td><td style="padding:8px 12px;border-bottom:1px solid #E2E8F0;">${escapeHtml(site.secteur)}</td></tr>
                  <tr><td style="padding:8px 12px;font-weight:700;color:#475569;border-bottom:1px solid #E2E8F0;">Date &amp; Heure</td><td style="padding:8px 12px;border-bottom:1px solid #E2E8F0;">${escapeHtml(displayDate)} à ${escapeHtml(hhmm)} (${escapeHtml(passageLabel)})</td></tr>
                  <tr><td style="padding:8px 12px;font-weight:700;color:#475569;border-bottom:1px solid #E2E8F0;">Motif de fermeture</td><td style="padding:8px 12px;color:#B91C1C;font-weight:700;border-bottom:1px solid #E2E8F0;">${escapeHtml(fermetureMotif)}</td></tr>
                  <tr><td style="padding:8px 12px;font-weight:700;color:#475569;border-bottom:1px solid #E2E8F0;">Agent intervenant</td><td style="padding:8px 12px;border-bottom:1px solid #E2E8F0;">${escapeHtml(salarie)}</td></tr>
                  ${commentaire ? `<tr><td style="padding:8px 12px;font-weight:700;color:#475569;">Observations</td><td style="padding:8px 12px;">${escapeHtml(commentaire)}</td></tr>` : ''}
                </table>
                ${attachments.length > 0 ? '<p style="font-size:13px;color:#0369A1;">📎 Une photo justificative prise sur place est jointe à cet e-mail.</p>' : ''}
                <p style="font-size:12px;color:#64748B;margin-bottom:0;">Message automatique envoyé depuis le Hub Tournée Sanitaire — Groupe Facility.</p>
              </div>
            </div>`;
          await sendCustomHtmlEmail({
            toEmail: site.emailClient,
            subject: `🚨 Fermeture sanitaire : ${site.name} (${site.secteur}) — ${displayDate} ${hhmm}`,
            htmlContent: html,
            tags: ['tournee-sanitaire', 'fermeture-instant-t'],
            attachment: attachments,
          });
          closureEmailSent = true;
        } catch (mailErr) {
          logger.warn('Échec envoi mail fermeture sanitaire', { err: String(mailErr) });
        }
      }

      const anomDetail = [
        ...anomaliesArr,
        ...(presenceSdf ? ['Présence SDF'] : []),
        ...(tagStatus === 'new_tag' ? [tagSummary] : []),
        ...(ferme ? [`FERMETURE : ${fermetureMotif}`] : []),
      ].join(' | ');

      const anomCols: Record<string, unknown> = {
        [ANOMALY_COL.code]: site.code,
        [ANOMALY_COL.sanitaire]: site.name,
        [ANOMALY_COL.secteur]: { label: site.secteur },
        [ANOMALY_COL.type]: { label: incidentType },
        [ANOMALY_COL.detail]: (anomDetail || anomaliesText).slice(0, 240),
        [ANOMALY_COL.statut]: { label: closureEmailSent ? 'Client prévenu' : 'Nouveau' },
        [ANOMALY_COL.date]: { date: isoDate },
        [ANOMALY_COL.heure]: hhmm,
        [ANOMALY_COL.salarie]: salarie,
        [ANOMALY_COL.commentaire]: commentaire ? { text: commentaire } : null,
      };

      const createdAnom = await mondayGraphQL<{ create_item?: { id: string } }>(
        `mutation ($boardId: ID!, $name: String!, $cols: JSON!) {
          create_item(board_id: $boardId, item_name: $name, column_values: $cols, create_labels_if_missing: true) { id }
        }`,
        {
          boardId: BOARD_ANOMALIES_ID,
          name: `[${incidentType}] ${site.name} — ${displayDate} ${hhmm}`.slice(0, 240),
          cols: JSON.stringify(anomCols),
        }
      );
      anomalyItemId = createdAnom.create_item?.id || '';
    }

    // 4. Upload photo dans Monday (en parallèle sur le Passage et sur l'Anomalie si présente)
    let photoUploaded = false;
    if (photoBase64 && passageItemId) {
      const fileName = `sanitaire_${site.code}_${isoDate}_${hhmm.replace(':', 'h')}.jpg`;
      const uploads = [
        uploadBase64PhotoToMonday({
          itemId: passageItemId,
          columnId: PASSAGE_COL.photo,
          dataUrl: photoBase64,
          fileName,
        }),
      ];
      if (anomalyItemId) {
        uploads.push(
          uploadBase64PhotoToMonday({
            itemId: anomalyItemId,
            columnId: ANOMALY_COL.photo,
            dataUrl: photoBase64,
            fileName,
          })
        );
      }
      const results = await Promise.all(uploads);
      photoUploaded = results.some(Boolean);
    }

    const todayDirection = getDirectionForSectorDay(tourConfig, site.secteur, dayKey);
    const todayStartCode = getStartCodeForSectorDay(tourConfig, site.secteur, dayKey);
    const orderMode = getOrderModeForSector(tourConfig, site.secteur);
    const activeSeason = resolveEffectiveSeason(tourConfig, isoDate);
    const sectorActiveSites = sites.filter(
      (s) =>
        s.secteur === site.secteur &&
        s.statut === 'Actif' &&
        (activeSeason === 'Été' ? s.saison !== 'Hiver uniquement' : s.saison !== 'Été uniquement') &&
        (isSiteScheduledOnDay(s, dayKey) || s.code === site.code)
    );
    const orderedSectorSites = orderSectorSitesForDay(sectorActiveSites, todayDirection, todayStartCode);
    const doneCodes = new Set(passages.filter((p) => p.date === isoDate).map((p) => p.code));
    doneCodes.add(site.code);
    const missingSites = orderedSectorSites.filter((s) => !doneCodes.has(s.code));
    const curIdx = orderedSectorSites.findIndex((s) => s.code === site.code);
    const rotatedAfterCurrent =
      curIdx >= 0
        ? [...orderedSectorSites.slice(curIdx + 1), ...orderedSectorSites.slice(0, curIdx)]
        : orderedSectorSites;
    const nextInLoop = orderMode === 'free' ? null : rotatedAfterCurrent.find((s) => !doneCodes.has(s.code)) || null;
    const submitNow = getParisNow();

    return res.status(200).json({
      ok: true,
      passageItemId,
      anomalyItemId: anomalyItemId || null,
      resolvedCount,
      passageLabel,
      resultat,
      date: displayDate,
      heure: hhmm,
      callWindowOpen: isCallWindowOpenFromMinutes(submitNow.minutesOfDay),
      photoUploaded,
      closureEmailSent,
      tel02: site.tel02,
      sectorProgress: {
        secteur: site.secteur,
        orderMode,
        doneCount: sectorActiveSites.length - missingSites.length,
        totalCount: sectorActiveSites.length,
        missingCount: missingSites.length,
        missingSites: missingSites.map((s) => ({ code: s.code, name: s.name })),
        nextSite: nextInLoop ? { code: nextInLoop.code, name: nextInLoop.name, ordre: nextInLoop.ordre } : null,
      },
    });
  } catch (err: any) {
    logger.error('Erreur POST /api/sanitaire/site/:code/submit', { message: err?.message });
    return res.status(500).json({ ok: false, error: 'Impossible d’enregistrer le passage. Réessayez.' });
  }
});

function parseInternalCcEmails(raw?: string): Array<{ email: string }> {
  const parts = String(raw || '')
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));
  return Array.from(new Set(parts.map((e) => e.toLowerCase()))).map((email) => ({ email }));
}

function getDayInfoForIsoDate(isoDate: string): { displayDate: string; dayKey: DayKey; dayLabel: string } {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));
  const dayKey = DAY_KEYS_FROM_JS[dt.getUTCDay()] || 'lun';
  return {
    displayDate: formatFrDate(isoDate),
    dayKey,
    dayLabel: DAY_LABELS_FR[dayKey] || 'Lundi',
  };
}

sanitairePublicRouter.post('/api/sanitaire/tour/report-pdf', async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const targetSec = String(body.secteur || '').trim();
    if (!targetSec) {
      return res.status(400).json({ ok: false, error: 'Paramètre "secteur" requis pour générer la synthèse PDF.' });
    }
    const salarie = String(body.salarie || '').trim() || 'Équipe terrain';
    const rawSaison = String(body.saison || '').trim();
    const rawCreneau = String(body.creneau || '').trim();
    const creneau = rawCreneau === 'Matin' || rawCreneau === 'Après-midi' ? rawCreneau : '';
    const tourStartTime = /^\d{2}:\d{2}$/.test(String(body.tourStartTime || '').trim())
      ? String(body.tourStartTime).trim()
      : '';
    const nowInfo = getParisNow();
    const requestedIso = /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || '').trim())
      ? String(body.date).trim()
      : nowInfo.isoDate;
    const { displayDate, dayKey, dayLabel } = getDayInfoForIsoDate(requestedIso);

    const [sites, passages, allAnomalies, tourConfig] = await Promise.all([
      fetchAllSites(),
      fetchRecentPassages(),
      fetchAllAnomalies(requestedIso, requestedIso),
      loadTourConfig(),
    ]);
    const saison = rawSaison === 'Été' || rawSaison === 'Hiver' ? rawSaison : resolveEffectiveSeason(tourConfig, requestedIso);

    const secSites = sites.filter(
      (s) =>
        s.secteur === targetSec &&
        s.statut === 'Actif' &&
        isSiteScheduledOnDay(s, dayKey) &&
        (saison === 'Été' ? s.saison !== 'Hiver uniquement' : s.saison !== 'Été uniquement') &&
        matchesSiteCreneau(s.creneau, creneau)
    );
    const secSiteCodes = new Set(secSites.map((s) => s.code));
    const dayPassages = passages.filter(
      (p) => p.date === requestedIso && p.secteur === targetSec && (secSiteCodes.size === 0 || secSiteCodes.has(p.code))
    );
    const doneSet = new Set(dayPassages.map((p) => p.code));
    const missing = secSites.filter((s) => !doneSet.has(s.code));
    const dayAnomalies = allAnomalies.filter((a) => a.date === requestedIso && a.secteur === targetSec);
    const marketToday = getMarketInfoForSectorDay(tourConfig, targetSec, dayKey);

    const agentsDetected = Array.from(new Set(dayPassages.map((p) => p.salarie).filter(Boolean))).join(', ');
    const pdf = await generateSanitaireClientReportPdf({
      secteur: targetSec,
      displayDate,
      dayLabel,
      hhmm: nowInfo.hhmm,
      tourStartTime: tourStartTime || undefined,
      saison,
      creneau: creneau || undefined,
      salarie: agentsDetected || salarie,
      totalScheduledSites: secSites.length,
      doneSitesCount: doneSet.size,
      passages: dayPassages,
      anomaliesOfDay: dayAnomalies,
      missingSites: missing,
      marketInfo: marketToday,
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${pdf.filename}"`);
    res.setHeader('X-Pdf-Filename', pdf.filename);
    return res.status(200).send(Buffer.from(pdf.bytes));
  } catch (err: any) {
    logger.error('Erreur POST /api/sanitaire/tour/report-pdf', { message: err?.message });
    return res.status(500).json({ ok: false, error: 'Impossible de générer la synthèse PDF client.' });
  }
});

sanitairePublicRouter.post('/api/sanitaire/tour/report', async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const secteurs: string[] =
      Array.isArray(body.secteurs) && body.secteurs.length > 0
        ? body.secteurs.map((s: unknown) => String(s || '').trim()).filter(Boolean)
        : [];
    const overrideEmail = String(body.toEmail || '').trim();
    const salarie = String(body.salarie || '').trim() || 'Équipe terrain';
    const rawSaison = String(body.saison || '').trim();
    const rawCreneau = String(body.creneau || '').trim();
    const creneau = rawCreneau === 'Matin' || rawCreneau === 'Après-midi' ? rawCreneau : '';
    const tourStartTime = /^\d{2}:\d{2}$/.test(String(body.tourStartTime || '').trim())
      ? String(body.tourStartTime).trim()
      : '';
    const { isoDate, displayDate, hhmm, dayKey, dayLabel } = getParisNow();

    const [sites, passages, allAnomalies, tourConfig] = await Promise.all([
      fetchAllSites(),
      fetchRecentPassages(),
      fetchAllAnomalies(isoDate, isoDate),
      loadTourConfig(),
    ]);
    const saison = rawSaison === 'Été' || rawSaison === 'Hiver' ? rawSaison : resolveEffectiveSeason(tourConfig, isoDate);
    const todayPassages = passages.filter((p) => p.date === isoDate);
    const ccList = parseInternalCcEmails(
      body.ccEmails !== undefined ? String(body.ccEmails) : tourConfig.internalReportEmails
    );

    const targetSecteurs = secteurs.length > 0 ? secteurs : Array.from(new Set(sites.map((s) => s.secteur)));

    const sentReports: Array<{
      secteur: string;
      toEmail: string;
      ccEmails?: string[];
      pdfFilename?: string;
      done: number;
      total: number;
      anomalies: number;
      creneau?: string;
    }> = [];

    for (const sec of targetSecteurs) {
      const secSites = sites.filter(
        (s) =>
          s.secteur === sec &&
          s.statut === 'Actif' &&
          isSiteScheduledOnDay(s, dayKey) &&
          (saison === 'Été' ? s.saison !== 'Hiver uniquement' : s.saison !== 'Été uniquement') &&
          matchesSiteCreneau(s.creneau, creneau)
      );
      if (secSites.length === 0) continue;

      const secSiteCodes = new Set(secSites.map((s) => s.code));
      const secPassages = todayPassages.filter((p) => p.secteur === sec && secSiteCodes.has(p.code));
      const doneSet = new Set(secPassages.map((p) => p.code));
      const missing = secSites.filter((s) => !doneSet.has(s.code));
      const anomalies = secPassages.filter((p) => p.resultat !== 'RAS');
      const secAnomaliesOfDay = allAnomalies.filter((a) => a.date === isoDate && a.secteur === sec);
      const marketToday = getMarketInfoForSectorDay(tourConfig, sec, dayKey);

      const toEmail = overrideEmail || secSites.find((s) => s.emailClient.includes('@'))?.emailClient || '';
      if (!toEmail) continue;

      const agentsDetected = Array.from(new Set(secPassages.map((p) => p.salarie).filter(Boolean))).join(', ');
      const pdf = await generateSanitaireClientReportPdf({
        secteur: sec,
        displayDate,
        dayLabel,
        hhmm,
        tourStartTime: tourStartTime || undefined,
        saison,
        creneau: creneau || undefined,
        salarie: agentsDetected || salarie,
        totalScheduledSites: secSites.length,
        doneSitesCount: doneSet.size,
        passages: secPassages,
        anomaliesOfDay: secAnomaliesOfDay,
        missingSites: missing,
        marketInfo: marketToday,
      });

      const rowsHtml = secPassages
        .sort((a, b) => a.heure.localeCompare(b.heure))
        .map(
          (p) => `
          <tr>
            <td style="padding:8px 10px;border-bottom:1px solid #E2E8F0;font-weight:700;">${escapeHtml(p.sanitaire)}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #E2E8F0;">${escapeHtml(p.passageLabel)}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #E2E8F0;">${escapeHtml(p.heure)}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #E2E8F0;">${escapeHtml(p.salarie)}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #E2E8F0;font-weight:700;color:${p.resultat === 'RAS' ? '#047857' : p.resultat === 'Fermé' ? '#B91C1C' : '#B45309'};">${escapeHtml(p.resultat)}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #E2E8F0;font-size:12px;">${escapeHtml(p.anomalies)}${p.commentaire ? ' — ' + escapeHtml(p.commentaire) : ''}</td>
          </tr>`
        )
        .join('');

      const creneauLabel = creneau ? ` · ${creneau}` : '';
      const metaParts = [
        `${dayLabel} ${displayDate} (${tourStartTime ? `Départ ${tourStartTime} ➔ Clôture ${hhmm}` : `Clôture ${hhmm}`})`,
        `Agent : ${agentsDetected || salarie}`,
        `Saison : ${saison}`,
        ...(creneau ? [`Créneau : ${creneau}`] : []),
      ];

      const html = `
        <div style="font-family:'Plus Jakarta Sans',Arial,Helvetica,sans-serif;max-width:720px;margin:0 auto;border:1px solid #D9EAF4;border-radius:14px;overflow:hidden;background-color:#FFFFFF;">
          <table width="100%" cellpadding="0" cellspacing="0" border="0" role="presentation" style="border-collapse:collapse;">
            <tr>
              <td bgcolor="#1B4565" style="background-color:#1B4565;background-image:linear-gradient(135deg,#1B4565 0%,#3989B7 52%,#39A9DC 100%);color:#FFFFFF;padding:18px 22px;">
                <div style="font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#E0F2FE;font-weight:700;">GROUPE FACILITY · RAPPORT FIN DE TOURNÉE</div>
                <h2 style="margin:6px 0 0;font-size:20px;color:#FFFFFF;font-family:'Ruda',Arial,sans-serif;">Compte-rendu Tournée Sanitaire — ${escapeHtml(sec)}${escapeHtml(creneauLabel)}</h2>
                <div style="margin-top:5px;font-size:13px;color:#F0F9FF;">${escapeHtml(metaParts.join(' · '))}</div>
              </td>
            </tr>
          </table>
          <div style="padding:18px 22px;color:#1B4565;font-size:14px;">
            <div style="margin-bottom:14px;padding:9px 12px;background-color:#EBF6FC;border:1px solid #BAE6FD;border-radius:10px;font-size:12.5px;color:#1B4565;">
              📎 <strong>Synthèse officielle PDF jointe :</strong> ${escapeHtml(pdf.filename)} (incluant le détail des passages, anomalies et photos justificatives).
            </div>
            ${
              marketToday
                ? `<div style="margin-bottom:14px;padding:10px 12px;background-color:#FFFBEB;border:1px solid #FDE68A;border-radius:10px;font-size:13px;color:#92400E;">
                    <strong>🛍️ Jour de marché (${escapeHtml(dayLabel)}) :</strong> ${escapeHtml(marketToday.note || 'Organisation spécifique marché appliquée.')}
                  </div>`
                : ''
            }
            <table width="100%" cellpadding="0" cellspacing="0" border="0" role="presentation" style="border-collapse:separate;border-spacing:8px 0;margin:0 -8px 16px;">
              <tr>
                <td width="33%" bgcolor="#F0FDF4" style="background-color:#F0FDF4;border:1px solid #BBF7D0;border-radius:10px;padding:10px 12px;text-align:center;">
                  <div style="font-size:20px;font-weight:800;color:#047857;font-family:'Ruda',Arial,sans-serif;">${doneSet.size} / ${secSites.length}</div>
                  <div style="font-size:11px;color:#3989B7;font-weight:700;">Sanitaires contrôlés</div>
                </td>
                <td width="33%" bgcolor="#FFF7ED" style="background-color:#FFF7ED;border:1px solid #F7AC37;border-radius:10px;padding:10px 12px;text-align:center;">
                  <div style="font-size:20px;font-weight:800;color:#D66927;font-family:'Ruda',Arial,sans-serif;">${Math.max(anomalies.length, secAnomaliesOfDay.length)}</div>
                  <div style="font-size:11px;color:#3989B7;font-weight:700;">Anomalies / Tags / Fermetures</div>
                </td>
                <td width="33%" bgcolor="${missing.length > 0 ? '#FEF2F2' : '#F4F9FC'}" style="background-color:${missing.length > 0 ? '#FEF2F2' : '#F4F9FC'};border:1px solid ${missing.length > 0 ? '#FECACA' : '#D9EAF4'};border-radius:10px;padding:10px 12px;text-align:center;">
                  <div style="font-size:20px;font-weight:800;color:${missing.length > 0 ? '#B91C1C' : '#1B4565'};font-family:'Ruda',Arial,sans-serif;">${missing.length}</div>
                  <div style="font-size:11px;color:#3989B7;font-weight:700;">Non scannés</div>
                </td>
              </tr>
            </table>
            ${
              secPassages.length > 0
                ? `<table width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;font-size:13px;border:1px solid #D9EAF4;">
                    <thead>
                      <tr bgcolor="#1B4565" style="background-color:#1B4565;color:#FFFFFF;text-align:left;">
                        <th style="padding:8px 10px;color:#FFFFFF;">Sanitaire</th>
                        <th style="padding:8px 10px;color:#FFFFFF;">Passage</th>
                        <th style="padding:8px 10px;color:#FFFFFF;">Heure</th>
                        <th style="padding:8px 10px;color:#FFFFFF;">Agent</th>
                        <th style="padding:8px 10px;color:#FFFFFF;">État</th>
                        <th style="padding:8px 10px;color:#FFFFFF;">Détail</th>
                      </tr>
                    </thead>
                    <tbody>${rowsHtml}</tbody>
                  </table>`
                : '<p style="color:#64748B;">Aucun passage scanné aujourd’hui sur ce secteur.</p>'
            }
            ${
              missing.length > 0
                ? `<div style="margin-top:14px;padding:10px 12px;background-color:#FEF2F2;border:1px solid #FECACA;border-radius:10px;font-size:13px;color:#991B1B;">
                    <strong>⚠️ Sanitaires non scannés aujourd’hui :</strong> ${missing.map((m) => escapeHtml(m.name)).join(', ')}
                  </div>`
                : ''
            }
            <p style="margin-top:18px;font-size:12px;color:#64748B;margin-bottom:0;">Rapport généré automatiquement depuis le Hub Tournée Sanitaire — Groupe Facility.</p>
          </div>
        </div>`;

      await sendCustomHtmlEmail({
        toEmail,
        cc: ccList,
        subject: `📋 Synthèse Tournée Sanitaire — ${sec}${creneauLabel} (${displayDate})`,
        htmlContent: html,
        attachment: [{ name: pdf.filename, content: pdf.base64 }],
        tags: ['tournee-sanitaire', 'rapport-fin-tournee', 'pdf-client'],
      });
      const effectiveCc = ccList
        .map((c) => c.email)
        .filter((e) => e.toLowerCase() !== toEmail.toLowerCase());
      sentReports.push({
        secteur: sec,
        toEmail,
        ...(effectiveCc.length > 0 ? { ccEmails: effectiveCc } : {}),
        pdfFilename: pdf.filename,
        done: doneSet.size,
        total: secSites.length,
        anomalies: Math.max(anomalies.length, secAnomaliesOfDay.length),
        ...(creneau ? { creneau } : {}),
      });
    }

    return res.status(200).json({ ok: true, sentReports });
  } catch (err: any) {
    logger.error('Erreur POST /api/sanitaire/tour/report', { message: err?.message });
    return res.status(500).json({ ok: false, error: 'Impossible d’envoyer le rapport de fin de tournée.' });
  }
});

// ============================================================================
// PAGE MOBILE PUBLIQUE PWA + QR CODE (Zéro compte Monday, FacilitySelect natif)
// ============================================================================

function renderSanitaireHtml(initialCode: string): string {
  const safeCode = escapeHtml(initialCode.trim().toUpperCase());
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
  <meta name="theme-color" content="#1B4565" />
  <title>Tournée Sanitaire · Groupe Facility</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Ruda:wght@600;700;800;900&display=swap" rel="stylesheet" />
  <style>
    :root {
      --font-title: 'Ruda', system-ui, sans-serif;
      --font-body: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      --navy: #1B4565;
      --blue-dark: #3989B7;
      --cyan: #39A9DC;
      --yellow: #F7AC37;
      --orange: #D66927;
      --bg: #F4F9FC;
      --card: #FFFFFF;
      --text: #1B4565;
      --muted: #4E7694;
      --border: #D9EAF4;
      --ok: #059669;
      --danger: #DC2626;
      --purple: #7C3AED;
    }
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    html, body {
      margin: 0;
      max-width: 100%;
      overflow-x: hidden;
    }
    body {
      font-family: var(--font-body);
      background: var(--bg);
      color: var(--text);
      padding-bottom: 52px;
    }
    h1, h2, h3, .site-title, .brand h1 {
      font-family: var(--font-title);
    }
    .grid-2 {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }
    .grid-2 > * { min-width: 0; }
    @media (max-width: 360px) {
      .grid-2 { grid-template-columns: 1fr; }
    }
    .topbar {
      background: linear-gradient(135deg, #1B4565 0%, #3989B7 55%, #39A9DC 100%);
      color: #fff;
      padding: 16px 14px 24px;
      box-shadow: 0 4px 18px rgba(27, 69, 101, 0.22);
    }
    .topbar-inner {
      max-width: 580px;
      margin: 0 auto;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .brand { display: flex; align-items: center; gap: 10px; }
    .brand-icon {
      width: 40px; height: 40px; border-radius: 12px;
      background: rgba(255,255,255,0.16);
      display: flex; align-items: center; justify-content: center; font-size: 20px; flex-shrink: 0;
    }
    .brand h1 { margin: 0; font-size: 16px; font-weight: 800; }
    .brand p { margin: 2px 0 0; font-size: 11.5px; opacity: 0.85; }
    .pill {
      background: rgba(255,255,255,0.18);
      border: 1px solid rgba(255,255,255,0.32);
      border-radius: 999px;
      padding: 6px 11px;
      font-size: 11.5px;
      font-weight: 800;
      white-space: nowrap;
      color: #fff;
      text-decoration: none;
      cursor: pointer;
    }
    .container { max-width: 580px; margin: -14px auto 0; padding: 0 12px; }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 18px;
      padding: 16px;
      box-shadow: 0 2px 12px rgba(15, 23, 42, 0.05);
      margin-bottom: 12px;
    }
    .site-title { margin: 0; font-size: 19px; font-weight: 900; color: var(--navy); letter-spacing: -0.02em; line-height: 1.25; }
    .badges { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    .badge {
      display: inline-flex; align-items: center; gap: 4px;
      font-size: 11px; font-weight: 800; padding: 4px 10px; border-radius: 999px;
    }
    .b-blue { background: #E6F4FB; color: #1B4565; }
    .b-green { background: #DCFCE7; color: #047857; }
    .b-orange { background: #FEF3DF; color: #9A4312; }
    .b-purple { background: #F3E8FF; color: #7E22CE; }
    .b-red { background: #FEE2E2; color: #B91C1C; }
    .progress-wrap { margin-top: 12px; }
    .progress-head { display: flex; justify-content: space-between; font-size: 12px; font-weight: 700; color: var(--navy); margin-bottom: 5px; }
    .progress-bar { height: 9px; background: #E2EEF5; border-radius: 999px; overflow: hidden; }
    .progress-fill { height: 100%; background: linear-gradient(90deg, #39A9DC, #059669); border-radius: 999px; transition: width .35s ease; }
    .callout {
      border-radius: 12px; padding: 10px 12px; font-size: 12.5px; line-height: 1.45; margin-top: 10px;
      border: 1px solid transparent;
    }
    .c-amber { background: #FFF8EB; border-color: #F7AC37; color: #9A4312; }
    .c-blue { background: #EBF6FC; border-color: #B4DDF0; color: #1B4565; }
    .c-purple { background: #FAF5FF; border-color: #E9D5FF; color: #6B21A8; }
    .c-green { background: #ECFDF5; border-color: #A7F3D0; color: #065F46; }
    .c-red { background: #FEF2F2; border-color: #FECACA; color: #991B1B; }
    .sec-label {
      font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em;
      color: var(--muted); margin: 0 0 8px;
    }
    label.field-lbl { display: block; font-size: 12.5px; font-weight: 800; color: var(--navy); margin-bottom: 6px; }
    input[type="text"], textarea {
      width: 100%; border: 1.5px solid #CBD5E1; border-radius: 12px; padding: 11px 12px;
      font-size: 15px; font-family: inherit; color: var(--text); background: #fff; outline: none;
      transition: border-color .15s, box-shadow .15s;
    }
    input[type="text"]:focus, textarea:focus { border-color: var(--cyan); box-shadow: 0 0 0 3px rgba(57,169,220,0.18); }

    /* ===== FACILITY SELECT CUSTOM COMPONENT (0 native <select>) ===== */
    .fs-wrap { position: relative; width: 100%; min-width: 0; }
    .fs-trigger {
      width: 100%;
      min-width: 0;
      max-width: 100%;
      min-height: 44px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 9px 10px;
      border-radius: 12px;
      border: 1.5px solid #C6DCEB;
      background: #FFFFFF;
      color: var(--navy);
      font-size: 13.5px;
      font-weight: 700;
      font-family: inherit;
      cursor: pointer;
      text-align: left;
      overflow: hidden;
      transition: border-color .15s ease, box-shadow .15s ease, background .15s ease;
    }
    .fs-trigger:hover { border-color: var(--cyan); background: #F8FCFF; }
    .fs-trigger.open {
      border-color: var(--cyan);
      box-shadow: 0 0 0 3px rgba(57, 169, 220, 0.18);
      background: #FFFFFF;
    }
    .fs-trigger-text {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex: 1;
    }
    .fs-trigger-text.placeholder { color: #7C9BB3; font-weight: 600; }
    .fs-chevron {
      width: 18px;
      height: 18px;
      flex-shrink: 0;
      color: var(--cyan);
      transition: transform .18s ease;
    }
    .fs-trigger.open .fs-chevron { transform: rotate(180deg); }
    .fs-menu {
      position: absolute;
      top: calc(100% + 6px);
      left: 0;
      right: 0;
      background: #FFFFFF;
      border: 1.5px solid #B7D8EA;
      border-radius: 14px;
      box-shadow: 0 14px 34px rgba(11, 45, 72, 0.20);
      z-index: 900;
      overflow: hidden;
      display: none;
      animation: fsFade .14s ease-out;
    }
    .fs-menu.open { display: block; }
    .fs-menu.upward { top: auto; bottom: calc(100% + 6px); }
    @keyframes fsFade {
      from { opacity: 0; transform: translateY(-4px) scale(0.98); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
    .fs-search-wrap {
      padding: 8px;
      border-bottom: 1px solid #EBF6FC;
      position: relative;
      background: #FAFDFF;
    }
    .fs-search-icon {
      position: absolute;
      left: 17px;
      top: 50%;
      transform: translateY(-50%);
      color: #64748B;
      pointer-events: none;
      width: 14px;
      height: 14px;
    }
    .fs-search {
      width: 100%;
      padding: 8px 30px 8px 32px !important;
      border-radius: 9px !important;
      border: 1px solid #D7EAF5 !important;
      background: #FFFFFF !important;
      font-size: 13.5px !important;
      color: #0B2D48 !important;
      box-shadow: none !important;
    }
    .fs-search-clear {
      position: absolute;
      right: 14px;
      top: 50%;
      transform: translateY(-50%);
      border: none;
      background: #E2E8F0;
      color: #475569;
      width: 20px;
      height: 20px;
      border-radius: 50%;
      font-size: 11px;
      font-weight: 800;
      cursor: pointer;
      display: none;
      align-items: center;
      justify-content: center;
      padding: 0;
    }
    .fs-search-clear.show { display: inline-flex; }
    .fs-list {
      max-height: 240px;
      overflow-y: auto;
      padding: 5px;
      -webkit-overflow-scrolling: touch;
    }
    .fs-opt {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 11px;
      border-radius: 9px;
      border: none;
      background: transparent;
      color: #334155;
      font-size: 14px;
      font-weight: 600;
      font-family: inherit;
      cursor: pointer;
      text-align: left;
      transition: background .12s ease;
    }
    .fs-opt:hover { background: #F4F9FC; }
    .fs-opt.selected {
      background: #EBF6FC;
      color: #0B2D48;
      font-weight: 800;
    }
    .fs-opt.special {
      border-top: 1px dashed #E2E8F0;
      margin-top: 4px;
      padding-top: 10px;
      color: #0097D7;
      font-weight: 800;
    }
    .fs-opt-right { display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; }
    .fs-opt-badge {
      font-size: 10.5px; font-weight: 800; padding: 2px 7px; border-radius: 999px;
      background: #E0F2FE; color: #0369A1;
    }
    .fs-check { width: 15px; height: 15px; color: #0097D7; flex-shrink: 0; }
    .fs-empty { padding: 14px; text-align: center; font-size: 12.5px; color: #94A3B8; }

    /* ===== VEILLE / ANOMALIES OUVERTES ===== */
    .veille-card {
      background: linear-gradient(180deg, #FFFBEB 0%, #FFFFFF 100%);
      border: 1.5px solid #FCD34D;
      border-radius: 18px;
      padding: 14px 15px;
      margin-bottom: 12px;
      box-shadow: 0 3px 12px rgba(217, 119, 6, 0.08);
    }
    .veille-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 10px;
    }
    .veille-title {
      font-size: 14px;
      font-weight: 900;
      color: #92400E;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .veille-item {
      background: #FFFFFF;
      border: 1.5px solid #FDE68A;
      border-radius: 13px;
      padding: 10px 11px;
      margin-bottom: 8px;
      transition: all .15s ease;
    }
    .veille-item:last-child { margin-bottom: 0; }
    .veille-item.is-tag { border-color: #D8B4FE; background: #FAF5FF; }
    .veille-item.is-resolved { border-color: #6EE7B7; background: #ECFDF5; }
    .veille-row {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
    }
    .veille-resolve-btn {
      border: 1.5px solid #CBD5E1;
      background: #F8FAFC;
      color: #334155;
      border-radius: 10px;
      padding: 6px 10px;
      font-size: 12px;
      font-weight: 800;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
      transition: all .15s ease;
    }
    .veille-resolve-btn.resolved {
      background: #059669;
      border-color: #059669;
      color: #FFFFFF;
    }

    /* ===== TAG 4 CHOIX ===== */
    .tag-box {
      border: 1.5px solid var(--border);
      border-radius: 14px;
      padding: 12px;
      background: #F8FAFC;
      margin-bottom: 10px;
      transition: border-color .15s, background .15s;
    }
    .tag-box.active-purple { background: #FAF5FF; border-color: #C084FC; }
    .tag-box.active-green { background: #ECFDF5; border-color: #6EE7B7; }
    .tag-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 7px;
      margin-top: 8px;
    }
    .tag-opt-btn {
      border: 1.5px solid #CBD5E1;
      background: #FFFFFF;
      color: #334155;
      border-radius: 11px;
      padding: 9px 8px;
      font-size: 12.5px;
      font-weight: 800;
      cursor: pointer;
      text-align: center;
      line-height: 1.25;
      transition: all .15s ease;
    }
    .tag-opt-btn.sel-none { background: var(--navy); border-color: var(--navy); color: #FFFFFF; }
    .tag-opt-btn.sel-still { background: #7C3AED; border-color: #7C3AED; color: #FFFFFF; }
    .tag-opt-btn.sel-new { background: #DC2626; border-color: #DC2626; color: #FFFFFF; }
    .tag-opt-btn.sel-rem { background: #059669; border-color: #059669; color: #FFFFFF; }

    .chips { display: flex; flex-wrap: wrap; gap: 7px; }
    .chip {
      border: 1.5px solid #C6DCEB; background: #F4F9FC; color: var(--navy);
      border-radius: 999px; padding: 8px 13px; font-size: 13px; font-weight: 700;
      cursor: pointer; user-select: none; transition: all .15s ease;
    }
    .chip.active { background: var(--navy); color: #fff; border-color: var(--navy); }
    .chip.active-warn { background: var(--orange); color: #fff; border-color: var(--orange); }
    .chip.has-veille { border-color: var(--yellow); background: #FFF8EB; color: #9A4312; }
    .toggle-row {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      padding: 12px; border: 1.5px solid var(--border); border-radius: 14px; background: #F8FAFC;
      cursor: pointer; margin-bottom: 10px;
    }
    .toggle-row.on-blue { background: #EFF6FF; border-color: #93C5FD; }
    .toggle-row.on-red { background: #FEF2F2; border-color: #F87171; }
    .toggle-title { font-size: 14px; font-weight: 800; color: var(--navy); }
    .toggle-sub { font-size: 11.5px; color: var(--muted); margin-top: 2px; }
    .switch {
      width: 46px; height: 26px; border-radius: 999px; background: #CBD5E1; position: relative; flex-shrink: 0; transition: background .2s;
    }
    .switch::after {
      content: ""; position: absolute; top: 3px; left: 3px; width: 20px; height: 20px; border-radius: 50%;
      background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,0.25); transition: transform .2s;
    }
    .switch.on { background: #059669; }
    .switch.on-red { background: #DC2626; }
    .switch.on::after, .switch.on-red::after { transform: translateX(20px); }
    .sub-panel {
      background: #fff; border: 1.5px dashed #CBD5E1; border-radius: 12px; padding: 12px; margin: -2px 0 10px; display: none;
    }
    .sub-panel.show { display: block; }
    .btn {
      width: 100%; border: none; border-radius: 14px; padding: 14px 16px; font-size: 15px; font-weight: 800;
      cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 8px;
      text-decoration: none; transition: transform .1s, opacity .15s;
    }
    .btn:active { transform: scale(0.985); }
    .btn-primary { background: linear-gradient(135deg, #1B4565 0%, #3989B7 48%, #39A9DC 100%); color: #fff; box-shadow: 0 6px 16px rgba(57,169,220,0.28); }
    .btn-danger { background: #DC2626; color: #fff; box-shadow: 0 6px 16px rgba(220,38,38,0.28); }
    .btn-outline { background: #fff; color: var(--navy); border: 1.5px solid #CBD5E1; }
    .btn-sm { padding: 9px 12px; font-size: 13px; border-radius: 11px; width: auto; }
    .photo-box {
      border: 1.5px dashed #94A3B8; border-radius: 14px; padding: 14px; text-align: center; background: #F8FAFC;
    }
    .photo-preview { max-width: 100%; max-height: 200px; border-radius: 10px; margin-top: 8px; display: none; }
    .site-list-item {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      padding: 12px; border: 1.5px solid var(--border); border-radius: 14px; margin-bottom: 8px;
      background: #fff; text-decoration: none; color: inherit;
    }
    .site-list-item > div:first-child { min-width: 0; flex: 1; }
    .site-list-item.done { background: #F0FDF4; border-color: #BBF7D0; }
    .site-list-item.partial { background: #F0F9FF; border-color: #7DD3FC; }
    .site-list-item.paused { background: #F8FAFC; border-color: #E2E8F0; opacity: 0.65; }
    .tour-opt-bar {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      margin-top: 10px; padding: 8px 11px; border-radius: 11px;
      background: #F8FAFC; border: 1px solid #E2E8F0;
      font-size: 12px; font-weight: 700; color: #334155; cursor: pointer; width: 100%; text-align: left;
    }
    .tour-filter-row {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      margin: 4px 0 10px; flex-wrap: wrap;
    }
    .top6-list { margin: 8px 0 0; padding-left: 0; list-style: none; font-size: 12.5px; color: #0F172A; }
    .top6-list li { padding: 5px 0; border-bottom: 1px dashed #E2E8F0; }
    .top6-list li:last-child { border-bottom: none; }
    .pass-selector { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
    .pass-selector.cols-1 { grid-template-columns: 1fr; }
    .pass-selector.cols-2 { grid-template-columns: repeat(2, 1fr); }
    .pass-selector.cols-3 { grid-template-columns: repeat(3, 1fr); }
    .pass-btn {
      border: 1.5px solid #CBD5E1; border-radius: 12px; padding: 10px 6px; text-align: center;
      font-size: 12.5px; font-weight: 800; background: #F8FAFC; color: #334155; cursor: pointer;
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
      transition: all .15s ease;
    }
    .pass-btn.done-today { background: #ECFDF5; border-color: #6EE7B7; color: #065F46; }
    .pass-btn.active { background: var(--cyan); color: #fff; border-color: var(--cyan); box-shadow: 0 3px 10px rgba(57,169,220,0.28); }
    .pass-sub { font-size: 10.5px; font-weight: 700; opacity: 0.88; }
    .pass-single-pill {
      display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
      padding: 11px 14px; border-radius: 12px; background: #EBF6FC; border: 1.5px solid #39A9DC; color: var(--navy);
    }
    .pass-extra-btn {
      margin-top: 7px; border: none; background: transparent; color: var(--blue-dark);
      font-size: 11.5px; font-weight: 700; cursor: pointer; padding: 2px 0; text-decoration: underline;
    }
    .pass-extra-btn:hover { color: var(--cyan); }
    .hidden { display: none !important; }
    .spinner {
      width: 34px; height: 34px; border: 3.5px solid #E2E8F0; border-top-color: var(--cyan);
      border-radius: 50%; animation: spin .75s linear infinite; margin: 28px auto;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    .err-banner { background: #FEF2F2; color: #991B1B; border: 1px solid #FECACA; border-radius: 12px; padding: 10px 12px; font-size: 13px; font-weight: 700; margin-bottom: 10px; display: none; }
    .err-banner.show { display: block; }
    .start-hero {
      background: linear-gradient(145deg, #0B2D48 0%, #1B4565 55%, #0077B3 100%);
      color: #FFFFFF;
      border-radius: 16px;
      padding: 16px;
      margin-bottom: 12px;
      box-shadow: 0 8px 24px rgba(11,45,72,0.18);
    }
    .start-hero-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
    .start-hero-kicker { font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.08em; color: #BAE6FD; }
    .start-hero-title { margin: 5px 0 4px; font-size: 18px; font-weight: 900; line-height: 1.25; color: #FFFFFF; }
    .start-hero-sub { font-size: 12.5px; color: #E0F2FE; margin: 0 0 10px; line-height: 1.4; }
    .start-note {
      background: rgba(255,255,255,0.12); border: 1px solid rgba(255,255,255,0.22);
      border-radius: 11px; padding: 9px 11px; font-size: 12.5px; color: #F8FAFC;
      margin-bottom: 10px; line-height: 1.45; white-space: pre-line;
    }
    .start-market {
      background: #FFFBEB; border: 1.5px solid #F59E0B; color: #92400E;
      border-radius: 11px; padding: 9px 11px; font-size: 12.5px; font-weight: 700;
      margin-bottom: 10px; line-height: 1.4;
    }
    .start-actions-row { display: flex; flex-wrap: wrap; gap: 7px; margin-bottom: 10px; }
    .training-pill {
      display: inline-flex; align-items: center; gap: 5px;
      background: rgba(255,255,255,0.16); border: 1px solid rgba(255,255,255,0.3);
      color: #FFFFFF; border-radius: 999px; padding: 6px 11px;
      font-size: 12px; font-weight: 800; text-decoration: none; cursor: pointer;
    }
    .training-pill:hover { background: rgba(255,255,255,0.26); }
    .btn-start {
      width: 100%; display: flex; align-items: center; justify-content: center; gap: 8px;
      background: linear-gradient(135deg, #10B981, #059669); color: #FFFFFF;
      border: none; border-radius: 13px; padding: 13px 16px;
      font-size: 14.5px; font-weight: 900; text-decoration: none; cursor: pointer;
      box-shadow: 0 6px 16px rgba(5,150,105,0.34);
    }
    .btn-start.done-state {
      background: rgba(255,255,255,0.18); border: 1px solid rgba(255,255,255,0.35);
      box-shadow: none; font-size: 13.5px;
    }
    .start-top6-panel {
      background: #FFFFFF; color: #0F172A; border-radius: 11px; padding: 10px 12px;
      margin-bottom: 10px; font-size: 12.5px;
    }
    .topbar-right { display: flex; align-items: center; gap: 6px; flex-shrink: 0; position: relative; }
    .lang-btn {
      background: rgba(255,255,255,0.16); color: #fff; border: 1px solid rgba(255,255,255,0.32);
      border-radius: 999px; padding: 6px 10px; font-size: 12px; font-weight: 800; cursor: pointer;
      display: inline-flex; align-items: center; gap: 4px;
    }
    .lang-menu {
      position: absolute; top: calc(100% + 6px); right: 0; z-index: 200;
      background: #FFFFFF; border: 1.5px solid #B7D8EA; border-radius: 14px;
      box-shadow: 0 14px 32px rgba(11,45,72,0.22); padding: 6px; min-width: 175px;
      display: none; flex-direction: column; gap: 2px;
    }
    .lang-menu.open { display: flex; }
    .lang-opt {
      border: none; background: transparent; color: #0B2D48; font-size: 13px; font-weight: 700;
      padding: 8px 10px; border-radius: 9px; text-align: left; cursor: pointer;
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
    }
    .lang-opt:hover { background: #EBF6FC; }
    .lang-opt.active { background: #EBF6FC; color: #0077B3; font-weight: 900; }
    .lang-suggest {
      background: #EBF6FC; border: 1.5px solid #7DD3FC; color: #0B2D48; border-radius: 13px;
      padding: 10px 12px; margin-bottom: 10px; font-size: 12.5px; font-weight: 700;
      display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
    }
    .call-strip {
      display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
      margin-top: 10px; padding: 10px 12px; border-radius: 12px;
      background: #F0F9FF; border: 1.5px solid #BAE6FD;
    }
    .call-strip.before8 { background: #FFFBEB; border-color: #FDE68A; }
    .call-strip-btn {
      display: inline-flex; align-items: center; gap: 6px; padding: 8px 12px;
      border-radius: 10px; background: #0B2D48; color: #FFFFFF;
      font-size: 12.5px; font-weight: 800; text-decoration: none; white-space: nowrap;
    }
    .call-strip.before8 .call-strip-btn { background: #B45309; }
    @media (max-width: 420px) {
      .topbar-inner { padding: 10px 10px; gap: 6px; }
      .brand-icon { width: 34px; height: 34px; font-size: 17px; }
      .brand h1 { font-size: 14.5px; }
      .brand p { font-size: 10.5px; }
      .pill { padding: 6px 9px; font-size: 11px; }
      .lang-btn { padding: 5px 8px; font-size: 11px; }
    }
  </style>
</head>
<body>
  <div class="topbar">
    <div class="topbar-inner">
      <div class="brand">
        <div class="brand-icon">🚾</div>
        <div>
          <h1 data-i18n="appTitle">Tournée Sanitaire</h1>
          <p id="topSub">Groupe Facility · Suivi terrain</p>
        </div>
      </div>
      <div class="topbar-right">
        <button type="button" id="btnLang" class="lang-btn" aria-label="Changer de langue">🌐 FR ▾</button>
        <div id="langMenu" class="lang-menu"></div>
        <a class="pill" id="btnMyTour" href="/sanitaire" data-i18n="myTour">📋 Ma tournée</a>
      </div>
    </div>
  </div>

  <div class="container">
    <div id="langSuggestBar" class="lang-suggest hidden"></div>

    <div id="loadingBox" class="card" style="text-align:center;">
      <div class="spinner"></div>
      <div style="font-size:13px;font-weight:700;color:#64748B;" data-i18n="loading">Chargement du sanitaire...</div>
    </div>

    <!-- VUE 1 : SÉLECTEUR MA TOURNÉE (sans code QR) -->
    <div id="tourView" class="hidden">
      <!-- CARTE DÉMARRAGE DE TOURNÉE (infos générales, formation, jour de marché, CTA C'est parti) -->
      <div id="tourStartCard" class="start-hero">
        <div class="start-hero-top">
          <span class="start-hero-kicker" id="tourStartKicker">🚀 Démarrage de tournée</span>
          <span class="badge" id="tourStartTimeBadge" style="background:rgba(255,255,255,0.18);color:#FFFFFF;">Prêt au départ</span>
        </div>
        <h2 class="start-hero-title" id="tourStartTitle">Préparez votre tournée du jour</h2>
        <p class="start-hero-sub" id="tourBriefLine">Chargement des sanitaires prévus...</p>
        <div id="tourMarketBox" class="start-market hidden"></div>
        <div id="tourGeneralBox" class="start-note hidden"></div>
        <div class="start-actions-row">
          <a id="tourTrainingLink" class="training-pill hidden" href="#" target="_blank" rel="noreferrer">🎓 Accès formation &amp; mémo qualité</a>
          <button type="button" id="tourTop6Toggle" class="training-pill" data-i18n="top6Btn">⭐ Priorités client (Top 6) ▾</button>
        </div>
        <div id="tourTop6Panel" class="start-top6-panel hidden">
          <div style="font-weight:800;color:#0B2D48;margin-bottom:5px;" data-i18n="top6Heading">⭐ Les 6 points prioritaires client</div>
          <ul id="tourTop6List" class="top6-list" style="margin-top:0;"></ul>
        </div>
        <a id="btnStartNextSite" class="btn-start" href="#">🚀 C’est parti !</a>
      </div>

      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <p class="sec-label" style="margin:0;" data-i18n="todayTour">Ma tournée du jour</p>
          <button type="button" id="btnToggleDayFilter" class="chip active" style="padding:4px 10px;font-size:11px;">📅 Aujourd’hui</button>
        </div>
        <h2 class="site-title" style="margin-top:6px;" data-i18n="chooseSectors">Choisissez vos secteurs</h2>
        <div id="sectorChips" class="chips" style="margin-top:10px;"></div>
        <div id="creneauPillRow" class="chips hidden" style="margin-top:9px;padding-top:9px;border-top:1px solid #F1F5F9;">
          <button type="button" class="chip active" data-creneau="all" style="padding:5px 10px;font-size:11.5px;">🗓️ Journée</button>
          <button type="button" class="chip" data-creneau="Matin" style="padding:5px 10px;font-size:11.5px;">🌅 Matin</button>
          <button type="button" class="chip" data-creneau="Après-midi" style="padding:5px 10px;font-size:11.5px;">🌇 Après-midi</button>
        </div>
        <div class="progress-wrap">
          <div class="progress-head">
            <span id="tourProgLabel">0 / 0 sanitaires faits</span>
            <span id="tourProgPct">0%</span>
          </div>
          <div class="progress-bar"><div id="tourProgFill" class="progress-fill" style="width:0%"></div></div>
        </div>
      </div>

      <div class="tour-filter-row">
        <div style="display:flex;gap:6px;">
          <button type="button" id="btnFilterAll" class="chip active" style="padding:5px 11px;font-size:12px;">Tous</button>
          <button type="button" id="btnFilterTodo" class="chip" style="padding:5px 11px;font-size:12px;">À faire</button>
        </div>
        <span style="font-size:11.5px;color:#64748B;font-weight:700;" data-i18n="tapSite">Touchez un sanitaire pour ouvrir</span>
      </div>

      <div id="tourSitesList"></div>

      <div class="card">
        <p class="sec-label" data-i18n="endTourTitle">Fin de tournée &amp; Contrôle d'oubli</p>
        <div id="missingSummaryBox" class="callout c-blue" style="margin-top:0;margin-bottom:12px;"></div>
        <button id="btnSendTourReport" class="btn btn-primary" type="button">📧 Clôturer &amp; Envoyer rapport client</button>
        <div id="tourReportFeedback" class="callout c-blue hidden"></div>
      </div>
    </div>

    <!-- VUE 2 : FICHE SCAN QR CODE SANITAIRE -->
    <div id="siteView" class="hidden">
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
          <h2 class="site-title" id="siteName">—</h2>
          <span class="badge b-blue" id="siteCodeBadge">—</span>
        </div>
        <div class="badges" id="siteBadges"></div>
        <div class="progress-wrap">
          <div class="progress-head">
            <span id="secProgLabel">Tournée du jour</span>
            <span id="secProgVal">0 / 0</span>
          </div>
          <div class="progress-bar"><div id="secProgFill" class="progress-fill" style="width:0%"></div></div>
        </div>
        <div id="siteCallCard" class="call-strip hidden"></div>
        <div id="consigneBox" class="callout c-amber hidden"></div>
        <div id="marketBox" class="callout c-amber hidden"></div>
        <div id="lastPassBox" class="callout c-blue hidden"></div>
        <div id="antiDoubleBox" class="callout c-red hidden"></div>
      </div>

      <!-- INCIDENTS OUVERTS À SUIVRE / CLÔTURER -->
      <div id="veilleCard" class="veille-card hidden">
        <div class="veille-head">
          <div class="veille-title">⚠️ Incidents ouverts</div>
          <span class="badge b-orange" id="veilleCountBadge">0</span>
        </div>
        <div id="veilleList"></div>
      </div>

      <div class="card" id="top6Card" style="padding:12px 16px;">
        <div id="top6Toggle" style="display:flex;justify-content:space-between;align-items:center;cursor:pointer;">
          <span id="top6Title" style="font-size:13px;font-weight:800;color:#0B2D48;">⭐ Priorités client (rappel qualité)</span>
          <span id="top6Arrow" style="font-size:12px;font-weight:800;color:#0097D7;">Afficher ▼</span>
        </div>
        <ul id="top6List" class="top6-list hidden"></ul>
        <div id="siteTrainingWrap" class="hidden" style="margin-top:9px;padding-top:8px;border-top:1px solid #E2E8F0;">
          <a id="siteTrainingLink" href="#" target="_blank" rel="noreferrer" style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:800;color:#0077B3;text-decoration:none;">
            🎓 Ouvrir le support de formation
          </a>
        </div>
      </div>

      <form id="passForm" class="card" autocomplete="off">
        <div id="formErr" class="err-banner"></div>

        <div id="passBlock" style="margin-bottom:14px;">
          <label class="field-lbl" id="passFieldLabel">Passage du jour (détecté automatiquement)</label>
          <div id="passAlreadyDoneBanner" class="callout c-green hidden" style="margin-top:0;margin-bottom:8px;"></div>
          <div id="passSinglePill" class="pass-single-pill hidden"></div>
          <div class="pass-selector" id="passSelector">
            <button type="button" class="pass-btn" data-pass="1">1er passage</button>
            <button type="button" class="pass-btn" data-pass="2">2e passage</button>
            <button type="button" class="pass-btn" data-pass="3">3e passage</button>
          </div>
          <button type="button" id="btnExtraPass" class="pass-extra-btn hidden"></button>
        </div>

        <div style="margin-bottom:14px;">
          <label class="field-lbl" data-i18n="yourName">Votre Prénom *</label>
          <div id="salarieSelectMount"></div>
          <div id="customSalarieWrap" class="hidden" style="margin-top:8px;">
            <input
              type="text"
              id="inputSalarieCustom"
              placeholder="Saisissez votre prénom (ex : Marie D.)..."
              autocomplete="off"
              autocorrect="off"
              spellcheck="false"
            />
          </div>
        </div>

        <div style="margin-bottom:14px;">
          <label class="field-lbl" data-i18n="anomaliesLbl">Nouvelles anomalies constatées (laisser vide si RAS)</label>
          <div class="chips" id="anomChips">
            <button type="button" class="chip" data-anom="Porte">🚪 Porte</button>
            <button type="button" class="chip" data-anom="Lumière">💡 Lumière</button>
            <button type="button" class="chip" data-anom="Fuite / Chasse d'eau">💧 Fuite / Chasse</button>
            <button type="button" class="chip" data-anom="WC bouché">🚽 WC bouché</button>
            <button type="button" class="chip" data-anom="WC bouché débouché">✅ Débouché par mes soins</button>
            <button type="button" class="chip" data-anom="Vandalisme">🔨 Vandalisme</button>
          </div>
        </div>

        <div class="toggle-row" id="rowSdf">
          <div>
            <div class="toggle-title" data-i18n="sdfTitle">👤 Présence SDF constatée</div>
            <div class="toggle-sub" data-i18n="sdfSub">À signaler dans le suivi terrain</div>
          </div>
          <div class="switch" id="swSdf"></div>
        </div>

        <!-- SECTION TAG / GRAFFITI 4 ÉTATS + SUIVI TAG DE LA VEILLE -->
        <div class="tag-box" id="tagBox">
          <div class="toggle-title" data-i18n="tagTitle">🎨 Tag / Graffiti</div>
          <div id="tagVeilleBanner" class="callout c-purple hidden" style="margin-top:6px;margin-bottom:4px;"></div>
          <div class="tag-grid" id="tagStatusGrid">
            <button type="button" class="tag-opt-btn" data-tag-status="none" data-i18n="tagNone">😀 Pas de tag</button>
            <button type="button" class="tag-opt-btn" data-tag-status="still_present" data-i18n="tagStill">🤔 Tag toujours présent</button>
            <button type="button" class="tag-opt-btn" data-tag-status="new_tag" data-i18n="tagNew">⚠️ Nouveau tag</button>
            <button type="button" class="tag-opt-btn" data-tag-status="removed" data-i18n="tagRemoved">✅ Tag enlevé</button>
          </div>
          <div id="tagStatusHint" style="font-size:11.5px;color:#64748B;margin-top:7px;"></div>
        </div>

        <div class="sub-panel" id="panelTag">
          <div class="grid-2" style="margin-bottom:8px;">
            <div>
              <label class="field-lbl" data-i18n="tagSize">Taille du tag</label>
              <div id="tagTailleMount"></div>
            </div>
            <div>
              <label class="field-lbl" data-i18n="tagPlace">Emplacement</label>
              <div id="tagEmplacementMount"></div>
            </div>
          </div>
          <input type="text" id="tagInfo" placeholder="Précision sur le tag (optionnel)..." autocomplete="off" />
        </div>

        <div class="toggle-row" id="rowFerme">
          <div>
            <div class="toggle-title" data-i18n="closureTitle">🚨 Fermeture du sanitaire</div>
            <div class="toggle-sub" data-i18n="closureSub">E-mail instant T + appel obligatoire dès 08h00</div>
          </div>
          <div class="switch" id="swFerme"></div>
        </div>
        <div class="sub-panel" id="panelFerme">
          <label class="field-lbl" data-i18n="closureReason">Motif de fermeture *</label>
          <div id="fermetureMotifMount"></div>
          <div id="fermeCallBox" class="callout c-red hidden" style="margin-top:10px;"></div>
        </div>

        <div style="margin:12px 0;">
          <label class="field-lbl" for="inputComment" data-i18n="commentLbl">Remarque pour l'équipe suivante / Émilie</label>
          <textarea id="inputComment" rows="2" placeholder="Optionnel : infos consommables, accès, remarque..."></textarea>
        </div>

        <div id="photoBlock" style="margin-bottom:16px;">
          <label class="field-lbl" data-i18n="photoLbl">Photo justificative (optionnel — recommandé si anomalie/tag/fermeture)</label>
          <div class="photo-box">
            <input type="file" id="inputPhotoCam" accept="image/*" capture="environment" style="display:none;" />
            <input type="file" id="inputPhotoGallery" accept="image/*" style="display:none;" />
            <div style="display:flex;flex-wrap:wrap;gap:8px;justify-content:center;">
              <button type="button" id="btnPickCamera" class="btn btn-outline btn-sm" data-i18n="takePhoto">📷 Prendre une photo</button>
              <button type="button" id="btnPickGallery" class="btn btn-outline btn-sm" data-i18n="fromGallery">🖼️ Depuis la galerie</button>
            </div>
            <div id="photoStatus" style="font-size:12px;color:#64748B;margin-top:8px;" data-i18n="noPhoto">Aucune photo jointe</div>
            <img id="photoPreview" class="photo-preview" alt="Aperçu" />
            <div id="photoClearWrap" class="hidden" style="margin-top:8px;">
              <button type="button" id="btnClearPhoto" class="btn btn-outline btn-sm" style="color:#DC2626;border-color:#FECACA;background:#FEF2F2;" data-i18n="removePhoto">✕ Retirer la photo</button>
            </div>
          </div>
        </div>

        <button type="submit" id="btnSubmit" class="btn btn-primary" data-i18n="submitBtn">✅ Valider mon passage</button>
      </form>

      <!-- VUE 3 : CONFIRMATION APRÈS VALIDATION -->
      <div id="successView" class="card hidden" style="text-align:center;padding:24px 16px;">
        <div style="font-size:44px;margin-bottom:6px;">✅</div>
        <h2 style="margin:0;color:#047857;font-size:20px;font-weight:900;" id="succTitle">Passage enregistré !</h2>
        <p style="margin:8px 0 14px;font-size:13.5px;color:#475569;" id="succDesc"></p>

        <div id="closureCallBox" class="callout c-red hidden" style="text-align:left;margin-bottom:14px;">
          <strong>🚨 Fermeture signalée :</strong> le client a été averti par e-mail instantané.
          <a id="btnCall02" href="tel:" class="btn btn-danger" style="margin-top:10px;">📞 Appeler l'astreinte client</a>
        </div>

        <div id="nextSiteBox" class="callout c-blue hidden" style="text-align:left;margin-bottom:14px;"></div>

        <div id="directReportFeedback" class="callout c-green hidden" style="text-align:left;margin-bottom:12px;"></div>

        <div style="display:flex;flex-direction:column;gap:8px;margin-top:12px;">
          <button type="button" id="btnDirectCloseTour" class="btn btn-primary hidden">📧 Clôturer &amp; Envoyer rapport client</button>
          <a id="btnGoNext" class="btn btn-primary hidden" href="#">➡️ Ouvrir le prochain sanitaire</a>
          <a id="btnSeeMyTour" class="btn btn-outline" href="/sanitaire">📋 Voir ma tournée du jour</a>
        </div>
      </div>
    </div>
  </div>

  <script>
    const INITIAL_CODE = "${safeCode}";
    const CUSTOM_AGENT_SENTINEL = "__OTHER_AGENT__";

    let state = {
      passNum: 1,
      expectedPassages: 1,
      extraPassCount: 0,
      siteData: null,
      siteTodayPassages: [],
      anomalies: new Set(),
      resolvedAnomalyIds: new Set(),
      openTags: [],
      sdf: false,
      tagStatus: 'none',
      ferme: false,
      photoBase64: '',
      overview: null,
      selectedSectors: new Set(),
      onlyScheduledToday: true,
      tourListFilter: 'all',
      creneauFilter: 'all',
      activeSeason: 'Hiver',
      orderMode: 'ordered',
      callWindowOpen: true,
      allowFreeTextAgent: true,
      todayIso: '',
      lang: 'fr',
      lastSitePayload: null,
    };

    const $ = (id) => document.getElementById(id);

    function esc(s) {
      return String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    // ========================================================================
    // COMPOSANT CUSTOM FACILITYSELECT (identique au Hub, 0 <select> natif)
    // ========================================================================
    const allSelectInstances = [];

    function closeAllSelects(exceptInst) {
      for (const inst of allSelectInstances) {
        if (inst !== exceptInst) inst.close();
      }
    }

    document.addEventListener('click', (e) => {
      for (const inst of allSelectInstances) {
        if (!inst.wrap.contains(e.target)) inst.close();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeAllSelects(null);
    });

    function createFacilitySelect(mountEl, cfg) {
      let options = Array.isArray(cfg.options) ? cfg.options : [];
      let currentValue = cfg.value !== undefined ? cfg.value : '';
      let isOpen = false;
      let query = '';
      const searchable = Boolean(cfg.searchable);
      const placeholder = cfg.placeholder || 'Sélectionner...';

      const wrap = document.createElement('div');
      wrap.className = 'fs-wrap';

      const trigger = document.createElement('button');
      trigger.type = 'button';
      trigger.className = 'fs-trigger';
      trigger.innerHTML =
        '<span class="fs-trigger-text"></span>' +
        '<svg class="fs-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>';

      const menu = document.createElement('div');
      menu.className = 'fs-menu';

      let searchInput = null;
      let searchClear = null;
      if (searchable) {
        const sw = document.createElement('div');
        sw.className = 'fs-search-wrap';
        sw.innerHTML =
          '<svg class="fs-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>';
        searchInput = document.createElement('input');
        searchInput.type = 'text';
        searchInput.className = 'fs-search';
        searchInput.placeholder = cfg.searchPlaceholder || 'Rechercher un prénom...';
        searchInput.setAttribute('autocomplete', 'off');
        searchInput.setAttribute('autocorrect', 'off');
        searchInput.setAttribute('autocapitalize', 'off');
        searchInput.setAttribute('spellcheck', 'false');
        searchInput.name = 'fs_filter_' + Math.random().toString(36).slice(2, 8);

        searchClear = document.createElement('button');
        searchClear.type = 'button';
        searchClear.className = 'fs-search-clear';
        searchClear.textContent = '✕';
        searchClear.addEventListener('click', (ev) => {
          ev.stopPropagation();
          query = '';
          searchInput.value = '';
          searchClear.classList.remove('show');
          renderOptions();
          searchInput.focus();
        });

        searchInput.addEventListener('input', () => {
          query = searchInput.value || '';
          searchClear.classList.toggle('show', query.length > 0);
          renderOptions();
        });
        sw.appendChild(searchInput);
        sw.appendChild(searchClear);
        menu.appendChild(sw);
      }

      const listEl = document.createElement('div');
      listEl.className = 'fs-list';
      menu.appendChild(listEl);

      wrap.appendChild(trigger);
      wrap.appendChild(menu);
      mountEl.innerHTML = '';
      mountEl.appendChild(wrap);

      function updateTriggerText() {
        const span = trigger.querySelector('.fs-trigger-text');
        const found = options.find((o) => o.value === currentValue);
        if (found) {
          span.textContent = found.label;
          span.classList.remove('placeholder');
        } else {
          span.textContent = placeholder;
          span.classList.add('placeholder');
        }
      }

      function renderOptions() {
        const q = query.trim().toLowerCase();
        const filtered = q
          ? options.filter(
              (o) =>
                o.alwaysVisible ||
                String(o.label || '').toLowerCase().includes(q) ||
                String(o.badge || '').toLowerCase().includes(q)
            )
          : options;

        listEl.innerHTML = '';
        if (filtered.length === 0) {
          const emp = document.createElement('div');
          emp.className = 'fs-empty';
          emp.textContent = 'Aucun résultat';
          listEl.appendChild(emp);
          return;
        }

        for (const opt of filtered) {
          const btn = document.createElement('button');
          btn.type = 'button';
          const sel = opt.value === currentValue;
          btn.className = 'fs-opt' + (sel ? ' selected' : '') + (opt.special ? ' special' : '');
          btn.innerHTML =
            '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(opt.label) + '</span>' +
            '<span class="fs-opt-right">' +
              (opt.badge ? '<span class="fs-opt-badge">' + esc(opt.badge) + '</span>' : '') +
              (sel
                ? '<svg class="fs-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>'
                : '') +
            '</span>';
          btn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            currentValue = opt.value;
            updateTriggerText();
            close();
            if (typeof cfg.onChange === 'function') cfg.onChange(currentValue);
          });
          listEl.appendChild(btn);
        }
      }

      function open() {
        closeAllSelects(inst);
        isOpen = true;
        query = '';
        if (searchInput) {
          searchInput.value = '';
          if (searchClear) searchClear.classList.remove('show');
        }
        renderOptions();
        const rect = trigger.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom;
        menu.classList.toggle('upward', spaceBelow < 240 && rect.top > 240);
        trigger.classList.add('open');
        menu.classList.add('open');
        if (searchInput) {
          setTimeout(() => searchInput.focus(), 40);
        }
      }

      function close() {
        isOpen = false;
        trigger.classList.remove('open');
        menu.classList.remove('open');
      }

      trigger.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (isOpen) close();
        else open();
      });

      const inst = {
        wrap,
        open,
        close,
        getValue: () => currentValue,
        setValue: (v) => {
          currentValue = v;
          updateTriggerText();
          if (isOpen) renderOptions();
        },
        setOptions: (nextOpts, nextVal) => {
          options = Array.isArray(nextOpts) ? nextOpts : [];
          if (nextVal !== undefined) currentValue = nextVal;
          updateTriggerText();
          if (isOpen) renderOptions();
        },
      };

      updateTriggerText();
      allSelectInstances.push(inst);
      return inst;
    }

    // ========================================================================
    // TRADUCTION MANUELLE (BOUTON TOPBAR 🌐) + SUGGESTION AUTO DOUCE
    // ========================================================================
    const MOBILE_LANGS = [
      { code: 'fr', flag: '🇫🇷', short: 'FR', label: 'Français' },
      { code: 'en', flag: '🇬🇧', short: 'EN', label: 'English' },
      { code: 'es', flag: '🇪🇸', short: 'ES', label: 'Español' },
      { code: 'pt', flag: '🇵🇹', short: 'PT', label: 'Português' },
      { code: 'ar', flag: '🇲🇦', short: 'AR', label: 'العربية', rtl: true },
      { code: 'ro', flag: '🇷🇴', short: 'RO', label: 'Română' },
      { code: 'pl', flag: '🇵🇱', short: 'PL', label: 'Polski' },
      { code: 'tr', flag: '🇹🇷', short: 'TR', label: 'Türkçe' },
      { code: 'uk', flag: '🇺🇦', short: 'UK', label: 'Українська' },
    ];

    const UI_I18N = {
      fr: {
        appTitle: 'Tournée Sanitaire', myTour: '📋 Ma tournée', loading: 'Chargement du sanitaire...',
        todayTour: 'Ma tournée du jour', chooseSectors: 'Choisissez vos secteurs', tapSite: 'Touchez un sanitaire pour ouvrir',
        endTourTitle: 'Fin de tournée & Contrôle d’oubli', top6Btn: '⭐ Priorités client (Top 6) ▾',
        top6Heading: '⭐ Les 6 points prioritaires client', yourName: 'Votre Prénom *',
        anomaliesLbl: 'Nouvelles anomalies constatées (laisser vide si RAS)',
        sdfTitle: '👤 Présence SDF constatée', sdfSub: 'À signaler dans le suivi terrain',
        tagTitle: '🎨 Tag / Graffiti', tagNone: '😀 Pas de tag', tagStill: '🤔 Tag toujours présent',
        tagNew: '⚠️ Nouveau tag', tagRemoved: '✅ Tag enlevé', tagSize: 'Taille du tag', tagPlace: 'Emplacement',
        closureTitle: '🚨 Fermeture du sanitaire', closureSub: 'E-mail instant T + appel obligatoire dès 08h00',
        closureReason: 'Motif de fermeture *', commentLbl: 'Remarque pour l’équipe suivante / Émilie',
        photoLbl: 'Photo justificative (optionnel — recommandé si anomalie/tag/fermeture)',
        takePhoto: '📷 Prendre une photo', fromGallery: '🖼️ Depuis la galerie', noPhoto: 'Aucune photo jointe',
        removePhoto: '✕ Retirer la photo', submitBtn: '✅ Valider mon passage',
      },
      en: {
        appTitle: 'Restroom Tour', myTour: '📋 My tour', loading: 'Loading restroom...',
        todayTour: 'Today’s tour', chooseSectors: 'Choose your sectors', tapSite: 'Tap a site to open',
        endTourTitle: 'End of tour & Check', top6Btn: '⭐ Client priorities (Top 6) ▾',
        top6Heading: '⭐ Top 6 client priorities', yourName: 'Your First Name *',
        anomaliesLbl: 'New issues found (leave empty if OK)',
        sdfTitle: '👤 Homeless person present', sdfSub: 'Report for field follow-up',
        tagTitle: '🎨 Graffiti / Tag', tagNone: '😀 No graffiti', tagStill: '🤔 Still present',
        tagNew: '⚠️ New graffiti', tagRemoved: '✅ Removed', tagSize: 'Tag size', tagPlace: 'Location',
        closureTitle: '🚨 Restroom closure', closureSub: 'Instant email + mandatory call from 08:00',
        closureReason: 'Reason for closure *', commentLbl: 'Note for next team / supervisor',
        photoLbl: 'Photo proof (optional — recommended if issue/closure)',
        takePhoto: '📷 Take photo', fromGallery: '🖼️ From gallery', noPhoto: 'No photo attached',
        removePhoto: '✕ Remove photo', submitBtn: '✅ Confirm visit',
      },
      es: {
        appTitle: 'Ruta Sanitaria', myTour: '📋 Mi ruta', loading: 'Cargando sanitario...',
        todayTour: 'Mi ruta de hoy', chooseSectors: 'Elige tus sectores', tapSite: 'Toca un sanitario para abrir',
        endTourTitle: 'Fin de ruta y control', top6Btn: '⭐ Prioridades cliente (Top 6) ▾',
        top6Heading: '⭐ Las 6 prioridades del cliente', yourName: 'Tu Nombre *',
        anomaliesLbl: 'Nuevas anomalías detectadas (vacío si todo bien)',
        sdfTitle: '👤 Presencia de persona sin hogar', sdfSub: 'Señalar para seguimiento',
        tagTitle: '🎨 Grafiti / Pintada', tagNone: '😀 Sin grafiti', tagStill: '🤔 Sigue presente',
        tagNew: '⚠️ Nuevo grafiti', tagRemoved: '✅ Eliminado', tagSize: 'Tamaño', tagPlace: 'Ubicación',
        closureTitle: '🚨 Cierre del sanitario', closureSub: 'Email inmediato + llamada obligatoria desde las 08:00',
        closureReason: 'Motivo del cierre *', commentLbl: 'Nota para el equipo / responsable',
        photoLbl: 'Foto justificativa (opcional — recomendada si hay anomalía)',
        takePhoto: '📷 Hacer foto', fromGallery: '🖼️ Desde galería', noPhoto: 'Sin foto adjunta',
        removePhoto: '✕ Quitar foto', submitBtn: '✅ Validar mi paso',
      },
      pt: {
        appTitle: 'Rota Sanitária', myTour: '📋 Minha rota', loading: 'Carregando sanitário...',
        todayTour: 'Minha rota de hoje', chooseSectors: 'Escolha os setores', tapSite: 'Toque num sanitário para abrir',
        endTourTitle: 'Fim de rota e controlo', top6Btn: '⭐ Prioridades cliente (Top 6) ▾',
        top6Heading: '⭐ Os 6 pontos prioritários', yourName: 'Seu Nome *',
        anomaliesLbl: 'Novas anomalias encontradas (deixe vazio se OK)',
        sdfTitle: '👤 Presença de sem-abrigo', sdfSub: 'Assinalar para acompanhamento',
        tagTitle: '🎨 Graffiti / Pichação', tagNone: '😀 Sem graffiti', tagStill: '🤔 Ainda presente',
        tagNew: '⚠️ Novo graffiti', tagRemoved: '✅ Removido', tagSize: 'Tamanho', tagPlace: 'Localização',
        closureTitle: '🚨 Encerramento do sanitário', closureSub: 'Email imediato + chamada obrigatória a partir das 08h00',
        closureReason: 'Motivo do encerramento *', commentLbl: 'Nota para a equipa seguinte',
        photoLbl: 'Foto comprovativa (opcional — recomendada se anomalia/fecho)',
        takePhoto: '📷 Tirar foto', fromGallery: '🖼️ Da galeria', noPhoto: 'Nenhuma foto anexada',
        removePhoto: '✕ Remover foto', submitBtn: '✅ Validar passagem',
      },
      ar: {
        appTitle: 'جولة المرافق الصحية', myTour: '📋 جولتي', loading: 'جارٍ التحميل...',
        todayTour: 'جولة اليوم', chooseSectors: 'اختر القطاعات', tapSite: 'اضغط على موقع للفتح',
        endTourTitle: 'نهاية الجولة والمراجعة', top6Btn: '⭐ أولويات العميل (6 نقاط) ▾',
        top6Heading: '⭐ أهم 6 أولويات للعميل', yourName: 'اسمك *',
        anomaliesLbl: 'مشاكل جديدة (اتركه فارغاً إذا كان كل شيء سليماً)',
        sdfTitle: '👤 وجود شخص بلا مأوى', sdfSub: 'للمتابعة الميدانية',
        tagTitle: '🎨 كتابات على الجدران', tagNone: '😀 لا توجد كتابات', tagStill: '🤔 ما زالت موجودة',
        tagNew: '⚠️ كتابة جديدة', tagRemoved: '✅ تمت الإزالة', tagSize: 'الحجم', tagPlace: 'المكان',
        closureTitle: '🚨 إغلاق المرفق الصحي', closureSub: 'بريد فوري + اتصال إلزامي ابتداءً من 08:00',
        closureReason: 'سبب الإغلاق *', commentLbl: 'ملاحظة للفريق التالي / المشرفة',
        photoLbl: 'صورة توثيقية (اختياري — يُنصح بها عند وجود عطل أو إغلاق)',
        takePhoto: '📷 التقاط صورة', fromGallery: '🖼️ من المعرض', noPhoto: 'لا توجد صورة',
        removePhoto: '✕ حذف الصورة', submitBtn: '✅ تأكيد المرور',
      },
      ro: {
        appTitle: 'Tură Sanitare', myTour: '📋 Tura mea', loading: 'Se încarcă...',
        todayTour: 'Tura de azi', chooseSectors: 'Alege sectoarele', tapSite: 'Atinge un sanitar',
        endTourTitle: 'Sfârșit tură & verificare', top6Btn: '⭐ Priorități client (Top 6) ▾',
        top6Heading: '⭐ Cele 6 priorități ale clientului', yourName: 'Prenumele tău *',
        anomaliesLbl: 'Probleme noi constatate (lasă gol dacă e OK)',
        sdfTitle: '👤 Prezență persoană fără adăpost', sdfSub: 'De semnalat echipei',
        tagTitle: '🎨 Graffiti / Tag', tagNone: '😀 Fără graffiti', tagStill: '🤔 Încă prezent',
        tagNew: '⚠️ Graffiti nou', tagRemoved: '✅ Îndepărtat', tagSize: 'Dimensiune', tagPlace: 'Locație',
        closureTitle: '🚨 Închidere sanitar', closureSub: 'Email instant + apel obligatoriu de la 08:00',
        closureReason: 'Motivul închiderii *', commentLbl: 'Observații pentru echipa următoare',
        photoLbl: 'Fotografie justificativă (opțional)', takePhoto: '📷 Fă o poză',
        fromGallery: '🖼️ Din galerie', noPhoto: 'Nicio poză atașată', removePhoto: '✕ Șterge poza',
        submitBtn: '✅ Confirmă trecerea',
      },
      pl: {
        appTitle: 'Objazd Sanitarny', myTour: '📋 Mój objazd', loading: 'Ładowanie...',
        todayTour: 'Dzisiejszy objazd', chooseSectors: 'Wybierz sektory', tapSite: 'Dotknij obiektu',
        endTourTitle: 'Koniec objazdu', top6Btn: '⭐ Priorytety klienta (Top 6) ▾',
        top6Heading: '⭐ 6 priorytetów klienta', yourName: 'Twoje imię *',
        anomaliesLbl: 'Nowe usterki (zostaw puste jeśli OK)',
        sdfTitle: '👤 Obecność osoby bezdomnej', sdfSub: 'Zgłoś do obserwacji',
        tagTitle: '🎨 Graffiti', tagNone: '😀 Brak graffiti', tagStill: '🤔 Nadal obecne',
        tagNew: '⚠️ Nowe graffiti', tagRemoved: '✅ Usunięte', tagSize: 'Rozmiar', tagPlace: 'Miejsce',
        closureTitle: '🚨 Zamknięcie toalety', closureSub: 'Natychmiastowy e-mail + obowiązkowy telefon od 08:00',
        closureReason: 'Powód zamknięcia *', commentLbl: 'Uwagi dla kolejnej zmiany',
        photoLbl: 'Zdjęcie (opcjonalnie)', takePhoto: '📷 Zrób zdjęcie',
        fromGallery: '🖼️ Z galerii', noPhoto: 'Brak zdjęcia', removePhoto: '✕ Usuń zdjęcie',
        submitBtn: '✅ Zatwierdź przejście',
      },
      tr: {
        appTitle: 'Temizlik Turu', myTour: '📋 Turum', loading: 'Yükleniyor...',
        todayTour: 'Bugünkü turum', chooseSectors: 'Bölgeleri seçin', tapSite: 'Açmak için dokunun',
        endTourTitle: 'Tur sonu kontrolü', top6Btn: '⭐ Müşteri öncelikleri (Top 6) ▾',
        top6Heading: '⭐ 6 Müşteri önceliği', yourName: 'Adınız *',
        anomaliesLbl: 'Yeni arızalar (sorun yoksa boş bırakın)',
        sdfTitle: '👤 Evsiz kişi mevcut', sdfSub: 'Saha takibi için bildir',
        tagTitle: '🎨 Duvar yazısı / Grafiti', tagNone: '😀 Yazı yok', tagStill: '🤔 Hâlâ mevcut',
        tagNew: '⚠️ Yeni yazı', tagRemoved: '✅ Temizlendi', tagSize: 'Boyut', tagPlace: 'Konum',
        closureTitle: '🚨 Tuvalet kapatma', closureSub: 'Anında e-posta + 08:00’den itibaren zorunlu arama',
        closureReason: 'Kapatma nedeni *', commentLbl: 'Sonraki ekip için not',
        photoLbl: 'Fotoğraf (isteğe bağlı)', takePhoto: '📷 Fotoğraf çek',
        fromGallery: '🖼️ Galeriden seç', noPhoto: 'Fotoğraf yok', removePhoto: '✕ Fotoğrafı kaldır',
        submitBtn: '✅ Kontrolü onayla',
      },
      uk: {
        appTitle: 'Санітарний обхід', myTour: '📋 Мій обхід', loading: 'Завантаження...',
        todayTour: 'Сьогоднішній обхід', chooseSectors: 'Оберіть сектори', tapSite: 'Натисніть, щоб відкрити',
        endTourTitle: 'Завершення обходу', top6Btn: '⭐ Пріоритети клієнта (Top 6) ▾',
        top6Heading: '⭐ 6 головних пріоритетів', yourName: 'Ваше ім’я *',
        anomaliesLbl: 'Нові несправності (залиште порожнім, якщо все ОК)',
        sdfTitle: '👤 Присутність бездомної особи', sdfSub: 'Повідомити для контролю',
        tagTitle: '🎨 Графіті / Напис', tagNone: '😀 Немає графіті', tagStill: '🤔 Досі є',
        tagNew: '⚠️ Нове графіті', tagRemoved: '✅ Прибрано', tagSize: 'Розмір', tagPlace: 'Місце',
        closureTitle: '🚨 Закриття санвузла', closureSub: 'Миттєвий лист + обов’язковий дзвінок з 08:00',
        closureReason: 'Причина закриття *', commentLbl: 'Примітка для наступної зміни',
        photoLbl: 'Фото (необов’язково)', takePhoto: '📷 Зробити фото',
        fromGallery: '🖼️ З галереї', noPhoto: 'Фото не додано', removePhoto: '✕ Видалити фото',
        submitBtn: '✅ Підтвердити прохід',
      },
    };

    const dynamicOriginals = new Map();
    const clientTranslateCache = new Map();

    function setLangMenuOpen(open) {
      if ($('langMenu')) $('langMenu').classList.toggle('open', open);
    }

    function renderLangMenu() {
      const menu = $('langMenu');
      const btn = $('btnLang');
      if (!menu || !btn) return;
      const cur = MOBILE_LANGS.find((l) => l.code === state.lang) || MOBILE_LANGS[0];
      btn.textContent = cur.flag + ' ' + cur.short + ' ▾';
      menu.innerHTML = MOBILE_LANGS.map((l) =>
        '<button type="button" class="lang-opt' + (l.code === state.lang ? ' active' : '') + '" data-lang="' + l.code + '">' +
          '<span>' + l.flag + ' ' + esc(l.label) + '</span>' +
          (l.code === state.lang ? '<span>✓</span>' : '') +
        '</button>'
      ).join('');
      menu.querySelectorAll('[data-lang]').forEach((b) => {
        b.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const next = b.dataset.lang;
          setLangMenuOpen(false);
          if ($('langSuggestBar')) $('langSuggestBar').classList.add('hidden');
          try { localStorage.setItem('gf_sanitaire_lang', next); } catch {}
          void applyMobileLanguage(next);
        });
      });
    }

    async function translateDynamicElements(lang) {
      const targets = [
        $('consigneBox'),
        $('marketBox'),
        $('tourMarketBox'),
        $('tourGeneralBox'),
        ...Array.from(document.querySelectorAll('#top6List li')),
        ...Array.from(document.querySelectorAll('#tourTop6List li')),
        ...Array.from(document.querySelectorAll('#anomChips .chip')),
      ].filter((el) => el && !el.classList.contains('hidden') && el.textContent && el.textContent.trim().length > 1);

      if (lang === 'fr') {
        for (const el of targets) {
          if (dynamicOriginals.has(el)) {
            el.innerHTML = dynamicOriginals.get(el);
          }
        }
        return;
      }

      const toFetch = [];
      const toFetchEls = [];
      for (const el of targets) {
        if (!dynamicOriginals.has(el)) {
          dynamicOriginals.set(el, el.innerHTML);
        }
        const origHtml = dynamicOriginals.get(el);
        const tmp = document.createElement('div');
        tmp.innerHTML = origHtml;
        const plain = (tmp.textContent || '').trim();
        if (!plain) continue;
        const ck = lang + '|' + plain;
        if (clientTranslateCache.has(ck)) {
          el.textContent = clientTranslateCache.get(ck);
        } else {
          toFetch.push(plain);
          toFetchEls.push({ el, plain });
        }
      }
      if (toFetch.length === 0) return;

      try {
        const resp = await fetch('/api/sanitaire/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targetLang: lang, texts: toFetch }),
        });
        const j = await resp.json();
        if (j && j.ok && Array.isArray(j.translations)) {
          j.translations.forEach((tr, i) => {
            const item = toFetchEls[i];
            if (!item || !tr) return;
            clientTranslateCache.set(lang + '|' + item.plain, tr);
            if (state.lang === lang) item.el.textContent = tr;
          });
        }
      } catch {
        // Garde le texte français si hors-ligne
      }
    }

    async function applyMobileLanguage(lang) {
      const found = MOBILE_LANGS.find((l) => l.code === lang) || MOBILE_LANGS[0];
      state.lang = found.code;
      document.documentElement.lang = found.code;
      document.documentElement.dir = found.rtl ? 'rtl' : 'ltr';
      renderLangMenu();

      const dict = UI_I18N[found.code] || UI_I18N.fr;
      document.querySelectorAll('[data-i18n]').forEach((el) => {
        const key = el.getAttribute('data-i18n');
        if (key && dict[key]) el.textContent = dict[key];
      });
      await translateDynamicElements(found.code);
    }

    function initLanguageSwitcher() {
      let saved = '';
      try { saved = localStorage.getItem('gf_sanitaire_lang') || ''; } catch {}
      if (saved && MOBILE_LANGS.some((l) => l.code === saved)) {
        state.lang = saved;
      }
      renderLangMenu();
      if ($('btnLang')) {
        $('btnLang').addEventListener('click', (ev) => {
          ev.stopPropagation();
          const isOpen = $('langMenu') && $('langMenu').classList.contains('open');
          setLangMenuOpen(!isOpen);
        });
      }
      document.addEventListener('click', () => setLangMenuOpen(false));

      // Suggestion douce 1-clic uniquement si téléphone non francophone et aucun choix mémorisé
      if (!saved && navigator.language) {
        const navCode = String(navigator.language).slice(0, 2).toLowerCase();
        const match = MOBILE_LANGS.find((l) => l.code === navCode && l.code !== 'fr');
        if (match && $('langSuggestBar')) {
          $('langSuggestBar').innerHTML =
            '<span>' + match.flag + ' Traduire cette page en <strong>' + esc(match.label) + '</strong> ?</span>' +
            '<span style="display:flex;gap:6px;">' +
              '<button type="button" id="btnAcceptLang" style="border:none;background:#0077B3;color:#fff;border-radius:8px;padding:5px 10px;font-size:12px;font-weight:800;cursor:pointer;">Oui</button>' +
              '<button type="button" id="btnDismissLang" style="border:1px solid #94A3B8;background:#fff;color:#334155;border-radius:8px;padding:5px 9px;font-size:12px;font-weight:700;cursor:pointer;">FR</button>' +
            '</span>';
          $('langSuggestBar').classList.remove('hidden');
          $('btnAcceptLang').onclick = () => {
            $('langSuggestBar').classList.add('hidden');
            try { localStorage.setItem('gf_sanitaire_lang', match.code); } catch {}
            void applyMobileLanguage(match.code);
          };
          $('btnDismissLang').onclick = () => {
            $('langSuggestBar').classList.add('hidden');
            try { localStorage.setItem('gf_sanitaire_lang', 'fr'); } catch {}
          };
        }
      }
      if (state.lang !== 'fr') {
        void applyMobileLanguage(state.lang);
      }
    }

    function matchesCreneauClient(siteCreneau, selCreneau) {
      const sel = String(selCreneau || '').trim().toLowerCase();
      if (!sel || sel === 'all') return true;
      const sc = String(siteCreneau || '').trim().toLowerCase();
      if (!sc) return true;
      if (sel.includes('matin') && !sel.includes('apr')) return sc.includes('matin');
      if (sel.includes('apr')) return sc.includes('apr');
      return true;
    }

    function getSavedTourStartTime(isoDate) {
      try {
        return localStorage.getItem('gf_sanitaire_tour_start_' + isoDate) || '';
      } catch {
        return '';
      }
    }

    function recordTourStartTimeIfNeeded(isoDate, fallbackHhmm) {
      const existing = getSavedTourStartTime(isoDate);
      if (existing) return existing;
      const now = new Date();
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      const val = fallbackHhmm || (hh + ':' + mm);
      try {
        localStorage.setItem('gf_sanitaire_tour_start_' + isoDate, val);
      } catch {}
      return val;
    }

    function renderCallBlocksForSite(site, callWindowOpen) {
      const tel = site && site.tel02 ? String(site.tel02).trim() : '';
      const cleanTel = tel.replace(/[^0-9+]/g, '');
      const card = $('siteCallCard');
      if (card) {
        if (tel) {
          card.classList.toggle('before8', !callWindowOpen);
          card.innerHTML =
            '<div style="min-width:0;flex:1;">' +
              '<div style="font-size:12px;font-weight:900;color:#0B2D48;">📞 Contact client : ' + esc(tel) + '</div>' +
              '<div style="font-size:11px;color:' + (callWindowOpen ? '#0369A1' : '#92400E') + ';font-weight:700;margin-top:2px;">' +
                (callWindowOpen
                  ? 'En cas de fermeture ou urgence : appel direct depuis votre téléphone'
                  : '⏰ Appels clients ouverts à partir de 08h00 (en cas de fermeture avant 8h, rappelez dès 08h00)') +
              '</div>' +
            '</div>' +
            '<a class="call-strip-btn" href="tel:' + esc(cleanTel) + '">' +
              (callWindowOpen ? '📞 Appeler' : '⏰ ' + esc(tel)) +
            '</a>';
          card.classList.remove('hidden');
        } else {
          card.classList.add('hidden');
        }
      }
      const fermeBox = $('fermeCallBox');
      if (fermeBox) {
        if (tel) {
          fermeBox.className = callWindowOpen ? 'callout c-red' : 'callout c-amber';
          fermeBox.innerHTML = callWindowOpen
            ? '<strong>📞 APPEL OBLIGATOIRE (dès 08h00) :</strong> prévenez immédiatement le client de la fermeture au <strong>' + esc(tel) + '</strong>.' +
              '<a href="tel:' + esc(cleanTel) + '" class="btn btn-danger" style="margin-top:9px;padding:11px 14px;font-size:14px;">📞 Appeler le ' + esc(tel) + ' maintenant</a>'
            : '<strong>⏰ Il est moins de 08h00 :</strong> l’e-mail d’alerte instant T partira dès validation. <strong>Appel obligatoire au ' + esc(tel) + ' à partir de 08h00.</strong>' +
              '<a href="tel:' + esc(cleanTel) + '" class="btn btn-outline" style="margin-top:9px;padding:10px 14px;font-size:13.5px;border-color:#F59E0B;color:#92400E;">📞 ' + esc(tel) + ' (appeler dès 08h00)</a>';
          fermeBox.classList.remove('hidden');
        } else {
          fermeBox.classList.add('hidden');
        }
      }
    }

    const salarieSelect = createFacilitySelect($('salarieSelectMount'), {
      value: '',
      placeholder: '— Choisir votre prénom —',
      searchable: true,
      searchPlaceholder: 'Taper votre prénom...',
      options: [],
      onChange: (val) => {
        const isCustom = val === CUSTOM_AGENT_SENTINEL;
        $('customSalarieWrap').classList.toggle('hidden', !isCustom);
        if (isCustom) {
          setTimeout(() => $('inputSalarieCustom').focus(), 40);
        }
      },
    });

    const tagTailleSelect = createFacilitySelect($('tagTailleMount'), {
      value: 'Moyen',
      options: [
        { value: 'Petit', label: 'Petit' },
        { value: 'Moyen', label: 'Moyen' },
        { value: 'Grand', label: 'Grand' },
      ],
    });

    const tagEmplacementSelect = createFacilitySelect($('tagEmplacementMount'), {
      value: 'Paroi',
      options: [
        { value: 'Paroi', label: 'Paroi' },
        { value: 'Plafond', label: 'Plafond' },
        { value: 'Extérieur', label: 'Extérieur' },
        { value: 'Autre', label: 'Autre' },
      ],
    });

    const fermetureMotifSelect = createFacilitySelect($('fermetureMotifMount'), {
      value: '',
      placeholder: '— Choisir un motif —',
      options: [
        { value: 'WC bouché', label: '🚽 WC bouché' },
        { value: "Pas d'électricité", label: "💡 Pas d'électricité" },
        { value: 'Vandalisme', label: '🔨 Vandalisme' },
        { value: 'Tags injurieux', label: '🎨 Tags injurieux' },
        { value: 'Autre', label: '📋 Autre' },
      ],
    });

    // ========================================================================
    // GESTION DES ÉTATS DU FORMULAIRE
    // ========================================================================

    function showErr(msg) {
      const el = $('formErr');
      if (!msg) { el.classList.remove('show'); el.textContent = ''; return; }
      el.textContent = msg;
      el.classList.add('show');
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    function setPassBtn(n) {
      state.passNum = n;
      document.querySelectorAll('#passSelector .pass-btn').forEach((b) => {
        b.classList.toggle('active', Number(b.dataset.pass) === n);
      });
    }

    function renderPassSelector() {
      const s = state.siteData;
      const expected = Math.min(3, Math.max(1, Number(state.expectedPassages || (s && s.passagesJour) || 1)));
      const todayPasses = Array.isArray(state.siteTodayPassages) ? state.siteTodayPassages : [];
      const doneByNum = {};
      for (const p of todayPasses) {
        const pn = Number(p.passageNum || 1);
        doneByNum[pn] = p;
      }

      const alreadyAllDone = todayPasses.length >= expected;
      const neededMax = Math.min(
        3,
        Math.max(
          expected,
          todayPasses.length > 0 && alreadyAllDone ? Math.min(3, todayPasses.length + 1) : expected,
          expected + Number(state.extraPassCount || 0)
        )
      );

      const bannerEl = $('passAlreadyDoneBanner');
      const singleEl = $('passSinglePill');
      const selEl = $('passSelector');
      const extraBtn = $('btnExtraPass');
      const lblEl = $('passFieldLabel');

      // Bandeau rassurant si tous les passages prévus du jour ont déjà été faits
      if (alreadyAllDone && todayPasses.length > 0) {
        const lastP = todayPasses[todayPasses.length - 1];
        bannerEl.innerHTML =
          '<strong>✓ ' +
          (expected === 1 ? 'Passage unique déjà réalisé' : todayPasses.length + '/' + expected + ' passages déjà réalisés') +
          '</strong> aujourd’hui (dernier à ' + esc(lastP.heure || '—') +
          (lastP.salarie ? ' par ' + esc(lastP.salarie) : '') +
          '). Vous pouvez valider un passage supplémentaire si demandé.';
        bannerEl.classList.remove('hidden');
      } else {
        bannerEl.classList.add('hidden');
      }

      // Cas 1 passage/jour non encore fait (et pas de passage exceptionnel demandé) -> zéro bouton 2e / 3e !
      if (expected === 1 && todayPasses.length === 0 && !state.extraPassCount) {
        lblEl.textContent = 'Passage du jour (configuré à 1 passage/jour)';
        singleEl.innerHTML =
          '<div>' +
            '<div style="font-size:13.5px;font-weight:900;color:#0B2D48;">✅ 1er passage · Passage unique</div>' +
            '<div style="font-size:11.5px;color:#475569;margin-top:2px;">' +
              esc((s && s.creneau) ? 'Créneau prévu : ' + s.creneau : '1 passage prévu aujourd’hui') +
            '</div>' +
          '</div>' +
          '<span class="badge b-blue">1 / 1</span>';
        singleEl.classList.remove('hidden');
        selEl.classList.add('hidden');
        extraBtn.textContent = '+ Besoin d’enregistrer un passage exceptionnel (2e) ?';
        extraBtn.classList.remove('hidden');
        setPassBtn(1);
        return;
      }

      // Cas multi-passages (2 ou 3/jour) ou passage exceptionnel débloqué
      singleEl.classList.add('hidden');
      selEl.classList.remove('hidden');
      lblEl.textContent =
        'Passage du jour (' +
        expected +
        ' passage' + (expected > 1 ? 's' : '') + '/jour · détecté automatiquement)';

      selEl.className = 'pass-selector cols-' + neededMax;
      const labels = ['1er passage', '2e passage', '3e passage'];
      const htmlBtns = [];
      for (let i = 1; i <= neededMax; i++) {
        const done = doneByNum[i];
        const isExtra = i > expected;
        const cls = 'pass-btn' + (done ? ' done-today' : '') + (state.passNum === i ? ' active' : '');
        const subText = done
          ? '✓ ' + esc(done.heure || 'Fait')
          : isExtra
            ? 'Exceptionnel'
            : (i === 1 && expected === 2 && s && s.creneau && s.creneau.toLowerCase().includes('matin')
                ? 'Matin'
                : i === 2 && expected === 2 && s && s.creneau && s.creneau.toLowerCase().includes('apr')
                  ? 'Après-midi'
                  : '');
        htmlBtns.push(
          '<button type="button" class="' + cls + '" data-pass="' + i + '">' +
            '<span>' + labels[i - 1] + '</span>' +
            (subText ? '<span class="pass-sub">' + subText + '</span>' : '') +
          '</button>'
        );
      }
      selEl.innerHTML = htmlBtns.join('');
      selEl.querySelectorAll('.pass-btn').forEach((b) => {
        b.addEventListener('click', () => setPassBtn(Number(b.dataset.pass)));
      });

      if (neededMax < 3) {
        extraBtn.textContent = '+ Besoin d’un passage exceptionnel (' + (neededMax + 1) + 'e) ?';
        extraBtn.classList.remove('hidden');
      } else {
        extraBtn.classList.add('hidden');
      }
      setPassBtn(Math.min(neededMax, Math.max(1, state.passNum)));
    }

    $('btnExtraPass').addEventListener('click', () => {
      state.extraPassCount = Math.min(3, Number(state.extraPassCount || 0) + 1);
      const nextTarget = Math.min(3, state.expectedPassages + state.extraPassCount);
      state.passNum = nextTarget;
      renderPassSelector();
    });

    function anomalyEmoji(label) {
      const l = String(label || '').toLowerCase();
      if (l.includes('porte')) return '🚪 ';
      if (l.includes('lumi')) return '💡 ';
      if (l.includes('fuite') || l.includes('chasse')) return '💧 ';
      if (l.includes('débouch')) return '✅ ';
      if (l.includes('bouch')) return '🚽 ';
      if (l.includes('vandal')) return '🔨 ';
      if (l.includes('savon') || l.includes('papier')) return '🧻 ';
      return '⚠️ ';
    }

    function renderAnomalyChips(options) {
      const list = Array.isArray(options) && options.length > 0
        ? options
        : ['Porte', 'Lumière', "Fuite / Chasse d'eau", 'WC bouché', 'WC bouché débouché', 'Vandalisme'];
      $('anomChips').innerHTML = list
        .map((opt) => {
          const disp = opt === 'WC bouché débouché' ? '✅ Débouché par mes soins' : anomalyEmoji(opt) + opt;
          return '<button type="button" class="chip" data-anom="' + esc(opt) + '">' + esc(disp) + '</button>';
        })
        .join('');
      document.querySelectorAll('#anomChips .chip').forEach((c) => {
        c.addEventListener('click', () => {
          const val = c.dataset.anom;
          if (state.anomalies.has(val)) {
            state.anomalies.delete(val);
            c.classList.remove('active-warn');
          } else {
            state.anomalies.add(val);
            c.classList.add('active-warn');
          }
        });
      });
    }

    renderAnomalyChips(null);

    $('rowSdf').addEventListener('click', () => {
      state.sdf = !state.sdf;
      $('rowSdf').classList.toggle('on-blue', state.sdf);
      $('swSdf').classList.toggle('on', state.sdf);
    });

    function setTagStatus(next) {
      state.tagStatus = next;
      const box = $('tagBox');
      box.classList.toggle('active-purple', next === 'still_present' || next === 'new_tag');
      box.classList.toggle('active-green', next === 'removed');
      $('panelTag').classList.toggle('show', next === 'new_tag');

      document.querySelectorAll('#tagStatusGrid .tag-opt-btn').forEach((btn) => {
        const st = btn.dataset.tagStatus;
        btn.classList.remove('sel-none', 'sel-still', 'sel-new', 'sel-rem');
        if (st === next) {
          if (st === 'none') btn.classList.add('sel-none');
          else if (st === 'still_present') btn.classList.add('sel-still');
          else if (st === 'new_tag') btn.classList.add('sel-new');
          else if (st === 'removed') btn.classList.add('sel-rem');
        }
      });

      const hint = $('tagStatusHint');
      if (next === 'still_present') {
        hint.textContent = state.openTags.length > 0
          ? 'Le tag de la veille est confirmé présent sur le cahier FO-COMMU003 (sans créer de doublon).'
          : 'Indique qu’un tag déjà présent n’a pas encore été retiré.';
      } else if (next === 'new_tag') {
        hint.textContent = 'Précisez la taille et l’emplacement ci-dessous (crée une alerte tag).';
      } else if (next === 'removed') {
        hint.textContent = state.openTags.length > 0
          ? 'Le(s) tag(s) en cours seront automatiquement clôturés (« Résolu ») à la validation.'
          : 'Sera noté « Tag enlevé ✅ » sur le cahier de liaison.';
      } else {
        hint.textContent = '';
      }
    }

    document.querySelectorAll('#tagStatusGrid .tag-opt-btn').forEach((btn) => {
      btn.addEventListener('click', () => setTagStatus(btn.dataset.tagStatus));
    });
    setTagStatus('none');

    $('rowFerme').addEventListener('click', () => {
      state.ferme = !state.ferme;
      $('rowFerme').classList.toggle('on-red', state.ferme);
      $('swFerme').classList.toggle('on-red', state.ferme);
      $('panelFerme').classList.toggle('show', state.ferme);
    });

    $('top6Toggle').addEventListener('click', () => {
      const list = $('top6List');
      const hidden = list.classList.toggle('hidden');
      $('top6Arrow').textContent = hidden ? 'Afficher ▼' : 'Masquer ▲';
    });

    // Compression image côté client (max 1024px JPEG 0.72 -> ~120-250 Ko, instantané en 4G!)
    function handlePhotoFile(file) {
      if (!file) return;
      $('photoStatus').textContent = 'Compression de la photo...';
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const maxDim = 1024;
          let w = img.width, h = img.height;
          if (w > maxDim || h > maxDim) {
            if (w > h) { h = Math.round((h * maxDim) / w); w = maxDim; }
            else { w = Math.round((w * maxDim) / h); h = maxDim; }
          }
          const canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          canvas.getContext('2d').drawImage(img, 0, 0, w, h);
          state.photoBase64 = canvas.toDataURL('image/jpeg', 0.72);
          $('photoPreview').src = state.photoBase64;
          $('photoPreview').style.display = 'inline-block';
          $('photoClearWrap').classList.remove('hidden');
          const kb = Math.round((state.photoBase64.length * 0.75) / 1024);
          $('photoStatus').textContent = 'Photo prête (' + kb + ' Ko)';
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    }

    $('btnPickCamera').addEventListener('click', () => {
      $('inputPhotoCam').value = '';
      $('inputPhotoCam').click();
    });
    $('btnPickGallery').addEventListener('click', () => {
      $('inputPhotoGallery').value = '';
      $('inputPhotoGallery').click();
    });
    $('inputPhotoCam').addEventListener('change', (e) => {
      handlePhotoFile(e.target.files && e.target.files[0]);
    });
    $('inputPhotoGallery').addEventListener('change', (e) => {
      handlePhotoFile(e.target.files && e.target.files[0]);
    });
    $('btnClearPhoto').addEventListener('click', () => {
      state.photoBase64 = '';
      $('inputPhotoCam').value = '';
      $('inputPhotoGallery').value = '';
      $('photoPreview').src = '';
      $('photoPreview').style.display = 'none';
      $('photoClearWrap').classList.add('hidden');
      $('photoStatus').textContent = 'Aucune photo jointe';
    });

    // ========================================================================
    // RENDU SUIVI DU DERNIER SCAN & INCIDENTS OUVERTS
    // ========================================================================
    function renderVeilleSection(data, initTagState) {
      const openAnoms = data.openAnomalies || [];
      const openTags = data.openTags || [];
      const openOthers = data.openOtherAnomalies || [];
      const lastPass = data.lastPassage || null;
      state.openTags = openTags;

      // Bannière dédiée dans la carte Tag si un tag est ouvert depuis le dernier scan / avant
      if (openTags.length > 0) {
        const latestTag = openTags[0];
        const whenLbl = latestTag.isToday
          ? 'aujourd’hui à ' + (latestTag.heure || '—')
          : latestTag.isYesterday
            ? 'hier (' + latestTag.displayDate + ')'
            : 'le ' + latestTag.displayDate;
        $('tagVeilleBanner').innerHTML =
          '<strong>📌 Tag signalé lors du dernier scan (' + esc(whenLbl) + ') :</strong> ' + esc(latestTag.detail || 'Tag présent') +
          (latestTag.salarie ? ' <span style="opacity:0.85;">(' + esc(latestTag.salarie) + ')</span>' : '');
        $('tagVeilleBanner').classList.remove('hidden');
        if (initTagState) setTagStatus('still_present');
      } else {
        $('tagVeilleBanner').classList.add('hidden');
        if (initTagState) setTagStatus('none');
      }

      // Surligner les puces d'anomalies déjà ouvertes
      const openTextJoined = openOthers.map((a) => (a.detail || '').toLowerCase()).join(' ');
      document.querySelectorAll('#anomChips .chip').forEach((c) => {
        const key = (c.dataset.anom || '').toLowerCase();
        if (key && openTextJoined.includes(key.split(' ')[0])) {
          c.classList.add('has-veille');
        } else {
          c.classList.remove('has-veille');
        }
      });

      // La carte jaune affiche UNIQUEMENT les incidents ouverts (zéro doublon avec "Dernier passage")
      if (openAnoms.length === 0) {
        $('veilleCard').classList.add('hidden');
        return;
      }

      $('veilleCountBadge').textContent = openAnoms.length + (openAnoms.length > 1 ? ' incidents' : ' incident');
      const htmlParts = [];

      for (const a of openAnoms) {
        const isResolved = state.resolvedAnomalyIds.has(a.id);
        const dayTag = a.isToday
          ? '<span class="badge b-blue">Aujourd’hui ' + esc(a.heure) + '</span>'
          : a.isYesterday
            ? '<span class="badge b-orange">Hier · ' + esc(a.displayDate) + '</span>'
            : '<span class="badge b-red">Depuis le ' + esc(a.displayDate) + '</span>';

        const typeBadgeCls = a.isTag ? 'b-purple' : a.type === 'Fermeture' ? 'b-red' : 'b-orange';
        const sameAsLastPass =
          lastPass &&
          a.displayDate === lastPass.displayDate &&
          (!a.heure || a.heure === lastPass.heure) &&
          (!a.salarie || a.salarie === lastPass.salarie);
        htmlParts.push(
          '<div class="veille-item ' + (a.isTag ? 'is-tag ' : '') + (isResolved ? 'is-resolved' : '') + '" data-anom-id="' + esc(a.id) + '">' +
            '<div class="veille-row">' +
              '<div style="flex:1;min-width:0;">' +
                '<div style="display:flex;flex-wrap:wrap;gap:5px;align-items:center;margin-bottom:4px;">' +
                  '<span class="badge ' + typeBadgeCls + '">' + esc(a.type) + '</span>' +
                  dayTag +
                '</div>' +
                '<div style="font-size:13.5px;font-weight:800;color:#0B2D48;line-height:1.3;">' + esc(a.detail || a.name) + '</div>' +
                (a.commentaire ? '<div style="font-size:12px;color:#475569;margin-top:2px;">Note : ' + esc(a.commentaire) + '</div>' : '') +
                (!sameAsLastPass
                  ? '<div style="font-size:11px;color:#64748B;margin-top:3px;">Signalé par ' + esc(a.salarie || 'l’équipe précédente') + (a.heure ? ' à ' + esc(a.heure) : '') + '</div>'
                  : '') +
              '</div>' +
              (!a.isTag
                ? '<button type="button" class="veille-resolve-btn ' + (isResolved ? 'resolved' : '') + '" data-resolve-id="' + esc(a.id) + '">' +
                    (isResolved ? '✅ Résolu' : 'Marquer résolu') +
                  '</button>'
                : '<span class="badge b-purple" style="flex-shrink:0;">Voir 🎨 Tag</span>') +
            '</div>' +
          '</div>'
        );
      }

      $('veilleList').innerHTML = htmlParts.join('');
      $('veilleCard').classList.remove('hidden');

      document.querySelectorAll('[data-resolve-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.resolveId;
          if (state.resolvedAnomalyIds.has(id)) state.resolvedAnomalyIds.delete(id);
          else state.resolvedAnomalyIds.add(id);
          renderVeilleSection(data, false);
        });
      });
    }

    // ========================================================================
    // CHARGEMENT D'UN SANITAIRE VIA QR CODE
    // ========================================================================
    async function loadSite(code) {
      try {
        const resp = await fetch('/api/sanitaire/site/' + encodeURIComponent(code));
        const data = await resp.json();
        $('loadingBox').classList.add('hidden');
        if (!data.ok) {
          $('siteView').classList.remove('hidden');
          $('passForm').classList.add('hidden');
          $('siteName').textContent = 'QR Code non reconnu';
          $('consigneBox').textContent = data.error || 'Sanitaire introuvable.';
          $('consigneBox').className = 'callout c-red';
          $('consigneBox').classList.remove('hidden');
          return;
        }

        const s = data.site;
        state.allowFreeTextAgent = data.allowFreeTextAgent !== false;
        const tourHref = '/sanitaire?secteur=' + encodeURIComponent(s.secteur || '');
        if ($('btnMyTour')) $('btnMyTour').href = tourHref;
        if ($('btnSeeMyTour')) {
          $('btnSeeMyTour').href = tourHref;
          $('btnSeeMyTour').textContent = '📋 Voir ma tournée (' + s.secteur + ')';
        }
        $('topSub').textContent = s.secteur + ' · ' + data.today.displayDate + ' ' + data.today.hhmm;
        $('siteName').textContent = s.name;
        $('siteCodeBadge').textContent = s.code;

        const badges = [
          '<span class="badge b-blue">📍 ' + esc(s.secteur) + '</span>',
          s.statut !== 'Actif'
            ? '<span class="badge b-orange">' + esc(s.statut) + '</span>'
            : '',
          '<span class="badge b-purple">' + esc(s.passagesJourLabel) + '/jour</span>',
          '<span class="badge b-orange">' + esc(data.nextPassageLabel) + '</span>',
        ].filter(Boolean);
        $('siteBadges').innerHTML = badges.join('');

        state.callWindowOpen = data.today && data.today.callWindowOpen !== false;
        state.orderMode = data.orderMode || 'ordered';
        state.activeSeason = data.activeSeason || 'Hiver';
        renderCallBlocksForSite(s, state.callWindowOpen);

        const sp = data.sectorProgress;
        const pct = sp.totalCount > 0 ? Math.round((sp.doneCount / sp.totalCount) * 100) : 0;
        $('secProgLabel').textContent = 'Tournée ' + sp.secteur;
        $('secProgVal').textContent = sp.doneCount + ' / ' + sp.totalCount + ' faits (' + pct + '%)';
        $('secProgFill').style.width = pct + '%';

        if (s.consigne) {
          $('consigneBox').innerHTML = '<strong>📌 Consigne Émilie :</strong> ' + esc(s.consigne);
          $('consigneBox').classList.remove('hidden');
        }
        if (data.todayMarketInfo && data.todayMarketInfo.isMarketDay) {
          const mNote = data.todayMarketInfo.note
            ? ' — ' + esc(data.todayMarketInfo.note)
            : ' — Adaptez votre passage à l’affluence du marché.';
          $('marketBox').innerHTML =
            '<strong>🛍️ Jour de marché (' + esc(data.today.dayLabel || 'aujourd’hui') + ') :</strong>' + mNote;
          $('marketBox').classList.remove('hidden');
        }
        const hasOpenIncidents = Array.isArray(data.openAnomalies) && data.openAnomalies.length > 0;
        const lastPass = data.lastPassage || null;
        if (s.dernierPassage || lastPass) {
          // Format 1 ligne compacte sans répéter "Anomalie / Fermé / Tag" déjà détaillés dans "Incidents ouverts"
          let summaryText = s.dernierPassage || '—';
          if (hasOpenIncidents) {
            summaryText = summaryText
              .replace(/\\s*·\\s*(Anomalie|Fermé|Tag)(?=\\s|\\(|$)/gi, '')
              .replace(/\\s{2,}/g, ' ')
              .trim();
          }
          const freeComment = lastPass && lastPass.commentaire ? String(lastPass.commentaire).trim() : '';
          const fallbackNote =
            !hasOpenIncidents && s.remarqueDernier && !/^RAS(?:\\s|\\(|$)/i.test(s.remarqueDernier.trim())
              ? s.remarqueDernier.trim()
              : '';
          const noteToDisplay = hasOpenIncidents ? freeComment : (freeComment || fallbackNote);

          $('lastPassBox').innerHTML =
            '<strong>🕒 Dernier passage :</strong> ' + esc(summaryText) +
            (noteToDisplay ? '<br/><span style="opacity:0.9;">💬 ' + esc(noteToDisplay) + '</span>' : '');
          $('lastPassBox').classList.remove('hidden');
        }
        if (data.recentScanWarning) {
          $('antiDoubleBox').textContent = '⚠️ ' + data.recentScanWarning;
          $('antiDoubleBox').classList.remove('hidden');
        }

        // Alimentation du FacilitySelect Prénom : Équipe du Responsable de secteur + Astreinte
        const equipeArr = Array.isArray(data.agents) ? data.agents : [];
        const astreinteArr = Array.isArray(data.astreinteAgents) ? data.astreinteAgents : [];
        const hasAstreinte = astreinteArr.length > 0;
        const agentOpts = [
          ...equipeArr.map((name) => ({ value: name, label: name, badge: hasAstreinte ? 'Équipe' : '' })),
          ...astreinteArr.map((name) => ({ value: name, label: name, badge: 'Astreinte' })),
        ];
        if (state.allowFreeTextAgent) {
          agentOpts.push({
            value: CUSTOM_AGENT_SENTINEL,
            label: '✏️ Autre personne (remplaçant / saisie libre)',
            special: true,
            alwaysVisible: true,
          });
        }

        let savedName = '';
        try { savedName = localStorage.getItem('gf_sanitaire_salarie') || ''; } catch {}
        const matchSaved = agentOpts.find((o) => o.value === savedName);
        if (matchSaved) {
          salarieSelect.setOptions(agentOpts, matchSaved.value);
          $('customSalarieWrap').classList.add('hidden');
        } else if (savedName && state.allowFreeTextAgent) {
          salarieSelect.setOptions(agentOpts, CUSTOM_AGENT_SENTINEL);
          $('inputSalarieCustom').value = savedName;
          $('customSalarieWrap').classList.remove('hidden');
        } else {
          salarieSelect.setOptions(agentOpts, '');
          $('customSalarieWrap').classList.add('hidden');
        }

        // Appliquer la personnalisation du formulaire définie par Émilie / Responsables de secteur
        const fc = data.formConfig || {};
        if (Array.isArray(fc.anomalyOptions) && fc.anomalyOptions.length > 0) {
          renderAnomalyChips(fc.anomalyOptions);
        }
        if (Array.isArray(fc.closureReasons) && fc.closureReasons.length > 0) {
          fermetureMotifSelect.setOptions(
            fc.closureReasons.map((r) => ({ value: r, label: r })),
            ''
          );
        }
        $('rowSdf').classList.toggle('hidden', fc.showSdf === false);
        $('tagBox').classList.toggle('hidden', fc.showTag === false);
        if (fc.showTag === false) $('panelTag').classList.remove('show');
        $('rowFerme').classList.toggle('hidden', fc.showClosure === false);
        if (fc.showClosure === false) $('panelFerme').classList.remove('show');
        $('photoBlock').classList.toggle('hidden', fc.showPhoto === false);
        $('top6Card').classList.toggle('hidden', fc.showTop6 === false);

        renderVeilleSection(data, true);

        $('top6Title').textContent = '⭐ Priorités client — ' + s.secteur + ' (' + (data.top6 || []).length + ' pts)';
        $('top6List').innerHTML = (data.top6 || []).map((t) => '<li>' + esc(t) + '</li>').join('');
        if (data.trainingUrl && $('siteTrainingLink') && $('siteTrainingWrap')) {
          $('siteTrainingLink').href = data.trainingUrl;
          $('siteTrainingLink').textContent = data.trainingLabel || '🎓 Accès formation & mémo qualité';
          $('siteTrainingWrap').classList.remove('hidden');
        }
        state.siteData = s;
        state.lastSitePayload = data;
        state.todayIso = data.today.isoDate || '';
        state.siteTodayPassages = data.siteTodayPassages || [];
        state.expectedPassages = Math.min(3, Math.max(1, Number(data.expectedPassages || s.passagesJour || 1)));
        state.extraPassCount = 0;
        state.passNum = Number(data.nextPassageNum || 1);
        renderPassSelector();
        $('siteView').classList.remove('hidden');
        if (state.lang && state.lang !== 'fr') {
          void translateDynamicElements(state.lang);
        }
      } catch (e) {
        $('loadingBox').innerHTML = '<div style="color:#B91C1C;font-weight:800;">Erreur réseau. Vérifiez votre connexion.</div>';
      }
    }

    $('passForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      showErr('');

      const selAgent = salarieSelect.getValue();
      const salarie =
        selAgent === CUSTOM_AGENT_SENTINEL
          ? ($('inputSalarieCustom').value || '').trim()
          : (selAgent || '').trim();

      if (!salarie) return showErr('Merci de sélectionner votre prénom dans la liste.');
      const fermetureMotif = fermetureMotifSelect.getValue();
      if (state.ferme && !fermetureMotif) {
        return showErr('Merci de choisir un motif de fermeture.');
      }
      try { localStorage.setItem('gf_sanitaire_salarie', salarie); } catch {}

      const btn = $('btnSubmit');
      btn.disabled = true;
      btn.textContent = '⏳ Enregistrement en cours...';

      const payload = {
        salarie,
        passageNum: state.passNum,
        anomalies: Array.from(state.anomalies),
        resolvedAnomalyIds: Array.from(state.resolvedAnomalyIds),
        presenceSdf: state.sdf,
        tagStatus: state.tagStatus,
        tagSignale: state.tagStatus === 'new_tag' || state.tagStatus === 'still_present',
        tagTaille: tagTailleSelect.getValue(),
        tagEmplacement: tagEmplacementSelect.getValue(),
        tagInfo: $('tagInfo').value,
        ferme: state.ferme,
        fermetureMotif,
        commentaire: $('inputComment').value,
        photoBase64: state.photoBase64,
      };

      try {
        const resp = await fetch('/api/sanitaire/site/' + encodeURIComponent(INITIAL_CODE) + '/submit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await resp.json();
        if (!data.ok) {
          showErr(data.error || 'Erreur lors de la validation.');
          btn.disabled = false;
          btn.textContent = '✅ Valider mon passage';
          return;
        }
        if (state.todayIso) {
          recordTourStartTimeIfNeeded(state.todayIso, data.heure || '');
        }

        $('passForm').classList.add('hidden');
        $('veilleCard').classList.add('hidden');
        $('successView').classList.remove('hidden');
        $('succTitle').textContent = data.passageLabel + ' enregistré (' + data.heure + ')';
        $('succDesc').textContent =
          'Résultat : ' + data.resultat +
          (data.resolvedCount > 0 ? ' · ' + data.resolvedCount + ' incident(s) clôturé(s)' : '') +
          (data.photoUploaded ? ' · Photo enregistrée dans Monday' : '') +
          ' · Cahier FO-COMMU003 mis à jour.';

        if (state.ferme && data.tel02) {
          const isOpenCall = data.callWindowOpen !== false;
          const cleanTel = data.tel02.replace(/[^0-9+]/g, '');
          $('closureCallBox').className = isOpenCall ? 'callout c-red' : 'callout c-amber';
          $('closureCallBox').innerHTML = isOpenCall
            ? '<strong>🚨 Fermeture signalée — APPEL OBLIGATOIRE (dès 08h00) :</strong> l’e-mail instant T est parti. Appelez maintenant l’astreinte client au <strong>' + esc(data.tel02) + '</strong>.' +
              '<a id="btnCall02" href="tel:' + esc(cleanTel) + '" class="btn btn-danger" style="margin-top:10px;">📞 Appeler le ' + esc(data.tel02) + '</a>'
            : '<strong>🚨 Fermeture signalée — ⏰ Appel obligatoire à partir de 08h00 :</strong> l’e-mail instant T est déjà parti. Pensez à appeler le client au <strong>' + esc(data.tel02) + '</strong> dès 08h00.' +
              '<a id="btnCall02" href="tel:' + esc(cleanTel) + '" class="btn btn-outline" style="margin-top:10px;border-color:#F59E0B;color:#92400E;">📞 ' + esc(data.tel02) + ' (appeler dès 08h00)</a>';
          $('closureCallBox').classList.remove('hidden');
        }

        const sp = data.sectorProgress;
        if (sp) {
          const pct = sp.totalCount > 0 ? Math.round((sp.doneCount / sp.totalCount) * 100) : 0;
          $('secProgVal').textContent = sp.doneCount + ' / ' + sp.totalCount + ' faits (' + pct + '%)';
          $('secProgFill').style.width = pct + '%';

          if (sp.missingCount === 0) {
            $('nextSiteBox').className = 'callout c-green';
            $('nextSiteBox').innerHTML = '🎉 <strong>Tournée ' + esc(sp.secteur) + ' terminée à 100 % !</strong> Tous les sanitaires actifs ont été contrôlés aujourd’hui.';
            $('nextSiteBox').classList.remove('hidden');
            const closeBtn = $('btnDirectCloseTour');
            closeBtn.textContent = '📧 Clôturer & Envoyer le rapport ' + sp.secteur;
            closeBtn.classList.remove('hidden');
            closeBtn.onclick = async () => {
              closeBtn.disabled = true;
              closeBtn.textContent = '⏳ Envoi du rapport ' + sp.secteur + '...';
              try {
                const r = await fetch('/api/sanitaire/tour/report', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    secteurs: [sp.secteur],
                    saison: state.activeSeason || 'Hiver',
                    salarie,
                    tourStartTime: state.todayIso ? getSavedTourStartTime(state.todayIso) : '',
                  }),
                });
                const j = await r.json();
                const fb = $('directReportFeedback');
                fb.classList.remove('hidden');
                if (j.ok && j.sentReports && j.sentReports.length > 0) {
                  fb.className = 'callout c-green';
                  fb.innerHTML = '✅ <strong>Rapport ' + esc(sp.secteur) + ' envoyé !</strong><br/>' +
                    j.sentReports.map((x) => '• ' + esc(x.secteur) + ' ➔ ' + esc(x.toEmail)).join('<br/>');
                  closeBtn.textContent = '✅ Rapport envoyé';
                } else {
                  fb.className = 'callout c-amber';
                  fb.textContent = j.error || 'Aucun rapport envoyé.';
                  closeBtn.disabled = false;
                  closeBtn.textContent = '📧 Clôturer & Envoyer le rapport ' + sp.secteur;
                }
              } catch {
                closeBtn.disabled = false;
                closeBtn.textContent = '📧 Clôturer & Envoyer le rapport ' + sp.secteur;
              }
            };
          } else if (sp.orderMode === 'free' || !sp.nextSite) {
            $('nextSiteBox').className = 'callout c-blue';
            $('nextSiteBox').innerHTML =
              '<strong>📋 ' + sp.missingCount + ' sanitaire' + (sp.missingCount > 1 ? 's' : '') + ' restant' + (sp.missingCount > 1 ? 's' : '') + ' sur ' + esc(sp.secteur) + ' :</strong><br/>' +
              'Scannez le prochain sanitaire de votre choix ou ouvrez votre liste.';
            $('nextSiteBox').classList.remove('hidden');
          } else if (sp.nextSite) {
            $('nextSiteBox').innerHTML =
              '<strong>➡️ Prochain sanitaire (' + sp.missingCount + ' restant' + (sp.missingCount > 1 ? 's' : '') + ') :</strong><br/>' +
              esc(sp.nextSite.name) + ' (' + esc(sp.nextSite.code) + ')';
            $('nextSiteBox').classList.remove('hidden');
            $('btnGoNext').href = '/sanitaire/' + encodeURIComponent(sp.nextSite.code);
            $('btnGoNext').classList.remove('hidden');
          }
        }
      } catch (err) {
        // Mode hors-ligne résilient : sauvegarde locale sur le téléphone et envoi auto dès le retour 4G/Wi-Fi
        const queued = gfEnqueueOfflineSanitaire(INITIAL_CODE, payload);
        if (queued) {
          $('passForm').classList.add('hidden');
          $('veilleCard').classList.add('hidden');
          $('successView').classList.remove('hidden');
          $('succTitle').textContent = '📶 Passage enregistré hors connexion';
          $('succDesc').textContent =
            'Pas de réseau détecté : votre saisie pour ' + INITIAL_CODE +
            ' est sauvegardée sur votre téléphone et partira automatiquement dès le retour de la 4G/Wi-Fi.';
          gfRenderOfflineBanner();
        } else {
          showErr('Erreur réseau lors de l’envoi. Réessayez.');
          btn.disabled = false;
          btn.textContent = '✅ Valider mon passage';
        }
      }
    });

    // ========================================================================
    // VUE MA TOURNÉE (/sanitaire) — Épurée : zéro saison / sens affichés à l'agent
    // ========================================================================
    function renderTourView() {
      const ov = state.overview;
      if (!ov) return;
      const saison = ov.activeSeason || 'Hiver';
      const creneau = state.creneauFilter || 'all';
      const dirsBySec = ov.todayDirectionsBySector || {};
      const orderModeBySec = ov.orderModeBySector || {};

      const doneMap = new Map();
      for (const p of ov.todayPassages || []) {
        const arr = doneMap.get(p.code) || [];
        arr.push(p);
        doneMap.set(p.code, arr);
      }
      const openByCode = ov.openAnomaliesByCode || {};

      // Afficher la barre discrète Matin / Après-midi uniquement si les secteurs cochés ont aussi des sites Après-midi
      const hasAfternoonInSelection = (ov.sites || []).some(
        (s) =>
          state.selectedSectors.has(s.secteur) &&
          s.statut === 'Actif' &&
          String(s.creneau || '').toLowerCase().includes('apr')
      );
      if ($('creneauPillRow')) {
        $('creneauPillRow').classList.toggle('hidden', !hasAfternoonInSelection);
      }

      // Mettre à jour les compteurs sur chaque pilule secteur (ex: Pornichet 2/2)
      document.querySelectorAll('#sectorChips .chip').forEach((btn) => {
        const sec = btn.dataset.sec;
        const secSitesAll = (ov.sites || []).filter(
          (s) =>
            s.secteur === sec &&
            s.statut === 'Actif' &&
            (saison === 'Été' ? s.saison !== 'Hiver uniquement' : s.saison !== 'Été uniquement') &&
            (!state.onlyScheduledToday || s.scheduledToday !== false) &&
            matchesCreneauClient(s.creneau, creneau)
        );
        const secDone = secSitesAll.filter((s) => (doneMap.get(s.code) || []).length > 0).length;
        btn.textContent = sec + ' (' + secDone + '/' + secSitesAll.length + ')';
      });

      let filtered = ov.sites.filter((s) => state.selectedSectors.has(s.secteur));
      filtered = filtered.filter((s) =>
        saison === 'Été' ? s.saison !== 'Hiver uniquement' : s.saison !== 'Été uniquement'
      );
      if (state.onlyScheduledToday) {
        filtered = filtered.filter((s) => s.scheduledToday !== false);
      }
      filtered = filtered.filter((s) => matchesCreneauClient(s.creneau, creneau));

      // Appliquer silencieusement le mode (libre vs guidé + sens/départ du jour défini par Émilie)
      const startMap = ov.todayStartCodesBySector || {};
      const bySec = new Map();
      for (const s of filtered) {
        const arr = bySec.get(s.secteur) || [];
        arr.push(s);
        bySec.set(s.secteur, arr);
      }
      const ordered = [];
      for (const [sec, list] of bySec.entries()) {
        const secMode = orderModeBySec[sec] || 'ordered';
        let arr = [...list].sort((a, b) => a.ordre - b.ordre || a.code.localeCompare(b.code));
        if (secMode !== 'free') {
          if (dirsBySec[sec] === 'inverse') arr = arr.reverse();
          const stCode = (startMap[sec] || '').toUpperCase();
          if (stCode) {
            const idx = arr.findIndex((x) => x.code === stCode);
            if (idx > 0) arr = [...arr.slice(idx), ...arr.slice(0, idx)];
          }
        }
        ordered.push(...arr);
      }
      filtered = ordered;

      const active = filtered.filter((s) => s.statut === 'Actif');
      const doneActive = active.filter((s) => (doneMap.get(s.code) || []).length > 0);
      const missingActive = active.filter((s) => (doneMap.get(s.code) || []).length === 0);
      const nextTodoSite =
        active.find((s) => (doneMap.get(s.code) || []).length < Math.max(1, s.passagesJour || 1)) || null;
      const pct = active.length > 0 ? Math.round((doneActive.length / active.length) * 100) : 0;

      // Mise à jour de la carte Démarrage de tournée
      const isoToday = (ov.today && ov.today.isoDate) || '';
      const savedStart = isoToday ? getSavedTourStartTime(isoToday) : '';
      if ($('tourStartKicker')) {
        $('tourStartKicker').textContent =
          '🚀 Démarrage tournée · ' + ((ov.today && ov.today.dayLabel) || 'Aujourd’hui');
      }
      if ($('tourStartTimeBadge')) {
        $('tourStartTimeBadge').textContent = savedStart
          ? '⏱️ Départ ' + savedStart
          : doneActive.length > 0
            ? 'En cours'
            : 'Prêt au départ';
      }
      const selSecNames = Array.from(state.selectedSectors);
      const allSelectedFree =
        selSecNames.length > 0 && selSecNames.every((sec) => (orderModeBySec[sec] || 'ordered') === 'free');
      if ($('tourStartTitle')) {
        $('tourStartTitle').textContent =
          active.length +
          ' sanitaire' +
          (active.length > 1 ? 's' : '') +
          ' à faire' +
          (creneau && creneau !== 'all' ? ' (' + creneau + ')' : '');
      }
      if ($('tourBriefLine')) {
        $('tourBriefLine').textContent =
          (selSecNames.length > 0 ? selSecNames.join(' · ') : 'Aucun secteur') +
          ' · ' +
          doneActive.length +
          ' fait' +
          (doneActive.length > 1 ? 's' : '') +
          ', ' +
          missingActive.length +
          ' restant' +
          (missingActive.length > 1 ? 's' : '');
      }

      // Alerte automatique Jour de marché si un secteur sélectionné a marché aujourd'hui
      const mMap = ov.todayMarketBySector || {};
      const activeMarkets = selSecNames
        .filter((sec) => mMap[sec] && mMap[sec].isMarketDay)
        .map((sec) => ({ sec, note: mMap[sec].note || '' }));
      if ($('tourMarketBox')) {
        if (activeMarkets.length > 0) {
          $('tourMarketBox').innerHTML =
            '🛍️ <strong>Jour de marché aujourd’hui !</strong><br/>' +
            activeMarkets
              .map((m) => '• <strong>' + esc(m.sec) + '</strong>' + (m.note ? ' : ' + esc(m.note) : ''))
              .join('<br/>');
          $('tourMarketBox').classList.remove('hidden');
        } else {
          $('tourMarketBox').classList.add('hidden');
        }
      }

      // Consignes générales démarrage + bouton formation + Top 6
      if ($('tourGeneralBox')) {
        if (ov.generalInstructions) {
          $('tourGeneralBox').innerHTML = '<strong>📌 Consignes de tournée :</strong><br/>' + esc(ov.generalInstructions);
          $('tourGeneralBox').classList.remove('hidden');
        } else {
          $('tourGeneralBox').classList.add('hidden');
        }
      }
      if ($('tourTrainingLink')) {
        if (ov.trainingUrl) {
          $('tourTrainingLink').href = ov.trainingUrl;
          $('tourTrainingLink').textContent = ov.trainingLabel || '🎓 Accès formation & mémo qualité';
          $('tourTrainingLink').classList.remove('hidden');
        } else {
          $('tourTrainingLink').classList.add('hidden');
        }
      }
      if ($('tourTop6List')) {
        const firstSec = selSecNames[0];
        const secTop6 =
          (firstSec && ov.tourConfig && ov.tourConfig.sectorTop6 && ov.tourConfig.sectorTop6[firstSec]) ||
          ov.top6 ||
          [];
        $('tourTop6List').innerHTML = secTop6.map((t) => '<li>' + esc(t) + '</li>').join('');
      }

      // Bouton CTA "C'est parti !" (adapté Parcours libre vs Parcours guidé)
      const startBtn = $('btnStartNextSite');
      if (startBtn) {
        if (nextTodoSite && allSelectedFree) {
          startBtn.classList.remove('done-state');
          startBtn.href = '#tourSitesList';
          startBtn.textContent = '🚀 C’est parti ! Choisir un sanitaire (' + missingActive.length + ' restant' + (missingActive.length > 1 ? 's' : '') + ')';
          startBtn.onclick = () => {
            if (isoToday) recordTourStartTimeIfNeeded(isoToday, ov.today && ov.today.hhmm);
          };
        } else if (nextTodoSite) {
          startBtn.classList.remove('done-state');
          startBtn.href = '/sanitaire/' + encodeURIComponent(nextTodoSite.code);
          const prefix = doneActive.length === 0 ? '🚀 C’est parti ! 1er sanitaire : ' : '➡️ Prochain sanitaire : ';
          startBtn.textContent = prefix + nextTodoSite.name;
          startBtn.onclick = () => {
            if (isoToday) recordTourStartTimeIfNeeded(isoToday, ov.today && ov.today.hhmm);
          };
        } else if (active.length > 0) {
          startBtn.classList.add('done-state');
          startBtn.href = '#btnSendTourReport';
          startBtn.textContent = '🎉 Tournée complète ! Envoyer le rapport ci-dessous';
          startBtn.onclick = null;
        } else {
          startBtn.classList.add('done-state');
          startBtn.href = '#sectorChips';
          startBtn.textContent = 'Sélectionnez au moins un secteur';
          startBtn.onclick = null;
        }
      }

      $('tourProgLabel').textContent = doneActive.length + ' / ' + active.length + ' sanitaires faits aujourd’hui';
      $('tourProgPct').textContent = pct + '%';
      $('tourProgFill').style.width = pct + '%';

      const todoCount = active.filter((s) => (doneMap.get(s.code) || []).length < Math.max(1, s.passagesJour || 1)).length;
      if ($('btnFilterAll')) $('btnFilterAll').textContent = 'Tous (' + filtered.length + ')';
      if ($('btnFilterTodo')) $('btnFilterTodo').textContent = 'À faire (' + todoCount + ')';

      const visibleList =
        state.tourListFilter === 'todo'
          ? filtered.filter((s) => s.statut === 'Actif' && (doneMap.get(s.code) || []).length < Math.max(1, s.passagesJour || 1))
          : filtered;

      $('tourSitesList').innerHTML = visibleList.length === 0
        ? '<div class="card" style="text-align:center;color:#047857;font-weight:800;font-size:13.5px;">🎉 Tous les passages prévus sont terminés !</div>'
        : visibleList
        .map((s) => {
          const passes = doneMap.get(s.code) || [];
          const reqPasses = Math.max(1, s.passagesJour || 1);
          const isFullyDone = passes.length >= reqPasses;
          const isPartial = passes.length > 0 && passes.length < reqPasses;
          const isPaused = s.statut !== 'Actif';
          const openCnt = openByCode[s.code] || 0;
          const secIsFree = (orderModeBySec[s.secteur] || 'ordered') === 'free';
          const isStartToday = !secIsFree && (startMap[s.secteur] || '').toUpperCase() === s.code;
          const cls = isPaused
            ? 'site-list-item paused'
            : isFullyDone
              ? 'site-list-item done'
              : isPartial
                ? 'site-list-item partial'
                : 'site-list-item';
          return (
            '<a class="' + cls + '" href="/sanitaire/' + encodeURIComponent(s.code) + '">' +
              '<div>' +
                '<div style="font-size:14px;font-weight:800;color:#0B2D48;word-break:break-word;">' +
                  (isPaused ? '🚧 ' : isFullyDone ? '✅ ' : isPartial ? '⏳ ' : '⬜ ') + esc(s.name) +
                  (isStartToday ? ' <span class="badge b-green" style="font-size:10px;padding:2px 6px;">🏁 Départ</span>' : '') +
                '</div>' +
                '<div style="font-size:11.5px;color:#64748B;margin-top:2px;">' +
                  esc(s.secteur) + ' · ' + esc(s.code) + ' · ' + esc(s.passagesJourLabel) + '/j' +
                  (s.consigne ? ' · 📌 ' + esc(s.consigne) : '') +
                '</div>' +
                (openCnt > 0
                  ? '<div style="margin-top:4px;"><span class="badge b-orange">⚠️ ' + openCnt + ' suivi(s) ouvert(s)</span></div>'
                  : '') +
              '</div>' +
              '<div style="text-align:right;flex-shrink:0;">' +
                (isPaused
                  ? '<span class="badge b-orange">' + esc(s.statut) + '</span>'
                  : isFullyDone
                    ? '<span class="badge b-green">✓ ' + passes.length + '/' + reqPasses + ' (' + esc(passes[passes.length - 1].heure) + ')</span>'
                    : isPartial
                      ? '<span class="badge b-orange">⏳ ' + passes.length + '/' + reqPasses + ' (' + esc(passes[passes.length - 1].heure) + ')</span>'
                      : '<span class="badge b-blue">À faire</span>') +
              '</div>' +
            '</a>'
          );
        })
        .join('');

      const selSecArr = Array.from(state.selectedSectors);
      const reportBtn = $('btnSendTourReport');
      if (reportBtn) {
        const crSuffix = creneau && creneau !== 'all' ? ' (' + creneau + ')' : '';
        reportBtn.textContent =
          selSecArr.length === 1
            ? '📧 Clôturer & Envoyer rapport ' + selSecArr[0] + crSuffix
            : '📧 Clôturer & Envoyer rapports (' + selSecArr.length + ' secteurs' + crSuffix + ')';
      }

      if (missingActive.length === 0 && active.length > 0) {
        $('missingSummaryBox').className = 'callout c-green';
        $('missingSummaryBox').innerHTML = '✅ <strong>Aucun oubli !</strong> Tous les sanitaires sélectionnés ont été contrôlés.';
      } else if (missingActive.length > 0) {
        $('missingSummaryBox').className = 'callout c-amber';
        $('missingSummaryBox').innerHTML =
          '⚠️ <strong>' + missingActive.length + ' sanitaire' + (missingActive.length > 1 ? 's' : '') + ' restant' + (missingActive.length > 1 ? 's' : '') + ' :</strong> ' +
          missingActive.map((m) => esc(m.name)).join(', ');
      } else {
        $('missingSummaryBox').innerHTML = 'Sélectionnez au moins un secteur ci-dessus.';
      }
      if (state.lang && state.lang !== 'fr') {
        void translateDynamicElements(state.lang);
      }
    }

    async function loadTour() {
      try {
        const resp = await fetch('/api/sanitaire/overview');
        const data = await resp.json();
        $('loadingBox').classList.add('hidden');
        if (!data.ok) {
          $('loadingBox').classList.remove('hidden');
          $('loadingBox').textContent = data.error || 'Erreur';
          return;
        }
        state.overview = data;
        $('topSub').textContent = (data.today.dayLabel ? data.today.dayLabel + ' · ' : '') + data.today.displayDate + ' · ' + data.today.hhmm;
        const sectors = Array.from(new Set((data.sites || []).map((s) => s.secteur)));

        // Focus automatique sur le secteur passé en URL (?secteur=Pornichet) ou mémorisé
        const urlSec = new URLSearchParams(window.location.search).get('secteur');
        let initialSectors = [];
        if (urlSec && sectors.includes(urlSec)) {
          initialSectors = [urlSec];
          try { localStorage.setItem('gf_sanitaire_sectors', JSON.stringify(initialSectors)); } catch {}
        } else {
          try {
            const saved = JSON.parse(localStorage.getItem('gf_sanitaire_sectors') || '[]');
            if (Array.isArray(saved)) {
              initialSectors = saved.filter((s) => sectors.includes(s));
            }
          } catch {}
        }
        if (initialSectors.length === 0) initialSectors = sectors;
        initialSectors.forEach((s) => state.selectedSectors.add(s));
        state.activeSeason = data.activeSeason || 'Hiver';

        if ($('tourTop6Toggle') && $('tourTop6Panel')) {
          $('tourTop6Toggle').addEventListener('click', () => {
            const open = $('tourTop6Panel').classList.contains('hidden');
            $('tourTop6Panel').classList.toggle('hidden', !open);
            $('tourTop6Toggle').textContent = open ? '⭐ Priorités client (Top 6) ▴' : '⭐ Priorités client (Top 6) ▾';
          });
        }

        document.querySelectorAll('#creneauPillRow [data-creneau]').forEach((btn) => {
          btn.addEventListener('click', () => {
            state.creneauFilter = btn.dataset.creneau || 'all';
            document.querySelectorAll('#creneauPillRow [data-creneau]').forEach((b) => {
              b.classList.toggle('active', b.dataset.creneau === state.creneauFilter);
            });
            renderTourView();
          });
        });

        $('btnFilterAll').addEventListener('click', () => {
          state.tourListFilter = 'all';
          $('btnFilterAll').classList.add('active');
          $('btnFilterTodo').classList.remove('active');
          renderTourView();
        });
        $('btnFilterTodo').addEventListener('click', () => {
          state.tourListFilter = 'todo';
          $('btnFilterTodo').classList.add('active');
          $('btnFilterAll').classList.remove('active');
          renderTourView();
        });

        const dayBtn = $('btnToggleDayFilter');
        const refreshDayBtn = () => {
          dayBtn.textContent = state.onlyScheduledToday
            ? '📅 Prévus ' + (data.today.dayLabel || 'aujourd’hui')
            : '🗓️ Toute la semaine';
          dayBtn.classList.toggle('active', state.onlyScheduledToday);
        };
        refreshDayBtn();
        dayBtn.addEventListener('click', () => {
          state.onlyScheduledToday = !state.onlyScheduledToday;
          refreshDayBtn();
          renderTourView();
        });
        $('sectorChips').innerHTML = sectors
          .map((sec) => '<button type="button" class="chip' + (state.selectedSectors.has(sec) ? ' active' : '') + '" data-sec="' + esc(sec) + '">' + esc(sec) + '</button>')
          .join('');
        document.querySelectorAll('#sectorChips .chip').forEach((btn) => {
          btn.addEventListener('click', () => {
            const sec = btn.dataset.sec;
            if (state.selectedSectors.has(sec)) {
              if (state.selectedSectors.size > 1) {
                state.selectedSectors.delete(sec);
                btn.classList.remove('active');
              }
            } else {
              state.selectedSectors.add(sec);
              btn.classList.add('active');
            }
            try { localStorage.setItem('gf_sanitaire_sectors', JSON.stringify(Array.from(state.selectedSectors))); } catch {}
            renderTourView();
          });
        });

        $('btnSendTourReport').addEventListener('click', async () => {
          const b = $('btnSendTourReport');
          b.disabled = true;
          b.textContent = '⏳ Envoi des rapports clients...';
          try {
            let sal = 'Équipe terrain';
            try { sal = localStorage.getItem('gf_sanitaire_salarie') || sal; } catch {}
            const selCreneau = state.creneauFilter || 'all';
            const isoToday = (state.overview && state.overview.today && state.overview.today.isoDate) || '';
            const r = await fetch('/api/sanitaire/tour/report', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                secteurs: Array.from(state.selectedSectors),
                saison: (state.overview && state.overview.activeSeason) || 'Hiver',
                creneau: selCreneau === 'all' ? '' : selCreneau,
                tourStartTime: isoToday ? getSavedTourStartTime(isoToday) : '',
                salarie: sal,
              }),
            });
            const j = await r.json();
            const fb = $('tourReportFeedback');
            fb.classList.remove('hidden');
            if (j.ok && j.sentReports && j.sentReports.length > 0) {
              fb.className = 'callout c-blue';
              fb.innerHTML = '✅ <strong>' + j.sentReports.length + ' rapport(s) envoyé(s) :</strong><br/>' +
                j.sentReports.map((x) => '• ' + esc(x.secteur) + (x.creneau ? ' (' + esc(x.creneau) + ')' : '') + ' ➔ ' + esc(x.toEmail) + ' (' + x.done + '/' + x.total + ')').join('<br/>');
            } else {
              fb.className = 'callout c-amber';
              fb.textContent = j.error || 'Aucun rapport envoyé (vérifiez la sélection).';
            }
          } catch {
            $('tourReportFeedback').className = 'callout c-red';
            $('tourReportFeedback').classList.remove('hidden');
            $('tourReportFeedback').textContent = 'Erreur réseau lors de l’envoi.';
          }
          b.disabled = false;
          renderTourView();
        });

        renderTourView();
        $('tourView').classList.remove('hidden');
      } catch {
        $('loadingBox').textContent = 'Impossible de charger la tournée.';
      }
    }

    // ========================================================================
    // MODE HORS-LIGNE LÉGER (file localStorage + envoi auto au retour réseau)
    // ========================================================================
    const OFFLINE_QUEUE_KEY = 'gf_sanitaire_offline_queue_v1';
    function gfReadOfflineQueue() {
      try {
        const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
        const arr = raw ? JSON.parse(raw) : [];
        return Array.isArray(arr) ? arr : [];
      } catch { return []; }
    }
    function gfWriteOfflineQueue(list) {
      try {
        localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(list));
        return true;
      } catch { return false; }
    }
    function gfEnqueueOfflineSanitaire(code, payloadObj) {
      const q = gfReadOfflineQueue();
      const entry = { id: Date.now() + '_' + Math.random().toString(36).slice(2, 7), code, payload: payloadObj, savedAt: new Date().toISOString() };
      q.push(entry);
      if (gfWriteOfflineQueue(q)) return true;
      // Si photo trop lourde pour le quota localStorage, sauvegarder sans la photo pour ne jamais perdre le pointage
      entry.payload = Object.assign({}, payloadObj, { photoBase64: '' });
      return gfWriteOfflineQueue(q);
    }
    function gfRenderOfflineBanner(statusMsg) {
      const q = gfReadOfflineQueue();
      let bar = document.getElementById('gfOfflineBar');
      if (q.length === 0 && !statusMsg) {
        if (bar) bar.remove();
        return;
      }
      if (!bar) {
        bar = document.createElement('div');
        bar.id = 'gfOfflineBar';
        bar.style.cssText = 'position:sticky;top:0;z-index:900;margin:0 0 10px 0;padding:10px 14px;border-radius:12px;font-size:12.5px;font-weight:700;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;box-shadow:0 4px 14px rgba(15,23,42,0.12);';
        document.body.insertBefore(bar, document.body.firstChild);
      }
      if (statusMsg) {
        bar.style.background = '#ECFDF5';
        bar.style.border = '1.5px solid #A7F3D0';
        bar.style.color = '#065F46';
        bar.innerHTML = '<span>✅ ' + esc(statusMsg) + '</span>';
        setTimeout(() => { if (gfReadOfflineQueue().length === 0) gfRenderOfflineBanner(); }, 4500);
        return;
      }
      bar.style.background = '#FFFBEB';
      bar.style.border = '1.5px solid #FDE68A';
      bar.style.color = '#92400E';
      bar.innerHTML =
        '<span>📶 ' + q.length + ' passage(s) en attente de réseau</span>' +
        '<button type="button" id="gfSyncOfflineBtn" style="padding:5px 10px;border-radius:8px;border:none;background:#D97706;color:#fff;font-size:11.5px;font-weight:800;cursor:pointer;">Envoyer maintenant</button>';
      const syncBtn = document.getElementById('gfSyncOfflineBtn');
      if (syncBtn) syncBtn.onclick = () => gfFlushOfflineSanitaireQueue();
    }
    let gfFlushingOffline = false;
    async function gfFlushOfflineSanitaireQueue() {
      if (gfFlushingOffline || !navigator.onLine) { gfRenderOfflineBanner(); return; }
      const q = gfReadOfflineQueue();
      if (q.length === 0) { gfRenderOfflineBanner(); return; }
      gfFlushingOffline = true;
      const remaining = [];
      let synced = 0;
      for (const item of q) {
        try {
          const r = await fetch('/api/sanitaire/site/' + encodeURIComponent(item.code) + '/submit', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(item.payload),
          });
          const j = await r.json().catch(() => ({}));
          if (r.ok && j.ok) { synced++; }
          else if (r.status >= 400 && r.status < 500) { /* donnée invalide : ne pas boucler */ }
          else { remaining.push(item); }
        } catch {
          remaining.push(item);
        }
      }
      gfWriteOfflineQueue(remaining);
      gfFlushingOffline = false;
      if (synced > 0 && remaining.length === 0) {
        gfRenderOfflineBanner(synced + ' passage(s) hors-ligne synchronisé(s) vers Monday !');
      } else {
        gfRenderOfflineBanner();
      }
    }
    window.addEventListener('online', () => { void gfFlushOfflineSanitaireQueue(); });
    void gfFlushOfflineSanitaireQueue();

    initLanguageSwitcher();
    if (INITIAL_CODE) loadSite(INITIAL_CODE);
    else loadTour();
  </script>
</body>
</html>`;
}

sanitairePublicRouter.get('/sanitaire', (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(200).send(renderSanitaireHtml(''));
});

sanitairePublicRouter.get('/sanitaire/:code', (req: Request, res: Response) => {
  const code = String(req.params.code || '').trim();
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(200).send(renderSanitaireHtml(code));
});
