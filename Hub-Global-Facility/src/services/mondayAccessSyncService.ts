import { HubKey } from '../config/hubPermissions';
import { isAdminUser, UserHubPermissions } from './permissionsService';
import { fetchMondayUsers, MondayDirectoryUser } from './inboxService';

export interface MondayResourceRef {
  id: string;
  name: string;
  isClosedOrPrivate?: boolean;
}

export const HUB_MONDAY_RESOURCES: Record<
  HubKey,
  {
    workspaces: MondayResourceRef[];
    boards: MondayResourceRef[];
  }
> = {
  secteurs: {
    workspaces: [
      { id: '4815348', name: 'Responsables de secteur' },
      { id: '4322616', name: 'Enchantement client' },
    ],
    boards: [
      { id: '1976599627', name: 'Tableau complet chantier', isClosedOrPrivate: true },
      { id: '1977798116', name: 'Visites clients' },
      { id: '5105902205', name: 'Inventaires Consommables' },
      { id: '5044808167', name: 'Communication animatrices' },
      { id: '5108574616', name: '👥 Liste des Salariés', isClosedOrPrivate: true },
      { id: '5108574626', name: '📚 Accompagnements WhatsApp' },
    ],
  },
  atelier: {
    workspaces: [{ id: '8032917', name: 'Gestion Gros Matériel' }],
    boards: [
      { id: '5106585240', name: 'Liste des machines' },
      { id: '5106693291', name: 'Réparation machines' },
      { id: '5107262948', name: 'Fiche de Contrôle' },
      { id: '5107261391', name: 'Référentiel Points de contrôle' },
    ],
  },
  facturation: {
    workspaces: [{ id: '5824035', name: '🚗Suivi véhicules' }],
    boards: [
      { id: '5092005027', name: '❎Suivi du parc véhicules' },
      { id: '5092124669', name: 'Data sur véhicule', isClosedOrPrivate: true },
    ],
  },
  fournisseurs: {
    workspaces: [{ id: '8032917', name: 'Gestion Gros Matériel' }],
    boards: [{ id: '5106585240', name: 'Liste des machines' }],
  },
  communication: {
    workspaces: [
      { id: '4322616', name: 'Enchantement client' },
      { id: '4815348', name: 'Responsables de secteur' },
    ],
    boards: [
      { id: '1976599627', name: 'Tableau complet chantier', isClosedOrPrivate: true },
      { id: '5108705371', name: '📰 Actualités & News Entreprise' },
      { id: '5108738585', name: '🎨 Studio Communication' },
      { id: '5107444289', name: '🚧test — Prospection Brevo' },
    ],
  },
  direction: {
    workspaces: [{ id: '5824035', name: '🚗Suivi véhicules' }],
    boards: [
      { id: '5092005027', name: '❎Suivi du parc véhicules' },
      { id: '5092124669', name: 'Data sur véhicule', isClosedOrPrivate: true },
      { id: '5108497111', name: '📍 Synthèse Géolocalisation' },
      { id: '5108589918', name: '🗂️ Pointage GPS' },
      { id: '5108574616', name: '👥 Liste des Salariés', isClosedOrPrivate: true },
    ],
  },
  commercial: {
    workspaces: [
      { id: '4322616', name: 'Enchantement client' },
      { id: '4815348', name: 'Responsables de secteur' },
    ],
    boards: [
      { id: '1976599627', name: 'Tableau complet chantier', isClosedOrPrivate: true },
      { id: '5093424499', name: 'Relance' },
      { id: '5107444289', name: '🚧test — Prospection Brevo' },
    ],
  },
  finance: {
    workspaces: [{ id: '5120362', name: 'Direction', isClosedOrPrivate: true }],
    boards: [
      { id: '5086406201', name: 'Impact financier' },
      { id: '5092559599', name: 'Informations mensuelles' },
      { id: '5099650983', name: 'Suivi actions réunion associée' },
      { id: '1976599627', name: 'Tableau complet chantier', isClosedOrPrivate: true },
    ],
  },
  salaries: {
    workspaces: [{ id: '8288835', name: 'Enchantement salarié' }],
    boards: [
      { id: '5108574616', name: '👥 Liste des Salariés', isClosedOrPrivate: true },
      { id: '5108574626', name: '📚 Accompagnements WhatsApp' },
    ],
  },
  qhse: {
    workspaces: [
      { id: '5410194', name: 'QHSE' },
      { id: '5824035', name: '🚗Suivi véhicules' },
    ],
    boards: [
      { id: '5088992112', name: 'SUIVI BENIN - AT - MP', isClosedOrPrivate: true },
      { id: '5088996108', name: 'PA QSE', isClosedOrPrivate: true },
      { id: '5088695387', name: 'QHSE Décisions' },
      { id: '5109024255', name: '🩹 Trousses de secours' },
      { id: '5109024266', name: '📋 Actions Trousses' },
      { id: '5092005027', name: '❎Suivi du parc véhicules' },
      { id: '1976599627', name: 'Tableau complet chantier', isClosedOrPrivate: true },
      { id: '5108574616', name: '👥 Liste des Salariés', isClosedOrPrivate: true },
      { id: '5108873404', name: '🎂 Anniversaires Salariés' },
    ],
  },
  bdese: {
    workspaces: [{ id: '8524206', name: '📊 BDESE & RH', isClosedOrPrivate: true }],
    boards: [
      { id: '5109854819', name: '📊 BDESE — Suivi Mensuel', isClosedOrPrivate: true },
      { id: '5109854823', name: '📅 BDESE — Synthèse Annuelle', isClosedOrPrivate: true },
      { id: '5109931138', name: '📈 BDESE — Effectifs & Paie par Contrat', isClosedOrPrivate: true },
      { id: '5109931143', name: '🏥 BDESE — Absentéisme (Motifs & Durées)', isClosedOrPrivate: true },
      { id: '5109931146', name: '👥 BDESE — Démographie, Qualifications & Sorties', isClosedOrPrivate: true },
      { id: '5109931148', name: '🔒 BDESE — Base Salariés (Source RH)', isClosedOrPrivate: true },
    ],
  },
};

