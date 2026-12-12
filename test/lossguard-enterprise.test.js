'use strict';

const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');
const { test } = require('node:test');

process.env.SQLITE_FILE = ':memory:';
process.env.LOSSGUARD_ENTERPRISE_KEY = 'local-enterprise-role-test-session-signing-key';
process.env.CRON_SECRET = 'local-enterprise-worker-secret-for-test';
process.env.LOSSGUARD_FEED_WEBHOOK_SECRET = 'local-enterprise-test-webhook-secret';
const { handle } = require('../lib/router');
const { makeSession } = require('../lib/lossguard-enterprise/identity');
const { normalize, today } = require('../lib/lossguard-enterprise/records');
const { reconcile } = require('../lib/lossguard-enterprise/rules');
const { example } = require('../lib/lossguard-enterprise/sample');
const { processOne } = require('../lib/lossguard-enterprise/feeds');

const ROOT = '/api/lossguard/enterprise';
const access = {
  companies: [{ id: 'north', name: 'North company', aiEnabled: true, aiDailyLimit: 1 }, { id: 'south', name: 'South company' }],
  members: [
    { subject: 'north-owner', name: 'North owner', scopes: { north: ['admin', 'finance', 'reviewer', 'approver'] } },
    { subject: 'north-approver', name: 'North approver', scopes: { north: ['approver'] } },
    { subject: 'south-owner', name: 'South owner', scopes: { south: ['admin', 'finance'] } },
    { subject: 'group-cfo', name: 'Group CFO', scopes: { north: ['cfo'], south: ['cfo'] } },
  ],
};
process.env.LOSSGUARD_ENTERPRISE_ACCESS = JSON.stringify(access);
process.env.LOSSGUARD_ENTERPRISE_FEEDS = JSON.stringify([
  { company: 'north', id: 'north-credit', name: 'North credit hook', kind: 'credit', format: 'webhook', secretEnv: 'LOSSGUARD_FEED_WEBHOOK_SECRET' },
  { company: 'south', id: 'south-credits', name: 'South credit API', kind: 'credit', format: 'json', url: 'https://south-feed.invalid/credits' },
]);

const call = (path, as, body, headers = {}) => handle({
  method: body === undefined ? 'GET' : 'POST', url: ROOT + path, secure: false, body,
  headers: {
    ...(as ? { cookie: makeSession(as, false).split(';')[0] } : {}),
    ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers,
  },
});
const csv = (content, filename = 'sample.csv') => ({ filename, content: Buffer.from(content).toString('base64') });
const date = '2026-11-01';
const due = '2026-11-09';

function hook(id, records, bad = false) {
  const payload = JSON.stringify({ id, records });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', process.env.LOSSGUARD_FEED_WEBHOOK_SECRET).update(timestamp + '.' + payload).digest('hex');
  return call('/hooks/north-credit', null, { payload }, { 'x-lossguard-timestamp': timestamp,
    'x-lossguard-signature': bad ? 'sha256=invalid' : 'sha256=' + signature });
}

function credit(id, extra = {}) {
  return { id, currency: 'BDT', date, due_date: due, amount: 12000, supplier: 'Test Supplier', reference: id,
    invoice_ref: 'INV-050', ...extra };
}

test('uses receipt allocations once, preserves fees, and keeps currency precision', () => {
  const base = { currency: 'BDT', date, supplier: 'Company', po_ref: 'PO-A', item: 'Unit' };
  const raw = [
    { kind: 'order', id: 'o', reference: 'PO-A', amount: 100, quantity: 10 },
    { kind: 'receipt', id: 'r', reference: 'goods', quantity: 10 },
    { kind: 'invoice', id: 'i1', reference: 'invoice-1', amount: 80, quantity: 8 },
    { kind: 'invoice', id: 'i2', reference: 'invoice-2', amount: 80, quantity: 8 },
    { kind: 'payment', id: 'p1', reference: 'pay-1', invoice_ref: 'invoice-1', amount: 80 },
    { kind: 'payment', id: 'p2', reference: 'pay-2', invoice_ref: 'invoice-2', amount: 80 },
    { kind: 'bank', id: 'b', reference: 'bank-1', direction: 'debit', payment_refs: 'pay-1|PAY-1|pay-2', amount: 162, fee: 2 },
  ].map((row) => normalize({ ...base, ...row }, { id: 'feed' }));
  const output = reconcile(raw, today());
  assert.equal(output.allocations.length, 2);
  assert.equal(output.allocations.reduce((sum, row) => sum + row.amount, 0), 16000);
  assert.equal(output.findings.filter((row) => row.category === 'invoice').reduce((sum, row) => sum + row.exposure, 0), 6000);
  assert.equal(output.findings.some((row) => row.category === 'bank'), false);
  assert.equal(normalize({ ...base, kind: 'bank', currency: 'JPY', id: 'jy', reference: 'jp', direction: 'debit', amount: '401' }, { id: 'feed' }).amount, 401);
});

