import { Router, Request, Response } from 'express';
import { sendCustomHtmlEmail } from '../services/brevo';
import { logger } from '../utils/logger';

export const baseDocNotifyRouter = Router();

interface BaseDocNotifyBody {
  action?: 'create' | 'update';
  reference?: string;
  fullName?: string;
  typeCode?: string;
  typeLabel?: string;
  serviceCode?: string;
  serviceLabel?: string;
  indice?: string;
  previousIndice?: string;
  dateStr?: string;
  authorName?: string;
  changeSummary?: string;
  targetServices?: string[];
  recipients?: string[];
  pdfUrl?: string;
  mondayItemUrl?: string;
}

function escapeHtml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatDateFr(iso: string): string {
  const clean = String(iso || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    const [y, m, d] = clean.split('-');
    return `${d}/${m}/${y}`;
  }
  return clean || new Date().toLocaleDateString('fr-FR');
}

function buildBaseDocAlertHtml(input: Required<Pick<BaseDocNotifyBody, 'action' | 'reference' | 'fullName'>> & BaseDocNotifyBody): string {
  const isUpdate = input.action === 'update';
  const accentColor = isUpdate ? '#D66927' : '#39A9DC';
  const badgeBg = isUpdate ? '#FFF4EB' : '#EBF6FC';
  const badgeText = isUpdate ? '#C2410C' : '#1B4565';
  const badgeLabel = isUpdate ? 'MISE À JOUR DOCUMENTAIRE' : 'NOUVEAU DOCUMENT';

  const typeInfo = [input.typeCode, input.typeLabel].filter(Boolean).join(' · ') || 'Document';
  const serviceInfo = [input.serviceCode, input.serviceLabel].filter(Boolean).join(' · ') || '—';
  const indiceText =
    isUpdate && input.previousIndice
      ? `Indice ${escapeHtml(input.previousIndice)} → <strong>Indice ${escapeHtml(input.indice || 'B')}</strong>`
      : `<strong>Indice ${escapeHtml(input.indice || 'A')}</strong>`;
  const servicesList = (input.targetServices || []).filter(Boolean).join(', ') || 'Diffusion interne';

  const changeBlock =
    isUpdate && input.changeSummary?.trim()
      ? `
        <div style="margin:18px 0;padding:14px 16px;background-color:#FFF7ED;border-left:4px solid #D66927;border-radius:8px;">
          <div style="font-size:11.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.04em;color:#C2410C;margin-bottom:6px;">
            Modification apportée
          </div>
            <div style="font-size:13.5px;line-height:1.55;color:#1B4565;">${escapeHtml(input.changeSummary.trim()).replace(/\r?\n/g, '<br/>')}</div>
        </div>`
      : '';

  const pdfCta =
    input.pdfUrl && /^https?:\/\//i.test(input.pdfUrl)
      ? `<a href="${escapeHtml(input.pdfUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 22px;background-color:${accentColor};color:#FFFFFF;font-size:14px;font-weight:700;text-decoration:none;border-radius:10px;margin-right:10px;">
           📄 Consulter le PDF
         </a>`
      : '';

  const mondayCta =
    input.mondayItemUrl && /^https?:\/\//i.test(input.mondayItemUrl)
      ? `<a href="${escapeHtml(input.mondayItemUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 18px;background-color:#F4F9FC;color:#1B4565;border:1px solid #CFE3F0;font-size:13px;font-weight:700;text-decoration:none;border-radius:10px;">
           Ouvrir dans Monday
         </a>`
      : '';

  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(input.fullName)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F1F6FA;font-family:'Plus Jakarta Sans',Arial,Helvetica,sans-serif;color:#1B4565;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F1F6FA;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="620" cellspacing="0" cellpadding="0" style="max-width:620px;width:100%;background-color:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #D7EAF5;">
          <tr>
            <td bgcolor="#1B4565" style="background-color:#1B4565;background-image:linear-gradient(135deg,#1B4565 0%,#3989B7 65%,#39A9DC 100%);padding:22px 28px;color:#FFFFFF;">
              <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#F7AC37;margin-bottom:4px;">
                GROUPE FACILITY · BASE DOCUMENTAIRE
              </div>
              <div style="font-size:20px;font-weight:800;line-height:1.3;color:#FFFFFF;">
                ${isUpdate ? 'Un document a été mis à jour' : 'Un nouveau document est disponible'}
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 28px;">
              <div style="display:inline-block;padding:5px 11px;border-radius:999px;background-color:${badgeBg};color:${badgeText};font-size:11px;font-weight:800;letter-spacing:0.04em;margin-bottom:12px;">
                ${badgeLabel}
              </div>

              <div style="font-size:19px;font-weight:800;color:#1B4565;line-height:1.35;margin-bottom:14px;">
                ${escapeHtml(input.fullName)}
              </div>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F8FBFE;border:1px solid #DCEBF5;border-radius:12px;margin-bottom:16px;">
                <tr>
                  <td style="padding:12px 16px;font-size:13px;line-height:1.7;color:#3989B7;">
                    <div><strong style="color:#1B4565;">Référence :</strong> ${escapeHtml(input.reference)}</div>
                    <div><strong style="color:#1B4565;">Type :</strong> ${escapeHtml(typeInfo)}</div>
                    <div><strong style="color:#1B4565;">Service d’origine :</strong> ${escapeHtml(serviceInfo)}</div>
                    <div><strong style="color:#1B4565;">Révision :</strong> ${indiceText} · ${escapeHtml(formatDateFr(input.dateStr || ''))}</div>
                    <div><strong style="color:#1B4565;">Services destinataires :</strong> ${escapeHtml(servicesList)}</div>
                    ${input.authorName ? `<div><strong style="color:#1B4565;">Auteur :</strong> ${escapeHtml(input.authorName)}</div>` : ''}
                  </td>
                </tr>
              </table>

              ${changeBlock}

              <div style="margin-top:20px;">
                ${pdfCta}
                ${mondayCta}
              </div>
            </td>
          </tr>
          <tr>
            <td style="background-color:#F8FBFE;padding:14px 28px;border-top:1px solid #E2EEF6;font-size:11.5px;line-height:1.5;color:#64748B;">
              Notification automatique envoyée depuis la <strong>Base Documentaire Groupe Facility</strong> (Hub Global Monday.com).
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * POST /api/docs/notify
 * Envoie une alerte e-mail automatique aux contacts des services destinataires lors d'une création
 * ou modification de document dans la Base Documentaire.
 */
baseDocNotifyRouter.post('/api/docs/notify', async (req: Request, res: Response) => {
  const body = (req.body || {}) as BaseDocNotifyBody;
  const action: 'create' | 'update' = body.action === 'update' ? 'update' : 'create';
  const reference = String(body.reference || '').trim();
  const fullName = String(body.fullName || reference).trim();

  if (!reference || !fullName) {
    return res.status(400).json({ ok: false, error: 'reference et fullName requis.' });
  }

  const rawRecipients = Array.isArray(body.recipients) ? body.recipients : [];
  const uniqueRecipients = Array.from(
    new Set(
      rawRecipients
        .map((e) => String(e || '').trim().toLowerCase())
        .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
    )
  ).slice(0, 60);

  if (uniqueRecipients.length === 0) {
    return res.status(200).json({
      ok: true,
      sentCount: 0,
      skippedCount: 0,
      errors: [],
      message: 'Aucun destinataire valide sélectionné.',
    });
  }

  const subject =
    action === 'update'
      ? `[Base Documentaire] Mise à jour (${body.indice ? `Ind. ${body.indice}` : 'Révision'}) : ${fullName}`
      : `[Base Documentaire] Nouveau document : ${fullName}`;

  const htmlContent = buildBaseDocAlertHtml({
    ...body,
    action,
    reference,
    fullName,
  });

  const tags = [
    'base-documentaire',
    `doc-action:${action}`,
    `doc-ref:${reference}`,
  ];

  let sentCount = 0;
  const errors: Array<{ email: string; error: string }> = [];

  const CONCURRENCY = 5;
  for (let i = 0; i < uniqueRecipients.length; i += CONCURRENCY) {
    const batch = uniqueRecipients.slice(i, i + CONCURRENCY);
    await Promise.all(
      batch.map(async (email) => {
        try {
          await sendCustomHtmlEmail({
            toEmail: email,
            subject,
            htmlContent,
            tags,
          });
          sentCount++;
        } catch (err) {
          errors.push({
            email,
            error: err instanceof Error ? err.message : 'Erreur envoi Brevo',
          });
        }
      })
    );
  }

  logger.info('Notification Base Documentaire traitée', {
    action,
    reference,
    recipientsCount: uniqueRecipients.length,
    sentCount,
    errorsCount: errors.length,
  });

  return res.status(200).json({
    ok: sentCount > 0 || errors.length === 0,
    sentCount,
    totalRecipients: uniqueRecipients.length,
    errors,
  });
});

const SUPPORTED_TRANSLATION_LANGS = new Set(['en', 'es', 'pt', 'ar', 'ro', 'de', 'it', 'pl', 'ru', 'uk', 'tr']);

const NON_TRANSLATABLE_RE =
  /^(?:[\d\s.,:/\-+%€$£()•·–—°#*]+|page\s*\d+\s*[/sur]+\s*\d+|p\.?\s*\d+|(?:PR|FI|FO|CO|FR|QU|CAU)-[A-Z]{2,6}\d{2,6}|[^\s@]+@[^\s@]+\.[^\s@]+|https?:\/\/\S+|www\.\S+|groupe\s+facility|facility|[A-Za-z])$/i;

export function isNonTranslatableSegment(raw: string): boolean {
  const s = String(raw || '').trim();
  if (!s) return true;
  if (NON_TRANSLATABLE_RE.test(s)) return true;
  return false;
}

/**
 * Traduit une liste ordonnée de blocs texte en préservant STRICTEMENT l'alignement 1-à-1 :
 * - Dédoublonne les blocs identiques
 * - Ne touche jamais aux références documentaires, nombres purs, dates, mails ou "GROUPE FACILITY"
 * - Empaquette par lots séparés par §§§, avec repli automatique bloc par bloc si le moteur altère un séparateur.
 */
export async function translateBatchTexts(
  texts: string[],
  targetLang: string,
  translateFn: (chunk: string, lang: string) => Promise<string> = translateChunkReliable
): Promise<string[]> {
  const results = new Array<string>(texts.length);
  const uniqueMap = new Map<string, number[]>();

  texts.forEach((raw, idx) => {
    const clean = String(raw || '').trim();
    if (isNonTranslatableSegment(clean)) {
      results[idx] = raw;
      return;
    }
    const list = uniqueMap.get(clean) || [];
    list.push(idx);
    uniqueMap.set(clean, list);
  });

  const uniqueKeys = Array.from(uniqueMap.keys());
  if (uniqueKeys.length === 0) return results;

  // Regroupe en paquets <= 1600 car. et max 20 blocs (séparés par \n car chaque bloc est garanti mono-ligne)
  // -> 3 paquets en parallèle = 8 pages traduites en ~2-3 secondes !
  const chunks: string[][] = [];
  let cur: string[] = [];
  let curLen = 0;

  for (const key of uniqueKeys) {
    const cleanKey = key.replace(/\r?\n+/g, ' ').trim();
    const projected = curLen + cleanKey.length + (cur.length > 0 ? 1 : 0);
    if (cur.length > 0 && (projected > 1600 || cur.length >= 20)) {
      chunks.push(cur);
      cur = [key];
      curLen = cleanKey.length;
    } else {
      cur.push(key);
      curLen = projected;
    }
  }
  if (cur.length > 0) chunks.push(cur);

  const translatedByKey = new Map<string, string>();

  const translateSingleSafe = async (key: string): Promise<string> => {
    try {
      return await translateFn(key, targetLang);
    } catch {
      return key;
    }
  };

  const processChunk = async (chunk: string[]): Promise<void> => {
    if (chunk.length === 1) {
      translatedByKey.set(chunk[0], await translateSingleSafe(chunk[0]));
      return;
    }
    let batchMatched = false;
    try {
      const joined = chunk.map((k) => k.replace(/\r?\n+/g, ' ').trim()).join('\n');
      const out = await translateFn(joined, targetLang);
      const parts = out
        .split(/\r?\n/)
        .map((p) => p.trim())
        .filter((p) => p.length > 0);
      if (parts.length === chunk.length) {
        chunk.forEach((k, i) => translatedByKey.set(k, parts[i]));
        batchMatched = true;
      }
    } catch {
      batchMatched = false;
    }

    if (!batchMatched) {
      // Repli 1-par-1 (concurrence 5) pour garantir un alignement 100 % exact sans aucun décalage
      const CONCURRENCY = 5;
      for (let i = 0; i < chunk.length; i += CONCURRENCY) {
        const slice = chunk.slice(i, i + CONCURRENCY);
        const outSlice = await Promise.all(slice.map((k) => translateSingleSafe(k)));
        slice.forEach((k, j) => translatedByKey.set(k, outSlice[j]));
      }
    }
  };

  // Exécute jusqu'à 3 lots en parallèle pour une traduction quasi-instantanée
  const CHUNK_CONCURRENCY = 3;
  for (let i = 0; i < chunks.length; i += CHUNK_CONCURRENCY) {
    await Promise.all(chunks.slice(i, i + CHUNK_CONCURRENCY).map((c) => processChunk(c)));
  }

  for (const [key, indices] of uniqueMap.entries()) {
    const tr = translatedByKey.get(key) || key;
    for (const idx of indices) {
      results[idx] = tr;
    }
  }

  return results;
}

function isAllowedMondayAssetUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    const h = u.hostname.toLowerCase();
    return (
      h === 'monday.com' ||
      h.endsWith('.monday.com') ||
      h.endsWith('.monday.app') ||
      h.endsWith('.amazonaws.com') ||
      h.endsWith('.cloudfront.net')
    );
  } catch {
    return false;
  }
}

async function translateChunkGoogle(text: string, targetLang: string): Promise<string> {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=fr&tl=${encodeURIComponent(
    targetLang
  )}&dt=t&q=${encodeURIComponent(text)}`;
  const resp = await fetch(url, {
    method: 'GET',
    headers: { accept: 'application/json' },
  });
  if (!resp.ok) {
    throw new Error(`Google Translate HTTP ${resp.status}`);
  }
  const data = (await resp.json()) as any;
  if (!Array.isArray(data) || !Array.isArray(data[0])) {
    throw new Error('Format de réponse traduction inattendu.');
  }
  const joined = data[0]
    .map((seg: any) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
    .join('')
    .trim();
  if (!joined) throw new Error('Réponse de traduction vide.');
  return joined;
}

async function translateChunkMyMemory(text: string, targetLang: string): Promise<string> {
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(
    `fr|${targetLang}`
  )}`;
  const resp = await fetch(url, {
    method: 'GET',
    headers: { accept: 'application/json' },
  });
  if (!resp.ok) {
    throw new Error(`MyMemory HTTP ${resp.status}`);
  }
  const json = (await resp.json()) as {
    responseStatus?: number;
    responseData?: { translatedText?: string };
  };
  const out = String(json?.responseData?.translatedText || '').trim();
  if (
    !out ||
    out.toUpperCase().includes('MYMEMORY WARNING') ||
    out.toUpperCase().includes('QUERY LENGTH LIMIT') ||
    Number(json?.responseStatus || 200) >= 400
  ) {
    throw new Error('Quota ou limite MyMemory atteinte.');
  }
  return out;
}

async function translateChunkReliable(text: string, targetLang: string): Promise<string> {
  try {
    return await translateChunkGoogle(text, targetLang);
  } catch {
    // 1 nouvelle tentative Google après courte pause avant tout repli MyMemory (évite les traductions hors-sujet MyMemory)
    await new Promise((r) => setTimeout(r, 250));
    try {
      return await translateChunkGoogle(text, targetLang);
    } catch {
      const mm = await translateChunkMyMemory(text.slice(0, 460), targetLang);
      // Garde-fou anti-hallucination MyMemory sur les petits mots (ex: "suivant :" -> phrase hors-sujet)
      if (text.trim().length <= 16 && mm.length > Math.max(36, text.trim().length * 3.2)) {
        return text;
      }
      return mm;
    }
  }
}

/**
 * POST /api/docs/extract-pdf
 * Extrait automatiquement le texte d'un PDF hébergé sur Monday (contourne le CORS navigateur).
 */
baseDocNotifyRouter.post('/api/docs/extract-pdf', async (req: Request, res: Response) => {
  const pdfUrl = String(req.body?.pdfUrl || '').trim();
  if (!pdfUrl || !isAllowedMondayAssetUrl(pdfUrl)) {
    return res.status(400).json({ ok: false, error: 'URL PDF Monday invalide ou non autorisée.' });
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    const resp = await fetch(pdfUrl, { signal: controller.signal });
    clearTimeout(timer);

    if (!resp.ok) {
      return res.status(502).json({ ok: false, error: `Impossible de télécharger le PDF (HTTP ${resp.status}).` });
    }
    const arrayBuf = await resp.arrayBuffer();
    if (arrayBuf.byteLength > 15 * 1024 * 1024) {
      return res.status(413).json({ ok: false, error: 'PDF trop volumineux (> 15 Mo) pour l’extraction automatique.' });
    }

    // unpdf est un module ESM pur : import() dynamique natif pour rester compatible avec le build CommonJS
    const dynamicImport = new Function('m', 'return import(m)') as (m: string) => Promise<any>;
    const { extractText } = await dynamicImport('unpdf');
    const extracted = await extractText(new Uint8Array(arrayBuf), { mergePages: true });
    const rawText = Array.isArray(extracted.text) ? extracted.text.join('\n\n') : String(extracted.text || '');
    const cleanText = rawText
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .slice(0, 20_000);

    return res.status(200).json({
      ok: true,
      text: cleanText,
      totalPages: Number(extracted.totalPages || 1),
      isScannedEmpty: cleanText.length < 15,
    });
  } catch (err) {
    logger.warn('Échec extraction texte PDF Base Documentaire', {
      error: err instanceof Error ? err.message : 'unknown',
    });
    return res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Extraction PDF impossible pour ce fichier.',
    });
  }
});

