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
import { baseDocNotifyRouter } from './routes/baseDocNotify';
import { planActionRecapRouter } from './routes/planActionRecap';
import { logger } from './utils/logger';
import {
  RequestWithRawBody,
  createRateLimiter,
  facilityCorsMiddleware,
  requireMondayAppAuth,
  requireStrictAdminAuth,
  securityHeadersMiddleware,
  verifyMetaWebhookSignature,
} from './middleware/security';

let lastProspectionAutoCheckAt = 0;
const AUTO_DUE_INTERVAL_MS = 15 * 60 * 1000;

function triggerAutoProspectionDueIfNeeded() {
  const now = Date.now();
  if (now - lastProspectionAutoCheckAt < AUTO_DUE_INTERVAL_MS) return;
  lastProspectionAutoCheckAt = now;
  void runDueProspectionSteps().catch((err) => {
    logger.warn('Échec cycle automatique étapes prospection (trafic)', {
      error: err instanceof Error ? err.message : 'unknown',
    });
  });
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // 1. En-têtes de sécurité + CORS strict Groupe Facility
  app.use(securityHeadersMiddleware);
  app.use(facilityCorsMiddleware);

  // 2. Parsing JSON avec capture du rawBody (pour signature HMAC Meta X-Hub-Signature-256)
  app.use(
    express.json({
      limit: '6mb',
      verify: (req, _res, buf) => {
        (req as RequestWithRawBody).rawBody = buf;
      },
    })
  );

  // 3. Limiteurs de débit par IP (anti-spam / protection quotas Monday & Brevo)
  // 600 req/min sur /api pour absorber confortablement toute l'équipe partageant l'IP publique du siège Groupe Facility
  const generalApiLimiter = createRateLimiter({
    name: 'general_api',
    windowMs: 60 * 1000,
    maxRequests: 600,
  });
  const publicQrWriteLimiter = createRateLimiter({
    name: 'public_qr_write',
    windowMs: 10 * 60 * 1000,
    maxRequests: 40,
  });
  const tourReportLimiter = createRateLimiter({
    name: 'sanitaire_tour_report',
    windowMs: 10 * 60 * 1000,
    maxRequests: 20,
  });
  const messagingSendLimiter = createRateLimiter({
    name: 'messaging_send',
    windowMs: 60 * 1000,
    maxRequests: 30,
  });
  const whatsappSendLimiter = createRateLimiter({
    name: 'whatsapp_send',
    windowMs: 60 * 1000,
    maxRequests: 25,
  });

  app.use('/api', generalApiLimiter);
  app.post('/api/sanitaire/site/:code/submit', publicQrWriteLimiter);
  app.post('/api/sanitaire/tour/report', tourReportLimiter);
  app.post('/api/sanitaire/tour/report-pdf', tourReportLimiter);
  app.post('/api/sanitaire/translate', publicQrWriteLimiter);
  app.post('/api/trousse/:numero/action', publicQrWriteLimiter);
  app.post('/send-email', messagingSendLimiter);
  app.post('/whatsapp/send', whatsappSendLimiter);
  app.post('/api/whatsapp/send', whatsappSendLimiter);

  // 4. Contrôle d'accès serveur sur toutes les routes internes & sensibles
  app.use('/api/brevo', requireMondayAppAuth);
  app.use('/api/prospection', requireMondayAppAuth);
  app.use('/api/chantiers', requireMondayAppAuth);
  app.use('/api/indicateurs', requireMondayAppAuth);
  app.use('/api/docs', requireMondayAppAuth);
  app.post('/api/docs/notify', messagingSendLimiter);
  app.use('/api/plan-action', requireMondayAppAuth);
  app.post('/api/plan-action/send-recap', messagingSendLimiter);
  app.post('/api/sanitaire/agents', requireMondayAppAuth);
  app.post('/api/sanitaire/config', requireMondayAppAuth);
  app.post('/api/sanitaire/tour/report-pdf', requireMondayAppAuth);

  // Routes WhatsApp très sensibles (coût unitaire, statut fenêtre 24h & payloads bruts) : jeton Bearer obligatoire
  app.post('/whatsapp/send', requireStrictAdminAuth);
  app.post('/api/whatsapp/send', requireStrictAdminAuth);
  app.get('/whatsapp/status', requireStrictAdminAuth);
  app.get('/api/whatsapp/status', requireStrictAdminAuth);
  app.get('/whatsapp/last-event', requireStrictAdminAuth);

  // Vérification cryptographique HMAC-SHA256 Meta sur le webhook WhatsApp (si WHATSAPP_APP_SECRET configuré)
  app.post('/whatsapp-webhook', verifyMetaWebhookSignature);
  app.post('/whatsapp/webhook', verifyMetaWebhookSignature);

  // Filets de sécurité anti-sommeil Monday Code (0 surcoût : 1 check/mois pour indicateurs, 1/15 min pour prospection)
  app.use((_req, _res, next) => {
    triggerAutoMonthlySnapshotIfNeeded();
    triggerAutoProspectionDueIfNeeded();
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

  // Base Documentaire : alertes mail automatiques + traductions multilingues
  app.use(baseDocNotifyRouter);

  // Plan d'Action Inter-Services : envoi mail récapitulatif 1-to-1 / Groupe
  app.use(planActionRecapRouter);

  return app;
}

if (require.main === module) {
  const port = Number(process.env.PORT || 8080);
  const app = createApp();
  app.listen(port, () => {
    logger.info('Pont Monday <-> Brevo démarré', { port });
  });

  // Planificateur automatique toutes les 15 min pour envoyer les étapes dues des contacts en Go=ON
  setInterval(() => {
    triggerAutoProspectionDueIfNeeded();
  }, AUTO_DUE_INTERVAL_MS).unref();

  // Planificateur mensuel 100 % autonome Clients 3🌟 -> M-suivi données clients (5091671233)
  // Vérifie 20s après démarrage puis toutes les 6h (0 appel API dès que le mois précédent est créé)
  setTimeout(() => triggerAutoMonthlySnapshotIfNeeded(), 20_000).unref();
  setInterval(() => triggerAutoMonthlySnapshotIfNeeded(), 6 * 60 * 60 * 1000).unref();
}
