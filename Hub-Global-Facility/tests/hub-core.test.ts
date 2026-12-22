import test from 'node:test';
import assert from 'node:assert/strict';
import { createSmartMondayClient, invalidateMondayReadCache } from '../src/services/mondayClient.ts';
import {
  doesActionMatchPerson,
  doesActionMatchSingleName,
  encodeActionDemandeur,
  encodeOneOnOnePilote,
  isValidMondayDate,
  normalizeActionTitleAndDescription,
  parseActionDemandeur,
  parseOneOnOnePilote,
  sanitizeMondayText,
} from '../src/services/planActionUtils.ts';
import {
  consolidateEmployeesForRhSync,
  extractBirthdayFromDob,
  normalizeEmployeeNameKey,
} from '../src/services/rhSyncService.ts';
import {
  chooseReadableTextColor,
  groupLinesToBlocks,
  groupSpansToLines,
  pickMedianRgb,
  shouldSkipPdfBlockTranslation,
} from '../src/services/pdfVisualLayout.ts';
import {
  WhatsAppClientError,
  buildWaMeFallbackUrl,
  formatRemainingWindowFr,
  formatWhatsAppErrorFr,
  normalizePhoneForWhatsAppClient,
} from '../src/services/whatsappUtils.ts';

test('mondayClient deduplicates simultaneous identical read queries and caches for TTL', async () => {
  invalidateMondayReadCache();
  let apiCalls = 0;

  const rawMonday = {
    async api(query: string) {
      apiCalls++;
      await new Promise((r) => setTimeout(r, 20));
      return { data: { query, callNum: apiCalls } };
    },
    get: async () => ({ data: 'ok' }),
  };

  const client = createSmartMondayClient(rawMonday);

  // 3 parallel identical reads -> 1 single underlying API call
  const [r1, r2, r3] = await Promise.all([
    client.api('query { boards(ids: [1976599627]) { id name } }'),
    client.api('query { boards(ids: [1976599627]) { id name } }'),
    client.api('query { boards(ids: [1976599627]) { id name } }'),
  ]);
  assert.equal(apiCalls, 1);
  assert.equal(r1.data.callNum, 1);
  assert.equal(r2.data.callNum, 1);
  assert.equal(r3.data.callNum, 1);

  // Subsequent read hits cache
  const r4 = await client.api('query { boards(ids: [1976599627]) { id name } }');
  assert.equal(apiCalls, 1);
  assert.equal(r4.data.callNum, 1);

  // Mutation immediately invalidates read cache
  await client.api('mutation { create_update(item_id: 1, body: "test") { id } }');
  assert.equal(apiCalls, 2);

  const r5 = await client.api('query { boards(ids: [1976599627]) { id name } }');
  assert.equal(apiCalls, 3);
  assert.equal(r5.data.callNum, 3);
});

test('mondayClient NEVER caches identity query { me { ... } } or GraphQL errors', async () => {
  invalidateMondayReadCache();
  let calls = 0;

  const rawMonday = {
    async api(query: string) {
      calls++;
      if (query.includes('fail_board')) {
        return { errors: [{ message: 'Invalid column' }] };
      }
      return { data: { me: { id: String(calls) } } };
    },
  };

  const client = createSmartMondayClient(rawMonday);

  const m1 = await client.api('query { me { id name email kind } }');
  const m2 = await client.api('query { me { id name email kind } }');
  assert.equal(m1.data.me.id, '1');
  assert.equal(m2.data.me.id, '2');

  await client.api('query { boards(ids: [1]) { fail_board } }');
  await client.api('query { boards(ids: [1]) { fail_board } }');
  assert.equal(calls, 4);
});

test('mondayClient automatically retries transient COMPLEXITY_BUDGET_EXHAUSTED errors', async () => {
  invalidateMondayReadCache();
  let attempts = 0;

  const rawMonday = {
    async api() {
      attempts++;
      if (attempts === 1) {
        return { errors: [{ message: 'Complexity budget exhausted', extensions: { code: 'COMPLEXITY_BUDGET_EXHAUSTED' } }] };
      }
      return { data: { ok: true } };
    },
  };

  const client = createSmartMondayClient(rawMonday);
  const res = await client.api('query { users(kind: non_guests) { id name } }');
  assert.equal(attempts, 2);
  assert.equal(res.data.ok, true);
});

test('mondayClient automatically recovers from transient Failed to fetch network micro-cuts', async () => {
  invalidateMondayReadCache();
  let attempts = 0;

  const rawMonday = {
    async api() {
      attempts++;
      if (attempts === 1) {
        throw new TypeError('Failed to fetch');
      }
      return { data: { recovered: true } };
    },
  };

  const client = createSmartMondayClient(rawMonday);
  const res = await client.api('query { boards(ids: [5108553085]) { id } }');
  assert.equal(attempts, 2);
  assert.equal(res.data.recovered, true);
});

