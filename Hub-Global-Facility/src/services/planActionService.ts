import { buildMentionHtmlBody, fetchMondayUsers, MondayDirectoryUser, notifyMentionedUsers } from './inboxService';
import { BREVO_BRIDGE_URL } from './brevoCampaignService';
import { bridgeFetch } from './bridgeFetch';
import {
  doesActionMatchPerson,
  doesActionMatchSingleName,
  encodeActionDemandeur,
  encodeOneOnOnePilote,
  formatMondayGraphError,
  isValidMondayDate,
  normalizeActionTitleAndDescription,
  normStr,
  parseActionDemandeur,
  parseOneOnOnePilote,
  sanitizeMondayText,
} from './planActionUtils';

export {
  doesActionMatchPerson,
  doesActionMatchSingleName,
  encodeActionDemandeur,
  normalizeActionTitleAndDescription,
  normStr,
};

export const BOARD_PLAN_ACTION_ID = 5110263163;
export const BOARD_PLAN_ACTION_URL = `https://groupefacility.monday.com/boards/${BOARD_PLAN_ACTION_ID}`;

export const PLAN_ACTION_COLS = {
  service: 'color_mma237hp',
  statut: 'color_mma2b7da',
  priorite: 'color_mma2p2hs',
  responsable: 'multiple_person_mma22xhe',
  pilote: 'text_mma2tv0n',
  demandeur: 'text_mma29htz',
  echeance: 'date_mma25xk4',
  avancement: 'long_text_mma2z2gt',
  dateCloture: 'date_mma2ecdb',
  fichiers: 'file_mma2qth9',
} as const;

export const PLAN_ACTION_GROUPS = {
  todo: 'topics',
  inProgress: 'group_mma2gdv7',
  blocked: 'group_mma21qm6',
  done: 'group_mma2zcbh',
  oneOnOne: 'group_mma2xwz3',
} as const;

export type PlanActionServiceName = string;

export type PlanActionStatus =
  | 'À faire'
  | 'En cours'
  | 'En attente / Bloqué'
  | 'Fait';

export type PlanActionPriority = 'Urgente' | 'Haute' | 'Normale' | 'Basse';

export interface ServiceMeta {
  value: string;
  shortLabel: string;
  color: string;
  bg: string;
  border: string;
  emoji: string;
}

export interface PlanActionDirectoryUser extends MondayDirectoryUser {
  title?: string;
  photoThumb?: string;
  rawMondayName?: string;
}

export const CORE_PLAN_ACTION_SERVICES: ServiceMeta[] = [
  { value: 'Responsable de secteur', shortLabel: 'Resp. secteur', color: '#0284C7', bg: '#F0F9FF', border: '#BAE6FD', emoji: '🗺️' },
  { value: 'Exploitation', shortLabel: 'Exploitation', color: '#0E7490', bg: '#ECFEFF', border: '#A5F3FC', emoji: '🏢' },
  { value: 'RH', shortLabel: 'RH', color: '#0F766E', bg: '#F0FDFA', border: '#99F6E4', emoji: '👥' },
  { value: 'QHSE', shortLabel: 'QHSE', color: '#047857', bg: '#ECFDF5', border: '#A7F3D0', emoji: '🛡️' },
  { value: 'Commercial', shortLabel: 'Commercial', color: '#B45309', bg: '#FFFBEB', border: '#FDE68A', emoji: '💼' },
  { value: 'Communication', shortLabel: 'Communication', color: '#C2410C', bg: '#FFF7ED', border: '#FED7AA', emoji: '📣' },
  { value: 'Facturation / Compta', shortLabel: 'Facturation', color: '#1B4565', bg: '#EBF6FC', border: '#BAE6FD', emoji: '💶' },
  { value: 'Plannings', shortLabel: 'Plannings', color: '#1D4ED8', bg: '#EFF6FF', border: '#BFDBFE', emoji: '📅' },
  { value: 'Magasin', shortLabel: 'Magasin', color: '#7E22CE', bg: '#FAF5FF', border: '#E9D5FF', emoji: '📦' },
  { value: 'Parc véhicules', shortLabel: 'Parc véhicules', color: '#0B2D48', bg: '#EBF6FC', border: '#BAE6FD', emoji: '🚗' },
  { value: 'Parc matériel', shortLabel: 'Parc matériel', color: '#0369A1', bg: '#F0F9FF', border: '#BAE6FD', emoji: '🔧' },
  { value: 'Informatique / IT', shortLabel: 'Informatique', color: '#4338CA', bg: '#EEF2FF', border: '#C7D2FE', emoji: '💻' },
  { value: 'Direction / Autre', shortLabel: 'Direction', color: '#475569', bg: '#F8FAFC', border: '#CBD5E1', emoji: '🏛️' },
];

const EXTRA_SERVICE_PALETTE = [
  { color: '#0E7490', bg: '#ECFEFF', border: '#A5F3FC', emoji: '✨' },
  { color: '#4338CA', bg: '#EEF2FF', border: '#C7D2FE', emoji: '🧩' },
  { color: '#047857', bg: '#ECFDF5', border: '#A7F3D0', emoji: '🛡️' },
  { color: '#B45309', bg: '#FFFBEB', border: '#FDE68A', emoji: '📊' },
  { color: '#BE185D', bg: '#FDF2F8', border: '#FBCFE8', emoji: '📌' },
  { color: '#334155', bg: '#F1F5F9', border: '#CBD5E1', emoji: '🏢' },
];

export const PLAN_ACTION_STATUSES: Array<{
  value: PlanActionStatus;
  shortLabel: string;
  color: string;
  bg: string;
  border: string;
  dot: string;
}> = [
  { value: 'À faire', shortLabel: 'À faire', color: '#475569', bg: '#F1F5F9', border: '#CBD5E1', dot: '#64748B' },
  { value: 'En cours', shortLabel: 'En cours', color: '#0369A1', bg: '#E0F2FE', border: '#7DD3FC', dot: '#0284C7' },
  { value: 'En attente / Bloqué', shortLabel: 'Bloqué', color: '#B45309', bg: '#FEF3C7', border: '#FCD34D', dot: '#D97706' },
  { value: 'Fait', shortLabel: 'Fait', color: '#047857', bg: '#D1FAE5', border: '#6EE7B7', dot: '#10B981' },
];

export const PLAN_ACTION_PRIORITIES: Array<{
  value: PlanActionPriority;
  color: string;
  bg: string;
  border: string;
  rank: number;
}> = [
  { value: 'Urgente', color: '#B91C1C', bg: '#FEF2F2', border: '#FECACA', rank: 0 },
  { value: 'Haute', color: '#C2410C', bg: '#FFF7ED', border: '#FED7AA', rank: 1 },
  { value: 'Normale', color: '#0369A1', bg: '#F0F9FF', border: '#BAE6FD', rank: 2 },
  { value: 'Basse', color: '#64748B', bg: '#F8FAFC', border: '#E2E8F0', rank: 3 },
];

export const ONE_ON_ONE_FREQUENCIES = [
  'Hebdomadaire',
  'Tous les 15 jours',
  'Mensuel',
  'À la demande',
];

export interface PlanActionAttachment {
  id: string;
  name: string;
  url: string;
  extension: string;
  sizeBytes?: number;
}

export interface PlanActionUpdateEntry {
  id: string;
  body: string;
  textBody: string;
  createdAt: string;
  creatorId: string;
  creatorName: string;
}

export interface PlanActionItem {
  id: string;
  name: string;
  groupId: string;
  groupTitle: string;
  service: string;
  statut: PlanActionStatus;
  priorite: PlanActionPriority;
  responsableIds: string[];
  responsableNames: string;
  pilote: string;
  demandeur: string;
  groupTag: string;
  echeance: string;
  avancement: string;
  dateCloture: string;
  createdAt: string;
  updatedAt: string;
  updates: PlanActionUpdateEntry[];
  attachments: PlanActionAttachment[];
  displayOwner: string;
  ownerTokens: string[];
  isDone: boolean;
  isBlocked: boolean;
  isOverdue: boolean;
  isDueSoon: boolean;
  daysUntilDue: number | null;
}

