import { Router, Request, Response } from 'express';
import { mondayGraphQL } from '../services/monday';
import { sendCustomHtmlEmail } from '../services/brevo';
import { getSecret } from '../config/secrets';
import { logger } from '../utils/logger';

export const sanitairePublicRouter = Router();

// Tableaux de TEST dédiés dans l'espace "Guillaume TEST" (7890396) -> dossier "🧪 Test Tournée Sanitaire" (3540501)
const BOARD_SITES_ID = '5110133797';
const BOARD_PASSAGES_ID = '5110133798';
const BOARD_ANOMALIES_ID = '5110133801';

const SITE_COL = {
  code: 'text_mma1pys9',
  secteur: 'color_mma175ke',
  ordre: 'numeric_mma1b9mw',
  statut: 'color_mma1tf85',
  saison: 'color_mma1kff2',
  passagesJour: 'color_mma165gg',
  creneau: 'color_mma1xqn6',
  joursActifs: 'text_mma1qtsb',
  tel02: 'text_mma199xd',
  emailClient: 'text_mma1kt4m',
  consigne: 'text_mma1fxb4',
  dernierPassage: 'text_mma16wfx',
  remarqueDernier: 'long_text_mma1ts3m',
  lienQr: 'link_mma118mb',
} as const;

const PASSAGE_COL = {
  code: 'text_mma1r738',
  sanitaire: 'text_mma1tqr0',
  secteur: 'color_mma1fzck',
  date: 'date_mma1aqt0',
  heure: 'text_mma1trvw',
  passage: 'color_mma1sk2d',
  salarie: 'text_mma19eqs',
  resultat: 'color_mma1vegs',
  anomalies: 'text_mma1kwmw',
  sdf: 'boolean_mma16gg9',
  tag: 'boolean_mma1fft9',
  ferme: 'boolean_mma1ztx1',
  commentaire: 'long_text_mma1z6e0',
  photo: 'file_mma152qt',
} as const;

const ANOMALY_COL = {
  code: 'text_mma1v31p',
  sanitaire: 'text_mma1v8cd',
  secteur: 'color_mma1rrn',
  type: 'color_mma1gtst',
  detail: 'text_mma1mx1m',
  statut: 'color_mma1v2qb',
  date: 'date_mma1ypnr',
  heure: 'text_mma1v7xw',
  salarie: 'text_mma18hs4',
  commentaire: 'long_text_mma1yg47',
  photo: 'file_mma1ha5r',
} as const;

const TOP_6_PRIORITIES = [
  '1. Cuvette, abattant, urinoir & chasse d’eau propres et fonctionnels',
  '2. Lavabo, robinetterie, miroir & sèche-mains impeccables',
  '3. Consommables réapprovisionnés (papier toilette, savon, sacs)',
  '4. Sols balayés, lavés et sans flaques (sécurité glissade)',
  '5. Poubelles vidées, parois & poignées désinfectées (zéro odeur)',
  '6. Sécurité & accès vérifiés (éclairage, serrure PMR, zéro tag / dégradation)',
];

interface MondayRawItem {
  id: string;
  name: string;
  column_values: Array<{ id: string; text?: string | null; value?: string | null }>;
}

export interface SanitaireSiteDto {
  id: string;
  code: string;
  name: string;
  secteur: string;
  ordre: number;
  statut: string;
  saison: string;
  passagesJour: number;
  passagesJourLabel: string;
  creneau: string;
  joursActifs: string;
  tel02: string;
  emailClient: string;
  consigne: string;
  dernierPassage: string;
  remarqueDernier: string;
}

export interface SanitairePassageDto {
  id: string;
  code: string;
  sanitaire: string;
  secteur: string;
  date: string;
  heure: string;
  passageNum: number;
  passageLabel: string;
  salarie: string;
  resultat: string;
  anomalies: string;
  sdf: boolean;
  tag: boolean;
  ferme: boolean;
  commentaire: string;
}

function getParisNow(): { isoDate: string; displayDate: string; hhmm: string; minutesOfDay: number } {
  const now = new Date();
  const fmtDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const fmtTime = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const isoDate = fmtDate.format(now); // YYYY-MM-DD
  const hhmm = fmtTime.format(now).replace('h', ':'); // HH:MM
  const [y, m, d] = isoDate.split('-');
  const [hh, mm] = hhmm.split(':').map(Number);
  return {
    isoDate,
    displayDate: `${d}/${m}/${y}`,
    hhmm,
    minutesOfDay: (hh || 0) * 60 + (mm || 0),
  };
}

function parseMinutes(hhmm: string): number | null {
  const m = String(hhmm || '').match(/(\d{1,2})\s*[:hH]\s*(\d{2})/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function escapeHtml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parsePassagesCount(label: string): number {
  const m = String(label || '').match(/(\d)/);
  return m ? Math.min(3, Math.max(1, Number(m[1]))) : 1;
}

function passageLabelFromNum(num: number): '1er passage' | '2e passage' | '3e passage' {
  if (num <= 1) return '1er passage';
  if (num === 2) return '2e passage';
  return '3e passage';
}

function mapRawSite(it: MondayRawItem): SanitaireSiteDto {
  const m = new Map<string, string>();
  for (const cv of it.column_values || []) {
    m.set(cv.id, (cv.text || '').trim());
  }
  const passagesLabel = m.get(SITE_COL.passagesJour) || '1 passage';
  return {
    id: String(it.id),
    code: (m.get(SITE_COL.code) || '').toUpperCase(),
    name: (it.name || '').trim(),
    secteur: m.get(SITE_COL.secteur) || 'Saint-Nazaire',
    ordre: Number(m.get(SITE_COL.ordre) || '99') || 99,
    statut: m.get(SITE_COL.statut) || 'Actif',
    saison: m.get(SITE_COL.saison) || "Toute l'année",
    passagesJour: parsePassagesCount(passagesLabel),
    passagesJourLabel: passagesLabel,
    creneau: m.get(SITE_COL.creneau) || 'Matin',
    joursActifs: m.get(SITE_COL.joursActifs) || 'Lun,Mar,Mer,Jeu,Ven,Sam,Dim',
    tel02: m.get(SITE_COL.tel02) || '',
    emailClient: m.get(SITE_COL.emailClient) || '',
    consigne: m.get(SITE_COL.consigne) || '',
    dernierPassage: m.get(SITE_COL.dernierPassage) || '',
    remarqueDernier: m.get(SITE_COL.remarqueDernier) || '',
  };
}

function mapRawPassage(it: MondayRawItem): SanitairePassageDto {
  const m = new Map<string, string>();
  for (const cv of it.column_values || []) {
    m.set(cv.id, (cv.text || '').trim());
  }
  const pLabel = m.get(PASSAGE_COL.passage) || '1er passage';
  const pNum = pLabel.startsWith('3') ? 3 : pLabel.startsWith('2') ? 2 : 1;
  return {
    id: String(it.id),
    code: (m.get(PASSAGE_COL.code) || '').toUpperCase(),
    sanitaire: m.get(PASSAGE_COL.sanitaire) || it.name,
    secteur: m.get(PASSAGE_COL.secteur) || '',
    date: m.get(PASSAGE_COL.date) || '',
    heure: m.get(PASSAGE_COL.heure) || '',
    passageNum: pNum,
    passageLabel: pLabel,
    salarie: m.get(PASSAGE_COL.salarie) || '',
    resultat: m.get(PASSAGE_COL.resultat) || 'RAS',
    anomalies: m.get(PASSAGE_COL.anomalies) || '',
    sdf: (m.get(PASSAGE_COL.sdf) || '').toLowerCase() === 'v',
    tag: (m.get(PASSAGE_COL.tag) || '').toLowerCase() === 'v',
    ferme: (m.get(PASSAGE_COL.ferme) || '').toLowerCase() === 'v',
    commentaire: m.get(PASSAGE_COL.commentaire) || '',
  };
}

async function fetchAllSites(): Promise<SanitaireSiteDto[]> {
  const data = await mondayGraphQL<{
    boards: Array<{ items_page?: { items?: MondayRawItem[] } }>;
  }>(
    `query ($boardId: [ID!]!) {
      boards(ids: $boardId) {
        items_page(limit: 500) {
          items { id name column_values { id text } }
        }
      }
    }`,
    { boardId: [BOARD_SITES_ID] }
  );
  const items = data.boards?.[0]?.items_page?.items || [];
  return items
    .map(mapRawSite)
    .sort((a, b) => a.secteur.localeCompare(b.secteur, 'fr') || a.ordre - b.ordre || a.code.localeCompare(b.code));
}

async function fetchRecentPassages(): Promise<SanitairePassageDto[]> {
  const data = await mondayGraphQL<{
    boards: Array<{ items_page?: { items?: MondayRawItem[] } }>;
  }>(
    `query ($boardId: [ID!]!) {
      boards(ids: $boardId) {
        items_page(limit: 500) {
          items { id name column_values { id text } }
        }
      }
    }`,
    { boardId: [BOARD_PASSAGES_ID] }
  );
  const items = data.boards?.[0]?.items_page?.items || [];
  return items.map(mapRawPassage);
}

async function uploadBase64PhotoToMonday(params: {
  itemId: string;
  columnId: string;
  dataUrl: string;
  fileName: string;
}): Promise<boolean> {
  try {
    const match = String(params.dataUrl || '').match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!match) return false;
    const mime = match[1];
    const base64 = match[2];
    const buffer = Buffer.from(base64, 'base64');
    if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) return false;

    const token = getSecret('MONDAY_API_TOKEN');
    const form = new FormData();
    const mutation = `mutation ($file: File!) { add_file_to_column(item_id: ${Number(params.itemId)}, column_id: "${params.columnId}", file: $file) { id } }`;
    form.append('query', mutation);
    form.append('map', JSON.stringify({ image: 'variables.file' }));
    form.append('image', new Blob([buffer], { type: mime }), params.fileName);

    const resp = await fetch('https://api.monday.com/v2/file', {
      method: 'POST',
      headers: {
        Authorization: token,
        'API-Version': '2024-10',
      },
      body: form,
    });
    if (!resp.ok) {
      logger.warn('Échec upload photo Monday sanitaire', { status: resp.status, itemId: params.itemId });
      return false;
    }
    return true;
  } catch (err) {
    logger.warn('Exception upload photo Monday sanitaire', { err: String(err) });
    return false;
  }
}