test('normalizeActionTitleAndDescription splits >240-char titles cleanly without data loss', () => {
  const shortRes = normalizeActionTitleAndDescription('Relancer fournisseur', 'Note existante');
  assert.equal(shortRes.wasSplit, false);
  assert.equal(shortRes.name, 'Relancer fournisseur');
  assert.equal(shortRes.avancement, 'Note existante');

  const longWithColon =
    'Suivi des dotations en petit matériel des équipes terrain : ' +
    'Recenser précisément les besoins par chantier, comparer les prix fournisseurs, valider le stock tampon au magasin et mettre en place une grille de suivi mensuel pour éviter les ruptures en cours de mois sur l’ensemble des secteurs.';
  assert.ok(longWithColon.length > 255);
  const split1 = normalizeActionTitleAndDescription(longWithColon, '');
  assert.equal(split1.wasSplit, true);
  assert.equal(split1.name, 'Suivi des dotations en petit matériel des équipes terrain');
  assert.ok(split1.name.length <= 240);
  assert.ok(split1.avancement.includes('Recenser précisément les besoins'));

  const longNoColon = 'Vérifier les revalorisations tarifaires '.repeat(10);
  assert.ok(longNoColon.length > 255);
  const split2 = normalizeActionTitleAndDescription(longNoColon, '');
  assert.equal(split2.wasSplit, true);
  assert.ok(split2.name.length <= 240);
  assert.ok(split2.name.endsWith('…'));
  assert.equal(split2.avancement, longNoColon.trim());
});

test('isValidMondayDate and sanitizeMondayText block invalid dates & control chars', () => {
  assert.equal(isValidMondayDate('2026-12-21'), true);
  assert.equal(isValidMondayDate('2026-02-29'), false);
  assert.equal(isValidMondayDate('20266-12-21'), false);
  assert.equal(isValidMondayDate(''), false);
  assert.equal(sanitizeMondayText('Bonjour\u0000\n\tmonde', false), 'Bonjour monde');
  assert.equal(sanitizeMondayText('Ligne 1\r\nLigne 2\u0007', true), 'Ligne 1\nLigne 2');
});

test('multi-person group encoding/parsing and member-level action matching work seamlessly', () => {
  const encodedPilote = encodeOneOnOnePilote('Hebdomadaire', ['Vincent RIVIÈRE', 'Christine Guillou', 'Christophe Le Mauff']);
  const parsedPilote = parseOneOnOnePilote(encodedPilote);
  assert.equal(parsedPilote.isGroup, true);
  assert.equal(parsedPilote.frequence, 'Hebdomadaire');
  assert.deepEqual(parsedPilote.memberNames, ['Vincent RIVIÈRE', 'Christine Guillou', 'Christophe Le Mauff']);

  const soloPilote = parseOneOnOnePilote('Mensuel');
  assert.equal(soloPilote.isGroup, false);
  assert.equal(soloPilote.frequence, 'Mensuel');
  assert.deepEqual(soloPilote.memberNames, []);
  assert.equal(soloPilote.customEmail, '');

  // Mémorisation d'un e-mail hors Monday (ex: Stéphanie MOREAU) sans nouvelle colonne
  const soloWithEmailEnc = encodeOneOnOnePilote('Mensuel', [], 'SMoreau@GroupeFacility.fr');
  assert.equal(soloWithEmailEnc, 'Mensuel | Email: smoreau@groupefacility.fr');
  const soloWithEmailParsed = parseOneOnOnePilote(soloWithEmailEnc);
  assert.equal(soloWithEmailParsed.isGroup, false);
  assert.equal(soloWithEmailParsed.frequence, 'Mensuel');
  assert.equal(soloWithEmailParsed.customEmail, 'smoreau@groupefacility.fr');

  const groupWithEmailEnc = encodeOneOnOnePilote('Hebdomadaire', ['Vincent RIVIÈRE', 'Stéphanie MOREAU'], 'smoreau@groupefacility.fr');
  const groupWithEmailParsed = parseOneOnOnePilote(groupWithEmailEnc);
  assert.equal(groupWithEmailParsed.isGroup, true);
  assert.deepEqual(groupWithEmailParsed.memberNames, ['Vincent RIVIÈRE', 'Stéphanie MOREAU']);
  assert.equal(groupWithEmailParsed.customEmail, 'smoreau@groupefacility.fr');

  const encDem = encodeActionDemandeur('Laurent Guillou', 'CODIR Direction');
  const parDem = parseActionDemandeur(encDem);
  assert.equal(parDem.demandeur, 'Laurent Guillou');
  assert.equal(parDem.groupTag, 'CODIR Direction');

  const groupAction = {
    responsableIds: [],
    ownerTokens: ['Vincent RIVIÈRE'],
    responsableNames: '',
    pilote: 'Vincent RIVIÈRE',
    groupTag: 'CODIR Direction',
  };
  const codirGroup = {
    name: 'CODIR Direction',
    personIds: [],
    isGroup: true,
    memberNames: ['Vincent RIVIÈRE', 'Christine Guillou'],
  };
  const vincentSolo = { name: 'Vincent RIVIÈRE', personIds: [], isGroup: false, memberNames: [] };
  const christineSolo = { name: 'Christine Guillou', personIds: [], isGroup: false, memberNames: [] };

  // L'action créée dans CODIR et attribuée à Vincent apparaît DANS CODIR ET chez Vincent (pas chez Christine)
  assert.equal(doesActionMatchPerson(groupAction, codirGroup), true);
  assert.equal(doesActionMatchPerson(groupAction, vincentSolo), true);
  assert.equal(doesActionMatchPerson(groupAction, christineSolo), false);
  assert.equal(doesActionMatchSingleName(groupAction, 'Vincent RIVIÈRE'), true);
});

