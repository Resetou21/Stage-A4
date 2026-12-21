import { Router, Request, Response } from 'express';
import { sendCustomHtmlEmail } from '../services/brevo';
import { logger } from '../utils/logger';

export const planActionRecapRouter = Router();

export interface PlanActionRecapActionItem {
  name: string;
  avancement?: string;
  statut?: string;
  priorite?: string;
  echeance?: string;
  isOverdue?: boolean;
  isDone?: boolean;
  displayOwner?: string;
  service?: string;
}

export interface PlanActionRecapBody {
  targetName?: string;
  isGroup?: boolean;
  memberNames?: string[];
  service?: string;
  frequence?: string;
  prochainPoint?: string;
  senderName?: string;
  senderEmail?: string;
  introMessage?: string;
  meetingNotes?: string;
  openActions?: PlanActionRecapActionItem[];
  doneActions?: PlanActionRecapActionItem[];
  recipients?: string[];
}

function escapeHtml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatDateFr(iso?: string): string {
  const clean = String(iso || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    const [y, m, d] = clean.split('-');
    return `${d}/${m}/${y}`;
  }
  return clean || '—';
}

function priorityStyle(priorite?: string): { bg: string; color: string } {
  const p = String(priorite || '').toLowerCase();
  if (p.includes('urgen')) return { bg: '#FEF2F2', color: '#B91C1C' };
  if (p.includes('haut')) return { bg: '#FFF7ED', color: '#C2410C' };
  if (p.includes('bass')) return { bg: '#F8FAFC', color: '#64748B' };
  return { bg: '#EBF6FC', color: '#1B4565' };
}

function statusStyle(statut?: string): { bg: string; color: string } {
  const s = String(statut || '').toLowerCase();
  if (s.includes('fait')) return { bg: '#ECFDF5', color: '#047857' };
  if (s.includes('bloqu') || s.includes('attente')) return { bg: '#FEF3C7', color: '#B45309' };
  if (s.includes('cours')) return { bg: '#E0F2FE', color: '#0369A1' };
  return { bg: '#F1F5F9', color: '#475569' };
}

