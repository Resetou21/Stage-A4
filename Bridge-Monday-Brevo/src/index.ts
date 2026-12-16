import 'dotenv/config';
import express from 'express';
import { sendEmailRouter } from './routes/sendEmail';
import { brevoWebhookRouter } from './routes/brevoWebhook';
import { brevoMetaRouter } from './routes/brevoMeta';
import { prospectionRouter, runDueProspectionSteps } from './routes/prospection';
import { troussesPublicRouter } from './routes/troussesPublic';
import { sanitairePublicRouter } from './routes/sanitairePublic';
import { chantiersNewBadgeRouter } from './routes/chantiersNewBadge';
import { chantiersEmailSanitizerRouter } from './routes/chantiersEmailSanitizer';
import { indicateursClientsRouter, triggerAutoMonthlySnapshotIfNeeded } from './routes/indicateursClients';
import { whatsappWebhookRouter } from './routes/whatsappWebhook';
import { logger } from './utils/logger';

function isAllowedOrigin(origin?: string): boolean {
  if (!origin) return false;
  return (
    /^https:\/\/[a-z0-9-]+\.(cdn2\.)?monday\.(app|com)$/i.test(origin) ||
    /^http:\/\/localhost(:\d+)?$/i.test(origin) ||
    /^http:\/\/127\.0\.0\.1(:\d+)?$/i.test(origin)
  );
}

export function createApp() {
  const app = express();

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (isAllowedOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin!);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }
    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    return next();
  });

  app.use(express.json({ limit: '6mb' }));

  // Filet de sécurité anti-sommeil Monday Code : 0 appel API une fois le mois précédent vérifié/créé
  app.use((_req, _res, next) => {
    triggerAutoMonthlySnapshotIfNeeded();
    next();
  });

  app.get('/health', (_req, res) => {
    res.status(200).json({
      ok: true,
      service: 'bridge-monday-brevo',
      timestamp: new Date().toISOString(),
    });
  });

  // Routes Pont Monday <-> Brevo
  app.use(sendEmailRouter);
  app.use(brevoWebhookRouter);
  app.use(brevoMetaRouter);
  app.use(prospectionRouter);

  // Page & API publiques QR Code Trousses de secours (sans compte Monday)
  app.use(troussesPublicRouter);

  // Page & API publiques QR Code Tournée Sanitaire [TEST] (sans compte Monday)
  app.use(sanitairePublicRouter);

  // Nettoyage automatique du badge 🆕 sur Tableau complet chantier (J+90)
  app.use(chantiersNewBadgeRouter);

  // Auto-découpage des e-mails collés (import Woneet / copier-coller) sur Tableau complet chantier
  app.use(chantiersEmailSanitizerRouter);

  // Snapshot mensuel 100 % automatique Clients 3🌟 / 2🌟 / 1🌟 / 🙁 -> M-suivi données clients (5091671233)
  app.use(indicateursClientsRouter);

  // Intégration Meta WhatsApp Cloud API (v25.0) : Webhook GET/POST + envoi de templates
  app.use(whatsappWebhookRouter);

  return app;
}

if (require.main === module) {
  const port = Number(process.env.PORT || 8080);
  const app = createApp();
  app.listen(port, () => {
    logger.info('Pont Monday <-> Brevo démarré', { port });
  });

  // Planificateur automatique toutes les 15 min pour envoyer les étapes dues des contacts en Go=ON
  const AUTO_DUE_INTERVAL_MS = 15 * 60 * 1000;
  setInterval(() => {
    void runDueProspectionSteps().catch((err) => {
      logger.warn('Échec cycle automatique étapes prospection', {
        error: err instanceof Error ? err.message : 'unknown',
      });
    });
  }, AUTO_DUE_INTERVAL_MS).unref();

  // Planificateur mensuel 100 % autonome Clients 3🌟 -> M-suivi données clients (5091671233)
  // Vérifie 20s après démarrage puis toutes les 6h (0 appel API dès que le mois précédent est créé)
  setTimeout(() => triggerAutoMonthlySnapshotIfNeeded(), 20_000).unref();
  setInterval(() => triggerAutoMonthlySnapshotIfNeeded(), 6 * 60 * 60 * 1000).unref();
}