export interface OneOnOnePerson {
  id: string;
  name: string;
  service: string;
  personIds: string[];
  personMondayNames: string;
  frequence: string;
  isGroup: boolean;
  memberNames: string[];
  customEmail: string;
  suiviPar: string;
  prochainPoint: string;
  dernierPoint: string;
  notes: string;
  attachments: PlanActionAttachment[];
  updates: PlanActionUpdateEntry[];
  daysUntilNext: number | null;
  isMeetingDue: boolean;
}

export interface PlanActionFetchResult {
  accessDenied: boolean;
  boardName: string;
  items: PlanActionItem[];
  peopleMeetings: OneOnOnePerson[];
  availableServices: ServiceMeta[];
  boardSubscribers: PlanActionDirectoryUser[];
  directoryUsers: PlanActionDirectoryUser[];
}

export interface PlanActionInput {
  name: string;
  service: string;
  statut: PlanActionStatus;
  priorite: PlanActionPriority;
  responsableIds?: string[];
  pilote: string;
  demandeur: string;
  groupTag?: string;
  echeance: string;
  avancement: string;
}

export interface OneOnOneInput {
  name: string;
  service: string;
  personIds?: string[];
  memberNames?: string[];
  customEmail?: string;
  frequence: string;
  suiviPar?: string;
  prochainPoint: string;
  dernierPoint?: string;
  notes: string;
}

export function getTodayLocalIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysLocalIso(days: number, fromIso?: string): string {
  let base: Date;
  if (fromIso && /^\d{4}-\d{2}-\d{2}$/.test(fromIso)) {
    const [y, m, d] = fromIso.split('-').map(Number);
    base = new Date(y, m - 1, d);
  } else {
    const now = new Date();
    base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }
  base.setDate(base.getDate() + days);
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const d = String(base.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function suggestNextMeetingIso(frequence: string): string {
  const f = normStr(frequence);
  if (f.includes('15') || f.includes('bi') || f.includes('quinz')) return addDaysLocalIso(14);
  if (f.includes('mens') || f.includes('mois')) return addDaysLocalIso(30);
  if (f.includes('demande') || f.includes('ponct')) return '';
  return addDaysLocalIso(7);
}

export function diffDaysFromToday(isoDate: string): number | null {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return null;
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  const target = new Date(y, m - 1, d);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}

export function formatShortFrDate(isoDate: string): string {
  if (!isoDate) return '—';
  const clean = isoDate.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return isoDate;
  const [y, m, d] = clean.split('-');
  return `${d}/${m}/${y}`;
}

export function formatWeekdayShortFr(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return 'Non planifié';
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: 'short' });
}

export function formatDateTimeFr(isoStr: string): string {
  if (!isoStr) return '';
  try {
    const dt = new Date(isoStr);
    if (Number.isNaN(dt.getTime())) return isoStr;
    return dt.toLocaleString('fr-FR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return isoStr;
  }
}

/**
 * Harmonise proprement les noms bruts de Monday (ex. "RIVIERE" -> "Vincent RIVIÈRE",
 * "le mauff Christophe" -> "Christophe Le Mauff", "natacha thomas" -> "Natacha Thomas")
 * tout en restant 100 % piloté en direct par l'annuaire Monday.
 */
export function prettifyMondayUserName(rawName: string, email = ''): string {
  const em = (email || '').toLowerCase().trim();
  const n = (rawName || '').trim();
  if (em.startsWith('vriviere@') || normStr(n) === 'riviere') return 'Vincent RIVIÈRE';
  if (em.startsWith('clemauff@')) return 'Christophe Le Mauff';
  if (em.startsWith('etobie@')) return 'Émilie Tobie';
  if (em.startsWith('kpaulin@')) return 'Ketty Paulin';
  if (em.startsWith('nthomas@')) return 'Natacha Thomas';
  if (em.startsWith('fpetit@')) return 'François Petit';
  if (em.startsWith('mgicquiaud@')) return 'Mélanie Gicquiaud';
  if (em.startsWith('flucas@')) return 'Fiona Lucas';
  if (em.startsWith('cdon@')) return 'Cécilia Don';
  if (em.startsWith('gtouchet@')) return 'Gaëlle Touchet';
  return n;
}

export function getServiceMeta(service: string): ServiceMeta {
  const clean = (service || '').trim() || 'Direction / Autre';
  const exact = CORE_PLAN_ACTION_SERVICES.find(
    (s) => normStr(s.value) === normStr(clean)
  );
  if (exact) return exact;

  const n = normStr(clean);
  if (n.includes('qhse') || n.includes('securit') || n.includes('qualit')) {
    return { value: clean, shortLabel: clean, color: '#047857', bg: '#ECFDF5', border: '#A7F3D0', emoji: '🛡️' };
  }
  if (n.includes('commerc') || n.includes('vente') || n.includes('client')) {
    return { value: clean, shortLabel: clean, color: '#B45309', bg: '#FFFBEB', border: '#FDE68A', emoji: '💼' };
  }
  if (n.includes('compta') || n.includes('financ') || n.includes('factur')) {
    return { value: clean, shortLabel: clean, color: '#1B4565', bg: '#EBF6FC', border: '#BAE6FD', emoji: '💶' };
  }
  if (n.includes('info') || n.includes('it') || n.includes('digital')) {
    return { value: clean, shortLabel: clean, color: '#4338CA', bg: '#EEF2FF', border: '#C7D2FE', emoji: '💻' };
  }

  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = (hash * 31 + clean.charCodeAt(i)) % 997;
  }
  const pal = EXTRA_SERVICE_PALETTE[hash % EXTRA_SERVICE_PALETTE.length];
  return {
    value: clean,
    shortLabel: clean.length > 18 ? `${clean.slice(0, 16)}…` : clean,
    ...pal,
  };
}

export function getStatusMeta(statut: string) {
  return (
    PLAN_ACTION_STATUSES.find((s) => s.value === statut) || PLAN_ACTION_STATUSES[0]
  );
}

export function getPriorityMeta(priorite: string) {
  return (
    PLAN_ACTION_PRIORITIES.find((p) => p.value === priorite) || PLAN_ACTION_PRIORITIES[2]
  );
}

export function statusToGroupId(statut: PlanActionStatus): string {
  if (statut === 'Fait') return PLAN_ACTION_GROUPS.done;
  if (statut === 'En cours') return PLAN_ACTION_GROUPS.inProgress;
  if (statut === 'En attente / Bloqué') return PLAN_ACTION_GROUPS.blocked;
  return PLAN_ACTION_GROUPS.todo;
}

export function getAvatarColor(name: string): string {
  const palette = ['#0B2D48', '#0077B6', '#0F766E', '#7E22CE', '#C2410C', '#1D4ED8', '#047857', '#B45309'];
  let hash = 0;
  const s = name || 'A';
  for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) % 997;
  return palette[hash % palette.length];
}

export function isDueBeforeNextPoint(action: PlanActionItem, nextPointIso: string): boolean {
  if (action.isDone || action.isOverdue || !action.echeance || !nextPointIso) return false;
  return action.echeance <= nextPointIso;
}

export function sortActionsForOneOnOne(
  actions: PlanActionItem[],
  nextPointIso: string
): PlanActionItem[] {
  return [...actions].sort((a, b) => {
    if (a.isDone !== b.isDone) return a.isDone ? 1 : -1;
    if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
    const aNext = isDueBeforeNextPoint(a, nextPointIso);
    const bNext = isDueBeforeNextPoint(b, nextPointIso);
    if (aNext !== bNext) return aNext ? -1 : 1;
    if (a.isBlocked !== b.isBlocked) return a.isBlocked ? -1 : 1;
    if (a.echeance && b.echeance && a.echeance !== b.echeance) {
      return a.echeance.localeCompare(b.echeance);
    }
    if (a.echeance && !b.echeance) return -1;
    if (!a.echeance && b.echeance) return 1;
    return getPriorityMeta(a.priorite).rank - getPriorityMeta(b.priorite).rank;
  });
}

export function isOneOnOneFollowedByUser(
  person: OneOnOnePerson,
  userName: string
): boolean {
  const followed = normStr(person.suiviPar);
  if (!followed) return true; // Non attribué = visible par tous
  const me = normStr(userName);
  if (!me) return true;
  const first = me.split(/\s+/)[0] || '';
  return (
    followed.includes(me) ||
    me.includes(followed) ||
    (first.length >= 4 && followed.includes(first))
  );
}

