import { PDFDocument, PDFFont, PDFImage, PDFPage, StandardFonts, rgb } from 'pdf-lib';

export interface SanitairePdfPassageItem {
  code: string;
  sanitaire: string;
  passageLabel: string;
  heure: string;
  salarie: string;
  resultat: string;
  anomalies: string;
  sdf: boolean;
  tag: boolean;
  ferme: boolean;
  commentaire: string;
  photoUrl?: string;
}

export interface SanitairePdfAnomalyItem {
  code: string;
  sanitaire: string;
  type: string;
  detail: string;
  statut: string;
  heure: string;
  salarie: string;
  commentaire: string;
  photoUrl?: string;
}

export interface SanitairePdfMissingSite {
  code: string;
  name: string;
  passagesJourLabel?: string;
}

export interface SanitaireClientPdfInput {
  secteur: string;
  displayDate: string; // JJ/MM/AAAA
  dayLabel: string; // Lundi, Mardi...
  hhmm: string; // HH:MM
  tourStartTime?: string;
  saison: string;
  creneau?: string;
  salarie: string;
  totalScheduledSites: number;
  doneSitesCount: number;
  passages: SanitairePdfPassageItem[];
  anomaliesOfDay: SanitairePdfAnomalyItem[];
  missingSites: SanitairePdfMissingSite[];
  marketInfo?: { note?: string } | null;
  /** Pour les tests unitaires ou injection de photos déjà en mémoire */
  preloadedPhotosByUrl?: Map<string, { bytes: Uint8Array; mimeType: 'image/jpeg' | 'image/png' }>;
}

// Charte Graphique Officielle Groupe Facility (Les essentiels 2026)
const COLOR_NAVY = rgb(0x1b / 255, 0x45 / 255, 0x65 / 255); // #1B4565
const COLOR_BLUE = rgb(0x39 / 255, 0xa9 / 255, 0xdc / 255); // #39A9DC
const COLOR_BLUE_DARK = rgb(0x39 / 255, 0x89 / 255, 0xb7 / 255); // #3989B7
const COLOR_YELLOW = rgb(0xf7 / 255, 0xac / 255, 0x37 / 255); // #F7AC37
const COLOR_ORANGE = rgb(0xd6 / 255, 0x69 / 255, 0x27 / 255); // #D66927
const COLOR_GREEN = rgb(0x05 / 255, 0x96 / 255, 0x69 / 255); // #059669
const COLOR_GREEN_BG = rgb(0xec / 255, 0xfd / 255, 0xf5 / 255); // #ECFDF5
const COLOR_GREEN_BORDER = rgb(0xa7 / 255, 0xf3 / 255, 0xd0 / 255);
const COLOR_RED = rgb(0xb9 / 255, 0x1c / 255, 0x1c / 255); // #B91C1C
const COLOR_RED_BG = rgb(0xfe / 255, 0xf2 / 255, 0xf2 / 255); // #FEF2F2
const COLOR_RED_BORDER = rgb(0xfe / 255, 0xca / 255, 0xca / 255);
const COLOR_AMBER_BG = rgb(0xff / 255, 0xfb / 255, 0xeb / 255); // #FFFBEB
const COLOR_AMBER_TEXT = rgb(0x92 / 255, 0x40 / 255, 0x0e / 255);
const COLOR_SLATE = rgb(0x47 / 255, 0x55 / 255, 0x69 / 255);
const COLOR_MUTED = rgb(0x64 / 255, 0x74 / 255, 0x8b / 255);
const COLOR_ROW_ALT = rgb(0xf8 / 255, 0xfa / 255, 0xfc / 255);
const COLOR_BORDER = rgb(0xd9 / 255, 0xea / 255, 0xf4 / 255);
const COLOR_WHITE = rgb(1, 1, 1);

const PAGE_W = 595.28; // A4 portrait
const PAGE_H = 841.89;
const MARGIN_X = 36;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const FOOTER_H = 40;

/**
 * Convertit une chaîne UTF-8 en texte 100 % compatible WinAnsi (Helvetica StandardFont pdf-lib).
 * Préserve tous les accents français (é è ê ë à â ç î ï ô ù û ü € °) et remplace proprement les emojis/flèches.
 */
