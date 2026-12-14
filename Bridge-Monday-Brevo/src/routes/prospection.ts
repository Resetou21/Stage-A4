import { Router, Request, Response } from 'express';
import {
  BrevoInsightsResult,
  fetchBrevoInsights,
  sendTransactionalTemplateEmail,
} from '../services/brevo';
import {
  applyBrevoTrackingEvent,
  createEmailTrackingSubitem,
  createItemUpdate,
  getItemContext,
  reconcileBoardOpensFromInsights,
  recordSubitemSendResult,
  setSendStatus,
  updateItemColumns,
} from '../services/monday';
import {
  ContactCampaignMeta,
  ContactStepState,
  ParcoursStep,
  ProspectionCampaign,
  ProspectionParcours,
  loadCampaignsList,
  loadContactsMap,
  loadParcoursList,
  saveCampaignsList,
  saveContactsMap,
  saveParcoursList,
  stepDelayToMs,
  upsertContactMeta,
  upsertManyContactsMeta,
  withStoreLock,
} from '../services/prospectionStore';
import { logger } from '../utils/logger';

export const prospectionRouter = Router();

/**
 * Détermine la prochaine étape à envoyer pour un contact sur son parcours,
 * SANS JAMAIS casser l'historique lorsqu'une étape a été intercalée au milieu !
 */
function findNextEligibleStep(
  contact: ContactCampaignMeta,
  parcours: ProspectionParcours,
  nowMs: number
): {
  action: 'send' | 'wait' | 'done';
  step?: ParcoursStep;
  dueAtMs?: number;
  skippedStepIds: string[];
} {
  const skippedStepIds: string[] = [];
  const activeSteps = (parcours.steps || []).filter((s) => s.active && s.templateId);
  if (activeSteps.length === 0) return { action: 'done', skippedStepIds };

  let lastAnchorMs = contact.goStartedAt ? new Date(contact.goStartedAt).getTime() : nowMs;
  if (!Number.isFinite(lastAnchorMs)) lastAnchorMs = nowMs;

  let previousState: ContactStepState | undefined;

  for (let i = 0; i < activeSteps.length; i++) {
    const step = activeSteps[i];
    const st = contact.stepStates?.[step.id];

    if (st && (st.status === 'sent' || st.status === 'opened' || st.status === 'clicked' || st.status === 'skipped')) {
      if (st.sentAt) {
        const sentMs = new Date(st.sentAt).getTime();
        if (Number.isFinite(sentMs)) lastAnchorMs = sentMs;
      }
      previousState = st;
      continue;
    }

    // Garde anti-casse lors d'une étape intercalée par la Communication :
    // si une étape située PLUS LOIN dans le parcours a déjà été envoyée pour ce contact
    // et que l'étape intercalée n'est pas marquée "retroactive", on ne la renvoie pas en décalage !
    const hasLaterSentStep = activeSteps.slice(i + 1).some((later) => {
      const lst = contact.stepStates?.[later.id];
      return Boolean(lst && (lst.status === 'sent' || lst.status === 'opened' || lst.status === 'clicked'));
    });

    if (hasLaterSentStep && !step.retroactive) {
      continue;
    }

    // Vérification des conditions d'envoi par rapport à l'étape précédente
    if (previousState) {
      const prevOpened = previousState.status === 'opened' || previousState.status === 'clicked';
      const prevClicked = previousState.status === 'clicked';

      if (step.condition === 'if_not_opened' && prevOpened) {
        skippedStepIds.push(step.id);
        continue;
      }
      if (step.condition === 'if_not_clicked' && prevClicked) {
        skippedStepIds.push(step.id);
        continue;
      }
      if (step.condition === 'if_opened' && !prevOpened) {
        skippedStepIds.push(step.id);
        continue;
      }
    }

    // Calcul du délai (étape 1 non encore envoyée avec delayValue === 0 => immédiat)
    const delayMs = stepDelayToMs(step.delayValue, step.delayUnit);
    const dueAtMs = lastAnchorMs + delayMs;
    if (nowMs >= dueAtMs) {
      return { action: 'send', step, dueAtMs, skippedStepIds };
    }
    return { action: 'wait', step, dueAtMs, skippedStepIds };
  }

  return { action: 'done', skippedStepIds };
}

