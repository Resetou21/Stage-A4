import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createApp } from '../src/index';
import { buildPlanActionRecapHtml } from '../src/routes/planActionRecap';
import { isNonTranslatableSegment, translateBatchTexts } from '../src/routes/baseDocNotify';
import {
  DEFAULT_RESPONSABLE_TEAMS,
  getMarketInfoForSectorDay,
  getOrderModeForSector,
  isCallWindowOpenFromMinutes,
  matchesSiteCreneau,
  resolveAgentsForSector,
} from '../src/routes/sanitairePublic';
import { clearSecretCacheForTests } from '../src/config/secrets';
import { isAllowedFacilityOrigin, createRateLimiter } from '../src/middleware/security';
import { analyzeEmailTags } from '../src/routes/chantiersEmailSanitizer';
import {
  stepDelayToMs,
  dedupeGroupMembers,
  computeCampaignStats,
  ensureInterlocuteurPresetsSeeded,
  loadParcoursList,
  loadCampaignsList,
  saveCampaignsList,
  saveGroupsList,
  acquireDistributedLock,
  releaseDistributedLock,
  DYNAMIC_CLIENTS_GROUP_ID,
} from '../src/services/prospectionStore';
import {
  fetchBrevoBlockedEntries,
  fetchBrevoCampaignEventsByTag,
  invalidateBrevoBlacklistCache,
  invalidateCampaignEventsCache,
  isRetryableBrevoStatus,
  sendTransactionalTemplateEmail,
} from '../src/services/brevo';

test('CORS whitelist accepts exact Groupe Facility origins and rejects third-party Monday apps', () => {
  assert.equal(isAllowedFacilityOrigin('https://v298446e1525d36d3d322f957b4290909.cdn2.monday.app'), true);
  assert.equal(isAllowedFacilityOrigin('https://vbbad862eb2c1d8d8a932f2b363c3673c.cdn2.monday.app'), true);
  assert.equal(isAllowedFacilityOrigin('https://groupefacility.monday.com'), true);
  assert.equal(isAllowedFacilityOrigin('http://localhost:5173'), true);

  assert.equal(isAllowedFacilityOrigin('https://evil123.cdn2.monday.app'), false);
  assert.equal(isAllowedFacilityOrigin('https://othercompany.monday.com'), false);
  assert.equal(isAllowedFacilityOrigin('https://attacker.example.com'), false);
  assert.equal(isAllowedFacilityOrigin(undefined), false);
});

test('analyzeEmailTags splits glued Woneet emails cleanly and preserves human edge cases', () => {
  const res1 = analyzeEmailTags([
    'christina.cossade@saint-nazaire.leclerc\nmanuella.cathelinais@saint-nazaire.leclerc',
  ]);
  assert.equal(res1.needsUpdate, true);
  assert.deepEqual(res1.cleanedLabels, [
    'christina.cossade@saint-nazaire.leclerc',
    'manuella.cathelinais@saint-nazaire.leclerc',
  ]);

  const res2 = analyzeEmailTags(['contact@alphore.fr;  jean@alphore.fr , contact@alphore.fr']);
  assert.equal(res2.needsUpdate, true);
  assert.deepEqual(res2.cleanedLabels, ['contact@alphore.fr', 'jean@alphore.fr']);

  const res3 = analyzeEmailTags(['clean@facility.fr']);
  assert.equal(res3.needsUpdate, false);
  assert.deepEqual(res3.cleanedLabels, ['clean@facility.fr']);

  // Human non-email entries MUST NEVER be deleted
  const res4 = analyzeEmailTags(['/', 'baron.scales.fr']);
  assert.equal(res4.needsUpdate, false);
  assert.deepEqual(res4.cleanedLabels, ['/', 'baron.scales.fr']);
  assert.deepEqual(res4.invalidTagsPreserved, ['/', 'baron.scales.fr']);
});

test('stepDelayToMs converts days, weeks and months accurately', () => {
  const day = 24 * 60 * 60 * 1000;
  assert.equal(stepDelayToMs(0, 'days'), 0);
  assert.equal(stepDelayToMs(7, 'days'), 7 * day);
  assert.equal(stepDelayToMs(2, 'weeks'), 14 * day);
  assert.equal(stepDelayToMs(1, 'months'), 30 * day);
  assert.equal(stepDelayToMs(-5, 'days'), 0);
});

