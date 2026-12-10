import {
  ALL_HUB_KEYS,
  HubKey,
  PERMISSIONS_BOARD_ID,
  PERMISSIONS_COLUMN_IDS,
} from '../config/hubPermissions';

export type UserHubPermissions = Record<HubKey, boolean>;

export interface PermissionRow {
  itemId: string;
  userName: string;
  email: string;
  permissions: UserHubPermissions;
}

const PERM_CACHE_KEY = 'facility_hub_permissions_v1';

let memoryRowsCache: { ts: number; rows: PermissionRow[] } | null = null;

export const createAllAllowedPermissions = (): UserHubPermissions => ({
  secteurs: true,
  atelier: true,
  facturation: true,
  fournisseurs: true,
  communication: true,
  direction: true,
  commercial: true,
  finance: true,
  salaries: true,
  qhse: true,
  bdese: true,
});

export const createEmptyPermissions = (): UserHubPermissions => ({
  secteurs: false,
  atelier: false,
  facturation: false,
  fournisseurs: false,
  communication: false,
  direction: false,
  commercial: false,
  finance: false,
  salaries: false,
  qhse: false,
  bdese: false,
});

export const isGuillaumeUser = (userName?: string, userEmail?: string): boolean => {
  const n = (userName || '').toLowerCase().trim();
  const e = (userEmail || '').toLowerCase().trim();
  return (
    e.includes('guillaume.daniel') ||
    e.includes('gdaniel') ||
    (n.includes('guillaume') && n.includes('daniel'))
  );
};

export const isAdminUser = (userName?: string, userEmail?: string): boolean => {
  const n = (userName || '').toLowerCase().trim();
  const e = (userEmail || '').toLowerCase().trim();
  if (e.includes('guillaume.daniel') || e.includes('lguillou')) return true;
  if (n.includes('guillaume') && n.includes('daniel')) return true;
  if (n.includes('laurent') && n.includes('guillou')) return true;
  return n === 'guillaume daniel' || n === 'laurent guillou';
};

/**
 * Responsable Communication (Léa Gosselin Leconte) + Admins (Guillaume & Laurent) :
 * Seuls profils autorisés à ouvrir le Studio Communication (accueil, noms/images des Hubs)
 * et à publier / modifier / supprimer les Actualités Groupe Facility.
 */
