/**
 * Algorithmes purs (zéro dépendance DOM / PDF.js) de reconstruction de mise en page PDF
 * pour la traduction visuelle gratuite directement sur le PDF d'origine.
 * 100 % testable sous Node (`node --test`).
 */

export type RgbTuple = [number, number, number];

export interface PdfRawSpan {
  str: string;
  /** Coordonnée gauche en pixels viewport (origine haut-gauche) */
  x: number;
  /** Baseline Y en pixels viewport (origine haut-gauche) */
  y: number;
  width: number;
  height: number;
  fontSize: number;
  isBold: boolean;
  isRotated?: boolean;
}

export interface PdfTextLine {
  text: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
  baselineY: number;
  fontSize: number;
  isBold: boolean;
  boldChars: number;
  totalChars: number;
}

export interface PdfTextBlock {
  lines: PdfTextLine[];
  text: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
  fontSize: number;
  isBold: boolean;
  isCentered: boolean;
}

const NON_TRANSLATABLE_BLOCK_RE =
  /^(?:[\d\s.,:/\-+%€$£()•·–—°#*]+|page\s*\d+\s*[/sur]+\s*\d+|p\.?\s*\d+|(?:PR|FI|FO|CO|FR|QU|CAU)-[A-Z]{2,6}\d{2,6}(?:\s+Ind\.?\s*[A-Z0-9]+)?|[^\s@]+@[^\s@]+\.[^\s@]+|https?:\/\/\S+|www\.\S+|groupe\s+facility|facility|[A-Za-z])$/i;

const BULLET_START_RE =
  /^\s*(?:[•▪▸►◦●○✓✔✗✘➤➜➔–—\-*]\s+|\d{1,2}[.)]\s+|[a-z][.)]\s+|étape\s+\d)/i;

export function shouldSkipPdfBlockTranslation(text: string): boolean {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return true;
  if (NON_TRANSLATABLE_BLOCK_RE.test(clean)) return true;
  // Au moins 2 lettres alphabétiques pour mériter une traduction
  const letterCount = (clean.match(/[A-Za-zÀ-ÖØ-öø-ÿ]/g) || []).length;
  return letterCount < 2;
}

export function isBoldFontName(fontName?: string, fontFamily?: string): boolean {
  const hay = `${fontName || ''} ${fontFamily || ''}`.toLowerCase();
  return /(?:bold|black|heavy|semibold|demi|extrabold|medi|700|800|900)/.test(hay);
}

/**
 * Multiplie la matrice de transformation viewport (6 éléments) par la matrice d'un item PDF.js.
 */
export function multiplyTransform2D(
  vp: readonly number[],
  item: readonly number[]
): [number, number, number, number, number, number] {
  const [va, vb, vc, vd, ve, vf] = vp;
  const [ia, ib, ic, id, ie, if_] = item;
  return [
    va * ia + vc * ib,
    vb * ia + vd * ib,
    va * ic + vc * id,
    vb * ic + vd * id,
    va * ie + vc * if_ + ve,
    vb * ie + vd * if_ + vf,
  ];
}

/**
 * Fusionne les fragments horizontaux PDF.js d'une même ligne sans traverser les colonnes de tableaux.
 */
