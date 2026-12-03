import { callMondayApi, clearBoardCache } from '@api/mondayApi';

export const BOARD_CHANTIERS_ID = '1976599627';

export const PDP_COLS = {
  animateur: 'color_mkrbk3jy',
  heuresMois: 'numeric_mkxwwma1',
  pdpType: 'color_mkxvqfcx', // ⛑️Plan de prévention
  visiteFaite: 'color_mkyek3de', // ⛑️Visite faite
  pdpDate: 'date_mkyeapje', // ⛑️Date
  statutPdp: 'color_mm0eq0ve', // Statut PDP ⛑️
} as const;

export const PDP_STATUT_OPTIONS = [
  'Fait',
  'A voir avec animatrice',
  'Att retour signature client',
  'A envoyer signé',
  'Att demande client',
  'Att visite préalable',
  'Sensibilisation à réaliser',
  'En signature chez facility',
  'Mail envoyé pour recevoir le PDP',
  'PDP Simplifié envoyé',
  'Bloqué',
] as const;

export interface PdpChantierItem {
  id: string;
  name: string;
  animateur: string;
  heuresAn: number;
  pdpType: string; // > 400 H | Travaux dangereux | Demande client | Bloqué
  visiteFaite: string;
  pdpDate: string | null;
  statutPdp: string;
  isAnimatricePurple: boolean; // Statut PDP === 'A voir avec animatrice'
  isExpired: boolean; // pdpDate > 365 jours
}

function isOlderThanOneYear(iso: string | null): boolean {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return false;
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const dt = new Date(y, m - 1, d).getTime();
  const diffDays = (Date.now() - dt) / (1000 * 60 * 60 * 24);
  return diffDays > 365;
}

export async function fetchPdpChantiers(forceRefresh = false): Promise<PdpChantierItem[]> {
  if (forceRefresh) clearBoardCache(BOARD_CHANTIERS_ID);

  const items: PdpChantierItem[] = [];
  let cursor: string | null = null;
  let pages = 0;

  do {
    const q: string = cursor
      ? `query GetPdpNext($cursor: String!) {
          next_items_page(limit: 250, cursor: $cursor) {
            cursor
            items {
              id name group { id }
              column_values(ids: ["${PDP_COLS.animateur}","${PDP_COLS.heuresMois}","${PDP_COLS.pdpType}","${PDP_COLS.visiteFaite}","${PDP_COLS.pdpDate}","${PDP_COLS.statutPdp}"]) {
                id text ... on StatusValue { label }
              }
            }
          }
        }`
      : `query GetPdpInit {
          boards(ids: [${BOARD_CHANTIERS_ID}]) {
            items_page(limit: 250) {
              cursor
              items {
                id name group { id }
                column_values(ids: ["${PDP_COLS.animateur}","${PDP_COLS.heuresMois}","${PDP_COLS.pdpType}","${PDP_COLS.visiteFaite}","${PDP_COLS.pdpDate}","${PDP_COLS.statutPdp}"]) {
                  id text ... on StatusValue { label }
                }
              }
            }
          }
        }`;

    const res: any = await callMondayApi(q, cursor ? { variables: { cursor } } : undefined);
    const payload = res?.data ?? res;
    const page = cursor ? payload?.next_items_page : payload?.boards?.[0]?.items_page;
    const raw: any[] = page?.items || [];
    cursor = page?.cursor || null;
    pages++;

    for (const it of raw) {
      if (it.group?.id !== 'topics') continue;
      const cv: Record<string, any> = {};
      for (const c of it.column_values || []) cv[c.id] = c;

      const pdpType = (cv[PDP_COLS.pdpType]?.label || cv[PDP_COLS.pdpType]?.text || '').trim();
      const statutPdp = (cv[PDP_COLS.statutPdp]?.label || cv[PDP_COLS.statutPdp]?.text || '').trim();
      const visiteFaite = (cv[PDP_COLS.visiteFaite]?.label || cv[PDP_COLS.visiteFaite]?.text || '').trim();
      const pdpDate = (cv[PDP_COLS.pdpDate]?.text || '').trim() || null;
      const heuresMois = parseFloat(String(cv[PDP_COLS.heuresMois]?.text || '0').replace(',', '.')) || 0;
      const heuresAn = Math.round(heuresMois * 12);

      // Filtre exact du dashboard Fiona : Groupe "Liste des chantiers en cours" ET "⛑️Plan de prévention" non vide (79 chantiers)
      if (!pdpType) continue;

      items.push({
        id: String(it.id),
        name: (it.name || '').trim(),
        animateur: (cv[PDP_COLS.animateur]?.label || cv[PDP_COLS.animateur]?.text || '').trim(),
        heuresAn,
        pdpType,
        visiteFaite,
        pdpDate,
        statutPdp,
        isAnimatricePurple: statutPdp.toLowerCase().includes('animatrice'),
        isExpired: isOlderThanOneYear(pdpDate),
      });
    }
  } while (cursor && pages < 5);

  // Trier : À voir avec animatrice & En cours d'abord, Fait en bas
  items.sort((a, b) => {
    const aDone = a.statutPdp.toLowerCase() === 'fait' ? 1 : 0;
    const bDone = b.statutPdp.toLowerCase() === 'fait' ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;
    if (a.isAnimatricePurple !== b.isAnimatricePurple) return a.isAnimatricePurple ? -1 : 1;
    return a.name.localeCompare(b.name, 'fr');
  });

  return items;
}

export async function updatePdpStatut(chantierId: string, newStatut: string): Promise<void> {
  const mut = `
    mutation ($boardId: ID!, $itemId: ID!, $cv: JSON!) {
      change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $cv) { id }
    }
  `;
  const res: any = await callMondayApi(mut, {
    variables: {
      boardId: BOARD_CHANTIERS_ID,
      itemId: chantierId,
      cv: JSON.stringify({ [PDP_COLS.statutPdp]: { label: newStatut } }),
    },
  });
  if (res?.errors?.length) {
    throw new Error(res.errors[0]?.message || 'Impossible de mettre à jour le statut PDP.');
  }
  clearBoardCache(BOARD_CHANTIERS_ID);
}
