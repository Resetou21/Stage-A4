import { callMondayApi, clearBoardCache } from '@api/mondayApi';

export const BOARD_AT_ID = '5088992112'; // SUIVI BENIN - AT - MP
export const BOARD_PA_QSE_ID = '5088996108'; // PA QSE
export const BOARD_PA_SUBITEMS_ID = '5090738288'; // Sous-éléments PA QSE
export const WORKSPACE_QHSE_ID = '5410194';

export const COL_AT_STATUT_ARRET = 'color_mm9xh5ks'; // En cours d'arrêt | Clôturé | Sans arrêt
export const COL_AT_DATE_FIN_ARRET = 'date_mm9xgaxj'; // Date de fin / reprise de l'arrêt

export interface PaQseSubitem {
  id: string;
  name: string;
  pilote: string;
  statut: string;
}

export interface AccidentItem {
  id: string;
  name: string; // Circonstances de l'AT
  groupId: string;
  groupTitle: string;
  numero: string;
  date: string | null; // YYYY-MM-DD
  heure: string;
  salarie: string;
  emploi: string;
  lieu: string;
  type: string; // ATAA, ATSA, PRESQU'AT, SOIN BENIN, ATJ
  lesions: string;
  siege: string;
  facteur: string;
  categorie: string;
  enqueteStatut: string;
  enqueteIndex: number | null;
  flashInfo: string;
  joursArret: number; // Effectif (calculé en direct si En cours d'arrêt, sinon figé)
  joursArretSaisi: number; // Valeur brute enregistrée sur Monday
  statutArret: string; // "En cours d'arrêt" | "Clôturé" | "Sans arrêt" | ""
  dateFinArret: string | null; // YYYY-MM-DD
  isArretEnCours: boolean;
  isArretCloture: boolean;
  isPurple: boolean;
}

export interface PaQseItem {
  id: string;
  name: string; // Description / Action
  groupId: string;
  groupTitle: string;
  isClosedGroup: boolean;
  priorite: string;
  pilote: string;
  chantier: string;
  origine: string;
  commentaires: string;
  domaine: string;
  date: string | null;
  statut: string;
  statutIndex: number | null;
  isFromAnimatrice: boolean;
  isVisiteAnimatrice: boolean;
  isPurpleStatus: boolean;
  isNewAnimatricePoint: boolean; // Nouveau point animatrice/terrain non encore pris en charge (ligne violette -> disparaît dès En cours / Fait / Bloqué)
  subitems: PaQseSubitem[];
}

export interface QhseDashboardData {
  accidents: AccidentItem[];
  paItems: PaQseItem[];
  daysSinceLastAT: number | null; // ATAA / ATSA / ATJ
  lastAT: AccidentItem | null;
  daysSinceLastEvent: number | null; // Tous types (y compris soin bénin / presqu'AT)
  lastEvent: AccidentItem | null;
  over30DaysAlerts: AccidentItem[]; // Nombre jours arrêt > 30
  arretsEnCours: AccidentItem[]; // Arrêts de travail actuellement en cours
  accidentAlerts: AccidentItem[]; // 1 alerte par accident actif/récent (en cours, >30j, enquête à faire ou <30j)
  enquetesAFaire: AccidentItem[];
  animatricesActions: PaQseItem[];
  visitesAnimatricesActions: PaQseItem[];
  newAnimatricesCount: number;
}

