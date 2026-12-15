import { fetchMondayUsers, MondayDirectoryUser, notifyMentionedUsers } from './inboxService';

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
  confidentiel: 'boolean_mma2kc6f',
} as const;

export const PLAN_ACTION_GROUPS = {
  todo: 'topics',
  inProgress: 'group_mma2gdv7',
  blocked: 'group_mma21qm6',
  done: 'group_mma2zcbh',
} as const;

export type PlanActionServiceName =
  | 'RH'
  | 'Communication'
  | 'Plannings'
  | 'Magasin'
  | 'Parc véhicules'
  | 'Parc matériel'
  | 'Direction / Autre';

export type PlanActionStatus =
  | 'À faire'
  | 'En cours'
  | 'En attente / Bloqué'
  | 'Fait';

export type PlanActionPriority = 'Urgente' | 'Haute' | 'Normale' | 'Basse';

export interface ServiceMeta {
  value: PlanActionServiceName;
  shortLabel: string;
  color: string;
  bg: string;
  border: string;
  emoji: string;
}

export const PLAN_ACTION_SERVICES: ServiceMeta[] = [
  { value: 'RH', shortLabel: 'RH', color: '#0F766E', bg: '#F0FDFA', border: '#99F6E4', emoji: '👥' },
  { value: 'Communication', shortLabel: 'Communication', color: '#C2410C', bg: '#FFF7ED', border: '#FED7AA', emoji: '📣' },
  { value: 'Plannings', shortLabel: 'Plannings', color: '#1D4ED8', bg: '#EFF6FF', border: '#BFDBFE', emoji: '📅' },
  { value: 'Magasin', shortLabel: 'Magasin', color: '#7E22CE', bg: '#FAF5FF', border: '#E9D5FF', emoji: '📦' },
  { value: 'Parc véhicules', shortLabel: 'Parc véhicules', color: '#0B2D48', bg: '#EBF6FC', border: '#BAE6FD', emoji: '🚗' },
  { value: 'Parc matériel', shortLabel: 'Parc matériel', color: '#0369A1', bg: '#F0F9FF', border: '#BAE6FD', emoji: '🔧' },
  { value: 'Direction / Autre', shortLabel: 'Direction', color: '#475569', bg: '#F8FAFC', border: '#CBD5E1', emoji: '🏛️' },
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
  service: PlanActionServiceName;
  statut: PlanActionStatus;
  priorite: PlanActionPriority;
  responsableIds: string[];
  responsableNames: string;
  pilote: string;
  demandeur: string;
  echeance: string; // YYYY-MM-DD ou ''
  avancement: string;
  dateCloture: string; // YYYY-MM-DD ou ''
  confidentiel: boolean;
  createdAt: string;
  updatedAt: string;
  updates: PlanActionUpdateEntry[];
  // Champs calculés
  displayOwner: string;
  isDone: boolean;
  isBlocked: boolean;
  isOverdue: boolean;
  isDueSoon: boolean; // <= 7 jours (et pas en retard)
  daysUntilDue: number | null;
}

export interface PlanActionFetchResult {
  accessDenied: boolean;
  boardName: string;
  items: PlanActionItem[];
  boardSubscribers: MondayDirectoryUser[];
  directoryUsers: MondayDirectoryUser[];
}

export interface PlanActionInput {
  name: string;
  service: PlanActionServiceName;
  statut: PlanActionStatus;
  priorite: PlanActionPriority;
  responsableIds?: string[];
  pilote: string;
  demandeur: string;
  echeance: string;
  avancement: string;
  confidentiel: boolean;
}

export function getTodayLocalIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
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

