import {
  BREVO_BOARD_ID,
  BREVO_BRIDGE_URL,
  BrevoBoardSchema,
  BrevoContactEventItem,
  BrevoContactRow,
} from './brevoCampaignService';
import { bridgeFetch } from './bridgeFetch';

export type StepDelayUnit = 'days' | 'weeks' | 'months';
export type StepCondition = 'always' | 'if_not_opened' | 'if_not_clicked' | 'if_opened';
export type StepDeliveryStatus = 'sent' | 'opened' | 'clicked' | 'skipped' | 'error';

export interface ParcoursStep {
  id: string;
  label: string;
  templateId: number | null;
  delayValue: number;
  delayUnit: StepDelayUnit;
  condition: StepCondition;
  active: boolean;
  retroactive?: boolean;
  note?: string;
}

export interface ProspectionParcours {
  id: string;
  name: string;
  sectorTag: string;
  description?: string;
  active: boolean;
  steps: ParcoursStep[];
  updatedAt: string;
}

export interface ProspectionCampaign {
  id: string;
  name: string;
  parcoursId: string;
  description?: string;
  active: boolean;
  createdAt: string;
}

export interface ContactStepState {
  stepId: string;
  templateId: number;
  status: StepDeliveryStatus;
  sentAt?: string;
  openedAt?: string;
  clickedAt?: string;
  openCount: number;
  clickCount: number;
  lastLink?: string;
  messageId?: string;
  error?: string;
}

export interface ContactOnboardingParams {
  animateurNom?: string;
  animateurTel?: string;
  animateurPhoto?: string;
  agentsJoursHoraires?: string;
  contratResume?: string;
  cahierChargesUrl?: string;
  cahierChargesNom?: string;
}

export interface ContactCampaignMeta {
  itemId: string;
  boardId: string;
  campaignId?: string;
  parcoursId?: string;
  company?: string;
  contactName?: string;
  email?: string;
  phone?: string;
  notes?: string;
  onboardingParams?: ContactOnboardingParams;
  goActive: boolean;
  goStartedAt?: string;
  contactedCommercial: boolean;
  contactedAt?: string;
  contactedBy?: string;
  stepStates: Record<string, ContactStepState>;
  updatedAt: string;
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

export interface BrevoContactHistoryPayload {
  ok: boolean;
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
  error?: string;
}

export interface BrevoContactInsightV2 {
  email: string;
  openCount: number;
  distinctOpenedCount?: number;
  clickCount: number;
  tags: string[];
  history: Array<BrevoContactEventItem & { messageId?: string }>;
}

export interface ProspectionStatePayload {
  ok: boolean;
  parcours: ProspectionParcours[];
  campaigns: ProspectionCampaign[];
  contacts: Record<string, ContactCampaignMeta>;
  insights: {
    tags: string[];
    templateTags?: string[];
    templateTagsById?: Record<number, string[]>;
    lists: Array<{ id: number; name: string; totalSubscribers: number }>;
    byEmail: Record<string, BrevoContactInsightV2>;
  };
  error?: string;
}

const LOCAL_CACHE_KEY = 'facility_prospection_state_cache_v1';

export function stepDelayInDays(delayValue: number, delayUnit: StepDelayUnit): number {
  const v = Math.max(0, Number(delayValue) || 0);
  if (delayUnit === 'weeks') return v * 7;
  if (delayUnit === 'months') return v * 30;
  return v;
}

export function formatStepDelayBadge(step: ParcoursStep, index: number): string {
  if (index === 0 && step.delayValue === 0) return 'J+0 (Immédiat)';
  if (step.delayValue === 0) return 'Immédiat';
  const unitLabel =
    step.delayUnit === 'weeks'
      ? `sem.`
      : step.delayUnit === 'months'
        ? `mois`
        : `j`;
  return `+${step.delayValue} ${unitLabel}`;
}

export function readCachedProspectionState(): ProspectionStatePayload | null {
  try {
    const raw = localStorage.getItem(LOCAL_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.parcours)) return parsed as ProspectionStatePayload;
  } catch {
    // ignore
  }
  return null;
}