// ============================================================================
// API JSON PUBLIQUE (mobile QR + Hub Global TEST)
// ============================================================================

sanitairePublicRouter.get('/api/sanitaire/overview', async (_req: Request, res: Response) => {
  try {
    const { isoDate, displayDate, hhmm } = getParisNow();
    const [sites, passages] = await Promise.all([fetchAllSites(), fetchRecentPassages()]);
    const todayPassages = passages.filter((p) => p.date === isoDate);
    return res.status(200).json({
      ok: true,
      today: { isoDate, displayDate, hhmm },
      sites,
      todayPassages,
      top6: TOP_6_PRIORITIES,
    });
  } catch (err: any) {
    logger.error('Erreur GET /api/sanitaire/overview', { message: err?.message });
    return res.status(500).json({ ok: false, error: 'Impossible de charger la tournée sanitaire.' });
  }
});

sanitairePublicRouter.get('/api/sanitaire/site/:code', async (req: Request, res: Response) => {
  try {
    const cleanCode = String(req.params.code || '').trim().toUpperCase();
    const { isoDate, displayDate, hhmm, minutesOfDay } = getParisNow();
    const [sites, passages] = await Promise.all([fetchAllSites(), fetchRecentPassages()]);

    const site = sites.find((s) => s.code === cleanCode);
    if (!site) {
      return res.status(404).json({ ok: false, error: `Sanitaire « ${cleanCode} » introuvable.` });
    }

    const todayPassages = passages.filter((p) => p.date === isoDate);
    const siteTodayPassages = todayPassages
      .filter((p) => p.code === site.code)
      .sort((a, b) => a.passageNum - b.passageNum);

    const nextPassageNum = Math.min(3, siteTodayPassages.length + 1);
    const nextPassageLabel = passageLabelFromNum(nextPassageNum);

    // Protection anti-double scan accidentel < 15 minutes
    let recentScanWarning: string | null = null;
    if (siteTodayPassages.length > 0) {
      const last = siteTodayPassages[siteTodayPassages.length - 1];
      const lastMin = parseMinutes(last.heure);
      if (lastMin !== null && Math.abs(minutesOfDay - lastMin) < 15) {
        recentScanWarning = `Attention : un scan (« ${last.passageLabel} » par ${last.salarie || 'un agent'}) a déjà été enregistré il y a moins de 15 min à ${last.heure}.`;
      }
    }

    // Progression du secteur aujourd'hui (sites actifs, hors "Été uniquement" en hiver par défaut mais visible)
    const sectorActiveSites = sites.filter(
      (s) => s.secteur === site.secteur && s.statut === 'Actif'
    );
    const doneCodes = new Set(todayPassages.map((p) => p.code));
    const doneCount = sectorActiveSites.filter((s) => doneCodes.has(s.code)).length;
    const missingSites = sectorActiveSites.filter((s) => !doneCodes.has(s.code));

    // Prochain sanitaire recommandé dans la boucle (après l'ordre du site actuel)
    const remainingAfter = missingSites.filter((s) => s.code !== site.code);
    const nextInLoop =
      remainingAfter.find((s) => s.ordre > site.ordre) || remainingAfter[0] || null;

    return res.status(200).json({
      ok: true,
      today: { isoDate, displayDate, hhmm },
      site,
      siteTodayPassages,
      nextPassageNum,
      nextPassageLabel,
      alreadyCompletedAllPasses: siteTodayPassages.length >= 3,
      recentScanWarning,
      sectorProgress: {
        secteur: site.secteur,
        doneCount,
        totalCount: sectorActiveSites.length,
        missingCount: missingSites.length,
        nextSite: nextInLoop ? { code: nextInLoop.code, name: nextInLoop.name, ordre: nextInLoop.ordre, consigne: nextInLoop.consigne } : null,
      },
      top6: TOP_6_PRIORITIES,
    });
  } catch (err: any) {
    logger.error('Erreur GET /api/sanitaire/site/:code', { message: err?.message });
    return res.status(500).json({ ok: false, error: 'Service momentanément indisponible.' });
  }
});

