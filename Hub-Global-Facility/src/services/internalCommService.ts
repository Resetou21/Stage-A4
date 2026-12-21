import {
  MondayDirectoryUser,
  buildMentionHtmlBody,
  notifyMentionedUsers,
} from './inboxService';

export const BOARD_INTERNAL_COMM_ID = 5109645330;

export const INTERNAL_COMM_COLS = {
  message: 'long_text_mm9vbbq3',
  author: 'text_mm9vx81m',
  mentioned: 'text_mm9vsha5',
  people: 'multiple_person_mm9va1fk',
  category: 'text_mm9v8bsc',
  date: 'date_mm9v59qj',
} as const;

export type ChannelGroupId = 'general' | 'poles' | 'custom';

export interface InternalCommChannel {
  id: string;
  label: string;
  description?: string;
  group: ChannelGroupId;
  bg: string;
  color: string;
  border: string;
  isCustom?: boolean;
}

export const INTERNAL_COMM_CATEGORIES: InternalCommChannel[] = [
  { id: 'Général', label: 'Général', description: 'Discussions générales & annonces internes', group: 'general', bg: '#EBF6FC', color: '#1B4565', border: '#B7D8EA' },
  { id: 'Monday & Outils', label: 'Monday & Outils', description: 'Entraide, idées & questions autour de Monday et des Hubs', group: 'general', bg: '#E0F2FE', color: '#0284C7', border: '#7DD3FC' },
  { id: 'R. Secteur', label: 'R. Secteur', description: 'Responsables de secteur, tournées & chantiers', group: 'poles', bg: '#E0F2FE', color: '#0369A1', border: '#BAE6FD' },
  { id: 'QHSE', label: 'QHSE', description: 'Sécurité, qualité, trousses & plans d’action', group: 'poles', bg: '#DCFCE7', color: '#0E7042', border: '#86EFAC' },
  { id: 'Matériels', label: 'Matériels', description: 'Atelier, parc machines & réparations', group: 'poles', bg: '#FEF3C7', color: '#B45309', border: '#FDE68A' },
  { id: 'Véhicules', label: 'Véhicules', description: 'Flotte, entretien, carburant & géolocalisation', group: 'poles', bg: '#FFEDD5', color: '#C2410C', border: '#FED7AA' },
  { id: 'Commercial', label: 'Commercial', description: 'Portefeuille chantiers, devis & prospection', group: 'poles', bg: '#FCE7F3', color: '#BE185D', border: '#FBCFE8' },
  { id: 'Facturation', label: 'Facturation', description: 'Fournisseurs, imports & suivi factures', group: 'poles', bg: '#EDE9FE', color: '#6D28D9', border: '#DDD6FE' },
  { id: 'RH / Salariés', label: 'RH / Salariés', description: 'Enchantement salarié, accueils & suivi RH', group: 'poles', bg: '#ECFDF5', color: '#047857', border: '#A7F3D0' },
];

export const CUSTOM_CHANNEL_PALETTE = [
  { name: 'Bleu Facility', bg: '#E0F2FE', color: '#0284C7', border: '#BAE6FD' },
  { name: 'Émeraude', bg: '#DCFCE7', color: '#0E7042', border: '#86EFAC' },
  { name: 'Violet', bg: '#EDE9FE', color: '#6D28D9', border: '#DDD6FE' },
  { name: 'Ambre', bg: '#FEF3C7', color: '#B45309', border: '#FDE68A' },
  { name: 'Rose', bg: '#FCE7F3', color: '#BE185D', border: '#FBCFE8' },
  { name: 'Indigo', bg: '#E0E7FF', color: '#4338CA', border: '#C7D2FE' },
] as const;

const CHANNELS_LOCAL_KEY = 'facility_internal_comm_channels_v1';
const CHANNELS_REMOTE_KEY = 'facility_internal_comm_channels_v1';

export function readCachedCustomChannels(): InternalCommChannel[] {
  try {
    const raw = localStorage.getItem(CHANNELS_LOCAL_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((c) => c && typeof c.id === 'string' && c.id.trim());
    }
  } catch {
    // ignore
  }
  return [];
}

