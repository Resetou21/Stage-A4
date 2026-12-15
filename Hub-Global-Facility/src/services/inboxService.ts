import { HubKey } from '../config/hubPermissions';
import { UserHubPermissions } from './permissionsService';
import { BOARD_INTERNAL_COMM_ID, fetchInternalCommPosts } from './internalCommService';
import { fetchProspectionState } from './prospectionCampaignService';
import {
  BOARD_PLAN_ACTION_ID,
  PLAN_ACTION_COLS,
  PLAN_ACTION_GROUPS,
  diffDaysFromToday,
  formatShortFrDate,
} from './planActionService';

export type InboxTab = 'todo' | 'mentions' | 'alerts';
export type InboxSeverity = 'critical' | 'warning' | 'info' | 'success';
export type InboxCategoryKey =
  | 'secteurs'
  | 'qhse'
  | 'atelier'
  | 'direction'
  | 'facturation'
  | 'commercial'
  | 'salaries'
  | 'roadmap'
  | 'mentions'
  | 'other';

export interface InboxAlertDetail {
  id: string;
  title: string;
  person?: string;
  meta?: string;
  badge?: string;
  mondayItemId?: string;
  mondayBoardId?: string;
}

export interface InboxItem {
  id: string;
  tab: InboxTab;
  category: InboxCategoryKey;
  severity: InboxSeverity;
  hubLabel: string;
  sourceBoardName?: string;
  sourceBoardId?: string;
  title: string;
  subtitle?: string;
  body?: string;
  author?: string;
  createdAt?: string;
  mondayItemId?: string;
  mondayBoardId?: string;
  mondayUpdateId?: string;
  targetView?: string;
  targetSection?: string;
  isDirectMention?: boolean;
  isDirectAssignment?: boolean;
  isInternalDiscussion?: boolean;
  mentionedNames?: string[];
  count?: number;
  details?: InboxAlertDetail[];
}

export interface MondayDirectoryUser {
  id: string;
  name: string;
  email: string;
  isViewOnly?: boolean;
  isAdmin?: boolean;
  isPending?: boolean;
}

export interface InboxUserSettings {
  readIds: string[];
  hiddenIds: string[];
}

export interface InboxFeedResult {
  items: InboxItem[];
  fetchedAt: number;
}

const CATEGORY_TO_HUB_KEY: Partial<Record<InboxCategoryKey, HubKey>> = {
  secteurs: 'secteurs',
  qhse: 'qhse',
  atelier: 'atelier',
  direction: 'direction',
  facturation: 'facturation',
  commercial: 'commercial',
  salaries: 'salaries',
};

/**
 * Filtre les notifications selon les Hubs affichés par l'utilisateur (Personnaliser -> hiddenHubs).
 * Exemple : si un utilisateur masque « R. Secteur », aucune alerte / notif R. Secteur ne s'affiche.
 */
export function isInboxItemVisibleForHubs(
  item: Pick<InboxItem, 'category'>,
  hiddenHubs: HubKey[] = []
): boolean {
  const hubKey = CATEGORY_TO_HUB_KEY[item.category];
  if (!hubKey) return true;
  return !hiddenHubs.includes(hubKey);
}

const SETTINGS_LOCAL_PREFIX = 'facility_inbox_settings_v1_';
const FEED_CACHE_PREFIX = 'facility_inbox_feed_v2_';
const MAX_READ_IDS = 450;
const MAX_HIDDEN_IDS = 250;

let cachedMondayUsers: MondayDirectoryUser[] | null = null;
let peopleBoardSchemaCache: {
  ts: number;
  key: string;
  boards: Array<{
    id: string;
    name: string;
    peopleCols: Array<{ id: string; title: string }>;
    statusColId?: string;
    cfg: {
      boardId: number;
      category: InboxCategoryKey;
      hubLabel: string;
      targetView?: string;
      targetSection?: string;
    };
  }>;
} | null = null;

export function readCachedInboxFeed(userKey: string): InboxFeedResult | null {
  if (!userKey) return null;
  try {
    const raw = localStorage.getItem(`${FEED_CACHE_PREFIX}${userKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.items) && typeof parsed?.fetchedAt === 'number') {
      return { items: parsed.items as InboxItem[], fetchedAt: parsed.fetchedAt };
    }
  } catch {
    // ignore
  }
  return null;
}

export function writeCachedInboxFeed(userKey: string, feed: InboxFeedResult): void {
  if (!userKey) return;
  try {
    localStorage.setItem(`${FEED_CACHE_PREFIX}${userKey}`, JSON.stringify(feed));
  } catch {
    // ignore quota errors
  }
}

export async function fetchMondayUsers(monday: any): Promise<MondayDirectoryUser[]> {
  if (cachedMondayUsers && cachedMondayUsers.length > 0) return cachedMondayUsers;

  const mapById = new Map<string, MondayDirectoryUser>();
  const addUser = (u: any) => {
    if (!u || !u.id || !u.name) return;
    const id = String(u.id);
    const name = String(u.name).trim();
    const email = String(u.email || '').trim();
    const emLow = email.toLowerCase();
    const nameLow = name.toLowerCase();
    if (
      !name ||
      emLow.startsWith('contact@') ||
      emLow.includes('ai-agent+') ||
      nameLow.startsWith('vibe app')
    ) {
      return;
    }
    if (!mapById.has(id)) {
      const k = typeof u.kind === 'string' ? u.kind.toLowerCase().trim() : '';
      const st = String(u.status || '').toUpperCase().trim();
      mapById.set(id, {
        id,
        name,
        email,
        isViewOnly: typeof u.is_view_only === 'boolean' ? u.is_view_only : k === 'view_only' || k === 'viewer',
        isAdmin: typeof u.is_admin === 'boolean' ? u.is_admin : k === 'admin',
        isPending: typeof u.is_pending === 'boolean' ? u.is_pending : st === 'PENDING',
      });
    }
  };

  // 1. Requête officielle users(kind: non_guests) — schéma classique puis schéma kind/status
  for (const q of [
    `query { users(kind: non_guests) { id name email is_view_only is_admin is_pending } }`,
    `query { users(kind: non_guests) { id name email kind status } }`,
  ]) {
    if (mapById.size > 0) break;
    try {
      const res: any = await monday.api(q);
      const list: any[] = res?.data?.users || [];
      list.forEach(addUser);
    } catch {
      // essayer variante suivante
    }
  }

  // 2. Fallback garanti (n'exige que boards:read) si users:read n'est pas accordé
  if (mapById.size === 0) {
    const boardIds = '5108553085, 5105479748, 1976599627, 5088996108, 5106585240, 5092005027, 5093424499';
    for (const q of [
      `query { boards(ids: [${boardIds}]) { owners { id name email is_view_only is_admin is_pending } subscribers { id name email is_view_only is_admin is_pending } } }`,
      `query { boards(ids: [${boardIds}]) { owners { id name email kind status } subscribers { id name email kind status } } }`,
      `query { boards(ids: [${boardIds}]) { owners { id name email } subscribers { id name email } } }`,
    ]) {
      if (mapById.size > 0) break;
      try {
        const res: any = await monday.api(q);
        const boards: any[] = res?.data?.boards || [];
        boards.forEach((b) => {
          (b?.owners || []).forEach(addUser);
          (b?.subscribers || []).forEach(addUser);
        });
      } catch {
        // essayer variante suivante
      }
    }
  }

  const users = Array.from(mapById.values()).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  if (users.length > 0) {
    cachedMondayUsers = users;
  }
  return users;
}

export async function notifyMentionedUsers(
  monday: any,
  mentionedUsers: MondayDirectoryUser[],
  targetItemId: string,
  messagePreview: string
): Promise<void> {
  if (!mentionedUsers.length || !targetItemId) return;
  const cleanPreview = messagePreview.replace(/\s+/g, ' ').trim().slice(0, 180);
  await Promise.all(
    mentionedUsers.map(async (u) => {
      try {
        await monday.api(
          `mutation ($userId: ID!, $targetId: ID!, $text: String!) {
            create_notification(user_id: $userId, target_id: $targetId, target_type: Project, text: $text) {
              text
            }
          }`,
          {
            variables: {
              userId: u.id,
              targetId: targetItemId,
              text: cleanPreview,
            },
          }
        );
      } catch {
        // Notification optionnelle, ne jamais bloquer le commentaire
      }
    })
  );
}

export function buildMentionHtmlBody(
  plainText: string,
  users: MondayDirectoryUser[]
): { html: string; mentioned: MondayDirectoryUser[] } {
  const mentioned: MondayDirectoryUser[] = [];
  const seenIds = new Set<string>();
  let escaped = plainText
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  const makeLink = (u: MondayDirectoryUser) => {
    const slug = u.name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-');
    return `<a class="user_mention_editor router" href="https://groupefacility.monday.com/users/${u.id}-${slug}" data-mention-type="User" data-mention-id="${u.id}" target="_blank" rel="noopener noreferrer">@${u.name}</a>`;
  };

  // 1. Remplacer chaque @Nom complet reconnu par le vrai lien mention Monday
  const sorted = [...users].sort((a, b) => b.name.length - a.name.length);
  for (const u of sorted) {
    const safeName = u.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?<!>)@${safeName}(?![A-Za-zÀ-ÿ0-9_-])`, 'gi');
    if (re.test(escaped)) {
      if (!seenIds.has(u.id)) {
        seenIds.add(u.id);
        mentioned.push(u);
      }
      escaped = escaped.replace(re, makeLink(u));
    }
  }

  // 2. Remplacer aussi @Prénom unique (ex : @laurent, @fiona) si non encore transformé en lien
  const firstNameCounts = new Map<string, MondayDirectoryUser[]>();
  users.forEach((u) => {
    const first = u.name.trim().split(/\s+/)[0] || '';
    const key = first.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (key.length >= 3) {
      const arr = firstNameCounts.get(key) || [];
      arr.push(u);
      firstNameCounts.set(key, arr);
    }
  });
  firstNameCounts.forEach((matches) => {
    if (matches.length !== 1) return;
    const u = matches[0];
    if (seenIds.has(u.id)) return;
    const first = u.name.trim().split(/\s+/)[0];
    const safeFirst = first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?<!>)@${safeFirst}(?![A-Za-zÀ-ÿ0-9_-])`, 'gi');
    if (re.test(escaped)) {
      seenIds.add(u.id);
      mentioned.push(u);
      escaped = escaped.replace(re, makeLink(u));
    }
  });

  return {
    html: `<p>${escaped.replace(/\n/g, '<br/>')}</p>`,
    mentioned,
  };
}

export function getDefaultInboxSettings(): InboxUserSettings {
  return {
    readIds: [],
    hiddenIds: [],
  };
}

function sanitizeSettings(raw: any): InboxUserSettings {
  if (!raw || typeof raw !== 'object') return getDefaultInboxSettings();
  return {
    readIds: Array.isArray(raw.readIds)
      ? raw.readIds.filter((x: any): x is string => typeof x === 'string').slice(-MAX_READ_IDS)
      : [],
    hiddenIds: Array.isArray(raw.hiddenIds)
      ? raw.hiddenIds.filter((x: any): x is string => typeof x === 'string').slice(-MAX_HIDDEN_IDS)
      : [],
  };
}

export function readLocalInboxSettings(userKey: string): InboxUserSettings {
  try {
    const raw = localStorage.getItem(`${SETTINGS_LOCAL_PREFIX}${userKey}`);
    if (raw) return sanitizeSettings(JSON.parse(raw));
  } catch {
    // ignore
  }
  return getDefaultInboxSettings();
}

export async function loadRemoteInboxSettings(
  monday: any,
  userKey: string
): Promise<InboxUserSettings | null> {
  try {
    if (monday?.storage?.instance?.getItem) {
      const res: any = await monday.storage.instance.getItem(`inbox_prefs_${userKey}`);
      const val = res?.data?.value;
      if (val) {
        const sanitized = sanitizeSettings(JSON.parse(val));
        try {
          localStorage.setItem(`${SETTINGS_LOCAL_PREFIX}${userKey}`, JSON.stringify(sanitized));
        } catch {
          // ignore
        }
        return sanitized;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

export async function saveInboxSettings(
  monday: any,
  userKey: string,
  settings: InboxUserSettings
): Promise<void> {
  const sanitized = sanitizeSettings(settings);
  const serialized = JSON.stringify(sanitized);
  try {
    localStorage.setItem(`${SETTINGS_LOCAL_PREFIX}${userKey}`, serialized);
  } catch {
    // ignore
  }
  try {
    if (monday?.storage?.instance?.setItem) {
      await monday.storage.instance.setItem(`inbox_prefs_${userKey}`, serialized);
    }
  } catch {
    // ignore
  }
}

const norm = (s?: string) =>
  (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

export function formatRelativeDateFr(iso?: string): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  const diffMs = Date.now() - dt.getTime();
  if (diffMs < 60_000) return "À l'instant";
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `Il y a ${mins} min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Il y a ${hrs} h`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return 'Hier';
  if (days < 7) return `Il y a ${days} j`;
  return dt.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}

function fmtShortDateFr(iso?: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '';
  const dt = new Date(iso.slice(0, 10));
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
}

function getAnimatriceViewForUser(userName: string, userEmail: string): {
  animName: string | null;
  viewId: string;
} {
  const n = norm(userName);
  const e = norm(userEmail);
  if (n.includes('natacha') || e.includes('nthomas')) return { animName: 'natacha', viewId: 'secteur_natacha' };
  if (n.includes('ketty') || e.includes('kpaulin')) return { animName: 'ketty', viewId: 'secteur_ketty' };
  if (n.includes('emilie') || e.includes('etobie')) return { animName: 'emilie', viewId: 'secteur_emilie' };
  return { animName: null, viewId: 'secteur_natacha' };
}

function parseCheckbox(cv: any): boolean {
  if (!cv) return false;
  if (cv.value) {
    try {
      const p = JSON.parse(cv.value);
      if (p?.checked === true || p?.checked === 'true') return true;
    } catch {
      // ignore
    }
  }
  const t = norm(cv.text);
  return t === 'v' || t === 'true' || t === 'oui' || t === '1';
}

function isBadControl(label: string): boolean {
  const l = norm(label);
  return l.includes('bases non respect') || l.includes("plan d'action urgent");
}

function daysAgo(iso?: string): number | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return null;
  const dt = new Date(iso.slice(0, 10));
  if (Number.isNaN(dt.getTime())) return null;
  return Math.floor((Date.now() - dt.getTime()) / 86_400_000);
}

function detectMentionForUser(
  bodyHtml: string,
  textBody: string,
  userId: string,
  userName: string
): { isDirect: boolean; isAnyHumanMention: boolean } {
  const trimmedText = (textBody || '').trim();
  if (/^outgoing supermail/i.test(trimmedText) || /^incoming supermail/i.test(trimmedText)) {
    return { isDirect: false, isAnyHumanMention: false };
  }

  const html = bodyHtml || '';
  const mentionIds: string[] = [];
  const mentionRe = /data-mention-id="(\d+)"/g;
  let m: RegExpExecArray | null;
  while ((m = mentionRe.exec(html)) !== null) {
    mentionIds.push(m[1]);
  }

  const hasMentionTag = html.includes('user_mention_editor') || mentionIds.length > 0;
  const isDirectById = Boolean(userId && mentionIds.includes(String(userId)));

  const normText = norm(trimmedText);
  const parts = norm(userName).split(/\s+/).filter((p) => p.length >= 3);
  const firstName = parts[0] || '';
  const lastName = parts.length > 1 ? parts[parts.length - 1] : '';
  const fullName = norm(userName);

  const hasAtToken = (needle: string) => {
    if (!needle) return false;
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\s)@${escaped}(?:\\b|\\s|$|[.,!?:;])`, 'i');
    return re.test(normText);
  };

  const isDirectByText =
    (fullName.length >= 4 && hasAtToken(fullName)) ||
    (firstName.length >= 3 && hasAtToken(firstName)) ||
    (lastName.length >= 4 && hasAtToken(lastName)) ||
    hasAtToken('tous') ||
    hasAtToken('everyone');

  return {
    isDirect: isDirectById || isDirectByText,
    isAnyHumanMention: hasMentionTag || /(?:^|\s)@[a-zà-ÿ]{2,}/i.test(trimmedText),
  };
}