function parseNum(val: string | null | undefined): number {
  if (!val) return 0;
  const cleaned = String(val).replace(',', '.').replace(/[^\d.-]/g, '');
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function daysBetween(isoDate: string | null, endIsoDate?: string | null): number | null {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return null;
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  let target: Date;
  if (endIsoDate && /^\d{4}-\d{2}-\d{2}/.test(endIsoDate)) {
    const [ey, em, ed] = endIsoDate.slice(0, 10).split('-').map(Number);
    target = new Date(ey, em - 1, ed);
  } else {
    const now = new Date();
    target = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }
  const diff = Math.floor((target.getTime() - dt.getTime()) / (1000 * 60 * 60 * 24));
  return Math.max(0, diff);
}

const ANIMATRICES_PILOTES = ['natacha', 'ketty', 'emilie', 'émilie', 'animatrices', 'animatrice'];

export async function fetchQhseDashboard(forceRefresh = false): Promise<QhseDashboardData> {
  if (forceRefresh) {
    clearBoardCache(BOARD_AT_ID);
    clearBoardCache(BOARD_PA_QSE_ID);
  }

  const query = `
    query GetQhseHubData {
      at: boards(ids: [${BOARD_AT_ID}]) {
        items_page(limit: 200) {
          items {
            id
            name
            group { id title }
            column_values(ids: [
              "text_mkyn5gzz",
              "date_mkz5mxyk",
              "text_mkz52b6b",
              "text_mkynpadx",
              "dropdown_mkz5f34a",
              "text_mkyn8egg",
              "dropdown_mkz5jkcj",
              "text_mkz5vqfx",
              "dropdown_mkz5jx2e",
              "dropdown_mkyn7cpv",
              "dropdown_mkzb68z7",
              "status",
              "color_mkz51xg",
              "numeric_mkz5ce51",
              "${COL_AT_STATUT_ARRET}",
              "${COL_AT_DATE_FIN_ARRET}"
            ]) {
              id
              text
              ... on StatusValue { index label }
            }
          }
        }
      }
      pa: boards(ids: [${BOARD_PA_QSE_ID}]) {
        items_page(limit: 250) {
          items {
            id
            name
            group { id title }
            column_values(ids: [
              "color_mm2csmzz",
              "color_mkzt8mng",
              "board_relation_mkztfq14",
              "dropdown_mkyn5t4h",
              "text_mkynaqdr",
              "dropdown_mkzs37vj",
              "date_mkzz1svg",
              "status"
            ]) {
              id
              text
              ... on StatusValue { index label }
              ... on BoardRelationValue { display_value }
            }
            subitems {
              id
              name
              column_values(ids: ["dropdown_mm0xws5p", "status"]) {
                id
                text
                ... on StatusValue { label }
              }
            }
          }
        }
      }
    }
  `;

  const res: any = await callMondayApi(query);
  const payload = res?.data ?? res;
  const rawAt: any[] = payload?.at?.[0]?.items_page?.items || [];
  const rawPa: any[] = payload?.pa?.[0]?.items_page?.items || [];
  if (rawAt.length === 0 && rawPa.length === 0) {
    clearBoardCache(BOARD_AT_ID);
    clearBoardCache(BOARD_PA_QSE_ID);
    console.warn('[Hub-Fiona] Réponse Monday vide pour AT/PA :', res);
    if (res?.errors?.length) {
      throw new Error(res.errors.map((e: any) => e?.message || String(e)).join(' · '));
    }
  }

  const accidents: AccidentItem[] = rawAt.map((it) => {
    const cv: Record<string, any> = {};
    for (const c of it.column_values || []) cv[c.id] = c;
    const statusObj = cv['status'] || {};
    const enqueteIndex = typeof statusObj.index === 'number' ? statusObj.index : null;
    const enqueteStatut = (statusObj.label || statusObj.text || '').trim();
    const dateVal = (cv['date_mkz5mxyk']?.text || '').trim() || null;
    const statutArret = (cv[COL_AT_STATUT_ARRET]?.label || cv[COL_AT_STATUT_ARRET]?.text || '').trim();
    const dateFinArret = (cv[COL_AT_DATE_FIN_ARRET]?.text || '').trim() || null;
    const joursArretSaisi = parseNum(cv['numeric_mkz5ce51']?.text);
    const isArretEnCours = statutArret.toLowerCase().includes('cours');
    const isArretCloture = statutArret.toLowerCase().includes('clôt') || statutArret.toLowerCase().includes('clot');
    let joursArret = joursArretSaisi;
    if (isArretEnCours && dateVal) {
      joursArret = Math.max(1, daysBetween(dateVal) ?? joursArretSaisi);
    } else if (isArretCloture && joursArretSaisi === 0 && dateVal && dateFinArret) {
      joursArret = Math.max(1, daysBetween(dateVal, dateFinArret) ?? 0);
    }

    return {
      id: String(it.id),
      name: (it.name || '').trim(),
      groupId: it.group?.id || '',
      groupTitle: it.group?.title || '',
      numero: (cv['text_mkyn5gzz']?.text || '').trim(),
      date: dateVal,
      heure: (cv['text_mkz52b6b']?.text || '').trim(),
      salarie: (cv['text_mkynpadx']?.text || '').trim(),
      emploi: (cv['dropdown_mkz5f34a']?.text || '').trim(),
      lieu: (cv['text_mkyn8egg']?.text || '').trim(),
      type: (cv['dropdown_mkz5jkcj']?.text || '').trim(),
      lesions: (cv['text_mkz5vqfx']?.text || '').trim(),
      siege: (cv['dropdown_mkz5jx2e']?.text || '').trim(),
      facteur: (cv['dropdown_mkyn7cpv']?.text || '').trim(),
      categorie: (cv['dropdown_mkzb68z7']?.text || '').trim(),
      enqueteStatut,
      enqueteIndex,
      flashInfo: (cv['color_mkz51xg']?.label || cv['color_mkz51xg']?.text || '').trim(),
      joursArret,
      joursArretSaisi,
      statutArret,
      dateFinArret,
      isArretEnCours,
      isArretCloture,
      isPurple: enqueteIndex === 14,
    };
  });

  accidents.sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  const paItems: PaQseItem[] = rawPa.map((it) => {
    const cv: Record<string, any> = {};
    for (const c of it.column_values || []) cv[c.id] = c;
    const statusObj = cv['status'] || {};
    const statutIndex = typeof statusObj.index === 'number' ? statusObj.index : null;
    const statut = (statusObj.label || statusObj.text || '').trim();
    const pilote = (cv['color_mkzt8mng']?.label || cv['color_mkzt8mng']?.text || '').trim();
    const origine = (cv['dropdown_mkyn5t4h']?.text || '').trim();
    const commentaires = (cv['text_mkynaqdr']?.text || '').trim();
    const chantier = (cv['board_relation_mkztfq14']?.display_value || cv['board_relation_mkztfq14']?.text || '').trim();
    const isClosedGroup =
      it.group?.id === 'group_mm19sz3f' || (it.group?.title || '').toLowerCase().includes('clotur');
    const isVisiteAnimatrice = origine.toLowerCase().includes('animatrice');
    const isRemonteeTerrain = origine.toLowerCase().includes('remont');
    const isPurpleStatus = statutIndex === 14;
    const isPiloteAnimatrice = ANIMATRICES_PILOTES.some((p) => pilote.toLowerCase().includes(p));
    const isCommAnimatrice = ANIMATRICES_PILOTES.some((p) => commentaires.toLowerCase().includes(p));
    const statutLow = statut.toLowerCase();
    const isStatusHandled = statutLow === 'en cours' || statutLow === 'fait' || statutLow.includes('bloqu');
    const isFromAnimatrice = isVisiteAnimatrice || isRemonteeTerrain || isPurpleStatus || isPiloteAnimatrice || isCommAnimatrice;
    // Ligne violette = nouveau point ajouté par une animatrice (statut vide ou violet) tant que Fiona ne l'a pas passé en En cours / Fait / Bloqué
    const isNewAnimatricePoint = !isClosedGroup && !isStatusHandled && isFromAnimatrice;

    return {
      id: String(it.id),
      name: (it.name || '').trim(),
      groupId: it.group?.id || '',
      groupTitle: it.group?.title || '',
      isClosedGroup,
      priorite: (cv['color_mm2csmzz']?.label || cv['color_mm2csmzz']?.text || '').trim(),
      pilote,
      chantier,
      origine,
      commentaires,
      domaine: (cv['dropdown_mkzs37vj']?.text || '').trim(),
      date: (cv['date_mkzz1svg']?.text || '').trim() || null,
      statut,
      statutIndex,
      isVisiteAnimatrice,
      isPurpleStatus,
      isFromAnimatrice,
      isNewAnimatricePoint,
      subitems: (it.subitems || []).map((sub: any) => {
        const scv: Record<string, any> = {};
        for (const c of sub.column_values || []) scv[c.id] = c;
        return {
          id: String(sub.id),
          name: (sub.name || '').trim(),
          pilote: (scv['dropdown_mm0xws5p']?.text || '').trim(),
          statut: (scv['status']?.label || scv['status']?.text || '').trim(),
        };
      }),
    };
  });

  paItems.sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  // Dernier AT (ATAA, ATSA, ATJ) vs dernier événement tous types
  const realATs = accidents.filter((a) => {
    const t = a.type.toUpperCase();
    return t === 'ATAA' || t === 'ATSA' || t === 'ATJ';
  });
  const lastAT = realATs.find((a) => a.date) || null;
  const lastEvent = accidents.find((a) => a.date) || null;

  const over30DaysAlerts = accidents.filter((a) => a.joursArret > 30);
  const arretsEnCours = accidents.filter((a) => a.isArretEnCours);
  const enquetesAFaire = accidents.filter((a) => a.enqueteStatut.toLowerCase() === 'a faire');
  // 1 alerte dédiée par accident actif / récent (arrêt en cours, >30j, enquête à faire ou déclaré depuis <= 30 jours)
  const accidentAlerts = accidents.filter((a) => {
    if (a.isArretEnCours || a.joursArret > 30 || a.enqueteStatut.toLowerCase() === 'a faire') return true;
    const age = daysBetween(a.date);
    return age !== null && age <= 30;
  });
  const animatricesActions = paItems.filter((p) => p.isFromAnimatrice);
  const visitesAnimatricesActions = paItems.filter((p) => p.isNewAnimatricePoint || p.isVisiteAnimatrice || p.isPurpleStatus);
  const newAnimatricesCount = paItems.filter((p) => p.isNewAnimatricePoint).length;

  return {
    accidents,
    paItems,
    daysSinceLastAT: daysBetween(lastAT?.date || null),
    lastAT,
    daysSinceLastEvent: daysBetween(lastEvent?.date || null),
    lastEvent,
    over30DaysAlerts,
    arretsEnCours,
    accidentAlerts,
    enquetesAFaire,
    animatricesActions,
    visitesAnimatricesActions,
    newAnimatricesCount,
  };
}

export async function updatePaQseStatus(itemId: string, newLabel: string): Promise<void> {
  const colVals = JSON.stringify({ status: { label: newLabel } });
  const mutation = `
    mutation ($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
      change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $columnValues) {
        id
      }
    }
  `;
  const res: any = await callMondayApi(mutation, {
    variables: {
      boardId: BOARD_PA_QSE_ID,
      itemId,
      columnValues: colVals,
    },
  });
  if (res?.errors?.length) {
    throw new Error(res.errors[0]?.message || 'Impossible de mettre à jour le statut.');
  }
  clearBoardCache(BOARD_PA_QSE_ID);
}

export async function createPaQseSubitem(
  parentItemId: string,
  name: string,
  pilote?: string,
  statut = 'En attente'
): Promise<PaQseSubitem> {
  const colObj: Record<string, any> = {};
  if (pilote?.trim()) colObj['dropdown_mm0xws5p'] = { labels: [pilote.trim()] };
  if (statut?.trim()) colObj['status'] = { label: statut.trim() };

  const mutation = `
    mutation ($parentId: ID!, $itemName: String!, $columnValues: JSON!) {
      create_subitem(parent_item_id: $parentId, item_name: $itemName, column_values: $columnValues, create_labels_if_missing: true) {
        id
        name
      }
    }
  `;
  const res: any = await callMondayApi(mutation, {
    variables: {
      parentId: parentItemId,
      itemName: name.trim(),
      columnValues: JSON.stringify(colObj),
    },
  });
  const payload = res?.data ?? res;
  const created = payload?.create_subitem;
  if (!created?.id) {
    throw new Error(res?.errors?.[0]?.message || 'Impossible de créer le sous-élément (vérifiez vos permissions sur PA QSE).');
  }
  clearBoardCache(BOARD_PA_QSE_ID);
  return {
    id: String(created.id),
    name: name.trim(),
    pilote: pilote?.trim() || '',
    statut: statut?.trim() || '',
  };
}

export async function updatePaQseSubitemStatus(subitemId: string, newLabel: string): Promise<void> {
  const colVals = JSON.stringify({ status: { label: newLabel } });
  const mutation = `
    mutation ($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
      change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $columnValues) {
        id
      }
    }
  `;
  const res: any = await callMondayApi(mutation, {
    variables: {
      boardId: BOARD_PA_SUBITEMS_ID,
      itemId: subitemId,
      columnValues: colVals,
    },
  });
  if (res?.errors?.length) {
    throw new Error(res.errors[0]?.message || 'Impossible de mettre à jour le statut du sous-élément.');
  }
  clearBoardCache(BOARD_PA_QSE_ID);
}

export async function updatePaQseItem(
  itemId: string,
  updates: {
    name: string;
    pilote?: string;
    priorite?: string;
    domaine?: string;
    commentaires?: string;
  }
): Promise<void> {
  const colObj: Record<string, any> = {
    name: updates.name.trim(),
    text_mkynaqdr: (updates.commentaires || '').trim(),
  };
  if (updates.pilote !== undefined) {
    colObj['color_mkzt8mng'] = updates.pilote.trim() ? { label: updates.pilote.trim() } : {};
  }
  if (updates.priorite !== undefined) {
    colObj['color_mm2csmzz'] = updates.priorite.trim() ? { label: updates.priorite.trim() } : {};
  }
  if (updates.domaine !== undefined) {
    colObj['dropdown_mkzs37vj'] = updates.domaine.trim() ? { labels: [updates.domaine.trim()] } : { labels: [] };
  }

  const mutation = `
    mutation ($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
      change_multiple_column_values(
        board_id: $boardId,
        item_id: $itemId,
        column_values: $columnValues,
        create_labels_if_missing: true
      ) {
        id
      }
    }
  `;
  const res: any = await callMondayApi(mutation, {
    variables: {
      boardId: BOARD_PA_QSE_ID,
      itemId,
      columnValues: JSON.stringify(colObj),
    },
  });
  if (res?.errors?.length) {
    throw new Error(res.errors[0]?.message || 'Impossible de modifier cette action (vérifiez vos permissions sur PA QSE).');
  }
  clearBoardCache(BOARD_PA_QSE_ID);
}

export async function archivePaQseItem(itemId: string): Promise<void> {
  const mutation = `
    mutation ($itemId: ID!) {
      archive_item(item_id: $itemId) {
        id
      }
    }
  `;
  const res: any = await callMondayApi(mutation, { variables: { itemId } });
  if (res?.errors?.length) {
    throw new Error(res.errors[0]?.message || 'Impossible d’archiver cet élément (vérifiez vos permissions sur PA QSE).');
  }
  clearBoardCache(BOARD_PA_QSE_ID);
}

export async function updatePaQseSubitem(
  subitemId: string,
  updates: { name: string; pilote?: string }
): Promise<void> {
  const colObj: Record<string, any> = {
    name: updates.name.trim(),
  };
  if (updates.pilote !== undefined) {
    colObj['dropdown_mm0xws5p'] = updates.pilote.trim() ? { labels: [updates.pilote.trim()] } : { labels: [] };
  }
  const mutation = `
    mutation ($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
      change_multiple_column_values(
        board_id: $boardId,
        item_id: $itemId,
        column_values: $columnValues,
        create_labels_if_missing: true
      ) {
        id
      }
    }
  `;
  const res: any = await callMondayApi(mutation, {
    variables: {
      boardId: BOARD_PA_SUBITEMS_ID,
      itemId: subitemId,
      columnValues: JSON.stringify(colObj),
    },
  });
  if (res?.errors?.length) {
    throw new Error(res.errors[0]?.message || 'Impossible de modifier le sous-élément (vérifiez vos permissions).');
  }
  clearBoardCache(BOARD_PA_QSE_ID);
}

export const BOARD_ANNIVERSAIRES_ID = '5108873404'; // 🎂 Anniversaires Salariés (121 salariés propres)
export const BOARD_SALARIES_ID = '5108574616'; // 👥 Liste des Salariés (fallback)
export const BOARD_CHANTIERS_REF_ID = '1976599627'; // Tableau complet chantier

export interface QhseFormOptions {
  salaries: string[];
  chantiers: Array<{ id: string; name: string }>;
  emploiLabels: string[];
  siegeLabels: string[];
  facteurLabels: string[];
  categorieLabels: string[];
  domaineLabels: string[];
  origineLabels: string[];
  piloteLabels: string[];
}

function parseDropdownLabelsFromSettings(settingsStr?: string): string[] {
  if (!settingsStr) return [];
  try {
    const parsed = JSON.parse(settingsStr);
    const deactivated = new Set<number>(Array.isArray(parsed?.deactivated_labels) ? parsed.deactivated_labels : []);
    if (Array.isArray(parsed?.labels)) {
      return parsed.labels
        .filter((l: any) => l && typeof l.name === 'string' && l.name.trim() && !deactivated.has(l.id))
        .map((l: any) => l.name.trim());
    }
    if (parsed?.labels && typeof parsed.labels === 'object') {
      return Object.entries(parsed.labels)
        .filter(([k, v]) => typeof v === 'string' && v.trim() && !deactivated.has(Number(k)))
        .map(([, v]) => String(v).trim());
    }
  } catch {
    // ignore
  }
  return [];
}

export async function fetchQhseFormOptions(): Promise<QhseFormOptions> {
  const q = `
    query GetQhseFormOptions {
      anniv: boards(ids: [${BOARD_ANNIVERSAIRES_ID}]) {
        items_page(limit: 400) {
          items { id name }
        }
      }
      ch: boards(ids: [${BOARD_CHANTIERS_REF_ID}]) {
        items_page(limit: 400) {
          items { id name group { id } }
        }
      }
      atCols: boards(ids: [${BOARD_AT_ID}]) {
        columns(ids: ["dropdown_mkz5f34a", "dropdown_mkz5jx2e", "dropdown_mkyn7cpv", "dropdown_mkzb68z7"]) {
          id
          settings_str
        }
      }
      paCols: boards(ids: [${BOARD_PA_QSE_ID}]) {
        columns(ids: ["dropdown_mkzs37vj", "dropdown_mkyn5t4h", "color_mkzt8mng"]) {
          id
          settings_str
        }
      }
    }
  `;
  const res: any = await callMondayApi(q);
  const payload = res?.data ?? res;
  const rawAnniv: any[] = payload?.anniv?.[0]?.items_page?.items || [];
  const rawCh: any[] = payload?.ch?.[0]?.items_page?.items || [];
  const atCols: Array<{ id: string; settings_str?: string }> = payload?.atCols?.[0]?.columns || [];
  const paCols: Array<{ id: string; settings_str?: string }> = payload?.paCols?.[0]?.columns || [];

  const getLabels = (list: Array<{ id: string; settings_str?: string }>, colId: string) =>
    parseDropdownLabelsFromSettings(list.find((c) => c.id === colId)?.settings_str);

  const salaries = Array.from(
    new Set(rawAnniv.map((s) => (s.name || '').trim()).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b, 'fr'));

  const chantiers = rawCh
    .filter((c) => c.group?.id === 'topics' && (c.name || '').trim())
    .map((c) => ({ id: String(c.id), name: (c.name || '').trim() }))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));

  return {
    salaries,
    chantiers,
    emploiLabels: getLabels(atCols, 'dropdown_mkz5f34a'),
    siegeLabels: getLabels(atCols, 'dropdown_mkz5jx2e'),
    facteurLabels: getLabels(atCols, 'dropdown_mkyn7cpv'),
    categorieLabels: getLabels(atCols, 'dropdown_mkzb68z7'),
    domaineLabels: getLabels(paCols, 'dropdown_mkzs37vj'),
    origineLabels: getLabels(paCols, 'dropdown_mkyn5t4h'),
    piloteLabels: getLabels(paCols, 'color_mkzt8mng'),
  };
}