export async function loadCustomChannels(monday: any): Promise<InternalCommChannel[]> {
  try {
    if (monday?.storage?.instance?.getItem) {
      const res: any = await monday.storage.instance.getItem(CHANNELS_REMOTE_KEY);
      const val = res?.data?.value;
      if (val) {
        const parsed = JSON.parse(val);
        if (Array.isArray(parsed)) {
          const clean = parsed.filter((c) => c && typeof c.id === 'string' && c.id.trim());
          try {
            localStorage.setItem(CHANNELS_LOCAL_KEY, JSON.stringify(clean));
          } catch {
            // ignore
          }
          return clean;
        }
      }
    }
  } catch {
    // ignore
  }
  return readCachedCustomChannels();
}

export async function saveCustomChannels(monday: any, channels: InternalCommChannel[]): Promise<void> {
  const serialized = JSON.stringify(channels);
  try {
    localStorage.setItem(CHANNELS_LOCAL_KEY, serialized);
  } catch {
    // ignore
  }
  try {
    if (monday?.storage?.instance?.setItem) {
      await monday.storage.instance.setItem(CHANNELS_REMOTE_KEY, serialized);
    }
  } catch {
    // ignore
  }
}

export interface InternalCommReply {
  id: string;
  author: string;
  body: string;
  createdAt: string;
  parentId?: string;
  subReplies?: InternalCommReply[];
}

export interface InternalCommPost {
  id: string;
  title: string;
  message: string;
  author: string;
  mentionedNames: string[];
  mentionedUserIds: string[];
  category: string;
  date: string;
  createdAt: string;
  replies: InternalCommReply[];
}

const CACHE_KEY = 'facility_internal_comm_v1';

export function getInternalCategoryTone(cat: string, customChannels: InternalCommChannel[] = []) {
  const target = (cat || '').trim().toLowerCase();
  return (
    INTERNAL_COMM_CATEGORIES.find((c) => c.id.toLowerCase() === target) ||
    customChannels.find((c) => c.id.toLowerCase() === target) ||
    INTERNAL_COMM_CATEGORIES[0]
  );
}

export function readCachedInternalPosts(): InternalCommPost[] {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.items)) return parsed.items;
  } catch {
    // ignore
  }
  return [];
}

function writeCachedInternalPosts(items: InternalCommPost[]) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), items }));
  } catch {
    // ignore
  }
}

