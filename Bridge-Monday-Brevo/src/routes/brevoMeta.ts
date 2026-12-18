import { Router, Request, Response } from 'express';
import {
  checkBrevoAccount,
  checkDomainDeliverability,
  createBrandedFacilityTemplate,
  fetchBrevoInsights,
  fetchBrevoTemplatePreview,
  fetchContactBrevoHistory,
  listAllBrevoTemplatePreviews,
  listBrevoTemplates,
  listBrevoWebhooksSafe,
} from '../services/brevo';
import { reconcileBoardOpensFromInsights } from '../services/monday';
import { logger } from '../utils/logger';

export const brevoMetaRouter = Router();

/**
 * GET /api/brevo/meta
 * Retourne le quota Brevo restant + la liste des templates disponibles + résumé non-secret des webhooks.
 */
brevoMetaRouter.get('/api/brevo/meta', async (req: Request, res: Response) => {
  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
  try {
    const [account, templates, webhooks] = await Promise.all([
      checkBrevoAccount(forceRefresh),
      listBrevoTemplates(forceRefresh),
      listBrevoWebhooksSafe(forceRefresh).catch(() => []),
    ]);

    return res.status(200).json({
      ok: true,
      account: {
        ok: account.ok,
        plans: account.plans,
      },
      templates,
      webhooks,
    });
  } catch (err) {
    logger.error('Erreur GET /api/brevo/meta', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return res.status(500).json({ ok: false, error: 'Failed to load Brevo metadata' });
  }
});

/**
 * POST /api/brevo/sync-opens
 * Réconcilie vers Monday les ouvertures/clics déjà présents dans les statistiques Brevo.
 */
brevoMetaRouter.post('/api/brevo/sync-opens', async (req: Request, res: Response) => {
  const boardId = String(req.body?.boardId || '5107444289').trim();
  try {
    const insights = await fetchBrevoInsights();
    const syncRes = await reconcileBoardOpensFromInsights(boardId, insights.byEmail);
    return res.status(200).json({ ok: true, boardId, ...syncRes });
  } catch (err) {
    logger.error('Erreur POST /api/brevo/sync-opens', {
      boardId,
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return res.status(500).json({ ok: false, error: 'Failed to sync Brevo opens' });
  }
});

/**
 * GET /api/brevo/insights
 * Retourne les ouvertures/clics par email + les tags et listes Brevo (pour Hub François & filtrage affinités).
 */
brevoMetaRouter.get('/api/brevo/insights', async (req: Request, res: Response) => {
  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
  try {
    const insights = await fetchBrevoInsights(forceRefresh);
    return res.status(200).json({ ok: true, ...insights });
  } catch (err) {
    logger.error('Erreur GET /api/brevo/insights', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return res.status(500).json({ ok: false, error: 'Failed to load Brevo insights' });
  }
});

/**
 * GET /api/brevo/contact-history?email=...
 * Retourne l'historique détaillé façon fiche contact Brevo (4 KPIs + timeline chronologique + récap par e-mail).
 */
brevoMetaRouter.get('/api/brevo/contact-history', async (req: Request, res: Response) => {
  const email = String(req.query.email || '').trim();
  if (!email || !email.includes('@')) {
    return res.status(400).json({ ok: false, error: 'Paramètre email valide requis.' });
  }
  try {
    const history = await fetchContactBrevoHistory(email);
    return res.status(200).json({ ok: true, ...history });
  } catch (err) {
    logger.error('Erreur GET /api/brevo/contact-history', {
      email,
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return res.status(500).json({ ok: false, error: 'Impossible de charger l’historique Brevo de ce contact.' });
  }
});

/**
 * GET /api/brevo/deliverability
 * Audit DNS temps réel de groupefacility.fr (Brevo verification, DKIM, DMARC, SPF).
 */
brevoMetaRouter.get('/api/brevo/deliverability', async (req: Request, res: Response) => {
  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
  try {
    const status = await checkDomainDeliverability('groupefacility.fr', forceRefresh);
    return res.status(200).json({ ok: true, ...status });
  } catch (err) {
    logger.error('Erreur GET /api/brevo/deliverability', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return res.status(500).json({ ok: false, error: 'Failed to check DNS deliverability' });
  }
});

/**
 * POST /api/brevo/templates/create-branded
 * Crée un template HTML actif aux couleurs Groupe Facility directement sur Brevo (en-tête logo + CTA tracké + tag).
 */
brevoMetaRouter.post('/api/brevo/templates/create-branded', async (req: Request, res: Response) => {
  const templateName = String(req.body?.templateName || '').trim();
  const subject = String(req.body?.subject || '').trim();
  const headline = String(req.body?.headline || '').trim();
  const bodyText = String(req.body?.bodyText || '').trim();
  const ctaLabel = String(req.body?.ctaLabel || 'Découvrir nos prestations').trim();
  const ctaUrl = String(req.body?.ctaUrl || 'https://www.groupefacility.fr').trim();
  const tag = String(req.body?.tag || '').trim();
  const signatureName = String(req.body?.signatureName || '').trim();
  const signatureRole = String(req.body?.signatureRole || '').trim();

  if (!templateName || !subject || !bodyText) {
    return res.status(400).json({
      ok: false,
      error: 'Nom du template, objet et contenu du message requis.',
    });
  }

  try {
    const created = await createBrandedFacilityTemplate({
      templateName,
      subject,
      tag,
      headline: headline || subject,
      bodyText,
      ctaLabel,
      ctaUrl,
      signatureName: signatureName || undefined,
      signatureRole: signatureRole || undefined,
    });
    logger.info('Template HTML Groupe Facility créé sur Brevo', {
      templateId: created.id,
      templateName: created.name,
      tag: created.tag,
    });
    return res.status(200).json({ ok: true, template: created });
  } catch (err) {
    logger.error('Erreur POST /api/brevo/templates/create-branded', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to create Brevo template',
    });
  }
});

/**
 * GET /api/brevo/templates/previews
 * Retourne les aperçus HTML de tous les templates en 1 seul appel (miniatures visuelles façon Brevo).
 */
brevoMetaRouter.get('/api/brevo/templates/previews', async (req: Request, res: Response) => {
  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
  try {
    const previews = await listAllBrevoTemplatePreviews(forceRefresh);
    return res.status(200).json({ ok: true, previews });
  } catch (err) {
    logger.error('Erreur GET /api/brevo/templates/previews', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return res.status(500).json({ ok: false, error: 'Impossible de charger les miniatures Brevo.' });
  }
});

/**
 * GET /api/brevo/templates/:templateId/preview
 * Retourne le rendu HTML complet + objet + expéditeur d'un template Brevo pour prévisualisation avant envoi.
 */
brevoMetaRouter.get('/api/brevo/templates/:templateId/preview', async (req: Request, res: Response) => {
  const templateId = Number(req.params.templateId);
  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
  if (!Number.isFinite(templateId) || templateId <= 0) {
    return res.status(400).json({ ok: false, error: 'Identifiant de template Brevo invalide.' });
  }
  try {
    const preview = await fetchBrevoTemplatePreview(templateId, forceRefresh);
    return res.status(200).json({ ok: true, preview });
  } catch (err) {
    logger.error('Erreur GET /api/brevo/templates/:templateId/preview', {
      templateId,
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : "Impossible de charger l'aperçu du template Brevo.",
    });
  }
});
