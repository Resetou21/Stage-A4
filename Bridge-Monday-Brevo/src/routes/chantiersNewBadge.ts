import { Router } from 'express';
import { mondayGraphQL } from '../services/monday';
import { logger } from '../utils/logger';

export const chantiersNewBadgeRouter = Router();

const BOARD_CHANTIERS_ID = '1976599627';
const GROUP_EN_COURS = 'topics';
const COL_DATE_DEBUT = 'date_mkx4mzcy';

function cleanNewBadgeName(name: string): string {
  return String(name || '').replace(/🆕/g, '').replace(/\s+/g, ' ').trim();
}

function isOlderThan3Months(isoDate: string): boolean {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return false;
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  const start = new Date(y, m - 1, d);
  const now = new Date();
  const cutoff = new Date(now.getFullYear(), now.getMonth() - 3, now.getDate());
  return start.getTime() < cutoff.getTime();
}

interface RawChantierNode {
  id: string;
  name: string;
  group?: { id?: string; title?: string };
  column_values?: Array<{ id: string; text?: string | null }>;
}

async function renameItemOnMonday(itemId: string, cleanedName: string): Promise<void> {
  const mutation = `mutation ($boardId: ID!, $itemId: ID!, $val: String!) {
    change_simple_column_value(board_id: $boardId, item_id: $itemId, column_id: "name", value: $val) {
      id
      name
    }
  }`;
  await mondayGraphQL(mutation, {
    boardId: BOARD_CHANTIERS_ID,
    itemId: String(itemId),
    val: cleanedName,
  });
}

// Prévisualisation 100 % lecture seule des chantiers actifs portant encore « 🆕 »
chantiersNewBadgeRouter.get('/api/chantiers/remove-new-badge/preview', async (_req, res) => {
  try {
    const query = `query {
      boards(ids: [${BOARD_CHANTIERS_ID}]) {
        groups(ids: ["${GROUP_EN_COURS}"]) {
          items_page(limit: 500) {
            items {
              id
              name
              group { id title }
              column_values(ids: ["${COL_DATE_DEBUT}"]) { id text }
            }
          }
        }
      }
    }`;

    const data = await mondayGraphQL<{
      boards?: Array<{ groups?: Array<{ items_page?: { items?: RawChantierNode[] } }> }>;
    }>(query);

    const items = data.boards?.[0]?.groups?.[0]?.items_page?.items || [];
    const withBadge = items
      .filter((it) => String(it.name || '').includes('🆕'))
      .map((it) => {
        const dateDebut = String(it.column_values?.[0]?.text || '').trim();
        const expired = isOlderThan3Months(dateDebut);
        return {
          id: String(it.id),
          before: it.name,
          after: cleanNewBadgeName(it.name),
          dateDebut,
          expired,
        };
      });

    return res.status(200).json({
      ok: true,
      boardId: BOARD_CHANTIERS_ID,
      groupId: GROUP_EN_COURS,
      totalWithBadge: withBadge.length,
      expiredCount: withBadge.filter((x) => x.expired).length,
      items: withBadge,
    });
  } catch (err: any) {
    logger.error('Erreur preview remove-new-badge', { error: err?.message });
    return res.status(500).json({ ok: false, error: err?.message || 'Erreur lecture Monday' });
  }
});