async function executeStepSend(params: {
  boardId: string;
  itemId: string;
  contact: ContactCampaignMeta;
  parcours: ProspectionParcours;
  step: ParcoursStep;
}): Promise<{ ok: boolean; state?: ContactStepState; error?: string }> {
  const { boardId, itemId, contact, parcours, step } = params;
  if (!step.templateId) {
    return { ok: false, error: `Aucun template Brevo associé à l’étape « ${step.label} ».` };
  }

  // Lecture live sur Monday pour respecter strictement l'Opt-out (désinscription)
  const mondayCtx = await getItemContext(boardId, itemId);
  if (mondayCtx.optOut) {
    return { ok: false, error: 'Contact désinscrit (Opt-out) — envoi bloqué automatiquement.' };
  }

  const recipientEmail = (mondayCtx.email || contact.email || '').trim();
  if (!recipientEmail || !recipientEmail.includes('@')) {
    return { ok: false, error: 'Adresse e-mail manquante ou invalide.' };
  }

  const interlocuteur = (mondayCtx.interlocuteur || contact.contactName || '').trim();
  const company = (mondayCtx.site || contact.company || mondayCtx.itemName || '').trim();

  // Sous-élément dédié à cette étape sur Monday pour tracer chaque envoi individuellement
  const subitem = await createEmailTrackingSubitem({
    parentItemId: itemId,
    templateId: step.templateId,
    stepLabel: step.label,
    parcoursName: parcours.name,
  });

  const extraTags = [`step:${step.id}`, `parcours:${parcours.id}`];
  if (contact.campaignId) extraTags.push(`camp:${contact.campaignId}`);
  if (parcours.sectorTag) extraTags.push(parcours.sectorTag);
  if (subitem) {
    extraTags.push(`subboard:${subitem.subboardId}`, `subitem:${subitem.subitemId}`);
  }

  let sendRes;
  try {
    const ob = contact.onboardingParams || {};
    const firstWord = (interlocuteur || '').trim().split(/\s+/)[0] || '';
    const mergedParams: Record<string, string> = {
      ...(mondayCtx.extraParams || {}),
      PRENOM: firstWord || interlocuteur || 'Madame, Monsieur',
      INTERLOCUTEUR: interlocuteur || 'Madame, Monsieur',
      SITE: company,
      ENTREPRISE: company,
      ...(ob.animateurNom ? { ANIMATEUR_NOM: ob.animateurNom } : {}),
      ...(ob.animateurTel ? { ANIMATEUR_TEL: ob.animateurTel } : {}),
      ...(ob.animateurPhoto ? { ANIMATEUR_PHOTO: ob.animateurPhoto } : {}),
      ...(ob.agentsJoursHoraires ? { AGENTS_JOURS_HORAIRES: ob.agentsJoursHoraires } : {}),
      ...(ob.contratResume ? { CONTRAT_RESUME: ob.contratResume } : {}),
    };

    // Pièce jointe automatique sur l'étape 1 (ex. Cahier des charges PDF depuis la fiche ou Monday)
    const isFirstStep = parcours.steps[0]?.id === step.id;
    const attachmentsToSend: Array<{ name: string; content?: string; url?: string }> = [];
    if (isFirstStep) {
      const candidateUrl =
        ob.cahierChargesUrl ||
        mondayCtx.attachments.find((a) => /cahier|charge|contrat|\.pdf$/i.test(a.name))?.url ||
        mondayCtx.attachments[0]?.url ||
        '';
      const candidateName =
        ob.cahierChargesNom ||
        mondayCtx.attachments.find((a) => /cahier|charge|contrat|\.pdf$/i.test(a.name))?.name ||
        mondayCtx.attachments[0]?.name ||
        'Cahier_des_charges.pdf';
      if (candidateUrl && /^https?:\/\//i.test(candidateUrl)) {
        try {
          const dl = await fetch(candidateUrl);
          if (dl.ok) {
            const arrBuf = await dl.arrayBuffer();
            if (arrBuf.byteLength > 0 && arrBuf.byteLength <= 8 * 1024 * 1024) {
              attachmentsToSend.push({
                name: candidateName,
                content: Buffer.from(arrBuf).toString('base64'),
              });
            }
          }
        } catch {
          // fallback URL directe si téléchargement échoue
          attachmentsToSend.push({ name: candidateName, url: candidateUrl });
        }
      }
    }

    sendRes = await sendTransactionalTemplateEmail({
      toEmail: recipientEmail,
      toName: interlocuteur || undefined,
      templateId: step.templateId,
      params: mergedParams,
      boardId,
      itemId,
      extraTags,
      ...(attachmentsToSend.length > 0 ? { attachment: attachmentsToSend } : {}),
    });
  } catch (sendErr) {
    if (subitem) {
      await recordSubitemSendResult({
        subboardId: subitem.subboardId,
        subitemId: subitem.subitemId,
        templateId: step.templateId,
        status: 'Erreur',
        columns: subitem.columns,
      });
    }
    throw sendErr;
  }

  // Synchronisation légère sur le tableau Monday (parent + sous-élément dédié)
  try {
    const colPatch: Record<string, unknown> = {};
    if (mondayCtx.columns.ids.templateId) {
      colPatch[mondayCtx.columns.ids.templateId] = String(step.templateId);
    }
    if (Object.keys(colPatch).length > 0) {
      await updateItemColumns(boardId, itemId, colPatch);
    }
    await Promise.all([
      setSendStatus(boardId, itemId, 'Envoyé', mondayCtx.columns),
      subitem
        ? recordSubitemSendResult({
            subboardId: subitem.subboardId,
            subitemId: subitem.subitemId,
            templateId: step.templateId,
            status: 'Envoyé',
            columns: subitem.columns,
          })
        : Promise.resolve(),
    ]);
    void createItemUpdate(
      itemId,
      `📧 Parcours « ${parcours.name} » — Étape « ${step.label} » (Template #${step.templateId}) envoyée via Brevo à ${recipientEmail}`
    ).catch(() => undefined);
  } catch (err) {
    logger.warn('Synchro Monday post-envoi étape ignorée', {
      itemId,
      stepId: step.id,
      error: err instanceof Error ? err.message : 'unknown',
    });
  }

  const stepState: ContactStepState = {
    stepId: step.id,
    templateId: step.templateId,
    status: 'sent',
    sentAt: new Date().toISOString(),
    openCount: 0,
    clickCount: 0,
    messageId: sendRes.messageId || undefined,
    subitemId: subitem?.subitemId,
    subboardId: subitem?.subboardId,
  };

  return { ok: true, state: stepState };
}