test('doesActionMatchPerson avoids Guillou surname collisions while matching exact/single-word owners', () => {
  const baseAction = {
    id: '1',
    name: 'Test',
    groupId: 'topics',
    groupTitle: '',
    service: 'Magasin',
    statut: 'À faire' as const,
    priorite: 'Normale' as const,
    responsableIds: [] as string[],
    responsableNames: '',
    pilote: 'Christine Guillou',
    demandeur: 'Vincent',
    echeance: '',
    avancement: '',
    dateCloture: '',
    createdAt: '',
    updatedAt: '',
    updates: [],
    attachments: [],
    displayOwner: 'Christine Guillou',
    ownerTokens: ['Christine Guillou'],
    isDone: false,
    isBlocked: false,
    isOverdue: false,
    isDueSoon: false,
    daysUntilDue: null,
  };
  const basePerson = {
    id: 'p1',
    name: 'Laurent Guillou',
    service: 'Direction',
    personIds: [] as string[],
    personMondayNames: '',
    frequence: 'Mensuel',
    suiviPar: 'Vincent',
    prochainPoint: '',
    dernierPoint: '',
    notes: '',
    attachments: [],
    updates: [],
    daysUntilNext: null,
    isMeetingDue: false,
  };

  assert.equal(doesActionMatchPerson(baseAction, basePerson), false);
  assert.equal(doesActionMatchPerson(baseAction, { ...basePerson, name: 'Christine Guillou' }), true);
  assert.equal(
    doesActionMatchPerson({ ...baseAction, pilote: 'Christine', ownerTokens: ['Christine'] }, { ...basePerson, name: 'Christine Guillou' }),
    true
  );
  assert.equal(
    doesActionMatchPerson({ ...baseAction, pilote: 'Guillou', ownerTokens: ['Guillou'] }, basePerson),
    false
  );
});

test('RH cascade sync normalizes inverted names, strips birth year (RGPD), and keeps multi-contract active employees', () => {
  assert.equal(normalizeEmployeeNameKey('DUPONT Jean-Luc'), normalizeEmployeeNameKey('Jean Luc Dupont'));
  assert.equal(normalizeEmployeeNameKey('Élodie GÉRAUD'), normalizeEmployeeNameKey('GERAUD Elodie'));

  const b1 = extractBirthdayFromDob('1988-07-14');
  assert.deepEqual(b1, { mmdd: '07-14', displayFr: '14/07' });
  assert.equal(b1.mmdd.includes('1988'), false);
  assert.deepEqual(extractBirthdayFromDob('14/07'), { mmdd: '07-14', displayFr: '14/07' });
  assert.deepEqual(extractBirthdayFromDob('invalid'), { mmdd: '', displayFr: '' });

  // Même salarié avec un ancien CDD terminé + un CDI en cours -> doit rester En poste !
  const consolidated = consolidateEmployeesForRhSync([
    { nom: 'MARTIN Sophie', dob: '1992-03-22', isActive: false },
    { nom: 'Sophie MARTIN', dob: '', isActive: true },
    { nom: 'LEFEVRE Paul', dob: '1980-11-05', isActive: false },
  ]);
  assert.equal(consolidated.length, 2);
  const sophie = consolidated.find((e) => e.key === normalizeEmployeeNameKey('Sophie Martin'));
  const paul = consolidated.find((e) => e.key === normalizeEmployeeNameKey('Paul Lefevre'));
  assert.equal(sophie?.isActive, true);
  assert.equal(sophie?.mmdd, '03-22');
  assert.equal(paul?.isActive, false);
});

