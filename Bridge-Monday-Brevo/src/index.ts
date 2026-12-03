import 'dotenv/config';
import express from 'express';
import { sendEmailRouter } from './routes/sendEmail';
import { brevoWebhookRouter } from './routes/brevoWebhook';
import { logger } from './utils/logger';

export function createApp() {
  const app = express();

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