function normalizeStatus(raw: string, groupId: string): PlanActionStatus {
  const n = normStr(raw);
  if (n === 'fait' || n.includes('termin') || n.includes('clotur')) return 'Fait';
  if (n.includes('attente') || n.includes('bloqu')) return 'En attente / Bloqué';
  if (n.includes('cours')) return 'En cours';
  if (n.includes('faire')) return 'À faire';
  if (groupId === PLAN_ACTION_GROUPS.done) return 'Fait';
  if (groupId === PLAN_ACTION_GROUPS.inProgress) return 'En cours';
  if (groupId === PLAN_ACTION_GROUPS.blocked) return 'En attente / Bloqué';
  return 'À faire';
}

function normalizePriority(raw: string): PlanActionPriority {
  const n = normStr(raw);
  if (n.includes('urgen')) return 'Urgente';
  if (n.includes('haut')) return 'Haute';
  if (n.includes('bass')) return 'Basse';
  return 'Normale';
}

function parseOwnerTokens(responsableNames: string, pilote: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const pushAll = (str: string) => {
    for (const part of (str || '').split(/[,;]+/)) {
      const clean = prettifyMondayUserName(part.trim());
      if (!clean) continue;
      const key = normStr(clean);
      if (!seen.has(key)) {
        seen.add(key);
        out.push(clean);
      }
    }
  };
  pushAll(responsableNames);
  pushAll(pilote);
  return out;
}

function parseAttachments(raw: any): PlanActionAttachment[] {
  const list: PlanActionAttachment[] = [];
  const seen = new Set<string>();
  for (const a of raw?.assets || []) {
    if (!a?.id) continue;
    const id = String(a.id);
    if (seen.has(id)) continue;
    seen.add(id);
    const name = String(a.name || 'Document').trim();
    const ext =
      String(a.file_extension || '').replace(/^\./, '').toLowerCase() ||
      (name.includes('.') ? name.split('.').pop()?.toLowerCase() || '' : '');
    list.push({
      id,
      name,
      url: String(a.public_url || a.url || ''),
      extension: ext,
      sizeBytes: typeof a.file_size === 'number' ? a.file_size : undefined,
    });
  }
  return list;
}

function parseUpdates(raw: any): PlanActionUpdateEntry[] {
  return (raw?.updates || []).map((u: any) => ({
    id: String(u.id || ''),
    body: String(u.body || ''),
    textBody: String(u.text_body || '').trim(),
    createdAt: String(u.created_at || ''),
    creatorId: String(u.creator?.id || ''),
    creatorName: prettifyMondayUserName(String(u.creator?.name || 'Collaborateur')),
  }));
}

function extractColMap(raw: any): Map<string, { text: string; value: string }> {
  const colMap = new Map<string, { text: string; value: string }>();
  for (const c of raw?.column_values || []) {
    colMap.set(c.id, { text: String(c.text || '').trim(), value: String(c.value || '') });
  }
  return colMap;
}

function extractLongText(col?: { text: string; value: string }): string {
  if (!col) return '';
  if (col.text) return col.text;
  if (col.value) {
    try {
      const parsed = JSON.parse(col.value);
      if (parsed?.text) return String(parsed.text).trim();
    } catch {
      // ignore
    }
  }
  return '';
}

function extractPersonIds(col?: { text: string; value: string }): string[] {
  if (!col?.value) return [];
  try {
    const parsed = JSON.parse(col.value);
    if (Array.isArray(parsed?.personsAndTeams)) {
      return parsed.personsAndTeams.filter((p: any) => p?.id).map((p: any) => String(p.id));
    }
  } catch {
    // ignore
  }
  return [];
}

function parseRawActionItem(raw: any): PlanActionItem {
  const colMap = extractColMap(raw);
  const groupId = String(raw?.group?.id || PLAN_ACTION_GROUPS.todo);
  const groupTitle = String(raw?.group?.title || '');

  const service = colMap.get(PLAN_ACTION_COLS.service)?.text || 'Direction / Autre';
  const statut = normalizeStatus(colMap.get(PLAN_ACTION_COLS.statut)?.text || '', groupId);
  const priorite = normalizePriority(colMap.get(PLAN_ACTION_COLS.priorite)?.text || '');

  const respCol = colMap.get(PLAN_ACTION_COLS.responsable);
  const responsableIds = extractPersonIds(respCol);
  const responsableNames = respCol?.text || '';
  const pilote = colMap.get(PLAN_ACTION_COLS.pilote)?.text || '';
  const parsedDemandeur = parseActionDemandeur(colMap.get(PLAN_ACTION_COLS.demandeur)?.text || '');
  const demandeur = prettifyMondayUserName(parsedDemandeur.demandeur);
  const groupTag = parsedDemandeur.groupTag;
  const echeance = (colMap.get(PLAN_ACTION_COLS.echeance)?.text || '').slice(0, 10);
  const avancement = extractLongText(colMap.get(PLAN_ACTION_COLS.avancement));
  const dateCloture = (colMap.get(PLAN_ACTION_COLS.dateCloture)?.text || '').slice(0, 10);

  const ownerTokens = parseOwnerTokens(responsableNames, pilote);
  const displayOwner = ownerTokens.length > 0 ? ownerTokens.join(', ') : 'Non attribué';

  const isDone = statut === 'Fait';
  const isBlocked = statut === 'En attente / Bloqué';
  const daysUntilDue = diffDaysFromToday(echeance);
  const isOverdue = !isDone && daysUntilDue !== null && daysUntilDue < 0;
  const isDueSoon = !isDone && daysUntilDue !== null && daysUntilDue >= 0 && daysUntilDue <= 7;

  return {
    id: String(raw.id),
    name: String(raw.name || '').trim(),
    groupId,
    groupTitle,
    service,
    statut,
    priorite,
    responsableIds,
    responsableNames,
    pilote,
    demandeur,
    groupTag,
    echeance,
    avancement,
    dateCloture,
    createdAt: String(raw.created_at || ''),
    updatedAt: String(raw.updated_at || ''),
    updates: parseUpdates(raw),
    attachments: parseAttachments(raw),
    displayOwner,
    ownerTokens,
    isDone,
    isBlocked,
    isOverdue,
    isDueSoon,
    daysUntilDue,
  };
}

function parseRawOneOnOne(raw: any): OneOnOnePerson {
  const colMap = extractColMap(raw);
  const respCol = colMap.get(PLAN_ACTION_COLS.responsable);
  const prochainPoint = (colMap.get(PLAN_ACTION_COLS.echeance)?.text || '').slice(0, 10);
  const dernierPoint = (colMap.get(PLAN_ACTION_COLS.dateCloture)?.text || '').slice(0, 10);
  const daysUntilNext = diffDaysFromToday(prochainPoint);

  const parsedPilote = parseOneOnOnePilote(colMap.get(PLAN_ACTION_COLS.pilote)?.text || '');
  const memberNames = parsedPilote.memberNames.map((m) => prettifyMondayUserName(m));

  return {
    id: String(raw.id),
    name: String(raw.name || '').trim(),
    service: colMap.get(PLAN_ACTION_COLS.service)?.text || 'Direction / Autre',
    personIds: extractPersonIds(respCol),
    personMondayNames: respCol?.text || '',
    frequence: parsedPilote.frequence,
    isGroup: parsedPilote.isGroup,
    memberNames,
    customEmail: parsedPilote.customEmail,
    suiviPar: prettifyMondayUserName(colMap.get(PLAN_ACTION_COLS.demandeur)?.text || ''),
    prochainPoint,
    dernierPoint,
    notes: extractLongText(colMap.get(PLAN_ACTION_COLS.avancement)),
    attachments: parseAttachments(raw),
    updates: parseUpdates(raw),
    daysUntilNext,
    isMeetingDue: daysUntilNext !== null && daysUntilNext <= 0,
  };
}

/**
 * Récupère en direct l'annuaire complet des utilisateurs actifs Monday (avec photos & postes).
 */
