import { callMondayApi, clearBoardCache } from '@api/mondayApi';

export const BOARD_TROUSSES_ID = '5109024255'; // 🩹 Gestion des trousses de secours
export const BOARD_TROUSSES_LOG_ID = '5109024266'; // 📋 Actions & Contrôles Trousses
export const BOARD_VEHICULES_PARC_ID = '5092005027'; // ❎Suivi du parc véhicules
export const BOARD_SALARIES_ANNIV_ID = '5108873404'; // 🎂 Anniversaires Salariés
export const BOARD_SALARIES_RH_ID = '5108574616'; // 👥 Liste des Salariés

export interface TrousseControleLog {
  id: string;
  date: string | null;
  affecte: string;
  contenuComplet: string;
  peremptionConforme: string;
  bonEtat: string;
  idLisible: string;
  commentaire: string;
}

export interface TrousseAssignmentOptions {
  vehicules: Array<{ value: string; label: string; subtitle?: string }>;
  salaries: Array<{ value: string; label: string }>;
}

let cachedAssignOpts: { ts: number; data: TrousseAssignmentOptions } | null = null;

export async function fetchTrousseAssignmentOptions(): Promise<TrousseAssignmentOptions> {
  if (cachedAssignOpts && Date.now() - cachedAssignOpts.ts < 5 * 60 * 1000) {
    return cachedAssignOpts.data;
  }
  const q = `
    query GetTrousseAssignOptions {
      veh: boards(ids: [${BOARD_VEHICULES_PARC_ID}]) {
        items_page(limit: 250) {
          items {
            id
            name
            group { id title }
            column_values(ids: ["text_mm839fsd", "color_mm0p87t0", "text_mm0p386j", "text_mm5jnv99"]) {
              id
              text
              ... on StatusValue { label }
            }
          }
        }
      }
      sal: boards(ids: [${BOARD_SALARIES_ANNIV_ID}]) {
        items_page(limit: 400) {
          items { id name }
        }
      }
      salRh: boards(ids: [${BOARD_SALARIES_RH_ID}]) {
        items_page(limit: 400) {
          items { id name }
        }
      }
    }
  `;
  try {
    const res: any = await callMondayApi(q);
    const payload = res?.data ?? res;
    const rawVeh: any[] = payload?.veh?.[0]?.items_page?.items || [];
    const rawSalAnniv: any[] = payload?.sal?.[0]?.items_page?.items || [];
    const rawSalRh: any[] = payload?.salRh?.[0]?.items_page?.items || [];

    const vehicules: Array<{ value: string; label: string; subtitle?: string }> = [];
    const seenVeh = new Set<string>();
    for (const it of rawVeh) {
      const grpTitle = String(it.group?.title || '').toLowerCase();
      if (grpTitle.includes('restitu') || grpTitle.includes('vendu') || grpTitle.includes('sorti')) continue;
      const cv: Record<string, any> = {};
      for (const c of it.column_values || []) cv[c.id] = c;
      const plaque = (cv['text_mm839fsd']?.text || it.name || '').trim();
      if (!plaque || seenVeh.has(plaque.toUpperCase())) continue;
      seenVeh.add(plaque.toUpperCase());
      const marque = (cv['color_mm0p87t0']?.label || cv['color_mm0p87t0']?.text || '').trim();
      const modele = (cv['text_mm0p386j']?.text || '').trim();
      const titulaire = (cv['text_mm5jnv99']?.text || '').trim();
      const extra = [marque, modele].filter(Boolean).join(' ');
      const label = extra ? `${plaque} — ${extra}${titulaire ? ` (${titulaire})` : ''}` : plaque;
      vehicules.push({ value: extra ? `${plaque} — ${extra}` : plaque, label, subtitle: titulaire || undefined });
    }
    vehicules.sort((a, b) => a.label.localeCompare(b.label, 'fr'));

    const rawSal = rawSalAnniv.length > 0 ? rawSalAnniv : rawSalRh;
    const salNames = Array.from(
      new Set(rawSal.map((s) => String(s.name || '').trim()).filter((n) => n.length > 1))
    ).sort((a, b) => a.localeCompare(b, 'fr'));

    const data: TrousseAssignmentOptions = {
      vehicules,
      salaries: salNames.map((n) => ({ value: n, label: n })),
    };
    cachedAssignOpts = { ts: Date.now(), data };
    return data;
  } catch {
    return { vehicules: [], salaries: [] };
  }
}