function writeCachedProspectionState(state: ProspectionStatePayload): void {
  try {
    localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

export async function fetchProspectionState(forceRefresh = false): Promise<ProspectionStatePayload> {
  try {
    const url = forceRefresh
      ? `${BREVO_BRIDGE_URL}/api/prospection/state?refresh=1`
      : `${BREVO_BRIDGE_URL}/api/prospection/state`;
    const res = await bridgeFetch(url, {
      method: 'GET',
      headers: { accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    const payload: ProspectionStatePayload = {
      ok: Boolean(data?.ok),
      parcours: Array.isArray(data?.parcours) ? data.parcours : [],
      campaigns: Array.isArray(data?.campaigns) ? data.campaigns : [],
      contacts: data?.contacts && typeof data.contacts === 'object' ? data.contacts : {},
      insights: {
        tags: Array.isArray(data?.insights?.tags) ? data.insights.tags : [],
        templateTags: Array.isArray(data?.insights?.templateTags) ? data.insights.templateTags : [],
        templateTagsById:
          data?.insights?.templateTagsById && typeof data.insights.templateTagsById === 'object'
            ? data.insights.templateTagsById
            : {},
        lists: Array.isArray(data?.insights?.lists) ? data.insights.lists : [],
        byEmail: data?.insights?.byEmail && typeof data.insights.byEmail === 'object' ? data.insights.byEmail : {},
      },
    };
    writeCachedProspectionState(payload);
    return payload;
  } catch (err: any) {
    const cached = readCachedProspectionState();
    if (cached) {
      return { ...cached, error: err?.message || 'Mode cache hors-ligne' };
    }
    return {
      ok: false,
      parcours: [],
      campaigns: [],
      contacts: {},
      insights: { tags: [], templateTags: [], templateTagsById: {}, lists: [], byEmail: {} },
      error: err?.message || 'Serveur Prospection indisponible',
    };
  }
}

export async function fetchContactBrevoHistory(email: string): Promise<BrevoContactHistoryPayload> {
  const clean = String(email || '').trim();
  const empty: BrevoContactHistoryPayload = {
    ok: false,
    email: clean,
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
  if (!clean || !clean.includes('@')) return empty;
  try {
    const res = await bridgeFetch(
      `${BREVO_BRIDGE_URL}/api/brevo/contact-history?email=${encodeURIComponent(clean)}`,
      { method: 'GET', headers: { accept: 'application/json' } }
    );
    const data = await res.json();
    if (!res.ok || !data?.ok) {
      return { ...empty, error: data?.error || `HTTP ${res.status}` };
    }
    return data as BrevoContactHistoryPayload;
  } catch (err: any) {
    return { ...empty, error: err?.message || 'Historique Brevo indisponible' };
  }
}

export async function saveParcoursRemote(parcours: ProspectionParcours[]): Promise<ProspectionParcours[]> {
  const res = await bridgeFetch(`${BREVO_BRIDGE_URL}/api/prospection/parcours`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ parcours }),
  });
  const data = await res.json();
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Impossible d'enregistrer les parcours (HTTP ${res.status}).`);
  }
  return data.parcours as ProspectionParcours[];
}

export async function saveCampaignsRemote(campaigns: ProspectionCampaign[]): Promise<ProspectionCampaign[]> {
  const res = await bridgeFetch(`${BREVO_BRIDGE_URL}/api/prospection/campaigns`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ campaigns }),
  });
  const data = await res.json();
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Impossible d'enregistrer les campagnes (HTTP ${res.status}).`);
  }
  return data.campaigns as ProspectionCampaign[];
}

