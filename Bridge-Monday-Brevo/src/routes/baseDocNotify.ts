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
          <div style="font-size:13.5px;line-height:1.55;color:#1B4565;white-space:pre-wrap;">${escapeHtml(input.changeSummary.trim())}</div>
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
            <td style="background:linear-gradient(135deg,#1B4565 0%,#3989B7 65%,#39A9DC 100%);padding:22px 28px;color:#FFFFFF;">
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

const SUPPORTED_TRANSLATION_LANGS = new Set(['en', 'es', 'pt', 'ar', 'ro', 'de', 'it', 'pl', 'ru']);

async function translateChunkMyMemory(text: string, targetLang: string): Promise<string> {
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(`fr|${targetLang}`)}`;
  const resp = await fetch(url, {
    method: 'GET',
    headers: { accept: 'application/json' },
  });
  if (!resp.ok) {
    throw new Error(`Service de traduction indisponible (HTTP ${resp.status})`);
  }
  const json = (await resp.json()) as {
    responseStatus?: number;
    responseData?: { translatedText?: string };
  };
  const out = String(json?.responseData?.translatedText || '').trim();
  if (!out) {
    throw new Error('Réponse de traduction vide.');
  }
  return out;
}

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
  if (content.length > 6000) {
    return res.status(400).json({ ok: false, error: 'Texte limité à 6 000 caractères par traduction.' });
  }

  try {
    const translatedTitle = title ? await translateChunkMyMemory(title, targetLang) : '';
    const translatedLines: string[] = [];

    if (content) {
      const paragraphs = content.split(/\r?\n/);
      let buffer = '';
      const flushBuffer = async () => {
        if (!buffer.trim()) return;
        const translated = await translateChunkMyMemory(buffer, targetLang);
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
        if ((buffer + '\n' + clean).length > 420) {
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
