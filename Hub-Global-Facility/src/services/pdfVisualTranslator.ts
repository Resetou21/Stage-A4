/**
 * Moteur de traduction visuelle 100 % gratuit directement sur le PDF d'origine (dans le navigateur).
 * - Conserve 100 % des logos, photos, pictogrammes, tableaux et couleurs de fond.
 * - Supporte toutes les langues y compris l'arabe (RTL), le roumain, le polonais, l'ukrainien, etc.
 * - Aucune clé API payante : passe par /api/docs/fetch-pdf + /api/docs/translate-batch (0 €).
 */

import { BREVO_BRIDGE_URL } from './brevoCampaignService';
import { bridgeFetch } from './bridgeFetch';
import {
  BaseDocumentItem,
  TranslationLangOption,
  sanitizeFileName,
  translateDocumentText,
} from './baseDocService';
import {
  PdfRawSpan,
  PdfTextBlock,
  PdfTextLine,
  RgbTuple,
  chooseReadableTextColor,
  colorDistanceRgb,
  groupLinesToBlocks,
  groupSpansToLines,
  isBoldFontName,
  multiplyTransform2D,
  pickMedianRgb,
  shouldSkipPdfBlockTranslation,
} from './pdfVisualLayout';

export interface VisualPdfTranslateResult {
  file: File | null;
  previewUrl: string | null;
  pageCount: number;
  blocksTranslated: number;
  isScannedEmpty: boolean;
  warningMessage?: string;
}

const MAX_VISUAL_PAGES = 20;
const RENDER_SCALE = 2.0; // 144 DPI : texte très net + poids raisonnable

function rgbToCss(rgb: RgbTuple): string {
  return `rgb(${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])})`;
}

/**
 * Convertit un canvas en octets JPEG sans utiliser `fetch('data:...')`
 * (100 % compatible CSP stricte dans les iframes Monday).
 */
async function canvasToJpegBytes(canvas: HTMLCanvasElement, quality = 0.91): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
  );
  if (blob) {
    return new Uint8Array(await blob.arrayBuffer());
  }
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  const b64 = dataUrl.split(',')[1] || '';
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function readPixelRgb(
  imgData: ImageData,
  x: number,
  y: number
): RgbTuple {
  const cx = Math.max(0, Math.min(imgData.width - 1, Math.round(x)));
  const cy = Math.max(0, Math.min(imgData.height - 1, Math.round(y)));
  const idx = (cy * imgData.width + cx) * 4;
  return [imgData.data[idx], imgData.data[idx + 1], imgData.data[idx + 2]];
}

/**
 * Échantillonne la vraie couleur de fond autour du contour extérieur d'une zone de texte
 * (marche sur fond blanc, bandeau bleu Facility, encadré jaune, cellule grise, etc.).
 */
function sampleBlockBackgroundColor(
  imgData: ImageData,
  left: number,
  top: number,
  right: number,
  bottom: number
): RgbTuple {
  const samples: RgbTuple[] = [];
  const pad = 3;
  const x1 = Math.max(1, Math.floor(left - pad));
  const x2 = Math.min(imgData.width - 2, Math.ceil(right + pad));
  const y1 = Math.max(1, Math.floor(top - pad));
  const y2 = Math.min(imgData.height - 2, Math.ceil(bottom + pad));

  const stepX = Math.max(2, Math.floor((x2 - x1) / 14));
  for (let x = x1; x <= x2; x += stepX) {
    samples.push(readPixelRgb(imgData, x, y1));
    samples.push(readPixelRgb(imgData, x, y2));
  }
  const stepY = Math.max(2, Math.floor((y2 - y1) / 6));
  for (let y = y1; y <= y2; y += stepY) {
    samples.push(readPixelRgb(imgData, x1, y));
    samples.push(readPixelRgb(imgData, x2, y));
  }

  return pickMedianRgb(samples, [255, 255, 255]);
}