export async function fetchLastControleForTrousse(numero: string): Promise<TrousseControleLog | null> {
  const cleanNum = numero.trim().toUpperCase();
  if (!cleanNum) return null;
  const q = `
    query GetTroussesLogs {
      boards(ids: [${BOARD_TROUSSES_LOG_ID}]) {
        items_page(limit: 200) {
          items {
            id
            name
            column_values(ids: [
              "${LOG_COLS.numero}",
              "${LOG_COLS.typeAction}",
              "${LOG_COLS.affecte}",
              "${LOG_COLS.date}",
              "${LOG_COLS.contenuComplet}",
              "${LOG_COLS.peremptionConforme}",
              "${LOG_COLS.bonEtat}",
              "${LOG_COLS.idLisible}",
              "${LOG_COLS.commentaire}"
            ]) {
              id
              text
              ... on StatusValue { label }
            }
          }
        }
      }
    }
  `;
  try {
    const res: any = await callMondayApi(q);
    const payload = res?.data ?? res;
    const raw: any[] = payload?.boards?.[0]?.items_page?.items || [];
    const matching = raw
      .map((it) => {
        const cv: Record<string, any> = {};
        for (const c of it.column_values || []) cv[c.id] = c;
        const num = (cv[LOG_COLS.numero]?.text || '').trim().toUpperCase();
        const typeAction = (cv[LOG_COLS.typeAction]?.label || cv[LOG_COLS.typeAction]?.text || '').trim().toLowerCase();
        return {
          id: String(it.id),
          num,
          typeAction,
          date: (cv[LOG_COLS.date]?.text || '').trim() || null,
          affecte: (cv[LOG_COLS.affecte]?.text || '').trim(),
          contenuComplet: (cv[LOG_COLS.contenuComplet]?.label || cv[LOG_COLS.contenuComplet]?.text || '').trim(),
          peremptionConforme: (cv[LOG_COLS.peremptionConforme]?.label || cv[LOG_COLS.peremptionConforme]?.text || '').trim(),
          bonEtat: (cv[LOG_COLS.bonEtat]?.label || cv[LOG_COLS.bonEtat]?.text || '').trim(),
          idLisible: (cv[LOG_COLS.idLisible]?.label || cv[LOG_COLS.idLisible]?.text || '').trim(),
          commentaire: (cv[LOG_COLS.commentaire]?.text || '').trim(),
        };
      })
      .filter((r) => r.num === cleanNum && r.typeAction.includes('contr'))
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

    return matching[0] || null;
  } catch {
    return null;
  }
}

export const TROUSSES_COLS = {
  type: 'color_mm9mvw87',
  statut: 'color_mm9mznr5',
  affecte: 'text_mm9mcf75',
  responsable: 'color_mm9m3sgq',
  dateAttribution: 'date_mm9mkvaw',
  dernierControle: 'date_mm9m8zjv',
  prochainControle: 'date_mm9me02n',
  derniereUtilisation: 'date_mm9m10cd',
  complete: 'color_mm9mwye4',
  commentaire: 'long_text_mm9mbzxg',
  qrCode: 'link_mm9m1c14',
} as const;

export const LOG_COLS = {
  numero: 'text_mm9mz04y',
  typeAction: 'color_mm9mxhr1',
  affecte: 'text_mm9mjcw',
  date: 'date_mm9mv26q',
  contenuComplet: 'color_mm9mn2t0',
  peremptionConforme: 'color_mm9m2xz',
  bonEtat: 'color_mm9mdptg',
  idLisible: 'color_mm9mmhb5',
  etatRestitution: 'color_mm9m2c4x',
  commentaire: 'long_text_mm9m3wwt',
} as const;

export interface TrousseItem {
  id: string;
  numero: string; // TS-0001
  type: string;
  statut: string;
  affecte: string;
  responsable: string;
  dateAttribution: string | null;
  dernierControle: string | null;
  prochainControle: string | null;
  derniereUtilisation: string | null;
  complete: string; // Complète | Incomplète
  commentaire: string;
  qrUrl: string;
  needsControlSoon: boolean; // prochain contrôle <= 30j ou dépassé
  needsRestock: boolean; // Incomplète ou À réapprovisionner
}

function addOneYear(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const dt = new Date(y + 1, m - 1, d);
  return dt.toISOString().slice(0, 10);
}

function isWithin30DaysOrPast(iso: string | null): boolean {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return false;
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const target = new Date(y, m - 1, d).getTime();
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const diffDays = Math.floor((target - today) / (1000 * 60 * 60 * 24));
  return diffDays <= 30;
}

