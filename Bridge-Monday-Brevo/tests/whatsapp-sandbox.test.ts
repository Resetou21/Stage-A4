import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { createApp } from '../src/index';
import { clearSecretCacheForTests } from '../src/config/secrets';
import {
  BOARD_SALARIES_ID,
  BOARD_WHATSAPP_MESSAGES_ID,
  PersistedWhatsAppState,
  WHATSAPP_WINDOW_24H_MS,
  __resetWhatsAppStateForTests,
  __setWhatsAppTestDeps,
  isValidWhatsAppE164,
  normalizeWhatsAppPhone,
} from '../src/services/whatsappService';

const FAKE_VERIFY_TOKEN = 'fake_verify_token_sandbox_999';
const FAKE_BRIDGE_SECRET = 'fake_bridge_api_secret_dedicated_999';
const FAKE_MONDAY_SIGNING = 'fake_monday_signing_secret_hub_test_999';
const FAKE_APP_SECRET = 'fake_meta_hmac_secret_sandbox_999';
const FAKE_WA_TOKEN = 'fake_graph_token_sandbox_999';
const FAKE_PHONE_ID = '1577238118800529';

function signMetaBody(rawBody: string, secret = FAKE_APP_SECRET): string {
  return `sha256=${crypto.createHmac('sha256', secret).update(Buffer.from(rawBody, 'utf8')).digest('hex')}`;
}