export function getServiceMeta(service: string): ServiceMeta {
  return (
    PLAN_ACTION_SERVICES.find((s) => s.value === service) ||
    PLAN_ACTION_SERVICES[PLAN_ACTION_SERVICES.length - 1]
  );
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

function normStr(val: string): string {
  return (val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function canViewPlanActionItem(
  item: PlanActionItem,
  viewer: { userId?: string; userName?: string; userEmail?: string; isAdmin?: boolean }
): boolean {
  if (!item.confidentiel) return true;
  if (viewer.isAdmin) return true;

  const emailLow = normStr(viewer.userEmail || '');
  const nameLow = normStr(viewer.userName || '');
  const isDirection =
    emailLow.includes('vriviere') ||
    emailLow.includes('lleroux') ||
    emailLow.includes('gdaniel') ||
    nameLow.includes('riviere') ||
    nameLow.includes('leroux') ||
    nameLow.includes('guillaume daniel');
  if (isDirection) return true;

  if (viewer.userId && item.responsableIds.includes(String(viewer.userId))) return true;

  if (nameLow.length >= 3) {
    const firstToken = nameLow.split(/\s+/)[0] || '';
    const ownersNorm = normStr(`${item.pilote} ${item.responsableNames} ${item.demandeur}`);
    if (ownersNorm.includes(nameLow) || (firstToken.length >= 4 && ownersNorm.includes(firstToken))) {
      return true;
    }
  }
  return false;
}

function normalizeService(raw: string): PlanActionServiceName {
  const n = normStr(raw);
  if (n.includes('vehicule')) return 'Parc véhicules';
  if (n.includes('materiel') || n.includes('atelier')) return 'Parc matériel';
  if (n.includes('planning')) return 'Plannings';
  if (n.includes('magasin')) return 'Magasin';
  if (n.includes('comm')) return 'Communication';
  if (n === 'rh' || n.includes('ressource') || n.includes('salarie')) return 'RH';
  return 'Direction / Autre';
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

function parseRawItem(raw: any): PlanActionItem {
  const colMap = new Map<string, { text: string; value: string }>();
  for (const c of raw?.column_values || []) {
    colMap.set(c.id, { text: String(c.text || '').trim(), value: String(c.value || '') });
  }

  const groupId = String(raw?.group?.id || PLAN_ACTION_GROUPS.todo);
  const groupTitle = String(raw?.group?.title || '');

  const service = normalizeService(colMap.get(PLAN_ACTION_COLS.service)?.text || '');
  const statut = normalizeStatus(colMap.get(PLAN_ACTION_COLS.statut)?.text || '', groupId);
  const priorite = normalizePriority(colMap.get(PLAN_ACTION_COLS.priorite)?.text || '');

  const respCol = colMap.get(PLAN_ACTION_COLS.responsable);
  let responsableIds: string[] = [];
  if (respCol?.value) {
    try {
      const parsed = JSON.parse(respCol.value);
      if (Array.isArray(parsed?.personsAndTeams)) {
        responsableIds = parsed.personsAndTeams
          .filter((p: any) => p?.id)
          .map((p: any) => String(p.id));
      }
    } catch {
      // ignore
    }
  }
  const responsableNames = respCol?.text || '';
  const pilote = colMap.get(PLAN_ACTION_COLS.pilote)?.text || '';
  const demandeur = colMap.get(PLAN_ACTION_COLS.demandeur)?.text || '';
  const echeance = (colMap.get(PLAN_ACTION_COLS.echeance)?.text || '').slice(0, 10);

  let avancement = colMap.get(PLAN_ACTION_COLS.avancement)?.text || '';
  if (!avancement && colMap.get(PLAN_ACTION_COLS.avancement)?.value) {
    try {
      const parsed = JSON.parse(colMap.get(PLAN_ACTION_COLS.avancement)!.value);
      if (parsed?.text) avancement = String(parsed.text).trim();
    } catch {
      // ignore
    }
  }

  const dateCloture = (colMap.get(PLAN_ACTION_COLS.dateCloture)?.text || '').slice(0, 10);

  const confCol = colMap.get(PLAN_ACTION_COLS.confidentiel);
  let confidentiel = false;
  if (confCol?.value) {
    try {
      const parsed = JSON.parse(confCol.value);
      confidentiel = Boolean(parsed?.checked === 'true' || parsed?.checked === true);
    } catch {
      confidentiel = confCol.text.toLowerCase() === 'v' || confCol.text.toLowerCase() === 'true';
    }
  }

  const updates: PlanActionUpdateEntry[] = (raw?.updates || []).map((u: any) => ({
    id: String(u.id || ''),
    body: String(u.body || ''),
    textBody: String(u.text_body || '').trim(),
    createdAt: String(u.created_at || ''),
    creatorId: String(u.creator?.id || ''),
    creatorName: String(u.creator?.name || 'Collaborateur'),
  }));

  const isDone = statut === 'Fait';
  const isBlocked = statut === 'En attente / Bloqué';
  const daysUntilDue = diffDaysFromToday(echeance);
  const isOverdue = !isDone && daysUntilDue !== null && daysUntilDue < 0;
  const isDueSoon = !isDone && daysUntilDue !== null && daysUntilDue >= 0 && daysUntilDue <= 7;
  const displayOwner = responsableNames || pilote || 'Non attribué';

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
    echeance,
    avancement,
    dateCloture,
    confidentiel,
    createdAt: String(raw.created_at || ''),
    updatedAt: String(raw.updated_at || ''),
    updates,
    displayOwner,
    isDone,
    isBlocked,
    isOverdue,
    isDueSoon,
    daysUntilDue,
  };
}

export async function fetchPlanActionData(monday: any): Promise<PlanActionFetchResult> {
  const [boardRes, directoryUsers] = await Promise.all([
    monday.api(
      `query ($boardId: [ID!]) {
        boards(ids: $boardId) {
          id
          name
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
    fetchMondayUsers(monday).catch(() => [] as MondayDirectoryUser[]),
  ]);

  const board = boardRes?.data?.boards?.[0];
  if (!board) {
    return {
      accessDenied: true,
      boardName: "Plan d'Action Inter-Services",
      items: [],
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

  const subMap = new Map<string, MondayDirectoryUser>();
  for (const u of [...(board.owners || []), ...(board.subscribers || [])]) {
    if (!u?.id) continue;
    const id = String(u.id);
    if (!subMap.has(id)) {
      subMap.set(id, {
        id,
        name: String(u.name || '').trim(),
        email: String(u.email || '').trim(),
      });
    }
  }

  const items = rawItems.map(parseRawItem).sort((a, b) => {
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

  return {
    accessDenied: false,
    boardName: String(board.name || "Plan d'Action Inter-Services"),
    items,
    boardSubscribers: Array.from(subMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name, 'fr')
    ),
    directoryUsers,
  };
}

function buildColumnValuesPayload(input: Partial<PlanActionInput> & { dateCloture?: string | null }) {
  const cols: Record<string, any> = {};
  if (input.service !== undefined) {
    cols[PLAN_ACTION_COLS.service] = { label: input.service };
  }
  if (input.statut !== undefined) {
    cols[PLAN_ACTION_COLS.statut] = { label: input.statut };
  }
  if (input.priorite !== undefined) {
    cols[PLAN_ACTION_COLS.priorite] = { label: input.priorite };
  }
  if (input.responsableIds !== undefined) {
    const cleanIds = input.responsableIds
      .map((id) => Number(id))
      .filter((n) => Number.isFinite(n) && n > 0);
    cols[PLAN_ACTION_COLS.responsable] = {
      personsAndTeams: cleanIds.map((id) => ({ id, kind: 'person' })),
    };
  }
  if (input.pilote !== undefined) {
    cols[PLAN_ACTION_COLS.pilote] = input.pilote.trim();
  }
  if (input.demandeur !== undefined) {
    cols[PLAN_ACTION_COLS.demandeur] = input.demandeur.trim();
  }
  if (input.echeance !== undefined) {
    cols[PLAN_ACTION_COLS.echeance] = input.echeance ? { date: input.echeance } : {};
  }
  if (input.avancement !== undefined) {
    cols[PLAN_ACTION_COLS.avancement] = { text: input.avancement.trim() };
  }
  if (input.confidentiel !== undefined) {
    cols[PLAN_ACTION_COLS.confidentiel] = input.confidentiel ? { checked: 'true' } : {};
  }
  if (input.dateCloture !== undefined) {
    cols[PLAN_ACTION_COLS.dateCloture] = input.dateCloture ? { date: input.dateCloture } : {};
  }
  return cols;
}

export async function createPlanActionItem(
  monday: any,
  input: PlanActionInput,
  directoryUsers: MondayDirectoryUser[] = []
): Promise<string> {
  const groupId = statusToGroupId(input.statut);
  const cols = buildColumnValuesPayload({
    ...input,
    dateCloture: input.statut === 'Fait' ? getTodayLocalIso() : null,
  });

  const res: any = await monday.api(
    `mutation ($boardId: ID!, $groupId: String!, $itemName: String!, $colVals: JSON!) {
      create_item(
        board_id: $boardId
        group_id: $groupId
        item_name: $itemName
        column_values: $colVals
        create_labels_if_missing: true
      ) {
        id
      }
    }`,
    {
      variables: {
        boardId: String(BOARD_PLAN_ACTION_ID),
        groupId,
        itemName: input.name.trim(),
        colVals: JSON.stringify(cols),
      },
    }
  );

  if (res?.errors?.length) {
    throw new Error(res.errors[0]?.message || "Impossible de créer l'action sur Monday.");
  }

  const createdId = String(res?.data?.create_item?.id || '');

  // Notification discrète aux responsables Monday assignés (best-effort)
  if (createdId && input.responsableIds?.length && directoryUsers.length) {
    const matched = directoryUsers.filter((u) => input.responsableIds!.includes(u.id));
    if (matched.length > 0) {
      void notifyMentionedUsers(
        monday,
        matched,
        createdId,
        `Nouvelle action (${input.service}) : ${input.name.trim()}${input.echeance ? ` · Échéance ${formatShortFrDate(input.echeance)}` : ''}`
      );
    }
  }

  return createdId;
}

export async function updatePlanActionItem(
  monday: any,
  itemId: string,
  patch: Partial<PlanActionInput>,
  currentGroupId?: string
): Promise<void> {
  const cols = buildColumnValuesPayload({
    ...patch,
    ...(patch.statut !== undefined
      ? { dateCloture: patch.statut === 'Fait' ? getTodayLocalIso() : '' }
      : {}),
  });

  if (patch.name !== undefined && patch.name.trim()) {
    cols.name = patch.name.trim();
  }

  if (Object.keys(cols).length > 0) {
    const res: any = await monday.api(
      `mutation ($boardId: ID!, $itemId: ID!, $colVals: JSON!) {
        change_multiple_column_values(
          board_id: $boardId
          item_id: $itemId
          column_values: $colVals
          create_labels_if_missing: true
        ) {
          id
        }
      }`,
      {
        variables: {
          boardId: String(BOARD_PLAN_ACTION_ID),
          itemId: String(itemId),
          colVals: JSON.stringify(cols),
        },
      }
    );
    if (res?.errors?.length) {
      throw new Error(res.errors[0]?.message || "Impossible de mettre à jour l'action.");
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
        // Ne pas bloquer si le déplacement de groupe échoue
      }
    }
  }
}

export async function addPlanActionUpdate(
  monday: any,
  itemId: string,
  noteText: string
): Promise<PlanActionUpdateEntry> {
  const clean = noteText.trim();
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
    throw new Error(res.errors[0]?.message || "Impossible d'ajouter la note de suivi.");
  }

  const u = res?.data?.create_update;
  return {
    id: String(u?.id || Date.now()),
    body: String(u?.body || `<p>${safeHtml}</p>`),
    textBody: String(u?.text_body || clean),
    createdAt: String(u?.created_at || new Date().toISOString()),
    creatorId: String(u?.creator?.id || ''),
    creatorName: String(u?.creator?.name || 'Moi'),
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
    throw new Error(res.errors[0]?.message || "Impossible d'archiver l'action.");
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
  items: PlanActionItem[]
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

  // Regrouper par service dans l'ordre officiel
  const byService = new Map<string, PlanActionItem[]>();
  for (const s of PLAN_ACTION_SERVICES) {
    const list = items.filter((i) => i.service === s.value);
    if (list.length > 0) byService.set(s.value, list);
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
        return `
          <tr>
            <td style="font-weight:700;color:#0B2D48;">
              ${item.confidentiel ? '🔒 ' : ''}${escapeHtml(item.name)}
              ${item.avancement ? `<div style="font-weight:400;font-size:11px;color:#475569;margin-top:3px;">${escapeHtml(item.avancement)}</div>` : ''}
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
              <th style="width:17%;">Pilote</th>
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
    .kpis { display: flex; gap: 10px; margin-bottom: 16px; }
    .kpi { flex: 1; border: 1px solid #E2E8F0; border-radius: 10px; padding: 8px 12px; background: #F8FAFC; }
    .kpi .v { font-size: 18px; font-weight: 800; color: #0B2D48; }
    .kpi .l { font-size: 11px; color: #64748B; }
    .service-block { margin-bottom: 16px; page-break-inside: avoid; }
    .service-header { display: flex; justify-content: space-between; align-items: center; background: #F1F5F9; padding: 6px 10px; font-weight: 700; font-size: 13px; color: #0B2D48; border-radius: 6px; margin-bottom: 6px; }
    .service-count { font-size: 11px; color: #475569; font-weight: 600; }
    table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
    th { text-align: left; background: #0B2D48; color: #fff; padding: 6px 8px; font-size: 11px; }
    td { padding: 7px 8px; border-bottom: 1px solid #E2E8F0; vertical-align: top; }
    .pill { display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 10.5px; font-weight: 700; white-space: nowrap; }
    .notes-box { margin-top: 18px; border: 1px dashed #94A3B8; border-radius: 8px; padding: 10px 14px; min-height: 70px; page-break-inside: avoid; }
    .notes-title { font-size: 11px; font-weight: 700; color: #475569; text-transform: uppercase; letter-spacing: 0.04em; }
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
    <div class="kpi"><div class="v" style="color:#B45309;">${blockedCount}</div><div class="l">En attente / Bloquées</div></div>
    <div class="kpi"><div class="v" style="color:#047857;">${doneCount}</div><div class="l">Terminées</div></div>
  </div>
  ${sectionsHtml || '<p style="color:#64748B;">Aucune action dans cette sélection.</p>'}
  <div class="notes-box">
    <div class="notes-title">📝 Notes de séance / Prochaines décisions</div>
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

export function exportPlanActionCsv(items: PlanActionItem[], filename = 'plan-action-inter-services.csv'): void {
  const headers = [
    'Action',
    'Service',
    'Statut',
    'Priorité',
    'Pilote',
    'Demandeur',
    'Échéance',
    'Date clôture',
    'Confidentiel',
    'Avancement / Contexte',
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
        it.confidentiel ? 'Oui' : 'Non',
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