test('isolates companies and exercises ingestion, reviewer decisions, and approved recoveries through the API', async () => {
  const exampleData = example();
  assert.equal((await call('/report')).status, 401);
  assert.equal((await call('/cron')).status, 401);
  assert.equal((await call('/report?company=south', 'north-owner')).status, 404);
  assert.equal((await call('/company/north/import', 'group-cfo', csv(exampleData.downloads['sample-manufacturing']))).status, 403);
  const trustedUpload = await call('/company/north/import', 'north-owner', csv(exampleData.downloads['sample-manufacturing']));
  assert.equal(trustedUpload.status, 202);
  assert.equal(trustedUpload.body.queued, true);
  assert.equal((await call('/company/north/import', 'north-owner', csv(exampleData.downloads['sample-manufacturing']))).body.queued, false);
  assert.equal((await call('/company/south/import', 'south-owner', csv(exampleData.downloads['sample-distribution']))).status, 202);

  const wrongHook = await hook('event-1', [credit('hook-credit')], true);
  assert.equal(wrongHook.status, 401);
  assert.equal((await hook('event-1', [credit('hook-credit'), { id: 'bad' }])).body.queued, true);
  assert.equal((await hook('event-1', [credit('hook-credit'), { id: 'bad' }])).body.queued, false);
  assert.equal((await hook('event-1', [credit('hook-credit', { amount: 9999 })])).status, 409);
  for (let i = 0; i < 10; i++) if (!await processOne()) break;
  const report = await call('/report', 'group-cfo');
  assert.deepEqual([...new Set(report.body.counts.map((row) => row.company))], ['north', 'south']);
  const north = report.body.cases.find((item) => item.company === 'north' && item.category === 'invoice');
  const path = '/company/north/case/' + north.id;
  const bdt = (await call('/report?reporting=BDT', 'group-cfo')).body;
  assert.equal(bdt.converted.complete, true);
  assert.equal(bdt.converted.rates.some((rate) => rate.currency === 'USD'), true);
  assert.equal((await call('/report?reporting=EUR', 'group-cfo')).body.converted.complete, false);
  assert.equal((await call('/company/south/case/' + north.id, 'south-owner')).status, 404);
  const detail = (await call(path, 'north-owner')).body;
  assert.equal(detail.settlements.length, 1);
  assert.equal(detail.confirmed, 0);
  assert.equal((await call(path + '/evidence/0', 'south-owner')).status, 404);
  assert.match((await call(path + '/evidence/0', 'north-owner')).body.rawChecksum, /^[0-9a-f]{64}$/);
  assert.equal((await call(path, 'north-owner', { action: 'confirm', revision: detail.revision, amount: '450000', note: 'Verified duplicate.' })).status, 200);
  assert.equal((await call(path, 'north-owner', { action: 'assign', revision: detail.revision, owner: 'Stale write' })).status, 409);
  const reviewed = (await call(path, 'north-owner')).body;
  assert.equal((await call(path, 'north-owner', { action: 'submit_recovery', revision: reviewed.revision, amount: '200000',
    evidence: reviewed.settlements[0], note: 'Supplier refund matched to the bank statement.' })).status, 200);
  const pending = (await call(path, 'north-approver')).body;
  assert.equal(pending.recovered, 0);
  assert.equal((await call(path, 'north-owner', { action: 'approve', revision: pending.revision, note: 'Self approval' })).status, 403);
  assert.equal((await call(path, 'north-approver', { action: 'approve', revision: pending.revision, note: 'Bank entry verified.' })).status, 200);
  assert.equal((await call(path, 'north-owner')).body.recovered, 20000000);
  const exportResult = await call('/export', 'group-cfo', { company: 'north' });
  assert.equal(exportResult.body.counts[0].recovered, '20000000');
  assert.equal((await call('/report?company=north&reporting=BDT', 'group-cfo')).body.converted.recovered, '20000000');

  const correction = exampleData.downloads['sample-manufacturing'].replace('bank,B-326,1,', 'bank,B-326,2,');
  const adjusted = correction.replace('300000', '150000');
  assert.equal((await call('/company/north/import', 'north-owner', csv(adjusted))).status, 202);
  for (let i = 0; i < 8; i++) if (!await processOne('north')) break;
  const corrected = (await call(path, 'north-owner')).body;
  assert.equal(corrected.recoveryEvidenceChanged, true);
  assert.equal((await call('/report?company=north', 'group-cfo')).body.counts[0].recovered, '0');
  const sources = await call('/company/north/sources', 'north-owner');
  const rejectedJob = sources.body.jobs.find((job) => job.source === 'north-credit' && job.result?.rejected === 1);
  assert.equal((await call('/company/north/job/' + rejectedJob.id + '/rejected', 'north-owner')).body.length, 1);
});

