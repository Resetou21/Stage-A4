import 'dotenv/config';
import { checkBrevoAccount } from '../src/services/brevo';

async function main() {
  const status = await checkBrevoAccount();
  if (!status.ok) {
    console.error(`Connexion Brevo échouée (HTTP ${status.statusCode}).`);
    process.exit(1);
  }

  console.log(`Connexion Brevo OK (HTTP ${status.statusCode})`);
  if (status.plans.length === 0) {
    console.log('Aucun forfait/quota retourné.');
    return;
  }

  for (const plan of status.plans) {
    const creditsStr = typeof plan.credits === 'number' ? `${plan.credits} crédits restants` : 'N/A';
    console.log(`- Forfait: ${plan.type} | Type: ${plan.creditsType || '-'} | Quota: ${creditsStr}`);
  }
}

main().catch((err) => {
  console.error('Erreur check-brevo:', err instanceof Error ? err.message : 'Erreur inconnue');
  process.exit(1);
});