export function buildPlanActionRecapHtml(body: PlanActionRecapBody): string {
  const targetName = String(body.targetName || 'Point 1-to-1').trim();
  const isGroup = Boolean(body.isGroup);
  const service = String(body.service || '').trim();
  const frequence = String(body.frequence || '').trim();
  const prochainPoint = body.prochainPoint ? formatDateFr(body.prochainPoint) : '';
  const senderName = String(body.senderName || 'Direction Groupe Facility').trim();
  const introMessage = String(body.introMessage || '').trim();
  const meetingNotes = String(body.meetingNotes || '').trim();
  const openActions = Array.isArray(body.openActions) ? body.openActions.slice(0, 80) : [];
  const doneActions = Array.isArray(body.doneActions) ? body.doneActions.slice(0, 40) : [];
  const todayFr = new Date().toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  const renderActionRows = (items: PlanActionRecapActionItem[], showDoneStyle = false) =>
    items
      .map((a) => {
        const st = statusStyle(a.statut);
        const pr = priorityStyle(a.priorite);
        const dueLabel = a.echeance ? formatDateFr(a.echeance) : '—';
        const showOwner = isGroup && a.displayOwner && a.displayOwner !== 'Non attribué';
        return `
          <tr>
            <td style="padding:11px 12px;border-bottom:1px solid #E2EEF6;vertical-align:top;">
              <div style="font-size:13.5px;font-weight:800;color:${showDoneStyle ? '#64748B' : '#1B4565'};${showDoneStyle ? 'text-decoration:line-through;' : ''}line-height:1.4;">
                ${escapeHtml(a.name)}
              </div>
              ${a.avancement?.trim() ? `<div style="font-size:12px;color:#475569;margin-top:4px;line-height:1.45;white-space:pre-line;">${escapeHtml(a.avancement.trim().slice(0, 600))}</div>` : ''}
              ${showOwner ? `<div style="margin-top:5px;font-size:11px;font-weight:700;color:#3989B7;">👤 ${escapeHtml(a.displayOwner!)}</div>` : ''}
            </td>
            <td style="padding:11px 8px;border-bottom:1px solid #E2EEF6;vertical-align:top;white-space:nowrap;">
              <span style="display:inline-block;padding:3px 8px;border-radius:999px;background-color:${st.bg};color:${st.color};font-size:11px;font-weight:700;">
                ${escapeHtml(a.statut || 'À faire')}
              </span>
              ${!showDoneStyle && a.priorite && a.priorite !== 'Normale' ? `<div style="margin-top:4px;"><span style="display:inline-block;padding:2px 7px;border-radius:999px;background-color:${pr.bg};color:${pr.color};font-size:10.5px;font-weight:700;">${escapeHtml(a.priorite)}</span></div>` : ''}
            </td>
            <td style="padding:11px 10px;border-bottom:1px solid #E2EEF6;vertical-align:top;white-space:nowrap;font-size:12px;font-weight:${a.isOverdue ? '800' : '600'};color:${a.isOverdue ? '#B91C1C' : '#334155'};">
              ${escapeHtml(dueLabel)}${a.isOverdue ? '<div style="font-size:10px;color:#B91C1C;">En retard</div>' : ''}
            </td>
          </tr>
        `;
      })
      .join('');

  const introBlock = introMessage
    ? `<div style="margin:0 0 18px;font-size:13.5px;line-height:1.6;color:#1B4565;white-space:pre-line;">${escapeHtml(introMessage)}</div>`
    : '';

  const notesBlock = meetingNotes
    ? `
      <div style="margin:0 0 20px;padding:14px 16px;background-color:#F8FBFE;border-left:4px solid #39A9DC;border-radius:8px;">
        <div style="font-size:11.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.04em;color:#3989B7;margin-bottom:6px;">
          📝 Notes &amp; points abordés
        </div>
        <div style="font-size:13px;line-height:1.55;color:#1B4565;white-space:pre-line;">${escapeHtml(meetingNotes)}</div>
      </div>`
    : '';

  const openBlock =
    openActions.length > 0
      ? `
        <div style="margin-bottom:20px;">
          <div style="font-size:13px;font-weight:800;color:#1B4565;margin-bottom:8px;">
            🎯 Actions en cours (${openActions.length})
          </div>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #DCEBF5;border-radius:10px;overflow:hidden;border-collapse:separate;">
            <thead>
              <tr style="background-color:#1B4565;color:#FFFFFF;font-size:11px;text-transform:uppercase;letter-spacing:0.04em;">
                <th align="left" style="padding:8px 12px;">Action &amp; détails</th>
                <th align="left" style="padding:8px 8px;">Statut</th>
                <th align="left" style="padding:8px 10px;">Échéance</th>
              </tr>
            </thead>
            <tbody>${renderActionRows(openActions, false)}</tbody>
          </table>
        </div>`
      : `<div style="margin-bottom:18px;padding:12px 14px;border-radius:10px;background-color:#F8FBFE;border:1px dashed #B8DCF0;font-size:12.5px;color:#475569;">Aucune action ouverte en attente.</div>`;

  const doneBlock =
    doneActions.length > 0
      ? `
        <div style="margin-bottom:18px;">
          <div style="font-size:12.5px;font-weight:800;color:#047857;margin-bottom:8px;">
            ✅ Actions terminées (${doneActions.length})
          </div>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #D1FAE5;border-radius:10px;overflow:hidden;border-collapse:separate;">
            <tbody>${renderActionRows(doneActions, true)}</tbody>
          </table>
        </div>`
      : '';

  const nextMeetingBanner = prochainPoint
    ? `
      <div style="padding:12px 16px;border-radius:10px;background-color:#FFF7ED;border:1px solid #FED7AA;font-size:13px;color:#9A3412;">
        📅 <strong>Prochain point prévu :</strong> ${escapeHtml(prochainPoint)}${frequence ? ` (${escapeHtml(frequence)})` : ''}
      </div>`
    : '';

  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Récapitulatif Plan d'Action — ${escapeHtml(targetName)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F1F6FA;font-family:'Plus Jakarta Sans',Arial,Helvetica,sans-serif;color:#1B4565;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F1F6FA;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="660" cellspacing="0" cellpadding="0" style="max-width:660px;width:100%;background-color:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #D7EAF5;">
          <tr>
            <td style="background:linear-gradient(135deg,#1B4565 0%,#3989B7 65%,#39A9DC 100%);padding:22px 26px;color:#FFFFFF;">
              <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#F7AC37;margin-bottom:4px;">
                GROUPE FACILITY · ${isGroup ? 'RÉUNION & PLAN D’ACTION' : 'POINT 1-TO-1 & PLAN D’ACTION'}
              </div>
              <div style="font-size:21px;font-weight:800;line-height:1.3;color:#FFFFFF;">
                ${escapeHtml(targetName)}
              </div>
              <div style="font-size:12px;color:rgba(255,255,255,0.88);margin-top:4px;">
                ${[service, `Édité le ${todayFr}`, `Par ${senderName}`].filter(Boolean).map(escapeHtml).join(' · ')}
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:22px 26px;">
              ${introBlock}
              ${notesBlock}
              ${openBlock}
              ${doneBlock}
              ${nextMeetingBanner}
            </td>
          </tr>
          <tr>
            <td style="background-color:#F8FBFE;padding:14px 26px;border-top:1px solid #E2EEF6;font-size:11.5px;line-height:1.5;color:#64748B;">
              Envoyé par <strong>${escapeHtml(senderName)}</strong> depuis le <strong>Hub Global Groupe Facility</strong>. Vous pouvez répondre directement à cet e-mail pour toute précision.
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
 * POST /api/plan-action/send-recap
 * Envoie par e-mail (Brevo) le récapitulatif d'un point 1-to-1 ou d'un groupe (actions + notes optionnelles).
 */
planActionRecapRouter.post('/api/plan-action/send-recap', async (req: Request, res: Response) => {
  const body = (req.body || {}) as PlanActionRecapBody;
  const targetName = String(body.targetName || '').trim();
  if (!targetName) {
    return res.status(400).json({ ok: false, error: 'targetName requis.' });
  }

  const rawRecipients = Array.isArray(body.recipients) ? body.recipients : [];
  const uniqueRecipients = Array.from(
    new Set(
      rawRecipients
        .map((e) => String(e || '').trim().toLowerCase())
        .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
    )
  ).slice(0, 20);

  if (uniqueRecipients.length === 0) {
    return res.status(400).json({ ok: false, error: 'Aucun destinataire e-mail valide.' });
  }

  const openCount = Array.isArray(body.openActions) ? body.openActions.length : 0;
  const subject = `[Plan d'Action] ${targetName} — ${openCount} action${openCount > 1 ? 's' : ''} en cours`;
  const htmlContent = buildPlanActionRecapHtml(body);
  const replyTo =
    body.senderEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.senderEmail.trim())
      ? { email: body.senderEmail.trim().toLowerCase(), name: String(body.senderName || '').trim() || undefined }
      : undefined;

  let sentCount = 0;
  const errors: Array<{ email: string; error: string }> = [];

  for (const email of uniqueRecipients) {
    try {
      await sendCustomHtmlEmail({
        toEmail: email,
        subject,
        htmlContent,
        replyTo,
        tags: ['plan-action-recap'],
      });
      sentCount++;
    } catch (err) {
      errors.push({
        email,
        error: err instanceof Error ? err.message : 'Erreur envoi Brevo',
      });
    }
  }

  logger.info('Récapitulatif Plan d’Action envoyé par mail', {
    targetName,
    recipientsCount: uniqueRecipients.length,
    sentCount,
    errorsCount: errors.length,
  });

  return res.status(200).json({
    ok: sentCount > 0,
    sentCount,
    totalRecipients: uniqueRecipients.length,
    errors,
  });
});
