import { bridgeFetch } from './bridgeFetch';

export const BREVO_BRIDGE_URL = 'https://d9981-service-29717078-ec134457.eu.monday.app';
export const BREVO_BOARD_ID = '5107444289';

// =========================================================================
// SCORING DE CHALEUR PARAMÉTRABLE (PROSPECTS CHAUDS / TIÈDES / FROIDS)
// =========================================================================
export type LeadHeatLevel = 'hot' | 'warm' | 'cold' | 'stopped';

export interface HeatCriteria {
  hotMinClicks: number; // ex: >= 2 clics => Très chaud
  hotRecentHours: number; // ex: 1 clic dans les dernières 48h => Très chaud
  warmOnOpen: boolean; // Ouvert sans clic => Tiède
}

const HEAT_CRITERIA_KEY = 'facility_brevo_heat_criteria_v1';

export const DEFAULT_HEAT_CRITERIA: HeatCriteria = {
  hotMinClicks: 2,
  hotRecentHours: 48,
  warmOnOpen: true,
};

export function loadHeatCriteria(): HeatCriteria {
  try {
    const raw = localStorage.getItem(HEAT_CRITERIA_KEY);
    if (!raw) return DEFAULT_HEAT_CRITERIA;
    const p = JSON.parse(raw);
    return {
      hotMinClicks: Math.max(1, Number(p?.hotMinClicks) || DEFAULT_HEAT_CRITERIA.hotMinClicks),
      hotRecentHours: Math.max(1, Number(p?.hotRecentHours) || DEFAULT_HEAT_CRITERIA.hotRecentHours),
      warmOnOpen: typeof p?.warmOnOpen === 'boolean' ? p.warmOnOpen : DEFAULT_HEAT_CRITERIA.warmOnOpen,
    };
  } catch {
    return DEFAULT_HEAT_CRITERIA;
  }
}

export function saveHeatCriteria(criteria: HeatCriteria): void {
  try {
    localStorage.setItem(HEAT_CRITERIA_KEY, JSON.stringify(criteria));
  } catch {
    // ignore
  }
}

export function parseMondayDateTime(raw: string): Date | null {
  if (!raw) return null;
  const clean = raw.trim().replace(' ', 'T');
  const d = new Date(clean);
  if (!Number.isNaN(d.getTime())) return d;
  return null;
}

