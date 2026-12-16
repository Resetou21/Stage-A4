import { Router, Request, Response } from 'express';
import { mondayGraphQL } from '../services/monday';
import { logger } from '../utils/logger';

export const troussesPublicRouter = Router();

const BOARD_TROUSSES_ID = '5109024255';
const BOARD_TROUSSES_LOG_ID = '5109024266';
const FIONA_USER_ID = 96732481; // FIONA LUCAS — Responsable QHSE

const COL = {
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

const LOG_COL = {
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

const SUBITEM_COL = {
  owner: 'person',
  statut: 'status',
  date: 'date0',
} as const;

interface TrousseDto {
  id: string;
  numero: string;
  type: string;
  statut: string;
  affecte: string;
  responsable: string;
  dateAttribution: string;
  dernierControle: string;
  prochainControle: string;
  derniereUtilisation: string;
  complete: string;
  commentaire: string;
}

interface MondayRawItem {
  id: string;
  name: string;
  column_values: Array<{ id: string; text?: string | null; value?: string | null }>;
}

function addOneYear(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return '';
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function truncate(s: string, max = 110): string {
  return s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s;
}

function mapRawToTrousse(it: MondayRawItem): TrousseDto {
  const map = new Map<string, string>();
  for (const cv of it.column_values || []) {
    map.set(cv.id, (cv.text || '').trim());
  }
  return {
    id: String(it.id),
    numero: (it.name || '').trim(),
    type: map.get(COL.type) || '',
    statut: map.get(COL.statut) || 'Stock',
    affecte: map.get(COL.affecte) || '',
    responsable: map.get(COL.responsable) || '',
    dateAttribution: map.get(COL.dateAttribution) || '',
    dernierControle: map.get(COL.dernierControle) || '',
    prochainControle: map.get(COL.prochainControle) || '',
    derniereUtilisation: map.get(COL.derniereUtilisation) || '',
    complete: map.get(COL.complete) || 'Complète',
    commentaire: map.get(COL.commentaire) || '',
  };
}

async function fetchAllTrousses(): Promise<TrousseDto[]> {
  const data = await mondayGraphQL<{
    boards: Array<{ items_page?: { items?: MondayRawItem[] } }>;
  }>(
    `query ($boardId: [ID!]!) {
      boards(ids: $boardId) {
        items_page(limit: 500) {
          items {
            id
            name
            column_values { id text }
          }
        }
      }
    }`,
    { boardId: [BOARD_TROUSSES_ID] }
  );

  const items = data.boards?.[0]?.items_page?.items || [];
  return items
    .map(mapRawToTrousse)
    .sort((a, b) => a.numero.localeCompare(b.numero, 'fr', { numeric: true }));
}

async function findTrousseByNumero(numero: string): Promise<TrousseDto | null> {
  const clean = numero.trim().toUpperCase();
  if (!clean) return null;
  const all = await fetchAllTrousses();
  return all.find((t) => t.numero.toUpperCase() === clean) || null;
}

// RGPD : aucune liste nominative de salariés ni de véhicules n'est exposée sur la page QR publique.

async function createTrousseSubitem(params: {
  parentItemId: string;
  name: string;
  date: string;
  statusLabel: 'En cours' | 'Fait' | 'Bloqué';
  assignFiona: boolean;
}): Promise<void> {
  try {
    const cols: Record<string, unknown> = {
      [SUBITEM_COL.statut]: { label: params.statusLabel },
      [SUBITEM_COL.date]: { date: params.date },
    };
    if (params.assignFiona) {
      cols[SUBITEM_COL.owner] = {
        personsAndTeams: [{ id: FIONA_USER_ID, kind: 'person' }],
      };
    }
    await mondayGraphQL(
      `mutation ($parentId: ID!, $name: String!, $cols: JSON!) {
        create_subitem(
          parent_item_id: $parentId,
          item_name: $name,
          column_values: $cols
        ) { id }
      }`,
      {
        parentId: params.parentItemId,
        name: truncate(params.name, 140),
        cols: JSON.stringify(cols),
      }
    );
  } catch (err) {
    logger.warn('Échec création sous-élément trousse', { parentItemId: params.parentItemId, err: String(err) });
  }
}

async function sendFionaBellNotification(itemId: string, text: string): Promise<void> {
  try {
    await mondayGraphQL(
      `mutation ($userId: ID!, $targetId: ID!, $text: String!) {
        create_notification(
          user_id: $userId,
          target_id: $targetId,
          text: $text,
          target_type: Project
        ) { text }
      }`,
      {
        userId: String(FIONA_USER_ID),
        targetId: String(itemId),
        text,
      }
    );
  } catch (err) {
    logger.warn('Échec envoi notification cloche Fiona', { itemId, err: String(err) });
  }
}

// ---------------------------------------------------------------------------
// API JSON PUBLIQUE (accessible depuis la page mobile QR Code)
// ---------------------------------------------------------------------------

troussesPublicRouter.get('/api/trousses', async (_req: Request, res: Response) => {
  try {
    const trousses = await fetchAllTrousses();
    return res.status(200).json({ ok: true, trousses });
  } catch (err: any) {
    logger.error('Erreur GET /api/trousses', { message: err?.message });
    return res.status(500).json({ ok: false, error: 'Impossible de charger la liste des trousses.' });
  }
});

troussesPublicRouter.get('/api/trousse/:numero', async (req: Request, res: Response) => {
  try {
    const numero = String(req.params.numero || '').trim();
    const trousse = await findTrousseByNumero(numero);
    if (!trousse) {
      return res.status(404).json({ ok: false, error: `La trousse « ${numero} » est introuvable.` });
    }
    return res.status(200).json({ ok: true, trousse });
  } catch (err: any) {
    logger.error('Erreur GET /api/trousse/:numero', { message: err?.message });
    return res.status(500).json({ ok: false, error: 'Service momentanément indisponible. Réessayez dans un instant.' });
  }
});

troussesPublicRouter.post('/api/trousse/:numero/action', async (req: Request, res: Response) => {
  try {
    const numero = String(req.params.numero || '').trim();
    const trousse = await findTrousseByNumero(numero);
    if (!trousse) {
      return res.status(404).json({ ok: false, error: `La trousse « ${numero} » est introuvable.` });
    }

    const body = req.body || {};
    const action = String(body.action || '').trim();
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || '')) ? String(body.date) : todayIso();
    const commentaire = String(body.commentaire || '').trim();
    const declarant = String(body.declarant || '').trim();

    let trousseCols: Record<string, unknown> = {};
    let logName = '';
    let logCols: Record<string, unknown> = {};
    let subitemName = '';
    let subitemStatus: 'En cours' | 'Fait' | 'Bloqué' = 'Fait';
    let assignFiona = false;
    let fionaNotifText = '';
    let successMsg = '';

    if (action === 'utilisation') {
      if (!commentaire) {
        return res.status(400).json({
          ok: false,
          error: 'Veuillez préciser les consommables utilisés (ex : pansements, compresses, sérum...).',
        });
      }
      const fullComment = declarant ? `[${declarant}] ${commentaire}` : commentaire;
      trousseCols = {
        [COL.derniereUtilisation]: { date },
        [COL.complete]: { label: 'Incomplète' },
        [COL.statut]: { label: 'À réapprovisionner' },
        [COL.commentaire]: { text: fullComment },
      };
      logName = `${trousse.numero} — Utilisation`;
      logCols = {
        [LOG_COL.numero]: trousse.numero,
        [LOG_COL.typeAction]: { label: "Déclaration d'utilisation" },
        [LOG_COL.affecte]: trousse.affecte || declarant || '',
        [LOG_COL.date]: { date },
        [LOG_COL.contenuComplet]: { label: 'Non' },
        [LOG_COL.commentaire]: { text: fullComment },
      };
      subitemName = `Utilisation — ${commentaire}${declarant ? ` (${declarant})` : ''}`;
      subitemStatus = 'En cours';
      assignFiona = true;
      fionaNotifText = `Trousse ${trousse.numero} (${trousse.affecte || 'Stock'}) utilisée${declarant ? ` par ${declarant}` : ''} : ${truncate(commentaire, 90)}. À réapprovisionner.`;
      successMsg = `Merci, votre déclaration d'utilisation pour ${trousse.numero} a bien été enregistrée. L'équipe dédiée a été prévenue pour le réapprovisionnement.`;
    } else if (action === 'controle') {
      const contenuComplet = Boolean(body.contenuComplet);
      const peremptionConforme = Boolean(body.peremptionConforme);
      const bonEtat = Boolean(body.bonEtat);
      const idLisible = Boolean(body.idLisible);
      const allOk = contenuComplet && peremptionConforme && bonEtat && idLisible;
      const nextCtrl = addOneYear(date);

      const missingPoints: string[] = [];
      if (!contenuComplet) missingPoints.push('Contenu incomplet');
      if (!peremptionConforme) missingPoints.push('Péremption non conforme');
      if (!bonEtat) missingPoints.push('État dégradé');
      if (!idLisible) missingPoints.push('QR / Identification illisible');

      const summaryNote = allOk
        ? commentaire || 'Contrôle annuel conforme (4/4).'
        : `${missingPoints.join(' • ')}${commentaire ? ` — ${commentaire}` : ''}`;

      trousseCols = {
        [COL.dernierControle]: { date },
        [COL.prochainControle]: { date: nextCtrl },
        [COL.complete]: { label: allOk ? 'Complète' : 'Incomplète' },
        [COL.statut]: {
          label: allOk ? (trousse.affecte ? 'Attribuée' : 'Stock') : 'À réapprovisionner',
        },
        [COL.commentaire]: { text: declarant ? `[${declarant}] ${summaryNote}` : summaryNote },
      };
      logName = `${trousse.numero} — Contrôle annuel (${allOk ? 'Conforme' : 'Non conforme'})`;
      logCols = {
        [LOG_COL.numero]: trousse.numero,
        [LOG_COL.typeAction]: { label: 'Contrôle annuel' },
        [LOG_COL.affecte]: trousse.affecte || declarant || '',
        [LOG_COL.date]: { date },
        [LOG_COL.contenuComplet]: { label: contenuComplet ? 'Oui' : 'Non' },
        [LOG_COL.peremptionConforme]: { label: peremptionConforme ? 'Oui' : 'Non' },
        [LOG_COL.bonEtat]: { label: bonEtat ? 'Oui' : 'Non' },
        [LOG_COL.idLisible]: { label: idLisible ? 'Oui' : 'Non' },
        [LOG_COL.commentaire]: { text: declarant ? `[${declarant}] ${summaryNote}` : summaryNote },
      };
      subitemName = allOk
        ? `Contrôle annuel conforme${declarant ? ` (${declarant})` : ''}${commentaire ? ` — ${commentaire}` : ''}`
        : `Contrôle non conforme : ${missingPoints.join(', ')}${commentaire ? ` — ${commentaire}` : ''}${declarant ? ` (${declarant})` : ''}`;
      subitemStatus = allOk ? 'Fait' : 'En cours';
      assignFiona = !allOk;
      if (!allOk) {
        fionaNotifText = `Contrôle non conforme sur ${trousse.numero} (${trousse.affecte || 'Stock'}) : ${missingPoints.join(', ')}.${commentaire ? ` ${truncate(commentaire, 70)}` : ''}`;
      }
      successMsg = allOk
        ? `Merci, le contrôle annuel conforme de ${trousse.numero} a bien été enregistré.`
        : `Merci, le contrôle de ${trousse.numero} a bien été enregistré. L'équipe dédiée a été prévenue des points à reprendre.`;
    } else {
      return res.status(400).json({ ok: false, error: 'Seules les actions « Utilisée » et « Contrôle annuel » sont autorisées sur le questionnaire salariés.' });
    }

    // 1. Mise à jour de la fiche trousse
    await mondayGraphQL(
      `mutation ($boardId: ID!, $itemId: ID!, $cols: JSON!) {
        change_multiple_column_values(
          board_id: $boardId,
          item_id: $itemId,
          column_values: $cols,
          create_labels_if_missing: true
        ) { id }
      }`,
      {
        boardId: BOARD_TROUSSES_ID,
        itemId: trousse.id,
        cols: JSON.stringify(trousseCols),
      }
    );

    // 2. Création d'un sous-élément structuré directement sous la trousse
    // + journalisation globale dans Actions & Contrôles + vraie notif cloche Fiona si anomalie
    await Promise.all([
      createTrousseSubitem({
        parentItemId: trousse.id,
        name: subitemName,
        date,
        statusLabel: subitemStatus,
        assignFiona,
      }),
      mondayGraphQL(
        `mutation ($boardId: ID!, $name: String!, $cols: JSON!) {
          create_item(
            board_id: $boardId,
            item_name: $name,
            column_values: $cols,
            create_labels_if_missing: true
          ) { id }
        }`,
        {
          boardId: BOARD_TROUSSES_LOG_ID,
          name: logName,
          cols: JSON.stringify(logCols),
        }
      ),
      fionaNotifText ? sendFionaBellNotification(trousse.id, fionaNotifText) : Promise.resolve(),
    ]);

    const updated = await findTrousseByNumero(trousse.numero);
    logger.info('Action QR Trousse enregistrée', { numero: trousse.numero, action, subitemStatus });

    return res.status(200).json({
      ok: true,
      message: successMsg,
      trousse: updated || trousse,
    });
  } catch (err: any) {
    logger.error('Erreur POST /api/trousse/:numero/action', { message: err?.message });
    return res.status(500).json({ ok: false, error: 'Une erreur est survenue lors de la sauvegarde. Veuillez réessayer.' });
  }
});

// ---------------------------------------------------------------------------
// PAGE WEB MOBILE PUBLIQUE (GROUPE FACILITY — MARQUE BLANCHE)
// ---------------------------------------------------------------------------

function renderTroussePageHtml(initialNumero: string): string {
  const safeNumero = initialNumero.replace(/[^a-zA-Z0-9_-]/g, '').toUpperCase();
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0" />
  <meta name="theme-color" content="#1B4565" />
  <title>Trousse de Secours ${safeNumero || ''} — Groupe Facility</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Ruda:wght@600;700;800;900&display=swap" rel="stylesheet" />
  <style>
    :root {
      --font-title: 'Ruda', system-ui, sans-serif;
      --font-body: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      --navy: #1B4565;
      --blue-dark: #3989B7;
      --sky: #39A9DC;
      --yellow: #F7AC37;
      --bg: #F4F9FC;
      --card: #FFFFFF;
      --border: #D9EAF4;
      --text: #1B4565;
      --muted: #4E7694;
      --green: #059669;
      --red: #DC2626;
      --amber: #D66927;
    }
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    body {
      margin: 0;
      font-family: var(--font-body);
      background: var(--bg);
      color: var(--text);
      line-height: 1.45;
      padding-bottom: 44px;
    }
    h1, h2, h3, .brand h1, .trousse-num, .form-title, .success-title {
      font-family: var(--font-title);
    }
    .topbar {
      background: linear-gradient(135deg, #1B4565 0%, #3989B7 58%, #39A9DC 100%);
      color: #fff;
      padding: 18px 16px 24px;
      box-shadow: 0 4px 16px rgba(27, 69, 101, 0.2);
    }
    .topbar-inner {
      max-width: 540px;
      margin: 0 auto;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .brand { display: flex; align-items: center; gap: 10px; }
    .brand-icon {
      width: 40px;
      height: 40px;
      border-radius: 12px;
      background: rgba(255,255,255,0.16);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 20px;
      flex-shrink: 0;
    }
    .brand h1 { margin: 0; font-size: 16px; font-weight: 800; letter-spacing: -0.01em; }
    .brand p { margin: 2px 0 0; font-size: 12px; opacity: 0.85; }
    .pill-qr {
      background: rgba(255,255,255,0.18);
      border: 1px solid rgba(255,255,255,0.3);
      border-radius: 999px;
      padding: 4px 10px;
      font-size: 11px;
      font-weight: 700;
      white-space: nowrap;
    }
    .container {
      max-width: 540px;
      margin: -12px auto 0;
      padding: 0 14px;
    }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 18px;
      padding: 16px;
      box-shadow: 0 2px 10px rgba(15, 23, 42, 0.05);
      margin-bottom: 14px;
    }
    .trousse-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }
    .trousse-num { font-size: 22px; font-weight: 900; color: var(--navy); margin: 0; letter-spacing: -0.02em; }
    .trousse-type { font-size: 12px; color: var(--muted); margin: 2px 0 0; font-weight: 600; }
    .badges { display: flex; flex-wrap: wrap; gap: 6px; }
    .badge {
      font-size: 11px;
      font-weight: 800;
      padding: 4px 10px;
      border-radius: 999px;
      border: 1px solid transparent;
    }
    .b-stock { background: #E6F4FB; color: #1B4565; border-color: #B4DDF0; }
    .b-ok { background: #DCFCE7; color: #047857; border-color: #A7F3D0; }
    .b-warn { background: #FEF3DF; color: #9A4312; border-color: #F7AC37; }
    .b-danger { background: #FEE2E2; color: #B91C1C; border-color: #FECACA; }
    .b-danger-solid { background: #DC2626; color: #FFFFFF; border-color: #DC2626; }
    .meta-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      margin-top: 12px;
      padding-top: 12px;
      border-top: 1px solid #F1F5F9;
      font-size: 12px;
    }
    .meta-box { background: #F8FAFC; border-radius: 11px; padding: 9px 11px; border: 1px solid #EEF2F6; }
    .meta-lbl { font-size: 10px; font-weight: 800; text-transform: uppercase; color: var(--muted); letter-spacing: 0.04em; }
    .meta-val { font-size: 13px; font-weight: 800; color: var(--navy); margin-top: 2px; word-break: break-word; }
    .meta-sub { font-size: 11px; color: var(--muted); margin-top: 2px; font-weight: 600; }
    .note-box {
      margin-top: 10px;
      padding: 10px 12px;
      border-radius: 12px;
      background: #F0F9FF;
      border: 1px solid #BAE6FD;
      font-size: 12px;
      color: #0C4A6E;
      font-weight: 600;
      display: none;
    }
    .note-box.show { display: block; }
    .note-box.warn { background: #FEF2F2; border-color: #FECACA; color: #991B1B; }
    .success-card {
      text-align: center;
      padding: 26px 18px;
      display: none;
    }
    .success-card.show { display: block; }
    .success-icon {
      width: 58px;
      height: 58px;
      border-radius: 999px;
      background: #DCFCE7;
      color: #059669;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 28px;
      margin-bottom: 12px;
      border: 2px solid #86EFAC;
    }
    .success-title { margin: 0 0 6px; font-size: 18px; font-weight: 900; color: #065F46; }
    .success-text { margin: 0 0 14px; font-size: 13.5px; color: #334155; font-weight: 600; line-height: 1.5; }
    .success-recap {
      text-align: left;
      background: #F8FAFC;
      border: 1px solid #E2E8F0;
      border-radius: 12px;
      padding: 11px 13px;
      font-size: 12.5px;
      color: #334155;
      margin-bottom: 14px;
    }
    .secondary-link {
      appearance: none;
      border: 1px solid #CBD5E1;
      background: #FFFFFF;
      color: #475569;
      border-radius: 11px;
      padding: 9px 14px;
      font-size: 12.5px;
      font-weight: 700;
      cursor: pointer;
    }
    .secondary-link:hover { background: #F8FAFC; color: var(--navy); }

    .tabs {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 8px;
      margin-bottom: 14px;
    }
    .tab-btn {
      appearance: none;
      border: 1.5px solid var(--border);
      background: #fff;
      border-radius: 14px;
      padding: 12px 10px;
      font-size: 13px;
      font-weight: 800;
      color: var(--navy);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      transition: all 0.15s ease;
    }
    .tab-btn.active {
      background: var(--navy);
      color: #fff;
      border-color: var(--navy);
      box-shadow: 0 4px 12px rgba(11, 45, 72, 0.22);
    }
    .tab-btn.tab-danger.active {
      background: #DC2626;
      border-color: #DC2626;
      box-shadow: 0 4px 12px rgba(220, 38, 38, 0.25);
    }
    .tab-btn.tab-green.active {
      background: #059669;
      border-color: #059669;
      box-shadow: 0 4px 12px rgba(5, 150, 105, 0.25);
    }

    .form-title { margin: 0 0 4px; font-size: 16px; font-weight: 800; color: var(--navy); }
    .form-sub { margin: 0 0 14px; font-size: 12px; color: var(--muted); }
    .field { margin-bottom: 13px; }
    label {
      display: block;
      font-size: 12px;
      font-weight: 700;
      color: #334155;
      margin-bottom: 5px;
    }
    input[type="text"], input[type="date"], textarea {
      width: 100%;
      padding: 11px 12px;
      border: 1.5px solid #CBD5E1;
      border-radius: 12px;
      font-size: 15px;
      font-family: inherit;
      background: #fff;
      color: var(--text);
      outline: none;
      transition: border-color 0.15s, box-shadow 0.15s;
    }
    input:focus, textarea:focus {
      border-color: var(--sky);
      box-shadow: 0 0 0 3px rgba(57, 169, 220, 0.18);
    }
    textarea { min-height: 82px; resize: vertical; }

    /* Sélecteur recherchable Groupe Facility (remplace datalist natif) */
    .combo-wrap { position: relative; }
    .combo-input { padding-right: 62px !important; }
    .combo-actions {
      position: absolute;
      right: 8px;
      top: 50%;
      transform: translateY(-50%);
      display: flex;
      align-items: center;
      gap: 2px;
    }
    .combo-icon-btn {
      appearance: none;
      border: none;
      background: transparent;
      color: #64748B;
      width: 28px;
      height: 28px;
      border-radius: 8px;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      font-size: 14px;
      line-height: 1;
    }
    .combo-icon-btn:hover { background: #F1F5F9; color: var(--navy); }
    .combo-panel {
      position: absolute;
      left: 0;
      right: 0;
      top: calc(100% + 6px);
      z-index: 40;
      background: #FFFFFF;
      border: 1.5px solid #E2E8F0;
      border-radius: 14px;
      box-shadow: 0 14px 32px rgba(11, 45, 72, 0.16);
      max-height: 250px;
      overflow-y: auto;
      padding: 6px;
      display: none;
    }
    .combo-panel.open { display: block; }
    .combo-opt {
      width: 100%;
      border: none;
      background: transparent;
      text-align: left;
      padding: 9px 10px;
      border-radius: 10px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      cursor: pointer;
      font-family: inherit;
      font-size: 13.5px;
      font-weight: 600;
      color: #0F172A;
    }
    .combo-opt:hover, .combo-opt:active { background: #F0F9FF; color: var(--navy); }
    .combo-tag {
      font-size: 10px;
      font-weight: 800;
      padding: 2px 7px;
      border-radius: 999px;
      flex-shrink: 0;
    }
    .tag-sal { background: #E0F2FE; color: #0369A1; }
    .tag-veh { background: #F1F5F9; color: #475569; }
    .combo-empty {
      padding: 12px 10px;
      font-size: 12px;
      color: #64748B;
      text-align: center;
    }

    .check-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 10px 12px;
      background: #F8FAFC;
      border: 1px solid #E2E8F0;
      border-radius: 12px;
      margin-bottom: 8px;
    }
    .check-row span { font-size: 13px; font-weight: 700; color: var(--text); }
    .yn-group { display: flex; gap: 6px; flex-shrink: 0; }
    .yn-btn {
      border: 1.5px solid #CBD5E1;
      background: #fff;
      border-radius: 9px;
      padding: 6px 12px;
      font-size: 12px;
      font-weight: 800;
      cursor: pointer;
      color: #475569;
    }
    .yn-btn.yes.selected { background: #059669; border-color: #059669; color: #fff; }
    .yn-btn.no.selected { background: #DC2626; border-color: #DC2626; color: #fff; }

    .restit-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
      margin-bottom: 12px;
    }
    .restit-btn {
      border: 1.5px solid #CBD5E1;
      background: #fff;
      border-radius: 12px;
      padding: 10px 6px;
      font-size: 13px;
      font-weight: 800;
      cursor: pointer;
      color: #334155;
      text-align: center;
    }
    .restit-btn.selected-ok { background: #059669; border-color: #059669; color: #fff; }
    .restit-btn.selected-bad { background: #DC2626; border-color: #DC2626; color: #fff; }

    .submit-btn {
      width: 100%;
      border: none;
      border-radius: 14px;
      padding: 14px 16px;
      font-size: 15px;
      font-weight: 800;
      color: #fff;
      background: linear-gradient(135deg, #1B4565 0%, #3989B7 52%, #39A9DC 100%);
      cursor: pointer;
      margin-top: 6px;
      box-shadow: 0 4px 12px rgba(57, 169, 220, 0.26);
    }
    .submit-btn.danger { background: #DC2626; }
    .submit-btn.green { background: #059669; }
    .submit-btn:disabled { opacity: 0.6; cursor: not-allowed; }

    .alert {
      border-radius: 14px;
      padding: 12px 14px;
      font-size: 13px;
      font-weight: 700;
      margin-bottom: 14px;
      display: none;
    }
    .alert.show { display: block; }
    .alert-ok { background: #DCFCE7; color: #065F46; border: 1px solid #A7F3D0; }
    .alert-err { background: #FEE2E2; color: #991B1B; border: 1px solid #FECACA; }

    .loader { text-align: center; padding: 36px 16px; color: var(--muted); font-size: 14px; font-weight: 600; }
    .picker-item {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 12px;
      border: 1px solid var(--border);
      border-radius: 12px;
      margin-bottom: 8px;
      text-decoration: none;
      color: var(--text);
      background: #fff;
    }
    .picker-item:hover { border-color: var(--sky); background: #F0F9FF; }
    .footer-note {
      text-align: center;
      font-size: 11px;
      color: var(--muted);
      margin-top: 18px;
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <div class="brand">
        <div class="brand-icon">🩹</div>
        <div>
          <h1>Groupe Facility</h1>
          <p>Suivi des Trousses de Secours</p>
        </div>
      </div>
      <span class="pill-qr" id="topBadge">${safeNumero || 'QR Code'}</span>
    </div>
  </header>

  <main class="container">
    <div id="feedback" class="alert"></div>

    <div id="loaderCard" class="card loader">
      Chargement de la fiche trousse...
    </div>

    <div id="pickerSection" class="card" style="display:none;">
      <h2 class="form-title">Sélectionner une trousse</h2>
      <p class="form-sub">Choisissez le numéro inscrit sur la trousse de secours :</p>
      <div id="pickerList"></div>
    </div>

    <div id="trousseSection" style="display:none;">
      <section class="card">
        <div class="trousse-head">
          <div>
            <h2 class="trousse-num" id="tNumero">—</h2>
            <p class="trousse-type" id="tType">—</p>
          </div>
          <div class="badges" id="tBadges"></div>
        </div>
        <div class="meta-grid">
          <div class="meta-box">
            <div class="meta-lbl">Affectation</div>
            <div class="meta-val" id="tAffecte">En stock agence</div>
            <div class="meta-sub" id="tDateAttrib"></div>
          </div>
          <div class="meta-box">
            <div class="meta-lbl">Dernier contrôle</div>
            <div class="meta-val" id="tDernier">—</div>
          </div>
          <div class="meta-box">
            <div class="meta-lbl">Prochain contrôle</div>
            <div class="meta-val" id="tProchain">—</div>
          </div>
          <div class="meta-box">
            <div class="meta-lbl">Dernière utilisation</div>
            <div class="meta-val" id="tDerniereUtil">Aucune</div>
          </div>
        </div>
        <div class="note-box" id="tCommentBox"></div>
      </section>

      <div class="tabs" id="actionTabs">
        <button type="button" class="tab-btn active" data-tab="utilisation">⚠️ Déclarer une utilisation</button>
        <button type="button" class="tab-btn" data-tab="controle">✅ Contrôle annuel</button>
      </div>

      <section class="card" id="formContainer"></section>

      <section class="card success-card" id="successCard">
        <div class="success-icon">✓</div>
        <h3 class="success-title" id="successTitle">Enregistré avec succès</h3>
        <p class="success-text" id="successText"></p>
        <div class="success-recap" id="successRecap"></div>
        <button type="button" class="secondary-link" id="resetFormBtn">Effectuer une autre action</button>
      </section>
    </div>

    <p class="footer-note">Groupe Facility • Trousses de Secours</p>
  </main>

  <script>
    const INITIAL_NUMERO = ${JSON.stringify(safeNumero)};
    const TODAY = new Date().toISOString().slice(0, 10);
    let currentTrousse = null;
    let activeTab = 'utilisation';
    let checks = {
      contenuComplet: true,
      peremptionConforme: true,
      bonEtat: true,
      idLisible: true
    };

    function escHtml(s) {
      return String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function normalizeText(s) {
      return String(s || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\\u0300-\\u036f]/g, '');
    }

    function fmtDate(iso) {
      if (!iso) return '—';
      const p = iso.split('-');
      if (p.length !== 3) return iso;
      return p[2] + '/' + p[1] + '/' + p[0];
    }

    function showFeedback(type, text) {
      const el = document.getElementById('feedback');
      el.className = 'alert show ' + (type === 'ok' ? 'alert-ok' : 'alert-err');
      el.textContent = text;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function hideFeedback() {
      document.getElementById('feedback').className = 'alert';
    }

    function statusBadgeClass(s) {
      const l = (s || '').toLowerCase();
      if (l.includes('réappro') || l.includes('perdue') || l.includes('détérior')) return 'b-danger';
      if (l.includes('contrôler')) return 'b-warn';
      if (l.includes('attribu')) return 'b-ok';
      return 'b-stock';
    }

    function renderTrousseHeader() {
      if (!currentTrousse) return;
      document.getElementById('topBadge').textContent = currentTrousse.numero;
      document.getElementById('tNumero').textContent = currentTrousse.numero;
      document.getElementById('tType').textContent = currentTrousse.type || 'Trousse de secours';
      document.getElementById('tAffecte').textContent = currentTrousse.affecte || 'En stock agence';
      document.getElementById('tDateAttrib').textContent = currentTrousse.dateAttribution
        ? 'Depuis le ' + fmtDate(currentTrousse.dateAttribution)
        : '';
      document.getElementById('tDernier').textContent = fmtDate(currentTrousse.dernierControle);
      document.getElementById('tProchain').textContent = fmtDate(currentTrousse.prochainControle);
      document.getElementById('tDerniereUtil').textContent = currentTrousse.derniereUtilisation
        ? fmtDate(currentTrousse.derniereUtilisation)
        : 'Aucune';

      const isIncomplete = (currentTrousse.complete || '').toLowerCase().includes('incompl');
      document.getElementById('tBadges').innerHTML =
        '<span class="badge ' + statusBadgeClass(currentTrousse.statut) + '">' + escHtml(currentTrousse.statut || 'Stock') + '</span>' +
        '<span class="badge ' + (isIncomplete ? 'b-danger-solid' : 'b-ok') + '">' + escHtml(currentTrousse.complete || 'Complète') + '</span>';

      const commentBox = document.getElementById('tCommentBox');
      if (currentTrousse.commentaire) {
        commentBox.className = 'note-box show' + (isIncomplete ? ' warn' : '');
        commentBox.innerHTML = '<strong>Dernière observation :</strong> ' + escHtml(currentTrousse.commentaire);
      } else {
        commentBox.className = 'note-box';
        commentBox.innerHTML = '';
      }
    }

    function showFormView() {
      document.getElementById('actionTabs').style.display = 'grid';
      document.getElementById('formContainer').style.display = 'block';
      document.getElementById('successCard').classList.remove('show');
    }

    function selectTab(tab) {
      activeTab = tab;
      showFormView();
      document.querySelectorAll('.tab-btn').forEach(btn => {
        const t = btn.getAttribute('data-tab');
        btn.classList.remove('active', 'tab-danger', 'tab-green');
        if (t === tab) {
          btn.classList.add('active');
          if (t === 'utilisation') btn.classList.add('tab-danger');
          if (t === 'controle') btn.classList.add('tab-green');
        }
      });
      renderForm();
    }

    function renderForm() {
      const c = document.getElementById('formContainer');
      if (activeTab === 'utilisation') {
        c.innerHTML =
          '<h3 class="form-title">⚠️ Déclarer une utilisation</h3>' +
          '<p class="form-sub">Signalez tout prélèvement dans la trousse afin d’assurer le réapprovisionnement rapide.</p>' +
          '<form id="actionForm">' +
            '<div class="field"><label>Date d’utilisation *</label><input type="date" id="fDate" value="' + TODAY + '" required /></div>' +
            '<div class="field"><label>Votre nom et prénom *</label><input type="text" id="fDeclarant" required placeholder="Ex : Prénom NOM" autocomplete="name" /></div>' +
            '<div class="field"><label>Consommables utilisés *</label><textarea id="fComment" required placeholder="Ex : 2 compresses stériles, 3 pansements, 1 dosette de sérum physiologique..."></textarea></div>' +
            '<button type="submit" class="submit-btn danger" id="submitBtn">Signaler l’utilisation</button>' +
          '</form>';
      } else if (activeTab === 'controle') {
        const rows = [
          ['contenuComplet', 'Contenu complet ?'],
          ['peremptionConforme', 'Dates de péremption conformes ?'],
          ['bonEtat', 'Bon état de la trousse ?'],
          ['idLisible', 'Identification / QR Code lisible ?']
        ];
        c.innerHTML =
          '<h3 class="form-title">✅ Contrôle annuel</h3>' +
          '<p class="form-sub">Vérifiez les 4 points réglementaires ci-dessous puis validez le contrôle.</p>' +
          '<form id="actionForm">' +
            '<div class="field"><label>Date du contrôle *</label><input type="date" id="fDate" value="' + TODAY + '" required /></div>' +
            '<div class="field"><label>Contrôlé par (Nom et prénom) *</label><input type="text" id="fDeclarant" required placeholder="Ex : Prénom NOM" autocomplete="name" /></div>' +
            rows.map(([k, lbl]) =>
              '<div class="check-row"><span>' + lbl + '</span><div class="yn-group">' +
                '<button type="button" class="yn-btn yes ' + (checks[k] ? 'selected' : '') + '" data-k="' + k + '" data-v="1">Oui</button>' +
                '<button type="button" class="yn-btn no ' + (!checks[k] ? 'selected' : '') + '" data-k="' + k + '" data-v="0">Non</button>' +
              '</div></div>'
            ).join('') +
            '<div class="field" style="margin-top:12px;"><label>Observations / Produits à remplacer</label><textarea id="fComment" placeholder="Rien à signaler ou détail des éléments manquants / périmés..."></textarea></div>' +
            '<button type="submit" class="submit-btn green" id="submitBtn">Valider le contrôle annuel</button>' +
          '</form>';
        c.querySelectorAll('.yn-btn').forEach(btn => {
          btn.addEventListener('click', () => {
            const k = btn.getAttribute('data-k');
            const prevDeclarant = (document.getElementById('fDeclarant') || {}).value || '';
            const prevComment = (document.getElementById('fComment') || {}).value || '';
            const prevDate = (document.getElementById('fDate') || {}).value || TODAY;
            checks[k] = btn.getAttribute('data-v') === '1';
            renderForm();
            if (document.getElementById('fDeclarant')) document.getElementById('fDeclarant').value = prevDeclarant;
            if (document.getElementById('fComment')) document.getElementById('fComment').value = prevComment;
            if (document.getElementById('fDate')) document.getElementById('fDate').value = prevDate;
          });
        });
      }

      const form = document.getElementById('actionForm');
      if (form) form.addEventListener('submit', handleSubmit);
    }

    async function handleSubmit(e) {
      e.preventDefault();
      hideFeedback();
      const btn = document.getElementById('submitBtn');
      const oldTxt = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Enregistrement en cours...';

      const payload = {
        action: activeTab,
        date: (document.getElementById('fDate') || {}).value || TODAY,
        commentaire: ((document.getElementById('fComment') || {}).value || '').trim(),
        declarant: ((document.getElementById('fDeclarant') || {}).value || '').trim()
      };
      if (activeTab === 'controle') {
        Object.assign(payload, checks);
      }

      try {
        const res = await fetch('/api/trousse/' + encodeURIComponent(currentTrousse.numero) + '/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Erreur lors de l’enregistrement.');
        }
        currentTrousse = data.trousse;
        renderTrousseHeader();

        // Masquer le questionnaire après validation (anti double-clic)
        document.getElementById('actionTabs').style.display = 'none';
        document.getElementById('formContainer').style.display = 'none';
        document.getElementById('successTitle').textContent =
          activeTab === 'utilisation' ? 'Utilisation enregistrée !' : 'Contrôle annuel validé !';
        document.getElementById('successText').textContent = data.message;
        document.getElementById('successRecap').innerHTML =
          '<div><strong>Trousse :</strong> ' + escHtml(currentTrousse.numero) + '</div>' +
          '<div><strong>Date :</strong> ' + escHtml(fmtDate(payload.date)) + '</div>' +
          (payload.declarant ? '<div><strong>Déclarant :</strong> ' + escHtml(payload.declarant) + '</div>' : '') +
          (payload.commentaire ? '<div><strong>Détail :</strong> ' + escHtml(payload.commentaire) + '</div>' : '');
        document.getElementById('successCard').classList.add('show');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch (err) {
        const isNetworkErr = !navigator.onLine || (err && err.name === 'TypeError');
        if (isNetworkErr && gfEnqueueOfflineTrousse(currentTrousse.numero, payload)) {
          document.getElementById('actionTabs').style.display = 'none';
          document.getElementById('formContainer').style.display = 'none';
          document.getElementById('successTitle').textContent = '📶 Enregistré hors connexion';
          document.getElementById('successText').textContent =
            'Pas de réseau : votre déclaration pour ' + currentTrousse.numero +
            ' est sauvegardée sur votre téléphone et partira automatiquement dès le retour de la 4G/Wi-Fi.';
          document.getElementById('successRecap').innerHTML =
            '<div><strong>Trousse :</strong> ' + escHtml(currentTrousse.numero) + '</div>' +
            '<div><strong>Date :</strong> ' + escHtml(fmtDate(payload.date)) + '</div>';
          document.getElementById('successCard').classList.add('show');
          gfRenderTrousseOfflineBar();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        } else {
          showFeedback('err', '❌ ' + (err.message || 'Erreur réseau.'));
        }
      } finally {
        btn.disabled = false;
        btn.textContent = oldTxt;
      }
    }

    async function init() {
      const params = new URLSearchParams(window.location.search);
      const numero = (params.get('n') || INITIAL_NUMERO || '').trim().toUpperCase();

      document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => selectTab(btn.getAttribute('data-tab')));
      });

      if (!numero) {
        try {
          const res = await fetch('/api/trousses');
          const data = await res.json();
          document.getElementById('loaderCard').style.display = 'none';
          document.getElementById('pickerSection').style.display = 'block';
          const list = document.getElementById('pickerList');
          if (!data.ok || !data.trousses || data.trousses.length === 0) {
            list.innerHTML = '<p style="color:#64748B;font-size:13px;">Aucune trousse disponible.</p>';
            return;
          }
          list.innerHTML = data.trousses.map(t =>
            '<a class="picker-item" href="/trousse?n=' + encodeURIComponent(t.numero) + '">' +
              '<div><strong>' + escHtml(t.numero) + '</strong><div style="font-size:11px;color:#64748B;">' + escHtml(t.affecte || 'En stock agence') + '</div></div>' +
              '<span class="badge ' + statusBadgeClass(t.statut) + '">' + escHtml(t.statut || 'Stock') + '</span>' +
            '</a>'
          ).join('');
        } catch (err) {
          document.getElementById('loaderCard').style.display = 'none';
          showFeedback('err', 'Impossible de charger la liste des trousses.');
        }
        return;
      }

      try {
        const res = await fetch('/api/trousse/' + encodeURIComponent(numero));
        const data = await res.json();
        document.getElementById('loaderCard').style.display = 'none';
        if (!res.ok || !data.ok) {
          showFeedback('err', data.error || 'Trousse introuvable.');
          return;
        }
        currentTrousse = data.trousse;

        document.getElementById('trousseSection').style.display = 'block';
        document.getElementById('resetFormBtn').addEventListener('click', () => {
          hideFeedback();
          selectTab(activeTab);
        });
        renderTrousseHeader();
        selectTab('utilisation');
      } catch (err) {
        document.getElementById('loaderCard').style.display = 'none';
        showFeedback('err', 'Erreur de chargement de la trousse ' + numero + '.');
      }
    }

    // Mode hors-ligne léger pour les locaux techniques sans réseau 4G
    const TROUSSE_OFFLINE_KEY = 'gf_trousse_offline_queue_v1';
    function gfReadTrousseQueue() {
      try {
        const arr = JSON.parse(localStorage.getItem(TROUSSE_OFFLINE_KEY) || '[]');
        return Array.isArray(arr) ? arr : [];
      } catch { return []; }
    }
    function gfWriteTrousseQueue(list) {
      try { localStorage.setItem(TROUSSE_OFFLINE_KEY, JSON.stringify(list)); return true; } catch { return false; }
    }
    function gfEnqueueOfflineTrousse(numero, payloadObj) {
      const q = gfReadTrousseQueue();
      q.push({ numero, payload: payloadObj, savedAt: new Date().toISOString() });
      return gfWriteTrousseQueue(q);
    }
    function gfRenderTrousseOfflineBar(okMsg) {
      const q = gfReadTrousseQueue();
      let bar = document.getElementById('gfTrousseOfflineBar');
      if (q.length === 0 && !okMsg) { if (bar) bar.remove(); return; }
      if (!bar) {
        bar = document.createElement('div');
        bar.id = 'gfTrousseOfflineBar';
        bar.style.cssText = 'position:sticky;top:0;z-index:900;margin:0 0 10px 0;padding:10px 14px;border-radius:12px;font-size:12.5px;font-weight:700;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;box-shadow:0 4px 14px rgba(15,23,42,0.12);';
        document.body.insertBefore(bar, document.body.firstChild);
      }
      if (okMsg) {
        bar.style.background = '#ECFDF5';
        bar.style.border = '1.5px solid #A7F3D0';
        bar.style.color = '#065F46';
        bar.innerHTML = '<span>✅ ' + escHtml(okMsg) + '</span>';
        setTimeout(() => { if (gfReadTrousseQueue().length === 0) gfRenderTrousseOfflineBar(); }, 4500);
        return;
      }
      bar.style.background = '#FFFBEB';
      bar.style.border = '1.5px solid #FDE68A';
      bar.style.color = '#92400E';
      bar.innerHTML =
        '<span>📶 ' + q.length + ' déclaration(s) trousse en attente de réseau</span>' +
        '<button type="button" id="gfSyncTrousseBtn" style="padding:5px 10px;border-radius:8px;border:none;background:#D97706;color:#fff;font-size:11.5px;font-weight:800;cursor:pointer;">Envoyer maintenant</button>';
      const b = document.getElementById('gfSyncTrousseBtn');
      if (b) b.onclick = () => gfFlushTrousseQueue();
    }
    let gfFlushingTrousse = false;
    async function gfFlushTrousseQueue() {
      if (gfFlushingTrousse || !navigator.onLine) { gfRenderTrousseOfflineBar(); return; }
      const q = gfReadTrousseQueue();
      if (q.length === 0) { gfRenderTrousseOfflineBar(); return; }
      gfFlushingTrousse = true;
      const remaining = [];
      let synced = 0;
      for (const item of q) {
        try {
          const r = await fetch('/api/trousse/' + encodeURIComponent(item.numero) + '/action', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(item.payload),
          });
          const j = await r.json().catch(() => ({}));
          if (r.ok && j.ok) synced++;
          else if (r.status >= 400 && r.status < 500) { /* ignore invalid */ }
          else remaining.push(item);
        } catch {
          remaining.push(item);
        }
      }
      gfWriteTrousseQueue(remaining);
      gfFlushingTrousse = false;
      if (synced > 0 && remaining.length === 0) {
        gfRenderTrousseOfflineBar(synced + ' déclaration(s) hors-ligne synchronisée(s) !');
      } else {
        gfRenderTrousseOfflineBar();
      }
    }
    window.addEventListener('online', () => { void gfFlushTrousseQueue(); });
    void gfFlushTrousseQueue();

    init();
  </script>
</body>
</html>`;
}

troussesPublicRouter.get('/trousse', (req: Request, res: Response) => {
  const numero = String(req.query.n || '').trim();
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(200).send(renderTroussePageHtml(numero));
});

troussesPublicRouter.get('/trousse/:numero', (req: Request, res: Response) => {
  const numero = String(req.params.numero || '').trim();
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(200).send(renderTroussePageHtml(numero));
});