test('FX excludes stale, future and conflicting rates and converts currency precision with exact units', async () => {
  const { convert } = require('../lib/lossguard-enterprise/fx');
  const { RATE_SCALE } = require('../lib/lossguard-enterprise/records');
  const rate = (date, amount) => ({ company: 'north', record: {
    currency: 'JPY', quote: 'BDT', date, rate: Math.round(amount * RATE_SCALE), reference: 'Treasury ref', version: 1,
  } });
  const buckets = [
    { company: 'north', currency: 'JPY', on: '2026-12-10', exposure: '101', confirmed: '1', recovered: '0' },
    { company: 'south', currency: 'JPY', on: '2026-12-10', exposure: '101', confirmed: '0', recovered: '0' },
  ];
  const result = convert(buckets, [rate('2026-12-09', 0.81), rate('2026-12-11', 0.89)], 'BDT');
  assert.equal(result.exposure, '8181');
  assert.equal(result.confirmed, '81');
  assert.equal(result.complete, false);
  assert.equal(result.excluded, 1);
  assert.match(result.missing[0].reason, /No rate/);
  const conflicting = convert(buckets.slice(0, 1), [rate('2026-12-09', 0.81), rate('2026-12-09', 0.91)], 'BDT');
  assert.match(conflicting.missing[0].reason, /Conflicting/);
  assert.match(convert(buckets.slice(0, 1), [rate('2026-11-30', 0.81)], 'BDT').missing[0].reason, /freshness/);
});

test('archives source bytes in a private encrypted object and detects tampering', async () => {
  const { createArchive } = require('../lib/lossguard-enterprise/archive');
  const objects = new Map();
  const client = {
    async put(path, data, options) { assert.equal(options.access, 'private'); objects.set(path, data); },
    async get(path, options) {
      assert.equal(options.access, 'private');
      return { statusCode: 200, stream: new Response(objects.get(path)).body };
    },
    async list() { return []; },
  };
  const backend = createArchive(client, { active: 'v1', keys: new Map([['v1', Buffer.alloc(32, 77)]]) });
  const row = { raw: 'private synthetic evidence', amount: '1.20' };
  const job = { company: 'north', id: 'archive-test' };
  const written = await backend.capture(job, [row], { format: 'text/csv', content: 'private data' });
  const meta = { ...written, key_id: written.keyId };
  assert.equal(objects.get(written.pathname).includes(Buffer.from('private synthetic evidence')), false);
  assert.deepEqual(await backend.row(meta, job.company, job.id, 0), row);
  assert.equal(await backend.health(), 'private-object');
  await assert.rejects(backend.row(meta, 'south', job.id, 0), /location/);
  objects.get(written.pathname)[37] ^= 1;
  await assert.rejects(backend.row(meta, job.company, job.id, 0));
});

test('AI reviews send only anonymous case facts, require opt-in and cache authorized responses', async () => {
  const sample = await call('/sample?reporting=BDT');
  assert.equal(sample.body.cases.every((item) => item.insight.method === 'ai-sample'), true);
  assert.equal(sample.body.converted.complete, true);
  assert.equal((await handle({ method: 'POST', url: '/api/lossguard/demo/archive-check', headers: { 'content-type': 'application/json' } })).status, 401);
  const report = await call('/report?company=north', 'group-cfo');
  const item = report.body.cases.find((entry) => entry.category === 'invoice');
  const path = '/company/north/case/' + item.id + '/insight';
  assert.equal((await call(path, 'north-owner')).body.method, 'rules');
  assert.equal((await call(path, 'north-owner', {})).status, 503);
  assert.equal((await call(path, 'group-cfo', {})).status, 403);
  const originalFetch = globalThis.fetch;
  process.env.AI_GATEWAY_API_KEY = 'mock-gateway-credential';
  let sent = 0;
  globalThis.fetch = async (url, options) => {
    sent++;
    assert.equal(url, 'https://ai-gateway.vercel.sh/v1/chat/completions');
    const body = JSON.parse(options.body);
    assert.equal(body.providerOptions.gateway.zeroDataRetention, true);
    const caseFacts = JSON.parse(body.messages[1].content);
    assert.deepEqual(Object.keys(caseFacts).sort(), ['bankOrCreditEvidence', 'category', 'evidenceTypes', 'issues']);
    assert.equal(options.body.includes('Demo Industrial Supplies'), false);
    assert.equal(options.body.includes('INV-2401'), false);
    const demoReview = sample.body.cases.find((entry) => entry.category === 'invoice').insight;
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(demoReview) } }] });
  };
  try {
    const review = await call(path, 'north-owner', {});
    assert.equal(review.status, 200);
    assert.equal(review.body.method, 'ai');
    assert.equal((await call(path, 'north-owner', {})).body.en.summary, review.body.en.summary);
    const other = report.body.cases.find((entry) => entry.id !== item.id);
    assert.equal((await call('/company/north/case/' + other.id + '/insight', 'north-owner', {})).status, 429);
    assert.equal(sent, 1);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.AI_GATEWAY_API_KEY;
  }
});

