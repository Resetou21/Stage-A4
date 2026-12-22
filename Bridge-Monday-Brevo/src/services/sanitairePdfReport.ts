import { PDFDocument, PDFFont, PDFImage, PDFPage, RGB, StandardFonts, rgb } from 'pdf-lib';
import { FACILITY_LOGO_PNG_BASE64 } from '../assets/facilityLogoBase64';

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
const COLOR_NAVY_DEEP = rgb(0x13 / 255, 0x33 / 255, 0x4c / 255);
const COLOR_BLUE = rgb(0x39 / 255, 0xa9 / 255, 0xdc / 255); // #39A9DC
const COLOR_BLUE_DARK = rgb(0x39 / 255, 0x89 / 255, 0xb7 / 255); // #3989B7
const COLOR_BLUE_SOFT = rgb(0xeb / 255, 0xf6 / 255, 0xfc / 255); // #EBF6FC
const COLOR_YELLOW = rgb(0xf7 / 255, 0xac / 255, 0x37 / 255); // #F7AC37
const COLOR_ORANGE = rgb(0xd6 / 255, 0x69 / 255, 0x27 / 255); // #D66927
const COLOR_GREEN = rgb(0x05 / 255, 0x96 / 255, 0x69 / 255); // #059669
const COLOR_GREEN_BG = rgb(0xec / 255, 0xfd / 255, 0xf5 / 255);
const COLOR_GREEN_BORDER = rgb(0xa7 / 255, 0xf3 / 255, 0xd0 / 255);
const COLOR_RED = rgb(0xb9 / 255, 0x1c / 255, 0x1c / 255);
const COLOR_RED_BG = rgb(0xfe / 255, 0xf2 / 255, 0xf2 / 255);
const COLOR_RED_BORDER = rgb(0xfe / 255, 0xca / 255, 0xca / 255);
const COLOR_AMBER_BG = rgb(0xff / 255, 0xfb / 255, 0xeb / 255);
const COLOR_AMBER_BORDER = rgb(0xfd / 255, 0xe6 / 255, 0x8a / 255);
const COLOR_AMBER_TEXT = rgb(0x92 / 255, 0x40 / 255, 0x0e / 255);
const COLOR_PURPLE = rgb(0x7e / 255, 0x22 / 255, 0xce / 255);
const COLOR_SLATE = rgb(0x33 / 255, 0x41 / 255, 0x55 / 255);
const COLOR_MUTED = rgb(0x64 / 255, 0x74 / 255, 0x8b / 255);
const COLOR_ROW_ALT = rgb(0xf8 / 255, 0xfb / 255, 0xfd / 255);
const COLOR_SOFT_BG = rgb(0xf4 / 255, 0xf8 / 255, 0xfb / 255);
const COLOR_BORDER = rgb(0xd9 / 255, 0xea / 255, 0xf4 / 255);
const COLOR_BORDER_LIGHT = rgb(0xe6 / 255, 0xef / 255, 0xf5 / 255);
const COLOR_WHITE = rgb(1, 1, 1);

const PAGE_W = 595.28; // A4 portrait
const PAGE_H = 841.89;
const MARGIN_X = 36;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const FOOTER_H = 38;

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
      if (current) pushCurrent();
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