test('createRateLimiter blocks bursts with HTTP 429 and Retry-After', () => {
  const limiter = createRateLimiter({ name: 'test_burst', windowMs: 60_000, maxRequests: 2 });
  let nextCount = 0;
  let lastStatus = 0;
  let retryAfter = '';

  const makeReq = () => ({ method: 'POST', path: '/test', headers: {}, ip: '10.0.0.1', socket: {} }) as any;
  const makeRes = () => ({
    setHeader(k: string, v: string) {
      if (k.toLowerCase() === 'retry-after') retryAfter = v;
    },
    status(code: number) {
      lastStatus = code;
      return { json: () => ({}) };
    },
  }) as any;

  limiter(makeReq(), makeRes(), () => nextCount++);
  limiter(makeReq(), makeRes(), () => nextCount++);
  limiter(makeReq(), makeRes(), () => nextCount++);

  assert.equal(nextCount, 2);
  assert.equal(lastStatus, 429);
  assert.ok(Number(retryAfter) >= 1);
});

test('HTTP security middleware & offline QR pages integration test', async () => {
  const prevSecret = process.env.WHATSAPP_APP_SECRET;
  process.env.WHATSAPP_APP_SECRET = 'test_meta_secret_12345';

  const app = createApp();
  const server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. /health public + security headers
    const rHealth = await fetch(`${base}/health`);
    assert.equal(rHealth.status, 200);
    assert.equal(rHealth.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(rHealth.headers.get('x-frame-options'), 'DENY');
    assert.equal(rHealth.headers.get('x-powered-by'), null);

    // 2. Unauthenticated internal route blocked
    const rUnauth = await fetch(`${base}/api/brevo/insights`);
    assert.equal(rUnauth.status, 401);

    // 3. Third-party Monday origin blocked
    const rEvil = await fetch(`${base}/api/brevo/insights`, {
      headers: { Origin: 'https://evil999.cdn2.monday.app' },
    });
    assert.equal(rEvil.status, 401);
    assert.equal(rEvil.headers.get('access-control-allow-origin'), null);

    // 4. Sensitive WhatsApp routes strictly require Bearer token
    const rWaSend = await fetch(`${base}/whatsapp/send`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://v298446e1525d36d3d322f957b4290909.cdn2.monday.app',
      },
      body: JSON.stringify({ to: '33600000000' }),
    });
    assert.equal(rWaSend.status, 401);

    const rWaLast = await fetch(`${base}/whatsapp/last-event`);
    assert.equal(rWaLast.status, 401);

    // 5. Meta HMAC X-Hub-Signature-256 verification
    const rawBody = JSON.stringify({ object: 'whatsapp_business_account', entry: [] });
    const badSig = await fetch(`${base}/whatsapp-webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': 'sha256=deadbeef' },
      body: rawBody,
    });
    assert.equal(badSig.status, 403);

    const validHex = crypto.createHmac('sha256', 'test_meta_secret_12345').update(rawBody).digest('hex');
    const goodSig = await fetch(`${base}/whatsapp-webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': `sha256=${validHex}` },
      body: rawBody,
    });
    assert.equal(goodSig.status, 200);

    // 6. Public QR mobile pages include offline resilience queue
    const rSan = await fetch(`${base}/sanitaire`);
    assert.equal(rSan.status, 200);
    assert.equal(rSan.headers.get('x-frame-options'), 'SAMEORIGIN');
    const sanHtml = await rSan.text();
    assert.ok(sanHtml.includes('gf_sanitaire_offline_queue_v1'));
    assert.ok(sanHtml.includes('/\\s{2,}/g'), 'Client regex must preserve \\s inside template literal');
    assert.ok(!sanHtml.includes('/s{2,}/g'), 'Unescaped \\s must never turn into literal s');
    assert.ok(sanHtml.includes('id="tourStartCard"'));
    assert.ok(sanHtml.includes('id="btnStartNextSite"'));
    assert.ok(sanHtml.includes('id="tourMarketBox"'));
    assert.ok(sanHtml.includes('id="marketBox"'));
    assert.ok(sanHtml.includes('id="btnLang"'));
    assert.ok(sanHtml.includes('id="siteCallCard"'));
    assert.ok(sanHtml.includes('id="fermeCallBox"'));
    assert.ok(!sanHtml.includes('id="seasonSelectMount"'), 'Mobile must NOT show Hiver/Été select');
    assert.ok(!sanHtml.includes('id="dirSelectMount"'), 'Mobile must NOT show direction select');
    assert.ok(!sanHtml.includes('Mode TEST'), 'Mobile topbar must not display Mode TEST');
    assert.ok(!sanHtml.includes('rapport client (TEST)'), 'Mobile report button must not display (TEST)');

    const rTrousse = await fetch(`${base}/trousse`);
    assert.equal(rTrousse.status, 200);
    const trousseHtml = await rTrousse.text();
    assert.ok(trousseHtml.includes('gf_trousse_offline_queue_v1'));
  } finally {
    server.close();
    if (prevSecret === undefined) delete process.env.WHATSAPP_APP_SECRET;
    else process.env.WHATSAPP_APP_SECRET = prevSecret;
  }
});