export interface AccessSyncSummary {
  userFound: boolean;
  mondayUserName?: string;
  addedBoards: string[];
  removedBoards: string[];
  addedWorkspaces: string[];
  removedWorkspaces: string[];
  protectedSharedCount: number;
  skippedOwnerCount: number;
  missingScopes: string[];
  errors: string[];
}

const norm = (s?: string) =>
  (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

function findMondayUser(
  users: MondayDirectoryUser[],
  email: string,
  userName: string
): MondayDirectoryUser | null {
  const cleanEmail = norm(email);
  if (cleanEmail) {
    const byEmail = users.find((u) => norm(u.email) === cleanEmail);
    if (byEmail) return byEmail;
  }
  const cleanName = norm(userName);
  if (!cleanName) return null;
  const exactName = users.find((u) => norm(u.name) === cleanName);
  if (exactName) return exactName;

  // Match par tokens (ex: "LUCAS FIONA" <-> "Fiona LUCAS")
  const tokens = cleanName.split(/\s+/).filter((t) => t.length >= 3);
  if (tokens.length >= 2) {
    const byTokens = users.find((u) => {
      const un = norm(u.name);
      return tokens.every((t) => un.includes(t));
    });
    if (byTokens) return byTokens;
  }
  return null;
}

function collectDesiredResources(perms: UserHubPermissions, excludeHub?: HubKey) {
  const boardMap = new Map<string, MondayResourceRef>();
  const wsMap = new Map<string, MondayResourceRef>();
  (Object.keys(HUB_MONDAY_RESOURCES) as HubKey[]).forEach((k) => {
    if (k === excludeHub) return;
    if (!perms[k]) return;
    HUB_MONDAY_RESOURCES[k].boards.forEach((b) => boardMap.set(b.id, b));
    HUB_MONDAY_RESOURCES[k].workspaces.forEach((w) => wsMap.set(w.id, w));
  });
  return { boardMap, wsMap };
}

function detectMissingScope(errMsg: string): string | null {
  const lower = errMsg.toLowerCase();
  if (lower.includes('workspaces:write')) return 'workspaces:write';
  if (lower.includes('boards:write')) return 'boards:write';
  if (lower.includes('unauthorized') || lower.includes('permission') || lower.includes('scope')) {
    return errMsg;
  }
  return null;
}

interface PreflightWorkspace {
  id: string;
  kind: string;
  ownerIds: Set<string>;
  ownerNames: string[];
  subscriberIds: Set<string>;
}

interface PreflightBoard {
  id: string;
  boardKind: string;
  ownerIds: Set<string>;
  ownerNames: string[];
  subscriberIds: Set<string>;
}

async function preflightAccessResources(
  monday: any,
  wsIds: string[],
  boardIds: string[]
): Promise<{
  meId: string;
  workspaces: Map<string, PreflightWorkspace>;
  boards: Map<string, PreflightBoard>;
}> {
  const workspaces = new Map<string, PreflightWorkspace>();
  const boards = new Map<string, PreflightBoard>();
  let meId = '';
  try {
    const parts: string[] = ['me { id }'];
    if (wsIds.length > 0) {
      parts.push(
        `workspaces(ids: [${wsIds.join(', ')}]) { id kind owners_subscribers { id name } users_subscribers { id } }`
      );
    }
    if (boardIds.length > 0) {
      parts.push(
        `boards(ids: [${boardIds.join(', ')}]) { id board_kind owners { id name } subscribers { id } }`
      );
    }
    const res: any = await monday.api(`query { ${parts.join('\n')} }`);
    meId = String(res?.data?.me?.id || '');
    for (const w of res?.data?.workspaces || []) {
      const owners: any[] = w.owners_subscribers || [];
      const subs: any[] = w.users_subscribers || [];
      workspaces.set(String(w.id), {
        id: String(w.id),
        kind: String(w.kind || '').toLowerCase(),
        ownerIds: new Set(owners.map((o) => String(o.id))),
        ownerNames: owners.map((o) => String(o.name || '')).filter(Boolean),
        subscriberIds: new Set([...owners, ...subs].map((u) => String(u.id))),
      });
    }
    for (const b of res?.data?.boards || []) {
      const owners: any[] = b.owners || [];
      const subs: any[] = b.subscribers || [];
      boards.set(String(b.id), {
        id: String(b.id),
        boardKind: String(b.board_kind || '').toLowerCase(),
        ownerIds: new Set(owners.map((o) => String(o.id))),
        ownerNames: owners.map((o) => String(o.name || '')).filter(Boolean),
        subscriberIds: new Set([...owners, ...subs].map((u) => String(u.id))),
      });
    }
  } catch {
    // Repli silencieux si le pré-contrôle échoue
  }
  return { meId, workspaces, boards };
}

function extractReadableGraphQLError(err: any, fallback: string): string {
  const gqlMsg =
    err?.data?.errors?.[0]?.message ||
    err?.errors?.[0]?.message ||
    err?.message ||
    String(err || '');
  if (/user unauthorized|not authorized|permission|graphql validation errors/i.test(gqlMsg)) {
    return 'droits insuffisants (seul le propriétaire du tableau/espace peut ajouter ce membre)';
  }
  return gqlMsg || fallback;
}

async function addWorkspacesAndBoardsSafely(
  monday: any,
  targetUser: MondayDirectoryUser,
  wsList: MondayResourceRef[],
  boardList: MondayResourceRef[],
  summary: AccessSyncSummary,
  scopeSet: Set<string>
): Promise<void> {
  const pf = await preflightAccessResources(
    monday,
    wsList.map((w) => w.id),
    boardList.map((b) => b.id)
  );

  for (const ws of wsList) {
    const info = pf.workspaces.get(ws.id);
    // Espace ouvert : accessible à tous par défaut -> inutile d'appeler add_users_to_workspace (évite les 403 inutiles)
    if (info && info.kind === 'open') continue;
    // Déjà abonné
    if (info && info.subscriberIds.has(String(targetUser.id))) continue;
    // Espace privé dont l'utilisateur courant n'est pas propriétaire
    if (info && info.kind === 'closed' && pf.meId && info.ownerIds.size > 0 && !info.ownerIds.has(pf.meId)) {
      const ownerLbl = info.ownerNames.slice(0, 2).join(' / ') || 'le propriétaire';
      summary.errors.push(`${ws.name} (espace privé — demander à ${ownerLbl})`);
      continue;
    }

    try {
      const res: any = await monday.api(
        `mutation ($wsId: ID!, $uids: [ID!]!) {
          add_users_to_workspace(workspace_id: $wsId, user_ids: $uids, kind: subscriber) { id }
        }`,
        { variables: { wsId: ws.id, uids: [targetUser.id] } }
      );
      if (res?.errors?.length) {
        const raw = res.errors[0]?.message || 'Erreur workspace';
        const sc = detectMissingScope(raw);
        if (sc && raw.toLowerCase().includes('scope')) scopeSet.add('workspaces:write');
        else summary.errors.push(`${ws.name} : ${extractReadableGraphQLError(res, raw)}`);
      } else {
        summary.addedWorkspaces.push(ws.name);
      }
    } catch (err: any) {
      const raw = err?.message || String(err);
      if (raw.toLowerCase().includes('scope') || raw.toLowerCase().includes('workspaces:write')) {
        scopeSet.add('workspaces:write');
      } else {
        summary.errors.push(`${ws.name} : ${extractReadableGraphQLError(err, 'accès refusé')}`);
      }
    }
  }

  for (const b of boardList) {
    const info = pf.boards.get(b.id);
    // Déjà abonné ou propriétaire -> rien à faire !
    if (info && info.subscriberIds.has(String(targetUser.id))) continue;
    // Tableau privé dont l'utilisateur courant n'est pas propriétaire -> message humain clair, zéro erreur 403 en console
    if (info && info.boardKind === 'private' && pf.meId && info.ownerIds.size > 0 && !info.ownerIds.has(pf.meId)) {
      const ownerLbl = info.ownerNames.slice(0, 2).join(' / ') || 'le propriétaire';
      summary.errors.push(`${b.name} (tableau privé — demander à ${ownerLbl})`);
      continue;
    }

    try {
      const res: any = await monday.api(
        `mutation ($bId: ID!, $uids: [ID!]!) {
          add_users_to_board(board_id: $bId, user_ids: $uids, kind: subscriber) { id }
        }`,
        { variables: { bId: b.id, uids: [targetUser.id] } }
      );
      if (res?.errors?.length) {
        const raw = res.errors[0]?.message || 'Erreur tableau';
        const sc = detectMissingScope(raw);
        if (sc && raw.toLowerCase().includes('scope')) scopeSet.add('boards:write');
        else summary.errors.push(`${b.name} : ${extractReadableGraphQLError(res, raw)}`);
      } else {
        summary.addedBoards.push(b.name);
      }
    } catch (err: any) {
      const raw = err?.message || String(err);
      if (raw.toLowerCase().includes('scope') || raw.toLowerCase().includes('boards:write')) {
        scopeSet.add('boards:write');
      } else {
        summary.errors.push(`${b.name} : ${extractReadableGraphQLError(err, 'accès refusé')}`);
      }
    }
  }
}

async function isUserBoardOwner(monday: any, boardId: string, userId: string): Promise<boolean> {
  try {
    const res: any = await monday.api(`query { boards(ids: [${boardId}]) { owners { id } } }`);
    const owners: any[] = res?.data?.boards?.[0]?.owners || [];
    return owners.some((o) => String(o.id) === String(userId));
  } catch {
    return false;
  }
}

/**
 * Synchronise automatiquement les accès Monday (espaces & tableaux) lors d'un toggle Oui/Non
 * sur un Hub précis — en protégeant STRICTEMENT les ressources partagées avec d'autres Hubs actifs,
 * les Admins et les Propriétaires de tableaux.
 */
export async function syncHubToggleToMonday(
  monday: any,
  params: {
    userName: string;
    email: string;
    toggledHub: HubKey;
    nextEnabled: boolean;
    updatedPermissions: UserHubPermissions;
    allowRemovals?: boolean;
  }
): Promise<AccessSyncSummary> {
  const summary: AccessSyncSummary = {
    userFound: false,
    addedBoards: [],
    removedBoards: [],
    addedWorkspaces: [],
    removedWorkspaces: [],
    protectedSharedCount: 0,
    skippedOwnerCount: 0,
    missingScopes: [],
    errors: [],
  };

  const users = await fetchMondayUsers(monday);
  const targetUser = findMondayUser(users, params.email, params.userName);
  if (!targetUser) {
    return summary;
  }
  summary.userFound = true;
  summary.mondayUserName = targetUser.name;

  const isTargetAdmin = isAdminUser(targetUser.name, targetUser.email);
  const hubRes = HUB_MONDAY_RESOURCES[params.toggledHub];
  const scopeSet = new Set<string>();

  if (params.nextEnabled) {
    // AJOUT : pré-contrôle propre (saute les espaces ouverts, les déjà abonnés, et explique les tableaux privés)
    await addWorkspacesAndBoardsSafely(monday, targetUser, hubRes.workspaces, hubRes.boards, summary, scopeSet);
  } else if (params.allowRemovals !== false && !isTargetAdmin) {
    // RETRAIT SÉCURISÉ : uniquement les tableaux/espaces qui ne sont requis par AUCUN autre Hub actif !
    const { boardMap: stillNeededBoards, wsMap: stillNeededWs } = collectDesiredResources(
      params.updatedPermissions,
      params.toggledHub
    );

    for (const b of hubRes.boards) {
      if (stillNeededBoards.has(b.id)) {
        summary.protectedSharedCount++;
        continue;
      }
      // Ne jamais retirer le propriétaire d'un tableau
      const owner = await isUserBoardOwner(monday, b.id, targetUser.id);
      if (owner) {
        summary.skippedOwnerCount++;
        continue;
      }
      try {
        const res: any = await monday.api(
          `mutation ($bId: ID!, $uids: [ID!]!) {
            delete_subscribers_from_board(board_id: $bId, user_ids: $uids) { id }
          }`,
          { variables: { bId: b.id, uids: [targetUser.id] } }
        );
        if (res?.errors?.length) {
          const msg = res.errors[0]?.message || 'Erreur retrait tableau';
          const sc = detectMissingScope(msg);
          if (sc) scopeSet.add('boards:write');
          else summary.errors.push(`${b.name} : ${msg}`);
        } else {
          summary.removedBoards.push(b.name);
        }
      } catch (err: any) {
        const msg = err?.message || String(err);
        if (msg.toLowerCase().includes('scope') || msg.toLowerCase().includes('unauthorized')) {
          scopeSet.add('boards:write');
        }
      }
    }

    for (const ws of hubRes.workspaces) {
      if (stillNeededWs.has(ws.id)) {
        summary.protectedSharedCount++;
        continue;
      }
      // On retire uniquement des espaces fermés (ex: Direction) pour ne jamais perturber les espaces ouverts
      if (!ws.isClosedOrPrivate) continue;
      try {
        const res: any = await monday.api(
          `mutation ($wsId: ID!, $uids: [ID!]!) {
            delete_users_from_workspace(workspace_id: $wsId, user_ids: $uids) { id }
          }`,
          { variables: { wsId: ws.id, uids: [targetUser.id] } }
        );
        if (res?.errors?.length) {
          const msg = res.errors[0]?.message || 'Erreur retrait espace';
          const sc = detectMissingScope(msg);
          if (sc) scopeSet.add('workspaces:write');
          else summary.errors.push(`${ws.name} : ${msg}`);
        } else {
          summary.removedWorkspaces.push(ws.name);
        }
      } catch (err: any) {
        const msg = err?.message || String(err);
        if (msg.toLowerCase().includes('scope') || msg.toLowerCase().includes('unauthorized')) {
          scopeSet.add('workspaces:write');
        }
      }
    }
  }

  summary.missingScopes = Array.from(scopeSet);
  return summary;
}

/**
 * Rattrapage complet en 1 clic pour un collaborateur : abonne à tous les tableaux & espaces
 * de ses Hubs cochés « Oui » (ajouts uniquement, 100 % non destructif).
 */
export async function syncAllAllowedHubsForUser(
  monday: any,
  params: { userName: string; email: string; permissions: UserHubPermissions }
): Promise<AccessSyncSummary> {
  const summary: AccessSyncSummary = {
    userFound: false,
    addedBoards: [],
    removedBoards: [],
    addedWorkspaces: [],
    removedWorkspaces: [],
    protectedSharedCount: 0,
    skippedOwnerCount: 0,
    missingScopes: [],
    errors: [],
  };

  const users = await fetchMondayUsers(monday);
  const targetUser = findMondayUser(users, params.email, params.userName);
  if (!targetUser) return summary;
  summary.userFound = true;
  summary.mondayUserName = targetUser.name;

  const { boardMap, wsMap } = collectDesiredResources(params.permissions);
  const scopeSet = new Set<string>();

  await addWorkspacesAndBoardsSafely(
    monday,
    targetUser,
    Array.from(wsMap.values()),
    Array.from(boardMap.values()),
    summary,
    scopeSet
  );

  summary.missingScopes = Array.from(scopeSet);
  return summary;
}