let lastBoardOpenSyncMs = 0;
let lastAutoDueRunMs = 0;
let autoDueRunning = false;

/**
 * Exécute automatiquement toutes les étapes arrivées à échéance pour les contacts où "Go" est actif.
 * Ne touche JAMAIS les contacts avec Go = OFF ni les contacts Opt-out.
 */
export async function runDueProspectionSteps(): Promise<{
  checked: number;
  sent: number;
  skipped: number;
  errors: Array<{ itemId: string; error: string }>;
}> {
  if (autoDueRunning) {
    return { checked: 0, sent: 0, skipped: 0, errors: [] };
  }
  autoDueRunning = true;
  try {
    const [contacts, parcoursList, campaigns] = await Promise.all([
      loadContactsMap(),
      loadParcoursList(),
      loadCampaignsList(),
    ]);

    const nowMs = Date.now();
    let checked = 0;
    let sent = 0;
    let skipped = 0;
    const errors: Array<{ itemId: string; error: string }> = [];

    for (const contact of Object.values(contacts)) {
      if (!contact.goActive) continue;
      checked++;

      const campaign = campaigns.find((c) => c.id === contact.campaignId);
      const parcoursId = contact.parcoursId || campaign?.parcoursId;
      const parcours = parcoursList.find((p) => p.id === parcoursId && p.active);
      if (!parcours) continue;

      const plan = findNextEligibleStep(contact, parcours, nowMs);
      const patchStates: Record<string, ContactStepState> = {};

      for (const skipId of plan.skippedStepIds) {
        const s = parcours.steps.find((x) => x.id === skipId);
        patchStates[skipId] = {
          stepId: skipId,
          templateId: s?.templateId || 0,
          status: 'skipped',
          openCount: 0,
          clickCount: 0,
        };
        skipped++;
      }

      if (plan.action === 'send' && plan.step) {
        try {
          const exec = await executeStepSend({
            boardId: contact.boardId || '5107444289',
            itemId: contact.itemId,
            contact,
            parcours,
            step: plan.step,
          });
          if (exec.ok && exec.state) {
            patchStates[plan.step.id] = exec.state;
            sent++;
          } else {
            errors.push({ itemId: contact.itemId, error: exec.error || 'send_failed' });
            if (exec.error?.toLowerCase().includes('opt-out')) {
              await upsertContactMeta(contact.itemId, { goActive: false });
            }
          }
        } catch (err) {
          errors.push({
            itemId: contact.itemId,
            error: err instanceof Error ? err.message : 'unknown_error',
          });
        }
      }

      if (Object.keys(patchStates).length > 0) {
        await upsertContactMeta(contact.itemId, { stepStates: patchStates });
      }
    }

    if (sent > 0 || skipped > 0) {
      logger.info('Exécution automatique étapes prospection dues', { checked, sent, skipped, errors: errors.length });
    }
    return { checked, sent, skipped, errors };
  } finally {
    autoDueRunning = false;
  }
}