async function fetchLiveMondayDirectory(monday: any): Promise<PlanActionDirectoryUser[]> {
  const map = new Map<string, PlanActionDirectoryUser>();
  const add = (u: any) => {
    if (!u?.id || !u?.name) return;
    const id = String(u.id);
    const email = String(u.email || '').trim();
    const emLow = email.toLowerCase();
    const rawName = String(u.name || '').trim();
    const nLow = rawName.toLowerCase();
    if (
      !rawName ||
      emLow.startsWith('contact@') ||
      emLow.includes('ai-agent+') ||
      nLow.startsWith('vibe app') ||
      String(u.status || '').toUpperCase() === 'PENDING'
    ) {
      return;
    }
    if (!map.has(id)) {
      map.set(id, {
        id,
        name: prettifyMondayUserName(rawName, email),
        rawMondayName: rawName,
        email,
        title: String(u.title || '').trim() || undefined,
      });
    }
  };

  for (const q of [
    `query { users(kind: non_guests) { id name email title status } }`,
    `query { users(kind: non_guests) { id name email } }`,
  ]) {
    if (map.size > 0) break;
    try {
      const res: any = await monday.api(q);
      (res?.data?.users || []).forEach(add);
    } catch {
      // fallback ci-dessous
    }
  }

  if (map.size === 0) {
    const fallback = await fetchMondayUsers(monday).catch(() => [] as MondayDirectoryUser[]);
    fallback.forEach((u) => add(u));
  }

  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}

export async function fetchPlanActionData(monday: any): Promise<PlanActionFetchResult> {
  const [boardRes, directoryUsers] = await Promise.all([
    monday.api(
      `query ($boardId: [ID!]) {
        boards(ids: $boardId) {
          id
          name
          columns(ids: ["${PLAN_ACTION_COLS.service}"]) {
            id
            settings_str
          }
          owners { id name email }
          subscribers { id name email }
          items_page(limit: 250) {
            cursor
            items {
              id
              name
              created_at
              updated_at
              group { id title }
              column_values { id text value }
              assets { id name public_url url file_extension file_size }
              updates(limit: 20) {
                id
                body
                text_body
                created_at
                creator { id name }
              }
            }
          }
        }
      }`,
      { variables: { boardId: [String(BOARD_PLAN_ACTION_ID)] } }
    ),
    fetchLiveMondayDirectory(monday),
  ]);

  const board = boardRes?.data?.boards?.[0];
  if (!board) {
    return {
      accessDenied: true,
      boardName: "Plan d'Action Inter-Services",
      items: [],
      peopleMeetings: [],
      availableServices: CORE_PLAN_ACTION_SERVICES,
      boardSubscribers: [],
      directoryUsers,
    };
  }

  const rawItems: any[] = [...(board.items_page?.items || [])];
  let cursor: string | null = board.items_page?.cursor || null;
  let guard = 0;
  while (cursor && guard < 8) {
    guard++;
    const nextRes: any = await monday.api(
      `query ($cursor: String!) {
        next_items_page(limit: 250, cursor: $cursor) {
          cursor
          items {
            id
            name
            created_at
            updated_at
            group { id title }
            column_values { id text value }
            assets { id name public_url url file_extension file_size }
            updates(limit: 20) {
              id
              body
              text_body
              created_at
              creator { id name }
            }
          }
        }
      }`,
      { variables: { cursor } }
    );
    const page = nextRes?.data?.next_items_page;
    if (!page?.items?.length) break;
    rawItems.push(...page.items);
    cursor = page.cursor || null;
  }

  // Découverte 100 % dynamique des services depuis la colonne Statut Monday
  const serviceMap = new Map<string, ServiceMeta>();
  const registerService = (label: string) => {
    const clean = (label || '').trim();
    if (!clean) return;
    const key = normStr(clean);
    if (!serviceMap.has(key)) serviceMap.set(key, getServiceMeta(clean));
  };
  CORE_PLAN_ACTION_SERVICES.forEach((s) => registerService(s.value));

  const srvCol = (board.columns || []).find((c: any) => c.id === PLAN_ACTION_COLS.service);
  if (srvCol?.settings_str) {
    try {
      const parsed = JSON.parse(srvCol.settings_str);
      if (parsed?.labels && typeof parsed.labels === 'object') {
        Object.values(parsed.labels).forEach((lbl: any) => {
          if (typeof lbl === 'string' && lbl.trim()) registerService(lbl);
        });
      }
    } catch {
      // ignore
    }
  }

  const subMap = new Map<string, PlanActionDirectoryUser>();
  for (const u of [...(board.owners || []), ...(board.subscribers || [])]) {
    if (!u?.id) continue;
    const id = String(u.id);
    if (!subMap.has(id)) {
      const email = String(u.email || '').trim();
      subMap.set(id, {
        id,
        name: prettifyMondayUserName(String(u.name || '').trim(), email),
        rawMondayName: String(u.name || '').trim(),
        email,
      });
    }
  }

  const actionItems: PlanActionItem[] = [];
  const peopleMeetings: OneOnOnePerson[] = [];

  for (const raw of rawItems) {
    const gId = String(raw?.group?.id || '');
    if (gId === PLAN_ACTION_GROUPS.oneOnOne) {
      const p = parseRawOneOnOne(raw);
      registerService(p.service);
      peopleMeetings.push(p);
    } else {
      const a = parseRawActionItem(raw);
      registerService(a.service);
      actionItems.push(a);
    }
  }

  actionItems.sort((a, b) => {
    if (a.isDone !== b.isDone) return a.isDone ? 1 : -1;
    if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
    if (a.echeance && b.echeance && a.echeance !== b.echeance) {
      return a.echeance.localeCompare(b.echeance);
    }
    if (a.echeance && !b.echeance) return -1;
    if (!a.echeance && b.echeance) return 1;
    const pa = getPriorityMeta(a.priorite).rank;
    const pb = getPriorityMeta(b.priorite).rank;
    if (pa !== pb) return pa - pb;
    return b.updatedAt.localeCompare(a.updatedAt);
  });

  peopleMeetings.sort((a, b) => {
    if (a.prochainPoint && b.prochainPoint && a.prochainPoint !== b.prochainPoint) {
      return a.prochainPoint.localeCompare(b.prochainPoint);
    }
    if (a.prochainPoint && !b.prochainPoint) return -1;
    if (!a.prochainPoint && b.prochainPoint) return 1;
    return a.name.localeCompare(b.name, 'fr');
  });

  return {
    accessDenied: false,
    boardName: String(board.name || "Plan d'Action Inter-Services"),
    items: actionItems,
    peopleMeetings,
    availableServices: Array.from(serviceMap.values()),
    boardSubscribers: Array.from(subMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name, 'fr')
    ),
    directoryUsers,
  };
}

function buildColumnValuesPayload(
  input: Partial<PlanActionInput> & { dateCloture?: string | null },
  subscribedUserIds?: Set<string>,
  isCreate = false
) {
  const cols: Record<string, any> = {};
  if (input.service !== undefined) {
    const cleanSrv = (sanitizeMondayText(input.service, false) || 'Direction / Autre').slice(0, 30);
    cols[PLAN_ACTION_COLS.service] = { label: cleanSrv };
  }
  if (input.statut !== undefined) {
    cols[PLAN_ACTION_COLS.statut] = { label: input.statut };
  }
  if (input.priorite !== undefined) {
    cols[PLAN_ACTION_COLS.priorite] = { label: input.priorite };
  }
  if (input.responsableIds !== undefined) {
    // Sur un tableau privé, Monday n'autorise dans la colonne Personnes que les utilisateurs abonnés au tableau
    const eligibleIds = input.responsableIds
      .filter((id) => !subscribedUserIds || subscribedUserIds.has(String(id)))
      .map((id) => Number(id))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (!isCreate || eligibleIds.length > 0) {
      cols[PLAN_ACTION_COLS.responsable] = {
        personsAndTeams: eligibleIds.map((id) => ({ id, kind: 'person' })),
      };
    }
  }
  if (input.pilote !== undefined) {
    cols[PLAN_ACTION_COLS.pilote] = sanitizeMondayText(input.pilote, false).slice(0, 240);
  }
  if (input.demandeur !== undefined || input.groupTag !== undefined) {
    cols[PLAN_ACTION_COLS.demandeur] = encodeActionDemandeur(
      input.demandeur || 'Direction',
      input.groupTag
    );
  }
  if (input.echeance !== undefined) {
    const cleanDue = String(input.echeance || '').trim();
    if (isValidMondayDate(cleanDue)) {
      cols[PLAN_ACTION_COLS.echeance] = { date: cleanDue };
    } else if (!isCreate) {
      cols[PLAN_ACTION_COLS.echeance] = {};
    }
  }
  if (input.avancement !== undefined) {
    const cleanAv = sanitizeMondayText(input.avancement, true);
    if (!isCreate || cleanAv.length > 0) {
      const safeAv =
        cleanAv.length > 1950
          ? `${cleanAv.slice(0, 1915).trim()}…\n(texte complet dans Historique)`
          : cleanAv;
      cols[PLAN_ACTION_COLS.avancement] = { text: safeAv };
    }
  }
  if (input.dateCloture !== undefined) {
    const cleanClot = String(input.dateCloture || '').trim();
    if (isValidMondayDate(cleanClot)) {
      cols[PLAN_ACTION_COLS.dateCloture] = { date: cleanClot };
    } else if (!isCreate) {
      cols[PLAN_ACTION_COLS.dateCloture] = {};
    }
  }
  return cols;
}