export const TROUSSE_PUBLIC_BASE_URL =
  'https://d9981-service-29717078-ec134457.eu.monday.app/trousse';

export function buildTrousseQrTargetUrl(numero: string, _itemId?: string): string {
  return `${TROUSSE_PUBLIC_BASE_URL}?n=${encodeURIComponent(numero.trim().toUpperCase())}`;
}

export async function fetchTrousses(forceRefresh = false): Promise<TrousseItem[]> {
  if (forceRefresh) clearBoardCache(BOARD_TROUSSES_ID);

  const q = `
    query GetTrousses {
      boards(ids: [${BOARD_TROUSSES_ID}]) {
        items_page(limit: 300) {
          items {
            id
            name
            column_values(ids: [
              "${TROUSSES_COLS.type}",
              "${TROUSSES_COLS.statut}",
              "${TROUSSES_COLS.affecte}",
              "${TROUSSES_COLS.responsable}",
              "${TROUSSES_COLS.dateAttribution}",
              "${TROUSSES_COLS.dernierControle}",
              "${TROUSSES_COLS.prochainControle}",
              "${TROUSSES_COLS.derniereUtilisation}",
              "${TROUSSES_COLS.complete}",
              "${TROUSSES_COLS.commentaire}",
              "${TROUSSES_COLS.qrCode}"
            ]) {
              id
              text
              ... on StatusValue { label }
              ... on LinkValue { url }
            }
          }
        }
      }
    }
  `;

  const res: any = await callMondayApi(q);
  const payload = res?.data ?? res;
  const raw: any[] = payload?.boards?.[0]?.items_page?.items || [];

  const items: TrousseItem[] = raw.map((it) => {
    const cv: Record<string, any> = {};
    for (const c of it.column_values || []) cv[c.id] = c;
    const numero = (it.name || '').trim();
    const statut = (cv[TROUSSES_COLS.statut]?.label || cv[TROUSSES_COLS.statut]?.text || '').trim();
    const complete = (cv[TROUSSES_COLS.complete]?.label || cv[TROUSSES_COLS.complete]?.text || '').trim();
    const prochainControle = (cv[TROUSSES_COLS.prochainControle]?.text || '').trim() || null;
    const qrUrl = buildTrousseQrTargetUrl(numero, String(it.id));

    return {
      id: String(it.id),
      numero,
      type: (cv[TROUSSES_COLS.type]?.label || cv[TROUSSES_COLS.type]?.text || '').trim(),
      statut,
      affecte: (cv[TROUSSES_COLS.affecte]?.text || '').trim(),
      responsable: (cv[TROUSSES_COLS.responsable]?.label || cv[TROUSSES_COLS.responsable]?.text || '').trim(),
      dateAttribution: (cv[TROUSSES_COLS.dateAttribution]?.text || '').trim() || null,
      dernierControle: (cv[TROUSSES_COLS.dernierControle]?.text || '').trim() || null,
      prochainControle,
      derniereUtilisation: (cv[TROUSSES_COLS.derniereUtilisation]?.text || '').trim() || null,
      complete,
      commentaire: (cv[TROUSSES_COLS.commentaire]?.text || '').trim(),
      qrUrl,
      needsControlSoon:
        statut.toLowerCase().includes('contrôl') ||
        (statut.toLowerCase().includes('attribu') && isWithin30DaysOrPast(prochainControle)),
      needsRestock:
        complete.toLowerCase().includes('incompl') || statut.toLowerCase().includes('réappro'),
    };
  });

  items.sort((a, b) => a.numero.localeCompare(b.numero, 'fr', { numeric: true }));
  return items;
}

export async function createTrousse(params: {
  numero: string;
  type: string;
  responsable?: string;
}): Promise<string> {
  const today = new Date().toISOString().slice(0, 10);
  const colVals = JSON.stringify({
    [TROUSSES_COLS.type]: { label: params.type },
    [TROUSSES_COLS.statut]: { label: 'Stock' },
    ...(params.responsable ? { [TROUSSES_COLS.responsable]: { label: params.responsable } } : {}),
    [TROUSSES_COLS.complete]: { label: 'Complète' },
    [TROUSSES_COLS.dernierControle]: { date: today },
    [TROUSSES_COLS.prochainControle]: { date: addOneYear(today) },
    [TROUSSES_COLS.qrCode]: { url: buildTrousseQrTargetUrl(params.numero), text: `QR ${params.numero}` },
  });

  const mut = `
    mutation ($boardId: ID!, $name: String!, $cv: JSON!) {
      create_item(board_id: $boardId, item_name: $name, column_values: $cv) { id }
    }
  `;
  const res: any = await callMondayApi(mut, {
    variables: { boardId: BOARD_TROUSSES_ID, name: params.numero, cv: colVals },
  });
  const payload = res?.data ?? res;
  const newId = payload?.create_item?.id ? String(payload.create_item.id) : '';
  if (!newId) throw new Error(res?.errors?.[0]?.message || 'Impossible de créer la trousse.');
  clearBoardCache(BOARD_TROUSSES_ID);
  return newId;
}