sanitairePublicRouter.post('/api/sanitaire/site/:code/submit', async (req: Request, res: Response) => {
  try {
    const cleanCode = String(req.params.code || '').trim().toUpperCase();
    const { isoDate, displayDate, hhmm } = getParisNow();
    const [sites, passages] = await Promise.all([fetchAllSites(), fetchRecentPassages()]);

    const site = sites.find((s) => s.code === cleanCode);
    if (!site) {
      return res.status(404).json({ ok: false, error: `Sanitaire « ${cleanCode} » introuvable.` });
    }

    const body = req.body || {};
    const salarie = String(body.salarie || '').trim();
    if (!salarie) {
      return res.status(400).json({ ok: false, error: 'Merci d’indiquer votre Nom et Prénom.' });
    }

    const siteTodayPassages = passages.filter((p) => p.date === isoDate && p.code === site.code);
    const requestedPass = Number(body.passageNum || 0);
    const passageNum =
      requestedPass >= 1 && requestedPass <= 3
        ? requestedPass
        : Math.min(3, siteTodayPassages.length + 1);
    const passageLabel = passageLabelFromNum(passageNum);

    const anomaliesArr: string[] = Array.isArray(body.anomalies)
      ? body.anomalies.map((x: unknown) => String(x || '').trim()).filter(Boolean)
      : [];
    const presenceSdf = Boolean(body.presenceSdf);
    const tagSignale = Boolean(body.tagSignale);
    const tagTaille = String(body.tagTaille || '').trim();
    const tagEmplacement = String(body.tagEmplacement || '').trim();
    const tagInfo = String(body.tagInfo || '').trim();
    const ferme = Boolean(body.ferme);
    const fermetureMotif = String(body.fermetureMotif || '').trim();
    const commentaire = String(body.commentaire || '').trim();
    const photoBase64 = typeof body.photoBase64 === 'string' ? body.photoBase64 : '';

    if (ferme && !fermetureMotif) {
      return res.status(400).json({ ok: false, error: 'Merci de préciser le motif de fermeture.' });
    }

    const tagSummary = tagSignale
      ? `TAG (${[tagTaille, tagEmplacement, tagInfo].filter(Boolean).join(' · ') || 'Signalé'})`
      : '';
    const anomaliesText = [
      ...anomaliesArr,
      ...(presenceSdf ? ['Présence SDF'] : []),
      ...(tagSummary ? [tagSummary] : []),
      ...(ferme ? [`FERMETURE : ${fermetureMotif}`] : []),
    ].join(' | ');

    let resultat: 'RAS' | 'Anomalie' | 'Tag signalé' | 'Présence SDF' | 'Fermé' = 'RAS';
    if (ferme) resultat = 'Fermé';
    else if (anomaliesArr.length > 0) resultat = 'Anomalie';
    else if (tagSignale) resultat = 'Tag signalé';
    else if (presenceSdf) resultat = 'Présence SDF';

    // 1. Créer la ligne d'historique FO-COMMU003 dans Board 2 (5110133798)
    const passageName = `${site.name} — ${displayDate} ${hhmm} (${passageLabel})`;
    const passageCols: Record<string, unknown> = {
      [PASSAGE_COL.code]: site.code,
      [PASSAGE_COL.sanitaire]: site.name,
      [PASSAGE_COL.secteur]: { label: site.secteur },
      [PASSAGE_COL.date]: { date: isoDate },
      [PASSAGE_COL.heure]: hhmm,
      [PASSAGE_COL.passage]: { label: passageLabel },
      [PASSAGE_COL.salarie]: salarie,
      [PASSAGE_COL.resultat]: { label: resultat },
      [PASSAGE_COL.anomalies]: anomaliesText || 'RAS',
      [PASSAGE_COL.sdf]: presenceSdf ? { checked: 'true' } : null,
      [PASSAGE_COL.tag]: tagSignale ? { checked: 'true' } : null,
      [PASSAGE_COL.ferme]: ferme ? { checked: 'true' } : null,
      [PASSAGE_COL.commentaire]: commentaire ? { text: commentaire } : null,
    };

    const createdPassage = await mondayGraphQL<{ create_item?: { id: string } }>(
      `mutation ($boardId: ID!, $name: String!, $cols: JSON!) {
        create_item(board_id: $boardId, item_name: $name, column_values: $cols, create_labels_if_missing: true) { id }
      }`,
      {
        boardId: BOARD_PASSAGES_ID,
        name: passageName.slice(0, 240),
        cols: JSON.stringify(passageCols),
      }
    );
    const passageItemId = createdPassage.create_item?.id || '';

    // 2. Mettre à jour "Dernier passage" & "Remarque dernier passage" sur Board 1 (5110133797)
    const dernierLabel = `${displayDate} ${hhmm} · ${passageLabel} · ${resultat} (${salarie})`;
    const remarquePourSuivant = [
      anomaliesText && anomaliesText !== 'RAS' ? `[${resultat}] ${anomaliesText}` : '',
      commentaire,
    ]
      .filter(Boolean)
      .join(' — ');

    await mondayGraphQL(
      `mutation ($boardId: ID!, $itemId: ID!, $cols: JSON!) {
        change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $cols) { id }
      }`,
      {
        boardId: BOARD_SITES_ID,
        itemId: site.id,
        cols: JSON.stringify({
          [SITE_COL.dernierPassage]: dernierLabel,
          [SITE_COL.remarqueDernier]: { text: remarquePourSuivant || `RAS (${displayDate} ${hhmm})` },
        }),
      }
    );

    // 3. Si anomalie / tag / SDF / fermeture -> créer une fiche dans Board 3 (5110133801)
    let anomalyItemId = '';
    let closureEmailSent = false;
    const hasIncident = ferme || anomaliesArr.length > 0 || tagSignale || presenceSdf;

    if (hasIncident) {
      const incidentType: 'Fermeture' | 'Anomalie' | 'Tag' | 'Présence SDF' = ferme
        ? 'Fermeture'
        : anomaliesArr.length > 0
          ? 'Anomalie'
          : tagSignale
            ? 'Tag'
            : 'Présence SDF';

      // Si fermeture + emailClient configuré -> envoi immédiat Brevo à l'instant T !
      if (ferme && site.emailClient && site.emailClient.includes('@')) {
        try {
          const attachments: Array<{ name: string; content: string }> = [];
          const photoMatch = photoBase64.match(/^data:image\/([a-zA-Z0-9.+-]+);base64,(.+)$/);
          if (photoMatch) {
            attachments.push({
              name: `fermeture_${site.code}_${isoDate}.${photoMatch[1] === 'png' ? 'png' : 'jpg'}`,
              content: photoMatch[2],
            });
          }
          const html = `
            <div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;border:1px solid #E2E8F0;border-radius:14px;overflow:hidden;">
              <div style="background:#B91C1C;color:#fff;padding:18px 22px;">
                <div style="font-size:12px;text-transform:uppercase;letter-spacing:1px;opacity:0.9;">Alerte Instant T — Groupe Facility [TEST]</div>
                <h2 style="margin:6px 0 0;font-size:20px;">🚨 Fermeture de sanitaire signalée</h2>
              </div>
              <div style="padding:20px 22px;color:#0F172A;font-size:14px;line-height:1.5;">
                <p style="margin-top:0;">Bonjour,</p>
                <p>Notre agent en tournée vient de procéder à la <strong>fermeture temporaire</strong> du sanitaire suivant :</p>
                <table style="width:100%;border-collapse:collapse;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;margin:14px 0;">
                  <tr><td style="padding:8px 12px;font-weight:700;color:#475569;width:38%;">Sanitaire</td><td style="padding:8px 12px;font-weight:700;">${escapeHtml(site.name)} (${escapeHtml(site.code)})</td></tr>
                  <tr><td style="padding:8px 12px;font-weight:700;color:#475569;">Secteur / Client</td><td style="padding:8px 12px;">${escapeHtml(site.secteur)}</td></tr>
                  <tr><td style="padding:8px 12px;font-weight:700;color:#475569;">Date &amp; Heure</td><td style="padding:8px 12px;">${escapeHtml(displayDate)} à ${escapeHtml(hhmm)} (${escapeHtml(passageLabel)})</td></tr>
                  <tr><td style="padding:8px 12px;font-weight:700;color:#475569;">Motif de fermeture</td><td style="padding:8px 12px;color:#B91C1C;font-weight:700;">${escapeHtml(fermetureMotif)}</td></tr>
                  <tr><td style="padding:8px 12px;font-weight:700;color:#475569;">Agent intervenant</td><td style="padding:8px 12px;">${escapeHtml(salarie)}</td></tr>
                  ${commentaire ? `<tr><td style="padding:8px 12px;font-weight:700;color:#475569;">Observations</td><td style="padding:8px 12px;">${escapeHtml(commentaire)}</td></tr>` : ''}
                </table>
                ${attachments.length > 0 ? '<p style="font-size:13px;color:#0369A1;">📎 Une photo justificative prise sur place est jointe à cet e-mail.</p>' : ''}
                <p style="font-size:12px;color:#64748B;margin-bottom:0;">Message automatique envoyé depuis le Hub Tournée Sanitaire (TEST) — Groupe Facility.</p>
              </div>
            </div>`;
          await sendCustomHtmlEmail({
            toEmail: site.emailClient,
            subject: `🚨 [TEST] Fermeture sanitaire : ${site.name} (${site.secteur}) — ${displayDate} ${hhmm}`,
            htmlContent: html,
            tags: ['tournee-sanitaire-test', 'fermeture-instant-t'],
            attachment: attachments,
          });
          closureEmailSent = true;
        } catch (mailErr) {
          logger.warn('Échec envoi mail fermeture sanitaire', { err: String(mailErr) });
        }
      }

      const anomCols: Record<string, unknown> = {
        [ANOMALY_COL.code]: site.code,
        [ANOMALY_COL.sanitaire]: site.name,
        [ANOMALY_COL.secteur]: { label: site.secteur },
        [ANOMALY_COL.type]: { label: incidentType },
        [ANOMALY_COL.detail]: anomaliesText.slice(0, 240),
        [ANOMALY_COL.statut]: { label: closureEmailSent ? 'Client prévenu' : 'Nouveau' },
        [ANOMALY_COL.date]: { date: isoDate },
        [ANOMALY_COL.heure]: hhmm,
        [ANOMALY_COL.salarie]: salarie,
        [ANOMALY_COL.commentaire]: commentaire ? { text: commentaire } : null,
      };

      const createdAnom = await mondayGraphQL<{ create_item?: { id: string } }>(
        `mutation ($boardId: ID!, $name: String!, $cols: JSON!) {
          create_item(board_id: $boardId, item_name: $name, column_values: $cols, create_labels_if_missing: true) { id }
        }`,
        {
          boardId: BOARD_ANOMALIES_ID,
          name: `[${incidentType}] ${site.name} — ${displayDate} ${hhmm}`.slice(0, 240),
          cols: JSON.stringify(anomCols),
        }
      );
      anomalyItemId = createdAnom.create_item?.id || '';
    }

    // 4. Upload photo dans Monday (en parallèle sur le Passage et sur l'Anomalie si présente)
    let photoUploaded = false;
    if (photoBase64 && passageItemId) {
      const fileName = `sanitaire_${site.code}_${isoDate}_${hhmm.replace(':', 'h')}.jpg`;
      const uploads = [
        uploadBase64PhotoToMonday({
          itemId: passageItemId,
          columnId: PASSAGE_COL.photo,
          dataUrl: photoBase64,
          fileName,
        }),
      ];
      if (anomalyItemId) {
        uploads.push(
          uploadBase64PhotoToMonday({
            itemId: anomalyItemId,
            columnId: ANOMALY_COL.photo,
            dataUrl: photoBase64,
            fileName,
          })
        );
      }
      const results = await Promise.all(uploads);
      photoUploaded = results.some(Boolean);
    }

    // Recalculer la progression du secteur après enregistrement
    const sectorActiveSites = sites.filter((s) => s.secteur === site.secteur && s.statut === 'Actif');
    const doneCodes = new Set(passages.filter((p) => p.date === isoDate).map((p) => p.code));
    doneCodes.add(site.code);
    const missingSites = sectorActiveSites.filter((s) => !doneCodes.has(s.code));
    const nextInLoop =
      missingSites.find((s) => s.ordre > site.ordre) || missingSites[0] || null;

    return res.status(200).json({
      ok: true,
      passageItemId,
      anomalyItemId: anomalyItemId || null,
      passageLabel,
      resultat,
      date: displayDate,
      heure: hhmm,
      photoUploaded,
      closureEmailSent,
      tel02: site.tel02,
      sectorProgress: {
        secteur: site.secteur,
        doneCount: sectorActiveSites.length - missingSites.length,
        totalCount: sectorActiveSites.length,
        missingCount: missingSites.length,
        missingSites: missingSites.map((s) => ({ code: s.code, name: s.name })),
        nextSite: nextInLoop ? { code: nextInLoop.code, name: nextInLoop.name, ordre: nextInLoop.ordre } : null,
      },
    });
  } catch (err: any) {
    logger.error('Erreur POST /api/sanitaire/site/:code/submit', { message: err?.message });
    return res.status(500).json({ ok: false, error: 'Impossible d’enregistrer le passage. Réessayez.' });
  }
});