/**
 * POST /api/docs/translate
 * Traduit un titre et un contenu texte de document français vers anglais, espagnol, portugais, etc.
 * (section 10 du cahier des charges Base Documentaire).
 */
baseDocNotifyRouter.post('/api/docs/translate', async (req: Request, res: Response) => {
  const targetLang = String(req.body?.targetLang || '').trim().toLowerCase();
  const title = String(req.body?.title || '').trim();
  const content = String(req.body?.content || '').trim();

  if (!SUPPORTED_TRANSLATION_LANGS.has(targetLang)) {
    return res.status(400).json({ ok: false, error: 'Langue cible non prise en charge.' });
  }
  if (!title && !content) {
    return res.status(400).json({ ok: false, error: 'Titre ou texte à traduire requis.' });
  }
  if (content.length > 20_000) {
    return res.status(400).json({ ok: false, error: 'Texte limité à 20 000 caractères par traduction.' });
  }

  try {
    const translatedTitle = title ? await translateChunkReliable(title, targetLang) : '';
    const translatedLines: string[] = [];

    if (content) {
      const paragraphs = content.split(/\r?\n/);
      let buffer = '';
      const flushBuffer = async () => {
        if (!buffer.trim()) return;
        const translated = await translateChunkReliable(buffer, targetLang);
        translatedLines.push(translated);
        buffer = '';
      };

      for (const p of paragraphs) {
        const clean = p.trim();
        if (!clean) {
          await flushBuffer();
          translatedLines.push('');
          continue;
        }
        if ((buffer + '\n' + clean).length > 1400) {
          await flushBuffer();
        }
        buffer = buffer ? `${buffer}\n${clean}` : clean;
      }
      await flushBuffer();
    }

    return res.status(200).json({
      ok: true,
      targetLang,
      translatedTitle,
      translatedContent: translatedLines.join('\n'),
    });
  } catch (err) {
    logger.warn('Échec traduction document', {
      targetLang,
      error: err instanceof Error ? err.message : 'unknown',
    });
    return res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Impossible de traduire le texte pour le moment.',
    });
  }
});