/**
 * GET /api/prospection/state
 * Retourne parcours + campagnes + états contacts (avec réconciliation live des ouvertures/clics Brevo).
 */
prospectionRouter.get('/api/prospection/state', async (req: Request, res: Response) => {
  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
  try {
    const [parcours, campaigns, contacts, insights] = await Promise.all([
      loadParcoursList(forceRefresh),
      loadCampaignsList(forceRefresh),
      loadContactsMap(forceRefresh),
      fetchBrevoInsights(forceRefresh).catch(
        (): BrevoInsightsResult => ({
          tags: [],
          templateTags: [],
          templateTagsById: {},
          lists: [],
          byEmail: {},
          byMessageId: {},
        })
      ),
    ]);

    // Réconciliation automatique par messageId avec l'API Brevo (filet de sécurité en plus du webhook temps réel)
    let dirty = false;
    for (const contact of Object.values(contacts)) {
      for (const st of Object.values(contact.stepStates || {})) {
        if (!st.messageId) continue;
        const msgTrack = insights.byMessageId?.[st.messageId];
        if (!msgTrack) continue;

        if (msgTrack.clicked && st.status !== 'clicked') {
          st.status = 'clicked';
          st.clickCount = Math.max(st.clickCount || 0, msgTrack.clickCount || 1);
          st.openCount = Math.max(st.openCount || 0, msgTrack.openCount || 1);
          if (!st.openedAt && msgTrack.firstOpenedAt) st.openedAt = msgTrack.firstOpenedAt;
          if (msgTrack.lastClickedAt) st.clickedAt = msgTrack.lastClickedAt;
          if (msgTrack.lastLink) st.lastLink = msgTrack.lastLink;
          dirty = true;
          if (st.subboardId && st.subitemId) {
            void applyBrevoTrackingEvent(st.subboardId, st.subitemId, {
              event: 'click',
              link: msgTrack.lastLink,
              tsEvent: msgTrack.lastClickedAt ? new Date(msgTrack.lastClickedAt).getTime() : undefined,
            }).catch(() => undefined);
          }
        } else if (msgTrack.opened && st.status === 'sent') {
          st.status = 'opened';
          st.openCount = Math.max(st.openCount || 0, msgTrack.openCount || 1);
          if (!st.openedAt && msgTrack.firstOpenedAt) st.openedAt = msgTrack.firstOpenedAt;
          dirty = true;
          if (st.subboardId && st.subitemId) {
            void applyBrevoTrackingEvent(st.subboardId, st.subitemId, {
              event: 'unique_opened',
              tsEvent: msgTrack.firstOpenedAt ? new Date(msgTrack.firstOpenedAt).getTime() : undefined,
            }).catch(() => undefined);
          }
        }
      }
    }

    if (dirty) {
      await withStoreLock(async () => {
        const latest = await loadContactsMap();
        for (const [id, c] of Object.entries(contacts)) {
          if (latest[id]) {
            latest[id].stepStates = { ...latest[id].stepStates, ...c.stepStates };
          }
        }
        await saveContactsMap(latest);
      });
    }

    // Filet de sécurité non-bloquant (max 1x / 60s) : réconcilie les ouvertures Brevo vers Monday
    if (Date.now() - lastBoardOpenSyncMs > 60_000 && Object.keys(insights.byEmail || {}).length > 0) {
      lastBoardOpenSyncMs = Date.now();
      void reconcileBoardOpensFromInsights('5107444289', insights.byEmail).catch(() => undefined);
    }

    // Automatisation transparente (max 1x / 10 min) : vérifie les étapes arrivées à échéance pour les contacts Go=ON
    if (Date.now() - lastAutoDueRunMs > 10 * 60_000) {
      lastAutoDueRunMs = Date.now();
      void runDueProspectionSteps().catch(() => undefined);
    }

    return res.status(200).json({
      ok: true,
      parcours,
      campaigns,
      contacts,
      insights,
    });
  } catch (err) {
    logger.error('Erreur GET /api/prospection/state', {
      error: err instanceof Error ? err.message : 'unknown',
    });
    return res.status(500).json({ ok: false, error: 'Failed to load prospection state' });
  }
});