export function formatInteractionFr(raw: string): string {
  const d = parseMondayDateTime(raw);
  if (!d) return raw || '—';
  return d.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function computeLeadHeat(
  row: BrevoContactRow,
  criteria: HeatCriteria
): { level: LeadHeatLevel; label: string; reason: string } {
  const st = normTitle(row.statutTracking);
  if (row.optOut || st === 'desinscrit' || st === 'mail invalide') {
    return {
      level: 'stopped',
      label: st === 'mail invalide' ? 'Mail invalide' : 'Désinscrit',
      reason: st === 'mail invalide' ? 'Adresse e-mail invalide' : 'Contact désinscrit',
    };
  }

  const clicks = row.nbClics || 0;
  const hasClicked = st === 'clique' || clicks > 0;
  const lastDate = parseMondayDateTime(row.dateDerniereInteraction);
  const hoursSince = lastDate ? (Date.now() - lastDate.getTime()) / 3_600_000 : null;

  if (hasClicked) {
    if (clicks >= criteria.hotMinClicks) {
      return {
        level: 'hot',
        label: 'Très chaud',
        reason: `${clicks} clic${clicks > 1 ? 's' : ''} (≥ ${criteria.hotMinClicks})`,
      };
    }
    if (hoursSince !== null && hoursSince <= criteria.hotRecentHours) {
      return {
        level: 'hot',
        label: 'Très chaud',
        reason: `Clic récent (< ${criteria.hotRecentHours}h)`,
      };
    }
    return {
      level: 'warm',
      label: 'Intéressé',
      reason: `${clicks || 1} clic`,
    };
  }

  if (st === 'ouvert' && criteria.warmOnOpen) {
    return {
      level: 'warm',
      label: 'Tiède',
      reason: 'Mail ouvert',
    };
  }

  return {
    level: 'cold',
    label: normTitle(row.statutEnvoi) === 'envoye' ? 'En attente' : 'À contacter',
    reason: normTitle(row.statutEnvoi) === 'envoye' ? 'Aucune interaction' : 'Pas encore envoyé',
  };
}

// =========================================================================
// SÉQUENCES 100 % PERSONNALISABLES (DÉLAIS, UNITÉS, CONDITIONS & TEMPLATES)
// =========================================================================
export type SequenceDelayUnit = 'days' | 'weeks' | 'months';
export type SequenceSendCondition = 'always' | 'if_not_clicked' | 'if_not_opened' | 'if_clicked';

export interface BrevoSequenceStep {
  id: string;
  delayValue: number; // libre : 0, 5, 10, 20, 40...
  delayUnit: SequenceDelayUnit;
  condition: SequenceSendCondition;
  templateId: number | null;
  note: string;
}

export interface BrevoSequenceRule {
  id: string;
  name: string;
  target: string; // ex: "Tertiaire", "Industrie", "Prospects"
  active: boolean;
  steps: BrevoSequenceStep[];
}

export function stepDelayInDays(step: BrevoSequenceStep): number {
  const v = Math.max(0, Number(step.delayValue) || 0);
  if (step.delayUnit === 'weeks') return v * 7;
  if (step.delayUnit === 'months') return v * 30;
  return v;
}

const SEQUENCES_STORAGE_KEY = 'facility_brevo_sequences_v2';

export const DEFAULT_BREVO_SEQUENCES: BrevoSequenceRule[] = [
  {
    id: 'seq_prospection',
    name: 'Prospection Commerciale',
    target: 'Prospects',
    active: true,
    steps: [
      {
        id: 'p1',
        delayValue: 0,
        delayUnit: 'days',
        condition: 'always',
        templateId: 9,
        note: 'Premier contact & présentation',
      },
      {
        id: 'p2',
        delayValue: 10,
        delayUnit: 'days',
        condition: 'if_not_clicked',
        templateId: null,
        note: 'Relance douce si aucun clic',
      },
    ],
  },
  {
    id: 'seq_nouvel_interlocuteur',
    name: 'Parcours Nouvel Interlocuteur',
    target: 'Clients actifs',
    active: true,
    steps: [
      {
        id: 'c1',
        delayValue: 0,
        delayUnit: 'days',
        condition: 'always',
        templateId: null,
        note: 'Mail de bienvenue & contacts utiles',
      },
      {
        id: 'c2',
        delayValue: 3,
        delayUnit: 'weeks',
        condition: 'always',
        templateId: null,
        note: 'Point qualité & satisfaction',
      },
    ],
  },
];

export function loadBrevoSequences(): BrevoSequenceRule[] {
  try {
    const raw = localStorage.getItem(SEQUENCES_STORAGE_KEY);
    if (!raw) return DEFAULT_BREVO_SEQUENCES;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_BREVO_SEQUENCES;
    return parsed;
  } catch {
    return DEFAULT_BREVO_SEQUENCES;
  }
}

export function saveBrevoSequences(sequences: BrevoSequenceRule[]): void {
  try {
    localStorage.setItem(SEQUENCES_STORAGE_KEY, JSON.stringify(sequences));
  } catch {
    // ignore
  }
}

export interface BrevoContactEventItem {
  date: string;
  event: string;
  subject: string;
  tag: string;
  link: string;
}

export interface BrevoContactInsight {
  email: string;
  openCount: number;
  clickCount: number;
  tags: string[];
  history: BrevoContactEventItem[];
}

export interface BrevoInsightsResult {
  ok: boolean;
  tags: string[];
  lists: Array<{ id: number; name: string; totalSubscribers: number }>;
  byEmail: Record<string, BrevoContactInsight>;
  error?: string;
}

export async function fetchBrevoInsights(): Promise<BrevoInsightsResult> {
  try {
    const res = await bridgeFetch(`${BREVO_BRIDGE_URL}/api/brevo/insights`, {
      method: 'GET',
      headers: { accept: 'application/json' },
    });
    if (!res.ok) {
      return { ok: false, tags: [], lists: [], byEmail: {}, error: `HTTP ${res.status}` };
    }
    const data = await res.json();
    return {
      ok: Boolean(data?.ok),
      tags: Array.isArray(data?.tags) ? data.tags : [],
      lists: Array.isArray(data?.lists) ? data.lists : [],
      byEmail: data?.byEmail && typeof data.byEmail === 'object' ? data.byEmail : {},
    };
  } catch (err: any) {
    return { ok: false, tags: [], lists: [], byEmail: {}, error: err?.message || 'Réseau indisponible' };
  }
}

export function isHotByOpensOrClicks(row: BrevoContactRow, insight?: BrevoContactInsight | null): boolean {
  const opens = insight?.openCount || 0;
  const clicks = Math.max(row.nbClics || 0, insight?.clickCount || 0);
  return opens >= 2 || clicks >= 2;
}

// =========================================================================
// MODÈLES NUMÉROTÉS PERSONNALISABLES (WHATSAPP & BREVO : #1 BIENVENUE, #2...)
// =========================================================================
export type PresetChannel = 'whatsapp' | 'brevo';

export interface CampaignMessagePreset {
  id: string;
  numero: number;
  title: string;
  channel: PresetChannel;
  brevoTemplateId: number | null;
  text: string;
}

const PRESETS_STORAGE_KEY = 'facility_brevo_wa_presets_v1';

export const DEFAULT_CAMPAIGN_PRESETS: CampaignMessagePreset[] = [
  {
    id: 'preset-1',
    numero: 1,
    title: 'Bienvenue',
    channel: 'whatsapp',
    brevoTemplateId: null,
    text: 'Bonjour {{prenom}}, bienvenue chez Groupe Facility ! Toute notre équipe reste à votre écoute pour la mise en route de votre prestation.',
  },
  {
    id: 'preset-2',
    numero: 2,
    title: 'Présentation & Devis',
    channel: 'brevo',
    brevoTemplateId: 9,
    text: 'Premier email de présentation Groupe Facility via template Brevo.',
  },
  {
    id: 'preset-3',
    numero: 3,
    title: 'Relance douce WhatsApp',
    channel: 'whatsapp',
    brevoTemplateId: null,
    text: 'Bonjour {{prenom}}, je me permets de revenir vers vous suite à notre dernier échange. Souhaitez-vous que l’on fasse un point rapide cette semaine ?',
  },
];

export function loadCampaignPresets(): CampaignMessagePreset[] {
  try {
    const raw = localStorage.getItem(PRESETS_STORAGE_KEY);
    if (!raw) return DEFAULT_CAMPAIGN_PRESETS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_CAMPAIGN_PRESETS;
    return parsed.sort((a: CampaignMessagePreset, b: CampaignMessagePreset) => a.numero - b.numero);
  } catch {
    return DEFAULT_CAMPAIGN_PRESETS;
  }
}

export function saveCampaignPresets(presets: CampaignMessagePreset[]): void {
  try {
    const sorted = [...presets].sort((a, b) => a.numero - b.numero);
    localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(sorted));
  } catch {
    // ignore
  }
}

