'use strict';

const { AppError } = require('../errors');
const identity = require('./identity');
const store = require('./store');
const workflow = require('./workflow');
const feeds = require('./feeds');
const archive = require('./archive');
const insight = require('./insight');
const auth = require('../auth');
const { hash } = require('./records');
const { CURRENCIES, CSV_COLUMNS } = require('./records');

const prefix = '/api/lossguard/enterprise';

function requireMember(ctx) {
  const member = identity.member(ctx.headers);
  if (!member?.scopes.size) throw new AppError(401, 'Corporate sign-in required');
  return member;
}

async function demoArchiveCheck(ctx) {
  if (!auth.isDemoAuthenticated(ctx.headers)) throw new AppError(401, 'Demo sign-in required');
  const active = await archive.backend();
  if (!active) throw new AppError(503, 'The private archive is not configured.');
  const db = await store.database();
  return db.tx(async (tx) => {
    if (db.kind === 'pg') await tx.get('SELECT pg_advisory_xact_lock(7167532)');
    const archiveId = 'sample-source-v1';
    const prior = await tx.get('SELECT checked_at,checksum FROM lg_demo_archive_check WHERE id=?', [archiveId]);
    if (prior) return { ok: true, storage: 'private-object', ...prior };
    const record = { kind: 'bank', id: 'DEMO-ARCHIVE-01', currency: 'BDT', date: '2026-12-12', amount: '25000.00', fictional: true };
    const job = { company: 'sample', id: archiveId };
    const stored = await active.capture(job, [record], null);
    const restored = await active.row({ ...stored, key_id: stored.keyId }, job.company, job.id, 0);
    if (hash(JSON.stringify(record)) !== hash(JSON.stringify(restored))) throw new Error('Demo archive checksum mismatch');
    const checked_at = store.instant();
    await tx.run('INSERT INTO lg_demo_archive_check (id,checked_at,checksum) VALUES (?,?,?)', [archiveId, checked_at, stored.checksum]);
    return { ok: true, storage: 'private-object', checked_at, checksum: stored.checksum };
  });
}

function register(add) {
  const route = (method, path, handler, status) => add(method, prefix + path, handler, { public: true, status });
  const scoped = (method, path, handler, status) => route(method, path, (ctx) => handler(requireMember(ctx), ctx), status);

  route('GET', '/session', (ctx) => {
    const member = identity.member(ctx.headers);
    return {
      enabled: identity.enabled(), authenticated: Boolean(member?.scopes.size),
      name: member?.name, companies: member ? store.companyInfo(member) : [],
      currencies: CURRENCIES, template: CSV_COLUMNS.join(',') + '\r\n',
    };
  });
  route('GET', '/login', async (ctx) => {
    const redirect = await identity.login();
    ctx.location = redirect.location;
    ctx.setCookie = redirect.cookie;
    return {};
  }, 302);
  route('GET', '/callback', async (ctx) => {
    const redirect = await identity.callback(ctx.url, ctx.headers);
    ctx.location = redirect.location;
    ctx.setCookie = redirect.cookies;
    return {};
  }, 302);
  route('POST', '/logout', (ctx) => {
    ctx.setCookie = identity.logout(ctx.secure);
    return { authenticated: false };
  });
  route('GET', '/sample', (ctx) => require('./sample').sampleReport(workflow.filter(ctx.query)));
  route('GET', '/sample/archive', async () => {
    const db = await store.database();
    return await db.get('SELECT checked_at,checksum FROM lg_demo_archive_check WHERE id=?', ['sample-source-v1']) || { checked_at: null };
  });
  route('GET', '/health', async () => {
    const db = await store.database();
    await db.get('SELECT 1 FROM lg_case LIMIT 1');
    let evidence;
    try { evidence = await archive.archiveStatus(); } catch { evidence = 'unavailable'; }
    return { ok: true, evidence };
  });
  route('POST', '/hooks/:source', (ctx) => feeds.acceptWebhook(ctx.params.source, ctx.headers, ctx.body), 202);
  route('GET', '/cron', (ctx) => feeds.cron(ctx.headers));
  route('GET', '/worker', (ctx) => feeds.cron(ctx.headers, false));
  add('POST', '/api/lossguard/demo/archive-check', demoArchiveCheck, { public: true });

  scoped('GET', '/report', (member, ctx) => store.report(member, workflow.filter(ctx.query)));
  scoped('POST', '/export', async (member, ctx) => {
    const filters = workflow.filter(ctx.body);
    const result = await store.report(member, filters);
    const db = await store.database();
    const companies = filters.company ? [filters.company] : [...member.scopes.keys()];
    for (const company of companies) await store.audit(db, company, member.subject, 'report.exported', { filters });
    return { counts: result.counts, converted: result.converted, companies: result.companies };
  });
  scoped('GET', '/company/:company/sources', (member, ctx) => feeds.sources(member, ctx.params.company));
  scoped('POST', '/company/:company/source/:source/sync', (member, ctx) => feeds.requestSync(member, ctx.params.company, ctx.params.source), 202);
  scoped('POST', '/company/:company/import', (member, ctx) => feeds.upload(member, ctx.params.company, ctx.body), 202);
  scoped('POST', '/company/:company/work', (member, ctx) => feeds.work(member, ctx.params.company));
  scoped('GET', '/company/:company/job/:job/rejected', (member, ctx) => feeds.rejected(member, ctx.params.company, ctx.params.job));
  scoped('POST', '/company/:company/job/:job/retry', (member, ctx) => feeds.retry(member, ctx.params.company, ctx.params.job), 202);
  scoped('GET', '/company/:company/case/:id', (member, ctx) => store.getDetail(member, ctx.params.company, ctx.params.id));
  scoped('GET', '/company/:company/case/:id/evidence/:index',
    (member, ctx) => store.rawEvidence(member, ctx.params.company, ctx.params.id, ctx.params.index));
  scoped('GET', '/company/:company/case/:id/insight', (member, ctx) => insight.read(member, ctx.params.company, ctx.params.id));
  scoped('POST', '/company/:company/case/:id/insight', (member, ctx) => insight.generate(member, ctx.params.company, ctx.params.id));
  scoped('POST', '/company/:company/case/:id',
    (member, ctx) => workflow.caseAction(member, ctx.params.company, ctx.params.id, ctx.body));
}

module.exports = { register };