/**
 * POST /api/docs/fetch-pdf
 * Télécharge un PDF hébergé sur Monday (liste blanche SSRF stricte) et le renvoie en binaire
 * pour permettre au moteur visuel navigateur de traduire directement sur le PDF d'origine (0 €).
 */
baseDocNotifyRouter.post('/api/docs/fetch-pdf', async (req: Request, res: Response) => {
  const pdfUrl = String(req.body?.pdfUrl || '').trim();
  if (!pdfUrl || !isAllowedMondayAssetUrl(pdfUrl)) {
    return res.status(400).json({ ok: false, error: 'URL PDF Monday invalide ou non autorisée.' });
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 18_000);
    const resp = await fetch(pdfUrl, { signal: controller.signal });
    clearTimeout(timer);

    if (!resp.ok) {
      return res.status(502).json({ ok: false, error: `Impossible de télécharger le PDF (HTTP ${resp.status}).` });
    }
    const arrayBuf = await resp.arrayBuffer();
    if (arrayBuf.byteLength === 0) {
      return res.status(502).json({ ok: false, error: 'Fichier PDF vide.' });
    }
    if (arrayBuf.byteLength > 15 * 1024 * 1024) {
      return res.status(413).json({ ok: false, error: 'PDF trop volumineux (> 15 Mo) pour la traduction visuelle.' });
    }

    const buf = Buffer.from(arrayBuf);
    const header = buf.subarray(0, 5).toString('ascii');
    if (!header.startsWith('%PDF')) {
      return res.status(415).json({ ok: false, error: 'Le fichier récupéré n’est pas un document PDF valide.' });
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'private, max-age=120');
    return res.status(200).send(buf);
  } catch (err) {
    logger.warn('Échec récupération binaire PDF Base Documentaire', {
      error: err instanceof Error ? err.message : 'unknown',
    });
    return res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Impossible de récupérer le PDF depuis Monday.',
    });
  }
});