export async function upsertContactsMetaRemote(
  contacts: Array<Partial<ContactCampaignMeta> & { itemId: string; boardId?: string }>
): Promise<ContactCampaignMeta[]> {
  const res = await bridgeFetch(`${BREVO_BRIDGE_URL}/api/prospection/contacts/upsert`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ contacts }),
  });
  const data = await res.json();
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Erreur lors de la sauvegarde contact (HTTP ${res.status}).`);
  }
  return data.contacts as ContactCampaignMeta[];
}

export async function toggleContactGoRemote(
  itemId: string,
  payload: {
    boardId?: string;
    active: boolean;
    campaignId?: string;
    parcoursId?: string;
    company?: string;
    contactName?: string;
    email?: string;
    phone?: string;
  }
): Promise<{
  ok: boolean;
  contact?: ContactCampaignMeta;
  sentStep?: ContactStepState | null;
  nextDueAt?: string | null;
  error?: string;
}> {
  const res = await bridgeFetch(`${BREVO_BRIDGE_URL}/api/prospection/contacts/${encodeURIComponent(itemId)}/go`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ boardId: BREVO_BOARD_ID, ...payload }),
  });
  const data = await res.json();
  return {
    ok: Boolean(data?.ok),
    contact: data?.contact,
    sentStep: data?.sentStep,
    nextDueAt: data?.nextDueAt,
    error: data?.error,
  };
}

export async function sendContactStepManualRemote(
  itemId: string,
  payload: {
    boardId?: string;
    stepId: string;
    parcoursId?: string;
    campaignId?: string;
    company?: string;
    contactName?: string;
    email?: string;
    phone?: string;
  }
): Promise<{ ok: boolean; contact?: ContactCampaignMeta; sentStep?: ContactStepState; error?: string }> {
  const res = await bridgeFetch(`${BREVO_BRIDGE_URL}/api/prospection/contacts/${encodeURIComponent(itemId)}/send-step`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ boardId: BREVO_BOARD_ID, ...payload }),
  });
  const data = await res.json();
  return {
    ok: Boolean(data?.ok),
    contact: data?.contact,
    sentStep: data?.sentStep,
    error: data?.error,
  };
}

export async function runDueProspectionStepsRemote(): Promise<{
  ok: boolean;
  checked: number;
  sent: number;
  skipped: number;
  errors: Array<{ itemId: string; error: string }>;
}> {
  const res = await bridgeFetch(`${BREVO_BRIDGE_URL}/api/prospection/run-due`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({}),
  });
  const data = await res.json();
  return {
    ok: Boolean(data?.ok),
    checked: Number(data?.checked || 0),
    sent: Number(data?.sent || 0),
    skipped: Number(data?.skipped || 0),
    errors: Array.isArray(data?.errors) ? data.errors : [],
  };
}

/**
 * Crée un prospect sur le tableau Monday + enregistre ses métadonnées de campagne/parcours sur le pont.
 */
export async function createProspectionContactFull(
  monday: any,
  schema: BrevoBoardSchema,
  input: {
    company: string;
    contactName: string;
    email: string;
    phone?: string;
    notes?: string;
    campaignId?: string;
    parcoursId?: string;
    firstTemplateId?: number | null;
    startGoNow?: boolean;
  }
): Promise<{ itemId: string; meta: ContactCampaignMeta; goResult?: { ok: boolean; error?: string } }> {
  const cleanCompany = input.company.trim();
  const cleanContact = input.contactName.trim();
  const cleanEmail = input.email.trim();
  const itemTitle = cleanCompany || cleanContact || cleanEmail;

  if (!itemTitle) throw new Error('Le nom de l’entreprise ou du contact est requis.');
  if (!cleanEmail || !cleanEmail.includes('@')) throw new Error(`Adresse e-mail invalide : ${cleanEmail || '(vide)'}`);

  const vals: Record<string, any> = {};
  if (schema.colIds.site && cleanCompany) {
    vals[schema.colIds.site] = cleanCompany;
  }
  if (schema.colIds.interlocuteur && (cleanContact || cleanCompany)) {
    vals[schema.colIds.interlocuteur] = cleanContact || cleanCompany;
  }
  if (schema.colIds.email) {
    vals[schema.colIds.email] = { email: cleanEmail, text: cleanEmail };
  }
  if (input.firstTemplateId && schema.colIds.templateId) {
    vals[schema.colIds.templateId] = String(input.firstTemplateId);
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
      itemName: itemTitle,
      vals: JSON.stringify(vals),
    },
  });

  const itemId = String(res?.data?.create_item?.id || '');
  if (!itemId) {
    throw new Error('Impossible de créer la fiche prospect sur Monday.');
  }

  const [savedMeta] = await upsertContactsMetaRemote([
    {
      itemId,
      boardId: schema.boardId,
      campaignId: input.campaignId,
      parcoursId: input.parcoursId,
      company: cleanCompany || itemTitle,
      contactName: cleanContact,
      email: cleanEmail,
      phone: (input.phone || '').trim(),
      notes: (input.notes || '').trim(),
      goActive: false,
      contactedCommercial: false,
    },
  ]);

  let goResult: { ok: boolean; error?: string } | undefined;
  let finalMeta = savedMeta;

  if (input.startGoNow) {
    const gr = await toggleContactGoRemote(itemId, {
      boardId: schema.boardId,
      active: true,
      campaignId: input.campaignId,
      parcoursId: input.parcoursId,
      company: cleanCompany || itemTitle,
      contactName: cleanContact,
      email: cleanEmail,
      phone: (input.phone || '').trim(),
    });
    goResult = { ok: gr.ok, error: gr.error };
    if (gr.contact) finalMeta = gr.contact;
  }

  return { itemId, meta: finalMeta, goResult };
}

export type StepVisualState =
  | 'clicked'
  | 'opened'
  | 'sent'
  | 'scheduled'
  | 'skipped_inserted'
  | 'skipped'
  | 'ready'
  | 'no_template'
  | 'stopped';

export interface StepCellPresentation {
  visual: StepVisualState;
  state?: ContactStepState;
  scheduledDateLabel?: string;
  tooltip: string;
}

export function computeStepCellPresentation(
  meta: ContactCampaignMeta | undefined,
  step: ParcoursStep,
  stepIndex: number,
  allSteps: ParcoursStep[],
  optOut: boolean
): StepCellPresentation {
  const st = meta?.stepStates?.[step.id];

  if (st?.status === 'clicked') {
    return {
      visual: 'clicked',
      state: st,
      tooltip: `Ouvert & cliqué (${st.clickCount || 1} clic${(st.clickCount || 1) > 1 ? 's' : ''}) — Template #${st.templateId}`,
    };
  }
  if (st?.status === 'opened') {
    return {
      visual: 'opened',
      state: st,
      tooltip: `Ouvert (${st.openCount || 1} lecture${(st.openCount || 1) > 1 ? 's' : ''}) — Template #${st.templateId}`,
    };
  }
  if (st?.status === 'sent') {
    return {
      visual: 'sent',
      state: st,
      tooltip: `Envoyé (non encore ouvert) — Template #${st.templateId}`,
    };
  }
  if (st?.status === 'skipped') {
    return {
      visual: 'skipped',
      state: st,
      tooltip: `Étape sautée automatiquement selon la condition du parcours`,
    };
  }

  if (optOut) {
    return {
      visual: 'stopped',
      tooltip: 'Contact désinscrit — envois stoppés automatiquement',
    };
  }

  if (!step.templateId) {
    return {
      visual: 'no_template',
      tooltip: 'Aucun template Brevo associé à cette étape (à configurer dans le Hub Communication)',
    };
  }

  // Détecte une étape intercalée après que le contact a déjà reçu une étape suivante
  const hasLaterSent = allSteps.slice(stepIndex + 1).some((later) => {
    const lst = meta?.stepStates?.[later.id];
    return Boolean(lst && (lst.status === 'sent' || lst.status === 'opened' || lst.status === 'clicked'));
  });
  if (hasLaterSent && !step.retroactive) {
    return {
      visual: 'skipped_inserted',
      tooltip: 'Étape intercalée après passage de ce contact — ignorée par défaut (cliquez pour envoyer manuellement)',
    };
  }

  if (meta?.goActive) {
    // Estime la date prévue à partir de l'étape précédente envoyée (ou date de Go)
    let anchorMs = meta.goStartedAt ? new Date(meta.goStartedAt).getTime() : Date.now();
    for (let j = stepIndex - 1; j >= 0; j--) {
      const prevSt = meta.stepStates?.[allSteps[j].id];
      if (prevSt?.sentAt) {
        const ms = new Date(prevSt.sentAt).getTime();
        if (Number.isFinite(ms)) {
          anchorMs = ms;
          break;
        }
      }
      anchorMs += stepDelayInDays(allSteps[j].delayValue, allSteps[j].delayUnit) * 86_400_000;
    }
    const dueMs = anchorMs + stepDelayInDays(step.delayValue, step.delayUnit) * 86_400_000;
    const dueDate = new Date(dueMs);
    const label = dueMs <= Date.now()
      ? 'À envoyer'
      : dueDate.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
    return {
      visual: 'scheduled',
      scheduledDateLabel: label,
      tooltip:
        dueMs <= Date.now()
          ? `Prête à partir — cliquez pour envoyer maintenant (Template #${step.templateId})`
          : `Planifiée automatiquement pour le ${dueDate.toLocaleDateString('fr-FR')} (Template #${step.templateId})`,
    };
  }

  return {
    visual: 'ready',
    tooltip: `En attente du Go — Template #${step.templateId} (${formatStepDelayBadge(step, stepIndex)})`,
  };
}