sanitairePublicRouter.post('/api/sanitaire/tour/report', async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const secteurs: string[] = Array.isArray(body.secteurs) && body.secteurs.length > 0
      ? body.secteurs.map((s: unknown) => String(s || '').trim()).filter(Boolean)
      : [];
    const overrideEmail = String(body.toEmail || '').trim();
    const salarie = String(body.salarie || '').trim() || 'Équipe terrain';
    const saison = String(body.saison || 'Hiver');
    const { isoDate, displayDate, hhmm } = getParisNow();

    const [sites, passages] = await Promise.all([fetchAllSites(), fetchRecentPassages()]);
    const todayPassages = passages.filter((p) => p.date === isoDate);

    const targetSecteurs = secteurs.length > 0
      ? secteurs
      : Array.from(new Set(sites.map((s) => s.secteur)));

    const sentReports: Array<{ secteur: string; toEmail: string; done: number; total: number; anomalies: number }> = [];

    for (const sec of targetSecteurs) {
      const secSites = sites.filter(
        (s) =>
          s.secteur === sec &&
          s.statut === 'Actif' &&
          (saison === 'Été' ? s.saison !== 'Hiver uniquement' : s.saison !== 'Été uniquement')
      );
      if (secSites.length === 0) continue;

      const secPassages = todayPassages.filter((p) => p.secteur === sec);
      const doneSet = new Set(secPassages.map((p) => p.code));
      const missing = secSites.filter((s) => !doneSet.has(s.code));
      const anomalies = secPassages.filter((p) => p.resultat !== 'RAS');

      const toEmail = overrideEmail || secSites.find((s) => s.emailClient.includes('@'))?.emailClient || '';
      if (!toEmail) continue;

      const rowsHtml = secPassages
        .sort((a, b) => a.heure.localeCompare(b.heure))
        .map(
          (p) => `
          <tr>
            <td style="padding:8px 10px;border-bottom:1px solid #E2E8F0;font-weight:700;">${escapeHtml(p.sanitaire)}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #E2E8F0;">${escapeHtml(p.passageLabel)}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #E2E8F0;">${escapeHtml(p.heure)}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #E2E8F0;">${escapeHtml(p.salarie)}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #E2E8F0;font-weight:700;color:${p.resultat === 'RAS' ? '#047857' : p.resultat === 'Fermé' ? '#B91C1C' : '#B45309'};">${escapeHtml(p.resultat)}</td>
            <td style="padding:8px 10px;border-bottom:1px solid #E2E8F0;font-size:12px;">${escapeHtml(p.anomalies)}${p.commentaire ? ' — ' + escapeHtml(p.commentaire) : ''}</td>
          </tr>`
        )
        .join('');

      const html = `
        <div style="font-family:Arial,Helvetica,sans-serif;max-width:720px;margin:0 auto;border:1px solid #E2E8F0;border-radius:14px;overflow:hidden;">
          <div style="background:linear-gradient(135deg,#0B2D48,#0097D7);color:#fff;padding:18px 22px;">
            <div style="font-size:11px;text-transform:uppercase;letter-spacing:1px;opacity:0.85;">GROUPE FACILITY · RAPPORT FIN DE TOURNÉE [TEST]</div>
            <h2 style="margin:6px 0 0;font-size:20px;">Compte-rendu Tournée Sanitaire — ${escapeHtml(sec)}</h2>
            <div style="margin-top:4px;font-size:13px;opacity:0.9;">Date : ${escapeHtml(displayDate)} à ${escapeHtml(hhmm)} · Agent : ${escapeHtml(salarie)} · Saison : ${escapeHtml(saison)}</div>
          </div>
          <div style="padding:18px 22px;color:#0F172A;font-size:14px;">
            <div style="display:flex;gap:12px;margin-bottom:16px;">
              <div style="flex:1;background:#F0FDF4;border:1px solid #BBF7D0;border-radius:10px;padding:10px 12px;text-align:center;">
                <div style="font-size:20px;font-weight:800;color:#047857;">${doneSet.size} / ${secSites.length}</div>
                <div style="font-size:11px;color:#475569;font-weight:700;">Sanitaires contrôlés</div>
              </div>
              <div style="flex:1;background:#FFF7ED;border:1px solid #FED7AA;border-radius:10px;padding:10px 12px;text-align:center;">
                <div style="font-size:20px;font-weight:800;color:#C2410C;">${anomalies.length}</div>
                <div style="font-size:11px;color:#475569;font-weight:700;">Anomalies / Tags / Fermetures</div>
              </div>
              <div style="flex:1;background:${missing.length > 0 ? '#FEF2F2' : '#F8FAFC'};border:1px solid ${missing.length > 0 ? '#FECACA' : '#E2E8F0'};border-radius:10px;padding:10px 12px;text-align:center;">
                <div style="font-size:20px;font-weight:800;color:${missing.length > 0 ? '#B91C1C' : '#334155'};">${missing.length}</div>
                <div style="font-size:11px;color:#475569;font-weight:700;">Non scannés</div>
              </div>
            </div>
            ${
              secPassages.length > 0
                ? `<table style="width:100%;border-collapse:collapse;font-size:13px;border:1px solid #E2E8F0;">
                    <thead>
                      <tr style="background:#0B2D48;color:#fff;text-align:left;">
                        <th style="padding:8px 10px;">Sanitaire</th>
                        <th style="padding:8px 10px;">Passage</th>
                        <th style="padding:8px 10px;">Heure</th>
                        <th style="padding:8px 10px;">Agent</th>
                        <th style="padding:8px 10px;">État</th>
                        <th style="padding:8px 10px;">Détail</th>
                      </tr>
                    </thead>
                    <tbody>${rowsHtml}</tbody>
                  </table>`
                : '<p style="color:#64748B;">Aucun passage scanné aujourd’hui sur ce secteur.</p>'
            }
            ${
              missing.length > 0
                ? `<div style="margin-top:14px;padding:10px 12px;background:#FEF2F2;border:1px solid #FECACA;border-radius:10px;font-size:13px;color:#991B1B;">
                    <strong>⚠️ Sanitaires non scannés aujourd’hui :</strong> ${missing.map((m) => escapeHtml(m.name)).join(', ')}
                  </div>`
                : ''
            }
            <p style="margin-top:18px;font-size:12px;color:#64748B;">Rapport généré automatiquement depuis le Hub Tournée Sanitaire (TEST) — Groupe Facility.</p>
          </div>
        </div>`;

      await sendCustomHtmlEmail({
        toEmail,
        subject: `📋 [TEST] Rapport Tournée Sanitaire — ${sec} (${displayDate})`,
        htmlContent: html,
        tags: ['tournee-sanitaire-test', 'rapport-fin-tournee'],
      });
      sentReports.push({
        secteur: sec,
        toEmail,
        done: doneSet.size,
        total: secSites.length,
        anomalies: anomalies.length,
      });
    }

    return res.status(200).json({ ok: true, sentReports });
  } catch (err: any) {
    logger.error('Erreur POST /api/sanitaire/tour/report', { message: err?.message });
    return res.status(500).json({ ok: false, error: 'Impossible d’envoyer le rapport de fin de tournée.' });
  }
});

// ============================================================================
// PAGE MOBILE PUBLIQUE PWA + QR CODE (Zéro compte Monday requis, 100% responsive)
// ============================================================================

