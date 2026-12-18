import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createApp } from '../src/index';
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
  DYNAMIC_CLIENTS_GROUP_ID,
} from '../src/services/prospectionStore';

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