test('dedupeGroupMembers merges duplicate emails and computeCampaignStats tracks Brevo KPIs cleanly', () => {
  const deduped = dedupeGroupMembers([
    { id: '1', email: 'Jean.Durand@Client.FR ', name: 'Jean Durand', company: 'Site A' },
    { id: '2', email: 'jean.durand@client.fr', company: 'Site B', phone: '0600000000' },
    { id: '3', email: 'invalide', name: 'Bad' },
  ]);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].email, 'jean.durand@client.fr');
  assert.equal(deduped[0].company, 'Site A · Site B');
  assert.equal(deduped[0].phone, '0600000000');

  const stats = computeCampaignStats(
    {
      'a@test.fr': {
        email: 'a@test.fr',
        goActive: false,
        delivered: true,
        opened: true,
        clicked: true,
        stepStates: { s1: { stepId: 's1', templateId: 9, status: 'clicked', openCount: 2, clickCount: 1 } },
      },
      'b@test.fr': {
        email: 'b@test.fr',
        goActive: false,
        delivered: true,
        opened: true,
        appleMppOpened: true,
        stepStates: { s1: { stepId: 's1', templateId: 9, status: 'opened', openCount: 1, clickCount: 0 } },
      },
      'c@test.fr': {
        email: 'c@test.fr',
        goActive: false,
        unsubscribed: true,
        stepStates: { s1: { stepId: 's1', templateId: 9, status: 'sent', openCount: 0, clickCount: 0 } },
      },
      // Contact déjà blacklisté avant l'envoi (jamais envoyé sur cette campagne) => ne doit PAS gonfler les désinscriptions !
      'd@test.fr': {
        email: 'd@test.fr',
        goActive: false,
        unsubscribed: true,
        stepStates: {},
      },
    },
    {
      'c@test.fr': { email: 'c@test.fr', reason: 'unsubscribed', at: '2026-12-17T00:00:00Z' },
      'd@test.fr': { email: 'd@test.fr', reason: 'unsubscribed', at: 'brevo-blacklist' },
    }
  );
  assert.deepEqual(stats, {
    total: 4,
    sent: 3,
    delivered: 3,
    opened: 2,
    totalOpens: 3,
    appleMppOpens: 1,
    clicked: 1,
    totalClicks: 1,
    unsubscribed: 1,
    spamComplaints: 0,
    bounced: 0,
    softBounces: 0,
    hardBounces: 0,
  });
});