/**
 * POST /api/prospection/parcours
 * Sauvegarde les parcours configurés depuis le Hub Communication (ajout, modification, insertion d'étape).
 */
prospectionRouter.post('/api/prospection/parcours', async (req: Request, res: Response) => {
  try {
    const incoming = req.body?.parcours;
    if (!Array.isArray(incoming)) {
      return res.status(400).json({ ok: false, error: 'parcours array required' });
    }
    const saved = await withStoreLock(() => saveParcoursList(incoming as ProspectionParcours[]));
    return res.status(200).json({ ok: true, parcours: saved });
  } catch (err) {
    logger.error('Erreur POST /api/prospection/parcours', {
      error: err instanceof Error ? err.message : 'unknown',
    });
    return res.status(500).json({ ok: false, error: 'Failed to save parcours' });
  }
});

/**
 * POST /api/prospection/campaigns
 * Sauvegarde les campagnes commerciales (ex: "Pharmacie Nord-Loire" associée à "Parcours Pharmacie").
 */
prospectionRouter.post('/api/prospection/campaigns', async (req: Request, res: Response) => {
  try {
    const incoming = req.body?.campaigns;
    if (!Array.isArray(incoming)) {
      return res.status(400).json({ ok: false, error: 'campaigns array required' });
    }
    const saved = await withStoreLock(() => saveCampaignsList(incoming as ProspectionCampaign[]));
    return res.status(200).json({ ok: true, campaigns: saved });
  } catch (err) {
    logger.error('Erreur POST /api/prospection/campaigns', {
      error: err instanceof Error ? err.message : 'unknown',
    });
    return res.status(500).json({ ok: false, error: 'Failed to save campaigns' });
  }
});

