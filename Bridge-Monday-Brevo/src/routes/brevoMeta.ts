import { Router, Request, Response } from 'express';
import { checkBrevoAccount, listBrevoTemplates } from '../services/brevo';
import { logger } from '../utils/logger';

export const brevoMetaRouter = Router();

/**
 * GET /api/brevo/meta
 * Retourne le quota Brevo restant + la liste des templates disponibles pour le Hub Global (zéro secret exposé).
 */
brevoMetaRouter.get('/api/brevo/meta', async (_req: Request, res: Response) => {
  try {
    const [account, templates] = await Promise.all([
      checkBrevoAccount(),
      listBrevoTemplates(),
    ]);

    return res.status(200).json({
      ok: true,
      account: {
        ok: account.ok,
        plans: account.plans,
      },
      templates,
    });
  } catch (err) {
    logger.error('Erreur GET /api/brevo/meta', {
      error: err instanceof Error ? err.message : 'Unknown error',
    });
    return res.status(500).json({ ok: false, error: 'Failed to load Brevo metadata' });
  }
});