const MONTH_PREVENTIVE_COL_IDS = [
  'boolean_mm8tw6vh', // Jan
  'boolean_mm8t9qw9', // Fev
  'boolean_mm8tq7wc', // Mar
  'boolean_mm8tbh9d', // Avril
  'boolean_mm8t3vm5', // Mai
  'boolean_mm8tp8x7', // Juin
  'boolean_mm8tjh3w', // Juil
  'boolean_mm8ttrt3', // Aout
  'boolean_mm8td8pj', // Sept
  'boolean_mm8tk93x', // Oct
  'boolean_mm8tf8cp', // Nov
  'boolean_mm8t4bz2', // Dec
];

const MONTH_NAMES_FR = [
  'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
  'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre',
];

export async function fetchInboxFeed(
  monday: any,
  params: {
    userId?: string;
    userName: string;
    userEmail: string;
    isAdmin: boolean;
    permissions: UserHubPermissions;
  }
): Promise<InboxFeedResult> {
  const { userName, userEmail, isAdmin, permissions } = params;
  const userNameNorm = norm(userName);
  const userParts = userNameNorm.split(/\s+/).filter(Boolean);
  const userFirstName = userParts[0] || '';
  const userLastName = userParts.length > 1 ? userParts[userParts.length - 1] : '';
  const isGuillaume =
    norm(userEmail).includes('guillaume.daniel') ||
    norm(userEmail).includes('gdaniel') ||
    (userNameNorm.includes('guillaume') && userNameNorm.includes('daniel'));
  const items: InboxItem[] = [];

  let myUserId = params.userId || '';
  if (!myUserId) {
    try {
      const meRes: any = await monday.api(`query { me { id } }`);
      myUserId = String(meRes?.data?.me?.id || '');
    } catch {
      // ignore
    }
  }

  const tasks: Array<Promise<void>> = [];

  // 1. @ MENTIONS (80 dernières updates & replies Monday — rapide et léger, hors SuperMail)
  tasks.push(
    (async () => {
      try {
        const q = `query {
          u1: updates(limit: 80, page: 1) {
            id item_id created_at text_body body
            creator { id name }
            item { id name board { id name } }
            replies { id created_at text_body body creator { id name } }
          }
        }`;
        const res: any = await monday.api(q);
        const rawUpdates: any[] = [...(res?.data?.u1 || [])];
        const seenUpdateIds = new Set<string>();
        const seenReplyIds = new Set<string>();

        for (const u of rawUpdates) {
          const uid = String(u.id || '');
          if (!uid || seenUpdateIds.has(uid)) continue;
          seenUpdateIds.add(uid);

          const itemId = String(u.item?.id || u.item_id || '');
          const itemName = (u.item?.name || '').trim() || 'Élément Monday';
          const boardId = String(u.item?.board?.id || '');
          // Les fils de Communication Interne sont chargés proprement dans la tâche 1b ci-dessous
          if (boardId === String(BOARD_INTERNAL_COMM_ID)) continue;
          const boardName = (u.item?.board?.name || '').trim() || 'Tableau Monday';

          // Uniquement les @mentions directes (plus de « Mentions d'équipe »)
          const det = detectMentionForUser(u.body || '', u.text_body || '', myUserId, userName);
          if (det.isDirect) {
            const creatorName = u.creator?.name || 'Collaborateur';
            const cleanText = (u.text_body || '').replace(/\s+/g, ' ').trim();
            if (cleanText) {
              items.push({
                id: `mention_u_${uid}`,
                tab: 'mentions',
                category: 'mentions',
                severity: 'warning',
                hubLabel: boardName,
                title: `${creatorName} vous a mentionné`,
                subtitle: itemName,
                body: cleanText.slice(0, 260),
                author: creatorName,
                createdAt: u.created_at,
                mondayItemId: itemId || undefined,
                mondayBoardId: boardId || undefined,
                mondayUpdateId: uid,
                isDirectMention: true,
              });
            }
          }

          for (const r of u.replies || []) {
            const rid = String(r.id || '');
            if (!rid || seenReplyIds.has(rid)) continue;
            seenReplyIds.add(rid);

            const rDet = detectMentionForUser(r.body || '', r.text_body || '', myUserId, userName);
            if (rDet.isDirect) {
              const creatorName = r.creator?.name || 'Collaborateur';
              const cleanText = (r.text_body || '').replace(/\s+/g, ' ').trim();
              if (cleanText) {
                items.push({
                  id: `mention_r_${rid}`,
                  tab: 'mentions',
                  category: 'mentions',
                  severity: 'warning',
                  hubLabel: boardName,
                  title: `${creatorName} vous a mentionné en réponse`,
                  subtitle: itemName,
                  body: cleanText.slice(0, 260),
                  author: creatorName,
                  createdAt: r.created_at,
                  mondayItemId: itemId || undefined,
                  mondayBoardId: boardId || undefined,
                  mondayUpdateId: uid,
                  isDirectMention: true,
                });
              }
            }
          }
        }
      } catch (err) {
        console.warn('[Inbox] Mentions non disponibles:', err);
      }
    })()
  );

  // 1b. COMMUNICATION INTERNE (Discussions internes + @mentions directes)
  tasks.push(
    (async () => {
      try {
        const posts = await fetchInternalCommPosts(monday);
        for (const post of posts) {
          const allText = [
            post.title,
            post.message,
            ...post.mentionedNames.map((n) => `@${n}`),
            ...post.replies.map((r) => r.body),
          ].join(' ');
          const det = detectMentionForUser('', allText, myUserId, userName);
          const isMentionedByList = post.mentionedNames.some((mn) => {
            const mNorm = norm(mn);
            return (
              (userNameNorm.length >= 3 && mNorm === userNameNorm) ||
              (userFirstName.length >= 3 && mNorm.includes(userFirstName))
            );
          });
          const isMentionedById = Boolean(
            myUserId && (post.mentionedUserIds || []).includes(String(myUserId))
          );
          const isDirect = det.isDirect || isMentionedByList || isMentionedById;
          const latestReply = post.replies.length > 0 ? post.replies[post.replies.length - 1] : null;
          const lastActivity = latestReply?.createdAt || post.createdAt || post.date;

          items.push({
            id: `icomm_${post.id}`,
            tab: 'mentions',
            category: 'mentions',
            severity: isDirect ? 'warning' : 'info',
            hubLabel: `Communication Interne · ${post.category}`,
            sourceBoardName: 'Communication Interne — Discussions',
            sourceBoardId: String(BOARD_INTERNAL_COMM_ID),
            title: post.title,
            subtitle: `Par ${post.author}${post.replies.length > 0 ? ` · ${post.replies.length} réponse${post.replies.length > 1 ? 's' : ''}` : ''}`,
            body: (latestReply ? `${latestReply.author} : ${latestReply.body}` : post.message).slice(0, 260),
            author: post.author,
            createdAt: lastActivity,
            mondayItemId: post.id,
            mondayBoardId: String(BOARD_INTERNAL_COMM_ID),
            targetView: 'comm_interne',
            isDirectMention: isDirect,
            isInternalDiscussion: true,
            mentionedNames: post.mentionedNames,
          });
        }
      } catch (err) {
        console.warn('[Inbox] Communication interne non disponible:', err);
      }
    })()
  );

  // 2. SECTEURS / ANIMATRICES + PDP (> 400 H) : Fin de contrat J-15, Qualité, 11 mois, Inventaires, Stocks, Avenants
  const isQhseOwner = norm(userEmail).includes('flucas') || norm(userName).includes('fiona');
  const canSeeQhse = permissions.qhse || isAdmin || isQhseOwner;
  if (permissions.secteurs || canSeeQhse) {
    const { animName, viewId } = getAnimatriceViewForUser(userName, userEmail);
    tasks.push(
      (async () => {
        try {
          const q = `query {
            comm: boards(ids: [5044808167]) {
              groups(ids: ["group_mkzb19j1"]) {
                items_page(limit: 100) {
                  items {
                    id name
                    column_values(ids: ["color_mkzat86a", "date_mkwrkqy5", "boolean_mkwrnzkb"]) {
                      id text value
                    }
                  }
                }
              }
            }
            chantiers: boards(ids: [1976599627]) {
              groups(ids: ["topics"]) {
                items_page(limit: 450) {
                  items {
                    id name
                    column_values(ids: [
                      "color_mkrbk3jy",
                      "color_mkzyz3ay",
                      "color_mkzyx621",
                      "color_mkzycd34",
                      "date_mkzy6s01",
                      "text_mkzbnbe9",
                      "boolean_mkzad1h",
                      "date_mkx4kna3",
                      "boolean_mm1cmkmj",
                      "color_mm8chjrx",
                      "text_mkrb5wn0",
                      "color_mkxvqfcx",
                      "color_mm0eq0ve"
                    ]) {
                      id text value
                    }
                  }
                }
              }
            }
            invTodo: boards(ids: [5105902205]) {
              groups(ids: ["topics"]) {
                items_page(limit: 400) {
                  items {
                    id name
                    column_values(ids: ["date_mm843j0k", "boolean_mm84z0a4", "lookup_mm823rxr", "board_relation_mm82mpb7"]) {
                      id text value
                      ... on MirrorValue { display_value }
                      ... on BoardRelationValue { display_value }
                    }
                  }
                }
              }
            }
            invDone: boards(ids: [5105902205]) {
              groups(ids: ["group_mm8adwxm"]) {
                items_page(limit: 400) {
                  items {
                    id name
                    column_values(ids: [
                      "date_mm843j0k",
                      "lookup_mm823rxr",
                      "board_relation_mm82mpb7",
                      "boolean_mm8cddz6",
                      "boolean_mm8capb3",
                      "formula_mm89e1r4",
                      "formula_mm89hgs6",
                      "formula_mm8ccrzs",
                      "formula_mm8czcsd"
                    ]) {
                      id text value
                      ... on MirrorValue { display_value }
                      ... on BoardRelationValue { display_value }
                      ... on FormulaValue { display_value }
                    }
                  }
                }
              }
            }
          }`;
          const res: any = await monday.api(q);

          // Messages animatrices en attente (strictement pour l'animatrice destinataire dans À faire)
          if (permissions.secteurs && animName) {
            const commItems: any[] = res?.data?.comm?.[0]?.groups?.[0]?.items_page?.items || [];
            for (const it of commItems) {
              const cv: Record<string, any> = {};
              (it.column_values || []).forEach((c: any) => (cv[c.id] = c));
              if (parseCheckbox(cv['boolean_mkwrnzkb'])) continue;
              const pers = (cv['color_mkzat86a']?.text || '').trim();
              if (!norm(pers).includes(animName)) continue;
              items.push({
                id: `sect_msg_${it.id}`,
                tab: 'todo',
                category: 'secteurs',
                severity: 'warning',
                hubLabel: 'R. Secteur',
                title: `Message en attente : ${it.name}`,
                subtitle: `Destinataire : ${pers}`,
                createdAt: cv['date_mkwrkqy5']?.text || undefined,
                mondayItemId: String(it.id),
                mondayBoardId: '5044808167',
                targetView: viewId,
              });
            }
          }

          const chantiers: any[] = res?.data?.chantiers?.[0]?.groups?.[0]?.items_page?.items || [];
          const todayMidnight = new Date();
          todayMidnight.setHours(0, 0, 0, 0);

          const finContratList: InboxAlertDetail[] = [];
          const bad3List: InboxAlertDetail[] = [];
          const badOver2MList: InboxAlertDetail[] = [];
          const notSeen11MList: InboxAlertDetail[] = [];
          const visit2MList: InboxAlertDetail[] = [];
          const pdpOpenList: InboxAlertDetail[] = [];

          for (const ch of chantiers) {
            const cv: Record<string, any> = {};
            (ch.column_values || []).forEach((c: any) => (cv[c.id] = c));
            const anim = (cv['color_mkrbk3jy']?.text || '').trim();

            // PDP > 400 H pour QHSE (tous chantiers, non filtré par animatrice)
            if (canSeeQhse) {
              const pdpType = (cv['color_mkxvqfcx']?.text || '').trim();
              const pdpStatus = (cv['color_mm0eq0ve']?.text || '').trim();
              if (pdpType === '> 400 H' && norm(pdpStatus) !== 'fait') {
                pdpOpenList.push({
                  id: String(ch.id),
                  title: ch.name,
                  person: anim || 'Fiona LUCAS',
                  meta: anim ? `Secteur : ${anim}` : 'Responsable QHSE',
                  badge: pdpStatus || 'À faire',
                  mondayItemId: String(ch.id),
                  mondayBoardId: '1976599627',
                });
              }
            }

            if (!permissions.secteurs) continue;
            if (animName && !norm(anim).includes(animName)) continue;

            // 1. Fin de contrat J-15 (Matériel & produits à récupérer)
            const dateFinRaw = (cv['date_mkx4kna3']?.text || '').trim();
            const finVu = parseCheckbox(cv['boolean_mm1cmkmj']);
            if (dateFinRaw && !finVu) {
              const dFin = new Date(dateFinRaw.slice(0, 10));
              if (!Number.isNaN(dFin.getTime())) {
                dFin.setHours(0, 0, 0, 0);
                const daysRem = Math.round((dFin.getTime() - todayMidnight.getTime()) / 86_400_000);
                if (daysRem <= 15 && daysRem >= -60) {
                  const cle = (cv['text_mkrb5wn0']?.text || '').trim();
                  const hyg = (cv['color_mm8chjrx']?.text || '').trim();
                  finContratList.push({
                    id: String(ch.id),
                    title: ch.name,
                    person: anim || 'Non assigné',
                    meta: `${daysRem >= 0 ? `Dans ${daysRem} j.` : `Dépassé de ${Math.abs(daysRem)} j.`}${cle ? ` · Clé ${cle}` : ''}${hyg ? ` · Hygiène : ${hyg}` : ''}`,
                    badge: fmtShortDateFr(dateFinRaw),
                    mondayItemId: String(ch.id),
                    mondayBoardId: '1976599627',
                  });
                }
              }
            }

            // 2-4. Contrôles qualité & 11 mois
            const c1 = (cv['color_mkzyz3ay']?.text || '').trim();
            const c2 = (cv['color_mkzyx621']?.text || '').trim();
            const c3 = (cv['color_mkzycd34']?.text || '').trim();
            const lastCtrl = (cv['date_mkzy6s01']?.text || '').trim();
            const dAgo = daysAgo(lastCtrl);

            if (isBadControl(c1) && isBadControl(c2) && isBadControl(c3)) {
              bad3List.push({
                id: String(ch.id),
                title: ch.name,
                person: anim || 'Non assigné',
                meta: anim || undefined,
                badge: fmtShortDateFr(lastCtrl) || '3 contrôles',
                mondayItemId: String(ch.id),
                mondayBoardId: '1976599627',
              });
            } else if (isBadControl(c1) && dAgo !== null && dAgo > 60) {
              badOver2MList.push({
                id: String(ch.id),
                title: ch.name,
                person: anim || 'Non assigné',
                meta: anim || undefined,
                badge: fmtShortDateFr(lastCtrl),
                mondayItemId: String(ch.id),
                mondayBoardId: '1976599627',
              });
            }

            if (dAgo !== null && dAgo >= 335) {
              notSeen11MList.push({
                id: String(ch.id),
                title: ch.name,
                person: anim || 'Non assigné',
                meta: anim || undefined,
                badge: fmtShortDateFr(lastCtrl),
                mondayItemId: String(ch.id),
                mondayBoardId: '1976599627',
              });
            }

            // Visites des 2 mois
            const txt2m = (cv['text_mkzbnbe9']?.text || '').trim();
            const rdvDone = parseCheckbox(cv['boolean_mkzad1h']);
            if (txt2m && !rdvDone) {
              visit2MList.push({
                id: String(ch.id),
                title: ch.name,
                person: anim || 'Non assigné',
                meta: txt2m,
                mondayItemId: String(ch.id),
                mondayBoardId: '1976599627',
              });
            }
          }

          if (visit2MList.length > 0 && animName) {
            items.push({
              id: `sect_v2m_${visit2MList.length}`,
              tab: 'todo',
              category: 'secteurs',
              severity: 'warning',
              hubLabel: 'R. Secteur',
              sourceBoardName: 'Tableau complet chantier',
              sourceBoardId: '1976599627',
              title: `${visit2MList.length} visite${visit2MList.length > 1 ? 's' : ''} des 2 mois à planifier`,
              subtitle: visit2MList.slice(0, 2).map((d) => d.title).join(' · '),
              targetView: viewId,
              targetSection: 'chantiers',
              count: visit2MList.length,
              details: visit2MList,
            });
          }

          if (finContratList.length > 0) {
            items.push({
              id: `sect_fincontrat_${finContratList.map((x) => x.id).join('_')}`,
              tab: 'alerts',
              category: 'secteurs',
              severity: 'critical',
              hubLabel: 'R. Secteur',
              sourceBoardName: 'Tableau complet chantier',
              sourceBoardId: '1976599627',
              title: 'Fin de contrat (J-15) — Matériel & produits à récupérer',
              subtitle: finContratList.slice(0, 2).map((d) => d.title).join(' · '),
              targetView: viewId,
              targetSection: 'chantiers',
              count: finContratList.length,
              details: finContratList,
            });
          }
          if (bad3List.length > 0) {
            items.push({
              id: `sect_bad3_${bad3List.length}`,
              tab: 'alerts',
              category: 'secteurs',
              severity: 'critical',
              hubLabel: 'R. Secteur',
              sourceBoardName: 'Tableau complet chantier',
              sourceBoardId: '1976599627',
              title: 'Clients insatisfaits (3 contrôles consécutifs)',
              subtitle: bad3List.slice(0, 2).map((d) => d.title).join(' · '),
              targetView: viewId,
              targetSection: 'chantiers',
              count: bad3List.length,
              details: bad3List,
            });
          }
          if (badOver2MList.length > 0) {
            items.push({
              id: `sect_bad2m_${badOver2MList.length}`,
              tab: 'alerts',
              category: 'secteurs',
              severity: 'warning',
              hubLabel: 'R. Secteur',
              sourceBoardName: 'Tableau complet chantier',
              sourceBoardId: '1976599627',
              title: 'Contrôles insatisfaisants (> 2 mois sans revérification)',
              subtitle: badOver2MList.slice(0, 2).map((d) => d.title).join(' · '),
              targetView: viewId,
              targetSection: 'chantiers',
              count: badOver2MList.length,
              details: badOver2MList,
            });
          }
          if (notSeen11MList.length > 0) {
            items.push({
              id: `sect_11m_${notSeen11MList.length}`,
              tab: 'alerts',
              category: 'secteurs',
              severity: 'warning',
              hubLabel: 'R. Secteur',
              sourceBoardName: 'Tableau complet chantier',
              sourceBoardId: '1976599627',
              title: 'Chantiers non vus depuis 11 mois',
              subtitle: notSeen11MList.slice(0, 2).map((d) => d.title).join(' · '),
              targetView: viewId,
              targetSection: 'chantiers',
              count: notSeen11MList.length,
              details: notSeen11MList,
            });
          }

          // 5-7. Inventaires à faire, Stocks à récupérer & Avenants à faire
          if (permissions.secteurs) {
            const invTodoItems: any[] = res?.data?.invTodo?.[0]?.groups?.[0]?.items_page?.items || [];
            const invDueList: InboxAlertDetail[] = [];
            for (const it of invTodoItems) {
              const cv: Record<string, any> = {};
              (it.column_values || []).forEach((c: any) => (cv[c.id] = c));
              if (parseCheckbox(cv['boolean_mm84z0a4'])) continue;
              const anim = (cv['lookup_mm823rxr']?.display_value || cv['lookup_mm823rxr']?.text || '').trim();
              if (animName && !norm(anim).includes(animName)) continue;
              const dt = (cv['date_mm843j0k']?.text || '').trim();
              const d = daysAgo(dt);
              if (d !== null && d <= 182) continue;
              const chName = (cv['board_relation_mm82mpb7']?.display_value || it.name || '').trim();
              invDueList.push({
                id: String(it.id),
                title: chName,
                person: anim || 'Non assigné',
                meta: anim || undefined,
                badge: dt ? fmtShortDateFr(dt) : 'À planifier',
                mondayItemId: String(it.id),
                mondayBoardId: '5105902205',
              });
            }
            if (invDueList.length > 0) {
              items.push({
                id: `sect_invdue_${invDueList.length}`,
                tab: 'alerts',
                category: 'secteurs',
                severity: 'info',
                hubLabel: 'R. Secteur · Conso',
                sourceBoardName: 'Inventaires Consommables',
                sourceBoardId: '5105902205',
                title: 'Inventaires consommables à faire',
                subtitle: 'Inventaires > 182 jours ou à planifier',
                targetView: viewId,
                targetSection: 'inventaire',
                count: invDueList.length,
                details: invDueList,
              });
            }

            // Actions suite inventaire (dédupliquées par chantier : la plus récente)
            const invDoneItems: any[] = res?.data?.invDone?.[0]?.groups?.[0]?.items_page?.items || [];
            const latestBySite = new Map<string, { dt: string; it: any; cv: Record<string, any>; chName: string; anim: string }>();
            for (const it of invDoneItems) {
              const cv: Record<string, any> = {};
              (it.column_values || []).forEach((c: any) => (cv[c.id] = c));
              const anim = (cv['lookup_mm823rxr']?.display_value || cv['lookup_mm823rxr']?.text || '').trim();
              if (animName && !norm(anim).includes(animName)) continue;
              const chName = (cv['board_relation_mm82mpb7']?.display_value || it.name || '').trim();
              if (!chName) continue;
              const dt = (cv['date_mm843j0k']?.text || '').trim();
              const key = norm(chName);
              const existing = latestBySite.get(key);
              if (!existing || dt > existing.dt) {
                latestBySite.set(key, { dt, it, cv, chName, anim });
              }
            }

            const stocksList: InboxAlertDetail[] = [];
            const avenantsList: InboxAlertDetail[] = [];
            latestBySite.forEach(({ dt, it, cv, chName, anim }) => {
              const recupDone = parseCheckbox(cv['boolean_mm8cddz6']);
              const avenDone = parseCheckbox(cv['boolean_mm8capb3']);
              const recapRecup = String(cv['formula_mm89e1r4']?.display_value || cv['formula_mm89e1r4']?.text || '').trim();
              const recapAven = String(cv['formula_mm89hgs6']?.display_value || cv['formula_mm89hgs6']?.text || '').trim();
              const ecoDir = parseFloat(String(cv['formula_mm8ccrzs']?.display_value || cv['formula_mm8ccrzs']?.text || '0').replace(',', '.')) || 0;
              const eco12 = parseFloat(String(cv['formula_mm8czcsd']?.display_value || cv['formula_mm8czcsd']?.text || '0').replace(',', '.')) || 0;

              if (!recupDone && (ecoDir > 0 || (recapRecup && !/^0|aucun|rien|-$/i.test(recapRecup)))) {
                stocksList.push({
                  id: String(it.id),
                  title: chName,
                  person: anim || 'Non assigné',
                  meta: anim || fmtShortDateFr(dt),
                  badge: ecoDir > 0 ? `${Math.round(ecoDir)} €` : 'À récupérer',
                  mondayItemId: String(it.id),
                  mondayBoardId: '5105902205',
                });
              }
              if (!avenDone && (eco12 > 0 || (recapAven && !/^0|aucun|rien|-$/i.test(recapAven)))) {
                avenantsList.push({
                  id: String(it.id),
                  title: chName,
                  person: anim || 'Non assigné',
                  meta: anim || fmtShortDateFr(dt),
                  badge: eco12 > 0 ? `${Math.round(eco12)} €/an` : 'Avenant',
                  mondayItemId: String(it.id),
                  mondayBoardId: '5105902205',
                });
              }
            });

            if (stocksList.length > 0) {
              items.push({
                id: `sect_stocks_${stocksList.length}`,
                tab: 'alerts',
                category: 'secteurs',
                severity: 'info',
                hubLabel: 'R. Secteur · Conso',
                sourceBoardName: 'Inventaires Consommables',
                sourceBoardId: '5105902205',
                title: 'Stocks à récupérer (suite inventaire)',
                subtitle: stocksList.slice(0, 2).map((d) => d.title).join(' · '),
                targetView: viewId,
                targetSection: 'inventaire',
                count: stocksList.length,
                details: stocksList,
              });
            }
            if (avenantsList.length > 0) {
              items.push({
                id: `sect_avenants_${avenantsList.length}`,
                tab: 'alerts',
                category: 'secteurs',
                severity: 'info',
                hubLabel: 'R. Secteur · Conso',
                sourceBoardName: 'Inventaires Consommables',
                sourceBoardId: '5105902205',
                title: 'Avenants consommables à faire',
                subtitle: avenantsList.slice(0, 2).map((d) => d.title).join(' · '),
                targetView: viewId,
                targetSection: 'inventaire',
                count: avenantsList.length,
                details: avenantsList,
              });
            }
          }

          if (pdpOpenList.length > 0) {
            items.push({
              id: `qhse_pdp_open_${pdpOpenList.length}`,
              tab: 'alerts',
              category: 'qhse',
              severity: 'info',
              hubLabel: 'QHSE · Plans de Prévention',
              sourceBoardName: 'Tableau complet chantier (PDP)',
              sourceBoardId: '1976599627',
              title: 'Plans de Prévention (> 400 H) à finaliser',
              subtitle: pdpOpenList.slice(0, 2).map((d) => d.title).join(' · '),
              targetView: 'qhse_fiona',
              targetSection: 'pdp',
              count: pdpOpenList.length,
              details: pdpOpenList,
            });
          }
        } catch (err) {
          console.warn('[Inbox] Secteurs/PDP non disponibles:', err);
        }
      })()
    );
  }

  // 3. QHSE (Enquêtes AT, Arrêts > 30j, Trousses, PA QSE & Sous-éléments où TU es Pilote)
  if (canSeeQhse) {
    tasks.push(
      (async () => {
        try {
          const q = `query {
            at: boards(ids: [5088992112]) {
              items_page(limit: 150) {
                items {
                  id name
                  column_values(ids: ["status", "numeric_mkz5ce51", "date_mkz5mxyk", "text_mkynpadx", "text_mkyn8egg", "dropdown_mkz5jkcj", "color_mm9xh5ks"]) {
                    id text
                  }
                }
              }
            }
            pa: boards(ids: [5088996108]) {
              items_page(limit: 150) {
                items {
                  id name
                  group { id title }
                  column_values(ids: ["color_mkzt8mng", "color_mm2csmzz", "dropdown_mkyn5t4h", "status"]) {
                    id text
                  }
                  subitems {
                    id name
                    column_values(ids: ["dropdown_mm0xws5p", "status"]) {
                      id text
                    }
                  }
                }
              }
            }
            trousses: boards(ids: [5109024255]) {
              items_page(limit: 100) {
                items {
                  id name
                  column_values(ids: ["color_mm9mznr5", "text_mm9mcf75"]) {
                    id text
                  }
                }
              }
            }
          }`;
          const res: any = await monday.api(q);
          const atItems: any[] = res?.data?.at?.[0]?.items_page?.items || [];
          const nowMs = Date.now();

          for (const a of atItems) {
            const cv: Record<string, any> = {};
            (a.column_values || []).forEach((c: any) => (cv[c.id] = c));
            const enquete = norm(cv['status']?.text);
            const rawJours = parseFloat((cv['numeric_mkz5ce51']?.text || '0').replace(',', '.')) || 0;
            const salarie = (cv['text_mkynpadx']?.text || '').trim();
            const lieu = (cv['text_mkyn8egg']?.text || '').trim();
            const typeAt = (cv['dropdown_mkz5jkcj']?.text || '').trim();
            const statutArret = norm(cv['color_mm9xh5ks']?.text);
            const dt = (cv['date_mkz5mxyk']?.text || '').trim();

            const isEnCours = statutArret.includes('cours');
            const dtMs = dt ? new Date(dt + 'T00:00:00').getTime() : NaN;
            const ageDays = Number.isFinite(dtMs) ? Math.floor((nowMs - dtMs) / 86400000) : 9999;
            const joursEff = isEnCours && Number.isFinite(dtMs)
              ? Math.max(1, ageDays + 1)
              : Math.round(rawJours);

            if (enquete === 'a faire' && isQhseOwner) {
              items.push({
                id: `qhse_enq_${a.id}`,
                tab: 'todo',
                category: 'qhse',
                severity: 'warning',
                hubLabel: 'QHSE · Enquête AT',
                sourceBoardName: 'Accidents de Travail',
                sourceBoardId: '5088992112',
                title: `Enquête AT à réaliser : ${salarie || a.name}`,
                subtitle: `${lieu ? `${lieu} · ` : ''}${a.name}`,
                createdAt: dt || undefined,
                mondayItemId: String(a.id),
                mondayBoardId: '5088992112',
                targetView: 'qhse_fiona',
                targetSection: 'accidents',
              });
            }

            // 1 alerte individuelle par accident actif / critique / enquête à faire / récent (<30j)
            const needsAlert =
              isEnCours ||
              joursEff > 30 ||
              enquete === 'a faire' ||
              (ageDays >= 0 && ageDays <= 30);

            if (needsAlert) {
              const reasons: string[] = [];
              if (isEnCours) reasons.push(`Arrêt en cours (J+${joursEff})`);
              else if (joursEff > 30) reasons.push(`${joursEff} j d'arrêt (> 30j)`);
              if (enquete === 'a faire') reasons.push('Enquête AT à faire');
              if (reasons.length === 0) reasons.push(`Déclaré le ${fmtShortDateFr(dt)}`);

              const sev: 'critical' | 'warning' | 'info' =
                joursEff > 30 ? 'critical' : isEnCours || enquete === 'a faire' ? 'warning' : 'info';

              items.push({
                id: `qhse_at_${a.id}`,
                tab: 'alerts',
                category: 'qhse',
                severity: sev,
                hubLabel: `QHSE · ${typeAt || 'Accident'}`,
                sourceBoardName: 'Accidents de Travail',
                sourceBoardId: '5088992112',
                title: `${salarie || 'Salarié'} — ${reasons.join(' · ')}`,
                subtitle: `${lieu ? `${lieu} · ` : ''}${a.name}`,
                createdAt: dt || undefined,
                mondayItemId: String(a.id),
                mondayBoardId: '5088992112',
                targetView: 'qhse_fiona',
                targetSection: 'accidents',
              });
            }
          }

          const paItems: any[] = res?.data?.pa?.[0]?.items_page?.items || [];
          const animRemonteesList: InboxAlertDetail[] = [];

          for (const p of paItems) {
            const isClosed =
              p.group?.id === 'group_mm19sz3f' || norm(p.group?.title).includes('clotur');
            if (isClosed) continue;
            const cv: Record<string, any> = {};
            (p.column_values || []).forEach((c: any) => (cv[c.id] = c));
            const statut = norm(cv['status']?.text);
            if (statut === 'fait') continue;
            const pilote = (cv['color_mkzt8mng']?.text || '').trim();
            const priorite = (cv['color_mm2csmzz']?.text || '').trim();
            const origine = norm(cv['dropdown_mkyn5t4h']?.text);

            if (origine.includes('animatrice') || (origine.includes('remontee terrain') && !statut)) {
              animRemonteesList.push({
                id: String(p.id),
                title: p.name,
                person: pilote || 'Fiona LUCAS',
                meta: pilote ? `Pilote : ${pilote}` : 'Nouvelle remontée terrain (non traitée)',
                badge: !statut ? 'Nouveau (à traiter)' : priorite || 'En cours',
                mondayItemId: String(p.id),
                mondayBoardId: '5088996108',
              });
            }

            if (userFirstName && norm(pilote).includes(userFirstName)) {
              items.push({
                id: `qhse_pa_${p.id}`,
                tab: 'todo',
                category: 'qhse',
                severity: norm(priorite).includes('urgent') ? 'critical' : 'info',
                hubLabel: 'QHSE · PA QSE',
                sourceBoardName: 'Plan d’Actions QSE',
                sourceBoardId: '5088996108',
                title: p.name,
                subtitle: `Assigné à vous (${pilote})${priorite ? ` · ${priorite}` : ''}`,
                mondayItemId: String(p.id),
                mondayBoardId: '5088996108',
                targetView: 'qhse_fiona',
                targetSection: 'pa_qse',
              });
            }

            // Sous-éléments PA QSE assignés à la personne connectée !
            for (const sub of p.subitems || []) {
              const scv: Record<string, any> = {};
              (sub.column_values || []).forEach((c: any) => (scv[c.id] = c));
              const subSt = norm(scv['status']?.text);
              if (subSt === 'fait') continue;
              const subPilote = (scv['dropdown_mm0xws5p']?.text || '').trim();
              if (userFirstName && norm(subPilote).includes(userFirstName)) {
                items.push({
                  id: `qhse_pasub_${sub.id}`,
                  tab: 'todo',
                  category: 'qhse',
                  severity: 'info',
                  hubLabel: 'QHSE · Sous-tâche PA',
                  sourceBoardName: 'Plan d’Actions QSE',
                  sourceBoardId: '5088996108',
                  title: sub.name,
                  subtitle: `Action : ${p.name}`,
                  mondayItemId: String(p.id),
                  mondayBoardId: '5088996108',
                  targetView: 'qhse_fiona',
                  targetSection: 'pa_qse',
                });
              }
            }
          }

          if (animRemonteesList.length > 0) {
            items.push({
              id: `qhse_anim_open_${animRemonteesList.length}`,
              tab: 'alerts',
              category: 'qhse',
              severity: 'warning',
              hubLabel: 'QHSE',
              sourceBoardName: 'Plan d’Actions QSE',
              sourceBoardId: '5088996108',
              title: 'Remontées Animatrices en cours',
              subtitle: animRemonteesList.slice(0, 2).map((d) => d.title).join(' · '),
              targetView: 'qhse_fiona',
              targetSection: 'animatrices',
              count: animRemonteesList.length,
              details: animRemonteesList,
            });
          }

          const trousses: any[] = res?.data?.trousses?.[0]?.items_page?.items || [];
          const badTroussesList: InboxAlertDetail[] = [];
          for (const t of trousses) {
            const cv: Record<string, any> = {};
            (t.column_values || []).forEach((c: any) => (cv[c.id] = c));
            const st = (cv['color_mm9mznr5']?.text || '').trim();
            const stNorm = norm(st);
            if (stNorm.includes('incompl') || stNorm.includes('perdu')) {
              const aff = (cv['text_mm9mcf75']?.text || '').trim();
              badTroussesList.push({
                id: String(t.id),
                title: `Trousse ${t.name}`,
                person: aff || 'Fiona LUCAS',
                meta: aff ? `Affectée à : ${aff}` : 'À vérifier / réapprovisionner',
                badge: st,
                mondayItemId: String(t.id),
                mondayBoardId: '5109024255',
              });
            }
          }
          if (badTroussesList.length > 0) {
            items.push({
              id: `qhse_trousses_${badTroussesList.length}`,
              tab: 'alerts',
              category: 'qhse',
              severity: 'critical',
              hubLabel: 'QHSE · Trousses',
              sourceBoardName: 'Gestion des trousses de secours',
              sourceBoardId: '5109024255',
              title: 'Trousses de secours Incomplètes / Perdues',
              subtitle: badTroussesList.slice(0, 2).map((d) => d.title).join(' · '),
              targetView: 'qhse_fiona',
              targetSection: 'trousses',
              count: badTroussesList.length,
              details: badTroussesList,
            });
          }
        } catch (err) {
          console.warn('[Inbox] QHSE non disponible:', err);
        }
      })()
    );
  }

  // 4. MATÉRIELS / ERP (Réparations machines ouvertes + Maintenances préventives du mois en cours)
  if (permissions.atelier) {
    const curMonthIdx = new Date().getMonth();
    const curMonthCol = MONTH_PREVENTIVE_COL_IDS[curMonthIdx];
    const curMonthName = MONTH_NAMES_FR[curMonthIdx];
    tasks.push(
      (async () => {
        try {
          const q = `query {
            reps: boards(ids: [5106693291]) {
              items_page(limit: 100) {
                items {
                  id name
                  column_values(ids: ["color_mm8vp2nd", "text_mm8vhwst", "date_mm8g4vq6"]) {
                    id text
                  }
                }
              }
            }
            mach: boards(ids: [5106585240]) {
              items_page(limit: 300) {
                items {
                  id name
                  column_values(ids: ["boolean_mm8tv8zy", "${curMonthCol}", "dropdown_mm8d4vj2", "color_mm8dremb"]) {
                    id text value
                  }
                }
              }
            }
          }`;
          const res: any = await monday.api(q);
          const reps: any[] = res?.data?.reps?.[0]?.items_page?.items || [];
          const openRepsList: InboxAlertDetail[] = [];
          for (const r of reps) {
            const cv: Record<string, any> = {};
            (r.column_values || []).forEach((c: any) => (cv[c.id] = c));
            const st = (cv['color_mm8vp2nd']?.text || '').trim();
            if (st && !norm(st).includes('repar')) {
              openRepsList.push({
                id: String(r.id),
                title: r.name,
                person: 'Atelier / Christophe',
                meta: (cv['text_mm8vhwst']?.text || '').trim() || undefined,
                badge: st,
                mondayItemId: String(r.id),
                mondayBoardId: '5106693291',
              });
            }
          }
          if (openRepsList.length > 0) {
            items.push({
              id: `atelier_reps_${openRepsList.length}`,
              tab: 'alerts',
              category: 'atelier',
              severity: 'critical',
              hubLabel: 'Matériels & Atelier',
              sourceBoardName: 'Réparation machines',
              sourceBoardId: '5106693291',
              title: 'Machines en panne / réparation à traiter',
              subtitle: openRepsList.slice(0, 2).map((d) => d.title).join(' · '),
              targetView: 'atelier_erp',
              targetSection: 'indicators',
              count: openRepsList.length,
              details: openRepsList,
            });
          }

          const machItems: any[] = res?.data?.mach?.[0]?.items_page?.items || [];
          const prevList: InboxAlertDetail[] = [];
          for (const m of machItems) {
            const cv: Record<string, any> = {};
            (m.column_values || []).forEach((c: any) => (cv[c.id] = c));
            if (parseCheckbox(cv['boolean_mm8tv8zy']) && parseCheckbox(cv[curMonthCol])) {
              const site = (cv['dropdown_mm8d4vj2']?.text || '').trim();
              prevList.push({
                id: String(m.id),
                title: m.name,
                person: 'Atelier / Christophe',
                meta: site || undefined,
                badge: curMonthName,
                mondayItemId: String(m.id),
                mondayBoardId: '5106585240',
              });
            }
          }
          if (prevList.length > 0) {
            items.push({
              id: `atelier_prev_${curMonthIdx}_${prevList.length}`,
              tab: 'alerts',
              category: 'atelier',
              severity: 'warning',
              hubLabel: 'Matériels & Atelier',
              sourceBoardName: 'Liste des machines',
              sourceBoardId: '5106585240',
              title: `Maintenances préventives — ${curMonthName}`,
              subtitle: prevList.slice(0, 2).map((d) => d.title).join(' · '),
              targetView: 'atelier_erp',
              targetSection: 'agenda',
              count: prevList.length,
              details: prevList,
            });
          }
        } catch (err) {
          console.warn('[Inbox] Atelier non disponible:', err);
        }
      })()
    );
  }

  // 5. VÉHICULES (Alertes Géolocalisation de la dernière semaine archivée)
  if (permissions.direction) {
    tasks.push(
      (async () => {
        try {
          const q = `query {
            boards(ids: [5108497111]) {
              groups {
                id title
                items_page(limit: 60) {
                  items {
                    id name
                    column_values(ids: ["text_mm9d6acj", "text_mm9d3mgk", "color_mm9d8gsk"]) {
                      id text
                    }
                  }
                }
              }
            }
          }`;
          const res: any = await monday.api(q);
          const groups: any[] = res?.data?.boards?.[0]?.groups || [];
          const latestGroup = groups.find((g) => (g.items_page?.items || []).length > 0);
          if (latestGroup) {
            const geoAlerts: InboxAlertDetail[] = [];
            for (const it of latestGroup.items_page?.items || []) {
              const cv: Record<string, any> = {};
              (it.column_values || []).forEach((c: any) => (cv[c.id] = c));
              const al = (cv['color_mm9d8gsk']?.text || '').trim();
              if (al && al !== 'Conforme' && al !== 'Inactif') {
                const immat = (cv['text_mm9d6acj']?.text || it.name || '').trim();
                const cond = (cv['text_mm9d3mgk']?.text || '').trim();
                geoAlerts.push({
                  id: String(it.id),
                  title: immat,
                  person: cond || 'Vincent / Direction',
                  meta: cond || undefined,
                  badge: al,
                  mondayItemId: String(it.id),
                  mondayBoardId: '5108497111',
                });
              }
            }
            if (geoAlerts.length > 0) {
              items.push({
                id: `veh_geo_${latestGroup.id}_${geoAlerts.length}`,
                tab: 'alerts',
                category: 'direction',
                severity: 'warning',
                hubLabel: 'Véhicules · Géoloc',
                sourceBoardName: 'Synthèse Géolocalisation',
                sourceBoardId: '5108497111',
                title: `Alertes géolocalisation (${latestGroup.title})`,
                subtitle: geoAlerts.slice(0, 2).map((d) => `${d.title} (${d.badge})`).join(' · '),
                targetView: 'direction_vincent',
                targetSection: 'section-geoloc',
                count: geoAlerts.length,
                details: geoAlerts,
              });
            }
          }
        } catch (err) {
          console.warn('[Inbox] Véhicules non disponibles:', err);
        }
      })()
    );
  }

  // 6. ROADMAP / BOÎTE À IDÉES (Tâches assignées à Guillaume/Admins + Nouveautés livrées)
  tasks.push(
    (async () => {
      try {
        const q = `query {
          boards(ids: [5105479748]) {
            items_page(limit: 120) {
              items {
                id name created_at
                group { id title }
                column_values(ids: ["color_mm7yntfh", "multi_selectp70jvoio", "status", "dropdown_mm978xpa", "short_text2v8w5gvp", "multiple_person_mm9njpgb"]) {
                  id text value
                }
              }
            }
          }
        }`;
        const res: any = await monday.api(q);
        const rmItems: any[] = res?.data?.boards?.[0]?.items_page?.items || [];

        for (const it of rmItems) {
          const cv: Record<string, any> = {};
          (it.column_values || []).forEach((c: any) => (cv[c.id] = c));
          const isDone = it.group?.id === 'group_mm7y1vv8' || norm(cv['status']?.text) === 'fait';
          const prio = (cv['color_mm7yntfh']?.text || '').trim();
          const pole = (cv['multi_selectp70jvoio']?.text || '').trim();
          const author = (cv['dropdown_mm978xpa']?.text || '').trim();
          const descText = (cv['short_text2v8w5gvp']?.text || '').trim();

          // Détection @Mention directe dans le titre ou la description d'une demande ouverte
          if (!isDone) {
            const combinedRm = `${it.name || ''} ${descText}`;
            if (combinedRm.includes('@')) {
              const normCombined = norm(combinedRm);
              const matchedDirect =
                (userNameNorm.length >= 3 && normCombined.includes(`@${userNameNorm}`)) ||
                (userFirstName.length >= 3 &&
                  new RegExp(`@${userFirstName}(?![a-z0-9_-])`, 'i').test(normCombined)) ||
                (userLastName.length >= 3 &&
                  new RegExp(`@${userLastName}(?![a-z0-9_-])`, 'i').test(normCombined));
              if (matchedDirect) {
                items.push({
                  id: `rm_mention_${it.id}`,
                  tab: 'mentions',
                  category: 'mentions',
                  severity: 'info',
                  hubLabel: pole ? `Boîte à Idées · ${pole}` : 'Boîte à Idées',
                  title: author ? `${author} vous a mentionné dans une idée` : 'Mention dans la Boîte à Idées',
                  subtitle: it.name,
                  body: descText ? descText.slice(0, 260) : it.name,
                  author: author || 'Collaborateur',
                  createdAt: it.created_at,
                  mondayItemId: String(it.id),
                  mondayBoardId: '5105479748',
                  targetView: 'roadmap',
                  isDirectMention: true,
                });
              }
            }
          }

          const isByCurrentUser = Boolean(userFirstName && norm(author).includes(userFirstName));

          // Détection assignation dans la colonne native "Personnes" (multiple_person_mm9njpgb)
          let hasAnyAssignee = false;
          let isAssignedToCurrentUser = false;
          if (!isDone && cv['multiple_person_mm9njpgb']) {
            const pText = norm(cv['multiple_person_mm9njpgb']?.text || '');
            let pIds: string[] = [];
            if (cv['multiple_person_mm9njpgb']?.value) {
              try {
                const parsedP = JSON.parse(cv['multiple_person_mm9njpgb'].value);
                if (Array.isArray(parsedP?.personsAndTeams)) {
                  pIds = parsedP.personsAndTeams
                    .filter((x: any) => !x.kind || x.kind === 'person')
                    .map((x: any) => String(x.id));
                }
              } catch {
                // ignore
              }
            }
            hasAnyAssignee = pIds.length > 0 || pText.length > 0;
            if (myUserId && pIds.includes(String(myUserId))) {
              isAssignedToCurrentUser = true;
            } else if (
              pText &&
              ((userNameNorm.length >= 3 && pText.includes(userNameNorm)) ||
                (userFirstName.length >= 3 && pText.includes(userFirstName)))
            ) {
              isAssignedToCurrentUser = true;
            }
          }

          if (!isDone && isAssignedToCurrentUser) {
            const isUrgent = prio.includes('1');
            items.push({
              id: `rm_assigned_${it.id}`,
              tab: 'todo',
              category: 'roadmap',
              severity: isUrgent ? 'critical' : 'warning',
              hubLabel: pole ? `Boîte à Idées · ${pole}` : 'Boîte à Idées',
              title: it.name,
              subtitle: `Assigné à vous${author ? ` · par ${author}` : ''}${prio ? ` · ${prio}` : ''}`,
              body: descText ? descText.slice(0, 220) : undefined,
              author: author || undefined,
              createdAt: it.created_at,
              mondayItemId: String(it.id),
              mondayBoardId: '5105479748',
              targetView: 'roadmap',
              isDirectAssignment: true,
            });
          } else if (!isDone && isGuillaume && !hasAnyAssignee) {
            // Pour Guillaume : toutes les tâches Roadmap ouvertes (de Laurent, de lui-même ou historiques sans assigné externe)
            const isUrgent = prio.includes('1');
            const originLabel = author
              ? isByCurrentUser
                ? 'Votre tâche Roadmap'
                : `Demandé par ${author}`
              : 'Tâche Roadmap en cours';
            items.push({
              id: `rm_todo_${it.id}`,
              tab: 'todo',
              category: 'roadmap',
              severity: isUrgent ? 'critical' : isByCurrentUser ? 'info' : 'warning',
              hubLabel: pole ? `Roadmap · ${pole}` : 'Roadmap',
              title: it.name,
              subtitle: `${originLabel}${prio ? ` · ${prio}` : ''}`,
              body: descText ? descText.slice(0, 180) : undefined,
              author: author || undefined,
              createdAt: it.created_at,
              mondayItemId: String(it.id),
              mondayBoardId: '5105479748',
              targetView: 'roadmap',
            });
          } else if (!isDone && isAdmin && !isGuillaume && prio.includes('1')) {
            items.push({
              id: `rm_todo_${it.id}`,
              tab: 'todo',
              category: 'roadmap',
              severity: 'critical',
              hubLabel: pole ? `Roadmap · ${pole}` : 'Boîte à Idées',
              title: it.name,
              subtitle: `${prio}${author ? ` · par ${author}` : ''}`,
              createdAt: it.created_at,
              mondayItemId: String(it.id),
              mondayBoardId: '5105479748',
              targetView: 'roadmap',
            });
          }

          if (!isDone && isByCurrentUser && norm(cv['status']?.text).includes('bloqu')) {
            items.push({
              id: `rm_blocked_${it.id}`,
              tab: 'todo',
              category: 'roadmap',
              severity: 'warning',
              hubLabel: 'Boîte à Idées',
              title: `Votre demande est bloquée : ${it.name}`,
              subtitle: pole || 'Boîte à Idées',
              createdAt: it.created_at,
              mondayItemId: String(it.id),
              mondayBoardId: '5105479748',
              targetView: 'roadmap',
            });
          }
        }
      } catch (err) {
        console.warn('[Inbox] Roadmap non disponible:', err);
      }
    })()
  );

  // 6b. COMMERCIAL / PROSPECTION BREVO (Alerte Contacts Chauds >= 2 e-mails ouverts non encore appelés)
  if (permissions.commercial) {
    tasks.push(
      (async () => {
        try {
          const prospection = await fetchProspectionState(false);
          const insightsByEmail = prospection.insights?.byEmail || {};
          const hotDetails: InboxAlertDetail[] = [];
          const seenEmails = new Set<string>();

          for (const c of Object.values(prospection.contacts || {})) {
            if (c.contactedCommercial) continue;
            const em = String(c.email || '').trim().toLowerCase();
            const ins = em ? insightsByEmail[em] : undefined;
            const stepOpens = Object.values(c.stepStates || {}).filter(
              (s) => s.status === 'opened' || s.status === 'clicked'
            ).length;
            const distinctOpens = Math.max(stepOpens, ins?.distinctOpenedCount || 0);
            const clicks = Math.max(
              Object.values(c.stepStates || {}).reduce((acc, s) => acc + (s.clickCount || 0), 0),
              ins?.clickCount || 0
            );
            if (distinctOpens >= 2 || clicks >= 2) {
              if (em) seenEmails.add(em);
              hotDetails.push({
                id: String(c.itemId),
                title: c.company || c.contactName || c.email || 'Prospect',
                person: 'Commercial',
                meta: [c.contactName, c.email].filter(Boolean).join(' · ') || undefined,
                badge: `${Math.max(distinctOpens, clicks)} ouv.`,
                mondayItemId: String(c.itemId),
                mondayBoardId: c.boardId || '5107444289',
              });
            }
          }

          if (hotDetails.length > 0) {
            items.push({
              id: `comm_hot_leads_${hotDetails.map((d) => d.id).sort().join('_')}`,
              tab: 'alerts',
              category: 'commercial',
              severity: 'warning',
              hubLabel: 'Commercial · Prospection',
              sourceBoardName: 'Prospection Brevo',
              sourceBoardId: '5107444289',
              title: `${hotDetails.length} contact${hotDetails.length > 1 ? 's' : ''} chaud${hotDetails.length > 1 ? 's' : ''} à rappeler (≥ 2 e-mails ouverts)`,
              subtitle: hotDetails.slice(0, 2).map((d) => d.title).join(' · '),
              targetView: 'commercial_contrats',
              targetSection: 'prospection',
              count: hotDetails.length,
              details: hotDetails,
            });
          }
        } catch {
          // non bloquant
        }
      })()
    );
  }

  // 7. SCANNER DYNAMIQUE UNIVERSEL DES COLONNES "PERSONNES" (type = people) SUR TOUS LES TABLEAUX HUBS
  // Dès qu'une colonne Personnes existe (ou vient d'être créée) sur n'importe quel tableau d'un Hub autorisé,
  // les éléments assignés remontent automatiquement dans À faire, Alertes (Format Fiche) & Tableau Alertes Global !
  const peopleByItemId = new Map<string, string>();
  const { viewId: secteurViewId } = getAnimatriceViewForUser(userName, userEmail);

  interface MonitoredPeopleBoard {
    boardId: number;
    category: InboxCategoryKey;
    hubLabel: string;
    targetView?: string;
    targetSection?: string;
  }

  const EXCLUDED_NON_HUB_BOARDS = new Set<string>([
    '5105479748', // Roadmap (déjà géré dans la tâche 6)
    String(BOARD_INTERNAL_COMM_ID), // Communication Interne (tâche 1b)
    '5108242953', // Config / permissions Hub Global
  ]);

  const monitoredPeopleBoards: MonitoredPeopleBoard[] = [];
  if (canSeeQhse) {
    monitoredPeopleBoards.push(
      { boardId: 5109024255, category: 'qhse', hubLabel: 'QHSE · Trousses', targetView: 'qhse_fiona', targetSection: 'trousses' },
      { boardId: 5109024266, category: 'qhse', hubLabel: 'QHSE · Contrôles Trousses', targetView: 'qhse_fiona', targetSection: 'trousses' },
      { boardId: 5088996108, category: 'qhse', hubLabel: 'QHSE · PA QSE', targetView: 'qhse_fiona', targetSection: 'pa_qse' },
      { boardId: 5088992112, category: 'qhse', hubLabel: 'QHSE · Accidents AT/MP', targetView: 'qhse_fiona', targetSection: 'accidents' },
      { boardId: 5088695387, category: 'qhse', hubLabel: 'QHSE · Décisions', targetView: 'qhse_fiona', targetSection: 'overview' }
    );
  }
  if (permissions.secteurs) {
    monitoredPeopleBoards.push(
      { boardId: 1976599627, category: 'secteurs', hubLabel: 'R. Secteur · Chantiers', targetView: secteurViewId, targetSection: 'chantiers' },
      { boardId: 5105902205, category: 'secteurs', hubLabel: 'R. Secteur · Conso', targetView: secteurViewId, targetSection: 'inventaire' },
      { boardId: 5044808167, category: 'secteurs', hubLabel: 'R. Secteur · Messages', targetView: secteurViewId, targetSection: 'chantiers' },
      { boardId: 1977798116, category: 'secteurs', hubLabel: 'R. Secteur · Visites', targetView: secteurViewId, targetSection: 'visites' }
    );
  }
  if (permissions.atelier) {
    monitoredPeopleBoards.push(
      { boardId: 5106693291, category: 'atelier', hubLabel: 'Matériels · Réparations', targetView: 'atelier_erp', targetSection: 'indicators' },
      { boardId: 5106585240, category: 'atelier', hubLabel: 'Matériels · Parc', targetView: 'atelier_erp', targetSection: 'agenda' },
      { boardId: 5107262948, category: 'atelier', hubLabel: 'Matériels · Contrôles', targetView: 'atelier_erp', targetSection: 'inspection' }
    );
  }
  if (permissions.direction) {
    monitoredPeopleBoards.push(
      { boardId: 5108497111, category: 'direction', hubLabel: 'Véhicules · Géoloc', targetView: 'direction_vincent', targetSection: 'section-geoloc' },
      { boardId: 5092005027, category: 'direction', hubLabel: 'Véhicules · Flotte', targetView: 'direction_vincent', targetSection: 'suivi-vehicules' }
    );
  }
  if (permissions.facturation) {
    monitoredPeopleBoards.push(
      { boardId: 5092124669, category: 'facturation', hubLabel: 'Facturation · Véhicules', targetView: 'atelier_vehicules', targetSection: 'saisie-vehicule' }
    );
  }
  if (permissions.commercial) {
    monitoredPeopleBoards.push(
      { boardId: 5107444289, category: 'commercial', hubLabel: 'Commercial · Prospection', targetView: 'commercial_contrats', targetSection: 'prospection' }
    );
  }
  if (permissions.salaries) {
    monitoredPeopleBoards.push(
      { boardId: 5108574616, category: 'salaries', hubLabel: 'Enchantement Salarié', targetView: 'salaries_rh', targetSection: 'annuaire' },
      { boardId: 5108574626, category: 'salaries', hubLabel: 'Enchantement Salarié · Suivi', targetView: 'salaries_rh', targetSection: 'dossier' }
    );
  }

  if (monitoredPeopleBoards.length > 0) {
    tasks.push(
      (async () => {
        try {
          const idList = monitoredPeopleBoards.map((b) => b.boardId).join(', ');
          const schemaCacheKey = `${myUserId || 'anon'}:${idList}`;
          let boardsWithPeople: Array<{
            id: string;
            name: string;
            peopleCols: Array<{ id: string; title: string }>;
            statusColId?: string;
            cfg: MonitoredPeopleBoard;
          }> = [];

          // Cache schéma 15 min : évite de relire boards(limit: 25) + colonnes à chaque rafraîchissement !
          if (
            peopleBoardSchemaCache &&
            peopleBoardSchemaCache.key === schemaCacheKey &&
            Date.now() - peopleBoardSchemaCache.ts < 15 * 60 * 1000
          ) {
            boardsWithPeople = peopleBoardSchemaCache.boards;
          } else {
            const metaRes: any = await monday.api(`query {
              known: boards(ids: [${idList}]) {
                id
                name
                columns { id title type }
              }
              recent: boards(limit: 25, state: active, order_by: used_at) {
                id
                name
                type
                columns { id title type }
                owners { id }
                subscribers { id }
              }
            }`);
            const knownMeta: any[] = metaRes?.data?.known || [];
            const recentMeta: any[] = metaRes?.data?.recent || [];
            const boardCfgById = new Map(monitoredPeopleBoards.map((b) => [String(b.boardId), b]));
            const seenBoardIds = new Set<string>();

            const registerBoard = (b: any, cfg: MonitoredPeopleBoard) => {
              const bid = String(b.id);
              if (seenBoardIds.has(bid)) return;
              const cols: any[] = b.columns || [];
              const peopleCols = cols
                .filter((c) => c.type === 'people')
                .map((c) => ({ id: String(c.id), title: String(c.title || 'Personnes') }));
              if (peopleCols.length === 0) return;
              seenBoardIds.add(bid);
              const statusCol =
                cols.find((c) => c.type === 'status' && /statut|status|etat|état/i.test(String(c.title || ''))) ||
                cols.find((c) => c.type === 'status');
              boardsWithPeople.push({
                id: bid,
                name: String(b.name || cfg.hubLabel).trim(),
                peopleCols,
                statusColId: statusCol ? String(statusCol.id) : undefined,
                cfg,
              });
            };

            for (const b of knownMeta) {
              const cfg = boardCfgById.get(String(b.id));
              if (cfg) registerBoard(b, cfg);
            }

            let extraAdded = 0;
            for (const b of recentMeta) {
              if (extraAdded >= 8) break;
              const bid = String(b.id);
              if (b.type !== 'board' || seenBoardIds.has(bid) || boardCfgById.has(bid) || EXCLUDED_NON_HUB_BOARDS.has(bid)) {
                continue;
              }
              const isMember =
                !myUserId ||
                (b.owners || []).some((u: any) => String(u.id) === String(myUserId)) ||
                (b.subscribers || []).some((u: any) => String(u.id) === String(myUserId));
              if (!isMember) continue;
              const before = boardsWithPeople.length;
              registerBoard(b, {
                boardId: Number(bid),
                category: 'other',
                hubLabel: 'Tableau Monday',
                targetView: undefined,
                targetSection: undefined,
              });
              if (boardsWithPeople.length > before) extraAdded++;
            }

            peopleBoardSchemaCache = {
              ts: Date.now(),
              key: schemaCacheKey,
              boards: boardsWithPeople,
            };
          }

          if (boardsWithPeople.length === 0) return;

          // Une seule requête GraphQL aliasée sur les tableaux possédant effectivement une colonne Personnes
          const aliasBlocks = boardsWithPeople.map((bw, idx) => {
            const colIds = [...bw.peopleCols.map((c) => c.id), ...(bw.statusColId ? [bw.statusColId] : [])]
              .map((cid) => `"${cid}"`)
              .join(', ');
            return `b${idx}: boards(ids: [${bw.id}]) {
              items_page(limit: 120) {
                items {
                  id
                  name
                  created_at
                  updated_at
                  group { id title }
                  column_values(ids: [${colIds}]) { id text value }
                }
              }
            }`;
          });

          const dataRes: any = await monday.api(`query { ${aliasBlocks.join('\n')} }`);

          for (let idx = 0; idx < boardsWithPeople.length; idx++) {
            const bw = boardsWithPeople[idx];
            const bItems: any[] = dataRes?.data?.[`b${idx}`]?.[0]?.items_page?.items || [];
            const myAssignedDetails: Array<InboxAlertDetail & { assignedAt?: string }> = [];

            for (const it of bItems) {
              const gTitle = norm(it.group?.title || '');
              if (gTitle.includes('clotur') || gTitle.includes('archiv') || gTitle.includes('perdu')) continue;

              const cvMap: Record<string, any> = {};
              (it.column_values || []).forEach((c: any) => (cvMap[c.id] = c));

              const statusText = bw.statusColId ? String(cvMap[bw.statusColId]?.text || '').trim() : '';
              const statusNorm = norm(statusText);
              if (
                statusNorm === 'fait' ||
                statusNorm === 'termine' ||
                statusNorm === 'cloture' ||
                statusNorm === 'reparee' ||
                statusNorm === 'annule'
              ) {
                continue;
              }

              const assignedNames = new Set<string>();
              const assignedIds = new Set<string>();
              const colTitlesMatched = new Set<string>();
              let latestChangedAt = '';

              for (const pc of bw.peopleCols) {
                const cv = cvMap[pc.id];
                if (!cv) continue;
                const txt = String(cv.text || '').trim();
                let foundOnCol = false;
                if (txt) {
                  txt
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean)
                    .forEach((n) => assignedNames.add(n));
                  foundOnCol = true;
                }
                if (cv.value) {
                  try {
                    const parsed = JSON.parse(cv.value);
                    if (typeof parsed?.changed_at === 'string' && parsed.changed_at > latestChangedAt) {
                      latestChangedAt = parsed.changed_at;
                    }
                    if (Array.isArray(parsed?.personsAndTeams)) {
                      parsed.personsAndTeams.forEach((p: any) => {
                        if ((!p.kind || p.kind === 'person') && p.id) {
                          assignedIds.add(String(p.id));
                          foundOnCol = true;
                        }
                      });
                    }
                  } catch {
                    // ignore
                  }
                }
                if (foundOnCol) colTitlesMatched.add(pc.title);
              }

              if (assignedNames.size === 0 && assignedIds.size === 0) continue;

              const namesStr = Array.from(assignedNames).join(', ');
              if (namesStr) {
                peopleByItemId.set(String(it.id), namesStr);
              }

              const isMeAssigned =
                Boolean(myUserId && assignedIds.has(String(myUserId))) ||
                Array.from(assignedNames).some((n) => {
                  const nn = norm(n);
                  return (
                    (userNameNorm.length >= 3 && nn === userNameNorm) ||
                    (userFirstName.length >= 3 && nn.includes(userFirstName))
                  );
                });

              if (!isMeAssigned) continue;

              const colHint = Array.from(colTitlesMatched).join(', ') || 'Personnes';
              const assignedAt = latestChangedAt || String(it.updated_at || it.created_at || '');
              myAssignedDetails.push({
                id: `pa_${bw.id}_${it.id}`,
                title: String(it.name || '').trim() || `Élément #${it.id}`,
                person: namesStr || userName,
                meta: `Colonne ${colHint}`,
                badge: statusText || 'Assigné',
                mondayItemId: String(it.id),
                mondayBoardId: bw.id,
                assignedAt: assignedAt || undefined,
              });
            }

            // 1. Remonte tout en haut de À FAIRE chaque élément directement assigné à l'utilisateur connecté
            myAssignedDetails.slice(0, 15).forEach((det) => {
              items.push({
                id: `people_todo_${bw.id}_${det.mondayItemId}`,
                tab: 'todo',
                category: bw.cfg.category,
                severity: 'warning',
                hubLabel: bw.cfg.hubLabel,
                sourceBoardName: bw.name,
                sourceBoardId: bw.id,
                title: det.title,
                subtitle: `Assigné à vous · ${bw.name}${det.badge && det.badge !== 'Assigné' ? ` · ${det.badge}` : ''}`,
                createdAt: det.assignedAt,
                mondayItemId: det.mondayItemId,
                mondayBoardId: bw.id,
                targetView: bw.cfg.targetView,
                targetSection: bw.cfg.targetSection,
                isDirectAssignment: true,
              });
            });

            // 2. Remonte uniquement TES assignations personnelles dans ALERTES (zéro bruit des autres collaborateurs)
            if (myAssignedDetails.length > 0) {
              const latestAt = myAssignedDetails
                .map((d) => d.assignedAt || '')
                .sort()
                .pop();
              const alertTitle =
                myAssignedDetails.length === 1
                  ? `Assigné à vous : ${myAssignedDetails[0].title}`
                  : `Éléments qui vous sont assignés — ${bw.name}`;
              items.push({
                id: `people_alert_${bw.id}_${myAssignedDetails.map((d) => d.mondayItemId).sort().join('_')}`,
                tab: 'alerts',
                category: bw.cfg.category,
                severity: 'warning',
                hubLabel: bw.cfg.hubLabel,
                sourceBoardName: bw.name,
                sourceBoardId: bw.id,
                title: alertTitle,
                createdAt: latestAt || undefined,
                mondayItemId: myAssignedDetails.length === 1 ? myAssignedDetails[0].mondayItemId : undefined,
                mondayBoardId: bw.id,
                targetView: bw.cfg.targetView,
                targetSection: bw.cfg.targetSection,
                count: myAssignedDetails.length,
                details: myAssignedDetails,
                isDirectAssignment: true,
              });
            }
          }
        } catch (err) {
          console.warn('[Inbox] Scanner dynamique colonnes Personnes non disponible:', err);
        }
      })()
    );
  }

  // Plan d'Action Inter-Services (TEST uniquement — silencieux si l'utilisateur n'est pas abonné au tableau privé)
  if (import.meta.env.VITE_APP_ENV === 'test') {
    tasks.push(
      (async () => {
        try {
          const res: any = await monday.api(
            `query ($boardId: [ID!]) {
              boards(ids: $boardId) {
                id
                name
                items_page(limit: 200) {
                  items {
                    id
                    name
                    updated_at
                    group { id }
                    column_values(ids: [
                      "${PLAN_ACTION_COLS.service}",
                      "${PLAN_ACTION_COLS.statut}",
                      "${PLAN_ACTION_COLS.priorite}",
                      "${PLAN_ACTION_COLS.responsable}",
                      "${PLAN_ACTION_COLS.pilote}",
                      "${PLAN_ACTION_COLS.demandeur}",
                      "${PLAN_ACTION_COLS.echeance}",
                      "${PLAN_ACTION_COLS.confidentiel}"
                    ]) { id text value }
                  }
                }
              }
            }`,
            { variables: { boardId: [String(BOARD_PLAN_ACTION_ID)] } }
          );
          const board = res?.data?.boards?.[0];
          if (!board) return;

          const rawItems: any[] = board.items_page?.items || [];
          const emailLow = norm(userEmail);
          const isDir =
            isAdmin ||
            emailLow.includes('vriviere') ||
            emailLow.includes('lleroux') ||
            emailLow.includes('gdaniel') ||
            userNameNorm.includes('riviere') ||
            userNameNorm.includes('leroux');

          const overdueDetails: InboxAlertDetail[] = [];
          const mySoonItems: Array<{
            id: string;
            name: string;
            service: string;
            echeance: string;
            days: number;
            updatedAt: string;
          }> = [];

          for (const it of rawItems) {
            const cols = new Map<string, { text: string; value: string }>();
            for (const c of it.column_values || []) {
              cols.set(c.id, { text: String(c.text || '').trim(), value: String(c.value || '') });
            }

            // Groupe Points 1-to-1 : ne jamais mélanger avec les actions en retard, mais rappeler si point prévu aujourd'hui !
            if (String(it.group?.id || '') === PLAN_ACTION_GROUPS.oneOnOne) {
              const nextDate = (cols.get(PLAN_ACTION_COLS.echeance)?.text || '').slice(0, 10);
              const dNext = diffDaysFromToday(nextDate);
              if (dNext === 0) {
                items.push({
                  id: `plan_action_1on1_${it.id}`,
                  tab: 'todo',
                  category: 'other',
                  severity: 'info',
                  hubLabel: 'Points 1-to-1 (TEST)',
                  sourceBoardName: String(board.name || "Plan d'Action Inter-Services"),
                  sourceBoardId: String(BOARD_PLAN_ACTION_ID),
                  title: `Point 1-to-1 prévu aujourd’hui avec ${String(it.name || '').trim()}`,
                  subtitle: `${cols.get(PLAN_ACTION_COLS.service)?.text || 'Inter-Services'} · Cliquez pour ouvrir ses notes et actions`,
                  mondayItemId: String(it.id),
                  mondayBoardId: String(BOARD_PLAN_ACTION_ID),
                  targetView: 'plan_action',
                });
              }
              continue;
            }

            const statut = norm(cols.get(PLAN_ACTION_COLS.statut)?.text || '');
            if (statut === 'fait' || statut.includes('termin')) continue;

            const service = cols.get(PLAN_ACTION_COLS.service)?.text || 'Inter-Services';
            const respCol = cols.get(PLAN_ACTION_COLS.responsable);
            const pilote = cols.get(PLAN_ACTION_COLS.pilote)?.text || '';
            const demandeur = cols.get(PLAN_ACTION_COLS.demandeur)?.text || '';
            const echeance = (cols.get(PLAN_ACTION_COLS.echeance)?.text || '').slice(0, 10);
            const ownerDisplay = respCol?.text || pilote || 'Non attribué';

            let respIds: string[] = [];
            if (respCol?.value) {
              try {
                const parsed = JSON.parse(respCol.value);
                if (Array.isArray(parsed?.personsAndTeams)) {
                  respIds = parsed.personsAndTeams.filter((p: any) => p?.id).map((p: any) => String(p.id));
                }
              } catch {
                // ignore
              }
            }

            let isConf = false;
            const confVal = cols.get(PLAN_ACTION_COLS.confidentiel)?.value || '';
            if (confVal) {
              try {
                const parsed = JSON.parse(confVal);
                isConf = Boolean(parsed?.checked === 'true' || parsed?.checked === true);
              } catch {
                // ignore
              }
            }

            const ownerNorm = norm(`${ownerDisplay} ${pilote} ${demandeur}`);
            const isMine =
              Boolean(myUserId && respIds.includes(String(myUserId))) ||
              (userNameNorm.length >= 3 && ownerNorm.includes(userNameNorm)) ||
              (userFirstName.length >= 4 && ownerNorm.includes(userFirstName));

            if (isConf && !isDir && !isMine) continue;

            const days = diffDaysFromToday(echeance);
            if (days !== null && days < 0) {
              overdueDetails.push({
                id: `pa_ov_${it.id}`,
                title: String(it.name || '').trim(),
                person: ownerDisplay,
                meta: `${service} · Échéance ${formatShortFrDate(echeance)}`,
                badge: `Retard ${Math.abs(days)} j`,
                mondayItemId: String(it.id),
                mondayBoardId: String(BOARD_PLAN_ACTION_ID),
              });
            }

            if (isMine && days !== null && days <= 3) {
              mySoonItems.push({
                id: String(it.id),
                name: String(it.name || '').trim(),
                service,
                echeance,
                days,
                updatedAt: String(it.updated_at || ''),
              });
            }
          }

          if (overdueDetails.length > 0) {
            items.push({
              id: `plan_action_overdue_${overdueDetails.length}`,
              tab: 'alerts',
              category: 'other',
              severity: 'critical',
              hubLabel: "Plan d'Action Inter-Services (TEST)",
              sourceBoardName: String(board.name || "Plan d'Action Inter-Services"),
              sourceBoardId: String(BOARD_PLAN_ACTION_ID),
              title:
                overdueDetails.length === 1
                  ? `1 action inter-services en retard : ${overdueDetails[0].title}`
                  : `${overdueDetails.length} actions inter-services en retard`,
              subtitle: 'Échéance dépassée — à débloquer ou replanifier',
              mondayBoardId: String(BOARD_PLAN_ACTION_ID),
              targetView: 'plan_action',
              count: overdueDetails.length,
              details: overdueDetails,
            });
          }

          mySoonItems.slice(0, 8).forEach((m) => {
            items.push({
              id: `plan_action_todo_${m.id}`,
              tab: 'todo',
              category: 'other',
              severity: m.days < 0 ? 'critical' : 'warning',
              hubLabel: `Plan d'Action · ${m.service}`,
              sourceBoardName: String(board.name || "Plan d'Action Inter-Services"),
              sourceBoardId: String(BOARD_PLAN_ACTION_ID),
              title: m.name,
              subtitle:
                m.days < 0
                  ? `En retard de ${Math.abs(m.days)} j (échéance ${formatShortFrDate(m.echeance)})`
                  : m.days === 0
                    ? `Échéance aujourd'hui (${formatShortFrDate(m.echeance)})`
                    : `Échéance dans ${m.days} j (${formatShortFrDate(m.echeance)})`,
              createdAt: m.updatedAt || undefined,
              mondayItemId: m.id,
              mondayBoardId: String(BOARD_PLAN_ACTION_ID),
              targetView: 'plan_action',
              isDirectAssignment: true,
            });
          });
        } catch {
          // Tableau privé non accessible à cet utilisateur
        }
      })()
    );
  }

  await Promise.all(tasks);

  // Enrichit automatiquement la colonne "Personne" de toutes les autres alertes si une colonne native Personnes est remplie sur la fiche
  if (peopleByItemId.size > 0) {
    for (const item of items) {
      if (!item.details) continue;
      for (const d of item.details) {
        if (d.mondayItemId && peopleByItemId.has(d.mondayItemId)) {
          d.person = peopleByItemId.get(d.mondayItemId);
        }
      }
    }
  }

  const tabRank: Record<InboxTab, number> = { todo: 0, mentions: 1, alerts: 2 };
  const sevRank: Record<InboxSeverity, number> = { critical: 0, warning: 1, info: 2, success: 3 };
  items.sort((a, b) => {
    if (tabRank[a.tab] !== tabRank[b.tab]) return tabRank[a.tab] - tabRank[b.tab];
    if (a.tab === 'mentions') {
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    }
    // Dans À faire : tes assignations directes (colonne Personnes sur un Hub ou Boîte à Idées) remontent TOUJOURS en tête !
    if (a.tab === 'todo') {
      const aDirect = a.isDirectAssignment ? 0 : 1;
      const bDirect = b.isDirectAssignment ? 0 : 1;
      if (aDirect !== bDirect) return aDirect - bDirect;
      if (sevRank[a.severity] !== sevRank[b.severity]) return sevRank[a.severity] - sevRank[b.severity];
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    }
    // Dans Alertes : gravité d'abord, puis tes assignations personnelles en tête des avertissements
    if (sevRank[a.severity] !== sevRank[b.severity]) return sevRank[a.severity] - sevRank[b.severity];
    const aDirect = a.isDirectAssignment ? 0 : 1;
    const bDirect = b.isDirectAssignment ? 0 : 1;
    if (aDirect !== bDirect) return aDirect - bDirect;
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });

  return { items, fetchedAt: Date.now() };
}

