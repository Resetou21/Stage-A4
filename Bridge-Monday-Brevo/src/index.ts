import 'dotenv/config';
import express from 'express';
import { sendEmailRouter } from './routes/sendEmail';
import { brevoWebhookRouter } from './routes/brevoWebhook';
import { brevoMetaRouter } from './routes/brevoMeta';
import { troussesPublicRouter } from './routes/troussesPublic';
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
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }
    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    return next();
  });

  app.use(express.json({ limit: '1mb' }));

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

  // Page & API publiques QR Code Trousses de secours (sans compte Monday)
  app.use(troussesPublicRouter);

  // Architecture prête pour les futures routes :
  // app.use('/whatsapp', whatsappRouter);
  // app.use('/translate', deeplRouter);

  return app;
}

if (require.main === module) {
  const port = Number(process.env.PORT || 8080);
  const app = createApp();
  app.listen(port, () => {
    logger.info('Pont Monday <-> Brevo démarré', { port });
  });
}