/**
 * POST /api/prospection/contacts/upsert
 * Crée ou met à jour les métadonnées campagne/parcours/téléphone/contacté d'un ou plusieurs contacts.
 */
prospectionRouter.post('/api/prospection/contacts/upsert', async (req: Request, res: Response) => {
  try {
    const list = Array.isArray(req.body?.contacts)
      ? req.body.contacts
      : req.body?.contact
        ? [req.body.contact]
        : [];
    if (list.length === 0) {
      return res.status(400).json({ ok: false, error: 'contact or contacts[] required' });
    }
    const saved = await upsertManyContactsMeta(list);
    return res.status(200).json({ ok: true, contacts: saved });
  } catch (err) {
    logger.error('Erreur POST /api/prospection/contacts/upsert', {
      error: err instanceof Error ? err.message : 'unknown',
    });
    return res.status(500).json({ ok: false, error: 'Failed to upsert contacts' });
  }
});

/**
 * POST /api/prospection/contacts/:itemId/go
 * Active/désactive la case "Go" d'un contact. Dès l'activation, envoie immédiatement la 1re étape due (J+0).
 */
prospectionRouter.post('/api/prospection/contacts/:itemId/go', async (req: Request, res: Response) => {
  const itemId = String(req.params.itemId || '').trim();
  const boardId = String(req.body?.boardId || '5107444289').trim();
  const active = Boolean(req.body?.active);

  if (!itemId) {
    return res.status(400).json({ ok: false, error: 'itemId required' });
  }

  try {
    const existingMap = await loadContactsMap();
    const prev = existingMap[itemId];
    const updated = await upsertContactMeta(itemId, {
      boardId,
      campaignId: req.body?.campaignId ?? prev?.campaignId,
      parcoursId: req.body?.parcoursId ?? prev?.parcoursId,
      company: req.body?.company ?? prev?.company,
      contactName: req.body?.contactName ?? prev?.contactName,
      email: req.body?.email ?? prev?.email,
      phone: req.body?.phone ?? prev?.phone,
      goActive: active,
      goStartedAt: active ? prev?.goStartedAt || new Date().toISOString() : prev?.goStartedAt,
    });

    if (!active) {
      return res.status(200).json({ ok: true, contact: updated, sentStep: null });
    }

    const [parcoursList, campaigns] = await Promise.all([loadParcoursList(), loadCampaignsList()]);
    const campaign = campaigns.find((c) => c.id === updated.campaignId);
    const targetParcoursId = updated.parcoursId || campaign?.parcoursId;
    const parcours = parcoursList.find((p) => p.id === targetParcoursId);

    if (!parcours) {
      return res.status(200).json({
        ok: true,
        contact: updated,
        sentStep: null,
        message: 'Go activé (aucun parcours associé).',
      });
    }

    const plan = findNextEligibleStep(updated, parcours, Date.now());
    const nextStepStates: Record<string, ContactStepState> = { ...(updated.stepStates || {}) };

    for (const skipId of plan.skippedStepIds) {
      const skippedStep = parcours.steps.find((s) => s.id === skipId);
      nextStepStates[skipId] = {
        stepId: skipId,
        templateId: skippedStep?.templateId || 0,
        status: 'skipped',
        openCount: 0,
        clickCount: 0,
      };
    }

    let sentStep: ContactStepState | null = null;
    let sendError: string | undefined;

    if (plan.action === 'send' && plan.step) {
      const exec = await executeStepSend({
        boardId,
        itemId,
        contact: updated,
        parcours,
        step: plan.step,
      });
      if (exec.ok && exec.state) {
        nextStepStates[plan.step.id] = exec.state;
        sentStep = exec.state;
      } else {
        sendError = exec.error;
        if (exec.error?.toLowerCase().includes('opt-out')) {
          await upsertContactMeta(itemId, { goActive: false });
        }
      }
    }

    const finalContact = await upsertContactMeta(itemId, {
      parcoursId: parcours.id,
      stepStates: nextStepStates,
    });

    return res.status(200).json({
      ok: !sendError,
      contact: finalContact,
      sentStep,
      nextAction: plan.action,
      nextDueAt: plan.dueAtMs ? new Date(plan.dueAtMs).toISOString() : null,
      error: sendError,
    });
  } catch (err) {
    logger.error('Erreur POST /api/prospection/contacts/:itemId/go', {
      itemId,
      error: err instanceof Error ? err.message : 'unknown',
    });
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to toggle Go',
    });
  }
});

