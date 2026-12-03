import { UserHubPermissions } from './permissionsService';
import { CustomNewsItem, fetchCustomNews, isNewsExpired, readCachedCustomNews } from './newsService';

export type InboxTab = 'todo' | 'mentions' | 'alerts' | 'news';
export type InboxSeverity = 'critical' | 'warning' | 'info' | 'success';
export type InboxCategoryKey =
  | 'secteurs'
  | 'qhse'
  | 'atelier'
  | 'direction'
  | 'roadmap'
  | 'news'
  | 'mentions';

export interface InboxAlertDetail {
  id: string;
  title: string;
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
  count?: number;
  details?: InboxAlertDetail[];
}

export interface MondayDirectoryUser {
  id: string;
  name: string;
  email: string;
}

export interface InboxUserSettings {
  enableTodo: boolean;
  enableMentions: boolean;
  enableAlerts: boolean;
  enableNews: boolean;
  hubFilters: Record<InboxCategoryKey, boolean>;
  readIds: string[];
}

export interface InboxFeedResult {
  items: InboxItem[];
  fetchedAt: number;
}

const SETTINGS_LOCAL_PREFIX = 'facility_inbox_settings_v1_';
const MAX_READ_IDS = 450;

let cachedMondayUsers: MondayDirectoryUser[] | null = null;

