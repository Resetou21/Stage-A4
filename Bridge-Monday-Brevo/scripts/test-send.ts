import 'dotenv/config';
import { getItemContext, setSendStatus } from '../src/services/monday';
import { sendTransactionalTemplateEmail } from '../src/services/brevo';

const TEST_BOARD_ID = '5107444289';
const TEST_ITEM_ID = '3340710496'; // Item 1 (guillaume.daniel@viacesi.fr)
const FALLBACK_TEMPLATE_ID = 9; // "Test Pont Monday"

async function main() {
  console.log(`Lecture de Item 1 (${TEST_ITEM_ID}) sur le tableau test (${TEST_BOARD_ID})...`);
  const ctx = await getItemContext(TEST_BOARD_ID, TEST_ITEM_ID);

  if (ctx.optOut) {
    console.log('Opt-out = Oui -> envoi bloqué conformément à la règle.');
    return;
  }
  if (!ctx.email) {
    throw new Error('Colonne E-mail vide sur Item 1.');
  }

  const templateId = ctx.templateId || FALLBACK_TEMPLATE_ID;
  console.log(`Envoi réel via Brevo (templateId=${templateId}, INTERLOCUTEUR="${ctx.interlocuteur}", SITE="${ctx.site}")...`);

  const result = await sendTransactionalTemplateEmail({
    toEmail: ctx.email,
    toName: ctx.interlocuteur || undefined,
    templateId,
    params: {
      INTERLOCUTEUR: ctx.interlocuteur || 'Madame, Monsieur',
      SITE: ctx.site || '',
    },
    boardId: TEST_BOARD_ID,
    itemId: TEST_ITEM_ID,
  });

  await setSendStatus(TEST_BOARD_ID, TEST_ITEM_ID, 'Envoyé', ctx.columns);
  console.log(`Succès ! messageId=${result.messageId} | Statut Envoi passé à "Envoyé" sur Monday.`);
}

main().catch((err) => {
  console.error('Erreur test-send:', err instanceof Error ? err.message : 'Erreur inconnue');
  process.exit(1);
});