function sampleBlockInnerPixels(
  imgData: ImageData,
  left: number,
  top: number,
  right: number,
  bottom: number
): RgbTuple[] {
  const samples: RgbTuple[] = [];
  const x1 = Math.max(0, Math.floor(left));
  const x2 = Math.min(imgData.width - 1, Math.ceil(right));
  const y1 = Math.max(0, Math.floor(top));
  const y2 = Math.min(imgData.height - 1, Math.ceil(bottom));

  const stepX = Math.max(2, Math.floor((x2 - x1) / 18));
  const stepY = Math.max(2, Math.floor((y2 - y1) / 8));
  for (let y = y1; y <= y2; y += stepY) {
    for (let x = x1; x <= x2; x += stepX) {
      samples.push(readPixelRgb(imgData, x, y));
    }
  }
  return samples;
}

/**
 * Empêche la fusion de 2 lignes séparées par une bordure de tableau ou un changement de couleur de fond.
 */
function hasVisualBarrierBetween(
  imgData: ImageData,
  prev: PdfTextLine,
  next: PdfTextLine
): boolean {
  const prevBg = sampleBlockBackgroundColor(imgData, prev.left, prev.top, prev.right, prev.bottom);
  const nextBg = sampleBlockBackgroundColor(imgData, next.left, next.top, next.right, next.bottom);
  if (colorDistanceRgb(prevBg, nextBg) > 38) return true;

  // Vérifie s'il existe une ligne horizontale continue (bordure de tableau) entre prev.bottom et next.top
  const yStart = Math.max(0, Math.floor(prev.bottom + 1));
  const yEnd = Math.min(imgData.height - 1, Math.ceil(next.top - 1));
  if (yEnd <= yStart) return false;

  const xStart = Math.max(0, Math.floor(Math.max(prev.left, next.left)));
  const xEnd = Math.min(imgData.width - 1, Math.ceil(Math.min(prev.right, next.right)));
  if (xEnd - xStart < 20) return false;

  const sampleCount = 12;
  const stepX = Math.max(1, (xEnd - xStart) / sampleCount);
  for (let y = yStart; y <= yEnd; y += 2) {
    let darkHits = 0;
    for (let i = 0; i < sampleCount; i++) {
      const px = readPixelRgb(imgData, xStart + i * stepX, y);
      if (colorDistanceRgb(px, prevBg) > 45) darkHits++;
    }
    if (darkHits >= sampleCount * 0.75) return true;
  }

  return false;
}

/**
 * Estime l'espace libre disponible à droite (même couleur de fond, sans toucher un autre bloc)
 * pour laisser respirer les traductions un peu plus longues sans jamais chevaucher une colonne.
 */
function measureSafeRightExpansion(
  imgData: ImageData,
  block: PdfTextBlock,
  allBlocks: PdfTextBlock[],
  bg: RgbTuple,
  pageMarginPx: number
): number {
  let limitX = imgData.width - pageMarginPx;
  for (const other of allBlocks) {
    if (other === block) continue;
    const verticalOverlap = other.top < block.bottom + 4 && other.bottom > block.top - 4;
    if (verticalOverlap && other.left >= block.right - 2) {
      limitX = Math.min(limitX, other.left - 10);
    }
  }
  const maxTry = Math.min(limitX, block.right + Math.max(40, (block.right - block.left) * 0.35));
  if (maxTry <= block.right) return block.right;

  const midY = (block.top + block.bottom) / 2;
  const yChecks = [block.top + 3, midY, block.bottom - 3];
  let safeRight = block.right;
  for (let x = Math.ceil(block.right + 4); x <= maxTry; x += 4) {
    const blocked = yChecks.some((y) => colorDistanceRgb(readPixelRgb(imgData, x, y), bg) > 36);
    if (blocked) break;
    safeRight = x - 2;
  }
  return safeRight;
}