function drawPill(
  page: PDFPage,
  opts: {
    x: number;
    y: number;
    text: string;
    font: PDFFont;
    size: number;
    bg: RGB;
    color: RGB;
    border?: RGB;
    padX?: number;
    height?: number;
    fixedWidth?: number;
  }
): number {
  const safe = toPdfSafeText(opts.text);
  const padX = opts.padX ?? 7;
  const h = opts.height ?? 15;
  const textW = opts.font.widthOfTextAtSize(safe, opts.size);
  const w = opts.fixedWidth ?? textW + padX * 2;
  page.drawRectangle({
    x: opts.x,
    y: opts.y,
    width: w,
    height: h,
    color: opts.bg,
    ...(opts.border ? { borderColor: opts.border, borderWidth: 0.7 } : {}),
  });
  const tx = opts.x + (w - textW) / 2;
  const ty = opts.y + (h - opts.size) / 2 + 1.4;
  page.drawText(safe, { x: tx, y: ty, size: opts.size, font: opts.font, color: opts.color });
  return w;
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
  let facilityLogo: PDFImage | null = null;
  try {
    facilityLogo = await pdfDoc.embedPng(Buffer.from(FACILITY_LOGO_PNG_BASE64, 'base64'));
  } catch {
    facilityLogo = null;
  }

  const formatFrHhMm = (raw?: string) => String(raw || '').trim().replace(':', 'h');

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
      page.drawRectangle({ x: 0, y: PAGE_H - 34, width: PAGE_W, height: 34, color: COLOR_NAVY });
      page.drawRectangle({ x: 0, y: PAGE_H - 37, width: PAGE_W * 0.72, height: 3, color: COLOR_BLUE });
      page.drawRectangle({ x: PAGE_W * 0.72, y: PAGE_H - 37, width: PAGE_W * 0.28, height: 3, color: COLOR_YELLOW });
      page.drawText(
        toPdfSafeText(`GROUPE FACILITY  |  Synthèse Tournée Sanitaire - ${input.secteur} (${input.displayDate})`),
        { x: MARGIN_X, y: PAGE_H - 22, size: 8.8, font: fontBold, color: COLOR_WHITE }
      );
      y = PAGE_H - 52;
      if (onNewPage) onNewPage();
    }
  };

  // ============================================================================
  // 1. BANDEAU D'EN-TÊTE OFFICIEL GROUPE FACILITY (LOGO OFFICIEL + BANDEAU NAVY)
  // ============================================================================
  const headerH = 92;
  const logoBlockW = facilityLogo ? 104 : 0;
  const rightPanelW = 166;
  const textStartX = facilityLogo ? logoBlockW + 16 : MARGIN_X;
  const centerMaxW = PAGE_W - rightPanelW - textStartX - 12;

  // Fond navy principal + panneau droit foncé
  page.drawRectangle({ x: 0, y: PAGE_H - headerH, width: PAGE_W, height: headerH, color: COLOR_NAVY });
  page.drawRectangle({ x: PAGE_W - rightPanelW, y: PAGE_H - headerH, width: rightPanelW, height: headerH, color: COLOR_NAVY_DEEP });

  // Cartouche blanc gauche dédié au logo officiel (espace libre respecté, proportions 1:1 intactes)
  if (facilityLogo) {
    page.drawRectangle({ x: 0, y: PAGE_H - headerH, width: logoBlockW, height: headerH, color: COLOR_WHITE });
    page.drawRectangle({ x: logoBlockW, y: PAGE_H - headerH, width: 3, height: headerH, color: COLOR_BLUE });
    const logoDims = facilityLogo.scaleToFit(76, 76);
    page.drawImage(facilityLogo, {
      x: (logoBlockW - logoDims.width) / 2,
      y: PAGE_H - headerH + (headerH - logoDims.height) / 2,
      width: logoDims.width,
      height: logoDims.height,
    });
  }

  // Barre accent bicolore officielle (Bleu principal + Jaune principal Charte Facility)
  page.drawRectangle({ x: 0, y: PAGE_H - headerH - 4, width: PAGE_W * 0.72, height: 4, color: COLOR_BLUE });
  page.drawRectangle({ x: PAGE_W * 0.72, y: PAGE_H - headerH - 4, width: PAGE_W * 0.28, height: 4, color: COLOR_YELLOW });

  // Surtitre centre
  page.drawRectangle({ x: textStartX, y: PAGE_H - 29, width: 3.5, height: 10.5, color: COLOR_YELLOW });
  page.drawText(toPdfSafeText('SYNTHÈSE CLIENT  ·  TOURNÉE SANITAIRE'), {
    x: textStartX + 9,
    y: PAGE_H - 26,
    size: 8,
    font: fontBold,
    color: rgb(0x93 / 255, 0xd8 / 255, 0xf8 / 255),
  });

  // Titre principal (auto-adapté si nom de secteur long)
  const titleText = toPdfSafeText(
    `${input.secteur}${input.creneau ? ` (${input.creneau})` : ''}`
  );
  const titleSize = fontBold.widthOfTextAtSize(titleText, 18) <= centerMaxW ? 18 : 14.5;
  page.drawText(titleText, {
    x: textStartX,
    y: PAGE_H - 53,
    size: titleSize,
    font: fontBold,
    color: COLOR_WHITE,
  });

  // Ligne agent(s)
  const agentsLine = wrapText(
    `Intervenant(s) : ${input.salarie || 'Équipe terrain'}`,
    fontRegular,
    9,
    centerMaxW,
    1
  )[0];
  page.drawText(agentsLine, {
    x: textStartX,
    y: PAGE_H - 73,
    size: 9,
    font: fontRegular,
    color: rgb(0xd9 / 255, 0xee / 255, 0xfc / 255),
  });

  // Bloc droit : Badge statut + Date + Horaire (alignés à droite)
  const hasClosure = sortedPassages.some((p) => p.ferme || p.resultat === 'Fermé');
  const badgeText = hasClosure
    ? 'FERMETURE SIGNALÉE'
    : totalIncidents > 0
      ? `${totalIncidents} ANOMALIE${totalIncidents > 1 ? 'S' : ''}`
      : input.missingSites.length > 0
        ? `${input.missingSites.length} NON SCANNÉ${input.missingSites.length > 1 ? 'S' : ''}`
        : 'TOURNÉE CONFORME';
  const badgeBg = hasClosure
    ? COLOR_RED
    : totalIncidents > 0
      ? COLOR_ORANGE
      : input.missingSites.length > 0
        ? COLOR_YELLOW
        : COLOR_GREEN;
  const badgeSafe = toPdfSafeText(badgeText);
  const badgeW = fontBold.widthOfTextAtSize(badgeSafe, 8) + 16;
  drawPill(page, {
    x: PAGE_W - MARGIN_X - badgeW,
    y: PAGE_H - 35,
    text: badgeSafe,
    font: fontBold,
    size: 8,
    bg: badgeBg,
    color: COLOR_WHITE,
    height: 19,
    fixedWidth: badgeW,
  });

  const dateRight = toPdfSafeText(`${input.dayLabel} ${input.displayDate}`);
  const drW = fontBold.widthOfTextAtSize(dateRight, 9.6);
  page.drawText(dateRight, {
    x: PAGE_W - MARGIN_X - drW,
    y: PAGE_H - 56,
    size: 9.6,
    font: fontBold,
    color: COLOR_WHITE,
  });

  const timeSpan = toPdfSafeText(
    input.tourStartTime
      ? `${formatFrHhMm(input.tourStartTime)} - ${formatFrHhMm(input.hhmm)}`
      : `Édition à ${formatFrHhMm(input.hhmm)}`
  );
  const tsW = fontRegular.widthOfTextAtSize(timeSpan, 8.6);
  page.drawText(timeSpan, {
    x: PAGE_W - MARGIN_X - tsW,
    y: PAGE_H - 72,
    size: 8.6,
    font: fontRegular,
    color: rgb(0xba / 255, 0xe6 / 255, 0xfd / 255),
  });

  y = PAGE_H - headerH - 16;

  // ============================================================================
  // 2. BANDEAU JOUR DE MARCHÉ (SI ACTIF)
  // ============================================================================
  if (input.marketInfo) {
    const marketNote = toPdfSafeText(
      input.marketInfo.note || 'Organisation spécifique jour de marché appliquée.'
    );
    const pillLabel = `JOUR DE MARCHÉ (${input.dayLabel.toUpperCase()})`;
    const pillW = fontBold.widthOfTextAtSize(toPdfSafeText(pillLabel), 7.4) + 14;
    const noteLines = wrapText(marketNote, fontRegular, 8.6, CONTENT_W - pillW - 28, 2);
    const boxH = Math.max(26, 12 + noteLines.length * 12);

    page.drawRectangle({
      x: MARGIN_X,
      y: y - boxH,
      width: CONTENT_W,
      height: boxH,
      color: COLOR_AMBER_BG,
      borderColor: COLOR_AMBER_BORDER,
      borderWidth: 0.9,
    });
    page.drawRectangle({ x: MARGIN_X, y: y - boxH, width: 3.5, height: boxH, color: COLOR_YELLOW });
    drawPill(page, {
      x: MARGIN_X + 10,
      y: y - boxH / 2 - 7.5,
      text: pillLabel,
      font: fontBold,
      size: 7.4,
      bg: COLOR_YELLOW,
      color: COLOR_WHITE,
      height: 15,
      fixedWidth: pillW,
    });
    noteLines.forEach((line, idx) => {
      page.drawText(line, {
        x: MARGIN_X + 18 + pillW,
        y: y - (noteLines.length === 1 ? boxH / 2 + 3 : 14 + idx * 12),
        size: 8.6,
        font: fontBold,
        color: COLOR_AMBER_TEXT,
      });
    });
    y -= boxH + 12;
  }

  // ============================================================================
  // 3. CARTES KPI SYNTHÉTIQUES (4 BLOCS + BARRE DE PROGRESSION)
  // ============================================================================
  const kpiGap = 10;
  const kpiW = (CONTENT_W - kpiGap * 3) / 4;
  const kpiH = 56;
  const kpis = [
    {
      label: 'SANITAIRES CONTRÔLÉS',
      value: `${input.doneSitesCount} / ${input.totalScheduledSites}`,
      sub: `${completionPct} % réalisés`,
      accent: COLOR_BLUE,
      bg: COLOR_SOFT_BG,
      valColor: COLOR_NAVY,
      progressPct: completionPct,
    },
    {
      label: 'PASSAGES EFFECTUÉS',
      value: `${sortedPassages.length}`,
      sub: '1er / 2e / 3e passages',
      accent: COLOR_BLUE_DARK,
      bg: COLOR_WHITE,
      valColor: COLOR_NAVY,
      progressPct: null as number | null,
    },
    {
      label: 'ANOMALIES / TAGS / FERM.',
      value: `${totalIncidents}`,
      sub: totalIncidents === 0 ? 'RAS sur la tournée' : 'Détail ci-dessous',
      accent: totalIncidents > 0 ? COLOR_ORANGE : COLOR_GREEN,
      bg: totalIncidents > 0 ? COLOR_AMBER_BG : COLOR_GREEN_BG,
      valColor: totalIncidents > 0 ? COLOR_ORANGE : COLOR_GREEN,
      progressPct: null as number | null,
    },
    {
      label: 'NON SCANNÉS',
      value: `${input.missingSites.length}`,
      sub: input.missingSites.length === 0 ? 'Tournée complète' : 'À vérifier',
      accent: input.missingSites.length > 0 ? COLOR_RED : COLOR_GREEN,
      bg: input.missingSites.length > 0 ? COLOR_RED_BG : COLOR_GREEN_BG,
      valColor: input.missingSites.length > 0 ? COLOR_RED : COLOR_GREEN,
      progressPct: null as number | null,
    },
  ];

  kpis.forEach((k, idx) => {
    const kx = MARGIN_X + idx * (kpiW + kpiGap);
    page.drawRectangle({
      x: kx,
      y: y - kpiH,
      width: kpiW,
      height: kpiH,
      color: k.bg,
      borderColor: COLOR_BORDER,
      borderWidth: 0.9,
    });
    page.drawRectangle({ x: kx, y: y - 3, width: kpiW, height: 3, color: k.accent });
    page.drawText(toPdfSafeText(k.label), {
      x: kx + 10,
      y: y - 15,
      size: 6.7,
      font: fontBold,
      color: COLOR_MUTED,
    });
    page.drawText(k.value, {
      x: kx + 10,
      y: y - 35,
      size: 16.5,
      font: fontBold,
      color: k.valColor,
    });
    if (k.progressPct !== null) {
      const barW = kpiW - 20;
      const barY = y - 44;
      page.drawRectangle({ x: kx + 10, y: barY, width: barW, height: 4, color: COLOR_BORDER });
      page.drawRectangle({
        x: kx + 10,
        y: barY,
        width: Math.max(4, (barW * k.progressPct) / 100),
        height: 4,
        color: k.progressPct >= 100 ? COLOR_GREEN : COLOR_BLUE,
      });
      page.drawText(toPdfSafeText(k.sub), {
        x: kx + 10,
        y: y - 53,
        size: 7.2,
        font: fontBold,
        color: COLOR_BLUE_DARK,
      });
    } else {
      page.drawText(toPdfSafeText(k.sub), {
        x: kx + 10,
        y: y - 49,
        size: 7.5,
        font: fontRegular,
        color: COLOR_SLATE,
      });
    }
  });

  y -= kpiH + 16;

  // ============================================================================
  // 4. TABLEAU DÉTAILLÉ DES PASSAGES DU JOUR
  // ============================================================================
  const drawSectionTitle = (num: string, title: string, rightNote?: string) => {
    ensureSpace(30);
    // Pastille numérotée navy + titre + ligne de séparation discrète
    drawPill(page, {
      x: MARGIN_X,
      y: y - 16,
      text: num,
      font: fontBold,
      size: 8.2,
      bg: COLOR_BLUE,
      color: COLOR_WHITE,
      height: 16,
      fixedWidth: 18,
    });
    page.drawText(toPdfSafeText(title), {
      x: MARGIN_X + 25,
      y: y - 12,
      size: 11.2,
      font: fontBold,
      color: COLOR_NAVY,
    });
    if (rightNote) {
      const rnSafe = toPdfSafeText(rightNote);
      const rnW = fontRegular.widthOfTextAtSize(rnSafe, 8.2);
      page.drawText(rnSafe, {
        x: PAGE_W - MARGIN_X - rnW,
        y: y - 11.5,
        size: 8.2,
        font: fontRegular,
        color: COLOR_MUTED,
      });
    }
    page.drawLine({
      start: { x: MARGIN_X, y: y - 21 },
      end: { x: PAGE_W - MARGIN_X, y: y - 21 },
      thickness: 0.7,
      color: COLOR_BORDER,
    });
    y -= 28;
  };

  drawSectionTitle(
    '1',
    'Détail des passages effectués',
    `${sortedPassages.length} intervention(s) horodatée(s) · ${input.secteur}`
  );

  const cols = [
    { label: 'Sanitaire', width: 144, align: 'left' as const },
    { label: 'Passage', width: 60, align: 'left' as const },
    { label: 'Heure', width: 40, align: 'center' as const },
    { label: 'Agent', width: 66, align: 'left' as const },
    { label: 'État', width: 58, align: 'center' as const },
    { label: 'Observations / Détails', width: CONTENT_W - 144 - 60 - 40 - 66 - 58, align: 'left' as const },
  ];

  const drawTableHeader = () => {
    const thH = 22;
    page.drawRectangle({ x: MARGIN_X, y: y - thH, width: CONTENT_W, height: thH, color: COLOR_NAVY });
    let cx = MARGIN_X;
    for (const c of cols) {
      const lbl = toPdfSafeText(c.label);
      const lw = fontBold.widthOfTextAtSize(lbl, 8.2);
      const tx = c.align === 'center' ? cx + (c.width - lw) / 2 : cx + 7;
      page.drawText(lbl, { x: tx, y: y - 14.5, size: 8.2, font: fontBold, color: COLOR_WHITE });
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
      borderWidth: 0.8,
    });
    page.drawText(toPdfSafeText('Aucun passage enregistré pour ce secteur sur cette période.'), {
      x: MARGIN_X + 10,
      y: y - 17,
      size: 9,
      font: fontRegular,
      color: COLOR_MUTED,
    });
    y -= 38;
  } else {
    ensureSpace(48);
    drawTableHeader();

    sortedPassages.forEach((p, idx) => {
      const sanNameLines = wrapText(p.sanitaire, fontBold, 8.3, cols[0].width - 12, 2);
      const flags: string[] = [];
      if (p.anomalies) flags.push(p.anomalies);
      if (p.tag && !/tag/i.test(p.anomalies)) flags.push('Tag');
      if (p.sdf && !/sdf/i.test(p.anomalies)) flags.push('Présence SDF');
      if (p.commentaire) flags.push(p.commentaire);
      const obsText = flags.join(' - ') || (p.resultat === 'RAS' ? 'Conforme' : '-');
      const obsLines = wrapText(obsText, fontRegular, 8, cols[5].width - 12, 5);
      const agentLines = wrapText(p.salarie || '-', fontRegular, 8, cols[3].width - 10, 2);

      const sanBlockLines = sanNameLines.length + (p.code ? 1 : 0);
      const lineCount = Math.max(sanBlockLines, obsLines.length, agentLines.length, 1);
      const rowH = Math.max(26, 12 + lineCount * 10.8);

      ensureSpace(rowH + 4, drawTableHeader);

      const bg = idx % 2 === 0 ? COLOR_WHITE : COLOR_ROW_ALT;
      page.drawRectangle({
        x: MARGIN_X,
        y: y - rowH,
        width: CONTENT_W,
        height: rowH,
        color: bg,
        borderColor: COLOR_BORDER_LIGHT,
        borderWidth: 0.6,
      });

      let cx = MARGIN_X;
      // Col 0 : Nom sanitaire + code discret dessous
      sanNameLines.forEach((line, li) => {
        page.drawText(line, {
          x: cx + 7,
          y: y - 13 - li * 10.5,
          size: 8.3,
          font: fontBold,
          color: COLOR_NAVY,
        });
      });
      if (p.code) {
        page.drawText(toPdfSafeText(p.code), {
          x: cx + 7,
          y: y - 13 - sanNameLines.length * 10.5,
          size: 7.2,
          font: fontBold,
          color: COLOR_BLUE_DARK,
        });
      }
      cx += cols[0].width;

      // Col 1 : Passage
      page.drawText(toPdfSafeText(p.passageLabel || '1er passage').slice(0, 14), {
        x: cx + 7,
        y: y - 14,
        size: 8,
        font: fontRegular,
        color: COLOR_SLATE,
      });
      cx += cols[1].width;

      // Col 2 : Heure (centré)
      const hTxt = toPdfSafeText(p.heure || '-');
      const hW = fontBold.widthOfTextAtSize(hTxt, 8.3);
      page.drawText(hTxt, {
        x: cx + (cols[2].width - hW) / 2,
        y: y - 14,
        size: 8.3,
        font: fontBold,
        color: COLOR_NAVY,
      });
      cx += cols[2].width;

      // Col 3 : Agent
      agentLines.forEach((line, li) => {
        page.drawText(line, {
          x: cx + 7,
          y: y - 14 - li * 10.5,
          size: 8,
          font: fontRegular,
          color: COLOR_SLATE,
        });
      });
      cx += cols[3].width;

      // Col 4 : État (pastille centrée avec bordure fine)
      const isFerme = p.ferme || p.resultat === 'Fermé';
      const isRas = !isFerme && p.resultat === 'RAS' && !p.tag && !p.sdf;
      const stLabel = isFerme ? 'Fermé' : isRas ? 'RAS' : 'Anomalie';
      const stBg = isFerme ? COLOR_RED_BG : isRas ? COLOR_GREEN_BG : COLOR_AMBER_BG;
      const stBorder = isFerme ? COLOR_RED_BORDER : isRas ? COLOR_GREEN_BORDER : COLOR_AMBER_BORDER;
      const stColor = isFerme ? COLOR_RED : isRas ? COLOR_GREEN : COLOR_ORANGE;
      drawPill(page, {
        x: cx + 6,
        y: y - 20,
        text: stLabel,
        font: fontBold,
        size: 7.6,
        bg: stBg,
        color: stColor,
        border: stBorder,
        height: 15,
        fixedWidth: cols[4].width - 12,
      });
      cx += cols[4].width;

      // Col 5 : Observations
      obsLines.forEach((line, li) => {
        page.drawText(line, {
          x: cx + 7,
          y: y - 14 - li * 10.5,
          size: 8,
          font: fontRegular,
          color: COLOR_SLATE,
        });
      });

      y -= rowH;
    });
    y -= 14;
  }

  // ============================================================================
  // 5. SECTION ANOMALIES, TAGS, PRÉSENCE SDF & FERMETURES + PHOTOS JUSTIFICATIVES
  // ============================================================================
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
    const incType =
      p.ferme || p.resultat === 'Fermé'
        ? 'Fermeture'
        : p.tag
          ? 'Tag'
          : p.sdf
            ? 'Présence SDF'
            : 'Anomalie';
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
      '2',
      'Anomalies, Tags, Présence SDF & Fermetures',
      `${consolidatedIncidents.length} signalement(s) constaté(s)`
    );

    for (const inc of consolidatedIncidents) {
      const lowerType = inc.type.toLowerCase();
      const isFerm = lowerType.includes('ferm');
      const isTag = lowerType.includes('tag');
      const isSdf = lowerType.includes('sdf');
      const pillBg = isFerm ? COLOR_RED : isTag ? COLOR_PURPLE : isSdf ? COLOR_BLUE_DARK : COLOR_ORANGE;

      const detailText = [inc.detail, inc.commentaire].filter(Boolean).join(' - ') || 'Signalé sur place';
      const detailLines = wrapText(detailText, fontRegular, 8.5, CONTENT_W - 28, 3);
      const cardH = 32 + detailLines.length * 11.5;

      ensureSpace(cardH + 8);
      page.drawRectangle({
        x: MARGIN_X,
        y: y - cardH,
        width: CONTENT_W,
        height: cardH,
        color: isFerm ? COLOR_RED_BG : COLOR_WHITE,
        borderColor: isFerm ? COLOR_RED_BORDER : COLOR_BORDER,
        borderWidth: 0.9,
      });
      page.drawRectangle({
        x: MARGIN_X,
        y: y - cardH,
        width: 4,
        height: cardH,
        color: pillBg,
      });

      // Pastille type solide (FERMETURE / TAG / ANOMALIE / PRÉSENCE SDF)
      const pw = drawPill(page, {
        x: MARGIN_X + 12,
        y: y - 20,
        text: inc.type.toUpperCase(),
        font: fontBold,
        size: 7.2,
        bg: pillBg,
        color: COLOR_WHITE,
        height: 14,
        padX: 6,
      });

      const titleLine = toPdfSafeText(`${inc.title}${inc.code ? ` (${inc.code})` : ''}`);
      page.drawText(titleLine, {
        x: MARGIN_X + 18 + pw,
        y: y - 16,
        size: 9.2,
        font: fontBold,
        color: isFerm ? COLOR_RED : COLOR_NAVY,
      });

      const metaRight = toPdfSafeText(
        `${inc.heure || '-'}${inc.salarie ? ` · ${inc.salarie}` : ''}${inc.statut ? ` · ${inc.statut}` : ''}`
      );
      const mrW = fontBold.widthOfTextAtSize(metaRight, 7.8);
      page.drawText(metaRight, {
        x: PAGE_W - MARGIN_X - mrW - 10,
        y: y - 16,
        size: 7.8,
        font: fontBold,
        color: COLOR_MUTED,
      });

      detailLines.forEach((line, li) => {
        page.drawText(line, {
          x: MARGIN_X + 12,
          y: y - 31 - li * 11.5,
          size: 8.5,
          font: fontRegular,
          color: COLOR_SLATE,
        });
      });

      y -= cardH + 7;
    }

    // Téléchargement & intégration des photos justificatives disponibles (max 6 photos)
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
        // Ignore image corrompue sans jamais bloquer le PDF
      }
    }

    if (fetchedPhotos.length > 0) {
      y -= 4;
      const photoGap = 12;
      const imgMaxH = 104;
      const capBarH = 22;
      const cellH = imgMaxH + capBarH + 10;

      ensureSpace(cellH + 22);
      page.drawText(
        toPdfSafeText(`Photos justificatives prises sur place (${fetchedPhotos.length})`),
        {
          x: MARGIN_X,
          y: y - 10,
          size: 9,
          font: fontBold,
          color: COLOR_BLUE_DARK,
        }
      );
      y -= 18;

      for (let i = 0; i < fetchedPhotos.length; i += 2) {
        ensureSpace(cellH + 10);
        const pair = fetchedPhotos.slice(i, i + 2);
        const isSingle = pair.length === 1;
        // Photo seule -> centrée proprement (largeur harmonieuse, proportions 100 % préservées sans rognage)
        const cellW = isSingle ? Math.min(310, CONTENT_W) : (CONTENT_W - photoGap) / 2;
        const startX = isSingle ? MARGIN_X + (CONTENT_W - cellW) / 2 : MARGIN_X;

        pair.forEach((item, colIdx) => {
          const bx = startX + colIdx * (cellW + photoGap);
          // Cadre principal propre
          page.drawRectangle({
            x: bx,
            y: y - cellH,
            width: cellW,
            height: cellH,
            color: COLOR_SOFT_BG,
            borderColor: COLOR_BORDER,
            borderWidth: 0.9,
          });
          // Zone image centrée avec proportions exactes d'origine (jamais étirée ni rognée)
          const dims = item.img.scaleToFit(cellW - 16, imgMaxH);
          const ix = bx + (cellW - dims.width) / 2;
          const iy = y - 5 - imgMaxH + (imgMaxH - dims.height) / 2;
          page.drawImage(item.img, { x: ix, y: iy, width: dims.width, height: dims.height });

          // Bandeau légende blanc en bas de la carte photo
          page.drawRectangle({
            x: bx + 0.5,
            y: y - cellH + 0.5,
            width: cellW - 1,
            height: capBarH,
            color: COLOR_WHITE,
          });
          page.drawLine({
            start: { x: bx, y: y - cellH + capBarH },
            end: { x: bx + cellW, y: y - cellH + capBarH },
            thickness: 0.6,
            color: COLOR_BORDER,
          });
          const capLines = wrapText(item.caption, fontBold, 7.6, cellW - 16, 1);
          const cw = fontBold.widthOfTextAtSize(capLines[0], 7.6);
          page.drawText(capLines[0], {
            x: bx + (cellW - cw) / 2,
            y: y - cellH + 8,
            size: 7.6,
            font: fontBold,
            color: COLOR_NAVY,
          });
        });
        y -= cellH + 10;
      }
    }
    y -= 4;
  }

  // ============================================================================
  // 6. SANITAIRES PROGRAMMÉS NON SCANNÉS (SI PRÉSENT)
  // ============================================================================
  if (input.missingSites.length > 0) {
    const sectionNum = consolidatedIncidents.length > 0 ? '3' : '2';
    drawSectionTitle(
      sectionNum,
      'Sanitaires programmés non scannés',
      `${input.missingSites.length} site(s) sans passage à l'heure d'édition`
    );

    const namesText = input.missingSites
      .map((m) => `${m.name}${m.code ? ` (${m.code})` : ''}`)
      .join('   |   ');
    const lines = wrapText(namesText, fontBold, 8.6, CONTENT_W - 26, 6);
    const boxH = 16 + lines.length * 12.5;
    ensureSpace(boxH + 10);
    page.drawRectangle({
      x: MARGIN_X,
      y: y - boxH,
      width: CONTENT_W,
      height: boxH,
      color: COLOR_RED_BG,
      borderColor: COLOR_RED_BORDER,
      borderWidth: 0.9,
    });
    page.drawRectangle({ x: MARGIN_X, y: y - boxH, width: 4, height: boxH, color: COLOR_RED });
    lines.forEach((line, idx) => {
      page.drawText(line, {
        x: MARGIN_X + 12,
        y: y - 16 - idx * 12.5,
        size: 8.6,
        font: fontBold,
        color: COLOR_RED,
      });
    });
    y -= boxH + 10;
  }

  // ============================================================================
  // 7. PIED DE PAGE PAGINÉ SUR CHAQUE PAGE
  // ============================================================================
  const allPages = pdfDoc.getPages();
  const totalPages = allPages.length;
  const footerLeft = toPdfSafeText(
    `GROUPE FACILITY  |  Synthèse client Tournée Sanitaire - ${input.secteur} (${input.displayDate})`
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
      y: 16,
      size: 7.6,
      font: fontRegular,
      color: COLOR_MUTED,
    });
    const pageLabel = `Page ${idx + 1} / ${totalPages}`;
    const plW = fontBold.widthOfTextAtSize(pageLabel, 7.8);
    p.drawText(pageLabel, {
      x: PAGE_W - MARGIN_X - plW,
      y: 16,
      size: 7.8,
      font: fontBold,
      color: COLOR_NAVY,
    });
  });

  const bytes = await pdfDoc.save();
  const base64 = Buffer.from(bytes).toString('base64');
  const filename = buildSanitaireReportPdfFilename(input.secteur, input.displayDate, input.creneau);

  return { bytes, base64, filename, pageCount: totalPages };
}
