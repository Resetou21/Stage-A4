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
  updatedAt?: string;
}

export interface ProspectionParcours {
  id: string;
  name: string;
  folder?: string;
  sectorTag: string;
  description?: string;
  active: boolean;
  steps: ParcoursStep[];
  updatedAt: string;
}

export type CampaignStatus = 'draft' | 'running' | 'completed';

export const DYNAMIC_CLIENTS_GROUP_ID = 'grp_clients_actifs';

export interface GroupContactEntry {
  id: string;
  email: string;
  name?: string;
  company?: string;
  phone?: string;
  ville?: string;
  animateur?: string;
  activite?: string;
  sourceBoardId?: string;
  sourceItemId?: string;
  addedAt?: string;
}

export interface ContactGroup {
  id: string;
  name: string;
  description?: string;
  kind: 'dynamic_clients' | 'static';
  members: GroupContactEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface UnsubscribedRecord {
  email: string;
  reason: 'unsubscribed' | 'hard_bounce';
  at: string;
  campaignId?: string;
}

export interface CampaignStatsSummary {
  total: number;
  sent: number;
  delivered: number;
  opened: number;
  totalOpens?: number;
  appleMppOpens?: number;
  clicked: number;
  totalClicks?: number;
  unsubscribed: number;
  spamComplaints?: number;
  bounced: number;
  softBounces?: number;
  hardBounces?: number;
}

export interface CampaignRecipientState {
  email: string;
  name?: string;
  company?: string;
  phone?: string;
  ville?: string;
  animateur?: string;
  sourceBoardId?: string;
  sourceItemId?: string;
  sourceGroupId?: string;
  sourceGroupName?: string;
  goActive: boolean;
  startedAt?: string;
  stepStates: Record<string, ContactStepState>;
  delivered?: boolean;
  opened?: boolean;
  appleMppOpened?: boolean;
  clicked?: boolean;
  unsubscribed?: boolean;
  spamComplaint?: boolean;
  bounced?: boolean;
  softBounced?: boolean;
  hardBounced?: boolean;
  callbackDate?: string;
  callbackDone?: boolean;
  callbackNote?: string;
  updatedAt?: string;
}

export interface CampaignByGroupStats {
  name: string;
  sent: number;
  delivered: number;
  opened: number;
  totalOpens: number;
  clicked: number;
  totalClicks: number;
}

export interface BrevoNativeEmailCampaign {
  id: number;
  name: string;
  subject: string;
  previewText: string;
  status: string;
  sentDate: string;
  senderName: string;
  senderEmail: string;
  tag: string;
  stats: {
    sent: number;
    delivered: number;
    softBounces: number;
    hardBounces: number;
    uniqueViews: number;
    viewed: number;
    appleMppOpens: number;
    uniqueClicks: number;
    clickers: number;
    unsubscriptions: number;
    complaints: number;
  };
  lists: Array<{
    listId: number;
    name: string;
    sent: number;
    delivered: number;
    uniqueViews: number;
    viewed: number;
    uniqueClicks: number;
    clickers: number;
    unsubscriptions: number;
  }>;
}

export interface ProspectionCampaign {
  id: string;
  name: string;
  parcoursId: string;
  /** Optionnel : envoi unique (1 seul template Brevo) sans parcours */
  directTemplateId?: number;
  groupIds?: string[];
  manualContacts?: GroupContactEntry[];
  status?: CampaignStatus;
  description?: string;
  active: boolean;
  launchedAt?: string;
  completedAt?: string;
  createdAt: string;
  updatedAt?: string;
  recipientCount?: number;
  stats?: CampaignStatsSummary;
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
  groups?: ContactGroup[];
  unsubscribed?: Record<string, UnsubscribedRecord>;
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

export async function fetchProspectionState(forceRefresh = false, light = false): Promise<ProspectionStatePayload> {
  try {
    const params: string[] = [];
    if (forceRefresh) params.push('refresh=1');
    if (light) params.push('light=1');
    const url = `${BREVO_BRIDGE_URL}/api/prospection/state${params.length > 0 ? `?${params.join('&')}` : ''}`;
    const res = await bridgeFetch(url, {
      method: 'GET',
      headers: { accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = await res.json();
    const prevCached = light ? readCachedProspectionState() : null;
    const payload: ProspectionStatePayload = {
      ok: Boolean(data?.ok),
      parcours: Array.isArray(data?.parcours) ? data.parcours : [],
      campaigns: Array.isArray(data?.campaigns) ? data.campaigns : [],
      groups: Array.isArray(data?.groups) ? data.groups : prevCached?.groups,
      unsubscribed: data?.unsubscribed && typeof data.unsubscribed === 'object' ? data.unsubscribed : (prevCached?.unsubscribed || {}),
      contacts:
        light && prevCached?.contacts && Object.keys(prevCached.contacts).length > 0
          ? prevCached.contacts
          : data?.contacts && typeof data.contacts === 'object'
            ? data.contacts
            : {},
      insights:
        light && prevCached?.insights
          ? prevCached.insights
          : {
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

const GROUPS_CACHE_KEY = 'facility_prospection_groups_cache_v1';
const NATIVE_CAMPS_CACHE_KEY = 'facility_brevo_native_camps_cache_v1';

let groupsMemCache: {
  groups: ContactGroup[];
  unsubscribed: Record<string, UnsubscribedRecord>;
  rawChantierCount: number;
  ts: number;
} | null = null;

let nativeCampsMemCache: {
  campaigns: BrevoNativeEmailCampaign[];
  ts: number;
} | null = null;

export function readCachedContactGroups(): {
  groups: ContactGroup[];
  unsubscribed: Record<string, UnsubscribedRecord>;
  rawChantierCount: number;
} | null {
  if (groupsMemCache) return groupsMemCache;
  try {
    const raw = sessionStorage.getItem(GROUPS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.groups)) {
      groupsMemCache = parsed;
      return parsed;
    }
  } catch {
    // ignore
  }
  return null;
}

export function readCachedBrevoNativeCampaigns(): BrevoNativeEmailCampaign[] | null {
  if (nativeCampsMemCache) return nativeCampsMemCache.campaigns;
  try {
    const raw = sessionStorage.getItem(NATIVE_CAMPS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.campaigns)) {
      nativeCampsMemCache = parsed;
      return parsed.campaigns;
    }
  } catch {
    // ignore
  }
  return null;
}

export async function fetchContactGroupsRemote(forceRefresh = false): Promise<{
  groups: ContactGroup[];
  unsubscribed: Record<string, UnsubscribedRecord>;
  rawChantierCount: number;
}> {
  const url = forceRefresh
    ? `${BREVO_BRIDGE_URL}/api/prospection/groups?refresh=1`
    : `${BREVO_BRIDGE_URL}/api/prospection/groups`;
  const res = await bridgeFetch(url, { method: 'GET', headers: { accept: 'application/json' } });
  const data = await res.json();
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Impossible de charger les groupes de contacts (HTTP ${res.status}).`);
  }
  const result = {
    groups: Array.isArray(data.groups) ? (data.groups as ContactGroup[]) : [],
    unsubscribed: data.unsubscribed && typeof data.unsubscribed === 'object' ? data.unsubscribed : {},
    rawChantierCount: Number(data.rawChantierCount || 0),
  };
  groupsMemCache = { ...result, ts: Date.now() };
  try {
    sessionStorage.setItem(GROUPS_CACHE_KEY, JSON.stringify(groupsMemCache));
  } catch {
    // ignore quota
  }
  return result;
}

export async function saveContactGroupsRemote(groups: ContactGroup[]): Promise<ContactGroup[]> {
  const res = await bridgeFetch(`${BREVO_BRIDGE_URL}/api/prospection/groups`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ groups }),
  });
  const data = await res.json();
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Impossible d'enregistrer les groupes (HTTP ${res.status}).`);
  }
  groupsMemCache = null;
  try {
    sessionStorage.removeItem(GROUPS_CACHE_KEY);
  } catch {
    // ignore
  }
  return data.groups as ContactGroup[];
}

export async function clearUnsubscribedEmailRemote(email: string): Promise<Record<string, UnsubscribedRecord>> {
  const res = await bridgeFetch(`${BREVO_BRIDGE_URL}/api/prospection/unsubscribed/clear`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ email }),
  });
  const data = await res.json();
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Impossible de ré-autoriser ${email}`);
  }
  return data.unsubscribed || {};
}

export interface CampaignResultsPayload {
  ok: boolean;
  campaign: ProspectionCampaign;
  parcours: ProspectionParcours | null;
  stats: CampaignStatsSummary;
  byGroup?: CampaignByGroupStats[];
  audienceTotal: number;
  eligibleRemaining?: number;
  excludedUnsubscribedCount?: number;
  recipients: CampaignRecipientState[];
}

export async function fetchBrevoNativeCampaignsRemote(
  forceRefresh = false
): Promise<BrevoNativeEmailCampaign[]> {
  try {
    const url = `${BREVO_BRIDGE_URL}/api/prospection/brevo-campaigns${forceRefresh ? '?refresh=1' : ''}`;
    const res = await bridgeFetch(url, { method: 'GET', headers: { accept: 'application/json' } });
    if (!res.ok) return nativeCampsMemCache?.campaigns || [];
    const data = await res.json();
    const list = Array.isArray(data?.campaigns) ? (data.campaigns as BrevoNativeEmailCampaign[]) : [];
    nativeCampsMemCache = { campaigns: list, ts: Date.now() };
    try {
      sessionStorage.setItem(NATIVE_CAMPS_CACHE_KEY, JSON.stringify(nativeCampsMemCache));
    } catch {
      // ignore
    }
    return list;
  } catch {
    return nativeCampsMemCache?.campaigns || [];
  }
}

export async function fetchCampaignResultsRemote(
  campaignId: string,
  forceRefresh = false,
  fast = false
): Promise<CampaignResultsPayload> {
  const qs = forceRefresh ? '?refresh=1' : fast ? '?fast=1' : '';
  const url = `${BREVO_BRIDGE_URL}/api/prospection/campaigns/${encodeURIComponent(campaignId)}/results${qs}`;
  const res = await bridgeFetch(url, { method: 'GET', headers: { accept: 'application/json' } });
  const data = await res.json();
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Impossible de charger les résultats (HTTP ${res.status}).`);
  }
  return data as CampaignResultsPayload;
}