export async function fetchMondayUsers(monday: any): Promise<MondayDirectoryUser[]> {
  if (cachedMondayUsers && cachedMondayUsers.length > 0) return cachedMondayUsers;

  const mapById = new Map<string, MondayDirectoryUser>();
  const addUser = (u: any) => {
    if (!u || !u.id || !u.name) return;
    const id = String(u.id);
    const name = String(u.name).trim();
    const email = String(u.email || '').trim();
    if (!name || email.toLowerCase().startsWith('contact@')) return;
    if (!mapById.has(id)) {
      mapById.set(id, { id, name, email });
    }
  };

  // 1. Requête officielle users(kind: non_guests) — sans le champ obsolète "enabled"
  try {
    const res: any = await monday.api(`query { users(kind: non_guests) { id name email } }`);
    const list: any[] = res?.data?.users || [];
    list.forEach(addUser);
  } catch {
    // Fallback sur les propriétaires/abonnés des tableaux ci-dessous
  }

  // 2. Fallback garanti (n'exige que boards:read) si users:read n'est pas accordé
  if (mapById.size === 0) {
    try {
      const res: any = await monday.api(`query {
        boards(ids: [5105479748, 1976599627, 5088996108, 5106585240, 5092005027, 5093424499]) {
          owners { id name email }
          subscribers { id name email }
        }
      }`);
      const boards: any[] = res?.data?.boards || [];
      boards.forEach((b) => {
        (b?.owners || []).forEach(addUser);
        (b?.subscribers || []).forEach(addUser);
      });
    } catch {
      // ignore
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
    enableTodo: true,
    enableMentions: true,
    enableAlerts: true,
    enableNews: true,
    hubFilters: {
      secteurs: true,
      qhse: true,
      atelier: true,
      direction: true,
      roadmap: true,
      news: true,
      mentions: true,
    },
    readIds: [],
  };
}

function sanitizeSettings(raw: any): InboxUserSettings {
  const def = getDefaultInboxSettings();
  if (!raw || typeof raw !== 'object') return def;
  return {
    enableTodo: typeof raw.enableTodo === 'boolean' ? raw.enableTodo : true,
    enableMentions: typeof raw.enableMentions === 'boolean' ? raw.enableMentions : true,
    enableAlerts: typeof raw.enableAlerts === 'boolean' ? raw.enableAlerts : true,
    enableNews: typeof raw.enableNews === 'boolean' ? raw.enableNews : true,
    hubFilters: {
      ...def.hubFilters,
      ...(raw.hubFilters && typeof raw.hubFilters === 'object' ? raw.hubFilters : {}),
    },
    readIds: Array.isArray(raw.readIds)
      ? raw.readIds.filter((x: any): x is string => typeof x === 'string').slice(-MAX_READ_IDS)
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

function mapRoadmapPoleToHubKey(workspaceText: string): keyof UserHubPermissions | 'global' {
  const w = norm(workspaceText);
  if (w.includes('animatrice') || w.includes('secteur')) return 'secteurs';
  if (w.includes('gros matos') || w.includes('materiel') || w.includes('atelier')) return 'atelier';
  if (w.includes('vehicule') || w.includes('flotte')) return 'direction';
  if (w.includes('factur')) return 'facturation';
  if (w.includes('enchantement') || w.includes('commercial') || w.includes('client')) return 'commercial';
  if (w.includes('qhse') || w.includes('securit')) return 'qhse';
  if (w.includes('salarie') || w.includes('rh')) return 'salaries';
  if (w.includes('finance')) return 'finance';
  return 'global';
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
    customNews?: CustomNewsItem[];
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

  // 1. @ MENTIONS (200 dernières updates & replies Monday sur 2 pages, dédupliquées, hors SuperMail)
  tasks.push(
    (async () => {
      try {
        const q = `query {
          u1: updates(limit: 100, page: 1) {
            id item_id created_at text_body body
            creator { id name }
            item { id name board { id name } }
            replies { id created_at text_body body creator { id name } }
          }
          u2: updates(limit: 100, page: 2) {
            id item_id created_at text_body body
            creator { id name }
            item { id name board { id name } }
            replies { id created_at text_body body creator { id name } }
          }
        }`;
        const res: any = await monday.api(q);
        const rawUpdates: any[] = [...(res?.data?.u1 || []), ...(res?.data?.u2 || [])];
        const seenUpdateIds = new Set<string>();
        const seenReplyIds = new Set<string>();

        for (const u of rawUpdates) {
          const uid = String(u.id || '');
          if (!uid || seenUpdateIds.has(uid)) continue;
          seenUpdateIds.add(uid);

          const itemId = String(u.item?.id || u.item_id || '');
          const itemName = (u.item?.name || '').trim() || 'Élément Monday';
          const boardId = String(u.item?.board?.id || '');
          const boardName = (u.item?.board?.name || '').trim() || 'Tableau Monday';

          const det = detectMentionForUser(u.body || '', u.text_body || '', myUserId, userName);
          if (det.isDirect || det.isAnyHumanMention) {
            const creatorName = u.creator?.name || 'Collaborateur';
            const cleanText = (u.text_body || '').replace(/\s+/g, ' ').trim();
            if (cleanText) {
              items.push({
                id: `mention_u_${uid}`,
                tab: 'mentions',
                category: 'mentions',
                severity: det.isDirect ? 'warning' : 'info',
                hubLabel: boardName,
                title: `${creatorName} ${det.isDirect ? 'vous a mentionné' : 'a mentionné un membre'}`,
                subtitle: itemName,
                body: cleanText.slice(0, 260),
                author: creatorName,
                createdAt: u.created_at,
                mondayItemId: itemId || undefined,
                mondayBoardId: boardId || undefined,
                mondayUpdateId: uid,
                isDirectMention: det.isDirect,
              });
            }
          }

          for (const r of u.replies || []) {
            const rid = String(r.id || '');
            if (!rid || seenReplyIds.has(rid)) continue;
            seenReplyIds.add(rid);

            const rDet = detectMentionForUser(r.body || '', r.text_body || '', myUserId, userName);
            if (rDet.isDirect || rDet.isAnyHumanMention) {
              const creatorName = r.creator?.name || 'Collaborateur';
              const cleanText = (r.text_body || '').replace(/\s+/g, ' ').trim();
              if (cleanText) {
                items.push({
                  id: `mention_r_${rid}`,
                  tab: 'mentions',
                  category: 'mentions',
                  severity: rDet.isDirect ? 'warning' : 'info',
                  hubLabel: boardName,
                  title: `${creatorName} ${rDet.isDirect ? 'vous a mentionné en réponse' : 'a répondu avec une mention'}`,
                  subtitle: itemName,
                  body: cleanText.slice(0, 260),
                  author: creatorName,
                  createdAt: r.created_at,
                  mondayItemId: itemId || undefined,
                  mondayBoardId: boardId || undefined,
                  mondayUpdateId: uid,
                  isDirectMention: rDet.isDirect,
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
                  meta: anim || undefined,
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
                meta: anim || undefined,
                badge: fmtShortDateFr(lastCtrl) || '3 contrôles',
                mondayItemId: String(ch.id),
                mondayBoardId: '1976599627',
              });
            } else if (isBadControl(c1) && dAgo !== null && dAgo > 60) {
              badOver2MList.push({
                id: String(ch.id),
                title: ch.name,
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
              title: `${visit2MList.length} visite${visit2MList.length > 1 ? 's' : ''} des 2 mois à planifier`,
              subtitle: visit2MList.slice(0, 2).map((d) => d.title).join(' · '),
              targetView: viewId,
              targetSection: 'visites',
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
              title: 'Fin de contrat (J-15) — Matériel & produits à récupérer',
              subtitle: finContratList.slice(0, 2).map((d) => d.title).join(' · '),
              targetView: viewId,
              targetSection: 'visites',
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
              title: 'Clients insatisfaits (3 contrôles consécutifs)',
              subtitle: bad3List.slice(0, 2).map((d) => d.title).join(' · '),
              targetView: viewId,
              targetSection: 'visites',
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
              title: 'Contrôles insatisfaisants (> 2 mois sans revérification)',
              subtitle: badOver2MList.slice(0, 2).map((d) => d.title).join(' · '),
              targetView: viewId,
              targetSection: 'visites',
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
                title: 'Inventaires consommables à faire',
                subtitle: `${invDueList.length} site${invDueList.length > 1 ? 's' : ''} (> 182 jours ou jamais faits)`,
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
              title: 'Plans de Prévention (> 400 H) à finaliser',
              subtitle: pdpOpenList.slice(0, 2).map((d) => d.title).join(' · '),
              targetView: 'qhse_fiona',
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
                  column_values(ids: ["status", "numeric_mkz5ce51", "date_mkz5mxyk", "text_mkynpadx"]) {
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
          const over30List: InboxAlertDetail[] = [];

          for (const a of atItems) {
            const cv: Record<string, any> = {};
            (a.column_values || []).forEach((c: any) => (cv[c.id] = c));
            const enquete = norm(cv['status']?.text);
            const jours = parseFloat((cv['numeric_mkz5ce51']?.text || '0').replace(',', '.')) || 0;
            const salarie = (cv['text_mkynpadx']?.text || '').trim();
            const dt = (cv['date_mkz5mxyk']?.text || '').trim();

            if (enquete === 'a faire' && isQhseOwner) {
              items.push({
                id: `qhse_enq_${a.id}`,
                tab: 'todo',
                category: 'qhse',
                severity: 'warning',
                hubLabel: 'QHSE · Enquête AT',
                title: `Enquête AT à réaliser : ${salarie || a.name}`,
                subtitle: a.name,
                createdAt: dt || undefined,
                mondayItemId: String(a.id),
                mondayBoardId: '5088992112',
                targetView: 'qhse_fiona',
              });
            }
            if (jours > 30) {
              over30List.push({
                id: String(a.id),
                title: `${salarie || 'Salarié'} — ${Math.round(jours)} jours d'arrêt`,
                meta: a.name,
                badge: fmtShortDateFr(dt),
                mondayItemId: String(a.id),
                mondayBoardId: '5088992112',
              });
            }
          }

          if (over30List.length > 0) {
            items.push({
              id: `qhse_30j_${over30List.length}`,
              tab: 'alerts',
              category: 'qhse',
              severity: 'critical',
              hubLabel: 'QHSE',
              title: 'Arrêts de travail > 30 jours',
              subtitle: over30List.slice(0, 2).map((d) => d.title).join(' · '),
              targetView: 'qhse_fiona',
              count: over30List.length,
              details: over30List,
            });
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

            if (origine.includes('animatrice')) {
              animRemonteesList.push({
                id: String(p.id),
                title: p.name,
                meta: pilote ? `Pilote : ${pilote}` : undefined,
                badge: priorite || 'En cours',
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
                title: p.name,
                subtitle: `Assigné à vous (${pilote})${priorite ? ` · ${priorite}` : ''}`,
                mondayItemId: String(p.id),
                mondayBoardId: '5088996108',
                targetView: 'qhse_fiona',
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
                  title: sub.name,
                  subtitle: `Action : ${p.name}`,
                  mondayItemId: String(p.id),
                  mondayBoardId: '5088996108',
                  targetView: 'qhse_fiona',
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
              title: 'Remontées Animatrices en cours',
              subtitle: animRemonteesList.slice(0, 2).map((d) => d.title).join(' · '),
              targetView: 'qhse_fiona',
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
              title: 'Trousses de secours Incomplètes / Perdues',
              subtitle: badTroussesList.slice(0, 2).map((d) => d.title).join(' · '),
              targetView: 'qhse_fiona',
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
              title: 'Machines en panne / réparation à traiter',
              subtitle: openRepsList.slice(0, 2).map((d) => d.title).join(' · '),
              targetView: 'atelier_erp',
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
              title: `Maintenances préventives — ${curMonthName}`,
              subtitle: prevList.slice(0, 2).map((d) => d.title).join(' · '),
              targetView: 'atelier_erp',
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
                title: `Alertes géolocalisation (${latestGroup.title})`,
                subtitle: geoAlerts.slice(0, 2).map((d) => `${d.title} (${d.badge})`).join(' · '),
                targetView: 'direction_vincent',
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
        const deliveredRecent: InboxItem[] = [];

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

          if (isDone) {
            const hubKey = mapRoadmapPoleToHubKey(pole);
            const allowed = isAdmin || hubKey === 'global' || Boolean(permissions[hubKey]);
            if (allowed) {
              let doneIso = it.created_at || '';
              if (cv['status']?.value) {
                try {
                  const p = JSON.parse(cv['status'].value);
                  if (typeof p?.changed_at === 'string' && p.changed_at) doneIso = p.changed_at;
                } catch {
                  // ignore
                }
              }
              const d = daysAgo(doneIso);
              if (d === null || d <= 21) {
                deliveredRecent.push({
                  id: `rm_done_${it.id}`,
                  tab: 'news',
                  category: 'roadmap',
                  severity: 'success',
                  hubLabel: pole ? `Livré · ${pole}` : 'Nouveauté livrée',
                  title: it.name.replace(/^\[[^\]]+\]\s*/, ''),
                  subtitle: 'Nouvelle évolution disponible sur votre Hub',
                  createdAt: doneIso || undefined,
                  mondayItemId: String(it.id),
                  mondayBoardId: '5105479748',
                  targetView: 'roadmap',
                });
              }
            }
          }
        }

        deliveredRecent.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        items.push(...deliveredRecent.slice(0, 10));
      } catch (err) {
        console.warn('[Inbox] Roadmap non disponible:', err);
      }
    })()
  );

  // 7. ACTUALITÉS ENTREPRISE
  tasks.push(
    (async () => {
      try {
        let newsList = params.customNews && params.customNews.length > 0 ? params.customNews : readCachedCustomNews();
        if (!newsList || newsList.length === 0) {
          newsList = await fetchCustomNews(monday);
        }
        newsList
          .filter((n) => n.active && !isNewsExpired(n))
          .slice(0, 8)
          .forEach((n) => {
            items.push({
              id: `news_${n.id}`,
              tab: 'news',
              category: 'news',
              severity: 'info',
              hubLabel: n.category || 'Actualité',
              title: n.title,
              subtitle: n.author ? `Publié par ${n.author}` : 'Journal Groupe Facility',
              body: n.content.slice(0, 220),
              author: n.author,
              createdAt: n.date || undefined,
              targetView: 'news',
            });
          });
      } catch {
        // ignore
      }
    })()
  );

  await Promise.all(tasks);

  const sevRank: Record<InboxSeverity, number> = { critical: 0, warning: 1, info: 2, success: 3 };
  items.sort((a, b) => {
    if (a.tab === 'mentions' && b.tab === 'mentions') {
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    }
    if (a.tab === 'news' && b.tab === 'news') {
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    }
    if (sevRank[a.severity] !== sevRank[b.severity]) return sevRank[a.severity] - sevRank[b.severity];
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });

  return { items, fetchedAt: Date.now() };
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