function makeFakeMondayJwt(signingSecret: string, userId = '99123', accountId = '30999'): string {
  const b64u = (obj: unknown) =>
    Buffer.from(JSON.stringify(obj), 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
  const header = b64u({ alg: 'HS256', typ: 'JWT' });
  const payload = b64u({
    dat: { user_id: userId, account_id: accountId },
    exp: Math.floor(Date.now() / 1000) + 600,
  });
  const sig = crypto
    .createHmac('sha256', signingSecret)
    .update(`${header}.${payload}`)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
  return `${header}.${payload}.${sig}`;
}

async function waitForAsyncWebhookFlush(ms = 60): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

function createInMemoryStorageAdapter() {
  const store = new Map<string, PersistedWhatsAppState>();
  return {
    store,
    adapter: {
      async get(key: string): Promise<PersistedWhatsAppState | null> {
        const val = store.get(key);
        return val ? JSON.parse(JSON.stringify(val)) : null;
      },
      async set(key: string, value: PersistedWhatsAppState): Promise<void> {
        store.set(key, JSON.parse(JSON.stringify(value)));
      },
    },
  };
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
    WHATSAPP_DRY_RUN: process.env.WHATSAPP_DRY_RUN,
    WHATSAPP_ALLOWED_RECIPIENTS: process.env.WHATSAPP_ALLOWED_RECIPIENTS,
    BRIDGE_API_SECRET: process.env.BRIDGE_API_SECRET,
    MONDAY_SIGNING_SECRET: process.env.MONDAY_SIGNING_SECRET,
  };

  clearSecretCacheForTests();
  __resetWhatsAppStateForTests();

  process.env.WHATSAPP_TOKEN = FAKE_WA_TOKEN;
  process.env.WHATSAPP_PHONE_NUMBER_ID = FAKE_PHONE_ID;
  process.env.WHATSAPP_WABA_ID = '3575237745976475';
  process.env.WHATSAPP_VERIFY_TOKEN = FAKE_VERIFY_TOKEN;
  process.env.WHATSAPP_APP_SECRET = FAKE_APP_SECRET;
  delete process.env.WHATSAPP_DRY_RUN;
  delete process.env.WHATSAPP_ALLOWED_RECIPIENTS;
  delete process.env.BRIDGE_API_SECRET;
  delete process.env.MONDAY_SIGNING_SECRET;

  const memStore = createInMemoryStorageAdapter();
  const graphCalls: Array<{ url: string; body: any }> = [];
  const mondayStatusUpdates: Array<{ boardId: string; itemId: string; status: string }> = [];
  const mondayUpdatesPosted: Array<{ itemId: string; body: string }> = [];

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

  const fakeBoardSalariesPage1 = [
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

  const fakeBoardSalariesPage2 = [
    {
      id: 'SAL_PAGE2_500',
      name: 'TEST SALARIE PAGE DEUX',
      state: 'active',
      column_values: [{ id: 'text_mm9esavp', text: '06 00 00 05 00' }],
    },
  ];

  let wamidSeq = 0;
  let simulateExpiredToken = false;

  __setWhatsAppTestDeps({
    storageAdapter: memStore.adapter,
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

      if (query.includes('next_items_page')) {
        if (variables?.cursor === 'SAL_CURSOR_2') {
          return { next_items_page: { cursor: null, items: fakeBoardSalariesPage2 } } as any;
        }
        return { next_items_page: { cursor: null, items: [] } } as any;
      }

      const boardIds = Array.isArray(variables?.boardId) ? variables.boardId : [];
      if (boardIds.includes(BOARD_WHATSAPP_MESSAGES_ID)) {
        return { boards: [{ items_page: { cursor: null, items: fakeBoardMessages } }] } as any;
      }
      if (boardIds.includes(BOARD_SALARIES_ID)) {
        return { boards: [{ items_page: { cursor: 'SAL_CURSOR_2', items: fakeBoardSalariesPage1 } }] } as any;
      }
      return { boards: [{ items_page: { cursor: null, items: [] } }] } as any;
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
    // 1. Envoi sortant vers 10 faux numéros (formats variés) -> hello_world / en_US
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
      assert.equal(j.type, 'template');
      assert.equal(j.to, expectedE164);
      assert.equal(j.templateName, 'hello_world');
      assert.equal(j.languageCode, 'en_US');
      assert.ok(j.messageId.startsWith('wamid.FAKE_'));
      sentWamids.push(j.messageId);
    }
    assert.equal(graphCalls.length, 10);

    // 2. Rejet numéro mal formaté (0 appel Meta) + Erreurs Meta #131030, #132001, #190
    const badNumResp = await fetch(`${base}/whatsapp/send`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ to: '06 12 34' }),
    });
    assert.equal(badNumResp.status, 400);
    assert.equal(graphCalls.length, 10);

    const err131030 = await fetch(`${base}/whatsapp/send`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ to: '33600000011' }),
    });
    assert.equal(err131030.status, 400);
    assert.equal(((await err131030.json()) as any).metaErrorCode, 131030);

    const err132001 = await fetch(`${base}/whatsapp/send`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ to: '33600000001', templateName: 'template_inexistant', languageCode: 'fr' }),
    });
    assert.equal(err132001.status, 400);
    assert.equal(((await err132001.json()) as any).metaErrorCode, 132001);

    simulateExpiredToken = true;
    const err190 = await fetch(`${base}/whatsapp/send`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ to: '33600000001' }),
    });
    assert.equal(err190.status, 401);
    assert.equal(((await err190.json()) as any).metaErrorCode, 190);
    simulateExpiredToken = false;

    // 3. Webhooks POST /whatsapp-webhook signés en HMAC-SHA256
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

    assert.equal((await postWebhook({ object: 'whatsapp_business_account', entry: [] }, 'sha256=0000bad')).status, 403);

    const wamid1 = sentWamids[0];
    const mkStatusPayload = (id: string, recipientId: string, status: string, errors?: any[]) => ({
      object: 'whatsapp_business_account',
      entry: [{ changes: [{ field: 'messages', value: { statuses: [{ id, recipient_id: recipientId, status, ...(errors ? { errors } : {}) }] } }] }],
    });

    assert.equal((await postWebhook(mkStatusPayload(wamid1, '33600000001', 'sent'))).status, 200);
    await waitForAsyncWebhookFlush();
    assert.equal(mondayStatusUpdates.length, 0);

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

    const statusCountBefore = mondayStatusUpdates.length;
    const updCountBefore = mondayUpdatesPosted.length;
    assert.equal((await postWebhook(mkStatusPayload(wamid1, '33600000001', 'delivered'))).status, 200);
    assert.equal((await postWebhook(mkStatusPayload(wamid1, '33600000001', 'read'))).status, 200);
    await waitForAsyncWebhookFlush();
    assert.equal(mondayStatusUpdates.length, statusCountBefore);
    assert.equal(mondayUpdatesPosted.length, updCountBefore);

    const wamid2 = sentWamids[1];
    assert.equal(
      (await postWebhook(mkStatusPayload(wamid2, '33600000002', 'failed', [{ code: 131026, message: 'Message undeliverable' }]))).status,
      200
    );
    await waitForAsyncWebhookFlush();
    assert.deepEqual(mondayStatusUpdates[mondayStatusUpdates.length - 1], {
      boardId: BOARD_WHATSAPP_MESSAGES_ID,
      itemId: 'MSG_102',
      status: 'Échec WhatsApp',
    });

    const mkMsgPayload = (msgId: string, from: string, name: string, body: string, extra?: { userId?: string; ts?: string }) => ({
      object: 'whatsapp_business_account',
      entry: [{
        changes: [{
          field: 'messages',
          value: {
            contacts: [{ wa_id: from, ...(extra?.userId ? { user_id: extra.userId } : {}), profile: { name } }],
            messages: [{ id: msgId, from, ...(extra?.userId ? { from_user_id: extra.userId } : {}), ...(extra?.ts ? { timestamp: extra.ts } : {}), type: 'text', text: { body } }],
          },
        }],
      }],
    });

    assert.equal((await postWebhook(mkMsgPayload('wamid.IN_101', '33600000001', 'Agent Un', 'Bien reçu merci !'))).status, 200);
    await waitForAsyncWebhookFlush();
    assert.equal(mondayUpdatesPosted.filter((u) => u.itemId === 'MSG_101' && u.body.includes('Bien reçu merci !')).length, 1);

    // Doublon wamid ignoré
    assert.equal((await postWebhook(mkMsgPayload('wamid.IN_101', '33600000001', 'Agent Un', 'Bien reçu merci !'))).status, 200);
    await waitForAsyncWebhookFlush();
    assert.equal(mondayUpdatesPosted.filter((u) => u.itemId === 'MSG_101' && u.body.includes('Bien reçu merci !')).length, 1);

    // Match 5108574616 page 1
    assert.equal((await postWebhook(mkMsgPayload('wamid.IN_205', '33600000005', 'Salarié Cinq', 'Bonjour RH'))).status, 200);
    await waitForAsyncWebhookFlush();
    assert.equal(mondayUpdatesPosted.filter((u) => u.itemId === 'SAL_205' && u.body.includes('Bonjour RH')).length, 1);

    // Match 5108574616 page 2 (pagination curseur next_items_page !)
    assert.equal((await postWebhook(mkMsgPayload('wamid.IN_PAGE2', '33600000500', 'Salarié Page2', 'Coucou page 2'))).status, 200);
    await waitForAsyncWebhookFlush();
    assert.equal(
      mondayUpdatesPosted.filter((u) => u.itemId === 'SAL_PAGE2_500' && u.body.includes('Coucou page 2')).length,
      1,
      'Pagination next_items_page must match employee on page 2 of 5108574616'
    );

    // Numéro inconnu
    const updBeforeUnknown = mondayUpdatesPosted.length;
    assert.equal((await postWebhook(mkMsgPayload('wamid.IN_999', '33600000099', 'Inconnu', 'Allo ?'))).status, 200);
    await waitForAsyncWebhookFlush();
    assert.equal(mondayUpdatesPosted.length, updBeforeUnknown);

    // Mot-clé STOP + blocage 409
    assert.equal((await postWebhook(mkMsgPayload('wamid.IN_STOP', '33600000003', 'Salarié Trois', 'STOP'))).status, 200);
    await waitForAsyncWebhookFlush();
    assert.ok(mondayStatusUpdates.some((u) => u.itemId === 'MSG_103' && u.status === 'Désinscrit (STOP)'));
    assert.ok(mondayUpdatesPosted.some((u) => u.itemId === 'SAL_203' && u.body.includes('STOP')));

    const graphCallsBeforeStopResend = graphCalls.length;
    const blockedResend = await fetch(`${base}/whatsapp/send`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ to: '06 00 00 00 03' }),
    });
    assert.equal(blockedResend.status, 409);
    assert.equal(((await blockedResend.json()) as any).errorCode, 'opted_out_stop');
    assert.equal(graphCalls.length, graphCallsBeforeStopResend);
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