export async function loadRemoteCampaignPresets(monday: any): Promise<CampaignMessagePreset[] | null> {
  try {
    if (monday?.storage?.instance?.getItem) {
      const res: any = await monday.storage.instance.getItem(PRESETS_STORAGE_KEY);
      const val = res?.data?.value;
      if (val) {
        const parsed = JSON.parse(val);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const sorted = [...parsed].sort((a: CampaignMessagePreset, b: CampaignMessagePreset) => a.numero - b.numero);
          saveCampaignPresets(sorted);
          return sorted;
        }
      }
    }
  } catch {
    // ignore
  }
  return null;
}

export async function saveRemoteCampaignPresets(monday: any, presets: CampaignMessagePreset[]): Promise<void> {
  const sorted = [...presets].sort((a, b) => a.numero - b.numero);
  saveCampaignPresets(sorted);
  try {
    if (monday?.storage?.instance?.setItem) {
      await monday.storage.instance.setItem(PRESETS_STORAGE_KEY, JSON.stringify(sorted));
    }
  } catch {
    // ignore
  }
}

export function renderPresetTextForContact(text: string, contact?: BrevoContactRow | null): string {
  const fullName = (contact?.interlocuteur || contact?.name || '').trim();
  const firstName = fullName.split(/\s+/)[0] || '';
  const company = (contact?.site || contact?.name || '').trim();
  let out = String(text || '');
  if (firstName) {
    out = out.replace(/\{\{\s*prenom\s*\}\}/gi, firstName);
  } else {
    out = out.replace(/\s*\{\{\s*prenom\s*\}\}/gi, '');
  }
  if (fullName) {
    out = out.replace(/\{\{\s*nom\s*\}\}/gi, fullName);
  } else {
    out = out.replace(/\s*\{\{\s*nom\s*\}\}/gi, '');
  }
  if (company) {
    out = out.replace(/\{\{\s*entreprise\s*\}\}/gi, company);
  } else {
    out = out.replace(/\s*\{\{\s*entreprise\s*\}\}/gi, '');
  }
  return out.replace(/\s+,/g, ',').replace(/\s{2,}/g, ' ').trim();
}