test('ensureInterlocuteurPresetsSeeded creates shared parcours + 2 separate campaigns once only (idempotent)', async () => {
  const localDbPath = path.resolve(process.cwd(), 'local-secure-storage.db.json');
  try {
    if (fs.existsSync(localDbPath)) fs.unlinkSync(localDbPath);
  } catch {
    // ignore
  }
  try {
    await ensureInterlocuteurPresetsSeeded();
    const parcours = await loadParcoursList(true);
    const campaigns = await loadCampaignsList(true);

    const shared = parcours.find((p) => p.id === 'parcours_interlocuteur');
    assert.ok(shared, 'Shared Interlocuteur parcours must be created');
    assert.equal(shared.folder, 'Onboarding & Clients');

    const c1 = campaigns.find((c) => c.id === 'camp_nouvel_interlocuteur');
    const c2 = campaigns.find((c) => c.id === 'camp_changement_interlocuteur');
    assert.ok(c1, 'Nouvel interlocuteur campaign must be created');
    assert.ok(c2, 'Changement d interlocuteur campaign must be created');
    assert.equal(c1.parcoursId, shared.id);
    assert.equal(c2.parcoursId, shared.id);
    assert.notEqual(c1.id, c2.id);

    // Supprimer une des 2 campagnes et relancer : ne doit JAMAIS la recréer !
    await saveCampaignsList(campaigns.filter((c) => c.id !== 'camp_changement_interlocuteur'));
    await ensureInterlocuteurPresetsSeeded();
    const after = await loadCampaignsList(true);
    assert.equal(after.some((c) => c.id === 'camp_changement_interlocuteur'), false);

    // saveGroupsList conserve les ajouts manuels/Excel sur Clients actifs sans stocker les lignes live 1976599627
    const savedGroups = await saveGroupsList([
      {
        id: DYNAMIC_CLIENTS_GROUP_ID,
        name: 'Clients actifs (Tableau complet chantier)',
        kind: 'dynamic_clients',
        members: [
          { id: '1:live@client.fr', email: 'live@client.fr', sourceBoardId: '1976599627', company: 'Chantier Live' },
          { id: 'manual@externe.fr', email: 'manual@externe.fr', name: 'M. Externe', company: 'Hors Tableau' },
        ],
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ]);
    const dyn = savedGroups.find((g) => g.id === DYNAMIC_CLIENTS_GROUP_ID);
    assert.ok(dyn);
    assert.equal(dyn.members.length, 1);
    assert.equal(dyn.members[0].email, 'manual@externe.fr');
  } finally {
    try {
      if (fs.existsSync(localDbPath)) fs.unlinkSync(localDbPath);
    } catch {
      // ignore
    }
  }
});

test('distributed lease lock prevents concurrent execution, checks owner token, and auto-expires', async () => {
  const localDbPath = path.resolve(process.cwd(), 'local-secure-storage.db.json');
  try {
    if (fs.existsSync(localDbPath)) fs.unlinkSync(localDbPath);
  } catch {
    // ignore
  }
  try {
    const lease1 = await acquireDistributedLock('launch_camp_test_lock', 30_000);
    assert.ok(lease1, 'First caller must acquire distributed lock');

    // Concurrent caller on same key must be rejected
    const lease2 = await acquireDistributedLock('launch_camp_test_lock', 30_000);
    assert.equal(lease2, null, 'Second concurrent caller must be blocked while lease is active');

    // Forged owner token must NOT release lease1
    await releaseDistributedLock({ ...lease1, token: 'wrong_owner_token' });
    const lease3 = await acquireDistributedLock('launch_camp_test_lock', 30_000);
    assert.equal(lease3, null, 'Lock must remain held after wrong-token release attempt');

    // Valid release frees lock immediately for next chunk
    await releaseDistributedLock(lease1);
    const lease4 = await acquireDistributedLock('launch_camp_test_lock', 1_000);
    assert.ok(lease4, 'Next sequential chunk must acquire lock immediately after release');

    // Auto-expiry after TTL (crashed instance safety)
    await new Promise((r) => setTimeout(r, 1_050));
    const lease5 = await acquireDistributedLock('launch_camp_test_lock', 5_000);
    assert.ok(lease5, 'Expired lock must self-heal automatically');
    await releaseDistributedLock(lease5);
  } finally {
    try {
      if (fs.existsSync(localDbPath)) fs.unlinkSync(localDbPath);
    } catch {
      // ignore
    }
  }
});

test('fetchBrevoBlockedEntries merges /contacts blacklist and /smtp/blockedContacts preserving reason', async () => {
  const prevFetch = global.fetch;
  const prevKey = process.env.BREVO_API_KEY;
  process.env.BREVO_API_KEY = 'test_brevo_key_mock';
  invalidateBrevoBlacklistCache();

  const seenUrls: string[] = [];
  global.fetch = (async (input: any) => {
    const url = String(input);
    seenUrls.push(url);
    if (url.includes('/v3/contacts?')) {
      return new Response(
        JSON.stringify({
          contacts: [
            { email: 'Unsub@Client.fr', emailBlacklisted: true, modifiedAt: '2026-12-10T10:00:00Z' },
            { email: 'active@client.fr', emailBlacklisted: false },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (url.includes('/v3/smtp/blockedContacts?')) {
      assert.ok(url.includes('limit=100'), 'Brevo /smtp/blockedContacts max limit must be <= 100');
      return new Response(
        JSON.stringify({
          contacts: [
            // Déjà unsubscribed dans /contacts => ne doit JAMAIS être rétrogradé en hard_bounce
            { email: 'unsub@client.fr', reason: { code: 'hardBounce' }, blockedAt: '2026-12-17T16:00:00Z' },
            // Hard bounce pur hors base /contacts
            { email: 'bounce@client.fr', reason: { code: 'hardBounce' }, blockedAt: '2026-12-17T16:12:00Z' },
            // Désinscription transactionnelle hors base /contacts
            { email: 'transac-unsub@client.fr', reason: { code: 'unsubscribedViaEmail' }, blockedAt: '2026-12-04T09:00:00Z' },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;

  try {
    const map = await fetchBrevoBlockedEntries(true);
    assert.equal(map.size, 3);
    assert.equal(map.get('unsub@client.fr')?.reason, 'unsubscribed');
    assert.equal(map.get('bounce@client.fr')?.reason, 'hard_bounce');
    assert.equal(map.get('transac-unsub@client.fr')?.reason, 'unsubscribed');
    assert.equal(map.has('active@client.fr'), false);
    assert.ok(seenUrls.some((u) => u.includes('/v3/smtp/blockedContacts?limit=100')));
  } finally {
    global.fetch = prevFetch;
    invalidateBrevoBlacklistCache();
    if (prevKey === undefined) delete process.env.BREVO_API_KEY;
    else process.env.BREVO_API_KEY = prevKey;
  }
});

test('sendTransactionalTemplateEmail retries once on 429/503 only and never retries 400', async () => {
  assert.equal(isRetryableBrevoStatus(429), true);
  assert.equal(isRetryableBrevoStatus(502), true);
  assert.equal(isRetryableBrevoStatus(503), true);
  assert.equal(isRetryableBrevoStatus(504), true);
  assert.equal(isRetryableBrevoStatus(400), false);
  assert.equal(isRetryableBrevoStatus(401), false);
  assert.equal(isRetryableBrevoStatus(500), false);

  const prevFetch = global.fetch;
  const prevKey = process.env.BREVO_API_KEY;
  process.env.BREVO_API_KEY = 'test_brevo_key_mock';

  let smtpCalls = 0;
  global.fetch = (async (input: any) => {
    const url = String(input);
    if (url.includes('/smtp/templates')) {
      return new Response(JSON.stringify({ templates: [] }), { status: 200 });
    }
    if (url.includes('/smtp/email')) {
      smtpCalls++;
      if (smtpCalls === 1) {
        return new Response(JSON.stringify({ code: 'rate_limit', message: 'Too many requests' }), {
          status: 429,
          headers: { 'retry-after': '0' },
        });
      }
      return new Response(JSON.stringify({ messageId: '<msg-ok-retry@brevo>' }), { status: 201 });
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;

  try {
    const res = await sendTransactionalTemplateEmail({
      toEmail: 'client@example.fr',
      templateId: 12,
      params: { PRENOM: 'Jean' },
      boardId: '0',
      itemId: '0',
    });
    assert.equal(res.messageId, '<msg-ok-retry@brevo>');
    assert.equal(smtpCalls, 2, '429 must trigger exactly 1 retry');

    // Now test 400 => MUST NOT retry
    smtpCalls = 0;
    global.fetch = (async (input: any) => {
      const url = String(input);
      if (url.includes('/smtp/templates')) {
        return new Response(JSON.stringify({ templates: [] }), { status: 200 });
      }
      if (url.includes('/smtp/email')) {
        smtpCalls++;
        return new Response(JSON.stringify({ code: 'invalid_parameter', message: 'Bad email' }), { status: 400 });
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;

    await assert.rejects(
      () =>
        sendTransactionalTemplateEmail({
          toEmail: 'bad',
          templateId: 12,
          params: {},
          boardId: '0',
          itemId: '0',
        }),
      /400/
    );
    assert.equal(smtpCalls, 1, 'HTTP 400 must never be retried');
  } finally {
    global.fetch = prevFetch;
    if (prevKey === undefined) delete process.env.BREVO_API_KEY;
    else process.env.BREVO_API_KEY = prevKey;
  }
});

test('fetchBrevoCampaignEventsByTag tracks sentByStep per step tag and ignores test:true events', async () => {
  const prevFetch = global.fetch;
  const prevKey = process.env.BREVO_API_KEY;
  process.env.BREVO_API_KEY = 'test_brevo_key_mock';
  invalidateCampaignEventsCache('camp_interloc_test');

  global.fetch = (async (input: any) => {
    const url = String(input);
    if (url.includes('/smtp/statistics/events')) {
      return new Response(
        JSON.stringify({
          events: [
            {
              email: 'durand@client.fr',
              event: 'delivered',
              tag: 'board:0,item:0,camp:camp_interloc_test,step:st_interloc_1',
              messageId: '<m1>',
              date: '2026-12-21T08:00:00Z',
            },
            {
              email: 'durand@client.fr',
              event: 'requests',
              tag: 'board:0,item:0,camp:camp_interloc_test,step:st_interloc_2',
              messageId: '<m2>',
              date: '2026-12-28T08:00:00Z',
            },
            {
              email: 'test@facility.fr',
              event: 'delivered',
              tag: 'test:true,camp:camp_interloc_test,step:st_interloc_1',
              messageId: '<m-test>',
              date: '2026-12-21T07:50:00Z',
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    return new Response('{}', { status: 404 });
  }) as typeof fetch;

  try {
    const ev = await fetchBrevoCampaignEventsByTag('camp_interloc_test', true);
    assert.equal(ev.sentEmails.has('durand@client.fr'), true);
    assert.equal(ev.sentEmails.has('test@facility.fr'), false);
    assert.equal(ev.sentByStep['st_interloc_1']?.has('durand@client.fr'), true);
    assert.equal(ev.sentByStep['st_interloc_2']?.has('durand@client.fr'), true);
    assert.equal(ev.sentByStep['st_interloc_3'], undefined);
  } finally {
    global.fetch = prevFetch;
    invalidateCampaignEventsCache('camp_interloc_test');
    if (prevKey === undefined) delete process.env.BREVO_API_KEY;
    else process.env.BREVO_API_KEY = prevKey;
  }
});

test('buildPlanActionRecapHtml renders Group/1-to-1 recap cleanly, Outlook-safe header, PDF badges and escapes HTML', () => {
  const html = buildPlanActionRecapHtml({
    targetName: 'Stéphanie MOREAU',
    isGroup: false,
    service: 'Magasin',
    frequence: 'Mensuel',
    prochainPoint: '2026-12-28',
    senderName: 'Vincent RIVIÈRE',
    introMessage: 'Bonjour Stéphanie,\nVoici ton récapitulatif.',
    meetingNotes: 'Point stocks <urgent> & revalorisations',
    pointAttachments: [{ name: 'Compte_rendu_magasin.pdf' }],
    openActions: [
      {
        name: 'Consultation fournisseurs',
        avancement: 'Solliciter 3 fournisseurs',
        statut: 'En cours',
        priorite: 'Haute',
        echeance: '2026-12-21',
        isOverdue: false,
        attachments: [{ name: 'Tarifs_2027.pdf' }],
      },
    ],
  });
  assert.ok(html.includes('bgcolor="#1B4565"'));
  assert.ok(html.includes('Bonjour Stéphanie,<br/>Voici ton récapitulatif.'));
  assert.ok(html.includes('Stéphanie MOREAU'));
  assert.ok(html.includes('Consultation fournisseurs'));
  assert.ok(html.includes('Tarifs_2027.pdf'));
  assert.ok(html.includes('Compte_rendu_magasin.pdf'));
  assert.ok(html.includes('28/12/2026'));
  assert.ok(html.includes('&lt;urgent&gt;'));
  assert.ok(!html.includes('<urgent>'));
});

test('translateBatchTexts preserves refs/brands/pagination, deduplicates blocks, and falls back 1-by-1 if newline alignment breaks', async () => {
  assert.equal(isNonTranslatableSegment('PR-QUA0001'), true);
  assert.equal(isNonTranslatableSegment('21/12/2026'), true);
  assert.equal(isNonTranslatableSegment('page 2/8'), true);
  assert.equal(isNonTranslatableSegment('GROUPE FACILITY'), true);
  assert.equal(isNonTranslatableSegment('Porter des gants de protection'), false);

  let calls = 0;
  // Cas 1 : batch \n propre avec dédoublonnage
  const out1 = await translateBatchTexts(
    ['PR-QUA0001', 'Porter des gants', 'Porter des gants', 'Rincer immédiatement', 'page 2/8'],
    'en',
    async (chunk) => {
      calls++;
      return chunk
        .split('\n')
        .map((s) => `[EN] ${s}`)
        .join('\n');
    }
  );
  assert.equal(calls, 1);
  assert.deepEqual(out1, [
    'PR-QUA0001',
    '[EN] Porter des gants',
    '[EN] Porter des gants',
    '[EN] Rincer immédiatement',
    'page 2/8',
  ]);

  // Cas 2 : nombre de lignes altéré -> repli automatique 1-par-1 sans jamais décaler les blocs
  let fallbackCalls = 0;
  const out2 = await translateBatchTexts(['Ligne A', 'Ligne B', 'Ligne C'], 'ar', async (chunk) => {
    fallbackCalls++;
    if (chunk.includes('\n')) return 'SINGLE_MERGED_LINE';
    return `[AR] ${chunk}`;
  });
  assert.equal(fallbackCalls, 4); // 1 batch échoué + 3 replis individuels
  assert.deepEqual(out2, ['[AR] Ligne A', '[AR] Ligne B', '[AR] Ligne C']);
});

test('Sanitaire V2 helpers match market days and Matin / Après-midi creneaux accurately', () => {
  const cfg = {
    sectorMarketDays: {
      Pornichet: { days: ['mer', 'sam'] as Array<'mer' | 'sam'>, note: 'Marché des Halles avant 8h30' },
      'Saint-Nazaire': { days: ['mar', 'ven', 'dim'] as Array<'mar' | 'ven' | 'dim'>, note: '' },
    },
  };
  assert.deepEqual(getMarketInfoForSectorDay(cfg, 'Pornichet', 'mer'), {
    isMarketDay: true,
    note: 'Marché des Halles avant 8h30',
  });
  assert.equal(getMarketInfoForSectorDay(cfg, 'Pornichet', 'lun'), null);
  assert.deepEqual(getMarketInfoForSectorDay(cfg, 'Saint-Nazaire', 'dim'), {
    isMarketDay: true,
    note: '',
  });
  assert.equal(getMarketInfoForSectorDay(cfg, 'Trignac', 'mer'), null);

  assert.equal(matchesSiteCreneau('Matin', 'Matin'), true);
  assert.equal(matchesSiteCreneau('Matin + Après-midi', 'Matin'), true);
  assert.equal(matchesSiteCreneau('Après-midi', 'Matin'), false);
  assert.equal(matchesSiteCreneau('Après-midi', 'Après-midi'), true);
  assert.equal(matchesSiteCreneau('Matin + Après-midi', 'Après-midi'), true);
  assert.equal(matchesSiteCreneau('Matin', 'Après-midi'), false);
  assert.equal(matchesSiteCreneau('Matin', 'all'), true);
  assert.equal(matchesSiteCreneau('Après-midi', ''), true);

  // Parcours libre par défaut sur Saint-Nazaire, guidé sur les autres secteurs (avec surcharge possible)
  assert.equal(getOrderModeForSector({ sectorOrderMode: {} }, 'Saint-Nazaire'), 'free');
  assert.equal(getOrderModeForSector({ sectorOrderMode: {} }, 'Pornichet'), 'ordered');
  assert.equal(getOrderModeForSector({ sectorOrderMode: { Pornichet: 'free' } }, 'Pornichet'), 'free');
  assert.equal(getOrderModeForSector({ sectorOrderMode: { 'Saint-Nazaire': 'ordered' } }, 'Saint-Nazaire'), 'ordered');

  // Règle d'appel obligatoire à partir de 08h00 (480 min)
  assert.equal(isCallWindowOpenFromMinutes(7 * 60 + 59), false);
  assert.equal(isCallWindowOpenFromMinutes(8 * 60), true);
  assert.equal(isCallWindowOpenFromMinutes(14 * 60 + 30), true);

  // Listes par Responsable de secteur (Émilie pré-configurée avec Équipe + Astreinte)
  const teamRes = resolveAgentsForSector(
    {
      mode: 'teams',
      nameFormat: 'first_initial',
      agents: [],
      teams: DEFAULT_RESPONSABLE_TEAMS,
      allowFreeText: true,
      updatedAt: '',
    },
    ['Autre Salarié'],
    'Saint-Nazaire'
  );
  assert.equal(teamRes.responsableName, 'Émilie TOBIE');
  assert.deepEqual(teamRes.agents, ['Abdel kader', 'Adaeus', 'Mourad', 'Elienai', 'Eddy']);
  assert.deepEqual(teamRes.astreinte, ['Vania', 'Soroia', 'Catherine', 'Aurélie']);
  assert.equal(teamRes.effectiveAgents.includes('Autre Salarié'), false);
});

test('WhatsApp webhook validates GET hub.challenge and POST HMAC-SHA256 on exact rawBody bytes', async () => {
  const prevAppSecret = process.env.WHATSAPP_APP_SECRET;
  const prevVerify = process.env.WHATSAPP_VERIFY_TOKEN;
  clearSecretCacheForTests();
  process.env.WHATSAPP_APP_SECRET = 'meta_rawbody_secret_test';
  process.env.WHATSAPP_VERIFY_TOKEN = 'verify_tok_test_123456';

  const app = createApp();
  const server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. GET handshake hub.challenge
    const okGet = await fetch(
      `${base}/whatsapp-webhook?hub.mode=subscribe&hub.verify_token=verify_tok_test_123456&hub.challenge=987654321`
    );
    assert.equal(okGet.status, 200);
    assert.equal(await okGet.text(), '987654321');

    const badGet = await fetch(
      `${base}/whatsapp-webhook?hub.mode=subscribe&hub.verify_token=wrong_token&hub.challenge=987654321`
    );
    assert.equal(badGet.status, 403);

    // 2. POST HMAC-SHA256 sur rawBody exact (espaces & UTF-8 préservés != JSON.stringify)
    const rawBodyPretty = '{  "object": "whatsapp_business_account",   "entry": [] }\n';
    const sigOnRaw = crypto
      .createHmac('sha256', 'meta_rawbody_secret_test')
      .update(Buffer.from(rawBodyPretty, 'utf8'))
      .digest('hex');
    const sigOnCompact = crypto
      .createHmac('sha256', 'meta_rawbody_secret_test')
      .update(JSON.stringify(JSON.parse(rawBodyPretty)))
      .digest('hex');
    assert.notEqual(sigOnRaw, sigOnCompact);

    const rejectCompact = await fetch(`${base}/whatsapp-webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': `sha256=${sigOnCompact}`,
      },
      body: rawBodyPretty,
    });
    assert.equal(rejectCompact.status, 403, 'Signature computed on re-serialized JSON must fail');

    const acceptRaw = await fetch(`${base}/whatsapp-webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': `sha256=${sigOnRaw}`,
      },
      body: rawBodyPretty,
    });
    assert.equal(acceptRaw.status, 200, 'Signature computed on exact rawBody bytes must succeed');

    // 3. /whatsapp/health reports appSecretHmac: true without leaking secret
    const healthResp = await fetch(`${base}/whatsapp/health`);
    const healthJson = (await healthResp.json()) as any;
    assert.equal(healthJson.configured.appSecretHmac, true);
    assert.ok(!JSON.stringify(healthJson).includes('meta_rawbody_secret_test'));
  } finally {
    server.close();
    clearSecretCacheForTests();
    if (prevAppSecret === undefined) delete process.env.WHATSAPP_APP_SECRET;
    else process.env.WHATSAPP_APP_SECRET = prevAppSecret;
    if (prevVerify === undefined) delete process.env.WHATSAPP_VERIFY_TOKEN;
    else process.env.WHATSAPP_VERIFY_TOKEN = prevVerify;
  }
});