function measureSafeBottomLimit(
  block: PdfTextBlock,
  allBlocks: PdfTextBlock[],
  canvasHeight: number
): number {
  let limitY = canvasHeight - 16;
  for (const other of allBlocks) {
    if (other === block) continue;
    const horizOverlap = other.left < block.right + 8 && other.right > block.left - 8;
    if (horizOverlap && other.top >= block.bottom - 2) {
      limitY = Math.min(limitY, other.top - 4);
    }
  }
  return Math.max(block.bottom, limitY);
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const cand = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(cand).width <= maxWidth) {
      cur = cand;
    } else {
      if (cur) lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

async function fetchOriginalPdfBytes(input: {
  pdfUrl?: string;
  localFile?: File;
}): Promise<Uint8Array> {
  if (input.localFile) {
    return new Uint8Array(await input.localFile.arrayBuffer());
  }
  if (!input.pdfUrl) {
    throw new Error('Aucun fichier PDF disponible sur ce document.');
  }

  const resp = await bridgeFetch(`${BREVO_BRIDGE_URL}/api/docs/fetch-pdf`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pdfUrl: input.pdfUrl }),
  });

  if (!resp.ok) {
    const errJson = await resp.json().catch(() => ({}));
    throw new Error(errJson?.error || `Impossible de récupérer le PDF d’origine (HTTP ${resp.status}).`);
  }

  return new Uint8Array(await resp.arrayBuffer());
}