export function formatPhoneForWhatsApp(rawPhone: string): string {
  const trimmed = String(rawPhone || '').trim();
  if (!trimmed) return '';
  let clean = trimmed.replace(/[^\d+]/g, '');
  if (!clean) return '';
  if (clean.startsWith('+')) clean = clean.slice(1).replace(/\D/g, '');
  else if (clean.startsWith('00')) clean = clean.slice(2).replace(/\D/g, '');
  else clean = clean.replace(/\D/g, '');
  if (/^330[1-9]\d{8}$/.test(clean)) return `33${clean.slice(3)}`;
  if (/^0[1-9]\d{8}$/.test(clean)) return `33${clean.slice(1)}`;
  return clean;
}

export interface BrevoTemplateInfo {
  id: number;
  name: string;
  subject: string;
  tag?: string;
  tags?: string[];
  isActive: boolean;
  modifiedAt: string;
}

export interface BrevoAccountMeta {
  ok: boolean;
  creditsRemaining: number | null;
  planType: string;
  templates: BrevoTemplateInfo[];
  error?: string;
}

const BREVO_META_CACHE_KEY = 'facility_brevo_meta_cache_v1';
const BREVO_BOARD_CACHE_KEY = 'facility_brevo_board_cache_v1';

export function readCachedBrevoMeta(): BrevoAccountMeta | null {
  try {
    const raw = localStorage.getItem(BREVO_META_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.data && Array.isArray(parsed.data.templates)) {
      return parsed.data as BrevoAccountMeta;
    }
  } catch {
    // ignore
  }
  return null;
}

