import { SecureStorage } from '@mondaycom/apps-sdk';
import { logger } from '../utils/logger';

export type StepDelayUnit = 'days' | 'weeks' | 'months';
export type StepCondition = 'always' | 'if_not_opened' | 'if_not_clicked' | 'if_opened';
export type StepDeliveryStatus = 'sent' | 'opened' | 'clicked' | 'skipped' | 'error';

export interface ParcoursStep {
  id: string; // ID immuable (ne change jamais lors d'une insertion ou d'un réordonnancement)
  label: string;
  templateId: number | null;
  delayValue: number; // Délai relatif après l'étape précédente (0 pour étape 1 = immédiat au Go)
  delayUnit: StepDelayUnit;
  condition: StepCondition;
  active: boolean;
  retroactive?: boolean; // Si false (défaut), une étape intercalée n'est pas renvoyée aux contacts déjà plus loin
  note?: string;
}

export interface ProspectionParcours {
  id: string;
  name: string;
  sectorTag: string; // Tag métier transmis à Brevo (ex: "Pharmacie")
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
  subitemId?: string;
  subboardId?: string;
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

export function stepDelayToMs(delayValue: number, delayUnit: StepDelayUnit): number {
  const v = Math.max(0, Number(delayValue) || 0);
  const dayMs = 24 * 60 * 60 * 1000;
  if (delayUnit === 'weeks') return v * 7 * dayMs;
  if (delayUnit === 'months') return v * 30 * dayMs;
  return v * dayMs;
}

const KEY_PARCOURS = 'prospection_parcours_v1';
const KEY_CAMPAIGNS = 'prospection_campaigns_v1';
const KEY_CONTACTS_META = 'prospection_contacts_meta_v1';
const KEY_CONTACTS_CHUNK_PREFIX = 'prospection_contacts_chunk_v1_';
const MAX_CHUNK_CHARS = 95_000;

export const DEFAULT_PARCOURS: ProspectionParcours[] = [
  {
    id: 'parcours_pharmacie',
    name: 'Parcours Pharmacie',
    sectorTag: 'Pharmacie',
    description: 'Séquence prospection dédiée aux officines & pharmacies (4 étapes évolutives).',
    active: true,
    updatedAt: new Date().toISOString(),
    steps: [
      {
        id: 'st_pharma_1',
        label: 'Présentation',
        templateId: 9,
        delayValue: 0,
        delayUnit: 'days',
        condition: 'always',
        active: true,
        retroactive: false,
        note: 'Envoi immédiat dès activation du Go',
      },
      {
        id: 'st_pharma_2',
        label: 'Hygiène & Références',
        templateId: 10,
        delayValue: 7,
        delayUnit: 'days',
        condition: 'always',
        active: true,
        retroactive: false,
        note: 'Relance +7 jours avec cas client pharmacie',
      },
      {
        id: 'st_pharma_3',
        label: 'Offre Découverte',
        templateId: null,
        delayValue: 7,
        delayUnit: 'days',
        condition: 'always',
        active: true,
        retroactive: false,
        note: 'À associer à un template Brevo dans le Hub Communication',
      },
      {
        id: 'st_pharma_4',
        label: 'Relance Finale',
        templateId: null,
        delayValue: 14,
        delayUnit: 'days',
        condition: 'if_not_clicked',
        active: true,
        retroactive: false,
        note: 'Dernier rappel si aucun clic enregistré',
      },
    ],
  },
  {
    id: 'parcours_general',
    name: 'Parcours Prospection Générale',
    sectorTag: 'Prospection',
    description: 'Parcours polyvalent tertiaire, industrie & copropriétés.',
    active: true,
    updatedAt: new Date().toISOString(),
    steps: [
      {
        id: 'st_gen_1',
        label: 'Premier contact',
        templateId: 9,
        delayValue: 0,
        delayUnit: 'days',
        condition: 'always',
        active: true,
        retroactive: false,
        note: 'Introduction Groupe Facility',
      },
      {
        id: 'st_gen_2',
        label: 'Relance douce',
        templateId: 10,
        delayValue: 10,
        delayUnit: 'days',
        condition: 'always',
        active: true,
        retroactive: false,
        note: 'Rappel +10 jours',
      },
    ],
  },
];

export const DEFAULT_CAMPAIGNS: ProspectionCampaign[] = [
  {
    id: 'camp_pharmacie_nord_loire',
    name: 'Pharmacie Nord-Loire',
    parcoursId: 'parcours_pharmacie',
    description: 'Prospection ciblée officines secteur Nord-Loire',
    active: true,
    createdAt: new Date().toISOString(),
  },
];

// Fallback mémoire si hors environnement Monday Code (tests locaux)
const memoryFallback = new Map<string, unknown>();
let secureStorageSingleton: InstanceType<typeof SecureStorage> | null | undefined = undefined;

function getSecureStorage(): InstanceType<typeof SecureStorage> | null {
  if (secureStorageSingleton !== undefined) return secureStorageSingleton;
  try {
    secureStorageSingleton = new SecureStorage();
    return secureStorageSingleton;
  } catch {
    secureStorageSingleton = null;
    logger.warn('SecureStorage indisponible hors Monday Code : bascule sur stockage mémoire local');
    return null;
  }
}

async function kvGet<T>(key: string): Promise<T | null> {
  const storage = getSecureStorage();
  if (storage) {
    try {
      const val = await storage.get<T>(key);
      if (val !== null && val !== undefined) return val;
      return null;
    } catch (err) {
      logger.warn('SecureStorage.get fallback mémoire', {
        key,
        error: err instanceof Error ? err.message : 'unknown',
      });
    }
  }
  return (memoryFallback.get(key) as T) ?? null;
}

async function kvSet(key: string, value: Record<string, unknown>): Promise<void> {
  memoryFallback.set(key, value);
  const storage = getSecureStorage();
  if (storage) {
    try {
      await storage.set(key, value as any);
    } catch (err) {
      logger.error('SecureStorage.set échec', {
        key,
        error: err instanceof Error ? err.message : 'unknown',
      });
    }
  }
}

// File d'attente séquentielle pour éviter toute collision d'écriture concurrente (ex: webhooks simultanés)
let writeChain: Promise<void> = Promise.resolve();
export function withStoreLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeChain.then(fn, fn);
  writeChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

// Cache mémoire write-through court (30 s) pour éviter de relire SecureStorage à chaque appel
const STORE_CACHE_TTL_MS = 30_000;
let parcoursMemCache: { ts: number; data: ProspectionParcours[] } | null = null;
let campaignsMemCache: { ts: number; data: ProspectionCampaign[] } | null = null;
let contactsMemCache: { ts: number; data: Record<string, ContactCampaignMeta> } | null = null;

export async function loadParcoursList(forceRefresh = false): Promise<ProspectionParcours[]> {
  if (!forceRefresh && parcoursMemCache && Date.now() - parcoursMemCache.ts < STORE_CACHE_TTL_MS) {
    return parcoursMemCache.data;
  }
  const raw = await kvGet<{ parcours?: ProspectionParcours[] }>(KEY_PARCOURS);
  const result =
    raw && Array.isArray(raw.parcours) && raw.parcours.length > 0 ? raw.parcours : DEFAULT_PARCOURS;
  parcoursMemCache = { ts: Date.now(), data: result };
  return result;
}

export async function saveParcoursList(parcours: ProspectionParcours[]): Promise<ProspectionParcours[]> {
  const sanitized: ProspectionParcours[] = parcours.map((p, idx) => ({
    id: String(p.id || `parcours_${Date.now()}_${idx}`).trim(),
    name: String(p.name || 'Parcours sans nom').trim(),
    sectorTag: String(p.sectorTag || '').trim(),
    description: p.description ? String(p.description).trim() : '',
    active: p.active !== false,
    updatedAt: new Date().toISOString(),
    steps: (Array.isArray(p.steps) ? p.steps : []).map((st, sIdx) => ({
      id: String(st.id || `st_${Date.now()}_${idx}_${sIdx}`).trim(),
      label: String(st.label || `Étape ${sIdx + 1}`).trim(),
      templateId:
        typeof st.templateId === 'number' && Number.isFinite(st.templateId) && st.templateId > 0
          ? st.templateId
          : null,
      delayValue: Math.max(0, Number(st.delayValue) || 0),
      delayUnit: st.delayUnit === 'weeks' || st.delayUnit === 'months' ? st.delayUnit : 'days',
      condition:
        st.condition === 'if_not_opened' ||
        st.condition === 'if_not_clicked' ||
        st.condition === 'if_opened'
          ? st.condition
          : 'always',
      active: st.active !== false,
      retroactive: Boolean(st.retroactive),
      note: st.note ? String(st.note).trim() : '',
    })),
  }));
  await kvSet(KEY_PARCOURS, { parcours: sanitized, updatedAt: new Date().toISOString() });
  parcoursMemCache = { ts: Date.now(), data: sanitized };
  return sanitized;
}

export async function loadCampaignsList(forceRefresh = false): Promise<ProspectionCampaign[]> {
  if (!forceRefresh && campaignsMemCache && Date.now() - campaignsMemCache.ts < STORE_CACHE_TTL_MS) {
    return campaignsMemCache.data;
  }
  const raw = await kvGet<{ campaigns?: ProspectionCampaign[] }>(KEY_CAMPAIGNS);
  const result =
    raw && Array.isArray(raw.campaigns) && raw.campaigns.length > 0 ? raw.campaigns : DEFAULT_CAMPAIGNS;
  campaignsMemCache = { ts: Date.now(), data: result };
  return result;
}

export async function saveCampaignsList(campaigns: ProspectionCampaign[]): Promise<ProspectionCampaign[]> {
  const sanitized: ProspectionCampaign[] = campaigns.map((c, idx) => ({
    id: String(c.id || `camp_${Date.now()}_${idx}`).trim(),
    name: String(c.name || 'Campagne').trim(),
    parcoursId: String(c.parcoursId || 'parcours_pharmacie').trim(),
    description: c.description ? String(c.description).trim() : '',
    active: c.active !== false,
    createdAt: c.createdAt || new Date().toISOString(),
  }));
  await kvSet(KEY_CAMPAIGNS, { campaigns: sanitized, updatedAt: new Date().toISOString() });
  campaignsMemCache = { ts: Date.now(), data: sanitized };
  return sanitized;
}

export async function loadContactsMap(forceRefresh = false): Promise<Record<string, ContactCampaignMeta>> {
  if (!forceRefresh && contactsMemCache && Date.now() - contactsMemCache.ts < STORE_CACHE_TTL_MS) {
    return structuredClone(contactsMemCache.data);
  }
  const meta = await kvGet<{ chunkCount?: number }>(KEY_CONTACTS_META);
  const chunkCount = Math.max(0, Number(meta?.chunkCount) || 0);
  if (chunkCount === 0) {
    contactsMemCache = { ts: Date.now(), data: {} };
    return {};
  }

  const chunkIndices = Array.from({ length: chunkCount }, (_, i) => i);
  const chunkList = await Promise.all(
    chunkIndices.map((i) =>
      kvGet<{ contacts?: Record<string, ContactCampaignMeta> }>(`${KEY_CONTACTS_CHUNK_PREFIX}${i}`)
    )
  );
  const merged: Record<string, ContactCampaignMeta> = {};
  for (const chunk of chunkList) {
    if (chunk?.contacts && typeof chunk.contacts === 'object') {
      Object.assign(merged, chunk.contacts);
    }
  }
  contactsMemCache = { ts: Date.now(), data: structuredClone(merged) };
  return merged;
}

export async function saveContactsMap(contacts: Record<string, ContactCampaignMeta>): Promise<void> {
  const entries = Object.entries(contacts);
  const chunks: Array<Record<string, ContactCampaignMeta>> = [];
  let current: Record<string, ContactCampaignMeta> = {};
  let currentSize = 2;

  for (const [id, val] of entries) {
    const entrySize = JSON.stringify(val).length + id.length + 6;
    if (currentSize + entrySize > MAX_CHUNK_CHARS && Object.keys(current).length > 0) {
      chunks.push(current);
      current = {};
      currentSize = 2;
    }
    current[id] = val;
    currentSize += entrySize;
  }
  if (Object.keys(current).length > 0 || chunks.length === 0) {
    chunks.push(current);
  }

  await Promise.all(
    chunks.map((c, i) => kvSet(`${KEY_CONTACTS_CHUNK_PREFIX}${i}`, { contacts: c }))
  );
  await kvSet(KEY_CONTACTS_META, { chunkCount: chunks.length, updatedAt: new Date().toISOString() });
  contactsMemCache = { ts: Date.now(), data: structuredClone(contacts) };
}

export async function upsertContactMeta(
  itemId: string,
  patch: Partial<ContactCampaignMeta> & { boardId?: string }
): Promise<ContactCampaignMeta> {
  return withStoreLock(async () => {
    const map = await loadContactsMap();
    const existing = map[itemId];
    const now = new Date().toISOString();
    const next: ContactCampaignMeta = {
      itemId,
      boardId: patch.boardId || existing?.boardId || '5107444289',
      campaignId: patch.campaignId !== undefined ? patch.campaignId : existing?.campaignId,
      parcoursId: patch.parcoursId !== undefined ? patch.parcoursId : existing?.parcoursId,
      company: patch.company !== undefined ? patch.company : existing?.company,
      contactName: patch.contactName !== undefined ? patch.contactName : existing?.contactName,
      email: patch.email !== undefined ? patch.email : existing?.email,
      phone: patch.phone !== undefined ? patch.phone : existing?.phone,
      notes: patch.notes !== undefined ? patch.notes : existing?.notes,
      goActive: patch.goActive !== undefined ? patch.goActive : existing?.goActive ?? false,
      goStartedAt: patch.goStartedAt !== undefined ? patch.goStartedAt : existing?.goStartedAt,
      contactedCommercial:
        patch.contactedCommercial !== undefined
          ? patch.contactedCommercial
          : existing?.contactedCommercial ?? false,
      contactedAt: patch.contactedAt !== undefined ? patch.contactedAt : existing?.contactedAt,
      contactedBy: patch.contactedBy !== undefined ? patch.contactedBy : existing?.contactedBy,
      stepStates: patch.stepStates
        ? { ...(existing?.stepStates || {}), ...patch.stepStates }
        : existing?.stepStates || {},
      updatedAt: now,
    };
    map[itemId] = next;
    await saveContactsMap(map);
    return next;
  });
}

export async function upsertManyContactsMeta(
  patches: Array<Partial<ContactCampaignMeta> & { itemId: string; boardId?: string }>
): Promise<ContactCampaignMeta[]> {
  return withStoreLock(async () => {
    const map = await loadContactsMap();
    const now = new Date().toISOString();
    const results: ContactCampaignMeta[] = [];

    for (const patch of patches) {
      const itemId = String(patch.itemId).trim();
      if (!itemId) continue;
      const existing = map[itemId];
      const next: ContactCampaignMeta = {
        itemId,
        boardId: patch.boardId || existing?.boardId || '5107444289',
        campaignId: patch.campaignId !== undefined ? patch.campaignId : existing?.campaignId,
        parcoursId: patch.parcoursId !== undefined ? patch.parcoursId : existing?.parcoursId,
        company: patch.company !== undefined ? patch.company : existing?.company,
        contactName: patch.contactName !== undefined ? patch.contactName : existing?.contactName,
        email: patch.email !== undefined ? patch.email : existing?.email,
        phone: patch.phone !== undefined ? patch.phone : existing?.phone,
        notes: patch.notes !== undefined ? patch.notes : existing?.notes,
        onboardingParams:
          patch.onboardingParams !== undefined
            ? { ...(existing?.onboardingParams || {}), ...patch.onboardingParams }
            : existing?.onboardingParams,
        goActive: patch.goActive !== undefined ? patch.goActive : existing?.goActive ?? false,
        goStartedAt: patch.goStartedAt !== undefined ? patch.goStartedAt : existing?.goStartedAt,
        contactedCommercial:
          patch.contactedCommercial !== undefined
            ? patch.contactedCommercial
            : existing?.contactedCommercial ?? false,
        contactedAt: patch.contactedAt !== undefined ? patch.contactedAt : existing?.contactedAt,
        contactedBy: patch.contactedBy !== undefined ? patch.contactedBy : existing?.contactedBy,
        stepStates: patch.stepStates
          ? { ...(existing?.stepStates || {}), ...patch.stepStates }
          : existing?.stepStates || {},
        updatedAt: now,
      };
      map[itemId] = next;
      results.push(next);
    }

    await saveContactsMap(map);
    return results;
  });
}

/**
 * Met à jour l'état d'une étape précise suite à un webhook Brevo (opened, unique_opened, proxy_open, click, etc.).
 * Identifie l'étape soit via tag `step:<stepId>`, soit via `messageId` (ou la dernière étape envoyée du contact).
 */
export async function recordWebhookStepEvent(input: {
  boardId: string;
  itemId: string;
  stepId?: string;
  event: 'opened' | 'click' | 'unsubscribed' | 'hard_bounce';
  link?: string;
  messageId?: string;
  tsIso: string;
}): Promise<boolean> {
  return withStoreLock(async () => {
    const map = await loadContactsMap();
    const existing = map[input.itemId];
    if (!existing) return false;

    let changed = false;

    // Stoppe automatiquement le parcours sur désinscription ou hard bounce
    if (input.event === 'unsubscribed' || input.event === 'hard_bounce') {
      if (existing.goActive) {
        existing.goActive = false;
        changed = true;
      }
    }

    // Résolution de l'étape concernée
    let targetStepId = input.stepId;
    if (!targetStepId && input.messageId) {
      for (const [sid, st] of Object.entries(existing.stepStates || {})) {
        if (st.messageId && st.messageId === input.messageId) {
          targetStepId = sid;
          break;
        }
      }
    }
    if (!targetStepId) {
      // Fallback : étape la plus récemment envoyée
      const sorted = Object.values(existing.stepStates || {})
        .filter((st) => st.sentAt)
        .sort((a, b) => (b.sentAt || '').localeCompare(a.sentAt || ''));
      if (sorted[0]) targetStepId = sorted[0].stepId;
    }

    if (targetStepId && (input.event === 'opened' || input.event === 'click')) {
      const cur: ContactStepState = existing.stepStates[targetStepId] || {
        stepId: targetStepId,
        templateId: 0,
        status: 'sent',
        openCount: 0,
        clickCount: 0,
      };

      if (input.event === 'opened') {
        cur.openCount = (cur.openCount || 0) + 1;
        if (!cur.openedAt) cur.openedAt = input.tsIso;
        if (cur.status !== 'clicked') cur.status = 'opened';
        changed = true;
      } else if (input.event === 'click') {
        cur.clickCount = (cur.clickCount || 0) + 1;
        cur.openCount = Math.max(1, cur.openCount || 0);
        if (!cur.openedAt) cur.openedAt = input.tsIso;
        cur.clickedAt = input.tsIso;
        if (input.link) cur.lastLink = input.link;
        cur.status = 'clicked';
        changed = true;
      }

      existing.stepStates[targetStepId] = cur;
    }

    if (changed) {
      existing.updatedAt = new Date().toISOString();
      map[input.itemId] = existing;
      await saveContactsMap(map);
    }
    return changed;
  });
}
