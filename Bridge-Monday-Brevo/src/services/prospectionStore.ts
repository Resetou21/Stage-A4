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
  updatedAt?: string; // Date de dernière mise à jour de cet e-mail / étape
}

export interface ProspectionParcours {
  id: string;
  name: string;
  folder?: string; // Dossier / catégorie pour l'arborescence (ex: "Onboarding & Clients", "Prospection Secteurs", "Campagnes Ponctuelles")
  sectorTag: string; // Tag métier transmis à Brevo (ex: "Pharmacie")
  description?: string;
  active: boolean;
  steps: ParcoursStep[];
  updatedAt: string;
}

export type CampaignStatus = 'draft' | 'running' | 'completed';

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
  email: string; // Clé unique normalisée (lowercase trim)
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
  callbackDate?: string; // Suivi commercial François ("Quand je rappelle" - YYYY-MM-DD)
  callbackDone?: boolean;
  callbackNote?: string;
  updatedAt?: string;
}

export interface ProspectionCampaign {
  id: string;
  name: string;
  parcoursId: string;
  /** Optionnel : envoi unique (1 seul template Brevo) sans avoir à créer de parcours */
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
const KEY_GROUPS = 'prospection_groups_v1';
const KEY_UNSUBSCRIBED = 'prospection_unsubscribed_v1';
const KEY_SEED_INTERLOCUTEUR_V1 = 'prospection_seed_interlocuteur_v1';
const KEY_CAMP_RECIPS_META_PREFIX = 'prospection_camp_recips_meta_v1_';
const KEY_CAMP_RECIPS_CHUNK_PREFIX = 'prospection_camp_recips_chunk_v1_';
const KEY_CONTACTS_META = 'prospection_contacts_meta_v1';
const KEY_CONTACTS_CHUNK_PREFIX = 'prospection_contacts_chunk_v1_';
const KEY_DIST_LOCK_PREFIX = 'prospection_dist_lock_v1_';
const MAX_CHUNK_CHARS = 95_000;

export const DYNAMIC_CLIENTS_GROUP_ID = 'grp_clients_actifs';

export const DEFAULT_GROUPS: ContactGroup[] = [
  {
    id: DYNAMIC_CLIENTS_GROUP_ID,
    name: 'Clients actifs (Tableau complet chantier)',
    description: 'Synchronisé automatiquement en direct avec Tableau complet chantier (1976599627 · Chantiers en cours). Zéro import à faire.',
    kind: 'dynamic_clients',
    members: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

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

export interface DistributedLockLease {
  key: string;
  token: string;
  expiresAt: number;
}

/**
 * Verrou distribué léger adossé à Monday SecureStorage (bail TTL auto-cicatrisant).
 * Empêche deux instances Cloud Run parallèles d'exécuter au même instant le même `/launch`
 * ou la même passe `runDueProspectionSteps()` (garantie anti-doublon inter-instances).
 */
export async function acquireDistributedLock(
  lockName: string,
  ttlMs: number
): Promise<DistributedLockLease | null> {
  const cleanName = String(lockName || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  if (!cleanName) return null;
  const key = `${KEY_DIST_LOCK_PREFIX}${cleanName}`;
  const now = Date.now();

  const existing = await kvGet<{ token?: string; expiresAt?: number }>(key);
  if (existing && typeof existing.expiresAt === 'number' && existing.expiresAt > now && existing.token) {
    return null;
  }

  const token = `${now.toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  const expiresAt = now + Math.max(1_000, ttlMs);
  await kvSet(key, { token, expiresAt, acquiredAt: new Date(now).toISOString() });

  // Relecture optimiste (CAS) : si une autre instance a écrit au même milliseconde, seule la gagnante continue
  const verify = await kvGet<{ token?: string; expiresAt?: number }>(key);
  if (verify && verify.token && verify.token !== token) {
    return null;
  }

  return { key, token, expiresAt };
}

/**
 * Libère un bail distribué uniquement si nous en sommes encore le propriétaire (évite d'écraser le verrou d'une autre instance).
 */
export async function releaseDistributedLock(lease: DistributedLockLease | null): Promise<void> {
  if (!lease) return;
  try {
    const current = await kvGet<{ token?: string; expiresAt?: number }>(lease.key);
    if (current?.token === lease.token) {
      await kvSet(lease.key, { token: '', expiresAt: 0, releasedAt: new Date().toISOString() });
    }
  } catch (err) {
    logger.warn('Libération verrou distribué ignorée', {
      key: lease.key,
      error: err instanceof Error ? err.message : 'unknown',
    });
  }
}

// Cache mémoire write-through court (30 s) pour éviter de relire SecureStorage à chaque appel
const STORE_CACHE_TTL_MS = 30_000;
let parcoursMemCache: { ts: number; data: ProspectionParcours[] } | null = null;
let campaignsMemCache: { ts: number; data: ProspectionCampaign[] } | null = null;
let groupsMemCache: { ts: number; data: ContactGroup[] } | null = null;
let unsubMemCache: { ts: number; data: Record<string, UnsubscribedRecord> } | null = null;
const campRecipsMemCache = new Map<string, { ts: number; data: Record<string, CampaignRecipientState> }>();
let contactsMemCache: { ts: number; data: Record<string, ContactCampaignMeta> } | null = null;
let interlocuteurSeedChecked = false;

/**
 * Initialisation unique et idempotente (1 seule fois par compte) :
 * crée le parcours partagé « Nouvel / Changement d'interlocuteur » + 2 campagnes brouillons séparées
 * (« Nouvel interlocuteur » et « Changement d'interlocuteur ») pointant sur ce même parcours
 * pour obtenir des statistiques indépendantes tout en ne maintenant qu'un seul parcours.
 * Ne ré-écrase jamais les campagnes existantes et ne recrée jamais une campagne supprimée ensuite.
 */
export async function ensureInterlocuteurPresetsSeeded(): Promise<void> {
  if (interlocuteurSeedChecked) return;
  await withStoreLock(async () => {
    if (interlocuteurSeedChecked) return;
    const marker = await kvGet<{ done?: boolean }>(KEY_SEED_INTERLOCUTEUR_V1);
    if (marker?.done) {
      interlocuteurSeedChecked = true;
      return;
    }

    const nowIso = new Date().toISOString();
    const parcours = await loadParcoursList(true);
    const campaigns = await loadCampaignsList(true);

    const existingInterlocParcours = parcours.find(
      (p) => p.id === 'parcours_interlocuteur' || /interlocuteur/i.test(p.name || '')
    );

    let targetParcoursId = existingInterlocParcours?.id || 'parcours_interlocuteur';
    if (!existingInterlocParcours) {
      const sharedParcours: ProspectionParcours = {
        id: 'parcours_interlocuteur',
        name: "Nouvel / Changement d'interlocuteur",
        folder: 'Onboarding & Clients',
        sectorTag: 'Interlocuteur',
        description:
          "Parcours partagé utilisé à la fois par « Nouvel interlocuteur » et « Changement d'interlocuteur » (stats indépendantes par campagne).",
        active: true,
        updatedAt: nowIso,
        steps: [
          {
            id: 'st_interloc_1',
            label: 'Bienvenue & Présentation Groupe Facility',
            templateId: null,
            delayValue: 0,
            delayUnit: 'days',
            condition: 'always',
            active: true,
            retroactive: false,
            note: "Envoi immédiat lors de l'ajout du contact (associez le template Brevo dans Parcours)",
            updatedAt: nowIso,
          },
          {
            id: 'st_interloc_2',
            label: 'Vos contacts clés & suivi qualité',
            templateId: null,
            delayValue: 7,
            delayUnit: 'days',
            condition: 'always',
            active: true,
            retroactive: false,
            note: 'Rappel J+7 : animatrice de secteur, suivi qualité et interlocuteurs',
            updatedAt: nowIso,
          },
          {
            id: 'st_interloc_3',
            label: 'Point satisfaction & proximité',
            templateId: null,
            delayValue: 21,
            delayUnit: 'days',
            condition: 'always',
            active: true,
            retroactive: false,
            note: 'Suivi J+21 après prise de poste du nouvel interlocuteur',
            updatedAt: nowIso,
          },
        ],
      };
      await saveParcoursList([...parcours, sharedParcours]);
      targetParcoursId = sharedParcours.id;
    }

    const hasNouvel = campaigns.some(
      (c) => c.id === 'camp_nouvel_interlocuteur' || /nouvel\s+interlocuteur/i.test(c.name || '')
    );
    const hasChangement = campaigns.some(
      (c) => c.id === 'camp_changement_interlocuteur' || /changement\s+d['’]interlocuteur/i.test(c.name || '')
    );

    const toAdd: ProspectionCampaign[] = [];
    if (!hasNouvel) {
      toAdd.push({
        id: 'camp_nouvel_interlocuteur',
        name: 'Nouvel interlocuteur',
        parcoursId: targetParcoursId,
        groupIds: [],
        manualContacts: [],
        status: 'draft',
        description:
          "Arrivée d'un nouvel interlocuteur chez un client (ex : M. Durand) — statistiques dédiées, même parcours partagé.",
        active: true,
        createdAt: nowIso,
        updatedAt: nowIso,
        recipientCount: 0,
      });
    }
    if (!hasChangement) {
      toAdd.push({
        id: 'camp_changement_interlocuteur',
        name: "Changement d'interlocuteur",
        parcoursId: targetParcoursId,
        groupIds: [],
        manualContacts: [],
        status: 'draft',
        description:
          "Changement d'interlocuteur sur un chantier existant — statistiques séparées sur le même parcours partagé.",
        active: true,
        createdAt: nowIso,
        updatedAt: nowIso,
        recipientCount: 0,
      });
    }

    if (toAdd.length > 0) {
      await saveCampaignsList([...campaigns, ...toAdd]);
    }

    await kvSet(KEY_SEED_INTERLOCUTEUR_V1, {
      done: true,
      at: nowIso,
      parcoursId: targetParcoursId,
      addedCampaignIds: toAdd.map((c) => c.id),
    });
    interlocuteurSeedChecked = true;
  });
}

export function normalizeEmailKey(raw?: string): string {
  return String(raw || '').trim().toLowerCase();
}

export function dedupeGroupMembers(members: GroupContactEntry[]): GroupContactEntry[] {
  const seen = new Map<string, GroupContactEntry>();
  for (const m of members || []) {
    const email = normalizeEmailKey(m.email);
    if (!email || !email.includes('@')) continue;
    const prev = seen.get(email);
    if (!prev) {
      seen.set(email, {
        ...m,
        id: m.id || email,
        email,
        addedAt: m.addedAt || new Date().toISOString(),
      });
    } else {
      // Fusion intelligente sans doublon (garde le nom/société/tél le plus complet)
      seen.set(email, {
        ...prev,
        name: prev.name || m.name,
        company: prev.company && m.company && !prev.company.includes(m.company)
          ? `${prev.company} · ${m.company}`
          : prev.company || m.company,
        phone: prev.phone || m.phone,
        ville: prev.ville || m.ville,
        animateur: prev.animateur || m.animateur,
        activite: prev.activite || m.activite,
      });
    }
  }
  return Array.from(seen.values());
}

export function computeCampaignStats(
  recipients: Record<string, CampaignRecipientState>,
  unsubMap?: Record<string, UnsubscribedRecord>
): CampaignStatsSummary {
  const list = Object.values(recipients || {});
  let sent = 0;
  let delivered = 0;
  let opened = 0;
  let totalOpens = 0;
  let appleMppOpens = 0;
  let clicked = 0;
  let totalClicks = 0;
  let unsubscribed = 0;
  let spamComplaints = 0;
  let softBounces = 0;
  let hardBounces = 0;
  let bounced = 0;

  for (const r of list) {
    const states = Object.values(r.stepStates || {});
    const hasSent = states.some((s) => s.status === 'sent' || s.status === 'opened' || s.status === 'clicked');
    const isClicked = Boolean(r.clicked || states.some((s) => s.status === 'clicked'));
    const isOpened = Boolean(r.opened || isClicked || states.some((s) => s.status === 'opened'));
    const isHard = Boolean(r.hardBounced || (r.bounced && !r.softBounced) || states.some((s) => s.status === 'error'));
    const isSoft = Boolean(r.softBounced && !isHard);
    const isBounced = isHard || isSoft;
    const isUnsub = Boolean(r.unsubscribed || (unsubMap && unsubMap[normalizeEmailKey(r.email)]?.reason === 'unsubscribed'));
    const isSpam = Boolean(r.spamComplaint);
    const isDelivered = Boolean(r.delivered || isOpened || isClicked || (hasSent && !isBounced));

    const rOpens = states.reduce((acc, s) => acc + (s.openCount || 0), 0);
    const rClicks = states.reduce((acc, s) => acc + (s.clickCount || 0), 0);

    if (hasSent) sent++;
    if (hasSent && isDelivered && !isBounced) delivered++;
    if (isOpened) {
      opened++;
      totalOpens += Math.max(1, rOpens);
      if (r.appleMppOpened) appleMppOpens++;
    }
    if (isClicked) {
      clicked++;
      totalClicks += Math.max(1, rClicks);
    }
    if (hasSent && isUnsub) unsubscribed++;
    if (hasSent && isSpam) spamComplaints++;
    if (hasSent && isSoft) softBounces++;
    if (hasSent && isHard) hardBounces++;
    if (hasSent && isBounced) bounced++;
  }

  return {
    total: list.length,
    sent,
    delivered,
    opened,
    totalOpens,
    appleMppOpens,
    clicked,
    totalClicks,
    unsubscribed,
    spamComplaints,
    bounced,
    softBounces,
    hardBounces,
  };
}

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
  const existingList = await loadParcoursList(false).catch(() => [] as ProspectionParcours[]);
  const existingById = new Map(existingList.map((p) => [p.id, p]));
  const nowIso = new Date().toISOString();

  const sanitized: ProspectionParcours[] = parcours.map((p, idx) => {
    const id = String(p.id || `parcours_${Date.now()}_${idx}`).trim();
    const prevP = existingById.get(id);
    const prevStepsById = new Map((prevP?.steps || []).map((s) => [s.id, s]));

    const steps: ParcoursStep[] = (Array.isArray(p.steps) ? p.steps : []).map((st, sIdx) => {
      const sId = String(st.id || `st_${Date.now()}_${idx}_${sIdx}`).trim();
      const prevSt = prevStepsById.get(sId);
      const nextStepCore = {
        label: String(st.label || `Étape ${sIdx + 1}`).trim(),
        templateId:
          typeof st.templateId === 'number' && Number.isFinite(st.templateId) && st.templateId > 0
            ? st.templateId
            : null,
        delayValue: Math.max(0, Number(st.delayValue) || 0),
        delayUnit: (st.delayUnit === 'weeks' || st.delayUnit === 'months' ? st.delayUnit : 'days') as StepDelayUnit,
        condition: (st.condition === 'if_not_opened' ||
        st.condition === 'if_not_clicked' ||
        st.condition === 'if_opened'
          ? st.condition
          : 'always') as StepCondition,
        active: st.active !== false,
        retroactive: Boolean(st.retroactive),
        note: st.note ? String(st.note).trim() : '',
      };

      const stepChanged =
        !prevSt ||
        prevSt.label !== nextStepCore.label ||
        prevSt.templateId !== nextStepCore.templateId ||
        prevSt.delayValue !== nextStepCore.delayValue ||
        prevSt.delayUnit !== nextStepCore.delayUnit ||
        prevSt.condition !== nextStepCore.condition ||
        prevSt.active !== nextStepCore.active;

      return {
        id: sId,
        ...nextStepCore,
        updatedAt: stepChanged ? nowIso : st.updatedAt || prevSt?.updatedAt || nowIso,
      };
    });

    const cleanName = String(p.name || 'Parcours sans nom').trim();
    const cleanFolder = p.folder ? String(p.folder).trim() : prevP?.folder || '';
    const cleanSectorTag = String(p.sectorTag || '').trim();
    const cleanDesc = p.description ? String(p.description).trim() : '';
    const cleanActive = p.active !== false;

    const parcoursChanged =
      !prevP ||
      prevP.name !== cleanName ||
      (prevP.folder || '') !== cleanFolder ||
      (prevP.sectorTag || '') !== cleanSectorTag ||
      (prevP.description || '') !== cleanDesc ||
      prevP.active !== cleanActive ||
      prevP.steps.length !== steps.length ||
      steps.some((st, i) => prevP.steps[i]?.id !== st.id || st.updatedAt === nowIso);

    return {
      id,
      name: cleanName,
      folder: cleanFolder,
      sectorTag: cleanSectorTag,
      description: cleanDesc,
      active: cleanActive,
      updatedAt: parcoursChanged ? nowIso : p.updatedAt || prevP?.updatedAt || nowIso,
      steps,
    };
  });
  await kvSet(KEY_PARCOURS, { parcours: sanitized, updatedAt: nowIso });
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
  const nowIso = new Date().toISOString();
  const sanitized: ProspectionCampaign[] = campaigns.map((c, idx) => ({
    id: String(c.id || `camp_${Date.now()}_${idx}`).trim(),
    name: String(c.name || 'Campagne').trim(),
    parcoursId: String(c.parcoursId || (c.directTemplateId ? '__direct__' : 'parcours_pharmacie')).trim(),
    ...(typeof c.directTemplateId === 'number' && Number.isFinite(c.directTemplateId) && c.directTemplateId > 0
      ? { directTemplateId: Math.floor(c.directTemplateId) }
      : {}),
    groupIds: Array.isArray(c.groupIds) ? Array.from(new Set(c.groupIds.map((g) => String(g).trim()).filter(Boolean))) : [],
    manualContacts: Array.isArray(c.manualContacts) ? dedupeGroupMembers(c.manualContacts) : [],
    status: c.status === 'running' || c.status === 'completed' || c.status === 'draft' ? c.status : 'draft',
    description: c.description ? String(c.description).trim() : '',
    active: c.active !== false,
    launchedAt: c.launchedAt,
    completedAt: c.completedAt,
    createdAt: c.createdAt || nowIso,
    updatedAt: nowIso,
    recipientCount: typeof c.recipientCount === 'number' ? c.recipientCount : undefined,
    stats: c.stats,
  }));
  await kvSet(KEY_CAMPAIGNS, { campaigns: sanitized, updatedAt: nowIso });
  campaignsMemCache = { ts: Date.now(), data: sanitized };
  return sanitized;
}

export async function loadGroupsList(forceRefresh = false): Promise<ContactGroup[]> {
  if (!forceRefresh && groupsMemCache && Date.now() - groupsMemCache.ts < STORE_CACHE_TTL_MS) {
    return groupsMemCache.data;
  }
  const raw = await kvGet<{ groups?: ContactGroup[] }>(KEY_GROUPS);
  const stored = raw && Array.isArray(raw.groups) ? raw.groups : [];
  const hasDynamic = stored.some((g) => g.id === DYNAMIC_CLIENTS_GROUP_ID);
  const result = hasDynamic ? stored : [DEFAULT_GROUPS[0], ...stored];
  groupsMemCache = { ts: Date.now(), data: result };
  return result;
}

export async function saveGroupsList(groups: ContactGroup[]): Promise<ContactGroup[]> {
  const nowIso = new Date().toISOString();
  const incomingDynamic = (groups || []).find(
    (g) => g.id === DYNAMIC_CLIENTS_GROUP_ID || g.kind === 'dynamic_clients'
  );
  // Sur le groupe dynamique Clients actifs, on ne persiste QUE les contacts ajoutés à la main / Excel
  // (hors chantiers live Monday `1976599627`, qui sont toujours relus en direct).
  const dynamicExtraMembers = dedupeGroupMembers(
    (incomingDynamic?.members || []).filter((m) => String(m.sourceBoardId || '') !== '1976599627')
  );
  const dynamicGroup: ContactGroup = {
    ...DEFAULT_GROUPS[0],
    members: dynamicExtraMembers,
    updatedAt: nowIso,
  };
  const staticOnly = (groups || [])
    .filter((g) => g.id !== DYNAMIC_CLIENTS_GROUP_ID && g.kind !== 'dynamic_clients')
    .map((g, idx) => ({
      id: String(g.id || `grp_${Date.now().toString(36)}_${idx}`).trim(),
      name: String(g.name || 'Groupe sans nom').trim(),
      description: g.description ? String(g.description).trim() : '',
      kind: 'static' as const,
      members: dedupeGroupMembers(g.members || []),
      createdAt: g.createdAt || nowIso,
      updatedAt: nowIso,
    }));
  const full = [dynamicGroup, ...staticOnly];
  await kvSet(KEY_GROUPS, { groups: full, updatedAt: nowIso });
  groupsMemCache = { ts: Date.now(), data: full };
  return full;
}

export async function loadUnsubscribedMap(forceRefresh = false): Promise<Record<string, UnsubscribedRecord>> {
  if (!forceRefresh && unsubMemCache && Date.now() - unsubMemCache.ts < STORE_CACHE_TTL_MS) {
    return structuredClone(unsubMemCache.data);
  }
  const raw = await kvGet<{ map?: Record<string, UnsubscribedRecord> }>(KEY_UNSUBSCRIBED);
  const data = raw?.map && typeof raw.map === 'object' ? raw.map : {};
  unsubMemCache = { ts: Date.now(), data: structuredClone(data) };
  return data;
}

export async function recordUnsubscribedEmail(
  rawEmail: string,
  reason: 'unsubscribed' | 'hard_bounce',
  campaignId?: string
): Promise<void> {
  const email = normalizeEmailKey(rawEmail);
  if (!email || !email.includes('@')) return;
  await withStoreLock(async () => {
    const map = await loadUnsubscribedMap(true);
    map[email] = {
      email,
      reason,
      at: new Date().toISOString(),
      ...(campaignId ? { campaignId } : {}),
    };
    await kvSet(KEY_UNSUBSCRIBED, { map, updatedAt: new Date().toISOString() });
    unsubMemCache = { ts: Date.now(), data: structuredClone(map) };
  });
}

export async function clearUnsubscribedEmail(rawEmail: string): Promise<Record<string, UnsubscribedRecord>> {
  const email = normalizeEmailKey(rawEmail);
  return withStoreLock(async () => {
    const map = await loadUnsubscribedMap(true);
    delete map[email];
    await kvSet(KEY_UNSUBSCRIBED, { map, updatedAt: new Date().toISOString() });
    unsubMemCache = { ts: Date.now(), data: structuredClone(map) };
    return map;
  });
}

export async function loadCampaignRecipients(
  campaignId: string,
  forceRefresh = false
): Promise<Record<string, CampaignRecipientState>> {
  const cid = String(campaignId || '').trim();
  if (!cid) return {};
  const cached = campRecipsMemCache.get(cid);
  if (!forceRefresh && cached && Date.now() - cached.ts < STORE_CACHE_TTL_MS) {
    return structuredClone(cached.data);
  }
  const meta = await kvGet<{ chunkCount?: number }>(`${KEY_CAMP_RECIPS_META_PREFIX}${cid}`);
  const chunkCount = Math.max(0, Number(meta?.chunkCount) || 0);
  if (chunkCount === 0) {
    campRecipsMemCache.set(cid, { ts: Date.now(), data: {} });
    return {};
  }
  const indices = Array.from({ length: chunkCount }, (_, i) => i);
  const chunks = await Promise.all(
    indices.map((i) =>
      kvGet<{ recipients?: Record<string, CampaignRecipientState> }>(`${KEY_CAMP_RECIPS_CHUNK_PREFIX}${cid}_${i}`)
    )
  );
  const merged: Record<string, CampaignRecipientState> = {};
  for (const ch of chunks) {
    if (ch?.recipients && typeof ch.recipients === 'object') {
      Object.assign(merged, ch.recipients);
    }
  }
  campRecipsMemCache.set(cid, { ts: Date.now(), data: structuredClone(merged) });
  return merged;
}

export async function saveCampaignRecipients(
  campaignId: string,
  recipients: Record<string, CampaignRecipientState>
): Promise<void> {
  const cid = String(campaignId || '').trim();
  if (!cid) return;
  const entries = Object.entries(recipients);
  const chunks: Array<Record<string, CampaignRecipientState>> = [];
  let current: Record<string, CampaignRecipientState> = {};
  let currentSize = 2;

  for (const [key, val] of entries) {
    const entrySize = JSON.stringify(val).length + key.length + 6;
    if (currentSize + entrySize > MAX_CHUNK_CHARS && Object.keys(current).length > 0) {
      chunks.push(current);
      current = {};
      currentSize = 2;
    }
    current[key] = val;
    currentSize += entrySize;
  }
  if (Object.keys(current).length > 0 || chunks.length === 0) {
    chunks.push(current);
  }

  await Promise.all(
    chunks.map((c, i) => kvSet(`${KEY_CAMP_RECIPS_CHUNK_PREFIX}${cid}_${i}`, { recipients: c }))
  );
  await kvSet(`${KEY_CAMP_RECIPS_META_PREFIX}${cid}`, {
    chunkCount: chunks.length,
    updatedAt: new Date().toISOString(),
  });
  campRecipsMemCache.set(cid, { ts: Date.now(), data: structuredClone(recipients) });
}

export async function recordCampaignWebhookEvent(input: {
  campaignId?: string;
  email?: string;
  stepId?: string;
  event: 'delivered' | 'opened' | 'click' | 'unsubscribed' | 'hard_bounce' | 'soft_bounce';
  isAppleMpp?: boolean;
  isSpam?: boolean;
  link?: string;
  messageId?: string;
  tsIso: string;
}): Promise<boolean> {
  const emailKey = normalizeEmailKey(input.email);

  // Toujours enregistrer les désabonnements/hard bounces au niveau global pour les remonter dans tous les groupes !
  if (emailKey && (input.event === 'unsubscribed' || input.event === 'hard_bounce')) {
    await recordUnsubscribedEmail(emailKey, input.event, input.campaignId);
  }

  if (!input.campaignId) return false;
  const cid = String(input.campaignId).trim();

  return withStoreLock(async () => {
    const map = await loadCampaignRecipients(cid, false);
    let targetKey = emailKey && map[emailKey] ? emailKey : '';

    if (!targetKey && input.messageId) {
      for (const [ek, r] of Object.entries(map)) {
        if (Object.values(r.stepStates || {}).some((st) => st.messageId === input.messageId)) {
          targetKey = ek;
          break;
        }
      }
    }
    if (!targetKey) return false;

    const rec = map[targetKey];
    let changed = false;

    if (input.event === 'delivered' && !rec.delivered) {
      rec.delivered = true;
      changed = true;
    } else if (input.event === 'opened') {
      rec.delivered = true;
      rec.opened = true;
      if (input.isAppleMpp) rec.appleMppOpened = true;
      changed = true;
    } else if (input.event === 'click') {
      rec.delivered = true;
      rec.opened = true;
      rec.clicked = true;
      changed = true;
    } else if (input.event === 'unsubscribed') {
      rec.unsubscribed = true;
      if (input.isSpam) rec.spamComplaint = true;
      rec.goActive = false;
      changed = true;
    } else if (input.event === 'soft_bounce') {
      rec.bounced = true;
      rec.softBounced = true;
      changed = true;
    } else if (input.event === 'hard_bounce') {
      rec.bounced = true;
      rec.hardBounced = true;
      rec.goActive = false;
      changed = true;
    }

    let stepId = input.stepId;
    if (!stepId && input.messageId) {
      for (const [sid, st] of Object.entries(rec.stepStates || {})) {
        if (st.messageId === input.messageId) {
          stepId = sid;
          break;
        }
      }
    }
    if (!stepId) {
      const latest = Object.values(rec.stepStates || {})
        .filter((s) => s.sentAt)
        .sort((a, b) => (b.sentAt || '').localeCompare(a.sentAt || ''))[0];
      if (latest) stepId = latest.stepId;
    }

    if (stepId && (input.event === 'opened' || input.event === 'click')) {
      const st: ContactStepState = rec.stepStates[stepId] || {
        stepId,
        templateId: 0,
        status: 'sent',
        openCount: 0,
        clickCount: 0,
      };
      if (input.event === 'opened') {
        st.openCount = (st.openCount || 0) + 1;
        if (!st.openedAt) st.openedAt = input.tsIso;
        if (st.status !== 'clicked') st.status = 'opened';
      } else if (input.event === 'click') {
        st.clickCount = (st.clickCount || 0) + 1;
        st.openCount = Math.max(1, st.openCount || 0);
        if (!st.openedAt) st.openedAt = input.tsIso;
        st.clickedAt = input.tsIso;
        if (input.link) st.lastLink = input.link;
        st.status = 'clicked';
      }
      rec.stepStates[stepId] = st;
      changed = true;
    }

    if (changed) {
      rec.updatedAt = new Date().toISOString();
      map[targetKey] = rec;
      await saveCampaignRecipients(cid, map);

      // Mettre à jour le résumé stats sur la campagne
      const camps = await loadCampaignsList(false);
      const cIdx = camps.findIndex((c) => c.id === cid);
      if (cIdx >= 0) {
        const unsubMap = await loadUnsubscribedMap(false);
        camps[cIdx] = {
          ...camps[cIdx],
          recipientCount: Object.keys(map).length,
          stats: computeCampaignStats(map, unsubMap),
        };
        await saveCampaignsList(camps);
      }
    }
    return changed;
  });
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
    const map = await loadContactsMap(true);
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
    const map = await loadContactsMap(true);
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
    const map = await loadContactsMap(true);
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