async function logTrousseAction(params: {
  numero: string;
  typeAction: string;
  affecte?: string;
  date: string;
  checklist?: { complet: boolean; peremption: boolean; bonEtat: boolean; lisible: boolean };
  etatRestitution?: string;
  commentaire?: string;
}) {
  const cv: Record<string, any> = {
    [LOG_COLS.numero]: params.numero,
    [LOG_COLS.typeAction]: { label: params.typeAction },
    [LOG_COLS.date]: { date: params.date },
  };
  if (params.affecte) cv[LOG_COLS.affecte] = params.affecte;
  if (params.checklist) {
    cv[LOG_COLS.contenuComplet] = { label: params.checklist.complet ? 'Oui' : 'Non' };
    cv[LOG_COLS.peremptionConforme] = { label: params.checklist.peremption ? 'Oui' : 'Non' };
    cv[LOG_COLS.bonEtat] = { label: params.checklist.bonEtat ? 'Oui' : 'Non' };
    cv[LOG_COLS.idLisible] = { label: params.checklist.lisible ? 'Oui' : 'Non' };
  }
  if (params.etatRestitution) cv[LOG_COLS.etatRestitution] = { label: params.etatRestitution };
  if (params.commentaire) cv[LOG_COLS.commentaire] = { text: params.commentaire };

  const mut = `
    mutation ($boardId: ID!, $name: String!, $cv: JSON!) {
      create_item(board_id: $boardId, item_name: $name, column_values: $cv) { id }
    }
  `;
  await callMondayApi(mut, {
    variables: {
      boardId: BOARD_TROUSSES_LOG_ID,
      name: `${params.numero} — ${params.typeAction}`,
      cv: JSON.stringify(cv),
    },
  });
}

async function updateTrousseCols(itemId: string, cols: Record<string, any>) {
  const mut = `
    mutation ($boardId: ID!, $itemId: ID!, $cv: JSON!) {
      change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $cv) { id }
    }
  `;
  const res: any = await callMondayApi(mut, {
    variables: { boardId: BOARD_TROUSSES_ID, itemId, cv: JSON.stringify(cols) },
  });
  if (res?.errors?.length) throw new Error(res.errors[0]?.message || 'Erreur mise à jour trousse.');
  clearBoardCache(BOARD_TROUSSES_ID);
}

const FIONA_USER_ID = 96732481;

async function createTrousseSubitem(params: {
  parentItemId: string;
  name: string;
  date: string;
  statusLabel: 'En cours' | 'Fait' | 'Bloqué';
  assignFiona: boolean;
}) {
  const cols: Record<string, any> = {
    status: { label: params.statusLabel },
    date0: { date: params.date },
    ...(params.assignFiona ? { person: { personsAndTeams: [{ id: FIONA_USER_ID, kind: 'person' }] } } : {}),
  };
  const mut = `
    mutation ($parentId: ID!, $name: String!, $cv: JSON!) {
      create_subitem(parent_item_id: $parentId, item_name: $name, column_values: $cv) { id }
    }
  `;
  try {
    await callMondayApi(mut, {
      variables: {
        parentId: params.parentItemId,
        name: params.name.length > 140 ? params.name.slice(0, 139) + '…' : params.name,
        cv: JSON.stringify(cols),
      },
    });
  } catch {
    // Non bloquant
  }
}

