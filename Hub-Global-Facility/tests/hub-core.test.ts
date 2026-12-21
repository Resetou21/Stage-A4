import test from 'node:test';
import assert from 'node:assert/strict';
import { createSmartMondayClient, invalidateMondayReadCache } from '../src/services/mondayClient.ts';
import {
  doesActionMatchPerson,
  isValidMondayDate,
  normalizeActionTitleAndDescription,
  sanitizeMondayText,
} from '../src/services/planActionUtils.ts';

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