async function translateBlocksBatch(
  texts: string[],
  targetLang: string,
  onBatchProgress?: (done: number, total: number) => void
): Promise<string[]> {
  if (texts.length === 0) return [];

  // Découpe en sous-lots de 45 blocs envoyés au Bridge pour afficher une progression fluide (jamais bloqué à 58 %)
  const BRIDGE_BATCH_SIZE = 45;
  const results = new Array<string>(texts.length);
  let bridgeOk = true;

  for (let start = 0; start < texts.length; start += BRIDGE_BATCH_SIZE) {
    const slice = texts.slice(start, start + BRIDGE_BATCH_SIZE);
    try {
      const resp = await bridgeFetch(`${BREVO_BRIDGE_URL}/api/docs/translate-batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ texts: slice, targetLang }),
      });
      if (!resp.ok) {
        bridgeOk = false;
        break;
      }
      const json = await resp.json();
      if (!json?.ok || !Array.isArray(json.translations) || json.translations.length !== slice.length) {
        bridgeOk = false;
        break;
      }
      slice.forEach((orig, idx) => {
        results[start + idx] = String(json.translations[idx] || orig);
      });
      onBatchProgress?.(Math.min(texts.length, start + slice.length), texts.length);
    } catch {
      bridgeOk = false;
      break;
    }
  }

  if (bridgeOk) return results;

  // 2. Repli direct navigateur en paquets rapides (12 lignes/requête, jamais 1 par 1 lent)
  const out = [...texts];
  const LOCAL_BATCH = 12;
  for (let start = 0; start < texts.length; start += LOCAL_BATCH) {
    const slice = texts.slice(start, start + LOCAL_BATCH);
    try {
      const joined = slice.map((s) => s.replace(/\r?\n+/g, ' ').trim()).join('\n');
      const r = await translateDocumentText('', joined, targetLang as TranslationLangOption['code']);
      const parts = (r.translatedContent || '')
        .split(/\r?\n/)
        .map((p) => p.trim())
        .filter(Boolean);
      if (parts.length === slice.length) {
        slice.forEach((_, idx) => {
          out[start + idx] = parts[idx];
        });
      } else {
        await Promise.all(
          slice.map(async (txt, idx) => {
            try {
              const one = await translateDocumentText('', txt, targetLang as TranslationLangOption['code']);
              out[start + idx] = one.translatedContent || txt;
            } catch {
              out[start + idx] = txt;
            }
          })
        );
      }
    } catch {
      // conserve le texte d'origine en cas d'erreur réseau
    }
    onBatchProgress?.(Math.min(texts.length, start + slice.length), texts.length);
  }
  return out;
}

/**
 * Traduit visuellement le vrai PDF d'origine page par page (0 €, mise en page conservée)
 * et retourne un fichier PDF prêt à prévisualiser et à enregistrer sur Monday.
 */
export async function translatePdfVisuallyInPlace(input: {
  doc: BaseDocumentItem;
  lang: TranslationLangOption;
  localFile?: File;
  onProgress?: (stepLabel: string, pct: number) => void;
}): Promise<VisualPdfTranslateResult> {
  const report = (label: string, pct: number) => {
    try {
      input.onProgress?.(label, pct);
    } catch {
      // ignore UI callback errors
    }
  };

  report('1/4 · Téléchargement du PDF d’origine…', 10);
  const pdfBytes = await fetchOriginalPdfBytes({
    pdfUrl: input.doc.pdfFiles[0]?.url,
    localFile: input.localFile,
  });

  report('2/4 · Analyse visuelle des pages et des zones de texte…', 25);
  const { getDocumentProxy } = await import('unpdf');
  const pdfProxy = await getDocumentProxy(pdfBytes.slice());

  const totalPages = pdfProxy.numPages;
  const pagesToProcess = Math.min(totalPages, MAX_VISUAL_PAGES);
  const isRtl = input.lang.code === 'ar';

  interface PreparedPage {
    pageNumber: number;
    origWidthPt: number;
    origHeightPt: number;
    canvas: HTMLCanvasElement;
    ctx: CanvasRenderingContext2D;
    imgData: ImageData;
    allBlocks: PdfTextBlock[];
    translatableBlocks: Array<{
      block: PdfTextBlock;
      bgRgb: RgbTuple;
      fgRgb: RgbTuple;
    }>;
  }

  const preparedPages: PreparedPage[] = [];
  const allTextsToTranslate: string[] = [];
  const textSlots: Array<{ pageIdx: number; itemIdx: number }> = [];

  try {
    for (let p = 1; p <= pagesToProcess; p++) {
      report(
        `2/4 · Rendu et détection de la page ${p}/${pagesToProcess}…`,
        25 + Math.round((p / pagesToProcess) * 25)
      );
      const page = await pdfProxy.getPage(p);
      const baseViewport = page.getViewport({ scale: 1.0 });
      const viewport = page.getViewport({ scale: RENDER_SCALE });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Contexte graphique Canvas indisponible dans le navigateur.');

      // Fond blanc de sécurité avant rendu PDF
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const renderTask = page.render({
        canvas,
        canvasContext: ctx,
        viewport,
      });
      await renderTask.promise;

      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const textContent = await page.getTextContent();
      const styles = (textContent.styles || {}) as Record<string, { fontFamily?: string }>;

      const rawSpans: PdfRawSpan[] = [];
      for (const rawItem of textContent.items || []) {
        const it = rawItem as any;
        if (typeof it?.str !== 'string' || !it.str.trim()) continue;
        if (!Array.isArray(it.transform) || it.transform.length < 6) continue;

        const [a, b, _c, _d, tx, ty] = multiplyTransform2D(viewport.transform, it.transform);
        const fontSize = Math.hypot(a, b) || Math.abs((it.height || 10) * RENDER_SCALE);
        const isRotated = Math.abs(b) > fontSize * 0.28;
        const widthPx = Math.abs((it.width || 0) * RENDER_SCALE);
        const heightPx = Math.abs((it.height || 0) * RENDER_SCALE) || fontSize * 1.12;
        const fontName = String(it.fontName || '');
        const fontFamily = styles[fontName]?.fontFamily || '';

        rawSpans.push({
          str: it.str,
          x: tx,
          y: ty,
          width: widthPx,
          height: heightPx,
          fontSize,
          isBold: isBoldFontName(fontName, fontFamily),
          isRotated,
        });
      }

      const lines = groupSpansToLines(rawSpans);
      const blocks = groupLinesToBlocks(
        lines,
        canvas.width,
        (prev, next) => !hasVisualBarrierBetween(imgData, prev, next)
      );

      const pageIdx = preparedPages.length;
      const translatableBlocks: PreparedPage['translatableBlocks'] = [];

      for (const block of blocks) {
        if (shouldSkipPdfBlockTranslation(block.text)) continue;
        const bgRgb = sampleBlockBackgroundColor(imgData, block.left, block.top, block.right, block.bottom);
        const inner = sampleBlockInnerPixels(imgData, block.left, block.top, block.right, block.bottom);
        const fgRgb = chooseReadableTextColor(bgRgb, inner);

        const itemIdx = translatableBlocks.length;
        translatableBlocks.push({ block, bgRgb, fgRgb });
        allTextsToTranslate.push(block.text);
        textSlots.push({ pageIdx, itemIdx });
      }

      preparedPages.push({
        pageNumber: p,
        origWidthPt: baseViewport.width,
        origHeightPt: baseViewport.height,
        canvas,
        ctx,
        imgData,
        allBlocks: blocks,
        translatableBlocks,
      });

      page.cleanup();
    }

    if (allTextsToTranslate.length === 0) {
      return {
        file: null,
        previewUrl: null,
        pageCount: totalPages,
        blocksTranslated: 0,
        isScannedEmpty: true,
        warningMessage:
          'Ce PDF est une image scannée sans texte sélectionnable : utilisez l’onglet « Déposer un PDF déjà traduit » ou traduisez depuis le fichier Word d’origine.',
      };
    }

    report(
      `3/4 · Traduction gratuite vers ${input.lang.label} (0/${allTextsToTranslate.length} zones)…`,
      54
    );
    const translations = await translateBlocksBatch(
      allTextsToTranslate,
      input.lang.code,
      (done, total) => {
        const pct = 54 + Math.round((done / Math.max(1, total)) * 24);
        report(`3/4 · Traduction gratuite vers ${input.lang.label} (${done}/${total} zones)…`, pct);
      }
    );

    // Applique les traductions visuellement sur chaque page
    const translatedGrid: string[][] = preparedPages.map((pp) =>
      new Array<string>(pp.translatableBlocks.length).fill('')
    );
    textSlots.forEach((slot, idx) => {
      translatedGrid[slot.pageIdx][slot.itemIdx] = translations[idx] || allTextsToTranslate[idx];
    });

    report('4/4 · Reconstruction du PDF traduit (mise en page conservée)…', 80);

    const { PDFDocument } = await import('pdf-lib');
    const outPdf = await PDFDocument.create();

    for (let pIdx = 0; pIdx < preparedPages.length; pIdx++) {
      const pp = preparedPages[pIdx];
      const { ctx, canvas, imgData, allBlocks, translatableBlocks } = pp;

      for (let bIdx = 0; bIdx < translatableBlocks.length; bIdx++) {
        const { block, bgRgb, fgRgb } = translatableBlocks[bIdx];
        const translatedText = (translatedGrid[pIdx][bIdx] || '').trim();
        if (!translatedText || translatedText === block.text) continue;

        // 1. Efface proprement le texte français avec la vraie couleur de fond détectée
        ctx.save();
        ctx.fillStyle = rgbToCss(bgRgb);
        const padX = 4;
        const padY = 3;
        if (block.lines.length > 1) {
          // Efface d'abord la boîte du paragraphe, puis chaque ligne exacte pour éviter tout résidu
          ctx.fillRect(
            Math.max(0, block.left - padX),
            Math.max(0, block.top - padY),
            Math.min(canvas.width, block.right - block.left + padX * 2),
            Math.min(canvas.height, block.bottom - block.top + padY * 2)
          );
        }
        for (const ln of block.lines) {
          ctx.fillRect(
            Math.max(0, ln.left - padX),
            Math.max(0, ln.top - padY),
            Math.min(canvas.width, ln.right - ln.left + padX * 2),
            Math.min(canvas.height, ln.bottom - ln.top + padY * 2)
          );
        }

        // 2. Calcule la zone disponible sans jamais chevaucher une autre colonne ou le bloc suivant
        const safeRight = measureSafeRightExpansion(imgData, block, allBlocks, bgRgb, 18);
        const safeBottom = measureSafeBottomLimit(block, allBlocks, canvas.height);
        const origW = Math.max(24, block.right - block.left);
        const boxW = Math.max(origW, safeRight - block.left);
        const origH = Math.max(block.fontSize * 1.15, block.bottom - block.top);
        const maxH = Math.max(origH, Math.min(safeBottom - block.top, origH * 1.38 + 8));

        // 3. Ajuste automatiquement la taille de police + retours à la ligne pour rentrer proprement
        const fontFamily = isRtl
          ? "'Segoe UI', 'Tahoma', 'Arial', sans-serif"
          : "'Plus Jakarta Sans', 'Segoe UI', Arial, sans-serif";
        const weight = block.isBold ? '700' : '400';

        let fontSize = block.fontSize;
        const minFontSize = Math.max(12, block.fontSize * 0.64);
        let wrapped: string[] = [translatedText];
        let lineHeight = fontSize * 1.2;

        while (fontSize >= minFontSize) {
          ctx.font = `${weight} ${fontSize.toFixed(1)}px ${fontFamily}`;
          lineHeight = fontSize * 1.18;

          if (block.lines.length === 1 && ctx.measureText(translatedText).width <= boxW) {
            wrapped = [translatedText];
            break;
          }

          wrapped = wrapCanvasText(ctx, translatedText, boxW);
          const totalH = wrapped.length * lineHeight;
          const longestW = wrapped.reduce((m, ln) => Math.max(m, ctx.measureText(ln).width), 0);

          if (totalH <= maxH + 2 && longestW <= boxW + 2) {
            break;
          }
          fontSize -= Math.max(0.8, block.fontSize * 0.055);
        }

        // 4. Dessine le texte traduit (avec support complet RTL pour l'arabe et centrage des titres)
        ctx.font = `${weight} ${Math.max(minFontSize, fontSize).toFixed(1)}px ${fontFamily}`;
        ctx.fillStyle = rgbToCss(fgRgb);
        ctx.textBaseline = 'top';
        ctx.direction = isRtl ? 'rtl' : 'ltr';

        let drawX = block.left;
        if (block.isCentered) {
          ctx.textAlign = 'center';
          drawX = (block.left + block.right) / 2;
        } else if (isRtl) {
          ctx.textAlign = 'right';
          const longestW = wrapped.reduce((m, ln) => Math.max(m, ctx.measureText(ln).width), 0);
          drawX = longestW <= origW + 2 ? block.right : Math.max(block.right, safeRight);
        } else {
          ctx.textAlign = 'left';
          drawX = block.left;
        }

        // Centrage vertical léger si le texte tient en moins de hauteur que la zone d'origine
        const totalDrawnH = wrapped.length * lineHeight;
        const startY =
          wrapped.length === 1 && origH > lineHeight
            ? block.top + (origH - lineHeight) / 2
            : block.top + Math.max(0, (origH - totalDrawnH) * 0.25);

        wrapped.forEach((ln, idx) => {
          const y = startY + idx * lineHeight;
          if (y + fontSize * 0.6 <= safeBottom + 4) {
            ctx.fillText(ln, drawX, y, boxW + 4);
          }
        });
        ctx.restore();
      }

      // 5. Intègre la page traduite dans le nouveau PDF à sa taille exacte en points (100 % CSP-safe)
      const jpgBytes = await canvasToJpegBytes(canvas, 0.91);
      const embeddedImg = await outPdf.embedJpg(jpgBytes);
      const pdfPage = outPdf.addPage([pp.origWidthPt, pp.origHeightPt]);
      pdfPage.drawImage(embeddedImg, {
        x: 0,
        y: 0,
        width: pp.origWidthPt,
        height: pp.origHeightPt,
      });

      // Libère la mémoire du canvas dès que la page est intégrée
      canvas.width = 1;
      canvas.height = 1;
    }

    const outBytes = await outPdf.save();
    const safeBytes = new Uint8Array(outBytes);
    const fileName = `${sanitizeFileName(input.doc.fullName)} [${input.lang.shortTag}].pdf`;
    const file = new File([safeBytes], fileName, {
      type: 'application/pdf',
      lastModified: Date.now(),
    });
    const previewUrl = URL.createObjectURL(file);

    report('✅ PDF traduit prêt !', 100);

    return {
      file,
      previewUrl,
      pageCount: pagesToProcess,
      blocksTranslated: allTextsToTranslate.length,
      isScannedEmpty: false,
      warningMessage:
        totalPages > MAX_VISUAL_PAGES
          ? `Seules les ${MAX_VISUAL_PAGES} premières pages sur ${totalPages} ont été traduites visuellement.`
          : undefined,
    };
  } finally {
    try {
      await (pdfProxy as any).loadingTask?.destroy?.();
    } catch {
      // ignore cleanup errors
    }
  }
}