test('WhatsApp 24h window, free-form text, SecureStorage restart persistence, v27.0 payloads, DRY_RUN, allowlist & BRIDGE_API_SECRET separation', async () => {
  const prevEnv = {
    WHATSAPP_TOKEN: process.env.WHATSAPP_TOKEN,
    WHATSAPP_PHONE_NUMBER_ID: process.env.WHATSAPP_PHONE_NUMBER_ID,
    WHATSAPP_WABA_ID: process.env.WHATSAPP_WABA_ID,
    WHATSAPP_VERIFY_TOKEN: process.env.WHATSAPP_VERIFY_TOKEN,
    WHATSAPP_APP_SECRET: process.env.WHATSAPP_APP_SECRET,
    WHATSAPP_DRY_RUN: process.env.WHATSAPP_DRY_RUN,
    WHATSAPP_ALLOWED_RECIPIENTS: process.env.WHATSAPP_ALLOWED_RECIPIENTS,
    BRIDGE_API_SECRET: process.env.BRIDGE_API_SECRET,
    MONDAY_SIGNING_SECRET: process.env.MONDAY_SIGNING_SECRET,
  };

  clearSecretCacheForTests();
  __resetWhatsAppStateForTests();

  process.env.WHATSAPP_TOKEN = FAKE_WA_TOKEN;
  process.env.WHATSAPP_PHONE_NUMBER_ID = FAKE_PHONE_ID;
  process.env.WHATSAPP_WABA_ID = '3575237745976475';
  process.env.WHATSAPP_VERIFY_TOKEN = FAKE_VERIFY_TOKEN;
  process.env.WHATSAPP_APP_SECRET = FAKE_APP_SECRET;
  process.env.BRIDGE_API_SECRET = FAKE_BRIDGE_SECRET;
  process.env.MONDAY_SIGNING_SECRET = FAKE_MONDAY_SIGNING;
  process.env.WHATSAPP_ALLOWED_RECIPIENTS = '06 48 84 91 41, 33600000077';
  delete process.env.WHATSAPP_DRY_RUN;

  const memStore = createInMemoryStorageAdapter();
  let fakeNowMs = Date.parse('2026-12-22T15:00:00.000Z');
  const graphCalls: Array<any> = [];

  const setupMocks = () => {
    __setWhatsAppTestDeps({
      storageAdapter: memStore.adapter,
      nowFn: () => fakeNowMs,
      fetchFn: (async (_url: string | URL | Request, init?: RequestInit) => {
        const parsed = init?.body ? JSON.parse(String(init.body)) : {};
        graphCalls.push(parsed);
        return new Response(
          JSON.stringify({ messaging_product: 'whatsapp', messages: [{ id: `wamid.LIVE_${graphCalls.length}` }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }) as typeof fetch,
      mondayGraphQLFn: (async () => ({ boards: [{ items_page: { cursor: null, items: [] } }] })) as any,
      createItemUpdateFn: async () => 'upd_noop',
    });
  };
  setupMocks();

  const app = createApp();
  const server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const base = `http://127.0.0.1:${port}`;

  const bridgeAuth = { Authorization: `Bearer ${FAKE_BRIDGE_SECRET}`, 'Content-Type': 'application/json' };
  const mondayJwt = makeFakeMondayJwt(FAKE_MONDAY_SIGNING);
  const hubJwtAuth = {
    Authorization: `Bearer ${mondayJwt}`,
    Origin: 'https://vbbad862eb2c1d8d8a932f2b363c3673c.cdn2.monday.app',
    'Content-Type': 'application/json',
  };

  try {
    // 1. Séparation BRIDGE_API_SECRET vs WHATSAPP_VERIFY_TOKEN
    //    - GET /whatsapp-webhook valide toujours avec WHATSAPP_VERIFY_TOKEN
    const verifyRes = await fetch(
      `${base}/whatsapp-webhook?hub.mode=subscribe&hub.verify_token=${FAKE_VERIFY_TOKEN}&hub.challenge=ch_ok`
    );
    assert.equal(verifyRes.status, 200);
    assert.equal(await verifyRes.text(), 'ch_ok');

    //    - WHATSAPP_VERIFY_TOKEN est maintenant REFUSÉ sur POST /whatsapp/send et GET /whatsapp/status !
    const verifyRejected = await fetch(`${base}/whatsapp/status?phone=33648849141`, {
      headers: { Authorization: `Bearer ${FAKE_VERIFY_TOKEN}` },
    });
    assert.equal(verifyRejected.status, 401, 'WHATSAPP_VERIFY_TOKEN must be rejected once BRIDGE_API_SECRET is set');

    //    - GET /whatsapp/health signale la séparation et les garde-fous sans exposer de secret
    const healthRes = await fetch(`${base}/whatsapp/health`);
    const healthJson = (await healthRes.json()) as any;
    assert.equal(healthJson.configured.bridgeApiSecret, true);
    assert.equal(healthJson.safeguards.apiSecretSeparated, true);
    assert.equal(healthJson.safeguards.allowlistActive, true);
    assert.equal(healthJson.safeguards.allowlistCount, 2);
    assert.equal(healthJson.safeguards.dryRun, false);

    // 2. Allowlist : numéro hors liste refusé 403 avant Meta
    const blockedAllow = await fetch(`${base}/whatsapp/send`, {
      method: 'POST',
      headers: hubJwtAuth,
      body: JSON.stringify({ to: '06 11 22 33 44', type: 'template' }),
    });
    assert.equal(blockedAllow.status, 403);
    assert.equal(((await blockedAllow.json()) as any).errorCode, 'recipient_not_allowlisted');
    assert.equal(graphCalls.length, 0);

    // 3. Fenêtre 24h fermée au départ -> GET /whatsapp/status renvoie template recommandé, type:"text" bloqué 422
    const stClosedRes = await fetch(`${base}/whatsapp/status?phone=06%2048%2084%2091%2041`, { headers: hubJwtAuth });
    assert.equal(stClosedRes.status, 200);
    const stClosed = (await stClosedRes.json()) as any;
    assert.equal(stClosed.phone, '33648849141');
    assert.equal(stClosed.windowOpen, false);
    assert.equal(stClosed.allowedByAllowlist, true);
    assert.equal(stClosed.recommendedMode, 'template');

    const textClosedRes = await fetch(`${base}/whatsapp/send`, {
      method: 'POST',
      headers: hubJwtAuth,
      body: JSON.stringify({ to: '33648849141', type: 'text', text: 'Test message libre avant réponse' }),
    });
    assert.equal(textClosedRes.status, 422);
    assert.equal(((await textClosedRes.json()) as any).errorCode, 'window_24h_closed');
    assert.equal(graphCalls.length, 0);

    // 4. Payload Meta v27.0 (avec user_id + from_user_id) ouvre la fenêtre 24h et la persiste
    const v27Payload = {
      object: 'whatsapp_business_account',
      entry: [{
        id: '3575237745976475',
        time: Math.floor(fakeNowMs / 1000),
        changes: [{
          field: 'messages',
          value: {
            messaging_product: 'whatsapp',
            contacts: [{ wa_id: '33648849141', user_id: 'FR.1234567890', profile: { name: 'Guillaume' } }],
            messages: [{
              id: 'wamid.V27_IN_1',
              from: '33648849141',
              from_user_id: 'FR.1234567890',
              timestamp: String(Math.floor(fakeNowMs / 1000)),
              type: 'text',
              text: { body: 'Salut, bien reçu !' },
            }],
          },
        }],
      }],
    };
    const rawV27 = JSON.stringify(v27Payload);
    const hookV27 = await fetch(`${base}/whatsapp-webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': signMetaBody(rawV27) },
      body: rawV27,
    });
    assert.equal(hookV27.status, 200);
    await waitForAsyncWebhookFlush();

    // Also send STOP for 33600000077 to verify persistence across restart
    const stopRaw = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [{
        changes: [{
          field: 'messages',
          value: {
            contacts: [{ wa_id: '33600000077', user_id: 'FR.77', profile: { name: 'Test Stop' } }],
            messages: [{ id: 'wamid.V27_STOP_77', from: '33600000077', from_user_id: 'FR.77', timestamp: String(Math.floor(fakeNowMs / 1000)), type: 'text', text: { body: 'STOP' } }],
          },
        }],
      }],
    });
    assert.equal(
      (await fetch(`${base}/whatsapp-webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': signMetaBody(stopRaw) },
        body: stopRaw,
      })).status,
      200
    );
    await waitForAsyncWebhookFlush();

    // 5. Simulation REDÉMARRAGE CONTENEUR (on vide la RAM, seul SecureStorage subsiste !)
    __resetWhatsAppStateForTests({ keepDeps: true });

    const stOpenAfterRestart = await (
      await fetch(`${base}/whatsapp/status?phone=33648849141`, { headers: hubJwtAuth })
    ).json() as any;
    assert.equal(stOpenAfterRestart.windowOpen, true, '24h window MUST survive container restart via SecureStorage');
    assert.equal(stOpenAfterRestart.recommendedMode, 'text');
    assert.ok(stOpenAfterRestart.remainingMinutes > 1400);

    const stStopAfterRestart = await (
      await fetch(`${base}/whatsapp/status?phone=33600000077`, { headers: hubJwtAuth })
    ).json() as any;
    assert.equal(stStopAfterRestart.optedOut, true, 'STOP opt-out MUST survive container restart via SecureStorage');
    assert.equal(stStopAfterRestart.recommendedMode, 'blocked_stop');

    // 6. Envoi texte libre réussi pendant la fenêtre 24h (via JWT Hub Global TEST !)
    const textOkRes = await fetch(`${base}/whatsapp/send`, {
      method: 'POST',
      headers: hubJwtAuth,
      body: JSON.stringify({ to: '06 48 84 91 41', type: 'text', text: 'Bonjour Guillaume, message libre réel !' }),
    });
    assert.equal(textOkRes.status, 200);
    const textOkJson = (await textOkRes.json()) as any;
    assert.equal(textOkJson.ok, true);
    assert.equal(textOkJson.type, 'text');
    assert.equal(textOkJson.to, '33648849141');
    assert.equal(graphCalls.length, 1);
    assert.equal(graphCalls[0].type, 'text');
    assert.equal(graphCalls[0].text.body, 'Bonjour Guillaume, message libre réel !');

    // 7. Mode WHATSAPP_DRY_RUN=true -> 0 appel Meta, retourne dryRun: true
    process.env.WHATSAPP_DRY_RUN = 'true';
    clearSecretCacheForTests();
    const dryRes = await fetch(`${base}/whatsapp/send`, {
      method: 'POST',
      headers: bridgeAuth,
      body: JSON.stringify({ to: '33648849141', type: 'text', text: 'Dry run test' }),
    });
    assert.equal(dryRes.status, 200);
    const dryJson = (await dryRes.json()) as any;
    assert.equal(dryJson.dryRun, true);
    assert.ok(dryJson.messageId.startsWith('wamid.DRY_RUN_'));
    assert.equal(graphCalls.length, 1, 'DRY_RUN must never call Meta Graph API');
    delete process.env.WHATSAPP_DRY_RUN;
    clearSecretCacheForTests();

    // 8. Expiration fenêtre 24h (T + 24h + 1 min) -> re-bloquée 422
    fakeNowMs += WHATSAPP_WINDOW_24H_MS + 60_000;
    const stExpired = await (
      await fetch(`${base}/whatsapp/status?phone=33648849141`, { headers: hubJwtAuth })
    ).json() as any;
    assert.equal(stExpired.windowOpen, false);
    assert.equal(stExpired.recommendedMode, 'template');

    const textExpiredRes = await fetch(`${base}/whatsapp/send`, {
      method: 'POST',
      headers: hubJwtAuth,
      body: JSON.stringify({ to: '33648849141', type: 'text', text: 'Trop tard après 24h' }),
    });
    assert.equal(textExpiredRes.status, 422);
    assert.equal(((await textExpiredRes.json()) as any).errorCode, 'window_24h_closed');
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