/**
 * POST /api/prospection/contacts/:itemId/send-step
 * Envoie manuellement une étape précise d'un parcours (pratique pour tester ou rattraper une étape intercalée).
 */
prospectionRouter.post('/api/prospection/contacts/:itemId/send-step', async (req: Request, res: Response) => {
  const itemId = String(req.params.itemId || '').trim();
  const boardId = String(req.body?.boardId || '5107444289').trim();
  const stepId = String(req.body?.stepId || '').trim();
  const parcoursId = String(req.body?.parcoursId || '').trim();

  if (!itemId || !stepId) {
    return res.status(400).json({ ok: false, error: 'itemId and stepId required' });
  }

  try {
    const [contacts, parcoursList, campaigns] = await Promise.all([
      loadContactsMap(),
      loadParcoursList(),
      loadCampaignsList(),
    ]);

    const contact =
      contacts[itemId] ||
      (await upsertContactMeta(itemId, {
        boardId,
        campaignId: req.body?.campaignId,
        parcoursId: parcoursId || undefined,
        company: req.body?.company,
        contactName: req.body?.contactName,
        email: req.body?.email,
        phone: req.body?.phone,
        goActive: true,
        goStartedAt: new Date().toISOString(),
      }));

    const campaign = campaigns.find((c) => c.id === contact.campaignId);
    const resolvedParcoursId = parcoursId || contact.parcoursId || campaign?.parcoursId;
    const parcours = parcoursList.find((p) => p.id === resolvedParcoursId);
    const step = parcours?.steps.find((s) => s.id === stepId);

    if (!parcours || !step) {
      return res.status(404).json({ ok: false, error: 'Parcours ou étape introuvable.' });
    }

    const exec = await executeStepSend({
      boardId,
      itemId,
      contact,
      parcours,
      step,
    });

    if (!exec.ok || !exec.state) {
      return res.status(400).json({ ok: false, error: exec.error || "Échec d'envoi de l'étape." });
    }

    const updated = await upsertContactMeta(itemId, {
      parcoursId: parcours.id,
      goActive: true,
      goStartedAt: contact.goStartedAt || new Date().toISOString(),
      stepStates: { [step.id]: exec.state },
    });

    return res.status(200).json({ ok: true, contact: updated, sentStep: exec.state });
  } catch (err) {
    logger.error('Erreur POST /api/prospection/contacts/:itemId/send-step', {
      itemId,
      stepId,
      error: err instanceof Error ? err.message : 'unknown',
    });
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : "Erreur lors de l'envoi de l'étape",
    });
  }
});

/**
 * POST /api/prospection/run-due
 * Évalue tous les contacts avec Go = activé et envoie automatiquement toute étape dont le délai est arrivé à échéance.
 */
prospectionRouter.post('/api/prospection/run-due', async (_req: Request, res: Response) => {
  try {
    const result = await runDueProspectionSteps();
    return res.status(200).json({ ok: true, ...result });
  } catch (err) {
    logger.error('Erreur POST /api/prospection/run-due', {
      error: err instanceof Error ? err.message : 'unknown',
    });
    return res.status(500).json({ ok: false, error: 'Failed to run due steps' });
  }
});