export async function uploadPlanActionFile(
  monday: any,
  itemId: string | number,
  file: File
): Promise<PlanActionAttachment | null> {
  const mutation = `mutation ($file: File!) {
    add_file_to_column(item_id: ${Number(itemId)}, column_id: "${PLAN_ACTION_COLS.fichiers}", file: $file) {
      id
      name
      public_url
      url
      file_extension
    }
  }`;

  try {
    const res: any = await monday.api(mutation, { variables: { file } });
    const a = res?.data?.add_file_to_column;
    if (a?.id) {
      return {
        id: String(a.id),
        name: String(a.name || file.name),
        url: String(a.public_url || a.url || ''),
        extension: String(a.file_extension || '').replace(/^\./, '').toLowerCase(),
      };
    }
  } catch (err) {
    console.warn('[PlanAction] Upload via monday.api échoué, fallback /v2/file:', err);
  }

  try {
    let token = '';
    try {
      const sessionRes: any = await monday.get('sessionToken');
      token = sessionRes?.data || '';
    } catch {
      // ignore
    }

    const formData = new FormData();
    formData.append('query', mutation);
    formData.append('variables[file]', file);

    const headers: Record<string, string> = { 'API-Version': '2024-04' };
    if (token) headers['Authorization'] = token;

    const resp = await fetch('https://api.monday.com/v2/file', {
      method: 'POST',
      headers,
      body: formData,
    });
    const json = await resp.json();
    const a = json?.data?.add_file_to_column;
    if (a?.id) {
      return {
        id: String(a.id),
        name: String(a.name || file.name),
        url: String(a.public_url || a.url || ''),
        extension: String(a.file_extension || '').replace(/^\./, '').toLowerCase(),
      };
    }
  } catch (err) {
    console.warn('[PlanAction] Fallback /v2/file échoué:', err);
  }

  return null;
}

export async function createPlanActionItem(
  monday: any,
  input: PlanActionInput,
  directoryUsers: PlanActionDirectoryUser[] = [],
  filesToUpload: File[] = [],
  subscribedUserIds?: Set<string>
): Promise<{ id: string; uploadedCount: number; failedFiles: string[]; wasSplit: boolean }> {
  const normalized = normalizeActionTitleAndDescription(input.name, input.avancement);
  const groupId = statusToGroupId(input.statut);
  const cols = buildColumnValuesPayload(
    {
      ...input,
      name: normalized.name,
      avancement: normalized.avancement,
      dateCloture: input.statut === 'Fait' ? getTodayLocalIso() : null,
    },
    subscribedUserIds,
    true
  );

  const runCreate = (colObj: Record<string, any>, createLabels = true) =>
    monday.api(
      `mutation ($boardId: ID!, $groupId: String!, $itemName: String!, $colVals: JSON!) {
        create_item(
          board_id: $boardId
          group_id: $groupId
          item_name: $itemName
          column_values: $colVals
          create_labels_if_missing: ${createLabels ? 'true' : 'false'}
        ) {
          id
        }
      }`,
      {
        variables: {
          boardId: String(BOARD_PLAN_ACTION_ID),
          groupId,
          itemName: normalized.name,
          colVals: JSON.stringify(colObj),
        },
      }
    );

  let res: any = await runCreate(cols, true);
  // Filet de sécurité anti invalidPersonAssignment sur tableau privé
  if (
    res?.errors?.length &&
    JSON.stringify(res.errors).includes('invalidPersonAssignment') &&
    cols[PLAN_ACTION_COLS.responsable]
  ) {
    const retryCols = { ...cols };
    delete retryCols[PLAN_ACTION_COLS.responsable];
    res = await runCreate(retryCols, true);
  }
  // Filet de sécurité si un abonné non-propriétaire tente de créer une nouvelle étiquette de service
  if (res?.errors?.length && cols[PLAN_ACTION_COLS.service]) {
    const errText = JSON.stringify(res.errors).toLowerCase();
    if (errText.includes('label') || errText.includes('permission') || errText.includes('status')) {
      const retryCols = { ...cols, [PLAN_ACTION_COLS.service]: { label: 'Direction / Autre' } };
      res = await runCreate(retryCols, false);
    }
  }

  if (res?.errors?.length) {
    throw new Error(formatMondayGraphError(res.errors, "Impossible de créer l'action sur Monday."));
  }

  const createdId = String(res?.data?.create_item?.id || '');
  let uploadedCount = 0;
  const failedFiles: string[] = [];

  // Si la description dépasse la limite Monday de 2 000 car. sur colonne texte long,
  // on sauvegarde automatiquement l'intégralité dans le fil Historique (jusqu'à 50 000 car.) -> zéro perte !
  if (createdId && normalized.avancement.length > 1950) {
    try {
      await addPlanActionUpdate(monday, createdId, `📝 Détail complet de l'action :\n\n${normalized.avancement}`);
    } catch {
      // non-blocking
    }
  }

  if (createdId && filesToUpload.length > 0) {
    for (const f of filesToUpload) {
      const ok = await uploadPlanActionFile(monday, createdId, f);
      if (ok) uploadedCount++;
      else failedFiles.push(f.name);
    }
  }

  if (createdId && input.responsableIds?.length && directoryUsers.length) {
    const matched = directoryUsers.filter(
      (u) =>
        input.responsableIds!.includes(u.id) &&
        (!subscribedUserIds || subscribedUserIds.has(u.id))
    );
    if (matched.length > 0) {
      void notifyMentionedUsers(
        monday,
        matched,
        createdId,
        `Nouvelle action (${input.service}) : ${normalized.name}${input.echeance ? ` · Échéance ${formatShortFrDate(input.echeance)}` : ''}`
      );
    }
  }

  return { id: createdId, uploadedCount, failedFiles, wasSplit: normalized.wasSplit };
}