test('pull worker advances the page checkpoint and keeps authorization off arbitrary redirects', async () => {
  const fetch = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, options) => {
    assert.equal(url.hostname, 'south-feed.invalid');
    assert.equal(String(options.redirect), 'error');
    const cursor = url.searchParams.get('cursor');
    seen.push(cursor);
    if (!cursor) return Response.json({ records: [credit('south-1')], nextCursor: 'position-1', hasMore: true });
    return Response.json({ records: [credit('south-1'), credit('south-2')], nextCursor: 'position-2', hasMore: false });
  };
  try {
    assert.equal((await call('/company/south/source/south-credits/sync', 'south-owner', {})).status, 202);
    for (let i = 0; i < 8; i++) if (!await processOne('south')) break;
    assert.deepEqual(seen, [null, 'position-1']);
    const report = await call('/report?company=south', 'group-cfo');
    assert.equal(report.body.cases.filter((item) => item.title.startsWith('Credit south-')).length, 2);
    const sources = (await call('/company/south/sources', 'south-owner')).body.jobs;
    assert.equal(sources.some((row) => row.source === 'south-credits' && row.result?.repeated === 1), true);
  } finally { globalThis.fetch = fetch; }
});

test('corporate OIDC uses PKCE and creates membership from a verified subject', async () => {
  const { generateKeyPairSync, sign } = require('node:crypto');
  const issuer = 'https://identity.example.invalid';
  const audience = 'lossguard-test';
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'enterprise-test', alg: 'RS256', use: 'sig' };
  process.env.LOSSGUARD_OIDC_ISSUER = issuer;
  process.env.LOSSGUARD_OIDC_CLIENT_ID = audience;
  process.env.LOSSGUARD_ENTERPRISE_ORIGIN = 'https://workspace.example.invalid';
  const originalFetch = globalThis.fetch;
  let authorization;
  const encode = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  globalThis.fetch = async (destination, options) => {
    const url = new URL(destination);
    if (url.pathname === '/.well-known/openid-configuration') {
      return Response.json({
        issuer, authorization_endpoint: issuer + '/authorize', token_endpoint: issuer + '/token', jwks_uri: issuer + '/jwks',
        response_types_supported: ['code'], subject_types_supported: ['public'], id_token_signing_alg_values_supported: ['RS256'],
        code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'],
      });
    }
    if (url.pathname === '/jwks') return Response.json({ keys: [jwk] });
    if (url.pathname === '/token') {
      const form = new URLSearchParams(options.body);
      assert.equal(form.get('code'), 'oauth-code');
      assert.ok(form.get('code_verifier')?.length > 40);
      const now = Math.floor(Date.now() / 1000);
      const head = encode({ alg: 'RS256', kid: jwk.kid, typ: 'JWT' });
      const payload = encode({ iss: issuer, aud: audience, sub: 'north-owner', iat: now, exp: now + 120, nonce: authorization.searchParams.get('nonce') });
      const input = head + '.' + payload;
      return Response.json({ access_token: 'synthetic-access', token_type: 'Bearer', id_token: input + '.' + sign('RSA-SHA256', Buffer.from(input), privateKey).toString('base64url') });
    }
    throw new Error('Unexpected identity endpoint ' + url.pathname);
  };
  try {
    const login = await call('/login');
    assert.equal(login.status, 302);
    authorization = new URL(login.headers.Location);
    assert.equal(authorization.searchParams.get('code_challenge_method'), 'S256');
    const flowCookie = login.headers['Set-Cookie'].split(';')[0];
    const failed = await call('/callback?code=oauth-code&state=wrong', null, undefined, { cookie: flowCookie });
    assert.equal(failed.status, 401);
    const callback = await call('/callback?' + new URLSearchParams({ code: 'oauth-code', state: authorization.searchParams.get('state') }),
      null, undefined, { cookie: flowCookie });
    assert.equal(callback.status, 302);
    const cookie = callback.headers['Set-Cookie'][0].split(';')[0];
    const session = await call('/session', null, undefined, { cookie });
    assert.equal(session.body.authenticated, true);
    assert.deepEqual(session.body.companies.map((company) => company.id), ['north']);
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.LOSSGUARD_OIDC_ISSUER;
    delete process.env.LOSSGUARD_OIDC_CLIENT_ID;
    delete process.env.LOSSGUARD_ENTERPRISE_ORIGIN;
  }
});
