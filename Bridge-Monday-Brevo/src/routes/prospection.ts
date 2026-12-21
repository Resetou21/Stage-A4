import { Router, Request, Response } from 'express';
import {
  BrevoCampaignTagEventsResult,
  BrevoInsightsResult,
  fetchBrevoBlockedEntries,
  fetchBrevoCampaignEventsByTag,
  fetchBrevoInsights,
  invalidateCampaignEventsCache,
  listBrevoEmailCampaigns,
  sendTransactionalTemplateEmail,
} from '../services/brevo';
import {
  applyBrevoTrackingEvent,
  createEmailTrackingSubitem,
  createItemUpdate,
  getItemContext,
  mondayGraphQL,
  reconcileBoardOpensFromInsights,
  recordSubitemSendResult,
  setSendStatus,
  updateItemColumns,
} from '../services/monday';
import {
  CampaignRecipientState,
  ContactCampaignMeta,
  ContactGroup,
  ContactStepState,
  DYNAMIC_CLIENTS_GROUP_ID,
  DistributedLockLease,
  GroupContactEntry,
  ParcoursStep,
  ProspectionCampaign,
  ProspectionParcours,
  acquireDistributedLock,
  clearUnsubscribedEmail,
  computeCampaignStats,
  dedupeGroupMembers,
  ensureInterlocuteurPresetsSeeded,
  loadCampaignRecipients,
  loadCampaignsList,
  loadContactsMap,
  loadGroupsList,
  loadParcoursList,
  loadUnsubscribedMap,
  normalizeEmailKey,
  recordUnsubscribedEmail,
  releaseDistributedLock,
  saveCampaignRecipients,
  saveCampaignsList,
  saveContactsMap,
  saveGroupsList,
  saveParcoursList,
  stepDelayToMs,
  upsertContactMeta,
  upsertManyContactsMeta,
  withStoreLock,
} from '../services/prospectionStore';
import { logger } from '../utils/logger';

export const prospectionRouter = Router();

const BOARD_TABLEAU_COMPLET_CHANTIER = '1976599627';
const CLIENTS_BOARD_CACHE_TTL_MS = 5 * 60_000;
const activeLaunchLocks = new Set<string>();

/**
 * Fusionne le registre interne des désabonnés avec la blacklist Brevo (`/v3/contacts` + `/v3/smtp/blockedContacts`)
 * afin qu'un client déjà désinscrit ou en hard bounce ne soit JAMAIS relancé, tout en conservant la distinction
 * exacte `unsubscribed` vs `hard_bounce` pour ne jamais fausser les statistiques.
 */
async function loadMergedUnsubscribedMap(
  options: boolean | { refreshStore?: boolean; refreshBrevoBlacklist?: boolean } = false
): Promise<Record<string, any>> {
  const refreshStore = typeof options === 'boolean' ? options : Boolean(options.refreshStore);
  const refreshBrevoBlacklist =
    typeof options === 'boolean' ? options : Boolean(options.refreshBrevoBlacklist);
  const [localMap, brevoBlocked] = await Promise.all([
    loadUnsubscribedMap(refreshStore),
    fetchBrevoBlockedEntries(refreshBrevoBlacklist).catch(() => new Map()),
  ]);
  const merged: Record<string, any> = { ...localMap };
  for (const [rawEmail, entry] of brevoBlocked.entries()) {
    const key = normalizeEmailKey(rawEmail);
    if (!key) continue;
    const prev = merged[key];
    if (!prev || (prev.reason !== 'unsubscribed' && entry.reason === 'unsubscribed')) {
      merged[key] = {
        email: key,
        reason: entry.reason,
        at: entry.at || 'brevo-blacklist',
      };
    }
  }
  return merged;
}
let clientsBoardCache: { ts: number; data: GroupContactEntry[]; rawChantierCount: number } | null = null;
let clientsBoardInflight: Promise<{ contacts: GroupContactEntry[]; rawChantierCount: number }> | null = null;

function extractEmailsFromRaw(raw: string): string[] {
  if (!raw) return [];
  const matches = String(raw).match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
  return Array.from(new Set(matches.map((m) => m.trim().toLowerCase())));
}

/**
 * Lit en direct tous les clients actifs du Tableau complet chantier (1976599627 · groupe "topics"),
 * dédoublonnés par adresse e-mail, zéro import manuel nécessaire !
 */