test('pdfVisualLayout merges paragraphs without crossing columns/bullets and computes readable ink color', () => {
  assert.equal(shouldSkipPdfBlockTranslation('PR-QUA0001'), true);
  assert.equal(shouldSkipPdfBlockTranslation('21/12/2026'), true);
  assert.equal(shouldSkipPdfBlockTranslation('page 2/8'), true);
  assert.equal(shouldSkipPdfBlockTranslation('GROUPE FACILITY'), true);
  assert.equal(shouldSkipPdfBlockTranslation('Porter des gants de protection'), false);

  // Deux colonnes sur la même ligne ne doivent jamais être fusionnées ensemble
  // + un paragraphe avec alinéa français en 1re ligne doit fusionner proprement et rester aligné à gauche
  const lines = groupSpansToLines([
    { str: 'Consigne ', x: 40, y: 120, width: 65, height: 14, fontSize: 12, isBold: true },
    { str: 'sécurité', x: 108, y: 120, width: 55, height: 14, fontSize: 12, isBold: true },
    { str: 'Colonne droite', x: 340, y: 120, width: 95, height: 14, fontSize: 12, isBold: false },
    { str: 'Ce guide présente la structure', x: 115, y: 150, width: 410, height: 12, fontSize: 12, isBold: false },
    { str: 'd’un rapport complet.', x: 75, y: 168, width: 450, height: 12, fontSize: 12, isBold: false },
    { str: '• Rincer à l’eau claire', x: 75, y: 190, width: 140, height: 12, fontSize: 12, isBold: false },
  ]);
  assert.equal(lines.length, 5);
  assert.equal(lines[0].text, 'Consigne sécurité');
  assert.equal(lines[1].text, 'Colonne droite');

  const blocks = groupLinesToBlocks(lines, 600);
  assert.equal(blocks.length, 4);
  const para = blocks.find((b) => b.text === 'Ce guide présente la structure d’un rapport complet.');
  assert.ok(para);
  assert.equal(para?.isCentered, false);
  assert.equal(blocks.some((b) => b.text === '• Rincer à l’eau claire'), true);

  // Couleur de fond bleu Facility -> texte blanc ; encre noire entourée de gris anti-aliasing -> reste noire !
  const darkBg = pickMedianRgb([[27, 69, 101], [27, 69, 101], [255, 255, 255]]);
  assert.deepEqual(darkBg, [27, 69, 101]);
  assert.deepEqual(chooseReadableTextColor(darkBg, []), [255, 255, 255]);
  const antiAliasedBlack = chooseReadableTextColor([255, 255, 255], [
    [170, 170, 170], [160, 160, 160], [150, 150, 150], [140, 140, 140], [130, 130, 130], [120, 120, 120],
    [10, 10, 10], [5, 5, 5], [0, 0, 0], [0, 0, 0],
  ]);
  assert.ok(antiAliasedBlack[0] <= 15 && antiAliasedBlack[1] <= 15 && antiAliasedBlack[2] <= 15);
});

test('WhatsApp client utils format phone/wa.me fallback, 24h remaining time and business errors accurately', () => {
  assert.equal(normalizePhoneForWhatsAppClient('+33 (0)6 48 84 91 41'), '33648849141');
  assert.equal(
    buildWaMeFallbackUrl('06 48 84 91 41', 'Bonjour test'),
    'https://wa.me/33648849141?text=Bonjour%20test'
  );
  assert.equal(formatRemainingWindowFr(0), 'Expirée');
  assert.equal(formatRemainingWindowFr(45), '45 min');
  assert.equal(formatRemainingWindowFr(125), '2 h 05 min');

  const stopErr = formatWhatsAppErrorFr(
    new WhatsAppClientError({ message: 'STOP', statusCode: 409, errorCode: 'opted_out_stop' })
  );
  assert.ok(stopErr.title.includes('STOP'));

  const allowErr = formatWhatsAppErrorFr(
    new WhatsAppClientError({ message: 'Hors liste', statusCode: 403, errorCode: 'recipient_not_allowlisted' })
  );
  assert.ok(allowErr.title.toLowerCase().includes('liste blanche'));

  const winErr = formatWhatsAppErrorFr(
    new WhatsAppClientError({ message: 'Fermée', statusCode: 422, errorCode: 'window_24h_closed' })
  );
  assert.ok(winErr.title.includes('24 h'));

  const tokErr = formatWhatsAppErrorFr(
    new WhatsAppClientError({ message: 'Expired', statusCode: 401, errorCode: 'meta_token_expired', metaErrorCode: 190 })
  );
  assert.ok(tokErr.detail.includes('#190'));
});