export function groupSpansToLines(rawSpans: PdfRawSpan[]): PdfTextLine[] {
  const valid = rawSpans
    .filter((s) => !s.isRotated && s.str && s.str.replace(/\s+/g, '').length > 0 && s.fontSize > 2)
    .map((s) => ({
      ...s,
      width: s.width > 0 ? s.width : Math.max(s.fontSize * 0.5, s.str.length * s.fontSize * 0.52),
      height: s.height > 0 ? s.height : s.fontSize * 1.12,
    }))
    .sort((a, b) => {
      const dy = a.y - b.y;
      if (Math.abs(dy) > Math.min(a.fontSize, b.fontSize) * 0.4) return dy;
      return a.x - b.x;
    });

  const lines: PdfTextLine[] = [];

  for (const span of valid) {
    // 1.04 au-dessus de la baseline pour couvrir totalement les accents majuscules français (É, È, Ê, À)
    const spanTop = span.y - span.fontSize * 1.04;
    const spanBottom = span.y + span.fontSize * 0.30;
    const spanRight = span.x + span.width;
    const spanText = span.str.replace(/\s+/g, ' ');
    const chars = spanText.trim().length;

    // Cherche une ligne existante à la même hauteur et immédiatement à gauche (même colonne)
    let bestLine: PdfTextLine | null = null;
    let bestGap = Infinity;

    for (let i = lines.length - 1; i >= 0; i--) {
      const candidate = lines[i];
      const maxFs = Math.max(candidate.fontSize, span.fontSize);
      if (span.y - candidate.baselineY > maxFs * 1.6) break;
      // Autorise aussi les exposants (notes de bas de page 1,2) situés juste au-dessus de la baseline
      const isSuperscript =
        span.fontSize < candidate.fontSize * 0.72 &&
        candidate.baselineY - span.y >= 0 &&
        candidate.baselineY - span.y <= candidate.fontSize * 0.65;
      if (!isSuperscript && Math.abs(span.y - candidate.baselineY) > maxFs * 0.42) continue;

      const gap = span.x - candidate.right;
      // N'agrège pas deux colonnes distinctes (écart > 1.35 * taille police)
      if (gap >= -maxFs * 0.45 && gap <= maxFs * 1.35 && gap < bestGap) {
        bestGap = gap;
        bestLine = candidate;
      }
    }

    if (bestLine) {
      const maxFs = Math.max(bestLine.fontSize, span.fontSize);
      const needsSpace =
        bestGap > maxFs * 0.16 &&
        !bestLine.text.endsWith(' ') &&
        !spanText.startsWith(' ');
      bestLine.text = `${bestLine.text}${needsSpace ? ' ' : ''}${spanText}`;
      bestLine.left = Math.min(bestLine.left, span.x);
      bestLine.right = Math.max(bestLine.right, spanRight);
      bestLine.top = Math.min(bestLine.top, spanTop);
      bestLine.bottom = Math.max(bestLine.bottom, spanBottom);
      bestLine.fontSize = Math.max(bestLine.fontSize, span.fontSize);
      bestLine.totalChars += chars;
      if (span.isBold) bestLine.boldChars += chars;
      bestLine.isBold = bestLine.boldChars >= bestLine.totalChars * 0.55;
    } else {
      lines.push({
        text: spanText.trimStart(),
        left: span.x,
        top: spanTop,
        right: spanRight,
        bottom: spanBottom,
        baselineY: span.y,
        fontSize: span.fontSize,
        isBold: span.isBold,
        boldChars: span.isBold ? chars : 0,
        totalChars: chars,
      });
    }
  }

  for (const line of lines) {
    line.text = line.text.replace(/\s+/g, ' ').trim();
  }

  return lines.filter((l) => l.text.length > 0);
}

/**
 * Regroupe les lignes consécutives d'un même paragraphe tout en préservant strictement
 * les colonnes de tableau, puces, titres gras et séparateurs visuels.
 */