/**
 * POST /api/docs/translate-batch
 * Traduit un tableau ordonné de blocs texte (moteur visuel PDF) en garantissant l'alignement 1-à-1.
 */
baseDocNotifyRouter.post('/api/docs/translate-batch', async (req: Request, res: Response) => {
  const targetLang = String(req.body?.targetLang || '').trim().toLowerCase();
  const rawTexts = req.body?.texts;

  if (!SUPPORTED_TRANSLATION_LANGS.has(targetLang)) {
    return res.status(400).json({ ok: false, error: 'Langue cible non prise en charge.' });
  }
  if (!Array.isArray(rawTexts) || rawTexts.length === 0) {
    return res.status(400).json({ ok: false, error: 'Liste de blocs texte requise.' });
  }
  if (rawTexts.length > 350) {
    return res.status(400).json({ ok: false, error: 'Trop de blocs texte (> 350) dans un seul PDF.' });
  }

  const texts = rawTexts.map((t: unknown) => String(t ?? '').slice(0, 2000));
  const totalChars = texts.reduce((acc, s) => acc + s.length, 0);
  if (totalChars > 45_000) {
    return res.status(400).json({ ok: false, error: 'Document trop volumineux (> 45 000 caractères).' });
  }

  try {
    const translations = await translateBatchTexts(texts, targetLang);
    return res.status(200).json({
      ok: true,
      targetLang,
      translations,
    });
  } catch (err) {
    logger.warn('Échec traduction batch PDF', {
      targetLang,
      blocks: texts.length,
      error: err instanceof Error ? err.message : 'unknown',
    });
    return res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Traduction temporairement indisponible.',
    });
  }
});