// Endpoint appelé par le Workflow Monday à J+90 après « ➕ chantiers » (1 appel / chantier)
chantiersNewBadgeRouter.post('/api/chantiers/remove-new-badge', async (req, res) => {
  try {
    // Handshake challenge standard des webhooks Monday
    if (req.body && typeof req.body.challenge === 'string') {
      return res.status(200).json({ challenge: req.body.challenge });
    }

    const rawItemId =
      req.body?.itemId ??
      req.body?.item_id ??
      req.body?.pulseId ??
      req.body?.event?.pulseId ??
      req.body?.payload?.inputFields?.itemId ??
      req.query?.itemId;

    const itemId = rawItemId ? String(rawItemId).trim() : '';

    if (itemId) {
      const q = `query ($ids: [ID!]!) {
        items(ids: $ids) {
          id
          name
          group { id title }
          column_values(ids: ["${COL_DATE_DEBUT}"]) { id text }
        }
      }`;

      const data = await mondayGraphQL<{ items?: RawChantierNode[] }>(q, { ids: [itemId] });
      const item = data.items?.[0];
      if (!item) {
        return res.status(404).json({ ok: false, error: `Élément ${itemId} introuvable.` });
      }

      const groupId = String(item.group?.id || '');
      const dateDebut = String(item.column_values?.[0]?.text || '').trim();
      const hasBadge = String(item.name || '').includes('🆕');
      const cleaned = cleanNewBadgeName(item.name);

      if (groupId !== GROUP_EN_COURS) {
        return res.status(200).json({
          ok: true,
          renamed: false,
          reason: `Ignoré : groupe ${groupId} (seul "${GROUP_EN_COURS}" est modifié).`,
          itemId,
        });
      }

      if (!hasBadge || !cleaned || cleaned === item.name) {
        return res.status(200).json({
          ok: true,
          renamed: false,
          reason: 'Aucun emoji 🆕 présent dans le nom.',
          itemId,
          name: item.name,
        });
      }

      if (dateDebut && !isOlderThan3Months(dateDebut) && req.body?.force !== true) {
        return res.status(200).json({
          ok: true,
          renamed: false,
          reason: `Chantier encore récent (< 3 mois — début ${dateDebut}).`,
          itemId,
          name: item.name,
        });
      }

      await renameItemOnMonday(itemId, cleaned);
      logger.info('Badge 🆕 retiré automatiquement sur Monday', {
        itemId,
        before: item.name,
        after: cleaned,
        dateDebut,
      });

      return res.status(200).json({
        ok: true,
        renamed: true,
        itemId,
        before: item.name,
        after: cleaned,
        dateDebut,
      });
    }

    // Mode balayage global optionnel (si appelé sans itemId avec scanAll: true)
    if (req.body?.scanAll === true) {
      const query = `query {
        boards(ids: [${BOARD_CHANTIERS_ID}]) {
          groups(ids: ["${GROUP_EN_COURS}"]) {
            items_page(limit: 500) {
              items {
                id
                name
                group { id title }
                column_values(ids: ["${COL_DATE_DEBUT}"]) { id text }
              }
            }
          }
        }
      }`;

      const data = await mondayGraphQL<{
        boards?: Array<{ groups?: Array<{ items_page?: { items?: RawChantierNode[] } }> }>;
      }>(query);

      const items = data.boards?.[0]?.groups?.[0]?.items_page?.items || [];
      const renamedList: Array<{ id: string; before: string; after: string; dateDebut: string }> = [];

      for (const it of items) {
        if (!String(it.name || '').includes('🆕')) continue;
        const dateDebut = String(it.column_values?.[0]?.text || '').trim();
        if (!isOlderThan3Months(dateDebut)) continue;
        const cleaned = cleanNewBadgeName(it.name);
        if (!cleaned || cleaned === it.name) continue;
        await renameItemOnMonday(String(it.id), cleaned);
        renamedList.push({ id: String(it.id), before: it.name, after: cleaned, dateDebut });
      }

      logger.info('Balayage auto remove-new-badge terminé', { count: renamedList.length });
      return res.status(200).json({ ok: true, renamedCount: renamedList.length, renamed: renamedList });
    }

    return res.status(400).json({
      ok: false,
      error: 'Paramètre itemId requis (ou scanAll: true).',
    });
  } catch (err: any) {
    logger.error('Erreur remove-new-badge', { error: err?.message });
    return res.status(500).json({ ok: false, error: err?.message || 'Erreur serveur' });
  }
});