export function groupLinesToBlocks(
  lines: PdfTextLine[],
  pageWidthPx: number,
  canMergeVisual?: (prevLine: PdfTextLine, nextLine: PdfTextLine) => boolean
): PdfTextBlock[] {
  const sorted = [...lines].sort((a, b) => (Math.abs(a.top - b.top) > 3 ? a.top - b.top : a.left - b.left));
  const blocks: PdfTextBlock[] = [];

  // Taille médiane du corps de texte sur la page (sert à repérer les titres gras même quand PDF.js renomme la police en g_d0_f1)
  const sortedSizes = sorted.map((l) => l.fontSize).sort((a, b) => a - b);
  const medianBodyFs = sortedSizes.length > 0 ? sortedSizes[Math.floor(sortedSizes.length / 2)] : 22;

  for (const line of sorted) {
    // Un titre nettement plus grand que le corps de texte est mis en gras si la police PDF.js n'indiquait pas le poids
    const effectiveBold = line.isBold || line.fontSize >= medianBodyFs * 1.24;
    const lineWithBold: PdfTextLine = effectiveBold !== line.isBold ? { ...line, isBold: effectiveBold } : line;

    let targetBlock: PdfTextBlock | null = null;
    let bestVerticalDist = Infinity;

    for (let i = blocks.length - 1; i >= 0; i--) {
      const blk = blocks[i];
      const prev = blk.lines[blk.lines.length - 1];
      const vDist = lineWithBold.baselineY - prev.baselineY;

      if (vDist < prev.fontSize * 0.72 || vDist > prev.fontSize * 2.05) continue;
      if (Math.abs(lineWithBold.fontSize - prev.fontSize) > Math.max(2.2, prev.fontSize * 0.18)) continue;
      if (lineWithBold.isBold !== prev.isBold) continue;
      if (BULLET_START_RE.test(lineWithBold.text)) continue;
      if (prev.text.endsWith(':')) continue;

      // Évite de fusionner deux colonnes qui ne se recouvrent pas horizontalement
      const overlapsX =
        lineWithBold.left < blk.right + prev.fontSize * 0.6 && lineWithBold.right > blk.left - prev.fontSize * 0.6;
      if (!overlapsX) continue;

      const leftAligned = Math.abs(lineWithBold.left - blk.left) <= Math.max(24, prev.fontSize * 1.9);
      // Supporte les alinéas français classiques (1re ligne retraitée à droite, ligne 2 calée sur la marge gauche)
      const isFirstLineIndent =
        blk.lines.length === 1 &&
        !BULLET_START_RE.test(blk.lines[0].text) &&
        blk.left - lineWithBold.left > 10 &&
        blk.left - lineWithBold.left <= prev.fontSize * 4.8 &&
        Math.abs(lineWithBold.right - blk.right) <= Math.max(80, pageWidthPx * 0.35);
      // Supporte aussi les puces longues sur 2 lignes (ligne 1 commence par "– ", ligne 2 revient à gauche)
      const isWrappedBullet =
        blk.lines.length === 1 &&
        BULLET_START_RE.test(blk.lines[0].text) &&
        blk.left - lineWithBold.left >= -prev.fontSize * 1.5 &&
        blk.left - lineWithBold.left <= prev.fontSize * 4.2 &&
        blk.lines[0].right >= pageWidthPx * 0.62;
      const prevCenter = (blk.left + blk.right) / 2;
      const lineCenter = (lineWithBold.left + lineWithBold.right) / 2;
      const centerAligned =
        blk.isCentered && Math.abs(lineCenter - prevCenter) <= Math.max(24, prev.fontSize * 1.9);

      if (!leftAligned && !isFirstLineIndent && !isWrappedBullet && !centerAligned) continue;

      if (canMergeVisual && !canMergeVisual(prev, lineWithBold)) continue;

      if (vDist < bestVerticalDist) {
        bestVerticalDist = vDist;
        targetBlock = blk;
      }
    }

    if (targetBlock) {
      const prevText = targetBlock.text;
      const joinedText =
        prevText.endsWith('-') && !prevText.endsWith(' -')
          ? `${prevText.slice(0, -1)}${lineWithBold.text}`
          : `${prevText} ${lineWithBold.text}`;
      targetBlock.lines.push(lineWithBold);
      targetBlock.text = joinedText.replace(/\s+/g, ' ').trim();
      targetBlock.left = Math.min(targetBlock.left, lineWithBold.left);
      targetBlock.top = Math.min(targetBlock.top, lineWithBold.top);
      targetBlock.right = Math.max(targetBlock.right, lineWithBold.right);
      targetBlock.bottom = Math.max(targetBlock.bottom, lineWithBold.bottom);
      // Un paragraphe multi-lignes large n'est JAMAIS centré
      if (pageWidthPx > 0 && targetBlock.right - targetBlock.left > pageWidthPx * 0.58) {
        targetBlock.isCentered = false;
      }
    } else {
      const lineW = lineWithBold.right - lineWithBold.left;
      const centerX = (lineWithBold.left + lineWithBold.right) / 2;
      // Uniquement centré si la ligne est courte (< 58 % de la page), loin de la marge gauche (> 22 %) et centrée à ±3.5 %
      const isCentered =
        pageWidthPx > 0 &&
        lineW < pageWidthPx * 0.58 &&
        lineWithBold.left > pageWidthPx * 0.22 &&
        Math.abs(centerX - pageWidthPx / 2) <= pageWidthPx * 0.035;
      blocks.push({
        lines: [lineWithBold],
        text: lineWithBold.text,
        left: lineWithBold.left,
        top: lineWithBold.top,
        right: lineWithBold.right,
        bottom: lineWithBold.bottom,
        fontSize: lineWithBold.fontSize,
        isBold: lineWithBold.isBold,
        isCentered,
      });
    }
  }

  return blocks;
}

export function colorDistanceRgb(a: RgbTuple, b: RgbTuple): number {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

export function pickMedianRgb(samples: RgbTuple[], fallback: RgbTuple = [255, 255, 255]): RgbTuple {
  if (!samples || samples.length === 0) return fallback;
  const rs = samples.map((s) => s[0]).sort((a, b) => a - b);
  const gs = samples.map((s) => s[1]).sort((a, b) => a - b);
  const bs = samples.map((s) => s[2]).sort((a, b) => a - b);
  const mid = Math.floor(samples.length / 2);
  return [rs[mid], gs[mid], bs[mid]];
}

export function relativeLuminance(rgb: RgbTuple): number {
  return (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
}

/**
 * Détermine la vraie couleur d'encre en isolant le cœur le plus contrasté des glyphes
 * (top 22 % des pixels les plus éloignés du fond) pour éviter que l'anti-aliasing ne rende le noir gris clair.
 */
export function chooseReadableTextColor(bg: RgbTuple, innerSamples: RgbTuple[]): RgbTuple {
  const bgLum = relativeLuminance(bg);
  const scored = innerSamples
    .map((px) => ({ px, dist: colorDistanceRgb(px, bg) }))
    .filter((s) => s.dist >= 58)
    .sort((a, b) => b.dist - a.dist);

  if (scored.length >= 6) {
    const coreCount = Math.max(4, Math.ceil(scored.length * 0.25));
    const coreInk = pickMedianRgb(scored.slice(0, coreCount).map((s) => s.px));
    if (Math.abs(relativeLuminance(coreInk) - bgLum) >= 0.26) {
      return coreInk;
    }
  }
  return bgLum < 0.48 ? [255, 255, 255] : [15, 23, 42];
}
