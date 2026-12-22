import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { createApp } from '../src/index';
import { clearSecretCacheForTests } from '../src/config/secrets';
import {
  BOARD_SALARIES_ID,
  BOARD_WHATSAPP_MESSAGES_ID,
  __resetWhatsAppStateForTests,
  __setWhatsAppTestDeps,
  isValidWhatsAppE164,
  normalizeWhatsAppPhone,
} from '../src/services/whatsappService';

const FAKE_VERIFY_TOKEN = 'fake_verify_token_sandbox_999';
const FAKE_APP_SECRET = 'fake_meta_hmac_secret_sandbox_999';
const FAKE_WA_TOKEN = 'fake_graph_token_sandbox_999';
const FAKE_PHONE_ID = '1577238118800529';

function signMetaBody(rawBody: string, secret = FAKE_APP_SECRET): string {
  return `sha256=${crypto.createHmac('sha256', secret).update(Buffer.from(rawBody, 'utf8')).digest('hex')}`;
}

async function waitForAsyncWebhookFlush(ms = 40): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

test('normalizeWhatsAppPhone & isValidWhatsAppE164 handle French/E.164 formats and reject malformed numbers', () => {
  assert.equal(normalizeWhatsAppPhone('06 12 34 56 78'), '33612345678');
  assert.equal(normalizeWhatsAppPhone('+33 6 12 34 56 78'), '33612345678');
  assert.equal(normalizeWhatsAppPhone('+33 (0)6 12 34 56 78'), '33612345678');
  assert.equal(normalizeWhatsAppPhone('0033612345678'), '33612345678');
  assert.equal(normalizeWhatsAppPhone('0033 06.12.34.56.78'), '33612345678');
  assert.equal(normalizeWhatsAppPhone('33798765432'), '33798765432');

  assert.equal(isValidWhatsAppE164('33612345678'), true);
  assert.equal(isValidWhatsAppE164('330612345678'), false);
  assert.equal(isValidWhatsAppE164('12345'), false);
  assert.equal(isValidWhatsAppE164('3361234'), false);
  assert.equal(isValidWhatsAppE164(''), false);
});