export async function attribuerTrousse(item: TrousseItem, affecte: string, date: string, commentaire: string) {
  await updateTrousseCols(item.id, {
    [TROUSSES_COLS.statut]: { label: 'Attribuée' },
    [TROUSSES_COLS.affecte]: affecte,
    [TROUSSES_COLS.dateAttribution]: { date },
    [TROUSSES_COLS.prochainControle]: { date: addOneYear(date) },
    ...(commentaire ? { [TROUSSES_COLS.commentaire]: { text: commentaire } } : {}),
  });
  await Promise.all([
    createTrousseSubitem({
      parentItemId: item.id,
      name: `Attribution — ${affecte}${commentaire ? ` (${commentaire})` : ''}`,
      date,
      statusLabel: 'Fait',
      assignFiona: false,
    }),
    logTrousseAction({
      numero: item.numero,
      typeAction: 'Attribution',
      affecte,
      date,
      commentaire,
    }),
  ]);
}

export async function declarerUtilisationTrousse(item: TrousseItem, date: string, consommables: string) {
  await updateTrousseCols(item.id, {
    [TROUSSES_COLS.derniereUtilisation]: { date },
    [TROUSSES_COLS.complete]: { label: 'Incomplète' },
    [TROUSSES_COLS.statut]: { label: 'À réapprovisionner' },
    [TROUSSES_COLS.commentaire]: { text: `Consommables utilisés (${date}) : ${consommables}` },
  });
  await Promise.all([
    createTrousseSubitem({
      parentItemId: item.id,
      name: `Utilisation — ${consommables}`,
      date,
      statusLabel: 'En cours',
      assignFiona: true,
    }),
    logTrousseAction({
      numero: item.numero,
      typeAction: "Déclaration d'utilisation",
      affecte: item.affecte,
      date,
      commentaire: consommables,
    }),
  ]);
}

export async function controlerTrousse(
  item: TrousseItem,
  date: string,
  checklist: { complet: boolean; peremption: boolean; bonEtat: boolean; lisible: boolean },
  commentaire: string
) {
  const allOk = checklist.complet && checklist.peremption && checklist.bonEtat && checklist.lisible;
  await updateTrousseCols(item.id, {
    [TROUSSES_COLS.dernierControle]: { date },
    [TROUSSES_COLS.prochainControle]: { date: addOneYear(date) },
    [TROUSSES_COLS.complete]: { label: allOk ? 'Complète' : 'Incomplète' },
    [TROUSSES_COLS.statut]: { label: allOk ? (item.affecte ? 'Attribuée' : 'Stock') : 'À réapprovisionner' },
    ...(commentaire ? { [TROUSSES_COLS.commentaire]: { text: commentaire } } : {}),
  });
  await Promise.all([
    createTrousseSubitem({
      parentItemId: item.id,
      name: allOk
        ? `Contrôle annuel conforme${commentaire ? ` — ${commentaire}` : ''}`
        : `Contrôle non conforme${commentaire ? ` — ${commentaire}` : ''}`,
      date,
      statusLabel: allOk ? 'Fait' : 'En cours',
      assignFiona: !allOk,
    }),
    logTrousseAction({
      numero: item.numero,
      typeAction: 'Contrôle annuel',
      affecte: item.affecte,
      date,
      checklist,
      commentaire,
    }),
  ]);
}

export async function archiveTrousse(itemId: string): Promise<void> {
  const m = `
    mutation ArchiveTrousse($itemId: ID!) {
      archive_item(item_id: $itemId) { id }
    }
  `;
  const res: any = await callMondayApi(m, { variables: { itemId } });
  if (res?.errors?.length) throw new Error(res.errors[0]?.message || "Erreur d'archivage.");
  clearBoardCache(BOARD_TROUSSES_ID);
}

export async function restituerTrousse(
  item: TrousseItem,
  etat: 'Restituée' | 'Perdue' | 'Détériorée',
  date: string,
  commentaire: string
) {
  const nextStatut = etat === 'Restituée' ? 'Stock' : etat;
  await updateTrousseCols(item.id, {
    [TROUSSES_COLS.statut]: { label: nextStatut },
    ...(etat === 'Restituée' ? { [TROUSSES_COLS.affecte]: '' } : {}),
    ...(commentaire ? { [TROUSSES_COLS.commentaire]: { text: commentaire } } : {}),
  });
  await Promise.all([
    createTrousseSubitem({
      parentItemId: item.id,
      name: `Restitution (${etat})${item.affecte ? ` — ${item.affecte}` : ''}${commentaire ? ` : ${commentaire}` : ''}`,
      date,
      statusLabel: etat === 'Restituée' ? 'Fait' : 'Bloqué',
      assignFiona: etat !== 'Restituée',
    }),
    logTrousseAction({
      numero: item.numero,
      typeAction: 'Restitution',
      affecte: item.affecte,
      date,
      etatRestitution: etat,
      commentaire,
    }),
  ]);
}
