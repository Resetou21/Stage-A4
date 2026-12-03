import 'dotenv/config';
import { applyBrevoTrackingEvent } from '../src/services/monday';

const TEST_BOARD_ID = '5107444289';
const TEST_ITEM_ID = '3340710496'; // Item 1

async function main() {
  const mode = (process.argv[2] || 'all').toLowerCase();
  const nowSec = Math.floor(Date.now() / 1000);

  if (mode === 'click' || mode === 'all') {
    console.log('1) Simulation webhook Brevo "click" sur Item 1...');
    const resClick = await applyBrevoTrackingEvent(TEST_BOARD_ID, TEST_ITEM_ID, {
      event: 'click',
      link: 'https://www.groupefacility.fr/nos-services',
      tsEvent: nowSec,
    });
    console.log('   -> Champs mis à jour :', resClick.updatedFields.join(', '));
  }

  if (mode === 'opened-late' || mode === 'all') {
    console.log('2) Simulation "unique_opened" tardif (vérifie la non-rétrogradation depuis Cliqué)...');
    const resOpen = await applyBrevoTrackingEvent(TEST_BOARD_ID, TEST_ITEM_ID, {
      event: 'unique_opened',
      tsEvent: nowSec,
    });
    console.log(`   -> Champs mis à jour : ${resOpen.updatedFields.join(', ')} | Rétrogradation bloquée : ${resOpen.skippedDowngrade}`);
  }

  if (mode === 'unsubscribed' || mode === 'all') {
    console.log('3) Simulation webhook Brevo "unsubscribed" sur Item 1 (passe Opt-out -> Oui)...');
    const resUnsub = await applyBrevoTrackingEvent(TEST_BOARD_ID, TEST_ITEM_ID, {
      event: 'unsubscribed',
      tsEvent: nowSec,
    });
    console.log('   -> Champs mis à jour :', resUnsub.updatedFields.join(', '));
  }

  console.log('Simulation terminée ! Vérifie la ligne Item 1 sur le tableau 🚧test (5107444289).');
}

main().catch((err) => {
  console.error('Erreur test-webhook:', err instanceof Error ? err.message : 'Erreur inconnue');
  process.exit(1);
});