export function toPdfSafeText(raw: string): string {
  const s = String(raw || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[’‘]/g, "'")
    .replace(/[“”«»]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/[➔→➜]/g, '->')
    .replace(/•/g, '-')
    .replace(/…/g, '...')
    .replace(/œ/g, 'oe')
    .replace(/Œ/g, 'OE')
    .replace(/\u00a0/g, ' ');

  // Conserve uniquement les caractères imprimables WinAnsi / Latin-1 + € (0x20AC)
  let out = '';
  for (const ch of s) {
    const code = ch.charCodeAt(0);
    if (code === 0x20ac || (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff)) {
      out += ch;
    }
  }
  return out.replace(/\s{2,}/g, ' ').trim();
}

export function buildSanitaireReportPdfFilename(secteur: string, displayDate: string, creneau?: string): string {
  const cleanSec = String(secteur || 'Tournee')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const cleanCreneau = creneau
    ? '_' +
      creneau
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
    : '';
  const cleanDate = String(displayDate || '').replace(/[^0-9]+/g, '-').replace(/^-|-$/g, '');
  return `Synthese_Tournee_${cleanSec}${cleanCreneau}_${cleanDate || 'jour'}.pdf`;
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number, maxLines = 4): string[] {
  const safe = toPdfSafeText(text);
  if (!safe) return [''];
  const words = safe.split(' ');
  const lines: string[] = [];
  let current = '';

  const pushCurrent = () => {
    if (current) {
      lines.push(current);
      current = '';
    }
  };

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        pushCurrent();
      }
      // Mot seul plus large que la colonne : coupe proprement
      if (font.widthOfTextAtSize(word, size) > maxWidth) {
        let part = '';
        for (const ch of word) {
          if (font.widthOfTextAtSize(part + ch, size) <= maxWidth - 4) {
            part += ch;
          } else {
            if (part) lines.push(part);
            part = ch;
          }
        }
        current = part;
      } else {
        current = word;
      }
    }
    if (lines.length >= maxLines) break;
  }
  pushCurrent();

  if (lines.length > maxLines) {
    const trimmed = lines.slice(0, maxLines);
    let last = trimmed[maxLines - 1];
    while (last.length > 3 && font.widthOfTextAtSize(`${last}...`, size) > maxWidth) {
      last = last.slice(0, -1);
    }
    trimmed[maxLines - 1] = `${last}...`;
    return trimmed;
  }
  return lines.length > 0 ? lines : [''];
}

