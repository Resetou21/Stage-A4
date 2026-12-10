import { Router, Request, Response } from 'express';
import { normalizeColumnTitle } from '../config/columns';
import {
  createEmailTrackingSubitem,
  createItemUpdate,
  getItemContext,
  recordSubitemSendResult,
  setSendStatus,
} from '../services/monday';
import { sendTransactionalTemplateEmail } from '../services/brevo';
import { logger } from '../utils/logger';

export const sendEmailRouter = Router();

interface MondayWebhookBody {
  challenge?: string;
  boardId?: string | number;
  itemId?: string | number;
  event?: {
    boardId?: string | number;
    pulseId?: string | number;
    itemId?: string | number;
    value?: {
      label?: {
        text?: string;
      };
    };
  };
}

/**
 * POST /send-email
 * Déclenchée par un webhook natif Monday.com (ou un appel direct de test).
 */
sendEmailRouter.post('/send-email', async (req: Request, res: Response) => {
  const body = (req.body || {}) as MondayWebhookBody;

  // 1. Handshake obligatoire de Monday lors de la création du webhook
  if (body.challenge) {
    logger.info('Handshake webhook Monday validé');
    return res.status(200).send(body);
  }

  // Garde anti-doublon : si le webhook envoie un changement vers un statut autre que "À envoyer", on ignore
  const triggeredLabel = body.event?.value?.label?.text;
  if (typeof triggeredLabel === 'string' && triggeredLabel.trim()) {
    const normLabel = normalizeColumnTitle(triggeredLabel);
    if (normLabel !== 'a envoyer') {
      return res.status(200).json({ ok: true, skipped: true, reason: 'status_not_a_envoyer' });
    }
  }

  const rawBoardId = body.event?.boardId ?? body.boardId;
  const rawItemId = body.event?.pulseId ?? body.event?.itemId ?? body.itemId;

  if (!rawBoardId || !rawItemId) {
    logger.warn('POST /send-email : boardId ou itemId manquant');
    return res.status(400).json({ ok: false, error: 'Missing boardId or itemId' });
  }

  const boardId = String(rawBoardId);
  const itemId = String(rawItemId);

  try {
    const ctx = await getItemContext(boardId, itemId);

    // 2. Respect strict de l'Opt-out (ne rien envoyer si Opt-out = Oui)
    if (ctx.optOut) {
      logger.info('Envoi ignoré : contact en Opt-out', { boardId, itemId });
      return res.status(200).json({ ok: true, skipped: true, reason: 'opt_out' });
    }

    // 3. Vérification E-mail & ID Template (retourne 200 pour éviter la notif générique "serveur injoignable" côté Monday)
    if (!ctx.email) {
      await setSendStatus(boardId, itemId, 'Erreur', ctx.columns);
      logger.warn('Envoi impossible : colonne E-mail vide ou invalide', { boardId, itemId });
      return res.status(200).json({ ok: false, error: 'Missing recipient email' });
    }

    if (!ctx.templateId) {
      await setSendStatus(boardId, itemId, 'Erreur', ctx.columns);
      logger.warn('Envoi impossible : ID Template manquant ou invalide', { boardId, itemId });
      return res.status(200).json({ ok: false, error: 'Missing or invalid templateId' });
    }

    // 4. Création d'un sous-élément dédié à cet e-mail pour un suivi individuel multi-templates dans Monday
    const subitem = await createEmailTrackingSubitem({
      parentItemId: itemId,
      templateId: ctx.templateId,
    });

    // 5. Appel API Transactionnelle Brevo (zéro création de contact + tags board/item/subboard/subitem)
    const params: Record<string, string> = {
      INTERLOCUTEUR: ctx.interlocuteur || 'Madame, Monsieur',
      SITE: ctx.site || '',
    };
    const extraTags: string[] = [];
    if (subitem) {
      extraTags.push(`subboard:${subitem.subboardId}`, `subitem:${subitem.subitemId}`);
    }

    let result;
    try {
      result = await sendTransactionalTemplateEmail({
        toEmail: ctx.email,
        toName: ctx.interlocuteur || undefined,
        templateId: ctx.templateId,
        params,
        boardId,
        itemId,
        extraTags,
      });
    } catch (sendErr) {
      if (subitem) {
        await recordSubitemSendResult({
          subboardId: subitem.subboardId,
          subitemId: subitem.subitemId,
          templateId: ctx.templateId,
          status: 'Erreur',
          columns: subitem.columns,
        });
      }
      throw sendErr;
    }

    // 6. Mise à jour Statut Envoi -> Envoyé sur le parent ET sur le sous-élément + trace horodatée
    await Promise.all([
      setSendStatus(boardId, itemId, 'Envoyé', ctx.columns),
      subitem
        ? recordSubitemSendResult({
            subboardId: subitem.subboardId,
            subitemId: subitem.subitemId,
            templateId: ctx.templateId,
            status: 'Envoyé',
            columns: subitem.columns,
          })
        : Promise.resolve(),
    ]);
    void createItemUpdate(
      itemId,
      `📧 E-mail envoyé via Brevo — Template #${ctx.templateId} à ${ctx.email}`
    ).catch(() => undefined);

    logger.info('E-mail Brevo envoyé avec succès', {
      boardId,
      itemId,
      subitemId: subitem?.subitemId || null,
      templateId: ctx.templateId,
      messageId: result.messageId,
    });

    return res.status(200).json({
      ok: true,
      boardId,
      itemId,
      subitemId: subitem?.subitemId || null,
      templateId: ctx.templateId,
      messageId: result.messageId,
    });
  } catch (err) {
    logger.error('Erreur lors du traitement /send-email', {
      boardId,
      itemId,
      error: err instanceof Error ? err.message : 'Unknown error',
    });

    try {
      await setSendStatus(boardId, itemId, 'Erreur');
    } catch {
      // Ne pas masquer l'erreur initiale
    }

    return res.status(500).json({ ok: false, error: 'Failed to send email' });
  }
});