export async function launchCampaignRemote(
  campaignId: string,
  options?: {
    testEmail?: string;
    testName?: string;
    batchLimit?: number;
    selectedEmails?: string[];
    extraContacts?: GroupContactEntry[];
  }
): Promise<{
  ok: boolean;
  testMode?: boolean;
  sentCount?: number;
  remainingInAudience?: number;
  skippedUnsubscribed?: number;
  skippedAlreadySent?: number;
  errors?: Array<{ email: string; error: string }>;
  stats?: CampaignStatsSummary;
  error?: string;
}> {
  const res = await bridgeFetch(`${BREVO_BRIDGE_URL}/api/prospection/campaigns/${encodeURIComponent(campaignId)}/launch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(options || {}),
  });
  const data = await res.json();
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Impossible de lancer la campagne (HTTP ${res.status}).`);
  }
  return data;
}

export async function saveRecipientCallbackRemote(
  campaignId: string,
  payload: { email: string; callbackDate?: string; callbackDone?: boolean; callbackNote?: string }
): Promise<CampaignRecipientState> {
  const res = await bridgeFetch(
    `${BREVO_BRIDGE_URL}/api/prospection/campaigns/${encodeURIComponent(campaignId)}/recipients/callback`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(payload),
    }
  );
  const data = await res.json();
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || 'Impossible de sauvegarder le suivi rappel.');
  }
  return data.recipient as CampaignRecipientState;
}

export async function updateCampaignStatusRemote(
  campaignId: string,
  status: CampaignStatus
): Promise<ProspectionCampaign> {
  const res = await bridgeFetch(`${BREVO_BRIDGE_URL}/api/prospection/campaigns/${encodeURIComponent(campaignId)}/status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ status }),
  });
  const data = await res.json();
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || 'Impossible de modifier le statut de la campagne.');
  }
  return data.campaign as ProspectionCampaign;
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