async function fetchImageBytesSafe(
  url: string,
  preloaded?: Map<string, { bytes: Uint8Array; mimeType: 'image/jpeg' | 'image/png' }>
): Promise<{ bytes: Uint8Array; mimeType: 'image/jpeg' | 'image/png' } | null> {
  if (!url) return null;
  if (preloaded?.has(url)) {
    return preloaded.get(url) || null;
  }
  if (!/^https?:\/\//i.test(url)) return null;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4500);
  try {
    const resp = await fetch(url, { signal: ctrl.signal });
    if (!resp.ok) return null;
    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    const buf = new Uint8Array(await resp.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > 4 * 1024 * 1024) return null;

    // Détection par magic bytes (plus fiable que le header HTTP seul)
    const isPng = buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    const isJpg = buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    if (isPng || ct.includes('png')) return { bytes: buf, mimeType: 'image/png' };
    if (isJpg || ct.includes('jpeg') || ct.includes('jpg')) return { bytes: buf, mimeType: 'image/jpeg' };
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function generateSanitaireClientReportPdf(
  input: SanitaireClientPdfInput
): Promise<{ bytes: Uint8Array; base64: string; filename: string; pageCount: number }> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(toPdfSafeText(`Synthèse Tournée Sanitaire - ${input.secteur} (${input.displayDate})`));
  pdfDoc.setAuthor('Groupe Facility');
  pdfDoc.setSubject(toPdfSafeText(`Compte-rendu client - ${input.secteur}`));
  pdfDoc.setCreator('Hub Global Groupe Facility');

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const sortedPassages = [...input.passages].sort((a, b) => a.heure.localeCompare(b.heure));
  const incidentsFromPassages = sortedPassages.filter((p) => p.resultat !== 'RAS' || p.ferme || p.tag || p.sdf);
  const totalIncidents = Math.max(incidentsFromPassages.length, input.anomaliesOfDay.length);
  const completionPct =
    input.totalScheduledSites > 0
      ? Math.min(100, Math.round((input.doneSitesCount / input.totalScheduledSites) * 100))
      : 100;

  let page: PDFPage = pdfDoc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H;

  const ensureSpace = (neededHeight: number, onNewPage?: () => void) => {
    if (y - neededHeight < FOOTER_H + 14) {
      page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      // Mini bandeau d'en-tête sur pages suivantes
      page.drawRectangle({ x: 0, y: PAGE_H - 34, width: PAGE_W, height: 34, color: COLOR_NAVY });
      page.drawRectangle({ x: 0, y: PAGE_H - 37, width: PAGE_W, height: 3, color: COLOR_BLUE });
      page.drawText(
        toPdfSafeText(`GROUPE FACILITY  |  Synthèse Tournée Sanitaire - ${input.secteur} (${input.displayDate})`),
        { x: MARGIN_X, y: PAGE_H - 22, size: 9, font: fontBold, color: COLOR_WHITE }
      );
      y = PAGE_H - 54;
      if (onNewPage) onNewPage();
    }
  };

  // ============================================================================
  // 1. BANDEAU D'EN-TETE OFFICIEL GROUPE FACILITY
  // ============================================================================
  const headerH = 92;
  page.drawRectangle({ x: 0, y: PAGE_H - headerH, width: PAGE_W, height: headerH, color: COLOR_NAVY });
  // Barre accent bicolore (Bleu principal + Jaune principal Charte Facility)
  page.drawRectangle({ x: 0, y: PAGE_H - headerH - 4, width: PAGE_W * 0.72, height: 4, color: COLOR_BLUE });
  page.drawRectangle({ x: PAGE_W * 0.72, y: PAGE_H - headerH - 4, width: PAGE_W * 0.28, height: 4, color: COLOR_YELLOW });

  page.drawRectangle({ x: MARGIN_X, y: PAGE_H - 31, width: 3.5, height: 11, color: COLOR_YELLOW });
  page.drawText(toPdfSafeText('GROUPE FACILITY  |  SYNTHÈSE CLIENT TOURNÉE SANITAIRE'), {
    x: MARGIN_X + 10,
    y: PAGE_H - 28,
    size: 8.5,
    font: fontBold,
    color: rgb(0xba / 255, 0xe6 / 255, 0xfd / 255),
  });

  const titleText = toPdfSafeText(
    `Compte-rendu d'intervention - ${input.secteur}${input.creneau ? ` (${input.creneau})` : ''}`
  );
  page.drawText(titleText, {
    x: MARGIN_X,
    y: PAGE_H - 53,
    size: 16,
    font: fontBold,
    color: COLOR_WHITE,
  });

  const timeSpan = input.tourStartTime
    ? `Départ ${input.tourStartTime} -> Clôture ${input.hhmm}`
    : `Édition à ${input.hhmm}`;
  const metaLine = toPdfSafeText(
    `${input.dayLabel} ${input.displayDate}  |  ${timeSpan}  |  Agent(s) : ${input.salarie || 'Équipe terrain'}`
  );
  page.drawText(metaLine, {
    x: MARGIN_X,
    y: PAGE_H - 73,
    size: 9.2,
    font: fontRegular,
    color: rgb(0xe0 / 255, 0xf2 / 255, 0xfe / 255),
  });

  // Badge statut global à droite du bandeau
  const hasClosure = sortedPassages.some((p) => p.ferme || p.resultat === 'Fermé');
  const badgeText = toPdfSafeText(
    hasClosure
      ? 'FERMETURE SIGNALÉE'
      : totalIncidents > 0
        ? `${totalIncidents} ANOMALIE${totalIncidents > 1 ? 'S' : ''}`
        : input.missingSites.length > 0
          ? `${input.missingSites.length} NON SCANNÉ${input.missingSites.length > 1 ? 'S' : ''}`
          : 'TOURNÉE CONFORME'
  );
  const badgeBg = hasClosure
    ? COLOR_RED
    : totalIncidents > 0
      ? COLOR_ORANGE
      : input.missingSites.length > 0
        ? COLOR_YELLOW
        : COLOR_GREEN;
  const badgeW = fontBold.widthOfTextAtSize(badgeText, 8.5) + 18;
  page.drawRectangle({
    x: PAGE_W - MARGIN_X - badgeW,
    y: PAGE_H - 35,
    width: badgeW,
    height: 20,
    color: badgeBg,
  });
  page.drawText(badgeText, {
    x: PAGE_W - MARGIN_X - badgeW + 9,
    y: PAGE_H - 28,
    size: 8.5,
    font: fontBold,
    color: COLOR_WHITE,
  });

  y = PAGE_H - headerH - 16;

  // ============================================================================
  // 2. BANDEAU JOUR DE MARCHE (SI ACTIF)
  // ============================================================================
  if (input.marketInfo) {
    const marketText = toPdfSafeText(
      `Jour de marché (${input.dayLabel}) : ${input.marketInfo.note || 'Organisation spécifique jour de marché appliquée.'}`
    );
    const mLines = wrapText(marketText, fontBold, 9, CONTENT_W - 24, 2);
    const boxH = 14 + mLines.length * 13;
    page.drawRectangle({
      x: MARGIN_X,
      y: y - boxH,
      width: CONTENT_W,
      height: boxH,
      color: COLOR_AMBER_BG,
      borderColor: COLOR_YELLOW,
      borderWidth: 1,
    });
    page.drawRectangle({ x: MARGIN_X, y: y - boxH, width: 4, height: boxH, color: COLOR_YELLOW });
    mLines.forEach((line, idx) => {
      page.drawText(line, {
        x: MARGIN_X + 12,
        y: y - 16 - idx * 13,
        size: 9,
        font: idx === 0 ? fontBold : fontRegular,
        color: COLOR_AMBER_TEXT,
      });
    });
    y -= boxH + 12;
  }

  // ============================================================================
  // 3. CARTES KPI SYNTHETIQUES (4 BLOCS ALIGNES)
  // ============================================================================
  const kpiGap = 10;
  const kpiW = (CONTENT_W - kpiGap * 3) / 4;
  const kpiH = 52;
  const kpis = [
    {
      label: 'SANITAIRES CONTRÔLÉS',
      value: `${input.doneSitesCount} / ${input.totalScheduledSites}`,
      sub: `${completionPct} % réalisés`,
      accent: COLOR_BLUE,
      valColor: COLOR_NAVY,
    },
    {
      label: 'PASSAGES ENREGISTRÉS',
      value: `${sortedPassages.length}`,
      sub: '1er / 2e / 3e passages',
      accent: COLOR_BLUE_DARK,
      valColor: COLOR_NAVY,
    },
    {
      label: 'ANOMALIES / TAGS / FERM.',
      value: `${totalIncidents}`,
      sub: totalIncidents === 0 ? 'Aucune anomalie' : 'Détail ci-dessous',
      accent: totalIncidents > 0 ? COLOR_ORANGE : COLOR_GREEN,
      valColor: totalIncidents > 0 ? COLOR_ORANGE : COLOR_GREEN,
    },
    {
      label: 'NON SCANNÉS',
      value: `${input.missingSites.length}`,
      sub: input.missingSites.length === 0 ? 'Tournée complète' : 'À vérifier',
      accent: input.missingSites.length > 0 ? COLOR_RED : COLOR_GREEN,
      valColor: input.missingSites.length > 0 ? COLOR_RED : COLOR_GREEN,
    },
  ];

  kpis.forEach((k, idx) => {
    const kx = MARGIN_X + idx * (kpiW + kpiGap);
    page.drawRectangle({
      x: kx,
      y: y - kpiH,
      width: kpiW,
      height: kpiH,
      color: COLOR_WHITE,
      borderColor: COLOR_BORDER,
      borderWidth: 1,
    });
    page.drawRectangle({ x: kx, y: y - 3, width: kpiW, height: 3, color: k.accent });
    page.drawText(toPdfSafeText(k.label), {
      x: kx + 9,
      y: y - 16,
      size: 6.8,
      font: fontBold,
      color: COLOR_MUTED,
    });
    page.drawText(k.value, {
      x: kx + 9,
      y: y - 34,
      size: 16,
      font: fontBold,
      color: k.valColor,
    });
    page.drawText(toPdfSafeText(k.sub), {
      x: kx + 9,
      y: y - 46,
      size: 7.4,
      font: fontRegular,
      color: COLOR_SLATE,
    });
  });

  y -= kpiH + 14;

  // ============================================================================
  // 4. TABLEAU DETAILLE DES PASSAGES DU JOUR
  // ============================================================================
  const drawSectionTitle = (title: string, subtitle?: string) => {
    ensureSpace(34);
    page.drawRectangle({ x: MARGIN_X, y: y - 15, width: 4, height: 15, color: COLOR_BLUE });
    page.drawText(toPdfSafeText(title), {
      x: MARGIN_X + 10,
      y: y - 12,
      size: 11.5,
      font: fontBold,
      color: COLOR_NAVY,
    });
    if (subtitle) {
      page.drawText(toPdfSafeText(subtitle), {
        x: MARGIN_X + 10,
        y: y - 24,
        size: 8.2,
        font: fontRegular,
        color: COLOR_MUTED,
      });
      y -= 32;
    } else {
      y -= 22;
    }
  };

  drawSectionTitle(
    '1. Détail des passages effectués',
    `${sortedPassages.length} intervention(s) horodatée(s) sur ${input.secteur}`
  );

  const cols = [
    { label: 'Sanitaire', width: 155 },
    { label: 'Passage', width: 64 },
    { label: 'Heure', width: 42 },
    { label: 'Agent', width: 76 },
    { label: 'État', width: 62 },
    { label: 'Observations / Détails', width: CONTENT_W - 155 - 64 - 42 - 76 - 62 },
  ];

  const drawTableHeader = () => {
    const thH = 22;
    page.drawRectangle({ x: MARGIN_X, y: y - thH, width: CONTENT_W, height: thH, color: COLOR_NAVY });
    let cx = MARGIN_X;
    for (const c of cols) {
      page.drawText(toPdfSafeText(c.label), {
        x: cx + 6,
        y: y - 14,
        size: 8.2,
        font: fontBold,
        color: COLOR_WHITE,
      });
      cx += c.width;
    }
    y -= thH;
  };

  if (sortedPassages.length === 0) {
    ensureSpace(34);
    page.drawRectangle({
      x: MARGIN_X,
      y: y - 28,
      width: CONTENT_W,
      height: 28,
      color: COLOR_ROW_ALT,
      borderColor: COLOR_BORDER,
      borderWidth: 1,
    });
    page.drawText(toPdfSafeText('Aucun passage enregistré pour ce secteur sur cette période.'), {
      x: MARGIN_X + 10,
      y: y - 17,
      size: 9,
      font: fontRegular,
      color: COLOR_MUTED,
    });
    y -= 40;
  } else {
    ensureSpace(46);
    drawTableHeader();

    sortedPassages.forEach((p, idx) => {
      const sanLines = wrapText(
        p.code ? `${p.sanitaire} (${p.code})` : p.sanitaire,
        fontBold,
        8.2,
        cols[0].width - 10,
        2
      );
      const flags: string[] = [];
      if (p.anomalies) flags.push(p.anomalies);
      if (p.tag && !/tag/i.test(p.anomalies)) flags.push('Tag');
      if (p.sdf && !/sdf/i.test(p.anomalies)) flags.push('Présence SDF');
      if (p.commentaire) flags.push(p.commentaire);
      const obsText = flags.join(' - ') || (p.resultat === 'RAS' ? 'Conforme' : '-');
      const obsLines = wrapText(obsText, fontRegular, 8, cols[5].width - 10, 3);
      const agentLines = wrapText(p.salarie || '-', fontRegular, 8, cols[3].width - 10, 2);

      const lineCount = Math.max(sanLines.length, obsLines.length, agentLines.length, 1);
      const rowH = Math.max(22, 10 + lineCount * 11);

      ensureSpace(rowH + 4, drawTableHeader);

      const bg = idx % 2 === 0 ? COLOR_WHITE : COLOR_ROW_ALT;
      page.drawRectangle({
        x: MARGIN_X,
        y: y - rowH,
        width: CONTENT_W,
        height: rowH,
        color: bg,
        borderColor: COLOR_BORDER,
        borderWidth: 0.5,
      });

      let cx = MARGIN_X;
      // Col 0 : Sanitaire
      sanLines.forEach((line, li) => {
        page.drawText(line, {
          x: cx + 6,
          y: y - 13 - li * 11,
          size: 8.2,
          font: fontBold,
          color: COLOR_NAVY,
        });
      });
      cx += cols[0].width;

      // Col 1 : Passage
      page.drawText(toPdfSafeText(p.passageLabel || '1er passage').slice(0, 14), {
        x: cx + 6,
        y: y - 13,
        size: 8,
        font: fontRegular,
        color: COLOR_SLATE,
      });
      cx += cols[1].width;

      // Col 2 : Heure
      page.drawText(toPdfSafeText(p.heure || '-'), {
        x: cx + 6,
        y: y - 13,
        size: 8.2,
        font: fontBold,
        color: COLOR_NAVY,
      });
      cx += cols[2].width;

      // Col 3 : Agent
      agentLines.forEach((line, li) => {
        page.drawText(line, {
          x: cx + 6,
          y: y - 13 - li * 11,
          size: 8,
          font: fontRegular,
          color: COLOR_SLATE,
        });
      });
      cx += cols[3].width;

      // Col 4 : Etat (pastille couleur)
      const isFerme = p.ferme || p.resultat === 'Fermé';
      const isRas = !isFerme && p.resultat === 'RAS' && !p.tag && !p.sdf;
      const stLabel = isFerme ? 'Fermé' : isRas ? 'RAS' : 'Anomalie';
      const stBg = isFerme ? COLOR_RED_BG : isRas ? COLOR_GREEN_BG : COLOR_AMBER_BG;
      const stColor = isFerme ? COLOR_RED : isRas ? COLOR_GREEN : COLOR_ORANGE;
      page.drawRectangle({
        x: cx + 5,
        y: y - 18,
        width: cols[4].width - 10,
        height: 14,
        color: stBg,
      });
      page.drawText(stLabel, {
        x: cx + 10,
        y: y - 14,
        size: 7.8,
        font: fontBold,
        color: stColor,
      });
      cx += cols[4].width;

      // Col 5 : Observations
      obsLines.forEach((line, li) => {
        page.drawText(line, {
          x: cx + 6,
          y: y - 13 - li * 11,
          size: 8,
          font: fontRegular,
          color: COLOR_SLATE,
        });
      });

      y -= rowH;
    });
    y -= 16;
  }

  // ============================================================================
  // 5. SECTION ANOMALIES, TAGS, SDF & FERMETURES + PHOTOS JUSTIFICATIVES
  // ============================================================================
  // Fusionne anomalies dédiées + incidents issus des passages sans doublon évident
  interface ConsolidatedIncident {
    title: string;
    code: string;
    type: string;
    heure: string;
    salarie: string;
    detail: string;
    commentaire: string;
    statut?: string;
    photoUrl?: string;
  }

  const incidentMap = new Map<string, ConsolidatedIncident>();
  for (const a of input.anomaliesOfDay) {
    const key = `${a.code}|${a.heure}|${a.type.toLowerCase()}`;
    incidentMap.set(key, {
      title: a.sanitaire,
      code: a.code,
      type: a.type,
      heure: a.heure,
      salarie: a.salarie,
      detail: a.detail,
      commentaire: a.commentaire,
      statut: a.statut,
      photoUrl: a.photoUrl,
    });
  }
  for (const p of incidentsFromPassages) {
    const incType = p.ferme || p.resultat === 'Fermé' ? 'Fermeture' : p.tag ? 'Tag' : p.sdf ? 'Présence SDF' : 'Anomalie';
    const key = `${p.code}|${p.heure}|${incType.toLowerCase()}`;
    const existing = incidentMap.get(key);
    if (existing) {
      if (!existing.photoUrl && p.photoUrl) existing.photoUrl = p.photoUrl;
    } else {
      incidentMap.set(key, {
        title: p.sanitaire,
        code: p.code,
        type: incType,
        heure: p.heure,
        salarie: p.salarie,
        detail: p.anomalies || p.resultat,
        commentaire: p.commentaire,
        photoUrl: p.photoUrl,
      });
    }
  }
  const consolidatedIncidents = Array.from(incidentMap.values()).sort((a, b) => a.heure.localeCompare(b.heure));

  if (consolidatedIncidents.length > 0) {
    drawSectionTitle(
      '2. Anomalies, Tags, Présence SDF & Fermetures',
      `${consolidatedIncidents.length} signalement(s) constaté(s) sur la tournée`
    );

    for (const inc of consolidatedIncidents) {
      const isFerm = inc.type.toLowerCase().includes('ferm');
      const detailText = [inc.detail, inc.commentaire].filter(Boolean).join(' - ') || 'Signalé sur place';
      const detailLines = wrapText(detailText, fontRegular, 8.6, CONTENT_W - 28, 3);
      const cardH = 32 + detailLines.length * 12;

      ensureSpace(cardH + 8);
      page.drawRectangle({
        x: MARGIN_X,
        y: y - cardH,
        width: CONTENT_W,
        height: cardH,
        color: isFerm ? COLOR_RED_BG : COLOR_AMBER_BG,
        borderColor: isFerm ? COLOR_RED_BORDER : COLOR_YELLOW,
        borderWidth: 0.8,
      });
      page.drawRectangle({
        x: MARGIN_X,
        y: y - cardH,
        width: 4,
        height: cardH,
        color: isFerm ? COLOR_RED : COLOR_ORANGE,
      });

      const headerLine = toPdfSafeText(
        `[${inc.type.toUpperCase()}]  ${inc.title}${inc.code ? ` (${inc.code})` : ''}`
      );
      page.drawText(headerLine, {
        x: MARGIN_X + 12,
        y: y - 14,
        size: 9.2,
        font: fontBold,
        color: isFerm ? COLOR_RED : COLOR_NAVY,
      });

      const metaRight = toPdfSafeText(
        `${inc.heure || '-'}${inc.salarie ? ` - ${inc.salarie}` : ''}${inc.statut ? ` (${inc.statut})` : ''}`
      );
      const mrW = fontBold.widthOfTextAtSize(metaRight, 8);
      page.drawText(metaRight, {
        x: PAGE_W - MARGIN_X - mrW - 10,
        y: y - 14,
        size: 8,
        font: fontBold,
        color: COLOR_SLATE,
      });

      detailLines.forEach((line, li) => {
        page.drawText(line, {
          x: MARGIN_X + 12,
          y: y - 28 - li * 12,
          size: 8.6,
          font: fontRegular,
          color: COLOR_SLATE,
        });
      });

      y -= cardH + 8;
    }

    // Téléchargement & intégration des photos justificatives disponibles (max 6 photos pour rester sous ~2 Mo)
    const photoCandidates: Array<{ url: string; caption: string }> = [];
    const seenUrls = new Set<string>();
    for (const inc of consolidatedIncidents) {
      if (inc.photoUrl && !seenUrls.has(inc.photoUrl)) {
        seenUrls.add(inc.photoUrl);
        photoCandidates.push({
          url: inc.photoUrl,
          caption: `${inc.title} (${inc.heure || '-'}) - ${inc.type}`,
        });
      }
    }
    for (const p of sortedPassages) {
      if (p.photoUrl && !seenUrls.has(p.photoUrl)) {
        seenUrls.add(p.photoUrl);
        photoCandidates.push({
          url: p.photoUrl,
          caption: `${p.sanitaire} (${p.heure || '-'}) - ${p.resultat}`,
        });
      }
    }

    const fetchedPhotos: Array<{ img: PDFImage; caption: string }> = [];
    for (const cand of photoCandidates.slice(0, 6)) {
      const data = await fetchImageBytesSafe(cand.url, input.preloadedPhotosByUrl);
      if (!data) continue;
      try {
        const embedded =
          data.mimeType === 'image/png' ? await pdfDoc.embedPng(data.bytes) : await pdfDoc.embedJpg(data.bytes);
        fetchedPhotos.push({ img: embedded, caption: cand.caption });
      } catch {
        // Ignore image corrompue sans jamais faire échouer le PDF
      }
    }

    if (fetchedPhotos.length > 0) {
      y -= 2;
      ensureSpace(142);
      page.drawText(`Photos justificatives prises sur place (${fetchedPhotos.length})`, {
        x: MARGIN_X,
        y: y - 10,
        size: 9.2,
        font: fontBold,
        color: COLOR_BLUE_DARK,
      });
      y -= 18;

      const photoGap = 12;
      const cellW = (CONTENT_W - photoGap) / 2;
      const imgMaxH = 102;
      const cellH = imgMaxH + 22;

      for (let i = 0; i < fetchedPhotos.length; i += 2) {
        ensureSpace(cellH + 10);
        const pair = fetchedPhotos.slice(i, i + 2);
        pair.forEach((item, colIdx) => {
          const bx = MARGIN_X + colIdx * (cellW + photoGap);
          page.drawRectangle({
            x: bx,
            y: y - cellH,
            width: cellW,
            height: cellH,
            color: COLOR_WHITE,
            borderColor: COLOR_BORDER,
            borderWidth: 1,
          });
          const dims = item.img.scaleToFit(cellW - 12, imgMaxH - 6);
          const ix = bx + (cellW - dims.width) / 2;
          const iy = y - 6 - imgMaxH + (imgMaxH - dims.height) / 2;
          page.drawImage(item.img, { x: ix, y: iy, width: dims.width, height: dims.height });

          const capLines = wrapText(item.caption, fontRegular, 7.6, cellW - 14, 1);
          page.drawText(capLines[0], {
            x: bx + 7,
            y: y - cellH + 8,
            size: 7.6,
            font: fontBold,
            color: COLOR_SLATE,
          });
        });
        y -= cellH + 10;
      }
    }
    y -= 6;
  }

  // ============================================================================
  // 6. SANITAIRES NON SCANNES (SI PRESENT)
  // ============================================================================
  if (input.missingSites.length > 0) {
    const sectionNum = consolidatedIncidents.length > 0 ? '3' : '2';
    drawSectionTitle(
      `${sectionNum}. Sanitaires programmés non scannés`,
      `${input.missingSites.length} site(s) sans passage enregistré à l'heure d'édition`
    );

    const namesText = input.missingSites
      .map((m) => `${m.name}${m.code ? ` (${m.code})` : ''}`)
      .join('  |  ');
    const lines = wrapText(namesText, fontRegular, 8.8, CONTENT_W - 24, 6);
    const boxH = 16 + lines.length * 13;
    ensureSpace(boxH + 10);
    page.drawRectangle({
      x: MARGIN_X,
      y: y - boxH,
      width: CONTENT_W,
      height: boxH,
      color: COLOR_RED_BG,
      borderColor: COLOR_RED_BORDER,
      borderWidth: 1,
    });
    page.drawRectangle({ x: MARGIN_X, y: y - boxH, width: 4, height: boxH, color: COLOR_RED });
    lines.forEach((line, idx) => {
      page.drawText(line, {
        x: MARGIN_X + 12,
        y: y - 16 - idx * 13,
        size: 8.8,
        font: fontBold,
        color: COLOR_RED,
      });
    });
    y -= boxH + 12;
  }

  // ============================================================================
  // 7. PIED DE PAGE PAGINE SUR CHAQUE PAGE
  // ============================================================================
  const allPages = pdfDoc.getPages();
  const totalPages = allPages.length;
  const footerLeft = toPdfSafeText(
    `Groupe Facility - Synthèse client Tournée Sanitaire (${input.secteur} - ${input.displayDate})`
  );

  allPages.forEach((p, idx) => {
    p.drawLine({
      start: { x: MARGIN_X, y: FOOTER_H - 6 },
      end: { x: PAGE_W - MARGIN_X, y: FOOTER_H - 6 },
      thickness: 0.75,
      color: COLOR_BORDER,
    });
    p.drawText(footerLeft, {
      x: MARGIN_X,
      y: 18,
      size: 7.8,
      font: fontRegular,
      color: COLOR_MUTED,
    });
    const pageLabel = `Page ${idx + 1} / ${totalPages}`;
    const plW = fontBold.widthOfTextAtSize(pageLabel, 8);
    p.drawText(pageLabel, {
      x: PAGE_W - MARGIN_X - plW,
      y: 18,
      size: 8,
      font: fontBold,
      color: COLOR_NAVY,
    });
  });

  const bytes = await pdfDoc.save();
  const base64 = Buffer.from(bytes).toString('base64');
  const filename = buildSanitaireReportPdfFilename(input.secteur, input.displayDate, input.creneau);

  return { bytes, base64, filename, pageCount: totalPages };
}