export async function createAccidentItem(params: {
  circonstances: string;
  numero: string;
  date: string;
  heure: string;
  salarie: string;
  emploi: string;
  lieu: string;
  type: string;
  lesions: string;
  siege: string;
  facteur: string;
  categorie: string;
  joursArret: number;
  statutArret?: "En cours d'arrêt" | 'Clôturé' | 'Sans arrêt';
  dateFinArret?: string;
  enqueteStatut: string;
}): Promise<string> {
  const statutArret = params.statutArret || (params.type === 'ATAA' ? "En cours d'arrêt" : 'Sans arrêt');
  let finalJours = params.joursArret;
  if (statutArret === "En cours d'arrêt" && params.date) {
    finalJours = Math.max(1, daysBetween(params.date) ?? params.joursArret);
  } else if (statutArret === 'Clôturé' && params.date && params.dateFinArret && !finalJours) {
    finalJours = Math.max(1, daysBetween(params.date, params.dateFinArret) ?? 0);
  } else if (statutArret === 'Sans arrêt') {
    finalJours = 0;
  }

  const cv: Record<string, any> = {
    text_mkyn5gzz: params.numero,
    date_mkz5mxyk: { date: params.date },
    text_mkz52b6b: params.heure,
    text_mkynpadx: params.salarie,
    text_mkyn8egg: params.lieu,
    text_mkz5vqfx: params.lesions,
    status: { label: params.enqueteStatut || 'A faire' },
    [COL_AT_STATUT_ARRET]: { label: statutArret },
  };
  if (params.emploi) cv.dropdown_mkz5f34a = { labels: [params.emploi] };
  if (params.type) cv.dropdown_mkz5jkcj = { labels: [params.type] };
  if (params.siege) cv.dropdown_mkz5jx2e = { labels: [params.siege] };
  if (params.facteur) cv.dropdown_mkyn7cpv = { labels: [params.facteur] };
  if (params.categorie) cv.dropdown_mkzb68z7 = { labels: [params.categorie] };
  if (finalJours > 0) cv.numeric_mkz5ce51 = String(finalJours);
  if (statutArret === 'Clôturé' && params.dateFinArret) {
    cv[COL_AT_DATE_FIN_ARRET] = { date: params.dateFinArret };
  }

  const mut = `
    mutation ($boardId: ID!, $name: String!, $cv: JSON!) {
      create_item(board_id: $boardId, item_name: $name, column_values: $cv, create_labels_if_missing: true) { id }
    }
  `;
  const res: any = await callMondayApi(mut, {
    variables: {
      boardId: BOARD_AT_ID,
      name: params.circonstances.trim(),
      cv: JSON.stringify(cv),
    },
  });
  const payload = res?.data ?? res;
  const newId = payload?.create_item?.id ? String(payload.create_item.id) : '';
  if (!newId) throw new Error(res?.errors?.[0]?.message || 'Impossible de créer la déclaration AT/MP.');
  clearBoardCache(BOARD_AT_ID);
  return newId;
}