function renderSanitaireHtml(initialCode: string): string {
  const safeCode = escapeHtml(initialCode.trim().toUpperCase());
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
  <meta name="theme-color" content="#0B2D48" />
  <title>Tournée Sanitaire · Groupe Facility</title>
  <style>
    :root {
      --navy: #0B2D48;
      --cyan: #0097D7;
      --orange: #F59E0B;
      --bg: #F1F5F9;
      --card: #FFFFFF;
      --text: #0F172A;
      --muted: #64748B;
      --border: #E2E8F0;
      --ok: #059669;
      --danger: #DC2626;
    }
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      background: var(--bg);
      color: var(--text);
      padding-bottom: 44px;
    }
    .topbar {
      background: linear-gradient(135deg, #0B2D48 0%, #0E4A73 55%, #0097D7 100%);
      color: #fff;
      padding: 16px 14px 24px;
      box-shadow: 0 4px 18px rgba(11, 45, 72, 0.22);
    }
    .topbar-inner {
      max-width: 580px;
      margin: 0 auto;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .brand { display: flex; align-items: center; gap: 10px; }
    .brand-icon {
      width: 40px; height: 40px; border-radius: 12px;
      background: rgba(255,255,255,0.16);
      display: flex; align-items: center; justify-content: center; font-size: 20px; flex-shrink: 0;
    }
    .brand h1 { margin: 0; font-size: 16px; font-weight: 800; }
    .brand p { margin: 2px 0 0; font-size: 11.5px; opacity: 0.85; }
    .pill {
      background: rgba(255,255,255,0.18);
      border: 1px solid rgba(255,255,255,0.32);
      border-radius: 999px;
      padding: 5px 10px;
      font-size: 11px;
      font-weight: 800;
      white-space: nowrap;
      color: #fff;
      text-decoration: none;
      cursor: pointer;
    }
    .container { max-width: 580px; margin: -14px auto 0; padding: 0 12px; }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 18px;
      padding: 16px;
      box-shadow: 0 2px 12px rgba(15, 23, 42, 0.05);
      margin-bottom: 12px;
    }
    .site-title { margin: 0; font-size: 19px; font-weight: 900; color: var(--navy); letter-spacing: -0.02em; line-height: 1.25; }
    .badges { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    .badge {
      display: inline-flex; align-items: center; gap: 4px;
      font-size: 11px; font-weight: 800; padding: 4px 10px; border-radius: 999px;
    }
    .b-blue { background: #E0F2FE; color: #0369A1; }
    .b-green { background: #DCFCE7; color: #047857; }
    .b-orange { background: #FEF3C7; color: #B45309; }
    .b-purple { background: #F3E8FF; color: #7E22CE; }
    .b-red { background: #FEE2E2; color: #B91C1C; }
    .progress-wrap { margin-top: 12px; }
    .progress-head { display: flex; justify-content: space-between; font-size: 12px; font-weight: 700; color: var(--navy); margin-bottom: 5px; }
    .progress-bar { height: 9px; background: #E2E8F0; border-radius: 999px; overflow: hidden; }
    .progress-fill { height: 100%; background: linear-gradient(90deg, #0097D7, #10B981); border-radius: 999px; transition: width .35s ease; }
    .callout {
      border-radius: 12px; padding: 10px 12px; font-size: 12.5px; line-height: 1.45; margin-top: 10px;
      border: 1px solid transparent;
    }
    .c-amber { background: #FFFBEB; border-color: #FDE68A; color: #92400E; }
    .c-blue { background: #F0F9FF; border-color: #BAE6FD; color: #0C4A6E; }
    .c-red { background: #FEF2F2; border-color: #FECACA; color: #991B1B; }
    .sec-label {
      font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em;
      color: var(--muted); margin: 0 0 8px;
    }
    label.field-lbl { display: block; font-size: 12.5px; font-weight: 800; color: var(--navy); margin-bottom: 5px; }
    input[type="text"], textarea, select {
      width: 100%; border: 1.5px solid #CBD5E1; border-radius: 12px; padding: 11px 12px;
      font-size: 15px; font-family: inherit; color: var(--text); background: #fff; outline: none;
    }
    input[type="text"]:focus, textarea:focus, select:focus { border-color: var(--cyan); box-shadow: 0 0 0 3px rgba(0,151,215,0.14); }
    .chips { display: flex; flex-wrap: wrap; gap: 7px; }
    .chip {
      border: 1.5px solid #CBD5E1; background: #F8FAFC; color: #334155;
      border-radius: 999px; padding: 8px 13px; font-size: 13px; font-weight: 700;
      cursor: pointer; user-select: none; transition: all .15s ease;
    }
    .chip.active { background: #0B2D48; color: #fff; border-color: #0B2D48; }
    .chip.active-warn { background: #D97706; color: #fff; border-color: #D97706; }
    .chip.active-purple { background: #7C3AED; color: #fff; border-color: #7C3AED; }
    .chip.active-red { background: #DC2626; color: #fff; border-color: #DC2626; }
    .toggle-row {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      padding: 12px; border: 1.5px solid var(--border); border-radius: 14px; background: #F8FAFC;
      cursor: pointer; margin-bottom: 8px;
    }
    .toggle-row.on-purple { background: #FAF5FF; border-color: #C084FC; }
    .toggle-row.on-blue { background: #EFF6FF; border-color: #93C5FD; }
    .toggle-row.on-red { background: #FEF2F2; border-color: #F87171; }
    .toggle-title { font-size: 14px; font-weight: 800; color: var(--navy); }
    .toggle-sub { font-size: 11.5px; color: var(--muted); margin-top: 2px; }
    .switch {
      width: 46px; height: 26px; border-radius: 999px; background: #CBD5E1; position: relative; flex-shrink: 0; transition: background .2s;
    }
    .switch::after {
      content: ""; position: absolute; top: 3px; left: 3px; width: 20px; height: 20px; border-radius: 50%;
      background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,0.25); transition: transform .2s;
    }
    .switch.on { background: #059669; }
    .switch.on-red { background: #DC2626; }
    .switch.on-purple { background: #7C3AED; }
    .switch.on::after, .switch.on-red::after, .switch.on-purple::after { transform: translateX(20px); }
    .sub-panel {
      background: #fff; border: 1px dashed #CBD5E1; border-radius: 12px; padding: 12px; margin: -2px 0 10px; display: none;
    }
    .sub-panel.show { display: block; }
    .btn {
      width: 100%; border: none; border-radius: 14px; padding: 14px 16px; font-size: 15px; font-weight: 800;
      cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 8px;
      text-decoration: none; transition: transform .1s, opacity .15s;
    }
    .btn:active { transform: scale(0.985); }
    .btn-primary { background: linear-gradient(135deg, #0B2D48, #0097D7); color: #fff; box-shadow: 0 6px 16px rgba(0,151,215,0.28); }
    .btn-danger { background: #DC2626; color: #fff; box-shadow: 0 6px 16px rgba(220,38,38,0.28); }
    .btn-outline { background: #fff; color: var(--navy); border: 1.5px solid #CBD5E1; }
    .btn-sm { padding: 9px 12px; font-size: 13px; border-radius: 11px; width: auto; }
    .photo-box {
      border: 1.5px dashed #94A3B8; border-radius: 14px; padding: 14px; text-align: center; background: #F8FAFC;
    }
    .photo-preview { max-width: 100%; max-height: 200px; border-radius: 10px; margin-top: 8px; display: none; }
    .site-list-item {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      padding: 12px; border: 1.5px solid var(--border); border-radius: 14px; margin-bottom: 8px;
      background: #fff; text-decoration: none; color: inherit;
    }
    .site-list-item.done { background: #F0FDF4; border-color: #BBF7D0; }
    .site-list-item.paused { background: #F8FAFC; border-color: #E2E8F0; opacity: 0.65; }
    .top6-list { margin: 8px 0 0; padding-left: 0; list-style: none; font-size: 12.5px; color: #0F172A; }
    .top6-list li { padding: 5px 0; border-bottom: 1px dashed #E2E8F0; }
    .top6-list li:last-child { border-bottom: none; }
    .pass-selector { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
    .pass-btn {
      border: 1.5px solid #CBD5E1; border-radius: 12px; padding: 10px 6px; text-align: center;
      font-size: 12.5px; font-weight: 800; background: #F8FAFC; color: #334155; cursor: pointer;
    }
    .pass-btn.active { background: #0097D7; color: #fff; border-color: #0097D7; }
    .hidden { display: none !important; }
    .spinner {
      width: 34px; height: 34px; border: 3.5px solid #E2E8F0; border-top-color: var(--cyan);
      border-radius: 50%; animation: spin .75s linear infinite; margin: 28px auto;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    .err-banner { background: #FEF2F2; color: #991B1B; border: 1px solid #FECACA; border-radius: 12px; padding: 10px 12px; font-size: 13px; font-weight: 700; margin-bottom: 10px; display: none; }
    .err-banner.show { display: block; }
  </style>
</head>
<body>
  <div class="topbar">
    <div class="topbar-inner">
      <div class="brand">
        <div class="brand-icon">🚾</div>
        <div>
          <h1>Tournée Sanitaire</h1>
          <p id="topSub">Groupe Facility · Mode TEST</p>
        </div>
      </div>
      <a class="pill" id="btnMyTour" href="/sanitaire">📋 Ma tournée</a>
    </div>
  </div>

  <div class="container">
    <div id="loadingBox" class="card" style="text-align:center;">
      <div class="spinner"></div>
      <div style="font-size:13px;font-weight:700;color:#64748B;">Chargement du sanitaire...</div>
    </div>

    <!-- VUE 1 : SÉLECTEUR MA TOURNÉE (sans code QR) -->
    <div id="tourView" class="hidden">
      <div class="card">
        <p class="sec-label">Ma tournée du jour</p>
        <h2 class="site-title">Choisissez vos secteurs</h2>
        <div id="sectorChips" class="chips" style="margin-top:10px;"></div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px;">
          <div>
            <label class="field-lbl">Saison</label>
            <select id="seasonSelect">
              <option value="Hiver">❄️ Hiver (hors estivaux)</option>
              <option value="Été">☀️ Été (tous les sites)</option>
            </select>
          </div>
          <div>
            <label class="field-lbl">Sens de tournée</label>
            <select id="dirSelect">
              <option value="normal">⬇️ Sens normal (1 ➔ fin)</option>
              <option value="inverse">⬆️ Sens inverse (fin ➔ 1)</option>
            </select>
          </div>
        </div>
        <div class="progress-wrap">
          <div class="progress-head">
            <span id="tourProgLabel">0 / 0 sanitaires faits</span>
            <span id="tourProgPct">0%</span>
          </div>
          <div class="progress-bar"><div id="tourProgFill" class="progress-fill" style="width:0%"></div></div>
        </div>
      </div>

      <div id="tourSitesList"></div>

      <div class="card">
        <p class="sec-label">Fin de tournée &amp; Contrôle d'oubli</p>
        <div id="missingSummaryBox" class="callout c-blue" style="margin-top:0;margin-bottom:12px;"></div>
        <button id="btnSendTourReport" class="btn btn-primary" type="button">📧 Clôturer &amp; Envoyer rapport client (TEST)</button>
        <div id="tourReportFeedback" class="callout c-blue hidden"></div>
      </div>
    </div>

    <!-- VUE 2 : FICHE SCAN QR CODE SANITAIRE -->
    <div id="siteView" class="hidden">
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
          <h2 class="site-title" id="siteName">—</h2>
          <span class="badge b-blue" id="siteCodeBadge">—</span>
        </div>
        <div class="badges" id="siteBadges"></div>
        <div class="progress-wrap">
          <div class="progress-head">
            <span id="secProgLabel">Tournée du jour</span>
            <span id="secProgVal">0 / 0</span>
          </div>
          <div class="progress-bar"><div id="secProgFill" class="progress-fill" style="width:0%"></div></div>
        </div>
        <div id="consigneBox" class="callout c-amber hidden"></div>
        <div id="lastPassBox" class="callout c-blue hidden"></div>
        <div id="antiDoubleBox" class="callout c-red hidden"></div>
      </div>

      <div class="card" style="padding:12px 16px;">
        <div id="top6Toggle" style="display:flex;justify-content:space-between;align-items:center;cursor:pointer;">
          <span style="font-size:13px;font-weight:800;color:#0B2D48;">⭐ Top 6 priorités client (rappel qualité)</span>
          <span id="top6Arrow" style="font-size:12px;font-weight:800;color:#0097D7;">Afficher ▼</span>
        </div>
        <ul id="top6List" class="top6-list hidden"></ul>
      </div>

      <form id="passForm" class="card">
        <div id="formErr" class="err-banner"></div>

        <div style="margin-bottom:14px;">
          <label class="field-lbl">Passage du jour (détecté automatiquement)</label>
          <div class="pass-selector" id="passSelector">
            <button type="button" class="pass-btn" data-pass="1">1er passage</button>
            <button type="button" class="pass-btn" data-pass="2">2e passage</button>
            <button type="button" class="pass-btn" data-pass="3">3e passage</button>
          </div>
        </div>

        <div style="margin-bottom:14px;">
          <label class="field-lbl" for="inputSalarie">Votre Nom et Prénom *</label>
          <input type="text" id="inputSalarie" placeholder="Ex : Marie DUPONT" autocomplete="name" required />
        </div>

        <div style="margin-bottom:14px;">
          <label class="field-lbl">Anomalies constatées (laisser vide si RAS)</label>
          <div class="chips" id="anomChips">
            <button type="button" class="chip" data-anom="Porte">🚪 Porte</button>
            <button type="button" class="chip" data-anom="Lumière">💡 Lumière</button>
            <button type="button" class="chip" data-anom="Fuite / Chasse d'eau">💧 Fuite / Chasse</button>
            <button type="button" class="chip" data-anom="WC bouché">🚽 WC bouché</button>
            <button type="button" class="chip" data-anom="WC bouché débouché">✅ Débouché par mes soins</button>
            <button type="button" class="chip" data-anom="Vandalisme">🔨 Vandalisme</button>
          </div>
        </div>

        <div class="toggle-row" id="rowSdf">
          <div>
            <div class="toggle-title">👤 Présence SDF constatée</div>
            <div class="toggle-sub">À signaler dans le suivi terrain</div>
          </div>
          <div class="switch" id="swSdf"></div>
        </div>

        <div class="toggle-row" id="rowTag">
          <div>
            <div class="toggle-title">🎨 Tag / Graffiti présent</div>
            <div class="toggle-sub">Préciser taille &amp; emplacement</div>
          </div>
          <div class="switch" id="swTag"></div>
        </div>
        <div class="sub-panel" id="panelTag">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">
            <div>
              <label class="field-lbl">Taille du tag</label>
              <select id="tagTaille">
                <option value="Petit">Petit</option>
                <option value="Moyen" selected>Moyen</option>
                <option value="Grand">Grand</option>
              </select>
            </div>
            <div>
              <label class="field-lbl">Emplacement</label>
              <select id="tagEmplacement">
                <option value="Paroi">Paroi</option>
                <option value="Plafond">Plafond</option>
                <option value="Extérieur">Extérieur</option>
                <option value="Autre">Autre</option>
              </select>
            </div>
          </div>
          <input type="text" id="tagInfo" placeholder="Précision sur le tag (optionnel)..." />
        </div>

        <div class="toggle-row" id="rowFerme">
          <div>
            <div class="toggle-title">🚨 Fermeture du sanitaire</div>
            <div class="toggle-sub">Prévient le client à l'instant T + appel 02</div>
          </div>
          <div class="switch" id="swFerme"></div>
        </div>
        <div class="sub-panel" id="panelFerme">
          <label class="field-lbl">Motif de fermeture *</label>
          <select id="fermetureMotif">
            <option value="">— Choisir un motif —</option>
            <option value="WC bouché">WC bouché</option>
            <option value="Pas d'électricité">Pas d'électricité</option>
            <option value="Vandalisme">Vandalisme</option>
            <option value="Tags injurieux">Tags injurieux</option>
            <option value="Autre">Autre</option>
          </select>
        </div>

        <div style="margin:12px 0;">
          <label class="field-lbl" for="inputComment">Remarque pour l'équipe suivante / Émilie</label>
          <textarea id="inputComment" rows="2" placeholder="Optionnel : infos consommables, accès, remarque..."></textarea>
        </div>

        <div style="margin-bottom:16px;">
          <label class="field-lbl">Photo justificative (optionnel — recommandé si anomalie/tag/fermeture)</label>
          <div class="photo-box">
            <input type="file" id="inputPhoto" accept="image/*" capture="environment" style="display:none;" />
            <button type="button" id="btnPickPhoto" class="btn btn-outline btn-sm">📷 Prendre / Ajouter une photo</button>
            <div id="photoStatus" style="font-size:12px;color:#64748B;margin-top:6px;">Aucune photo jointe</div>
            <img id="photoPreview" class="photo-preview" alt="Aperçu" />
          </div>
        </div>

        <button type="submit" id="btnSubmit" class="btn btn-primary">✅ Valider mon passage</button>
      </form>

      <!-- VUE 3 : CONFIRMATION APRÈS VALIDATION -->
      <div id="successView" class="card hidden" style="text-align:center;padding:24px 16px;">
        <div style="font-size:44px;margin-bottom:6px;">✅</div>
        <h2 style="margin:0;color:#047857;font-size:20px;font-weight:900;" id="succTitle">Passage enregistré !</h2>
        <p style="margin:8px 0 14px;font-size:13.5px;color:#475569;" id="succDesc"></p>

        <div id="closureCallBox" class="callout c-red hidden" style="text-align:left;margin-bottom:14px;">
          <strong>🚨 Fermeture signalée :</strong> le client a été averti par e-mail instantané.
          <a id="btnCall02" href="tel:" class="btn btn-danger" style="margin-top:10px;">📞 Appeler l'astreinte client</a>
        </div>

        <div id="nextSiteBox" class="callout c-blue hidden" style="text-align:left;margin-bottom:14px;"></div>

        <div style="display:flex;flex-direction:column;gap:8px;margin-top:12px;">
          <a id="btnGoNext" class="btn btn-primary hidden" href="#">➡️ Ouvrir le prochain sanitaire</a>
          <a class="btn btn-outline" href="/sanitaire">📋 Voir toute ma tournée du jour</a>
        </div>
      </div>
    </div>
  </div>

  <script>
    const INITIAL_CODE = "${safeCode}";
    let state = {
      passNum: 1,
      anomalies: new Set(),
      sdf: false,
      tag: false,
      ferme: false,
      photoBase64: '',
      overview: null,
      selectedSectors: new Set(),
    };

    const $ = (id) => document.getElementById(id);

    // Mémorise le nom du salarié sur son téléphone pour éviter de le retaper à chaque QR Code
    try {
      const savedName = localStorage.getItem('gf_sanitaire_salarie') || '';
      if (savedName && $('inputSalarie')) $('inputSalarie').value = savedName;
    } catch {}

    function showErr(msg) {
      const el = $('formErr');
      if (!msg) { el.classList.remove('show'); el.textContent = ''; return; }
      el.textContent = msg;
      el.classList.add('show');
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    function setPassBtn(n) {
      state.passNum = n;
      document.querySelectorAll('.pass-btn').forEach((b) => {
        b.classList.toggle('active', Number(b.dataset.pass) === n);
      });
    }

    document.querySelectorAll('.pass-btn').forEach((b) => {
      b.addEventListener('click', () => setPassBtn(Number(b.dataset.pass)));
    });

    document.querySelectorAll('#anomChips .chip').forEach((c) => {
      c.addEventListener('click', () => {
        const val = c.dataset.anom;
        if (state.anomalies.has(val)) {
          state.anomalies.delete(val);
          c.classList.remove('active-warn');
        } else {
          state.anomalies.add(val);
          c.classList.add('active-warn');
        }
      });
    });

    $('rowSdf').addEventListener('click', () => {
      state.sdf = !state.sdf;
      $('rowSdf').classList.toggle('on-blue', state.sdf);
      $('swSdf').classList.toggle('on', state.sdf);
    });

    $('rowTag').addEventListener('click', () => {
      state.tag = !state.tag;
      $('rowTag').classList.toggle('on-purple', state.tag);
      $('swTag').classList.toggle('on-purple', state.tag);
      $('panelTag').classList.toggle('show', state.tag);
    });

    $('rowFerme').addEventListener('click', () => {
      state.ferme = !state.ferme;
      $('rowFerme').classList.toggle('on-red', state.ferme);
      $('swFerme').classList.toggle('on-red', state.ferme);
      $('panelFerme').classList.toggle('show', state.ferme);
    });

    $('top6Toggle').addEventListener('click', () => {
      const list = $('top6List');
      const hidden = list.classList.toggle('hidden');
      $('top6Arrow').textContent = hidden ? 'Afficher ▼' : 'Masquer ▲';
    });

    // Compression image côté client (max 1024px JPEG 0.72 -> ~120-250 Ko, instantané en 4G!)
    $('btnPickPhoto').addEventListener('click', () => $('inputPhoto').click());
    $('inputPhoto').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      $('photoStatus').textContent = 'Compression de la photo...';
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const maxDim = 1024;
          let w = img.width, h = img.height;
          if (w > maxDim || h > maxDim) {
            if (w > h) { h = Math.round((h * maxDim) / w); w = maxDim; }
            else { w = Math.round((w * maxDim) / h); h = maxDim; }
          }
          const canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          canvas.getContext('2d').drawImage(img, 0, 0, w, h);
          state.photoBase64 = canvas.toDataURL('image/jpeg', 0.72);
          $('photoPreview').src = state.photoBase64;
          $('photoPreview').style.display = 'inline-block';
          const kb = Math.round((state.photoBase64.length * 0.75) / 1024);
          $('photoStatus').textContent = 'Photo prête (' + kb + ' Ko)';
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });

    async function loadSite(code) {
      try {
        const resp = await fetch('/api/sanitaire/site/' + encodeURIComponent(code));
        const data = await resp.json();
        $('loadingBox').classList.add('hidden');
        if (!data.ok) {
          $('siteView').classList.remove('hidden');
          $('passForm').classList.add('hidden');
          $('siteName').textContent = 'QR Code non reconnu';
          $('consigneBox').textContent = data.error || 'Sanitaire introuvable.';
          $('consigneBox').className = 'callout c-red';
          $('consigneBox').classList.remove('hidden');
          return;
        }
        const s = data.site;
        $('topSub').textContent = s.secteur + ' · ' + data.today.displayDate + ' ' + data.today.hhmm;
        $('siteName').textContent = s.name;
        $('siteCodeBadge').textContent = s.code;

        const badges = [
          '<span class="badge b-blue">📍 ' + s.secteur + '</span>',
          '<span class="badge ' + (s.statut === 'Actif' ? 'b-green' : 'b-orange') + '">' + s.statut + '</span>',
          '<span class="badge b-purple">' + s.passagesJourLabel + '/jour · ' + s.creneau + '</span>',
          '<span class="badge b-orange">' + data.nextPassageLabel + '</span>',
        ];
        $('siteBadges').innerHTML = badges.join('');

        const sp = data.sectorProgress;
        const pct = sp.totalCount > 0 ? Math.round((sp.doneCount / sp.totalCount) * 100) : 0;
        $('secProgLabel').textContent = 'Tournée ' + sp.secteur;
        $('secProgVal').textContent = sp.doneCount + ' / ' + sp.totalCount + ' faits (' + pct + '%)';
        $('secProgFill').style.width = pct + '%';

        if (s.consigne) {
          $('consigneBox').innerHTML = '<strong>📌 Consigne Émilie :</strong> ' + s.consigne;
          $('consigneBox').classList.remove('hidden');
        }
        if (s.dernierPassage || s.remarqueDernier) {
          $('lastPassBox').innerHTML = '<strong>🕒 Dernier passage :</strong> ' + (s.dernierPassage || '—') +
            (s.remarqueDernier ? '<br/><span style="opacity:0.9;">Note : ' + s.remarqueDernier + '</span>' : '');
          $('lastPassBox').classList.remove('hidden');
        }
        if (data.recentScanWarning) {
          $('antiDoubleBox').textContent = '⚠️ ' + data.recentScanWarning;
          $('antiDoubleBox').classList.remove('hidden');
        }

        $('top6List').innerHTML = (data.top6 || []).map((t) => '<li>' + t + '</li>').join('');
        setPassBtn(data.nextPassageNum || 1);
        $('siteView').classList.remove('hidden');
      } catch (e) {
        $('loadingBox').innerHTML = '<div style="color:#B91C1C;font-weight:800;">Erreur réseau. Vérifiez votre connexion.</div>';
      }
    }

    $('passForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      showErr('');
      const salarie = ($('inputSalarie').value || '').trim();
      if (!salarie) return showErr('Merci de renseigner votre Nom et Prénom.');
      if (state.ferme && !$('fermetureMotif').value) {
        return showErr('Merci de choisir un motif de fermeture.');
      }
      try { localStorage.setItem('gf_sanitaire_salarie', salarie); } catch {}

      const btn = $('btnSubmit');
      btn.disabled = true;
      btn.textContent = '⏳ Enregistrement en cours...';

      try {
        const resp = await fetch('/api/sanitaire/site/' + encodeURIComponent(INITIAL_CODE) + '/submit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            salarie,
            passageNum: state.passNum,
            anomalies: Array.from(state.anomalies),
            presenceSdf: state.sdf,
            tagSignale: state.tag,
            tagTaille: $('tagTaille').value,
            tagEmplacement: $('tagEmplacement').value,
            tagInfo: $('tagInfo').value,
            ferme: state.ferme,
            fermetureMotif: $('fermetureMotif').value,
            commentaire: $('inputComment').value,
            photoBase64: state.photoBase64,
          }),
        });
        const data = await resp.json();
        if (!data.ok) {
          showErr(data.error || 'Erreur lors de la validation.');
          btn.disabled = false;
          btn.textContent = '✅ Valider mon passage';
          return;
        }

        $('passForm').classList.add('hidden');
        $('successView').classList.remove('hidden');
        $('succTitle').textContent = data.passageLabel + ' enregistré (' + data.heure + ')';
        $('succDesc').textContent =
          'Résultat : ' + data.resultat +
          (data.photoUploaded ? ' · Photo enregistrée dans Monday' : '') +
          ' · Cahier FO-COMMU003 mis à jour.';

        if (state.ferme && data.tel02) {
          $('closureCallBox').classList.remove('hidden');
          const cleanTel = data.tel02.replace(/[^0-9+]/g, '');
          $('btnCall02').href = 'tel:' + cleanTel;
          $('btnCall02').textContent = '📞 Appeler l’astreinte client (' + data.tel02 + ')';
        }

        const sp = data.sectorProgress;
        if (sp) {
          const pct = sp.totalCount > 0 ? Math.round((sp.doneCount / sp.totalCount) * 100) : 0;
          $('secProgVal').textContent = sp.doneCount + ' / ' + sp.totalCount + ' faits (' + pct + '%)';
          $('secProgFill').style.width = pct + '%';

          if (sp.missingCount === 0) {
            $('nextSiteBox').innerHTML = '🎉 <strong>Tournée ' + sp.secteur + ' terminée à 100 % !</strong> Tous les sanitaires actifs ont été contrôlés aujourd’hui.';
            $('nextSiteBox').classList.remove('hidden');
          } else if (sp.nextSite) {
            $('nextSiteBox').innerHTML =
              '<strong>➡️ Prochain sanitaire (' + sp.missingCount + ' restant' + (sp.missingCount > 1 ? 's' : '') + ') :</strong><br/>' +
              sp.nextSite.name + ' (' + sp.nextSite.code + ')';
            $('nextSiteBox').classList.remove('hidden');
            $('btnGoNext').href = '/sanitaire/' + encodeURIComponent(sp.nextSite.code);
            $('btnGoNext').classList.remove('hidden');
          }
        }
      } catch (err) {
        showErr('Erreur réseau lors de l’envoi. Réessayez.');
        btn.disabled = false;
        btn.textContent = '✅ Valider mon passage';
      }
    });

    function renderTourView() {
      const ov = state.overview;
      if (!ov) return;
      const saison = $('seasonSelect').value;
      const dir = $('dirSelect').value;
      const doneMap = new Map();
      for (const p of ov.todayPassages || []) {
        const arr = doneMap.get(p.code) || [];
        arr.push(p);
        doneMap.set(p.code, arr);
      }

      let filtered = ov.sites.filter((s) => state.selectedSectors.has(s.secteur));
      filtered = filtered.filter((s) =>
        saison === 'Été' ? s.saison !== 'Hiver uniquement' : s.saison !== 'Été uniquement'
      );
      if (dir === 'inverse') filtered = [...filtered].reverse();

      const active = filtered.filter((s) => s.statut === 'Actif');
      const doneActive = active.filter((s) => (doneMap.get(s.code) || []).length > 0);
      const missingActive = active.filter((s) => (doneMap.get(s.code) || []).length === 0);
      const pct = active.length > 0 ? Math.round((doneActive.length / active.length) * 100) : 0;

      $('tourProgLabel').textContent = doneActive.length + ' / ' + active.length + ' sanitaires faits aujourd’hui';
      $('tourProgPct').textContent = pct + '%';
      $('tourProgFill').style.width = pct + '%';

      $('tourSitesList').innerHTML = filtered
        .map((s) => {
          const passes = doneMap.get(s.code) || [];
          const isDone = passes.length > 0;
          const isPaused = s.statut !== 'Actif';
          const cls = isPaused ? 'site-list-item paused' : isDone ? 'site-list-item done' : 'site-list-item';
          return (
            '<a class="' + cls + '" href="/sanitaire/' + encodeURIComponent(s.code) + '">' +
              '<div>' +
                '<div style="font-size:14px;font-weight:800;color:#0B2D48;">' +
                  (isPaused ? '🚧 ' : isDone ? '✅ ' : '⬜ ') + s.name +
                '</div>' +
                '<div style="font-size:11.5px;color:#64748B;margin-top:2px;">' +
                  s.secteur + ' · ' + s.code + ' · ' + s.passagesJourLabel + '/j' +
                  (s.consigne ? ' · 📌 ' + s.consigne : '') +
                '</div>' +
              '</div>' +
              '<div style="text-align:right;flex-shrink:0;">' +
                (isPaused
                  ? '<span class="badge b-orange">' + s.statut + '</span>'
                  : isDone
                    ? '<span class="badge b-green">' + passes.length + '/' + s.passagesJour + ' (' + passes[passes.length - 1].heure + ')</span>'
                    : '<span class="badge b-blue">À faire</span>') +
              '</div>' +
            '</a>'
          );
        })
        .join('');

      if (missingActive.length === 0 && active.length > 0) {
        $('missingSummaryBox').className = 'callout c-blue';
        $('missingSummaryBox').innerHTML = '✅ <strong>Aucun oubli !</strong> Tous les sanitaires sélectionnés ont été contrôlés.';
      } else if (missingActive.length > 0) {
        $('missingSummaryBox').className = 'callout c-amber';
        $('missingSummaryBox').innerHTML =
          '⚠️ <strong>' + missingActive.length + ' sanitaire' + (missingActive.length > 1 ? 's' : '') + ' restant' + (missingActive.length > 1 ? 's' : '') + ' :</strong> ' +
          missingActive.map((m) => m.name).join(', ');
      } else {
        $('missingSummaryBox').innerHTML = 'Sélectionnez au moins un secteur ci-dessus.';
      }
    }

    async function loadTour() {
      try {
        const resp = await fetch('/api/sanitaire/overview');
        const data = await resp.json();
        $('loadingBox').classList.add('hidden');
        if (!data.ok) {
          $('loadingBox').classList.remove('hidden');
          $('loadingBox').textContent = data.error || 'Erreur';
          return;
        }
        state.overview = data;
        $('topSub').textContent = 'Tournée du ' + data.today.displayDate + ' · ' + data.today.hhmm;
        const sectors = Array.from(new Set((data.sites || []).map((s) => s.secteur)));
        sectors.forEach((s) => state.selectedSectors.add(s));
        $('sectorChips').innerHTML = sectors
          .map((sec) => '<button type="button" class="chip active" data-sec="' + sec + '">' + sec + '</button>')
          .join('');
        document.querySelectorAll('#sectorChips .chip').forEach((btn) => {
          btn.addEventListener('click', () => {
            const sec = btn.dataset.sec;
            if (state.selectedSectors.has(sec)) {
              state.selectedSectors.delete(sec);
              btn.classList.remove('active');
            } else {
              state.selectedSectors.add(sec);
              btn.classList.add('active');
            }
            renderTourView();
          });
        });
        $('seasonSelect').addEventListener('change', renderTourView);
        $('dirSelect').addEventListener('change', renderTourView);
        $('btnSendTourReport').addEventListener('click', async () => {
          const b = $('btnSendTourReport');
          b.disabled = true;
          b.textContent = '⏳ Envoi des rapports clients...';
          try {
            let sal = 'Équipe terrain';
            try { sal = localStorage.getItem('gf_sanitaire_salarie') || sal; } catch {}
            const r = await fetch('/api/sanitaire/tour/report', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                secteurs: Array.from(state.selectedSectors),
                saison: $('seasonSelect').value,
                salarie: sal,
              }),
            });
            const j = await r.json();
            const fb = $('tourReportFeedback');
            fb.classList.remove('hidden');
            if (j.ok && j.sentReports && j.sentReports.length > 0) {
              fb.className = 'callout c-blue';
              fb.innerHTML = '✅ <strong>' + j.sentReports.length + ' rapport(s) envoyé(s) :</strong><br/>' +
                j.sentReports.map((x) => '• ' + x.secteur + ' ➔ ' + x.toEmail + ' (' + x.done + '/' + x.total + ')').join('<br/>');
            } else {
              fb.className = 'callout c-amber';
              fb.textContent = j.error || 'Aucun rapport envoyé (vérifiez la sélection).';
            }
          } catch {
            $('tourReportFeedback').className = 'callout c-red';
            $('tourReportFeedback').classList.remove('hidden');
            $('tourReportFeedback').textContent = 'Erreur réseau lors de l’envoi.';
          }
          b.disabled = false;
          b.textContent = '📧 Clôturer & Envoyer rapport client (TEST)';
        });

        renderTourView();
        $('tourView').classList.remove('hidden');
      } catch {
        $('loadingBox').textContent = 'Impossible de charger la tournée.';
      }
    }

    if (INITIAL_CODE) loadSite(INITIAL_CODE);
    else loadTour();
  </script>
</body>
</html>`;
}

sanitairePublicRouter.get('/sanitaire', (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(200).send(renderSanitaireHtml(''));
});

sanitairePublicRouter.get('/sanitaire/:code', (req: Request, res: Response) => {
  const code = String(req.params.code || '').trim();
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(200).send(renderSanitaireHtml(code));
});