export const isCommunicationManager = (userName?: string, userEmail?: string): boolean => {
  if (isAdminUser(userName, userEmail)) return true;
  const n = (userName || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  const e = (userEmail || '').toLowerCase().trim();
  if (e.includes('lgosselinleconte') || e.includes('gosselin')) return true;
  return n.includes('lea') && (n.includes('gosselin') || n.includes('leconte'));
};

const normStr = (s: string) =>
  (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

const parseCheckboxValue = (cv: any): boolean => {
  if (!cv) return false;
  if (cv.value) {
    try {
      const parsed = JSON.parse(cv.value);
      if (typeof parsed?.checked === 'boolean') return parsed.checked;
      if (parsed?.checked === 'true') return true;
      if (parsed?.checked === 'false') return false;
    } catch {
      // ignore parse error
    }
  }
  const txt = String(cv.text || '').trim().toLowerCase();
  if (txt === 'v' || txt === 'true' || txt === '1' || txt === 'oui') return true;
  if (txt === '' || txt === 'false' || txt === '0' || txt === 'non') return false;
  return false;
};

export const invalidatePermissionsCache = () => {
  memoryRowsCache = null;
  try {
    localStorage.removeItem(PERM_CACHE_KEY);
  } catch {
    // ignore
  }
};

export const fetchAllPermissionsRows = async (
  monday: any,
  forceRefresh = false
): Promise<PermissionRow[]> => {
  if (!forceRefresh && memoryRowsCache && Date.now() - memoryRowsCache.ts < 60_000) {
    return memoryRowsCache.rows;
  }

  const query = `query {
    boards(ids: [${PERMISSIONS_BOARD_ID}]) {
      items_page(limit: 100) {
        items {
          id
          name
          column_values(ids: [
            "${PERMISSIONS_COLUMN_IDS.email}",
            "${PERMISSIONS_COLUMN_IDS.secteurs}",
            "${PERMISSIONS_COLUMN_IDS.atelier}",
            "${PERMISSIONS_COLUMN_IDS.facturation}",
            "${PERMISSIONS_COLUMN_IDS.fournisseurs}",
            "${PERMISSIONS_COLUMN_IDS.communication}",
            "${PERMISSIONS_COLUMN_IDS.direction}",
            "${PERMISSIONS_COLUMN_IDS.commercial}",
            "${PERMISSIONS_COLUMN_IDS.finance}",
            "${PERMISSIONS_COLUMN_IDS.salaries}",
            "${PERMISSIONS_COLUMN_IDS.qhse}",
            "${PERMISSIONS_COLUMN_IDS.bdese}"
          ]) {
            id
            text
            value
          }
        }
      }
    }
  }`;

  const res: any = await monday.api(query);
  const rawItems: any[] = res?.data?.boards?.[0]?.items_page?.items || [];

  const rows: PermissionRow[] = rawItems.map((it) => {
    const byId = new Map<string, any>();
    (it.column_values || []).forEach((cv: any) => {
      if (cv?.id) byId.set(cv.id, cv);
    });

    const permissions: UserHubPermissions = {
      secteurs: parseCheckboxValue(byId.get(PERMISSIONS_COLUMN_IDS.secteurs)),
      atelier: parseCheckboxValue(byId.get(PERMISSIONS_COLUMN_IDS.atelier)),
      facturation: parseCheckboxValue(byId.get(PERMISSIONS_COLUMN_IDS.facturation)),
      fournisseurs: parseCheckboxValue(byId.get(PERMISSIONS_COLUMN_IDS.fournisseurs)),
      communication: parseCheckboxValue(byId.get(PERMISSIONS_COLUMN_IDS.communication)),
      direction: parseCheckboxValue(byId.get(PERMISSIONS_COLUMN_IDS.direction)),
      commercial: parseCheckboxValue(byId.get(PERMISSIONS_COLUMN_IDS.commercial)),
      finance: parseCheckboxValue(byId.get(PERMISSIONS_COLUMN_IDS.finance)),
      salaries: parseCheckboxValue(byId.get(PERMISSIONS_COLUMN_IDS.salaries)),
      qhse: parseCheckboxValue(byId.get(PERMISSIONS_COLUMN_IDS.qhse)),
      bdese: parseCheckboxValue(byId.get(PERMISSIONS_COLUMN_IDS.bdese)),
    };

    return {
      itemId: String(it.id),
      userName: String(it.name || '').trim(),
      email: String(byId.get(PERMISSIONS_COLUMN_IDS.email)?.text || '').trim(),
      permissions,
    };
  });

  const ts = Date.now();
  memoryRowsCache = { ts, rows };
  return rows;
};

export const fetchUserPermissions = async (
  monday: any,
  userEmail?: string,
  userName?: string,
  forceRefresh = true
): Promise<UserHubPermissions> => {
  // Les admins (Guillaume & Laurent) conservent toujours un accès complet de secours
  const adminFallback = isAdminUser(userName, userEmail);
  try {
    const rows = await fetchAllPermissionsRows(monday, forceRefresh);
    if (!rows.length) {
      return adminFallback ? createAllAllowedPermissions() : createEmptyPermissions();
    }

    const emailNorm = (userEmail || '').toLowerCase().trim();
    const nameNorm = normStr(userName || '');

    let matched: PermissionRow | undefined;
    if (emailNorm) {
      matched = rows.find((r) => r.email.toLowerCase().trim() === emailNorm);
    }
    if (!matched && nameNorm && nameNorm !== 'utilisateur') {
      matched = rows.find((r) => {
        const rowName = normStr(r.userName);
        return rowName === nameNorm || rowName.includes(nameNorm) || nameNorm.includes(rowName);
      });
    }

    if (matched) {
      return { ...matched.permissions };
    }
  } catch (err) {
    console.warn('[Hub Global] Lecture permissions impossible:', err);
  }
  return adminFallback ? createAllAllowedPermissions() : createEmptyPermissions();
};

export const updatePermissionCell = async (
  monday: any,
  itemId: string,
  hubKey: HubKey,
  checked: boolean
): Promise<boolean> => {
  const columnId = PERMISSIONS_COLUMN_IDS[hubKey];
  if (!columnId) return false;

  const colValue = JSON.stringify({ checked: checked ? 'true' : 'false' });
  const mutation = `mutation ($itemId: ID!, $val: JSON!) {
    change_column_value(
      board_id: ${PERMISSIONS_BOARD_ID},
      item_id: $itemId,
      column_id: "${columnId}",
      value: $val
    ) {
      id
    }
  }`;

  const res: any = await monday.api(mutation, {
    variables: { itemId, val: colValue },
  });

  if (res?.errors?.length) {
    throw new Error(res.errors.map((e: any) => e.message).join(' | '));
  }

  invalidatePermissionsCache();
  return true;
};

export interface MondayAccountUser {
  id: string;
  name: string;
  email: string;
  isViewOnly: boolean;
  isAdmin: boolean;
  isPending: boolean;
}

export interface SyncMondayUsersResult {
  rows: PermissionRow[];
  added: PermissionRow[];
  mondayUsers: MondayAccountUser[];
  hasRoleInfo: boolean;
  missingUsersReadScope: boolean;
}

function parseMondayUserRole(u: any): {
  isViewOnly: boolean;
  isAdmin: boolean;
  isPending: boolean;
  hasRoleField: boolean;
} {
  if (typeof u?.is_view_only === 'boolean' || typeof u?.is_admin === 'boolean') {
    return {
      isViewOnly: Boolean(u.is_view_only),
      isAdmin: Boolean(u.is_admin),
      isPending: Boolean(u.is_pending),
      hasRoleField: true,
    };
  }
  if (typeof u?.kind === 'string' && u.kind.trim()) {
    const k = u.kind.toLowerCase().trim();
    const st = String(u?.status || '').toUpperCase().trim();
    return {
      isViewOnly: k === 'view_only' || k === 'viewer',
      isAdmin: k === 'admin',
      isPending: st === 'PENDING',
      hasRoleField: true,
    };
  }
  return { isViewOnly: false, isAdmin: false, isPending: false, hasRoleField: false };
}

export interface FetchMondayAccountUsersResult {
  users: MondayAccountUser[];
  hasRoleInfo: boolean;
  missingUsersReadScope: boolean;
}

export const fetchMondayAccountUsersDetailed = async (
  monday: any
): Promise<FetchMondayAccountUsersResult> => {
  const mapById = new Map<string, MondayAccountUser>();
  let hasRoleInfo = false;
  let missingUsersReadScope = false;

  const addUser = (u: any) => {
    if (!u || !u.id || !u.name) return;
    const id = String(u.id);
    const name = String(u.name || '').trim();
    const email = String(u.email || '').trim();
    if (!id || !name || !email) return;
    const em = email.toLowerCase();
    const nm = name.toLowerCase();
    // Exclure uniquement les comptes robots Vibe/AI
    if (em.includes('ai-agent+') || nm.startsWith('vibe app')) {
      return;
    }
    const role = parseMondayUserRole(u);
    if (role.hasRoleField) hasRoleInfo = true;
    const existing = mapById.get(id);
    if (!existing) {
      mapById.set(id, {
        id,
        name,
        email,
        isViewOnly: role.isViewOnly,
        isAdmin: role.isAdmin,
        isPending: role.isPending,
      });
    } else if (role.hasRoleField) {
      existing.isViewOnly = role.isViewOnly;
      existing.isAdmin = role.isAdmin;
      existing.isPending = role.isPending;
    }
  };

  const inspectScopeError = (errLike: any) => {
    const msg = String(errLike?.message || errLike || '').toLowerCase();
    if (msg.includes('users:read') || msg.includes('unauthorized') || msg.includes('scope') || msg.includes('permission')) {
      missingUsersReadScope = true;
    }
  };

  // 1. Requête officielle users(kind: non_guests) — schéma classique (is_view_only / is_admin / is_pending)
  try {
    const res: any = await monday.api(
      `query { users(kind: non_guests) { id name email is_view_only is_admin is_pending } }`
    );
    if (res?.errors?.length) inspectScopeError(res.errors[0]);
    const list: any[] = res?.data?.users || [];
    list.forEach(addUser);
  } catch (err) {
    inspectScopeError(err);
  }

  // 2. Variante schéma récent (kind / status) si la 1ère n'a rien renvoyé
  if (mapById.size === 0) {
    try {
      const res: any = await monday.api(
        `query { users(kind: non_guests) { id name email kind status } }`
      );
      if (res?.errors?.length) inspectScopeError(res.errors[0]);
      const list: any[] = res?.data?.users || [];
      list.forEach(addUser);
    } catch (err) {
      inspectScopeError(err);
    }
  }

  // 3. Fallback garanti (n'exige que boards:read) si users:read n'est pas actif
  const fallbackBoardIds = `${PERMISSIONS_BOARD_ID}, 5105479748, 1976599627, 5088996108, 5106585240, 5092005027, 5093424499`;
  if (mapById.size === 0) {
    const boardQueries = [
      `query { boards(ids: [${fallbackBoardIds}]) { owners { id name email is_view_only is_admin is_pending } subscribers { id name email is_view_only is_admin is_pending } } }`,
      `query { boards(ids: [${fallbackBoardIds}]) { owners { id name email kind status } subscribers { id name email kind status } } }`,
      `query { boards(ids: [${fallbackBoardIds}]) { owners { id name email } subscribers { id name email } } }`,
    ];
    for (const q of boardQueries) {
      try {
        const res: any = await monday.api(q);
        const boards: any[] = res?.data?.boards || [];
        boards.forEach((b) => {
          (b?.owners || []).forEach(addUser);
          (b?.subscribers || []).forEach(addUser);
        });
        if (mapById.size > 0) break;
      } catch {
        // essayer la variante suivante
      }
    }
  }

  return {
    users: Array.from(mapById.values()).sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    hasRoleInfo,
    missingUsersReadScope: missingUsersReadScope && !hasRoleInfo,
  };
};

export const fetchMondayAccountUsers = async (monday: any): Promise<MondayAccountUser[]> => {
  const res = await fetchMondayAccountUsersDetailed(monday);
  return res.users;
};

export const addPermissionUserRow = async (
  monday: any,
  userName: string,
  email: string,
  defaultAllEnabled = false
): Promise<PermissionRow | null> => {
  const colObj: Record<string, any> = {
    [PERMISSIONS_COLUMN_IDS.email]: email.trim(),
  };
  if (defaultAllEnabled) {
    ALL_HUB_KEYS.forEach((k) => {
      colObj[PERMISSIONS_COLUMN_IDS[k]] = { checked: 'true' };
    });
  }

  const mutation = `mutation ($name: String!, $colVals: JSON!) {
    create_item(
      board_id: ${PERMISSIONS_BOARD_ID},
      item_name: $name,
      column_values: $colVals
    ) {
      id
      name
    }
  }`;

  const res: any = await monday.api(mutation, {
    variables: {
      name: userName.trim(),
      colVals: JSON.stringify(colObj),
    },
  });

  const created = res?.data?.create_item;
  if (!created?.id) return null;

  invalidatePermissionsCache();
  return {
    itemId: String(created.id),
    userName: String(created.name || userName.trim()),
    email: email.trim(),
    permissions: defaultAllEnabled ? createAllAllowedPermissions() : createEmptyPermissions(),
  };
};

let syncUsersInflight: Promise<SyncMondayUsersResult> | null = null;

/**
 * Synchronise automatiquement TOUS les comptes humains du compte Monday (membres, admins ET observateurs)
 * vers le tableau « 🔐 Autorisations Hubs » par correspondance d'e-mail.
 * Les nouveaux comptes détectés sont créés avec tous les Hubs décochés par sécurité (principe du moindre privilège).
 */
export const syncMissingMondayUsersToPermissions = async (
  monday: any
): Promise<SyncMondayUsersResult> => {
  if (syncUsersInflight) return syncUsersInflight;

  const run = (async (): Promise<SyncMondayUsersResult> => {
    const [existingRows, usersRes] = await Promise.all([
      fetchAllPermissionsRows(monday, true),
      fetchMondayAccountUsersDetailed(monday),
    ]);
    const { users: mondayUsers, hasRoleInfo, missingUsersReadScope } = usersRes;

    if (mondayUsers.length === 0) {
      return { rows: existingRows, added: [], mondayUsers: [], hasRoleInfo, missingUsersReadScope };
    }

    const existingEmails = new Set(
      existingRows.map((r) => r.email.toLowerCase().trim()).filter(Boolean)
    );
    const existingNames = new Set(
      existingRows.map((r) => normStr(r.userName)).filter((n) => n.length >= 3)
    );

    const missing = mondayUsers.filter((u) => {
      const em = u.email.toLowerCase().trim();
      const nm = normStr(u.name);
      if (em.startsWith('contact@')) return false;
      if (em && existingEmails.has(em)) return false;
      if (!em && nm && existingNames.has(nm)) return false;
      return true;
    });

    const added: PermissionRow[] = [];
    for (const u of missing) {
      try {
        const created = await addPermissionUserRow(monday, u.name, u.email, false);
        if (created) {
          added.push(created);
          existingEmails.add(u.email.toLowerCase().trim());
        }
      } catch (err) {
        console.warn(`[Permissions] Auto-ajout ignoré pour ${u.name}:`, err);
      }
    }

    const finalRows = added.length > 0 ? [...existingRows, ...added] : existingRows;
    if (added.length > 0) {
      memoryRowsCache = { ts: Date.now(), rows: finalRows };
    }
    return { rows: finalRows, added, mondayUsers, hasRoleInfo, missingUsersReadScope };
  })();

  syncUsersInflight = run;
  try {
    return await run;
  } finally {
    if (syncUsersInflight === run) syncUsersInflight = null;
  }
};

export const archivePermissionUserRow = async (
  monday: any,
  itemId: string
): Promise<boolean> => {
  const mutation = `mutation ($itemId: ID!) {
    archive_item(item_id: $itemId) {
      id
    }
  }`;

  const res: any = await monday.api(mutation, {
    variables: { itemId },
  });

  if (res?.errors?.length) {
    throw new Error(res.errors.map((e: any) => e.message).join(' | '));
  }

  invalidatePermissionsCache();
  return true;
};