export async function updateAccidentItem(
  itemId: string,
  params: {
    circonstances: string;
    numero: string;
    date: string;
    heure: string;
    salarie: string;
    emploi: string;
    lieu: string;
    type: string;
    lesions: string;
    siege: string;
    facteur: string;
    categorie: string;
    joursArret: number;
    statutArret: "En cours d'arrêt" | 'Clôturé' | 'Sans arrêt';
    dateFinArret?: string;
    enqueteStatut: string;
  }
): Promise<void> {
  let finalJours = params.joursArret;
  if (params.statutArret === "En cours d'arrêt" && params.date) {
    finalJours = Math.max(1, daysBetween(params.date) ?? params.joursArret);
  } else if (params.statutArret === 'Clôturé' && params.date && params.dateFinArret && !finalJours) {
    finalJours = Math.max(1, daysBetween(params.date, params.dateFinArret) ?? 0);
  } else if (params.statutArret === 'Sans arrêt') {
    finalJours = 0;
  }

  const cv: Record<string, any> = {
    name: params.circonstances.trim(),
    text_mkyn5gzz: params.numero.trim(),
    date_mkz5mxyk: params.date ? { date: params.date } : {},
    text_mkz52b6b: params.heure.trim(),
    text_mkynpadx: params.salarie.trim(),
    text_mkyn8egg: params.lieu.trim(),
    text_mkz5vqfx: params.lesions.trim(),
    status: params.enqueteStatut ? { label: params.enqueteStatut } : {},
    [COL_AT_STATUT_ARRET]: { label: params.statutArret },
    numeric_mkz5ce51: String(finalJours),
    [COL_AT_DATE_FIN_ARRET]: params.statutArret === 'Clôturé' && params.dateFinArret ? { date: params.dateFinArret } : {},
    dropdown_mkz5f34a: params.emploi.trim() ? { labels: [params.emploi.trim()] } : { labels: [] },
    dropdown_mkz5jkcj: params.type.trim() ? { labels: [params.type.trim()] } : { labels: [] },
    dropdown_mkz5jx2e: params.siege.trim() ? { labels: [params.siege.trim()] } : { labels: [] },
    dropdown_mkyn7cpv: params.facteur.trim() ? { labels: [params.facteur.trim()] } : { labels: [] },
    dropdown_mkzb68z7: params.categorie.trim() ? { labels: [params.categorie.trim()] } : { labels: [] },
  };

  const mut = `
    mutation ($boardId: ID!, $itemId: ID!, $cv: JSON!) {
      change_multiple_column_values(
        board_id: $boardId,
        item_id: $itemId,
        column_values: $cv,
        create_labels_if_missing: true
      ) { id }
    }
  `;
  const res: any = await callMondayApi(mut, {
    variables: {
      boardId: BOARD_AT_ID,
      itemId,
      cv: JSON.stringify(cv),
    },
  });
  if (res?.errors?.length) {
    throw new Error(res.errors[0]?.message || 'Impossible de modifier cet accident (vérifiez vos permissions).');
  }
  clearBoardCache(BOARD_AT_ID);
}