export function readCachedBrevoBoardDataset(boardId: string): BrevoBoardDataset | null {
  try {
    const raw = localStorage.getItem(`${BREVO_BOARD_CACHE_KEY}_${boardId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.data && Array.isArray(parsed.data.rows)) {
      return parsed.data as BrevoBoardDataset;
    }
  } catch {
    // ignore
  }
  return null;
}

export interface DomainDeliverabilityStatus {
  ok: boolean;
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
  error?: string;
}

export async function fetchBrevoDeliverability(
  forceRefresh = false
): Promise<DomainDeliverabilityStatus | null> {
  try {
    const url = forceRefresh
      ? `${BREVO_BRIDGE_URL}/api/brevo/deliverability?refresh=1`
      : `${BREVO_BRIDGE_URL}/api/brevo/deliverability`;
    const res = await bridgeFetch(url, {
      method: 'GET',
      headers: { accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.ok) return null;
    return data as DomainDeliverabilityStatus;
  } catch {
    return null;
  }
}

export interface CreateBrandedTemplatePayload {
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

export async function createBrandedBrevoTemplate(
  payload: CreateBrandedTemplatePayload
): Promise<{ id: number; name: string; tag: string }> {
  const res = await bridgeFetch(`${BREVO_BRIDGE_URL}/api/brevo/templates/create-branded`, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok || !data?.template?.id) {
    throw new Error(data?.error || `Erreur création template Brevo (HTTP ${res.status})`);
  }
  return {
    id: Number(data.template.id),
    name: String(data.template.name || payload.templateName),
    tag: String(data.template.tag || payload.tag || ''),
  };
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

const templatePreviewMemCache = new Map<number, { ts: number; data: BrevoTemplatePreview }>();
const TEMPLATE_PREVIEW_CLIENT_TTL_MS = 120_000;
let allPreviewsInflight: Promise<BrevoTemplatePreview[]> | null = null;

export function getCachedBrevoTemplatePreview(templateId: number): BrevoTemplatePreview | null {
  const id = Math.floor(Number(templateId));
  if (!Number.isFinite(id) || id <= 0) return null;
  const cached = templatePreviewMemCache.get(id);
  if (cached && Date.now() - cached.ts < TEMPLATE_PREVIEW_CLIENT_TTL_MS) {
    return cached.data;
  }
  return null;
}

export async function fetchAllBrevoTemplatePreviews(
  forceRefresh = false
): Promise<BrevoTemplatePreview[]> {
  if (!forceRefresh && allPreviewsInflight) {
    return allPreviewsInflight;
  }
  const run = (async (): Promise<BrevoTemplatePreview[]> => {
    const url = forceRefresh
      ? `${BREVO_BRIDGE_URL}/api/brevo/templates/previews?refresh=1`
      : `${BREVO_BRIDGE_URL}/api/brevo/templates/previews`;
    const res = await bridgeFetch(url, {
      method: 'GET',
      headers: { accept: 'application/json' },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok || !Array.isArray(data?.previews)) {
      return [];
    }
    const now = Date.now();
    const list = data.previews as BrevoTemplatePreview[];
    for (const p of list) {
      if (p && typeof p.id === 'number' && p.id > 0) {
        templatePreviewMemCache.set(p.id, { ts: now, data: p });
      }
    }
    return list;
  })();

  allPreviewsInflight = run;
  try {
    return await run;
  } finally {
    if (allPreviewsInflight === run) allPreviewsInflight = null;
  }
}

export async function fetchBrevoTemplatePreview(
  templateId: number,
  forceRefresh = false
): Promise<BrevoTemplatePreview> {
  const id = Math.floor(Number(templateId));
  if (!Number.isFinite(id) || id <= 0) {
    throw new Error('Identifiant de template Brevo invalide.');
  }
  const cached = templatePreviewMemCache.get(id);
  if (!forceRefresh && cached && Date.now() - cached.ts < TEMPLATE_PREVIEW_CLIENT_TTL_MS) {
    return cached.data;
  }
  const url = forceRefresh
    ? `${BREVO_BRIDGE_URL}/api/brevo/templates/${id}/preview?refresh=1`
    : `${BREVO_BRIDGE_URL}/api/brevo/templates/${id}/preview`;
  const res = await bridgeFetch(url, {
    method: 'GET',
    headers: { accept: 'application/json' },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok || !data?.preview) {
    throw new Error(data?.error || `Impossible de charger l'aperçu du template #${id} (HTTP ${res.status})`);
  }
  const preview = data.preview as BrevoTemplatePreview;
  templatePreviewMemCache.set(id, { ts: Date.now(), data: preview });
  return preview;
}

export async function fetchBrevoMeta(forceRefresh = false): Promise<BrevoAccountMeta> {
  try {
    const url = forceRefresh
      ? `${BREVO_BRIDGE_URL}/api/brevo/meta?refresh=1`
      : `${BREVO_BRIDGE_URL}/api/brevo/meta`;
    const res = await bridgeFetch(url, {
      method: 'GET',
      headers: { accept: 'application/json' },
    });
    if (!res.ok) {
      return {
        ok: false,
        creditsRemaining: null,
        planType: '',
        templates: [],
        error: `Pont Brevo HTTP ${res.status}`,
      };
    }
    const data = await res.json();
    const plans: Array<{ type?: string; creditsType?: string; credits?: number }> = data?.account?.plans || [];
    const sendPlan = plans.find((p) => p.creditsType === 'sendLimit') || plans[0];
    const result: BrevoAccountMeta = {
      ok: Boolean(data?.ok),
      creditsRemaining: typeof sendPlan?.credits === 'number' ? sendPlan.credits : null,
      planType: String(sendPlan?.type || ''),
      templates: Array.isArray(data?.templates) ? data.templates : [],
    };
    try {
      localStorage.setItem(BREVO_META_CACHE_KEY, JSON.stringify({ ts: Date.now(), data: result }));
    } catch {
      // ignore
    }
    return result;
  } catch (err: any) {
    const cached = readCachedBrevoMeta();
    if (cached) return cached;
    return {
      ok: false,
      creditsRemaining: null,
      planType: '',
      templates: [],
      error: err?.message || 'Serveur Monday Code indisponible',
    };
  }
}

export type BrevoLogicalCol =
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

const COLUMN_ALIASES: Record<BrevoLogicalCol, string[]> = {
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

function normTitle(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’]/g, ' ')
    .replace(/[^a-z0-9-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface BrevoBoardSchema {
  boardId: string;
  boardName: string;
  colIds: Partial<Record<BrevoLogicalCol, string>>;
  missingCols: string[];
}

export interface BrevoContactRow {
  id: string;
  name: string;
  groupTitle: string;
  email: string;
  interlocuteur: string;
  site: string;
  templateId: number | null;
  statutEnvoi: string;
  statutTracking: string;
  nbClics: number;
  dernierLienClique: string;
  dateEnvoi: string;
  dateDerniereInteraction: string;
  optOut: boolean;
  optOutLabel: string;
}

export interface BrevoBoardDataset {
  schema: BrevoBoardSchema;
  rows: BrevoContactRow[];
  syncTime: string;
}

function extractEmail(cv?: any): string {
  if (!cv) return '';
  if (cv.value) {
    try {
      const parsed = JSON.parse(cv.value);
      if (parsed?.email && String(parsed.email).includes('@')) {
        return String(parsed.email).trim();
      }
    } catch {
      // ignore
    }
  }
  const text = String(cv.text || '').trim();
  const match = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return match ? match[0].trim() : '';
}

function extractLink(cv?: any): string {
  if (!cv) return '';
  if (cv.value) {
    try {
      const parsed = JSON.parse(cv.value);
      if (parsed?.url) return String(parsed.url).trim();
    } catch {
      // ignore
    }
  }
  const txt = String(cv.text || '').trim();
  const m = txt.match(/https?:\/\/\S+/i);
  return m ? m[0] : txt;
}

const REQUIRED_LABELS: Array<{ key: BrevoLogicalCol; label: string }> = [
  { key: 'email', label: 'E-mail' },
  { key: 'templateId', label: 'ID Template' },
  { key: 'statutEnvoi', label: 'Statut Envoi' },
  { key: 'statutTracking', label: 'Statut Tracking' },
  { key: 'optOut', label: 'Opt-out' },
];

export async function fetchBrevoBoardDataset(monday: any, boardId: string): Promise<BrevoBoardDataset> {
  const query = `query ($boardId: [ID!]!) {
    boards(ids: $boardId) {
      id
      name
      columns {
        id
        title
        type
      }
      items_page(limit: 250) {
        items {
          id
          name
          group { id title }
          column_values {
            id
            type
            text
            value
          }
        }
      }
    }
  }`;

  const res: any = await monday.api(query, { variables: { boardId: [String(boardId)] } });
  const board = res?.data?.boards?.[0];
  if (!board) {
    throw new Error(`Tableau Monday #${boardId} introuvable ou inaccessible.`);
  }

  const byNormTitle = new Map<string, { id: string; title: string; type: string }>();
  for (const c of board.columns || []) {
    if (c?.id && c?.title) {
      byNormTitle.set(normTitle(c.title), { id: String(c.id), title: String(c.title), type: String(c.type || '') });
    }
  }

  const colIds: Partial<Record<BrevoLogicalCol, string>> = {};
  (Object.keys(COLUMN_ALIASES) as BrevoLogicalCol[]).forEach((key) => {
    for (const alias of COLUMN_ALIASES[key]) {
      const found = byNormTitle.get(alias);
      if (found) {
        colIds[key] = found.id;
        break;
      }
    }
  });

  const missingCols = REQUIRED_LABELS.filter((r) => !colIds[r.key]).map((r) => r.label);

  const rawItems: any[] = board.items_page?.items || [];
  const rows: BrevoContactRow[] = rawItems.map((it) => {
    const cvMap = new Map<string, any>();
    for (const cv of it.column_values || []) {
      cvMap.set(cv.id, cv);
    }

    const readText = (k: BrevoLogicalCol): string => {
      const id = colIds[k];
      return id ? String(cvMap.get(id)?.text || '').trim() : '';
    };

    const email = extractEmail(colIds.email ? cvMap.get(colIds.email) : undefined);
    const interlocuteur = readText('interlocuteur');
    const site = readText('site');
    const rawTpl = readText('templateId');
    const parsedTpl = rawTpl ? Number.parseInt(rawTpl, 10) : Number.NaN;
    const templateId = Number.isFinite(parsedTpl) && parsedTpl > 0 ? parsedTpl : null;

    const statutEnvoi = readText('statutEnvoi');
    const statutTracking = readText('statutTracking');

    const rawClicks = readText('nbClics');
    const parsedClicks = rawClicks ? Number.parseInt(rawClicks, 10) : 0;
    const nbClics = Number.isFinite(parsedClicks) && parsedClicks >= 0 ? parsedClicks : 0;

    const dernierLienClique = extractLink(colIds.dernierLienClique ? cvMap.get(colIds.dernierLienClique) : undefined);
    const dateEnvoi = readText('dateEnvoi');
    const dateDerniereInteraction = readText('dateDerniereInteraction');
    const optOutLabel = readText('optOut');
    const optOutNorm = normTitle(optOutLabel);
    const optOut = optOutNorm === 'oui' || optOutNorm === 'yes' || optOutNorm === 'true' || optOutNorm === 'v';

    return {
      id: String(it.id),
      name: String(it.name || ''),
      groupTitle: String(it.group?.title || ''),
      email,
      interlocuteur,
      site,
      templateId,
      statutEnvoi,
      statutTracking,
      nbClics,
      dernierLienClique,
      dateEnvoi,
      dateDerniereInteraction,
      optOut,
      optOutLabel,
    };
  });

  const now = new Date();
  const syncTime = now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

  const dataset: BrevoBoardDataset = {
    schema: {
      boardId: String(board.id),
      boardName: String(board.name || `Tableau #${boardId}`),
      colIds,
      missingCols,
    },
    rows,
    syncTime,
  };

  try {
    localStorage.setItem(`${BREVO_BOARD_CACHE_KEY}_${boardId}`, JSON.stringify({ ts: Date.now(), data: dataset }));
  } catch {
    // ignore
  }

  return dataset;
}

/**
 * Déclenche l'envoi d'un contact en mettant à jour ID Template + Statut Envoi = "À envoyer" dans Monday.
 * C'est le webhook natif Monday qui appelle le serveur Monday Code -> Brevo.
 */
export async function triggerBrevoSendOnMonday(
  monday: any,
  schema: BrevoBoardSchema,
  itemId: string,
  templateId: number
): Promise<void> {
  if (!schema.colIds.templateId || !schema.colIds.statutEnvoi) {
    throw new Error('Colonnes "ID Template" ou "Statut Envoi" manquantes sur ce tableau.');
  }

  // 1. D'abord enregistrer l'ID Template (et s'assurer qu'il est déjà écrit avant que le webhook "À envoyer" ne lise la ligne)
  const mut = `mutation ($boardId: ID!, $itemId: ID!, $vals: JSON!) {
    change_multiple_column_values(
      board_id: $boardId,
      item_id: $itemId,
      column_values: $vals,
      create_labels_if_missing: true
    ) { id }
  }`;

  await monday.api(mut, {
    variables: {
      boardId: schema.boardId,
      itemId,
      vals: JSON.stringify({
        [schema.colIds.templateId]: String(templateId),
      }),
    },
  });

  // 2. Ensuite passer Statut Envoi -> "À envoyer" pour déclencher le webhook Monday -> Brevo
  await monday.api(mut, {
    variables: {
      boardId: schema.boardId,
      itemId,
      vals: JSON.stringify({
        [schema.colIds.statutEnvoi]: { label: 'À envoyer' },
      }),
    },
  });
}

/**
 * Met à jour rapidement les champs d'un contact (Interlocuteur, E-mail, Site, Opt-out) depuis le Hub.
 */
export async function updateBrevoContactRow(
  monday: any,
  schema: BrevoBoardSchema,
  itemId: string,
  patch: {
    interlocuteur?: string;
    site?: string;
    email?: string;
    optOut?: boolean;
    templateId?: number | null;
    resetTracking?: boolean;
  }
): Promise<void> {
  const vals: Record<string, any> = {};

  if (patch.interlocuteur !== undefined && schema.colIds.interlocuteur) {
    vals[schema.colIds.interlocuteur] = patch.interlocuteur.trim();
  }
  if (patch.site !== undefined && schema.colIds.site) {
    vals[schema.colIds.site] = patch.site.trim();
  }
  if (patch.email !== undefined && schema.colIds.email) {
    const clean = patch.email.trim();
    vals[schema.colIds.email] = clean ? { email: clean, text: clean } : null;
  }
  if (patch.optOut !== undefined && schema.colIds.optOut) {
    vals[schema.colIds.optOut] = { label: patch.optOut ? 'Oui' : 'Non' };
  }
  if (patch.templateId !== undefined && schema.colIds.templateId) {
    vals[schema.colIds.templateId] = patch.templateId ? String(patch.templateId) : '';
  }
  if (patch.resetTracking) {
    if (schema.colIds.statutEnvoi) vals[schema.colIds.statutEnvoi] = null;
    if (schema.colIds.statutTracking) vals[schema.colIds.statutTracking] = null;
    if (schema.colIds.nbClics) vals[schema.colIds.nbClics] = '0';
    if (schema.colIds.dernierLienClique) vals[schema.colIds.dernierLienClique] = null;
    if (schema.colIds.dateEnvoi) vals[schema.colIds.dateEnvoi] = null;
    if (schema.colIds.dateDerniereInteraction) vals[schema.colIds.dateDerniereInteraction] = null;
  }

  if (Object.keys(vals).length === 0) return;

  const mut = `mutation ($boardId: ID!, $itemId: ID!, $vals: JSON!) {
    change_multiple_column_values(
      board_id: $boardId,
      item_id: $itemId,
      column_values: $vals,
      create_labels_if_missing: true
    ) { id }
  }`;

  await monday.api(mut, {
    variables: {
      boardId: schema.boardId,
      itemId,
      vals: JSON.stringify(vals),
    },
  });
}

/**
 * Crée un nouveau contact directement sur le tableau Monday depuis le Hub.
 */
export async function createBrevoContactRow(
  monday: any,
  schema: BrevoBoardSchema,
  input: {
    interlocuteur: string;
    email: string;
    templateId?: number | null;
    sendNow?: boolean;
  }
): Promise<string> {
  const cleanName = input.interlocuteur.trim();
  const cleanEmail = input.email.trim();
  if (!cleanName) throw new Error('Le nom de l’interlocuteur est requis.');
  if (!cleanEmail || !cleanEmail.includes('@')) throw new Error('Adresse e-mail invalide.');

  const vals: Record<string, any> = {};
  if (schema.colIds.interlocuteur) {
    vals[schema.colIds.interlocuteur] = cleanName;
  }
  if (schema.colIds.email) {
    vals[schema.colIds.email] = { email: cleanEmail, text: cleanEmail };
  }
  if (input.templateId && schema.colIds.templateId) {
    vals[schema.colIds.templateId] = String(input.templateId);
  }
  if (schema.colIds.optOut) {
    vals[schema.colIds.optOut] = { label: 'Non' };
  }

  const mut = `mutation ($boardId: ID!, $itemName: String!, $vals: JSON!) {
    create_item(
      board_id: $boardId,
      item_name: $itemName,
      column_values: $vals,
      create_labels_if_missing: true
    ) { id }
  }`;

  const res: any = await monday.api(mut, {
    variables: {
      boardId: schema.boardId,
      itemName: cleanName,
      vals: JSON.stringify(vals),
    },
  });

  const newId = String(res?.data?.create_item?.id || '');
  if (!newId) {
    throw new Error('Impossible de créer le contact sur Monday.');
  }

  if (input.sendNow && input.templateId) {
    await triggerBrevoSendOnMonday(monday, schema, newId, input.templateId);
  }

  return newId;
}
