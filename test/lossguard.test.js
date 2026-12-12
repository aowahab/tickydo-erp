'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

process.env.SQLITE_FILE = ':memory:';

const demo = require('../lib/lossguard-demo');
const loss = require('../lib/lossguard');
const { handle } = require('../lib/router');

const file = (csv) => ({ filename: 'transactions.csv', content: Buffer.from(csv).toString('base64') });

test('imports all six rules, deduplicates retries, and keeps an auditable recovery case', async () => {
  const sample = demo();
  assert.equal(sample.totals.exposure, 750_000_000);
  assert.equal(sample.totals.open, 18);
  assert.equal(sample.totals.types, 6);
  const input = file(sample.csv);
  const imports = await Promise.all([loss.runScan(input), loss.runScan(input)]);
  assert.deepEqual(imports.map(({ added }) => added).sort((a, b) => a - b), [0, 21]);
  assert.deepEqual(imports.map(({ flagged }) => flagged).sort((a, b) => a - b), [0, 18]);
  assert.deepEqual(await loss.runScan(), { flagged: 0 });

  const workspace = await loss.workspace();
  assert.equal(workspace.cases.every(({ sample }) => sample), true);
  const duplicate = workspace.cases.find(({ type }) => type === 'duplicate');
  const item = await loss.detail(duplicate.id);
  assert.equal(item.evidence.length, 2);
  assert.equal(item.status, 'Review');
  assert.equal(item.history[0].kind, 'Flagged');
  const draft = { owner: 'Finance', status: 'Tracking', recovered: '1250.50', revision: item.revision };
  await assert.rejects(loss.update(item.id, draft), /Add a note/);
  const updated = await loss.update(item.id, { ...draft, note: 'Verified bank credit.' });
  assert.equal(updated.recovered, 125050);
  assert.equal(updated.history.at(-1).changes.length, 3);
  assert.equal((await loss.workspace()).totals.recovered, 125050);
  await assert.rejects(loss.update(item.id, { ...draft, note: 'Stale change' }), /This case changed/);

  const real = sample.csv.replace('1250000,1250000', '1250001,1250000');
  assert.equal((await loss.runScan(file(real))).added, 21);
  const newer = real.replace('1250001,1250000', '1250002,1250000');
  await assert.rejects(loss.runScan(file(newer)), /already exists with different values/);
  assert.equal((await loss.workspace()).imports.length, 3);
});

test('keeps private case data behind the ERP session and offers an isolated public demo', async () => {
  process.env.APP_PASSWORD = 'test-workspace-password';
  process.env.LOSSGUARD_DEMO_ACCESS = 'test-demo-credentials';
  try {
    const request = (path) => handle({ method: 'GET', url: path });
    assert.equal((await request('/api/lossguard')).status, 401);
    const example = await request('/api/lossguard/demo');
    assert.equal(example.status, 200);
    assert.equal(example.body.totals.exposure, 750_000_000);
    assert.equal(example.body.cases.every(({ evidence }) => evidence[0].source.filename === 'lossguard-sample.csv'), true);
    assert.equal(example.body.demoAuthenticated, false);
    const login = await handle({
      method: 'POST', url: '/api/lossguard/demo/login', headers: { 'content-type': 'application/json' },
      body: { username: 'test-demo-credentials', password: 'test-demo-credentials' }, secure: true,
    });
    assert.equal(login.status, 200);
    const cookie = login.headers['Set-Cookie'].split(';')[0];
    const demoRequest = await handle({ method: 'GET', url: '/api/lossguard/demo', headers: { cookie } });
    assert.equal(demoRequest.body.demoAuthenticated, true);
    for (const copy of [cookie, cookie.replace('lossguard_demo', 'erp_session')]) {
      assert.equal((await handle({ method: 'GET', url: '/api/lossguard', headers: { cookie: copy } })).status, 401);
    }
  } finally {
    delete process.env.APP_PASSWORD;
    delete process.env.LOSSGUARD_DEMO_ACCESS;
  }
});