export async function updateAccidentArret(params: {
  itemId: string;
  statutArret: "En cours d'arrêt" | 'Clôturé' | 'Sans arrêt';
  dateAccident: string | null;
  dateFinArret?: string | null;
  joursArretOverride?: number;
}): Promise<{ joursArret: number; dateFinArret: string | null }> {
  const today = new Date().toISOString().slice(0, 10);
  const dateFin =
    params.statutArret === 'Clôturé' ? (params.dateFinArret || today) : null;
  let jours = params.joursArretOverride ?? 0;
  if (params.statutArret === 'Sans arrêt') {
    jours = 0;
  } else if (params.statutArret === "En cours d'arrêt" && params.dateAccident) {
    jours = Math.max(1, daysBetween(params.dateAccident) ?? jours);
  } else if (params.statutArret === 'Clôturé' && params.joursArretOverride === undefined && params.dateAccident && dateFin) {
    jours = Math.max(1, daysBetween(params.dateAccident, dateFin) ?? 0);
  }

  const cv: Record<string, any> = {
    [COL_AT_STATUT_ARRET]: { label: params.statutArret },
    numeric_mkz5ce51: String(jours),
    [COL_AT_DATE_FIN_ARRET]: dateFin ? { date: dateFin } : {},
  };

  const mut = `
    mutation ($boardId: ID!, $itemId: ID!, $cv: JSON!) {
      change_multiple_column_values(
        board_id: $boardId,
        item_id: $itemId,
        column_values: $cv,
        create_labels_if_missing: true
      ) { id }
    }
  `;
  const res: any = await callMondayApi(mut, {
    variables: {
      boardId: BOARD_AT_ID,
      itemId: params.itemId,
      cv: JSON.stringify(cv),
    },
  });
  if (res?.errors?.length) {
    throw new Error(res.errors[0]?.message || "Impossible de mettre à jour le suivi d'arrêt.");
  }
  clearBoardCache(BOARD_AT_ID);
  return { joursArret: jours, dateFinArret: dateFin };
}