test('WhatsApp Sandbox isolated E2E: 10 fake sends, Meta errors (#131030/#132001/#190), signed webhooks, dedupe wamid, STOP opt-out & Monday matching', async () => {
  const prevEnv = {
    WHATSAPP_TOKEN: process.env.WHATSAPP_TOKEN,
    WHATSAPP_PHONE_NUMBER_ID: process.env.WHATSAPP_PHONE_NUMBER_ID,
    WHATSAPP_WABA_ID: process.env.WHATSAPP_WABA_ID,
    WHATSAPP_VERIFY_TOKEN: process.env.WHATSAPP_VERIFY_TOKEN,
    WHATSAPP_APP_SECRET: process.env.WHATSAPP_APP_SECRET,
  };

  clearSecretCacheForTests();
  __resetWhatsAppStateForTests();

  process.env.WHATSAPP_TOKEN = FAKE_WA_TOKEN;
  process.env.WHATSAPP_PHONE_NUMBER_ID = FAKE_PHONE_ID;
  process.env.WHATSAPP_WABA_ID = '3575237745976475';
  process.env.WHATSAPP_VERIFY_TOKEN = FAKE_VERIFY_TOKEN;
  process.env.WHATSAPP_APP_SECRET = FAKE_APP_SECRET;

  // --- Mocks 100% isolés (ZÉRO appel Meta réel, ZÉRO appel/écriture Monday réel) ---
  const graphCalls: Array<{ url: string; body: any }> = [];
  const mondayStatusUpdates: Array<{ boardId: string; itemId: string; status: string }> = [];
  const mondayUpdatesPosted: Array<{ itemId: string; body: string }> = [];

  // Faux tableaux Monday en mémoire :
  // - 5108574626 (Messages WhatsApp) : contient 33600000001, 33600000002, 33600000003 (+ une ligne Modèle ignorée)
  // - 5108574616 (Liste des Salariés) : contient 33600000003 et 33600000005 (uniquement dans 5108574616)
  // - 33600000099 : dans AUCUN des deux tableaux
  const fakeBoardMessages = [
    {
      id: 'MSG_TEMPLATE',
      name: 'Modèle Bienvenue',
      state: 'active',
      column_values: [
        { id: 'text_mm9e4qyw', text: '06 00 00 00 01' },
        { id: 'color_mm9epdm8', text: 'Modèle' },
      ],
    },
    {
      id: 'MSG_101',
      name: 'Envoi Test #1',
      state: 'active',
      column_values: [
        { id: 'text_mm9e4qyw', text: '06 00 00 00 01' },
        { id: 'color_mm9epdm8', text: 'Envoyé WhatsApp' },
      ],
    },
    {
      id: 'MSG_102',
      name: 'Envoi Test #2',
      state: 'active',
      column_values: [
        { id: 'text_mm9e4qyw', text: '+33 6 00 00 00 02' },
        { id: 'color_mm9epdm8', text: 'Envoyé WhatsApp' },
      ],
    },
    {
      id: 'MSG_103',
      name: 'Envoi Test #3',
      state: 'active',
      column_values: [
        { id: 'text_mm9e4qyw', text: '0033600000003' },
        { id: 'color_mm9epdm8', text: 'Envoyé WhatsApp' },
      ],
    },
  ];

  const fakeBoardSalaries = [
    {
      id: 'SAL_203',
      name: 'TEST SALARIE TROIS',
      state: 'active',
      column_values: [{ id: 'text_mm9esavp', text: '06 00 00 00 03' }],
    },
    {
      id: 'SAL_205',
      name: 'TEST SALARIE CINQ',
      state: 'active',
      column_values: [{ id: 'text_mm9esavp', text: '+33 (0)6 00 00 00 05' }],
    },
  ];

  let wamidSeq = 0;
  let simulateExpiredToken = false;

  __setWhatsAppTestDeps({
    fetchFn: (async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = String(url);
      const parsedBody = init?.body ? JSON.parse(String(init.body)) : {};
      graphCalls.push({ url: urlStr, body: parsedBody });

      if (simulateExpiredToken) {
        return new Response(
          JSON.stringify({
            error: { message: 'Error validating access token: Session has expired', code: 190, error_subcode: 463 },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (parsedBody.to === '33600000011') {
        return new Response(
          JSON.stringify({
            error: { message: 'Recipient phone number not in allowed list', code: 131030 },
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (parsedBody.template?.name === 'template_inexistant') {
        return new Response(
          JSON.stringify({
            error: { message: 'Template name does not exist in the translation', code: 132001 },
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      wamidSeq += 1;
      return new Response(
        JSON.stringify({
          messaging_product: 'whatsapp',
          messages: [{ id: `wamid.FAKE_${wamidSeq}` }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch,

    mondayGraphQLFn: (async (query: string, variables?: Record<string, unknown>) => {
      if (query.includes('change_multiple_column_values')) {
        const vals = JSON.parse(String(variables?.vals || '{}'));
        const label = vals?.color_mm9epdm8?.label || '';
        mondayStatusUpdates.push({
          boardId: String(variables?.boardId || ''),
          itemId: String(variables?.itemId || ''),
          status: label,
        });
        return { change_multiple_column_values: { id: String(variables?.itemId || '') } } as any;
      }

      const boardIds = Array.isArray(variables?.boardId) ? variables.boardId : [];
      if (boardIds.includes(BOARD_WHATSAPP_MESSAGES_ID)) {
        return { boards: [{ items_page: { items: fakeBoardMessages } }] } as any;
      }
      if (boardIds.includes(BOARD_SALARIES_ID)) {
        return { boards: [{ items_page: { items: fakeBoardSalaries } }] } as any;
      }
      return { boards: [{ items_page: { items: [] } }] } as any;
    }) as any,

    createItemUpdateFn: async (itemId: string, body: string) => {
      mondayUpdatesPosted.push({ itemId: String(itemId), body });
      return `upd_${mondayUpdatesPosted.length}`;
    },
  });

  const app = createApp();
  const server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const base = `http://127.0.0.1:${port}`;
  const authHeaders = {
    Authorization: `Bearer ${FAKE_VERIFY_TOKEN}`,
    'Content-Type': 'application/json',
  };

  try {
    // ------------------------------------------------------------------
    // 1. Envoi sortant vers 10 faux numéros (formats variés) -> hello_world / en_US
    // ------------------------------------------------------------------
    const tenFakeInputs = [
      '06 00 00 00 01',
      '+33 6 00 00 00 02',
      '0033600000003',
      '+33 (0)6 00 00 00 04',
      '06.00.00.00.05',
      '33600000006',
      '06-00-00-00-07',
      '0033 06 00 00 00 08',
      '+33600000009',
      '33600000010',
    ];
    const sentWamids: string[] = [];
    for (let i = 0; i < tenFakeInputs.length; i++) {
      const expectedE164 = `336000000${String(i + 1).padStart(2, '0')}`;
      const r = await fetch(`${base}/whatsapp/send`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ to: tenFakeInputs[i] }),
      });
      assert.equal(r.status, 200, `Fake send #${i + 1} must succeed`);
      const j = (await r.json()) as any;
      assert.equal(j.ok, true);
      assert.equal(j.to, expectedE164);
      assert.equal(j.templateName, 'hello_world');
      assert.equal(j.languageCode, 'en_US');
      assert.ok(j.messageId.startsWith('wamid.FAKE_'));
      sentWamids.push(j.messageId);
    }
    assert.equal(graphCalls.length, 10);
    assert.equal(graphCalls[0].body.template.name, 'hello_world');
    assert.equal(graphCalls[0].body.template.language.code, 'en_US');
    assert.equal(graphCalls[0].body.to, '33600000001');

    // ------------------------------------------------------------------
    // 2. Rejet numéro mal formaté (0 appel Meta) + Erreurs Meta #131030, #132001, #190
    // ------------------------------------------------------------------
    const badNumResp = await fetch(`${base}/whatsapp/send`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ to: '06 12 34' }),
    });
    assert.equal(badNumResp.status, 400);
    assert.equal(graphCalls.length, 10, 'Malformed number must never call Meta Graph API');

    const err131030 = await fetch(`${base}/whatsapp/send`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ to: '33600000011' }),
    });
    assert.equal(err131030.status, 400);
    const j131030 = (await err131030.json()) as any;
    assert.equal(j131030.metaErrorCode, 131030);
    assert.ok(j131030.error.includes('131030'));

    const err132001 = await fetch(`${base}/whatsapp/send`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ to: '33600000001', templateName: 'template_inexistant', languageCode: 'fr' }),
    });
    assert.equal(err132001.status, 400);
    const j132001 = (await err132001.json()) as any;
    assert.equal(j132001.metaErrorCode, 132001);
    assert.ok(j132001.error.includes('132001'));

    simulateExpiredToken = true;
    const err190 = await fetch(`${base}/whatsapp/send`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ to: '33600000001' }),
    });
    assert.equal(err190.status, 401);
    const j190 = (await err190.json()) as any;
    assert.equal(j190.metaErrorCode, 190);
    assert.ok(j190.error.includes('190'));
    simulateExpiredToken = false;

    // ------------------------------------------------------------------
    // 3. Webhooks POST /whatsapp-webhook signés en HMAC-SHA256
    // ------------------------------------------------------------------
    const postWebhook = async (payloadObj: Record<string, unknown>, customSig?: string) => {
      const raw = JSON.stringify(payloadObj);
      const sig = customSig ?? signMetaBody(raw);
      return fetch(`${base}/whatsapp-webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(sig ? { 'X-Hub-Signature-256': sig } : {}),
        },
        body: raw,
      });
    };

    // 3a. Signature invalide -> 403
    const badSigResp = await postWebhook({ object: 'whatsapp_business_account', entry: [] }, 'sha256=0000bad');
    assert.equal(badSigResp.status, 403);

    // 3b. Cycle sent -> delivered -> read (sur wamid.FAKE_1 -> MSG_101 dans 5108574626)
    const wamid1 = sentWamids[0];
    const mkStatusPayload = (id: string, recipientId: string, status: string, errors?: any[]) => ({
      object: 'whatsapp_business_account',
      entry: [{
        changes: [{
          field: 'messages',
          value: {
            statuses: [{ id, recipient_id: recipientId, status, ...(errors ? { errors } : {}) }],
          },
        }],
      }],
    });

    // Note : wamid1 est déjà à 'sent' en mémoire depuis sendWhatsAppTemplateMessage -> sent dupliqué ignoré
    assert.equal((await postWebhook(mkStatusPayload(wamid1, '33600000001', 'sent'))).status, 200);
    await waitForAsyncWebhookFlush();
    assert.equal(mondayStatusUpdates.length, 0, 'Duplicate sent status must be skipped');

    assert.equal((await postWebhook(mkStatusPayload(wamid1, '33600000001', 'delivered'))).status, 200);
    await waitForAsyncWebhookFlush();
    assert.deepEqual(mondayStatusUpdates[mondayStatusUpdates.length - 1], {
      boardId: BOARD_WHATSAPP_MESSAGES_ID,
      itemId: 'MSG_101',
      status: 'Reçu WhatsApp',
    });

    assert.equal((await postWebhook(mkStatusPayload(wamid1, '33600000001', 'read'))).status, 200);
    await waitForAsyncWebhookFlush();
    assert.deepEqual(mondayStatusUpdates[mondayStatusUpdates.length - 1], {
      boardId: BOARD_WHATSAPP_MESSAGES_ID,
      itemId: 'MSG_101',
      status: 'Lu WhatsApp',
    });
    const readUpdatesCount = mondayUpdatesPosted.filter((u) => u.itemId === 'MSG_101' && u.body.includes('lu')).length;
    assert.equal(readUpdatesCount, 1);

    // Régression read -> delivered refusée + doublon read sur même wamid refusé !
    const statusCountBefore = mondayStatusUpdates.length;
    const updCountBefore = mondayUpdatesPosted.length;
    assert.equal((await postWebhook(mkStatusPayload(wamid1, '33600000001', 'delivered'))).status, 200);
    assert.equal((await postWebhook(mkStatusPayload(wamid1, '33600000001', 'read'))).status, 200);
    await waitForAsyncWebhookFlush();
    assert.equal(mondayStatusUpdates.length, statusCountBefore, 'No status regression or duplicate read status');
    assert.equal(mondayUpdatesPosted.length, updCountBefore, 'No duplicate read Update posted on same wamid');

    // 3c. Statut failed (sur wamid.FAKE_2 -> MSG_102)
    const wamid2 = sentWamids[1];
    assert.equal(
      (await postWebhook(
        mkStatusPayload(wamid2, '33600000002', 'failed', [{ code: 131026, message: 'Message undeliverable' }])
      )).status,
      200
    );
    await waitForAsyncWebhookFlush();
    assert.deepEqual(mondayStatusUpdates[mondayStatusUpdates.length - 1], {
      boardId: BOARD_WHATSAPP_MESSAGES_ID,
      itemId: 'MSG_102',
      status: 'Échec WhatsApp',
    });
    assert.ok(
      mondayUpdatesPosted.some((u) => u.itemId === 'MSG_102' && u.body.includes('Message undeliverable')),
      'Failed status must post detail Update'
    );

    // 3d. Réponse entrante normale correspondant à 5108574626 (33600000001 -> MSG_101) + doublon même wamid
    const mkMsgPayload = (msgId: string, from: string, name: string, body: string) => ({
      object: 'whatsapp_business_account',
      entry: [{
        changes: [{
          field: 'messages',
          value: {
            contacts: [{ wa_id: from, profile: { name } }],
            messages: [{ id: msgId, from, type: 'text', text: { body } }],
          },
        }],
      }],
    });

    assert.equal(
      (await postWebhook(mkMsgPayload('wamid.IN_101', '33600000001', 'Agent Un', 'Bien reçu merci !'))).status,
      200
    );
    await waitForAsyncWebhookFlush();
    assert.equal(
      mondayUpdatesPosted.filter((u) => u.itemId === 'MSG_101' && u.body.includes('Bien reçu merci !')).length,
      1
    );

    // Doublon exact sur le même messageId wamid.IN_101 -> ignoré !
    assert.equal(
      (await postWebhook(mkMsgPayload('wamid.IN_101', '33600000001', 'Agent Un', 'Bien reçu merci !'))).status,
      200
    );
    await waitForAsyncWebhookFlush();
    assert.equal(
      mondayUpdatesPosted.filter((u) => u.itemId === 'MSG_101' && u.body.includes('Bien reçu merci !')).length,
      1,
      'Duplicate incoming wamid must NOT create a second Monday Update'
    );

    // 3e. Réponse entrante correspondant UNIQUEMENT à 5108574616 (33600000005 -> SAL_205)
    assert.equal(
      (await postWebhook(mkMsgPayload('wamid.IN_205', '33600000005', 'Salarié Cinq', 'Bonjour RH'))).status,
      200
    );
    await waitForAsyncWebhookFlush();
    assert.equal(
      mondayUpdatesPosted.filter((u) => u.itemId === 'SAL_205' && u.body.includes('Bonjour RH')).length,
      1,
      'Phone found only in 5108574616 must fall back to Salariés board Update'
    );

    // 3f. Réponse entrante d'un numéro inconnu (ni dans 5108574626 ni dans 5108574616 -> 33600000099)
    const updBeforeUnknown = mondayUpdatesPosted.length;
    assert.equal(
      (await postWebhook(mkMsgPayload('wamid.IN_999', '33600000099', 'Inconnu', 'Allo ?'))).status,
      200
    );
    await waitForAsyncWebhookFlush();
    assert.equal(mondayUpdatesPosted.length, updBeforeUnknown, 'Unknown phone must not write to Monday');
    const lastEvResp = await fetch(`${base}/whatsapp/last-event`, { headers: authHeaders });
    assert.equal(lastEvResp.status, 200);
    const lastEvJson = (await lastEvResp.json()) as any;
    assert.ok(JSON.stringify(lastEvJson).includes('wamid.IN_999'), 'Unknown payload must still be visible in /last-event');

    // 3g. Mot-clé STOP (33600000003 présent dans 5108574626 ET 5108574616) -> Opt-out + blocage renvoi !
    assert.equal(
      (await postWebhook(mkMsgPayload('wamid.IN_STOP', '33600000003', 'Salarié Trois', 'STOP'))).status,
      200
    );
    await waitForAsyncWebhookFlush();
    assert.ok(
      mondayStatusUpdates.some((u) => u.itemId === 'MSG_103' && u.status === 'Désinscrit (STOP)'),
      'STOP must update 5108574626 status to Désinscrit (STOP)'
    );
    assert.ok(
      mondayUpdatesPosted.some((u) => u.itemId === 'MSG_103' && u.body.includes('Opt-out')),
      'STOP must post Update on 5108574626'
    );
    assert.ok(
      mondayUpdatesPosted.some((u) => u.itemId === 'SAL_203' && u.body.includes('STOP')),
      'STOP must also post Update on 5108574616'
    );

    // Tentative de renvoi vers 33600000003 après STOP -> bloqué 409 Conflict sans appeler Meta !
    const graphCallsBeforeStopResend = graphCalls.length;
    const blockedResend = await fetch(`${base}/whatsapp/send`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ to: '06 00 00 00 03' }),
    });
    assert.equal(blockedResend.status, 409);
    assert.equal(graphCalls.length, graphCallsBeforeStopResend, 'Opted-out phone must NEVER call Meta Graph API');
  } finally {
    server.close();
    __resetWhatsAppStateForTests();
    clearSecretCacheForTests();
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});