export async function updatePlanActionItem(
  monday: any,
  itemId: string,
  patch: Partial<PlanActionInput>,
  currentGroupId?: string,
  subscribedUserIds?: Set<string>
): Promise<void> {
  const normalizedUpdate =
    patch.name !== undefined
      ? normalizeActionTitleAndDescription(patch.name, patch.avancement ?? '')
      : null;

  const cols = buildColumnValuesPayload(
    {
      ...patch,
      ...(normalizedUpdate?.wasSplit ? { avancement: normalizedUpdate.avancement } : {}),
      ...(patch.statut !== undefined
        ? { dateCloture: patch.statut === 'Fait' ? getTodayLocalIso() : '' }
        : {}),
    },
    subscribedUserIds,
    false
  );

  if (normalizedUpdate && normalizedUpdate.name) {
    cols.name = normalizedUpdate.name;
  }

  if (Object.keys(cols).length > 0) {
    const runUpdate = (colObj: Record<string, any>, createLabels = true) =>
      monday.api(
        `mutation ($boardId: ID!, $itemId: ID!, $colVals: JSON!) {
          change_multiple_column_values(
            board_id: $boardId
            item_id: $itemId
            column_values: $colVals
            create_labels_if_missing: ${createLabels ? 'true' : 'false'}
          ) {
            id
          }
        }`,
        {
          variables: {
            boardId: String(BOARD_PLAN_ACTION_ID),
            itemId: String(itemId),
            colVals: JSON.stringify(colObj),
          },
        }
      );

    let res: any = await runUpdate(cols, true);
    if (
      res?.errors?.length &&
      JSON.stringify(res.errors).includes('invalidPersonAssignment') &&
      cols[PLAN_ACTION_COLS.responsable]
    ) {
      const retryCols = { ...cols };
      delete retryCols[PLAN_ACTION_COLS.responsable];
      res = await runUpdate(retryCols, true);
    }
    if (res?.errors?.length && cols[PLAN_ACTION_COLS.service]) {
      const errText = JSON.stringify(res.errors).toLowerCase();
      if (errText.includes('label') || errText.includes('permission') || errText.includes('status')) {
        const retryCols = { ...cols, [PLAN_ACTION_COLS.service]: { label: 'Direction / Autre' } };
        res = await runUpdate(retryCols, false);
      }
    }
    if (res?.errors?.length) {
      throw new Error(formatMondayGraphError(res.errors, "Impossible de mettre à jour l'action."));
    }
  }

  const fullAvancement = normalizedUpdate?.wasSplit
    ? normalizedUpdate.avancement
    : sanitizeMondayText(patch.avancement || '', true);
  if (fullAvancement.length > 1950) {
    try {
      await addPlanActionUpdate(monday, itemId, `📝 Détail complet mis à jour :\n\n${fullAvancement}`);
    } catch {
      // non-blocking
    }
  }

  if (patch.statut) {
    const targetGroupId = statusToGroupId(patch.statut);
    if (targetGroupId && targetGroupId !== currentGroupId) {
      try {
        await monday.api(
          `mutation ($itemId: ID!, $groupId: String!) {
            move_item_to_group(item_id: $itemId, group_id: $groupId) {
              id
            }
          }`,
          {
            variables: { itemId: String(itemId), groupId: targetGroupId },
          }
        );
      } catch {
        // non-blocking
      }
    }
  }
}

export async function createOneOnOnePerson(
  monday: any,
  input: OneOnOneInput,
  subscribedUserIds?: Set<string>
): Promise<string> {
  const cols: Record<string, any> = {
    [PLAN_ACTION_COLS.service]: { label: (sanitizeMondayText(input.service, false) || 'Direction / Autre').slice(0, 30) },
    [PLAN_ACTION_COLS.pilote]: encodeOneOnOnePilote(input.frequence, input.memberNames, input.customEmail),
  };
  const cleanNotes = sanitizeMondayText(input.notes || '', true);
  if (cleanNotes) {
    cols[PLAN_ACTION_COLS.avancement] = { text: cleanNotes.slice(0, 1950) };
  }
  if (input.suiviPar) cols[PLAN_ACTION_COLS.demandeur] = sanitizeMondayText(input.suiviPar, false).slice(0, 240);
  if (isValidMondayDate(input.prochainPoint)) {
    cols[PLAN_ACTION_COLS.echeance] = { date: input.prochainPoint!.trim() };
  }
  if (isValidMondayDate(input.dernierPoint)) {
    cols[PLAN_ACTION_COLS.dateCloture] = { date: input.dernierPoint!.trim() };
  }
  if (input.personIds?.length) {
    const cleanIds = input.personIds
      .filter((id) => !subscribedUserIds || subscribedUserIds.has(String(id)))
      .map(Number)
      .filter((n) => Number.isFinite(n) && n > 0);
    if (cleanIds.length > 0) {
      cols[PLAN_ACTION_COLS.responsable] = {
        personsAndTeams: cleanIds.map((id) => ({ id, kind: 'person' })),
      };
    }
  }

  const runCreate = (colObj: Record<string, any>, createLabels = true) =>
    monday.api(
      `mutation ($boardId: ID!, $groupId: String!, $itemName: String!, $colVals: JSON!) {
        create_item(
          board_id: $boardId
          group_id: $groupId
          item_name: $itemName
          column_values: $colVals
          create_labels_if_missing: ${createLabels ? 'true' : 'false'}
        ) {
          id
        }
      }`,
      {
        variables: {
          boardId: String(BOARD_PLAN_ACTION_ID),
          groupId: PLAN_ACTION_GROUPS.oneOnOne,
          itemName: sanitizeMondayText(input.name, false).slice(0, 240),
          colVals: JSON.stringify(colObj),
        },
      }
    );

  let res: any = await runCreate(cols, true);
  if (
    res?.errors?.length &&
    JSON.stringify(res.errors).includes('invalidPersonAssignment') &&
    cols[PLAN_ACTION_COLS.responsable]
  ) {
    const retryCols = { ...cols };
    delete retryCols[PLAN_ACTION_COLS.responsable];
    res = await runCreate(retryCols, true);
  }
  if (res?.errors?.length && cols[PLAN_ACTION_COLS.service]) {
    const errText = JSON.stringify(res.errors).toLowerCase();
    if (errText.includes('label') || errText.includes('permission') || errText.includes('status')) {
      const retryCols = { ...cols, [PLAN_ACTION_COLS.service]: { label: 'Direction / Autre' } };
      res = await runCreate(retryCols, false);
    }
  }
  if (res?.errors?.length) {
    throw new Error(formatMondayGraphError(res.errors, "Impossible d'ajouter cet interlocuteur."));
  }
  return String(res?.data?.create_item?.id || '');
}

export async function updateOneOnOnePerson(
  monday: any,
  personId: string,
  patch: Partial<OneOnOneInput>,
  subscribedUserIds?: Set<string>
): Promise<void> {
  const cols: Record<string, any> = {};
  if (patch.name !== undefined && sanitizeMondayText(patch.name, false)) {
    cols.name = sanitizeMondayText(patch.name, false).slice(0, 240);
  }
  if (patch.service !== undefined) {
    cols[PLAN_ACTION_COLS.service] = { label: (sanitizeMondayText(patch.service, false) || 'Direction / Autre').slice(0, 30) };
  }
  if (patch.frequence !== undefined || patch.memberNames !== undefined || patch.customEmail !== undefined) {
    cols[PLAN_ACTION_COLS.pilote] = encodeOneOnOnePilote(
      patch.frequence || 'Hebdomadaire',
      patch.memberNames,
      patch.customEmail
    );
  }
  if (patch.suiviPar !== undefined) cols[PLAN_ACTION_COLS.demandeur] = sanitizeMondayText(patch.suiviPar, false).slice(0, 240);
  if (patch.prochainPoint !== undefined) {
    cols[PLAN_ACTION_COLS.echeance] = isValidMondayDate(patch.prochainPoint) ? { date: patch.prochainPoint.trim() } : {};
  }
  if (patch.dernierPoint !== undefined) {
    cols[PLAN_ACTION_COLS.dateCloture] = isValidMondayDate(patch.dernierPoint) ? { date: patch.dernierPoint.trim() } : {};
  }
  if (patch.notes !== undefined) cols[PLAN_ACTION_COLS.avancement] = { text: sanitizeMondayText(patch.notes, true).slice(0, 1950) };
  if (patch.personIds !== undefined) {
    const cleanIds = patch.personIds
      .filter((id) => !subscribedUserIds || subscribedUserIds.has(String(id)))
      .map(Number)
      .filter((n) => Number.isFinite(n) && n > 0);
    cols[PLAN_ACTION_COLS.responsable] = {
      personsAndTeams: cleanIds.map((id) => ({ id, kind: 'person' })),
    };
  }
  if (Object.keys(cols).length === 0) return;

  const runUpdate = (colObj: Record<string, any>, createLabels = true) =>
    monday.api(
      `mutation ($boardId: ID!, $itemId: ID!, $colVals: JSON!) {
        change_multiple_column_values(
          board_id: $boardId
          item_id: $itemId
          column_values: $colVals
          create_labels_if_missing: ${createLabels ? 'true' : 'false'}
        ) {
          id
        }
      }`,
      {
        variables: {
          boardId: String(BOARD_PLAN_ACTION_ID),
          itemId: String(personId),
          colVals: JSON.stringify(colObj),
        },
      }
    );

  let res: any = await runUpdate(cols, true);
  if (
    res?.errors?.length &&
    JSON.stringify(res.errors).includes('invalidPersonAssignment') &&
    cols[PLAN_ACTION_COLS.responsable]
  ) {
    const retryCols = { ...cols };
    delete retryCols[PLAN_ACTION_COLS.responsable];
    res = await runUpdate(retryCols, true);
  }
  if (res?.errors?.length && cols[PLAN_ACTION_COLS.service]) {
    const errText = JSON.stringify(res.errors).toLowerCase();
    if (errText.includes('label') || errText.includes('permission') || errText.includes('status')) {
      const retryCols = { ...cols, [PLAN_ACTION_COLS.service]: { label: 'Direction / Autre' } };
      res = await runUpdate(retryCols, false);
    }
  }
  if (res?.errors?.length) {
    throw new Error(formatMondayGraphError(res.errors, 'Impossible de mettre à jour la fiche 1-to-1.'));
  }
}