export async function fetchInternalCommPosts(monday: any): Promise<InternalCommPost[]> {
  const q = `query {
    boards(ids: [${BOARD_INTERNAL_COMM_ID}]) {
      items_page(limit: 100) {
        items {
          id
          name
          created_at
          column_values(ids: [
            "${INTERNAL_COMM_COLS.message}",
            "${INTERNAL_COMM_COLS.author}",
            "${INTERNAL_COMM_COLS.mentioned}",
            "${INTERNAL_COMM_COLS.people}",
            "${INTERNAL_COMM_COLS.category}",
            "${INTERNAL_COMM_COLS.date}"
          ]) {
            id
            text
            value
          }
          updates(limit: 25) {
            id
            text_body
            created_at
            creator { id name }
            replies {
              id
              text_body
              created_at
              creator { id name }
            }
          }
        }
      }
    }
  }`;

  const res: any = await monday.api(q);
  const rawItems: any[] = res?.data?.boards?.[0]?.items_page?.items || [];

  const posts: InternalCommPost[] = rawItems.map((it) => {
    const cv: Record<string, string> = {};
    const cvVal: Record<string, string> = {};
    (it.column_values || []).forEach((c: any) => {
      cv[c.id] = String(c.text || '').trim();
      if (c.value) cvVal[c.id] = String(c.value);
    });
    const rawMentioned = cv[INTERNAL_COMM_COLS.mentioned] || '';
    const rawPeopleText = cv[INTERNAL_COMM_COLS.people] || '';
    const mentionedNames = Array.from(
      new Set(
        [...rawMentioned.split(','), ...rawPeopleText.split(',')]
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );
    const mentionedUserIds: string[] = [];
    if (cvVal[INTERNAL_COMM_COLS.people]) {
      try {
        const parsed = JSON.parse(cvVal[INTERNAL_COMM_COLS.people]);
        if (Array.isArray(parsed?.personsAndTeams)) {
          parsed.personsAndTeams.forEach((p: any) => {
            if ((!p.kind || p.kind === 'person') && p.id) {
              const sid = String(p.id);
              if (!mentionedUserIds.includes(sid)) mentionedUserIds.push(sid);
            }
          });
        }
      } catch {
        // ignore
      }
    }

    const replies: InternalCommReply[] = [];
    const updates: any[] = [...(it.updates || [])].reverse();
    for (const u of updates) {
      const txt = String(u.text_body || '').trim();
      const childReplies: InternalCommReply[] = (u.replies || [])
        .map((r: any) => ({
          id: String(r.id),
          author: String(r.creator?.name || 'Collaborateur'),
          body: String(r.text_body || '').trim(),
          createdAt: String(r.created_at || ''),
          parentId: String(u.id),
        }))
        .filter((r: InternalCommReply) => r.body.length > 0);

      // Ignore the initial mirror update if it duplicates the main message text identically
      if (txt && txt !== (cv[INTERNAL_COMM_COLS.message] || '').trim()) {
        replies.push({
          id: String(u.id),
          author: String(u.creator?.name || 'Collaborateur'),
          body: txt,
          createdAt: String(u.created_at || ''),
          subReplies: childReplies,
        });
      } else if (childReplies.length > 0) {
        // Si des sous-réponses ont été postées sur l'update miroir initiale sur Monday, les afficher en réponses de niveau 1
        replies.push(...childReplies.map((cr) => ({ ...cr, parentId: undefined, subReplies: [] })));
      }
    }

    return {
      id: String(it.id),
      title: String(it.name || '').trim(),
      message: cv[INTERNAL_COMM_COLS.message] || '',
      author: cv[INTERNAL_COMM_COLS.author] || 'Collaborateur',
      mentionedNames,
      mentionedUserIds,
      category: cv[INTERNAL_COMM_COLS.category] || 'Général',
      date: cv[INTERNAL_COMM_COLS.date] || String(it.created_at || '').slice(0, 10),
      createdAt: String(it.created_at || ''),
      replies,
    };
  });

  posts.sort((a, b) => (b.createdAt || b.date).localeCompare(a.createdAt || a.date));
  writeCachedInternalPosts(posts);
  return posts;
}

export async function createInternalCommPost(
  monday: any,
  params: {
    title: string;
    message: string;
    author: string;
    category: string;
    directoryUsers: MondayDirectoryUser[];
  }
): Promise<InternalCommPost> {
  const cleanTitle = params.title.trim() || params.message.trim().slice(0, 70) || 'Message interne';
  const cleanMsg = params.message.trim();
  const { html, mentioned } = buildMentionHtmlBody(cleanMsg, params.directoryUsers);
  const mentionedNames = mentioned.map((u) => u.name);
  const mentionedUserIds = mentioned.map((u) => String(u.id));
  const todayIso = new Date().toISOString().slice(0, 10);

  const colPayload: Record<string, any> = {
    [INTERNAL_COMM_COLS.message]: { text: cleanMsg.slice(0, 1950) },
    [INTERNAL_COMM_COLS.author]: (params.author.trim() || 'Collaborateur').slice(0, 200),
    [INTERNAL_COMM_COLS.mentioned]: mentionedNames.join(', ').slice(0, 240),
    [INTERNAL_COMM_COLS.category]: params.category || 'Général',
    [INTERNAL_COMM_COLS.date]: { date: todayIso },
  };
  if (mentioned.length > 0) {
    colPayload[INTERNAL_COMM_COLS.people] = {
      personsAndTeams: mentioned
        .map((u) => Number(u.id))
        .filter((n) => Number.isFinite(n) && n > 0)
        .map((id) => ({ id, kind: 'person' })),
    };
  }
  const colValues = JSON.stringify(colPayload);

  const mCreate = `mutation ($boardId: ID!, $name: String!, $colVals: JSON!) {
    create_item(board_id: $boardId, item_name: $name, column_values: $colVals) {
      id
      name
      created_at
    }
  }`;

  const res: any = await monday.api(mCreate, {
    variables: {
      boardId: String(BOARD_INTERNAL_COMM_ID),
      name: cleanTitle.slice(0, 240),
      colVals: colValues,
    },
  });

  if (res?.errors?.length) {
    throw new Error(res.errors[0]?.message || 'Impossible de publier la discussion interne.');
  }

  const created = res?.data?.create_item;
  const itemId = String(created?.id || '');

  // Publie aussi une update Monday formatée (vrais liens @mentions) + envoie une notif cloche Monday
  if (itemId && cleanMsg) {
    try {
      await monday.api(
        `mutation ($itemId: ID!, $body: String!) {
          create_update(item_id: $itemId, body: $body) { id }
        }`,
        { variables: { itemId, body: html } }
      );
    } catch {
      // optionnel
    }
    if (mentioned.length > 0) {
      await notifyMentionedUsers(
        monday,
        mentioned,
        itemId,
        `${params.author} vous a mentionné dans Communication Interne : « ${cleanTitle} »`
      );
    }
  }

  return {
    id: itemId,
    title: cleanTitle,
    message: cleanMsg,
    author: params.author,
    mentionedNames,
    mentionedUserIds,
    category: params.category || 'Général',
    date: todayIso,
    createdAt: String(created?.created_at || new Date().toISOString()),
    replies: [],
  };
}

export async function addInternalCommReply(
  monday: any,
  params: {
    post: InternalCommPost;
    replyText: string;
    author: string;
    directoryUsers: MondayDirectoryUser[];
    parentUpdateId?: string;
  }
): Promise<InternalCommReply> {
  const clean = params.replyText.trim();
  if (!clean) throw new Error('Le message est vide.');

  const { html, mentioned } = buildMentionHtmlBody(clean, params.directoryUsers);

  const hasParent = Boolean(params.parentUpdateId && /^\d+$/.test(params.parentUpdateId));
  const mutation = hasParent
    ? `mutation ($itemId: ID!, $parentId: ID!, $body: String!) {
        create_update(item_id: $itemId, parent_id: $parentId, body: $body) {
          id
          created_at
        }
      }`
    : `mutation ($itemId: ID!, $body: String!) {
        create_update(item_id: $itemId, body: $body) {
          id
          created_at
        }
      }`;

  const res: any = await monday.api(mutation, {
    variables: hasParent
      ? { itemId: params.post.id, parentId: params.parentUpdateId, body: html }
      : { itemId: params.post.id, body: html },
  });

  if (res?.errors?.length) {
    throw new Error(res.errors[0]?.message || 'Impossible de publier la réponse.');
  }

  // Ajoute les nouveaux @mentionnés à la colonne Personnes mentionnées ET à la colonne native Personnes
  if (mentioned.length > 0) {
    const mergedNames = Array.from(new Set([...params.post.mentionedNames, ...mentioned.map((u) => u.name)]));
    const mergedIds = Array.from(
      new Set([
        ...(params.post.mentionedUserIds || []),
        ...mentioned.map((u) => String(u.id)),
      ])
    )
      .map((s) => Number(s))
      .filter((n) => Number.isFinite(n) && n > 0);

    try {
      const colPatch: Record<string, any> = {
        [INTERNAL_COMM_COLS.mentioned]: mergedNames.join(', '),
      };
      if (mergedIds.length > 0) {
        colPatch[INTERNAL_COMM_COLS.people] = {
          personsAndTeams: mergedIds.map((id) => ({ id, kind: 'person' })),
        };
      }
      await monday.api(
        `mutation ($boardId: ID!, $itemId: ID!, $vals: JSON!) {
          change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $vals) {
            id
          }
        }`,
        {
          variables: {
            boardId: String(BOARD_INTERNAL_COMM_ID),
            itemId: params.post.id,
            vals: JSON.stringify(colPatch),
          },
        }
      );
    } catch {
      // optionnel
    }
    await notifyMentionedUsers(
      monday,
      mentioned,
      params.post.id,
      `${params.author} vous a mentionné en réponse à « ${params.post.title} »`
    );
  }

  const created = res?.data?.create_update;
  return {
    id: String(created?.id || `local_${Date.now()}`),
    author: params.author,
    body: clean,
    createdAt: String(created?.created_at || new Date().toISOString()),
    parentId: hasParent ? params.parentUpdateId : undefined,
    subReplies: [],
  };
}