export async function fetchTableauCompletChantierContacts(
  forceRefresh = false
): Promise<{ contacts: GroupContactEntry[]; rawChantierCount: number }> {
  if (!forceRefresh && clientsBoardCache && Date.now() - clientsBoardCache.ts < CLIENTS_BOARD_CACHE_TTL_MS) {
    return { contacts: clientsBoardCache.data, rawChantierCount: clientsBoardCache.rawChantierCount };
  }
  if (!forceRefresh && clientsBoardInflight) {
    return clientsBoardInflight;
  }

  const run = (async (): Promise<{ contacts: GroupContactEntry[]; rawChantierCount: number }> => {
    const colIds = [
      'dropdown_mkrb9ma', // Interlocuteur
      'dropdown_mkrbwbya', // Email
      'dropdown_mkrbfhrg', // Téléphone
      'color_mkrb1yqe', // Ville
      'color_mkrbk3jy', // Animateur
      'color_mm0v1k6a', // Activité
    ];

    const collected: GroupContactEntry[] = [];
    let rawChantierCount = 0;
    let cursor: string | null = null;

    do {
      const query: string = cursor
        ? `query ($cursor: String!, $colIds: [String!]) {
            next_items_page(limit: 500, cursor: $cursor) {
              cursor
              items {
                id
                name
                column_values(ids: $colIds) { id text }
              }
            }
          }`
        : `query ($boardId: [ID!]!, $colIds: [String!]) {
            boards(ids: $boardId) {
              groups(ids: ["topics"]) {
                items_page(limit: 500) {
                  cursor
                  items {
                    id
                    name
                    column_values(ids: $colIds) { id text }
                  }
                }
              }
            }
          }`;

      const vars: Record<string, unknown> = cursor
        ? { cursor, colIds }
        : { boardId: [BOARD_TABLEAU_COMPLET_CHANTIER], colIds };

      const data: {
        boards?: Array<{ groups?: Array<{ items_page?: { cursor?: string | null; items?: any[] } }> }>;
        next_items_page?: { cursor?: string | null; items?: any[] };
      } = await mondayGraphQL(query, vars);

      const page: { cursor?: string | null; items?: any[] } | undefined = cursor
        ? data.next_items_page
        : data.boards?.[0]?.groups?.[0]?.items_page;
      const items = page?.items || [];

      for (const it of items) {
        rawChantierCount++;

        const colText = (cid: string) =>
          String((it.column_values || []).find((c: any) => c.id === cid)?.text || '').trim();

        const rawEmails = colText('dropdown_mkrbwbya');
        const emails = extractEmailsFromRaw(rawEmails);
        if (emails.length === 0) continue;

        const interlocuteur = colText('dropdown_mkrb9ma');
        const phone = colText('dropdown_mkrbfhrg');
        const ville = colText('color_mkrb1yqe');
        const animateur = colText('color_mkrbk3jy');
        const activite = colText('color_mm0v1k6a');

        for (const email of emails) {
          collected.push({
            id: `${it.id}:${email}`,
            email,
            name: interlocuteur || undefined,
            company: String(it.name || '').trim() || undefined,
            phone: phone || undefined,
            ville: ville || undefined,
            animateur: animateur || undefined,
            activite: activite || undefined,
            sourceBoardId: BOARD_TABLEAU_COMPLET_CHANTIER,
            sourceItemId: String(it.id),
          });
        }
      }

      cursor = page?.cursor || null;
    } while (cursor);

    const deduped = dedupeGroupMembers(collected).sort((a, b) =>
      (a.company || a.email).localeCompare(b.company || b.email, 'fr')
    );
    clientsBoardCache = { ts: Date.now(), data: deduped, rawChantierCount };
    return { contacts: deduped, rawChantierCount };
  })().finally(() => {
    if (clientsBoardInflight === run) clientsBoardInflight = null;
  });

  if (!forceRefresh) clientsBoardInflight = run;
  return run;
}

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
  let distLease: DistributedLockLease | null = null;
  try {
    distLease = await acquireDistributedLock('autodue_global', 180_000);
    if (!distLease) {
      return { checked: 0, sent: 0, skipped: 0, errors: [] };
    }

    const [contacts, parcoursList, campaigns, unsubMap] = await Promise.all([
      loadContactsMap(true),
      loadParcoursList(true),
      loadCampaignsList(true),
      loadMergedUnsubscribedMap({ refreshStore: true, refreshBrevoBlacklist: false }),
    ]);

    const nowMs = Date.now();
    let checked = 0;
    let sent = 0;
    let skipped = 0;
    const errors: Array<{ itemId: string; error: string }> = [];

    for (const contact of Object.values(contacts)) {
      if (!contact.goActive) continue;
      checked++;

      const contactEmailKey = normalizeEmailKey(contact.email);
      if (contactEmailKey && unsubMap[contactEmailKey]) {
        await upsertContactMeta(contact.itemId, { goActive: false });
        continue;
      }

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

    // Avancement automatique des étapes suivantes (J+7, J+14...) sur les campagnes Brevo-like en cours
    const emptyTagEvents: BrevoCampaignTagEventsResult = {
      byMessageId: {},
      byEmail: {},
      sentEmails: new Set<string>(),
      sentByStep: {},
    };
    for (const camp of campaigns) {
      if (camp.status !== 'running') continue;
      const parcours = parcoursList.find((p) => p.id === camp.parcoursId && p.active);
      if (!parcours) continue;
      const recips = await loadCampaignRecipients(camp.id, true);
      const campUpdates: Record<string, CampaignRecipientState> = {};
      let campDirty = false;
      let campSentNow = 0;
      let anyRemaining = false;
      let brevoTagEventsCache: BrevoCampaignTagEventsResult | null = null;

      for (const rec of Object.values(recips)) {
        const ek = normalizeEmailKey(rec.email);
        if (!ek || !rec.goActive || rec.unsubscribed || rec.bounced || unsubMap[ek]) continue;
        const syntheticContact: ContactCampaignMeta = {
          itemId: rec.sourceItemId || ek,
          boardId: rec.sourceBoardId || 'campaign',
          campaignId: camp.id,
          parcoursId: parcours.id,
          company: rec.company,
          contactName: rec.name,
          email: ek,
          phone: rec.phone,
          goActive: rec.goActive,
          goStartedAt: rec.startedAt,
          contactedCommercial: Boolean(rec.callbackDone),
          stepStates: rec.stepStates || {},
          updatedAt: rec.updatedAt || new Date().toISOString(),
        };
        const plan = findNextEligibleStep(syntheticContact, parcours, nowMs);
        let recModified = false;
        for (const skipId of plan.skippedStepIds) {
          const s = parcours.steps.find((x) => x.id === skipId);
          rec.stepStates[skipId] = {
            stepId: skipId,
            templateId: s?.templateId || 0,
            status: 'skipped',
            openCount: 0,
            clickCount: 0,
          };
          skipped++;
          recModified = true;
        }
        if (plan.action === 'wait') {
          anyRemaining = true;
        } else if (plan.action === 'send' && plan.step && plan.step.templateId) {
          anyRemaining = true;

          // Double filet anti-doublon inter-instances sur les étapes J+7/J+21 :
          // vérifie en direct côté Brevo que cette étape précise (`step:<id>`) n'a pas déjà été envoyée !
          if (!brevoTagEventsCache) {
            brevoTagEventsCache = await fetchBrevoCampaignEventsByTag(camp.id, true).catch(() => emptyTagEvents);
          }
          const alreadySentStepOnBrevo = brevoTagEventsCache.sentByStep[plan.step.id.toLowerCase()]?.has(ek);
          if (alreadySentStepOnBrevo) {
            const evTrack = brevoTagEventsCache.byEmail[ek];
            rec.stepStates[plan.step.id] = {
              stepId: plan.step.id,
              templateId: plan.step.templateId,
              status: 'sent',
              sentAt: evTrack?.sentAt || new Date().toISOString(),
              openCount: 0,
              clickCount: 0,
              ...(evTrack?.messageId ? { messageId: evTrack.messageId } : {}),
            };
            rec.updatedAt = new Date().toISOString();
            recModified = true;
          } else {
            try {
              const firstWord = (rec.name || '').trim().split(/\s+/)[0] || '';
              const extraTags = [`step:${plan.step.id}`, `parcours:${parcours.id}`, `camp:${camp.id}`];
              if (parcours.sectorTag) extraTags.push(parcours.sectorTag);
              const sendRes = await sendTransactionalTemplateEmail({
                toEmail: ek,
                toName: rec.name || undefined,
                templateId: plan.step.templateId,
                params: {
                  PRENOM: firstWord || rec.name || 'Madame, Monsieur',
                  INTERLOCUTEUR: rec.name || 'Madame, Monsieur',
                  SITE: rec.company || '',
                  ENTREPRISE: rec.company || '',
                },
                boardId: '0',
                itemId: '0',
                extraTags,
              });
              rec.stepStates[plan.step.id] = {
                stepId: plan.step.id,
                templateId: plan.step.templateId,
                status: 'sent',
                sentAt: new Date().toISOString(),
                openCount: 0,
                clickCount: 0,
                messageId: sendRes.messageId || undefined,
              };
              rec.updatedAt = new Date().toISOString();
              sent++;
              campSentNow++;
              recModified = true;
            } catch (err) {
              errors.push({ itemId: ek, error: err instanceof Error ? err.message : 'send_failed' });
            }
          }
        }
        if (recModified) {
          campUpdates[ek] = rec;
          campDirty = true;
        }
      }

      if (campSentNow > 0) {
        invalidateCampaignEventsCache(camp.id);
      }

      if (campDirty) {
        await withStoreLock(async () => {
          const latestRecips = await loadCampaignRecipients(camp.id, true);
          const mergedFinal = { ...latestRecips, ...campUpdates };
          await saveCampaignRecipients(camp.id, mergedFinal);
          const allC = await loadCampaignsList(true);
          const idx = allC.findIndex((c) => c.id === camp.id);
          if (idx >= 0) {
            allC[idx] = {
              ...allC[idx],
              recipientCount: Object.keys(mergedFinal).length,
              stats: computeCampaignStats(mergedFinal, unsubMap),
              ...(!anyRemaining ? { status: 'completed', completedAt: new Date().toISOString() } : {}),
            };
            await saveCampaignsList(allC);
          }
        });
      }
    }

    return { checked, sent, skipped, errors };
  } finally {
    await releaseDistributedLock(distLease);
    autoDueRunning = false;
  }
}