/**
 * Rafraîchissement ultra-léger (uniquement @Mentions + Communication Interne) pour le polling 2 min,
 * sans relancer le gros scan multi-tableaux qui sature la complexité GraphQL de Monday.
 */
export async function fetchInboxMentionsOnly(
  monday: any,
  params: { userId?: string; userName: string }
): Promise<InboxItem[]> {
  const { userName } = params;
  const myUserId = params.userId || '';
  const userNameNorm = norm(userName);
  const userFirstName = userNameNorm.split(/\s+/).filter(Boolean)[0] || '';
  const items: InboxItem[] = [];

  await Promise.all([
    (async () => {
      try {
        const res: any = await monday.api(`query {
          u1: updates(limit: 50, page: 1) {
            id item_id created_at text_body body
            creator { id name }
            item { id name board { id name } }
            replies { id created_at text_body body creator { id name } }
          }
        }`);
        const rawUpdates: any[] = res?.data?.u1 || [];
        const seenU = new Set<string>();
        const seenR = new Set<string>();
        for (const u of rawUpdates) {
          const uid = String(u.id || '');
          if (!uid || seenU.has(uid)) continue;
          seenU.add(uid);
          const boardId = String(u.item?.board?.id || '');
          if (boardId === String(BOARD_INTERNAL_COMM_ID)) continue;
          const itemId = String(u.item?.id || u.item_id || '');
          const itemName = (u.item?.name || '').trim() || 'Élément Monday';
          const boardName = (u.item?.board?.name || '').trim() || 'Tableau Monday';

          const det = detectMentionForUser(u.body || '', u.text_body || '', myUserId, userName);
          if (det.isDirect) {
            const creatorName = u.creator?.name || 'Collaborateur';
            const cleanText = (u.text_body || '').replace(/\s+/g, ' ').trim();
            if (cleanText) {
              items.push({
                id: `mention_u_${uid}`,
                tab: 'mentions',
                category: 'mentions',
                severity: 'warning',
                hubLabel: boardName,
                title: `${creatorName} vous a mentionné`,
                subtitle: itemName,
                body: cleanText.slice(0, 260),
                author: creatorName,
                createdAt: u.created_at,
                mondayItemId: itemId || undefined,
                mondayBoardId: boardId || undefined,
                mondayUpdateId: uid,
                isDirectMention: true,
              });
            }
          }
          for (const r of u.replies || []) {
            const rid = String(r.id || '');
            if (!rid || seenR.has(rid)) continue;
            seenR.add(rid);
            const rDet = detectMentionForUser(r.body || '', r.text_body || '', myUserId, userName);
            if (rDet.isDirect) {
              const creatorName = r.creator?.name || 'Collaborateur';
              const cleanText = (r.text_body || '').replace(/\s+/g, ' ').trim();
              if (cleanText) {
                items.push({
                  id: `mention_r_${rid}`,
                  tab: 'mentions',
                  category: 'mentions',
                  severity: 'warning',
                  hubLabel: boardName,
                  title: `${creatorName} vous a mentionné en réponse`,
                  subtitle: itemName,
                  body: cleanText.slice(0, 260),
                  author: creatorName,
                  createdAt: r.created_at,
                  mondayItemId: itemId || undefined,
                  mondayBoardId: boardId || undefined,
                  mondayUpdateId: uid,
                  isDirectMention: true,
                });
              }
            }
          }
        }
      } catch {
        // ignore
      }
    })(),
    (async () => {
      try {
        const posts = await fetchInternalCommPosts(monday);
        for (const post of posts) {
          const allText = [
            post.title,
            post.message,
            ...post.mentionedNames.map((n) => `@${n}`),
            ...post.replies.map((r) => r.body),
          ].join(' ');
          const det = detectMentionForUser('', allText, myUserId, userName);
          const isMentionedByList = post.mentionedNames.some((mn) => {
            const mNorm = norm(mn);
            return (
              (userNameNorm.length >= 3 && mNorm === userNameNorm) ||
              (userFirstName.length >= 3 && mNorm.includes(userFirstName))
            );
          });
          const isMentionedById = Boolean(
            myUserId && (post.mentionedUserIds || []).includes(String(myUserId))
          );
          const isDirect = det.isDirect || isMentionedByList || isMentionedById;
          const latestReply = post.replies.length > 0 ? post.replies[post.replies.length - 1] : null;
          const lastActivity = latestReply?.createdAt || post.createdAt || post.date;

          items.push({
            id: `icomm_${post.id}`,
            tab: 'mentions',
            category: 'mentions',
            severity: isDirect ? 'warning' : 'info',
            hubLabel: `Communication Interne · ${post.category}`,
            sourceBoardName: 'Communication Interne — Discussions',
            sourceBoardId: String(BOARD_INTERNAL_COMM_ID),
            title: post.title,
            subtitle: `Par ${post.author}${post.replies.length > 0 ? ` · ${post.replies.length} réponse${post.replies.length > 1 ? 's' : ''}` : ''}`,
            body: (latestReply ? `${latestReply.author} : ${latestReply.body}` : post.message).slice(0, 260),
            author: post.author,
            createdAt: lastActivity,
            mondayItemId: post.id,
            mondayBoardId: String(BOARD_INTERNAL_COMM_ID),
            targetView: 'comm_interne',
            isDirectMention: isDirect,
            isInternalDiscussion: true,
            mentionedNames: post.mentionedNames,
          });
        }
      } catch {
        // ignore
      }
    })(),
  ]);

  return items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

export async function replyToMentionUpdate(
  monday: any,
  updateId: string,
  itemId: string,
  text: string,
  directoryUsers: MondayDirectoryUser[] = []
): Promise<void> {
  const clean = text.trim();
  if (!clean) return;
  const { html, mentioned } = buildMentionHtmlBody(clean, directoryUsers);
  const mutation = `mutation ($parentId: ID, $itemId: ID, $body: String!) {
    create_update(parent_id: $parentId, item_id: $itemId, body: $body) {
      id
    }
  }`;
  const res: any = await monday.api(mutation, {
    variables: {
      parentId: updateId,
      itemId: itemId || undefined,
      body: html,
    },
  });
  if (res?.errors?.length) {
    throw new Error(res.errors[0]?.message || 'Impossible d’envoyer la réponse sur Monday.');
  }
  if (mentioned.length > 0 && itemId) {
    await notifyMentionedUsers(monday, mentioned, itemId, clean);
  }
}