export interface EnrichedProspectionContact {
  row: BrevoContactRow;
  meta?: ContactCampaignMeta;
  company: string;
  contactName: string;
  email: string;
  phone: string;
  campaignId?: string;
  parcoursId?: string;
  parcours?: ProspectionParcours;
  goActive: boolean;
  contactedCommercial: boolean;
  sentStepsCount: number;
  openedStepsCount: number;
  distinctEmailsOpened: number;
  totalOpenEvents: number;
  totalClicks: number;
  isHot: boolean;
  tags: string[];
  insight: BrevoContactInsightV2 | null;
}

export function buildEnrichedContact(
  row: BrevoContactRow,
  meta: ContactCampaignMeta | undefined,
  parcoursById: Map<string, ProspectionParcours>,
  campaignsById: Map<string, ProspectionCampaign>,
  insightsByEmail: Record<string, BrevoContactInsightV2>,
  templateTagsById?: Record<number, string[]>
): EnrichedProspectionContact {
  const email = (row.email || meta?.email || '').trim();
  const emailKey = email.toLowerCase();
  const insight = emailKey ? insightsByEmail[emailKey] || null : null;

  const campaign = meta?.campaignId ? campaignsById.get(meta.campaignId) : undefined;
  const resolvedParcoursId = meta?.parcoursId || campaign?.parcoursId;
  const parcours = resolvedParcoursId ? parcoursById.get(resolvedParcoursId) : undefined;

  const stepStatesList = Object.values(meta?.stepStates || {});
  const sentStepsCount = stepStatesList.filter(
    (s) => s.status === 'sent' || s.status === 'opened' || s.status === 'clicked'
  ).length;
  const openedStepsCount = stepStatesList.filter(
    (s) => s.status === 'opened' || s.status === 'clicked'
  ).length;

  const distinctFromBrevo = insight?.distinctOpenedCount ?? 0;
  const mondayOpenedFallback = row.statutTracking.toLowerCase().includes('ouvert') || row.statutTracking.toLowerCase().includes('cliqu') ? 1 : 0;
  const distinctEmailsOpened = Math.max(openedStepsCount, distinctFromBrevo, mondayOpenedFallback);
  const totalOpenEvents = Math.max(
    stepStatesList.reduce((acc, s) => acc + (s.openCount || 0), 0),
    insight?.openCount || 0,
    distinctEmailsOpened
  );
  const totalClicks = Math.max(
    stepStatesList.reduce((acc, s) => acc + (s.clickCount || 0), 0),
    insight?.clickCount || 0,
    row.nbClics || 0
  );

  // Règle tableau blanc : Contact chaud (case verte) dès >= 2 e-mails ouverts (ou >= 2 clics) et non désinscrit
  const isHot = !row.optOut && (distinctEmailsOpened >= 2 || totalClicks >= 2);

  const tagSet = new Set<string>();
  const INTERNAL_TAG_RE = /^(board|item|subboard|subitem|step|parcours|camp|tpl):/i;
  if (parcours?.sectorTag) tagSet.add(parcours.sectorTag);
  (insight?.tags || []).forEach((t) => {
    if (t && !INTERNAL_TAG_RE.test(t)) tagSet.add(t);
  });
  // Ajoute aussi les tags Brevo des templates déjà envoyés/ouverts sur ce contact
  if (templateTagsById) {
    for (const st of stepStatesList) {
      if (st.templateId && templateTagsById[st.templateId]) {
        templateTagsById[st.templateId].forEach((t) => {
          if (t && !INTERNAL_TAG_RE.test(t)) tagSet.add(t);
        });
      }
    }
    if (row.templateId && templateTagsById[row.templateId]) {
      templateTagsById[row.templateId].forEach((t) => {
        if (t && !INTERNAL_TAG_RE.test(t)) tagSet.add(t);
      });
    }
  }

  return {
    row,
    meta,
    company: (meta?.company || row.site || row.name || '').trim(),
    contactName: (meta?.contactName || row.interlocuteur || '').trim(),
    email,
    phone: (meta?.phone || '').trim(),
    campaignId: meta?.campaignId,
    parcoursId: resolvedParcoursId,
    parcours,
    goActive: Boolean(meta?.goActive) && !row.optOut,
    contactedCommercial: Boolean(meta?.contactedCommercial),
    sentStepsCount,
    openedStepsCount,
    distinctEmailsOpened,
    totalOpenEvents,
    totalClicks,
    isHot,
    tags: Array.from(tagSet),
    insight,
  };
}