/**
 * GET /api/prospection/state
 * Retourne parcours + campagnes + états contacts (avec réconciliation live des ouvertures/clics Brevo).
 */
prospectionRouter.get('/api/prospection/state', async (req: Request, res: Response) => {
  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
  const lightMode = req.query.light === '1' || req.query.light === 'true';
  try {
    await ensureInterlocuteurPresetsSeeded().catch(() => undefined);
    const emptyInsights: BrevoInsightsResult = {
      tags: [],
      templateTags: [],
      templateTagsById: {},
      lists: [],
      byEmail: {},
      byMessageId: {},
    };
    const [parcours, campaigns, contacts, groups, unsubscribed, insights] = await Promise.all([
      loadParcoursList(forceRefresh),
      loadCampaignsList(forceRefresh),
      lightMode ? Promise.resolve({} as Record<string, ContactCampaignMeta>) : loadContactsMap(forceRefresh),
      loadGroupsList(forceRefresh),
      loadUnsubscribedMap(forceRefresh),
      lightMode
        ? Promise.resolve(emptyInsights)
        : fetchBrevoInsights(forceRefresh).catch((): BrevoInsightsResult => emptyInsights),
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
      groups,
      unsubscribed,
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

// ============================================================================
// NOUVEAU MOTEUR BREVO-LIKE : CLIENTS LIVE (1976599627), GROUPES & CAMPAGNES
// ============================================================================

/**
 * GET /api/prospection/clients-board
 * Retourne en direct les clients actifs du Tableau complet chantier (1976599627 · Chantiers en cours),
 * dédoublonnés par e-mail, croisés avec le registre des Désabonnés.
 */
prospectionRouter.get('/api/prospection/clients-board', async (req: Request, res: Response) => {
  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
  try {
    const [{ contacts, rawChantierCount }, unsubMap] = await Promise.all([
      fetchTableauCompletChantierContacts(forceRefresh),
      loadMergedUnsubscribedMap(forceRefresh),
    ]);
    const unsubscribedCount = contacts.filter((c) => Boolean(unsubMap[normalizeEmailKey(c.email)])).length;
    return res.status(200).json({
      ok: true,
      boardId: BOARD_TABLEAU_COMPLET_CHANTIER,
      rawChantierCount,
      uniqueEmailCount: contacts.length,
      unsubscribedCount,
      contacts,
      unsubscribed: unsubMap,
    });
  } catch (err) {
    logger.error('Erreur GET /api/prospection/clients-board', {
      error: err instanceof Error ? err.message : 'unknown',
    });
    return res.status(500).json({ ok: false, error: 'Impossible de charger Tableau complet chantier' });
  }
});

/**
 * GET /api/prospection/groups
 * Liste tous les groupes de contacts (inclut le groupe dynamique Clients actifs + groupes personnalisés).
 */
prospectionRouter.get('/api/prospection/groups', async (req: Request, res: Response) => {
  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
  try {
    const [groups, unsubMap, clientsRes] = await Promise.all([
      loadGroupsList(forceRefresh),
      loadMergedUnsubscribedMap(forceRefresh),
      fetchTableauCompletChantierContacts(forceRefresh).catch(() => ({
        contacts: [] as GroupContactEntry[],
        rawChantierCount: 0,
      })),
    ]);
    const enriched = groups.map((g) => {
      if (g.id !== DYNAMIC_CLIENTS_GROUP_ID) return g;
      const extraMembers = (g.members || []).filter(
        (m) => String(m.sourceBoardId || '') !== BOARD_TABLEAU_COMPLET_CHANTIER
      );
      return {
        ...g,
        members: dedupeGroupMembers([...clientsRes.contacts, ...extraMembers]),
        updatedAt: new Date().toISOString(),
      };
    });
    return res.status(200).json({
      ok: true,
      groups: enriched,
      unsubscribed: unsubMap,
      rawChantierCount: clientsRes.rawChantierCount,
    });
  } catch (err) {
    logger.error('Erreur GET /api/prospection/groups', {
      error: err instanceof Error ? err.message : 'unknown',
    });
    return res.status(500).json({ ok: false, error: 'Failed to load groups' });
  }
});

/**
 * POST /api/prospection/groups
 * Sauvegarde les groupes de contacts personnalisés (dédoublonnage automatique par e-mail).
 */
prospectionRouter.post('/api/prospection/groups', async (req: Request, res: Response) => {
  try {
    const incoming = req.body?.groups;
    if (!Array.isArray(incoming)) {
      return res.status(400).json({ ok: false, error: 'groups array required' });
    }
    const saved = await withStoreLock(() => saveGroupsList(incoming as ContactGroup[]));
    return res.status(200).json({ ok: true, groups: saved });
  } catch (err) {
    logger.error('Erreur POST /api/prospection/groups', {
      error: err instanceof Error ? err.message : 'unknown',
    });
    return res.status(500).json({ ok: false, error: 'Failed to save groups' });
  }
});

/**
 * POST /api/prospection/unsubscribed/clear
 * Permet de ré-autoriser un contact si désabonnement accidentel (avec traçabilité).
 */
prospectionRouter.post('/api/prospection/unsubscribed/clear', async (req: Request, res: Response) => {
  const email = normalizeEmailKey(req.body?.email);
  if (!email) return res.status(400).json({ ok: false, error: 'email required' });
  try {
    const unsubscribed = await clearUnsubscribedEmail(email);
    return res.status(200).json({ ok: true, unsubscribed });
  } catch (err) {
    return res.status(500).json({ ok: false, error: 'Failed to clear unsubscribed email' });
  }
});

/**
 * Résout le parcours d'une campagne — ou génère un pseudo-parcours 1 étape lorsqu'il s'agit
 * d'un « Envoi unique (1 seul e-mail) » basé directement sur `directTemplateId` (zéro parcours à créer).
 */
function resolveCampaignParcours(
  campaign: ProspectionCampaign,
  parcoursList: ProspectionParcours[]
): ProspectionParcours | null {
  if (typeof campaign.directTemplateId === 'number' && campaign.directTemplateId > 0) {
    return {
      id: '__direct__',
      name: `E-mail unique (Template #${campaign.directTemplateId})`,
      sectorTag: '',
      description: 'Envoi ponctuel 1 seul e-mail sans parcours',
      active: true,
      updatedAt: campaign.updatedAt || campaign.createdAt || new Date().toISOString(),
      steps: [
        {
          id: 'st_direct_1',
          label: 'E-mail unique',
          templateId: campaign.directTemplateId,
          delayValue: 0,
          delayUnit: 'days',
          condition: 'always',
          active: true,
          retroactive: false,
        },
      ],
    };
  }
  return parcoursList.find((p) => p.id === campaign.parcoursId) || null;
}

/**
 * Helper interne : résout et déduplique tous les destinataires potentiels d'une campagne
 * (groupes sélectionnés dont Clients actifs live + contacts manuels).
 */
async function resolveCampaignAudience(
  campaign: ProspectionCampaign,
  options:
    | boolean
    | { refreshStore?: boolean; refreshBrevoBlacklist?: boolean; refreshMondayBoard?: boolean } = false
): Promise<{
  audience: Array<GroupContactEntry & { sourceGroupId?: string; sourceGroupName?: string }>;
  unsubMap: Record<string, any>;
}> {
  const refreshStore = typeof options === 'boolean' ? options : Boolean(options.refreshStore);
  const refreshBrevoBlacklist =
    typeof options === 'boolean' ? options : Boolean(options.refreshBrevoBlacklist);
  const refreshMondayBoard = typeof options === 'boolean' ? options : Boolean(options.refreshMondayBoard);

  const [groups, unsubMap] = await Promise.all([
    loadGroupsList(refreshStore),
    loadMergedUnsubscribedMap({ refreshStore, refreshBrevoBlacklist }),
  ]);
  const selectedIds = new Set(campaign.groupIds || []);
  const combined: Array<GroupContactEntry & { sourceGroupId?: string; sourceGroupName?: string }> = [];

  if (selectedIds.has(DYNAMIC_CLIENTS_GROUP_ID)) {
    const dynGrp = groups.find((g) => g.id === DYNAMIC_CLIENTS_GROUP_ID);
    const dynName = dynGrp?.name || 'Clients actifs (Tableau complet chantier)';
    const clientsRes = await fetchTableauCompletChantierContacts(refreshMondayBoard);
    const extraMembers = (dynGrp?.members || []).filter(
      (m) => String(m.sourceBoardId || '') !== BOARD_TABLEAU_COMPLET_CHANTIER
    );
    combined.push(
      ...[...clientsRes.contacts, ...extraMembers].map((c) => ({
        ...c,
        sourceGroupId: DYNAMIC_CLIENTS_GROUP_ID,
        sourceGroupName: dynName,
      }))
    );
  }
  for (const g of groups) {
    if (g.id === DYNAMIC_CLIENTS_GROUP_ID) continue;
    if (selectedIds.has(g.id)) {
      combined.push(
        ...(g.members || []).map((c) => ({
          ...c,
          sourceGroupId: g.id,
          sourceGroupName: g.name,
        }))
      );
    }
  }
  if (Array.isArray(campaign.manualContacts)) {
    combined.push(
      ...campaign.manualContacts.map((c) => ({
        ...c,
        sourceGroupId: 'manual',
        sourceGroupName: 'Contacts manuels',
      }))
    );
  }

  return {
    audience: dedupeGroupMembers(combined) as Array<
      GroupContactEntry & { sourceGroupId?: string; sourceGroupName?: string }
    >,
    unsubMap,
  };
}

/**
 * GET /api/prospection/campaigns/:campaignId/results
 * Retourne les résultats détaillés d'une campagne (façon Brevo : Envoyés, Reçus, Ouverts, Cliqués, Désabonnés, Bounces)
 * avec réconciliation complète par tag `camp:<id>` (jusqu'à 10 000 événements), par messageId ET par e-mail,
 * plus auto-rattrapage des destinataires envoyés sur Brevo qui auraient manqué le stockage local.
 */
prospectionRouter.get('/api/prospection/campaigns/:campaignId/results', async (req: Request, res: Response) => {
  const campaignId = String(req.params.campaignId || '').trim();
  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
  const fastMode = !forceRefresh && (req.query.fast === '1' || req.query.fast === 'true');
  try {
    const emptyTagEvents: BrevoCampaignTagEventsResult = {
      byMessageId: {},
      byEmail: {},
      sentEmails: new Set<string>(),
      sentByStep: {},
    };

    // En mode rapide (?fast=1), on lit uniquement le stockage local (0 appel Brevo, 0 appel GraphQL Monday, 0 écriture)
    // pour un affichage instantané (< 300 ms), suivi d'une synchro live Brevo silencieuse côté client.
    const [campaigns, parcoursList, unsubMap, taggedEvents, recipients, groupsAll] = await Promise.all([
      loadCampaignsList(forceRefresh),
      loadParcoursList(forceRefresh),
      fastMode ? loadUnsubscribedMap(false) : loadMergedUnsubscribedMap(forceRefresh),
      fastMode
        ? Promise.resolve(emptyTagEvents)
        : fetchBrevoCampaignEventsByTag(campaignId, forceRefresh).catch(() => emptyTagEvents),
      loadCampaignRecipients(campaignId, forceRefresh),
      loadGroupsList(false).catch(() => [] as ContactGroup[]),
    ]);

    const mergedByMessageId = taggedEvents.byMessageId || {};
    const taggedByEmail = taggedEvents.byEmail || {};

    let campaign = campaigns.find((c) => c.id === campaignId);
    if (!campaign && !forceRefresh) {
      const freshCamps = await loadCampaignsList(true);
      campaign = freshCamps.find((c) => c.id === campaignId);
    }
    if (!campaign) {
      return res.status(404).json({ ok: false, error: 'Campagne introuvable.' });
    }

    let parcours = resolveCampaignParcours(campaign, parcoursList);
    if (!parcours && !forceRefresh) {
      const freshParcours = await loadParcoursList(true);
      parcours = resolveCampaignParcours(campaign, freshParcours);
    }
    const activeSteps = (parcours?.steps || []).filter((s) => s.active && s.templateId);
    const firstActiveStep = activeSteps[0];

    const recipientValues = Object.values(recipients);
    const hasStoredRecipients = recipientValues.length > 0;
    const canSkipBoardAudienceFetch =
      (fastMode && hasStoredRecipients) ||
      (campaign.status === 'completed' && hasStoredRecipients && !forceRefresh);

    const audience: Array<GroupContactEntry & { sourceGroupId?: string; sourceGroupName?: string }> =
      canSkipBoardAudienceFetch
        ? recipientValues.map((r) => ({
            id: r.email,
            email: r.email,
            name: r.name,
            company: r.company,
            phone: r.phone,
            ville: r.ville,
            animateur: r.animateur,
            sourceBoardId: r.sourceBoardId,
            sourceItemId: r.sourceItemId,
            sourceGroupId: r.sourceGroupId,
            sourceGroupName: r.sourceGroupName,
          }))
        : (
            await resolveCampaignAudience(campaign, false).catch(() => ({
              audience: [] as Array<GroupContactEntry & { sourceGroupId?: string; sourceGroupName?: string }>,
              unsubMap,
            }))
          ).audience;
    let dirty = false;

    // 1. Auto-rattrapage depuis Brevo : si un membre de l'audience a bien été envoyé sur Brevo (`camp:<id>`)
    // mais n'était pas encore enregistré en stockage local (ex: bascule multi-instances), on reconstitue sa fiche !
    if (!fastMode && firstActiveStep && taggedEvents.sentEmails.size > 0) {
      for (const member of audience) {
        const ek = normalizeEmailKey(member.email);
        if (!ek || !taggedEvents.sentEmails.has(ek)) continue;
        const emailTrack = taggedByEmail[ek];
        const existing = recipients[ek];
        if (!existing || !existing.stepStates?.[firstActiveStep.id]?.sentAt) {
          const sentAt = emailTrack?.sentAt || campaign.launchedAt || new Date().toISOString();
          recipients[ek] = {
            ...(existing || {}),
            email: ek,
            name: member.name || existing?.name,
            company: member.company || existing?.company,
            phone: member.phone || existing?.phone,
            ville: member.ville || existing?.ville,
            animateur: member.animateur || existing?.animateur,
            sourceBoardId: member.sourceBoardId || existing?.sourceBoardId,
            sourceItemId: member.sourceItemId || existing?.sourceItemId,
            sourceGroupId: member.sourceGroupId || existing?.sourceGroupId,
            sourceGroupName: member.sourceGroupName || existing?.sourceGroupName,
            goActive: existing?.goActive ?? activeSteps.length > 1,
            startedAt: existing?.startedAt || sentAt,
            stepStates: {
              ...(existing?.stepStates || {}),
              [firstActiveStep.id]: {
                stepId: firstActiveStep.id,
                templateId: firstActiveStep.templateId!,
                status: emailTrack?.clicked ? 'clicked' : emailTrack?.opened ? 'opened' : 'sent',
                sentAt,
                openCount: emailTrack?.openCount || 0,
                clickCount: emailTrack?.clickCount || 0,
                ...(emailTrack?.firstOpenedAt ? { openedAt: emailTrack.firstOpenedAt } : {}),
                ...(emailTrack?.lastClickedAt ? { clickedAt: emailTrack.lastClickedAt } : {}),
                ...(emailTrack?.lastLink ? { lastLink: emailTrack.lastLink } : {}),
                ...(emailTrack?.messageId ? { messageId: emailTrack.messageId } : {}),
              },
            },
            updatedAt: new Date().toISOString(),
          };
          dirty = true;
        }
      }
    }

    // 2. Réconciliation live par messageId ET par e-mail (capture aussi les ouvertures/clics sur d'éventuels messageIds multiples)
    if (!fastMode) {
      for (const rec of Object.values(recipients)) {
        const ek = normalizeEmailKey(rec.email);
        if (unsubMap[ek]?.reason === 'unsubscribed' && !rec.unsubscribed) {
          rec.unsubscribed = true;
          rec.goActive = false;
          dirty = true;
        }

        const stepList = Object.values(rec.stepStates || {});
        const emailTrack = taggedByEmail[ek];

        for (const st of stepList) {
          const track = (st.messageId ? mergedByMessageId[st.messageId] : undefined) || emailTrack;
          if (!track) continue;

          if (track.delivered && !rec.delivered) {
            rec.delivered = true;
            if (rec.softBounced && !rec.hardBounced) {
              rec.softBounced = false;
              rec.bounced = false;
            }
            dirty = true;
          }
          if (track.clicked) {
            const nextClicks = Math.max(st.clickCount || 0, track.clickCount || 1);
            const nextOpens = Math.max(st.openCount || 0, track.openCount || 1);
            if (!rec.clicked || st.status !== 'clicked' || nextClicks !== (st.clickCount || 0)) {
              rec.delivered = true;
              rec.opened = true;
              rec.clicked = true;
              st.status = 'clicked';
              st.clickCount = nextClicks;
              st.openCount = nextOpens;
              if (track.lastClickedAt) st.clickedAt = track.lastClickedAt;
              if (track.firstOpenedAt && !st.openedAt) st.openedAt = track.firstOpenedAt;
              if (track.lastLink) st.lastLink = track.lastLink;
              dirty = true;
            }
          } else if (track.opened) {
            const nextOpens = Math.max(st.openCount || 0, track.openCount || 1);
            if (!rec.opened || st.status === 'sent' || nextOpens !== (st.openCount || 0)) {
              rec.delivered = true;
              rec.opened = true;
              if (st.status !== 'clicked') st.status = 'opened';
              st.openCount = nextOpens;
              if (track.firstOpenedAt && !st.openedAt) st.openedAt = track.firstOpenedAt;
              dirty = true;
            }
          }
          if (track.unsubscribed && !rec.unsubscribed) {
            rec.unsubscribed = true;
            if (track.spamComplaint) rec.spamComplaint = true;
            rec.goActive = false;
            dirty = true;
            void recordUnsubscribedEmail(ek, 'unsubscribed', campaignId);
          }
          if (track.appleMppOpen && !rec.appleMppOpened) {
            rec.appleMppOpened = true;
            dirty = true;
          }
          if (track.softBounce && !rec.delivered && !rec.softBounced) {
            rec.bounced = true;
            rec.softBounced = true;
            dirty = true;
          }
          if ((track.hardBounce || (track.bounced && !track.softBounce)) && !rec.hardBounced) {
            rec.bounced = true;
            rec.hardBounced = true;
            rec.goActive = false;
            dirty = true;
            void recordUnsubscribedEmail(ek, 'hard_bounce', campaignId);
          }
        }
      }
    }

    // Calcul exact des destinataires réellement éligibles restants et des pré-exclus avant envoi
    // (un contact déjà envoyé sur cette campagne qui fait ensuite un hard bounce n'est PAS un "pré-exclu avant envoi")
    let excludedUnsubscribedCount = 0;
    let eligibleRemaining = 0;
    for (const member of audience) {
      const ek = normalizeEmailKey(member.email);
      const existing = recipients[ek];
      const wasSent = Boolean(
        (firstActiveStep && existing?.stepStates?.[firstActiveStep.id]?.sentAt) ||
        taggedEvents.sentEmails.has(ek)
      );
      if (wasSent) {
        continue;
      }
      if (unsubMap[ek] || existing?.unsubscribed || existing?.hardBounced) {
        excludedUnsubscribedCount++;
        continue;
      }
      eligibleRemaining++;
    }

    const stats = computeCampaignStats(recipients, unsubMap);
    const shouldMarkCompleted =
      !fastMode &&
      activeSteps.length === 1 &&
      eligibleRemaining === 0 &&
      stats.sent > 0 &&
      campaign.status !== 'completed';

    if (!fastMode && (dirty || shouldMarkCompleted)) {
      await withStoreLock(async () => {
        const latestRecips = forceRefresh ? recipients : await loadCampaignRecipients(campaignId, true);
        const mergedSave = latestRecips === recipients ? recipients : { ...latestRecips, ...recipients };
        const allC = await loadCampaignsList(false);
        const idx = allC.findIndex((c) => c.id === campaignId);
        const writes: Promise<unknown>[] = [saveCampaignRecipients(campaignId, mergedSave)];
        if (idx >= 0) {
          allC[idx] = {
            ...allC[idx],
            recipientCount: Object.keys(mergedSave).length,
            stats,
            ...(shouldMarkCompleted
              ? { status: 'completed', completedAt: allC[idx].completedAt || new Date().toISOString() }
              : {}),
          };
          writes.push(saveCampaignsList(allC));
        }
        await Promise.all(writes);
      });
    }

    const grpNameById = new Map(groupsAll.map((g) => [g.id, g.name]));
    const defaultGroupName =
      (campaign.groupIds || []).map((gid) => grpNameById.get(gid) || gid).join(' + ') || 'Contacts manuels';

    // Répartition par groupe (miroir Brevo : Répartition des ouvertures / clics par liste)
    const byGroupMap = new Map<
      string,
      {
        name: string;
        sent: number;
        delivered: number;
        opened: number;
        totalOpens: number;
        clicked: number;
        totalClicks: number;
      }
    >();
    for (const r of Object.values(recipients)) {
      const gName = r.sourceGroupName || defaultGroupName;
      const cur = byGroupMap.get(gName) || {
        name: gName,
        sent: 0,
        delivered: 0,
        opened: 0,
        totalOpens: 0,
        clicked: 0,
        totalClicks: 0,
      };
      const states = Object.values(r.stepStates || {});
      const hasSent = states.some((s) => s.status === 'sent' || s.status === 'opened' || s.status === 'clicked');
      if (hasSent) cur.sent++;
      if (hasSent && (r.delivered || r.opened || r.clicked || !r.bounced)) cur.delivered++;
      if (r.opened || r.clicked) {
        cur.opened++;
        cur.totalOpens += Math.max(1, states.reduce((acc, s) => acc + (s.openCount || 0), 0));
      }
      if (r.clicked) {
        cur.clicked++;
        cur.totalClicks += Math.max(1, states.reduce((acc, s) => acc + (s.clickCount || 0), 0));
      }
      byGroupMap.set(gName, cur);
    }

    const effectiveCampaign = shouldMarkCompleted
      ? { ...campaign, status: 'completed' as const, stats, recipientCount: Object.keys(recipients).length }
      : { ...campaign, stats, recipientCount: Object.keys(recipients).length };

    return res.status(200).json({
      ok: true,
      campaign: effectiveCampaign,
      parcours,
      stats,
      byGroup: Array.from(byGroupMap.values()),
      audienceTotal: audience.length,
      eligibleRemaining,
      excludedUnsubscribedCount,
      recipients: Object.values(recipients).sort((a, b) =>
        (b.updatedAt || b.startedAt || '').localeCompare(a.updatedAt || a.startedAt || '')
      ),
    });
  } catch (err) {
    logger.error('Erreur GET /api/prospection/campaigns/:id/results', {
      campaignId,
      error: err instanceof Error ? err.message : 'unknown',
    });
    return res.status(500).json({ ok: false, error: 'Failed to load campaign results' });
  }
});

/**
 * POST /api/prospection/campaigns/:campaignId/launch
 * Lance une campagne (ou un lot partiel ex: 40/130, ou un test sur 1 e-mail via testEmail).
 * Déduplique automatiquement, exclut les Désabonnés et les contacts déjà envoyés sur cette campagne.
 */
prospectionRouter.post('/api/prospection/campaigns/:campaignId/launch', async (req: Request, res: Response) => {
  const campaignId = String(req.params.campaignId || '').trim();
  const testEmail = normalizeEmailKey(req.body?.testEmail);
  const batchLimitRaw = Number(req.body?.batchLimit);
  const batchLimit = Number.isFinite(batchLimitRaw) && batchLimitRaw > 0 ? Math.floor(batchLimitRaw) : 0;
  const selectedEmailsFilter = Array.isArray(req.body?.selectedEmails)
    ? new Set((req.body.selectedEmails as string[]).map((e) => normalizeEmailKey(e)).filter(Boolean))
    : null;

  try {
    const [campaigns, parcoursList] = await Promise.all([loadCampaignsList(true), loadParcoursList(true)]);
    const campIdx = campaigns.findIndex((c) => c.id === campaignId);
    if (campIdx < 0) {
      return res.status(404).json({ ok: false, error: 'Campagne introuvable.' });
    }
    const campaign = campaigns[campIdx];
    const parcours = resolveCampaignParcours(campaign, parcoursList);
    if (!parcours) {
      return res.status(400).json({ ok: false, error: 'Aucun parcours ni template Brevo valide associé à cette campagne.' });
    }
    const activeSteps = (parcours.steps || []).filter((s) => s.active && s.templateId);
    if (activeSteps.length === 0) {
      return res.status(400).json({
        ok: false,
        error: `Le parcours « ${parcours.name} » n'a aucun template Brevo rattaché.`,
      });
    }
    const firstStep = activeSteps[0];

    // Mode TEST 1 e-mail (sans modifier les stats ni polluer le tag `camp:<id>` de la vraie campagne)
    if (testEmail) {
      if (!testEmail.includes('@')) {
        return res.status(400).json({ ok: false, error: 'Adresse e-mail de test invalide.' });
      }
      const extraTags = [`test:true`, `camp-test:${campaign.id}`, `parcours:${parcours.id}`, `step:${firstStep.id}`];
      if (parcours.sectorTag) extraTags.push(parcours.sectorTag);
      const sendRes = await sendTransactionalTemplateEmail({
        toEmail: testEmail,
        toName: String(req.body?.testName || 'Test Groupe Facility'),
        templateId: firstStep.templateId!,
        params: {
          PRENOM: String(req.body?.testName || 'Test'),
          INTERLOCUTEUR: String(req.body?.testName || 'Test Groupe Facility'),
          SITE: 'Site de démonstration',
          ENTREPRISE: 'Groupe Facility (TEST)',
        },
        boardId: '0',
        itemId: '0',
        extraTags,
      });
      return res.status(200).json({
        ok: true,
        testMode: true,
        toEmail: testEmail,
        templateId: firstStep.templateId,
        messageId: sendRes.messageId,
      });
    }

    // Verrou anti double-clic / lancement concurrent sur la même campagne (local + distribué inter-instances)
    if (activeLaunchLocks.has(campaignId)) {
      return res.status(409).json({
        ok: false,
        error: 'Un envoi est déjà en cours sur cette campagne. Patientez quelques secondes.',
      });
    }
    activeLaunchLocks.add(campaignId);
    let distLease: DistributedLockLease | null = null;

    try {
      distLease = await acquireDistributedLock(`launch_${campaignId}`, 90_000);
      if (!distLease) {
        return res.status(409).json({
          ok: false,
          error: 'Un envoi est déjà en cours sur cette campagne. Patientez quelques secondes.',
        });
      }

      // Mode LANCEMENT RÉEL : lecture fraîche du stockage (groupes + désabonnés + destinataires)
      // + croisement direct avec Brevo (`sentEmails`) pour garantir mathématiquement ZÉRO doublon inter-instances !
      const emptyTagEvents: BrevoCampaignTagEventsResult = {
        byMessageId: {},
        byEmail: {},
        sentEmails: new Set<string>(),
        sentByStep: {},
      };
      const [{ audience, unsubMap }, recipients, brevoTagEvents] = await Promise.all([
        resolveCampaignAudience(campaign, {
          refreshStore: true,
          refreshBrevoBlacklist: false,
          refreshMondayBoard: false,
        }),
        loadCampaignRecipients(campaignId, true),
        fetchBrevoCampaignEventsByTag(campaignId, true).catch(() => emptyTagEvents),
      ]);

      // Ajoute aussi d'éventuels contacts passés directement dans le body
      const extraContacts = Array.isArray(req.body?.extraContacts)
        ? (dedupeGroupMembers(req.body.extraContacts as GroupContactEntry[]) as Array<
            GroupContactEntry & { sourceGroupId?: string; sourceGroupName?: string }
          >)
        : [];
      const mergedAudience = dedupeGroupMembers([...audience, ...extraContacts]) as Array<
        GroupContactEntry & { sourceGroupId?: string; sourceGroupName?: string }
      >;

      const skippedUnsubscribed: string[] = [];
      const skippedAlreadySent: string[] = [];
      const toSend: Array<GroupContactEntry & { sourceGroupId?: string; sourceGroupName?: string }> = [];
      const batchUpdates: Record<string, CampaignRecipientState> = {};

      for (const member of mergedAudience) {
        const ek = normalizeEmailKey(member.email);
        if (selectedEmailsFilter && !selectedEmailsFilter.has(ek)) continue;

        if (unsubMap[ek]) {
          skippedUnsubscribed.push(ek);
          // Garde trace dans la campagne qu'il est désabonné
          if (!recipients[ek]) {
            const unsubRec: CampaignRecipientState = {
              email: ek,
              name: member.name,
              company: member.company,
              phone: member.phone,
              ville: member.ville,
              animateur: member.animateur,
              sourceBoardId: member.sourceBoardId,
              sourceItemId: member.sourceItemId,
              sourceGroupId: member.sourceGroupId,
              sourceGroupName: member.sourceGroupName,
              goActive: false,
              stepStates: {},
              unsubscribed: unsubMap[ek].reason !== 'hard_bounce',
              bounced: unsubMap[ek].reason === 'hard_bounce',
              hardBounced: unsubMap[ek].reason === 'hard_bounce',
              updatedAt: new Date().toISOString(),
            };
            recipients[ek] = unsubRec;
            batchUpdates[ek] = unsubRec;
          }
          continue;
        }

        const existing = recipients[ek];
        if (existing?.stepStates?.[firstStep.id]?.sentAt) {
          skippedAlreadySent.push(ek);
          continue;
        }

        // Double filet anti-doublon inter-instances : déjà envoyé sur Brevo pour cette campagne !
        if (brevoTagEvents.sentEmails.has(ek)) {
          skippedAlreadySent.push(ek);
          const evTrack = brevoTagEvents.byEmail[ek];
          const backfilled: CampaignRecipientState = {
            ...(existing || {}),
            email: ek,
            name: member.name || existing?.name,
            company: member.company || existing?.company,
            phone: member.phone || existing?.phone,
            ville: member.ville || existing?.ville,
            animateur: member.animateur || existing?.animateur,
            sourceBoardId: member.sourceBoardId || existing?.sourceBoardId,
            sourceItemId: member.sourceItemId || existing?.sourceItemId,
            sourceGroupId: member.sourceGroupId || existing?.sourceGroupId,
            sourceGroupName: member.sourceGroupName || existing?.sourceGroupName,
            goActive: activeSteps.length > 1,
            startedAt: existing?.startedAt || evTrack?.sentAt || new Date().toISOString(),
            delivered: Boolean(evTrack?.delivered || existing?.delivered),
            opened: Boolean(evTrack?.opened || existing?.opened),
            clicked: Boolean(evTrack?.clicked || existing?.clicked),
            stepStates: {
              ...(existing?.stepStates || {}),
              [firstStep.id]: {
                stepId: firstStep.id,
                templateId: firstStep.templateId!,
                status: evTrack?.clicked ? 'clicked' : evTrack?.opened ? 'opened' : 'sent',
                sentAt: evTrack?.sentAt || new Date().toISOString(),
                openCount: evTrack?.openCount || 0,
                clickCount: evTrack?.clickCount || 0,
                ...(evTrack?.messageId ? { messageId: evTrack.messageId } : {}),
              },
            },
            updatedAt: new Date().toISOString(),
          };
          recipients[ek] = backfilled;
          batchUpdates[ek] = backfilled;
          continue;
        }

        toSend.push(member);
      }

      const batch = batchLimit > 0 ? toSend.slice(0, batchLimit) : toSend;
      const nowIso = new Date().toISOString();
      let sentCount = 0;
      const errors: Array<{ email: string; error: string }> = [];

      // Envoi fluide par paquets parallèles de 8 (50 mails en ~2,5 s, 1 seule sauvegarde atomique à la fin de la tranche)
      const CONCURRENCY = 8;
      for (let i = 0; i < batch.length; i += CONCURRENCY) {
        const slice = batch.slice(i, i + CONCURRENCY);
        await Promise.all(
          slice.map(async (member) => {
            const ek = normalizeEmailKey(member.email);
            const firstWord = (member.name || '').trim().split(/\s+/)[0] || '';
            const extraTags = [`camp:${campaign.id}`, `parcours:${parcours.id}`, `step:${firstStep.id}`];
            if (parcours.sectorTag) extraTags.push(parcours.sectorTag);

            try {
              const sendRes = await sendTransactionalTemplateEmail({
                toEmail: ek,
                toName: member.name || undefined,
                templateId: firstStep.templateId!,
                params: {
                  PRENOM: firstWord || member.name || 'Madame, Monsieur',
                  INTERLOCUTEUR: member.name || 'Madame, Monsieur',
                  SITE: member.company || '',
                  ENTREPRISE: member.company || '',
                },
                boardId: '0',
                itemId: '0',
                extraTags,
              });
              const prev = recipients[ek];
              const nextRec: CampaignRecipientState = {
                ...(prev || {}),
                email: ek,
                name: member.name || prev?.name,
                company: member.company || prev?.company,
                phone: member.phone || prev?.phone,
                ville: member.ville || prev?.ville,
                animateur: member.animateur || prev?.animateur,
                sourceBoardId: member.sourceBoardId || prev?.sourceBoardId,
                sourceItemId: member.sourceItemId || prev?.sourceItemId,
                sourceGroupId: member.sourceGroupId || prev?.sourceGroupId,
                sourceGroupName: member.sourceGroupName || prev?.sourceGroupName,
                goActive: activeSteps.length > 1,
                startedAt: prev?.startedAt || nowIso,
                stepStates: {
                  ...(prev?.stepStates || {}),
                  [firstStep.id]: {
                    stepId: firstStep.id,
                    templateId: firstStep.templateId!,
                    status: 'sent',
                    sentAt: new Date().toISOString(),
                    openCount: 0,
                    clickCount: 0,
                    messageId: sendRes.messageId || undefined,
                  },
                },
                updatedAt: new Date().toISOString(),
              };
              recipients[ek] = nextRec;
              batchUpdates[ek] = nextRec;
              sentCount++;
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Erreur envoi Brevo';
              errors.push({ email: ek, error: msg });
              const prev = recipients[ek];
              const errRec: CampaignRecipientState = {
                ...(prev || {}),
                email: ek,
                name: member.name || prev?.name,
                company: member.company || prev?.company,
                phone: member.phone || prev?.phone,
                sourceGroupId: member.sourceGroupId || prev?.sourceGroupId,
                sourceGroupName: member.sourceGroupName || prev?.sourceGroupName,
                goActive: false,
                startedAt: prev?.startedAt || nowIso,
                stepStates: {
                  ...(prev?.stepStates || {}),
                  [firstStep.id]: {
                    stepId: firstStep.id,
                    templateId: firstStep.templateId!,
                    status: 'error',
                    openCount: 0,
                    clickCount: 0,
                    error: msg,
                  },
                },
                bounced: true,
                softBounced: true,
                updatedAt: new Date().toISOString(),
              };
              recipients[ek] = errRec;
              batchUpdates[ek] = errRec;
            }
          })
        );

        if (i + CONCURRENCY < batch.length) {
          await new Promise((r) => setTimeout(r, 50));
        }
      }

      if (sentCount > 0) {
        invalidateCampaignEventsCache(campaignId);
      }

      const remainingUnsent = Math.max(0, toSend.length - batch.length);
      const isSingleStepAllSent = activeSteps.length === 1 && remainingUnsent <= 0;

      let finalStats = computeCampaignStats(recipients, unsubMap);
      await withStoreLock(async () => {
        const freshRecips = await loadCampaignRecipients(campaignId, true);
        const mergedFinal = { ...freshRecips, ...batchUpdates };
        finalStats = computeCampaignStats(mergedFinal, unsubMap);
        await saveCampaignRecipients(campaignId, mergedFinal);
        const allC = await loadCampaignsList(true);
        const idx = allC.findIndex((c) => c.id === campaignId);
        if (idx >= 0) {
          allC[idx] = {
            ...allC[idx],
            status: isSingleStepAllSent ? 'completed' : 'running',
            launchedAt: allC[idx].launchedAt || nowIso,
            ...(isSingleStepAllSent ? { completedAt: nowIso } : {}),
            recipientCount: Object.keys(mergedFinal).length,
            stats: finalStats,
          };
          await saveCampaignsList(allC);
        }
      });

      const responsePayload = {
        ok: true,
        campaignId,
        sentCount,
        remainingInAudience: remainingUnsent,
        skippedUnsubscribed: skippedUnsubscribed.length,
        skippedAlreadySent: skippedAlreadySent.length,
        errors,
        stats: finalStats,
      };

      // Libère le verrou distribué AVANT d'écrire la réponse HTTP 200 pour que la tranche suivante (CHUNK_SIZE=50)
      // puisse acquérir le verrou immédiatement sans jamais subir de faux 409 !
      const leaseToRelease = distLease;
      distLease = null;
      await releaseDistributedLock(leaseToRelease);
      activeLaunchLocks.delete(campaignId);

      return res.status(200).json(responsePayload);
    } finally {
      if (distLease) {
        await releaseDistributedLock(distLease);
      }
      activeLaunchLocks.delete(campaignId);
    }
  } catch (err) {
    logger.error('Erreur POST /api/prospection/campaigns/:id/launch', {
      campaignId,
      error: err instanceof Error ? err.message : 'unknown',
    });
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Impossible de lancer la campagne.',
    });
  }
});

/**
 * POST /api/prospection/campaigns/:campaignId/recipients/callback
 * Enregistre la date de rappel ("Quand je rappelle") et la note commerciale (suivi François).
 */
prospectionRouter.post('/api/prospection/campaigns/:campaignId/recipients/callback', async (req: Request, res: Response) => {
  const campaignId = String(req.params.campaignId || '').trim();
  const email = normalizeEmailKey(req.body?.email);
  if (!campaignId || !email) {
    return res.status(400).json({ ok: false, error: 'campaignId and email required' });
  }
  try {
    const updated = await withStoreLock(async () => {
      const recips = await loadCampaignRecipients(campaignId, false);
      const cur = recips[email];
      if (!cur) return null;
      cur.callbackDate = req.body?.callbackDate !== undefined ? String(req.body.callbackDate || '') : cur.callbackDate;
      cur.callbackDone = req.body?.callbackDone !== undefined ? Boolean(req.body.callbackDone) : cur.callbackDone;
      cur.callbackNote = req.body?.callbackNote !== undefined ? String(req.body.callbackNote || '') : cur.callbackNote;
      cur.updatedAt = new Date().toISOString();
      recips[email] = cur;
      await saveCampaignRecipients(campaignId, recips);
      return cur;
    });
    if (!updated) return res.status(404).json({ ok: false, error: 'Destinataire introuvable dans cette campagne.' });
    return res.status(200).json({ ok: true, recipient: updated });
  } catch (err) {
    return res.status(500).json({ ok: false, error: 'Failed to save callback' });
  }
});

/**
 * POST /api/prospection/campaigns/:campaignId/status
 * Permet de basculer le statut d'une campagne ('draft' | 'running' | 'completed').
 */
prospectionRouter.post('/api/prospection/campaigns/:campaignId/status', async (req: Request, res: Response) => {
  const campaignId = String(req.params.campaignId || '').trim();
  const status = req.body?.status;
  if (!['draft', 'running', 'completed'].includes(status)) {
    return res.status(400).json({ ok: false, error: 'Invalid status' });
  }
  try {
    const updated = await withStoreLock(async () => {
      const allC = await loadCampaignsList(true);
      const idx = allC.findIndex((c) => c.id === campaignId);
      if (idx < 0) return null;
      allC[idx] = {
        ...allC[idx],
        status,
        ...(status === 'completed' ? { completedAt: new Date().toISOString() } : {}),
      };
      await saveCampaignsList(allC);
      return allC[idx];
    });
    if (!updated) return res.status(404).json({ ok: false, error: 'Campagne introuvable.' });
    return res.status(200).json({ ok: true, campaign: updated });
  } catch (err) {
    return res.status(500).json({ ok: false, error: 'Failed to update campaign status' });
  }
});

/**
 * GET /api/prospection/brevo-campaigns
 * Remonte en direct les campagnes e-mail créées / envoyées directement dans Brevo (ex: Calendrier de l'Avent 2026)
 * avec leurs statistiques exactes (Délivrabilité, Soft/Hard bounces, Ouvertures uniques/totales/Apple MPP, Clics, Désinscriptions, Spam).
 */
prospectionRouter.get('/api/prospection/brevo-campaigns', async (req: Request, res: Response) => {
  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
  try {
    const campaigns = await listBrevoEmailCampaigns(forceRefresh);
    return res.status(200).json({ ok: true, campaigns });
  } catch (err) {
    logger.error('Erreur GET /api/prospection/brevo-campaigns', {
      error: err instanceof Error ? err.message : 'unknown',
    });
    return res.status(500).json({ ok: false, error: 'Impossible de charger les campagnes Brevo.' });
  }
});