export async function addPlanActionUpdate(
  monday: any,
  itemId: string,
  noteText: string
): Promise<PlanActionUpdateEntry> {
  const clean = sanitizeMondayText(noteText, true).slice(0, 50000);
  if (!clean) throw new Error('Le commentaire est vide.');

  const safeHtml = clean
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\n/g, '<br/>');

  const res: any = await monday.api(
    `mutation ($itemId: ID!, $body: String!) {
      create_update(item_id: $itemId, body: $body) {
        id
        body
        text_body
        created_at
        creator { id name }
      }
    }`,
    {
      variables: {
        itemId: String(itemId),
        body: `<p>${safeHtml}</p>`,
      },
    }
  );

  if (res?.errors?.length) {
    throw new Error(formatMondayGraphError(res.errors, "Impossible d'ajouter la note de suivi."));
  }

  const u = res?.data?.create_update;
  return {
    id: String(u?.id || Date.now()),
    body: String(u?.body || `<p>${safeHtml}</p>`),
    textBody: String(u?.text_body || clean),
    createdAt: String(u?.created_at || new Date().toISOString()),
    creatorId: String(u?.creator?.id || ''),
    creatorName: prettifyMondayUserName(String(u?.creator?.name || 'Moi')),
  };
}

export async function archivePlanActionItem(monday: any, itemId: string): Promise<void> {
  const res: any = await monday.api(
    `mutation ($itemId: ID!) {
      archive_item(item_id: $itemId) {
        id
      }
    }`,
    { variables: { itemId: String(itemId) } }
  );
  if (res?.errors?.length) {
    throw new Error(formatMondayGraphError(res.errors, "Impossible d'archiver l'élément."));
  }
}