export async function createPaQseItem(params: {
  description: string;
  domaine: string;
  origine: string;
  priorite: string;
  pilote: string;
  chantierId?: string;
  date: string;
  commentaires: string;
}): Promise<string> {
  const cv: Record<string, any> = {
    status: { label: 'En cours' },
    date_mkzz1svg: { date: params.date },
  };
  if (params.domaine) cv.dropdown_mkzs37vj = { labels: [params.domaine] };
  if (params.origine) cv.dropdown_mkyn5t4h = { labels: [params.origine] };
  if (params.priorite) cv.color_mm2csmzz = { label: params.priorite };
  if (params.pilote) cv.color_mkzt8mng = { label: params.pilote };
  if (params.commentaires) cv.text_mkynaqdr = params.commentaires;
  if (params.chantierId && /^\d+$/.test(params.chantierId)) {
    cv.board_relation_mkztfq14 = { item_ids: [Number(params.chantierId)] };
  }

  const mut = `
    mutation ($boardId: ID!, $name: String!, $cv: JSON!) {
      create_item(board_id: $boardId, group_id: "topics", item_name: $name, column_values: $cv, create_labels_if_missing: true) { id }
    }
  `;
  const res: any = await callMondayApi(mut, {
    variables: {
      boardId: BOARD_PA_QSE_ID,
      name: params.description.trim(),
      cv: JSON.stringify(cv),
    },
  });
  const payload = res?.data ?? res;
  const newId = payload?.create_item?.id ? String(payload.create_item.id) : '';
  if (!newId) throw new Error(res?.errors?.[0]?.message || "Impossible de créer l'action PA QSE.");
  clearBoardCache(BOARD_PA_QSE_ID);
  return newId;
}