function escapeHtml(s: string): string {
  return (s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function printPlanActionReport(
  title: string,
  subtitle: string,
  items: PlanActionItem[],
  meetingMemo?: string
): void {
  const todayStr = new Date().toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  const overdueCount = items.filter((i) => i.isOverdue).length;
  const openCount = items.filter((i) => !i.isDone).length;
  const blockedCount = items.filter((i) => i.isBlocked).length;
  const doneCount = items.filter((i) => i.isDone).length;

  const byService = new Map<string, PlanActionItem[]>();
  for (const it of items) {
    const arr = byService.get(it.service) || [];
    arr.push(it);
    byService.set(it.service, arr);
  }

  let sectionsHtml = '';
  for (const [serviceName, list] of byService.entries()) {
    const meta = getServiceMeta(serviceName);
    const rows = list
      .map((item) => {
        const stMeta = getStatusMeta(item.statut);
        const prMeta = getPriorityMeta(item.priorite);
        const lastUpdate = item.updates[0];
        const dueLabel = item.echeance
          ? `${formatShortFrDate(item.echeance)}${item.isOverdue ? ' (RETARD)' : ''}`
          : '—';
        const filesHint =
          item.attachments.length > 0
            ? `<div style="font-weight:500;font-size:10.5px;color:#0F766E;margin-top:3px;">📎 ${item.attachments.map((f) => escapeHtml(f.name)).join(' · ')}</div>`
            : '';
        return `
          <tr>
            <td style="font-weight:700;color:#0B2D48;">
              ${escapeHtml(item.name)}
              ${item.avancement ? `<div style="font-weight:400;font-size:11px;color:#475569;margin-top:3px;">${escapeHtml(item.avancement)}</div>` : ''}
              ${filesHint}
              ${lastUpdate ? `<div style="font-weight:400;font-size:10.5px;color:#0369A1;margin-top:3px;">💬 ${escapeHtml(lastUpdate.creatorName)} (${formatShortFrDate(lastUpdate.createdAt)}) : ${escapeHtml(lastUpdate.textBody.slice(0, 160))}</div>` : ''}
            </td>
            <td>${escapeHtml(item.displayOwner)}</td>
            <td><span class="pill" style="background:${stMeta.bg};color:${stMeta.color};border:1px solid ${stMeta.border};">${escapeHtml(item.statut)}</span></td>
            <td><span class="pill" style="background:${prMeta.bg};color:${prMeta.color};border:1px solid ${prMeta.border};">${escapeHtml(item.priorite)}</span></td>
            <td style="white-space:nowrap;font-weight:${item.isOverdue ? '700' : '500'};color:${item.isOverdue ? '#B91C1C' : '#334155'};">${escapeHtml(dueLabel)}</td>
          </tr>
        `;
      })
      .join('');

    sectionsHtml += `
      <div class="service-block">
        <div class="service-header" style="border-left:4px solid ${meta.color};">
          <span>${meta.emoji} ${escapeHtml(serviceName)}</span>
          <span class="service-count">${list.length} action${list.length > 1 ? 's' : ''}</span>
        </div>
        <table>
          <thead>
            <tr>
              <th style="width:46%;">Action &amp; Avancement</th>
              <th style="width:17%;">Personne(s)</th>
              <th style="width:14%;">Statut</th>
              <th style="width:11%;">Priorité</th>
              <th style="width:12%;">Échéance</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  }

  const memoHtml = meetingMemo?.trim()
    ? `<div class="memo-box"><div class="notes-title">📝 Notes &amp; mémo préparé pour le point</div><div style="margin-top:6px;white-space:pre-wrap;font-size:12px;line-height:1.5;color:#1E293B;">${escapeHtml(meetingMemo)}</div></div>`
    : '';

  const html = `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)} — Groupe Facility</title>
  <style>
    @page { size: A4 landscape; margin: 12mm; }
    body { font-family: 'Segoe UI', Arial, sans-serif; color: #1E293B; margin: 0; padding: 18px; background: #fff; }
    .top { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #0B2D48; padding-bottom: 12px; margin-bottom: 16px; }
    h1 { margin: 0; font-size: 20px; color: #0B2D48; }
    .sub { margin-top: 4px; font-size: 12px; color: #64748B; }
    .kpis { display: flex; gap: 10px; margin-bottom: 14px; }
    .kpi { flex: 1; border: 1px solid #E2E8F0; border-radius: 10px; padding: 8px 12px; background: #F8FAFC; }
    .kpi .v { font-size: 18px; font-weight: 800; color: #0B2D48; }
    .kpi .l { font-size: 11px; color: #64748B; }
    .memo-box { border: 1px solid #BAE6FD; background: #F0F9FF; border-radius: 8px; padding: 10px 14px; margin-bottom: 14px; }
    .service-block { margin-bottom: 16px; page-break-inside: avoid; }
    .service-header { display: flex; justify-content: space-between; align-items: center; background: #F1F5F9; padding: 6px 10px; font-weight: 700; font-size: 13px; color: #0B2D48; border-radius: 6px; margin-bottom: 6px; }
    .service-count { font-size: 11px; color: #475569; font-weight: 600; }
    table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
    th { text-align: left; background: #0B2D48; color: #fff; padding: 6px 8px; font-size: 11px; }
    td { padding: 7px 8px; border-bottom: 1px solid #E2E8F0; vertical-align: top; }
    .pill { display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 10.5px; font-weight: 700; white-space: nowrap; }
    .notes-box { margin-top: 16px; border: 1px dashed #94A3B8; border-radius: 8px; padding: 10px 14px; min-height: 65px; page-break-inside: avoid; }
    .notes-title { font-size: 11px; font-weight: 700; color: #0B2D48; text-transform: uppercase; letter-spacing: 0.04em; }
    .print-bar { margin-bottom: 12px; display: flex; justify-content: flex-end; gap: 8px; }
    .btn { background: #0B2D48; color: #fff; border: none; border-radius: 8px; padding: 8px 14px; font-size: 12px; font-weight: 700; cursor: pointer; }
    @media print { .print-bar { display: none; } body { padding: 0; } }
  </style>
</head>
<body>
  <div class="print-bar">
    <button class="btn" onclick="window.print()">🖨️ Imprimer / Enregistrer en PDF</button>
  </div>
  <div class="top">
    <div>
      <h1>🎯 ${escapeHtml(title)}</h1>
      <div class="sub">${escapeHtml(subtitle)} · Édité le ${escapeHtml(todayStr)}</div>
    </div>
    <div style="text-align:right;font-size:12px;font-weight:700;color:#0097D7;">GROUPE FACILITY<br/><span style="font-weight:400;color:#64748B;font-size:11px;">Plan d'Action Inter-Services</span></div>
  </div>
  <div class="kpis">
    <div class="kpi"><div class="v">${openCount}</div><div class="l">Actions ouvertes</div></div>
    <div class="kpi"><div class="v" style="color:#B91C1C;">${overdueCount}</div><div class="l">En retard</div></div>
    <div class="kpi"><div class="v" style="color:#B45309;">${blockedCount}</div><div class="l">Bloquées</div></div>
    <div class="kpi"><div class="v" style="color:#047857;">${doneCount}</div><div class="l">Terminées</div></div>
  </div>
  ${memoHtml}
  ${sectionsHtml || '<p style="color:#64748B;">Aucune action dans cette sélection.</p>'}
  <div class="notes-box">
    <div class="notes-title">✍️ Notes de séance / Prochaines décisions</div>
  </div>
</body>
</html>`;

  const w = window.open('', '_blank', 'width=1120,height=780');
  if (w) {
    w.document.open();
    w.document.write(html);
    w.document.close();
  }
}

export interface SendPlanActionRecapResult {
  status: 'sent' | 'bridge_not_deployed' | 'error';
  sentCount: number;
  totalRecipients: number;
  message: string;
}

export async function sendPlanActionRecapEmail(payload: {
  targetName: string;
  isGroup: boolean;
  memberNames?: string[];
  service: string;
  frequence: string;
  prochainPoint?: string;
  senderName: string;
  senderEmail?: string;
  introMessage?: string;
  meetingNotes?: string;
  openActions: PlanActionItem[];
  doneActions?: PlanActionItem[];
  pointAttachments?: PlanActionAttachment[];
  includeAttachments?: boolean;
  recipients: string[];
}): Promise<SendPlanActionRecapResult> {
  const uniqueEmails = Array.from(
    new Set(
      payload.recipients
        .map((e) => e.trim().toLowerCase())
        .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
    )
  );
  if (uniqueEmails.length === 0) {
    return {
      status: 'error',
      sentCount: 0,
      totalRecipients: 0,
      message: 'Ajoutez au moins une adresse e-mail destinataire.',
    };
  }

  const includeAttachments = payload.includeAttachments !== false;

  try {
    const resp = await bridgeFetch(`${BREVO_BRIDGE_URL}/api/plan-action/send-recap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetName: payload.targetName,
        isGroup: payload.isGroup,
        memberNames: payload.memberNames || [],
        service: payload.service,
        frequence: payload.frequence,
        prochainPoint: payload.prochainPoint || '',
        senderName: payload.senderName || 'Direction Groupe Facility',
        senderEmail: payload.senderEmail || '',
        introMessage: payload.introMessage || '',
        meetingNotes: payload.meetingNotes || '',
        includeAttachments,
        pointAttachments: includeAttachments
          ? (payload.pointAttachments || []).map((f) => ({ name: f.name, url: f.url }))
          : [],
        openActions: payload.openActions.map((a) => ({
          name: a.name,
          avancement: a.avancement,
          statut: a.statut,
          priorite: a.priorite,
          echeance: a.echeance,
          isOverdue: a.isOverdue,
          isDone: a.isDone,
          displayOwner: a.displayOwner,
          service: a.service,
          attachments: includeAttachments
            ? (a.attachments || []).map((f) => ({ name: f.name, url: f.url }))
            : [],
        })),
        doneActions: (payload.doneActions || []).map((a) => ({
          name: a.name,
          avancement: a.avancement,
          statut: a.statut,
          priorite: a.priorite,
          echeance: a.echeance,
          isOverdue: false,
          isDone: true,
          displayOwner: a.displayOwner,
          service: a.service,
          attachments: includeAttachments
            ? (a.attachments || []).map((f) => ({ name: f.name, url: f.url }))
            : [],
        })),
        recipients: uniqueEmails,
      }),
    });

    if (resp.status === 404) {
      return {
        status: 'bridge_not_deployed',
        sentCount: 0,
        totalRecipients: uniqueEmails.length,
        message: 'La route mail du Bridge est prête en local — elle sera active dès le prochain déploiement du Bridge.',
      };
    }

    const json = await resp.json().catch(() => ({}));
    if (!resp.ok || !json?.ok) {
      return {
        status: 'error',
        sentCount: Number(json?.sentCount || 0),
        totalRecipients: uniqueEmails.length,
        message: json?.error || `Échec d'envoi (HTTP ${resp.status}).`,
      };
    }

    const sentCount = Number(json.sentCount || 0);
    const attachedFilesCount = Number(json.attachedFilesCount || 0);
    return {
      status: 'sent',
      sentCount,
      totalRecipients: uniqueEmails.length,
      message: `Récapitulatif envoyé par mail à ${sentCount}/${uniqueEmails.length} destinataire(s)${
        attachedFilesCount > 0 ? ` (+ ${attachedFilesCount} pièce${attachedFilesCount > 1 ? 's' : ''} jointe${attachedFilesCount > 1 ? 's' : ''})` : ''
      }.`,
    };
  } catch (err: any) {
    return {
      status: 'error',
      sentCount: 0,
      totalRecipients: uniqueEmails.length,
      message: err?.message || 'Service mail momentanément indisponible.',
    };
  }
}

export async function sendPlanActionHubBell(
  monday: any,
  personItemId: string,
  subscribedTargets: PlanActionDirectoryUser[],
  message: string
): Promise<number> {
  if (!personItemId || subscribedTargets.length === 0) return 0;
  try {
    // 1. Créer une vraie Update avec @mentions Monday pour que l'alerte apparaisse dans le tiroir "Notifs" du Hub Global
    const mentionPrefix = subscribedTargets.map((u) => `@${u.name}`).join(' ');
    const fullText = `🔔 ${mentionPrefix} — ${message}`;
    const { html } = buildMentionHtmlBody(fullText, subscribedTargets);
    try {
      await monday.api(
        `mutation ($itemId: ID!, $body: String!) {
          create_update(item_id: $itemId, body: $body) { id }
        }`,
        {
          variables: {
            itemId: String(personItemId),
            body: html,
          },
        }
      );
    } catch {
      // non bloquant
    }

    // 2. Déclencher aussi la cloche native Monday.com
    await notifyMentionedUsers(monday, subscribedTargets, personItemId, message);
    return subscribedTargets.length;
  } catch {
    return 0;
  }
}

export function exportPlanActionCsv(items: PlanActionItem[], filename = 'plan-action-inter-services.csv'): void {
  const headers = [
    'Action',
    'Service',
    'Statut',
    'Priorité',
    'Personnes concernées',
    'Demandeur',
    'Échéance',
    'Date clôture',
    'Pièces jointes',
    'Description / Avancement',
    'Dernier commentaire',
  ];
  const esc = (v: string) => `"${String(v || '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
  const lines = [
    headers.map(esc).join(';'),
    ...items.map((it) =>
      [
        it.name,
        it.service,
        it.statut,
        it.priorite,
        it.displayOwner,
        it.demandeur,
        it.echeance,
        it.dateCloture,
        it.attachments.map((f) => f.name).join(' | '),
        it.avancement,
        it.updates[0] ? `${it.updates[0].creatorName} (${formatShortFrDate(it.updates[0].createdAt)}) : ${it.updates[0].textBody}` : '',
      ]
        .map(esc)
        .join(';')
    ),
  ];
  const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
