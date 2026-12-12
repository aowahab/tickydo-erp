'use strict';

const crypto = require('node:crypto');
const { parse } = require('csv-parse/sync');
const { AppError } = require('../errors');
const { allowed, settings } = require('./config');
const { hash, manualRows, key } = require('./records');
const store = require('./store');
const archive = require('./archive');

const MAX_BYTES = 650_000;
const MAX_ROWS = 5_000;
const MAX_ATTEMPTS = 4;
const SCHEDULE_MS = 24 * 3600 * 1000;
const plus = (ms) => new Date(Date.now() + ms).toISOString();

function equal(a, b) {
  return typeof a === 'string' && typeof b === 'string' &&
    crypto.timingSafeEqual(crypto.createHash('sha256').update(a).digest(), crypto.createHash('sha256').update(b).digest());
}

function authorizedWorker(headers) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 24 || !equal(headers.authorization, 'Bearer ' + secret)) {
    throw new AppError(401, 'Worker authentication required.');
  }
}

function validateBatch(records) {
  if (!Array.isArray(records) || records.length > MAX_ROWS) throw new AppError(400, 'Expected up to 5,000 transaction records.');
  return records;
}

async function acceptWebhook(id, headers, { payload }) {
  const source = settings().feeds.get(id);
  const secret = source?.secretEnv ? process.env[source.secretEnv] : '';
  if (!secret || secret.length < 24) throw new AppError(404, 'Feed not found');
  const timestamp = String(headers['x-lossguard-timestamp'] || '');
  if (!/^\d{10}$/.test(timestamp) || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300 ||
      typeof payload !== 'string' || Buffer.byteLength(payload) > MAX_BYTES) throw new AppError(400, 'Invalid feed envelope');
  const digest = crypto.createHmac('sha256', secret).update(timestamp + '.' + payload).digest('hex');
  if (!equal(headers['x-lossguard-signature'], 'sha256=' + digest)) throw new AppError(401, 'Invalid feed signature');
  let event;
  try { event = JSON.parse(payload); } catch { throw new AppError(400, 'Invalid feed payload'); }
  if (!event || typeof event.id !== 'string' || !event.id || event.id.length > 120) throw new AppError(400, 'Event ID required');
  const records = validateBatch(event.records);
  const db = await store.database();
  const idempotency = key(['webhook', source.id, event.id]);
  const queued = await db.tx(async (tx) => {
    await store.lock(tx, source.company);
    const prior = await tx.get('SELECT payload FROM lg_job WHERE company=? AND id=?', [source.company, idempotency]);
    if (prior && JSON.parse(prior.payload).checksum !== hash(payload)) throw new AppError(409, 'Event ID already recorded with a different payload.');
    return store.enqueue(tx, source.company, { id: idempotency, source: source.id, kind: 'records',
      payload: { records, checksum: hash(payload), original: { format: 'webhook', content: payload } } });
  });
  return { queued, id: idempotency };
}

async function upload(member, company, file) {
  allowed(member, company, ['admin', 'finance']);
  const { name, records } = await manualRows(file);
  if (records.some((row) => String(row.kind).trim().toLowerCase() === 'fx')) allowed(member, company, ['admin']);
  const id = key(['upload', hash(file.content)]);
  const db = await store.database();
  const queued = await db.tx(async (tx) => {
    await store.lock(tx, company);
    const added = await store.enqueue(tx, company, { id, source: 'manual', kind: 'records',
      payload: { records, name, original: { format: 'file/base64', name, content: file.content } } });
    if (added) await store.audit(tx, company, member.subject, 'feed.uploaded', { records: records.length, name });
    return added;
  });
  return { queued, id };
}

function scheduledId(source, date) {
  return key(['sync', source, date.toISOString().slice(0, 10)]);
}

async function schedule() {
  const { feeds, companies } = settings();
  if (!companies.size) return 0;
  const db = await store.database();
  let queued = 0;
  for (const company of companies.keys()) {
    queued += await db.tx(async (tx) => {
      await store.lock(tx, company);
      let count = 0;
      const now = new Date();
      for (const source of feeds.values()) {
        if (source.company !== company || source.format === 'webhook') continue;
        const active = await tx.get(`SELECT id FROM lg_job WHERE company=? AND source=? AND kind='fetch'
          AND state IN ('queued','running') LIMIT 1`, [company, source.id]);
        if (active) continue;
        if (await store.enqueue(tx, company, { id: scheduledId(source.id, now), source: source.id, kind: 'fetch' })) count++;
      }
      // Look for credits that became overdue and for stale evidence even when a feed had no changes.
      if (await store.enqueue(tx, company, { id: scheduledId('scan', now), source: 'scan', kind: 'scan' })) count++;
      return count;
    });
  }
  return queued;
}

async function requestSync(member, company, id) {
  allowed(member, company, ['admin']);
  const source = settings().feeds.get(id);
  if (!source || source.company !== company || source.format === 'webhook') throw new AppError(404, 'Pull feed not found');
  const db = await store.database();
  const jobId = key(['manual-sync', source.id, Math.floor(Date.now() / 60000)]);
  const queued = await db.tx(async (tx) => {
    await store.lock(tx, company);
    const active = await tx.get(`SELECT id FROM lg_job WHERE company=? AND source=? AND kind='fetch'
      AND state IN ('queued','running') LIMIT 1`, [company, source.id]);
    if (active) return false;
    const added = await store.enqueue(tx, company, { id: jobId, source: source.id, kind: 'fetch' });
    if (added) await store.audit(tx, company, member.subject, 'feed.requested', { source: id });
    return added;
  });
  return { queued, id: jobId };
}

async function claim(db, company) {
  const now = store.instant();
  const token = crypto.randomUUID();
  const companyCondition = company ? 'AND company=?' : '';
  const parameters = company ? [now, now, company] : [now, now];
  return db.tx(async (tx) => {
    const row = await tx.get(`SELECT company,id FROM lg_job
      WHERE ((state='queued' AND available_at<=?) OR (state='running' AND lease_until<=?)) ${companyCondition}
      ORDER BY available_at,created_at,id LIMIT 1`, parameters);
    if (!row) return null;
    return tx.get(`UPDATE lg_job SET state='running',attempts=attempts+1,lease_until=?,lease_token=?
      WHERE company=? AND id=? AND ((state='queued' AND available_at<=?) OR (state='running' AND lease_until<=?))
      RETURNING *`, [plus(120000), token, row.company, row.id, now, now]);
  });
}

async function responseText(response) {
  if (!response.body) throw new Error('Source response has no body');
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > MAX_BYTES) throw new Error('Source page exceeds 650 KB');
    chunks.push(Buffer.from(chunk));
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
}

async function fetchPage(db, job, source) {
  const saved = await db.get('SELECT cursor FROM lg_sync WHERE company=? AND source=?', [job.company, source.id]);
  const cursor = saved?.cursor || '';
  const url = new URL(source.url);
  if (cursor && source.format === 'json') url.searchParams.set(source.cursorParam || 'cursor', cursor);
  const headers = { Accept: source.format === 'csv' ? 'text/csv' : 'application/json' };
  if (source.tokenEnv) {
    if (!process.env[source.tokenEnv]) throw new Error('Source credential is not configured');
    headers.Authorization = 'Bearer ' + process.env[source.tokenEnv];
  }
  const response = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(12000) });
  if (!response.ok) {
    const error = new Error('Source returned HTTP ' + response.status);
    const retryAfter = response.headers.get('retry-after');
    if (response.status === 429 && /^\d+$/.test(retryAfter || '')) error.delay = Math.min(Number(retryAfter) * 1000, SCHEDULE_MS);
    throw error;
  }
  const body = await responseText(response);
  if (source.format === 'csv') {
    const checksum = hash(body);
    if (checksum === cursor) return { records: [], checkpoint: cursor, expectedCursor: cursor };
    const records = parse(body, { bom: true, columns: true, skip_empty_lines: true, max_record_size: 16000 });
    return { records: validateBatch(records), checkpoint: checksum, expectedCursor: cursor, original: { format: 'text/csv', content: body } };
  }
  const data = JSON.parse(body);
  const records = validateBatch(Array.isArray(data) ? data : data?.records);
  const checkpoint = data?.nextCursor ?? cursor;
  if (typeof checkpoint !== 'string' || checkpoint.length > 500 || (data?.hasMore && (!checkpoint || checkpoint === cursor))) {
    throw new Error('Source returned an invalid pagination cursor');
  }
  return { records, checkpoint, expectedCursor: cursor, more: data?.hasMore === true, original: { format: 'application/json', content: body } };
}

async function finish(db, job, source, page) {
  return db.tx(async (tx) => {
    await store.lock(tx, job.company);
    const latest = await tx.get('SELECT lease_token,state FROM lg_job WHERE company=? AND id=?', [job.company, job.id]);
    if (latest?.lease_token !== job.lease_token || latest.state !== 'running') return { superseded: true };
    let result;
    if (job.kind === 'scan') {
      result = await store.updateCases(tx, job.company);
    } else {
      if (job.kind === 'fetch') {
        const sync = await tx.get('SELECT cursor FROM lg_sync WHERE company=? AND source=?', [job.company, source.id]);
        if ((sync?.cursor || '') !== page.expectedCursor) throw new Error('Source checkpoint changed during sync');
      }
      result = await store.learnRecords(tx, job, source, page.records, page.archived);
      await tx.run(`INSERT INTO lg_sync (company,source,cursor,success_at,accepted,rejected) VALUES (?,?,?,?,?,?)
        ON CONFLICT (company,source) DO UPDATE SET cursor=COALESCE(excluded.cursor,lg_sync.cursor),success_at=excluded.success_at,
          failure_at=NULL,failure=NULL,accepted=excluded.accepted,rejected=excluded.rejected`,
      [job.company, source.id, page.checkpoint ?? null, store.instant(), result.accepted, result.rejected]);
      const kind = page.more ? 'fetch' : 'scan';
      await store.enqueue(tx, job.company, {
        id: key([job.id, kind, page.checkpoint ?? '']), source: page.more ? source.id : 'scan', kind,
      });
    }
    const { records, original, ...receipt } = JSON.parse(job.payload);
    await tx.run("UPDATE lg_job SET state='done',finished_at=?,lease_until=NULL,result=?,payload=? WHERE company=? AND id=?",
      [store.instant(), JSON.stringify(result), JSON.stringify(receipt), job.company, job.id]);
    await store.audit(tx, job.company, 'LossGuard', 'job.completed', { id: job.id, source: job.source, ...result });
    return result;
  });
}

async function failure(db, job, error) {
  // Avoid storing service URLs, secrets, or provider error bodies in the run log.
  const reason = /^(?:Source |Source page |Source checkpoint )/.test(error.message) ? error.message : 'Could not process the feed or scan.';
  const exhausted = job.attempts >= MAX_ATTEMPTS;
  await db.tx(async (tx) => {
    await store.lock(tx, job.company);
    const changed = await tx.run(`UPDATE lg_job SET state=?,available_at=?,finished_at=?,result=?,lease_until=NULL
      WHERE company=? AND id=? AND state='running' AND lease_token=?`, [
      exhausted ? 'failed' : 'queued', plus(error.delay || 60000 * 2 ** (job.attempts - 1)), exhausted ? store.instant() : null,
      JSON.stringify({ error: reason }), job.company, job.id, job.lease_token,
    ]);
    if (!changed.changes) return;
    if (job.kind !== 'scan') {
      await tx.run(`INSERT INTO lg_sync (company,source,failure_at,failure) VALUES (?,?,?,?)
        ON CONFLICT (company,source) DO UPDATE SET failure_at=excluded.failure_at,failure=excluded.failure`,
      [job.company, job.source, store.instant(), reason]);
    }
    await store.audit(tx, job.company, 'LossGuard', 'job.failed', { id: job.id, source: job.source, reason, exhausted });
  });
  return { failed: true, retry: !exhausted };
}

async function processOne(company) {
  if (!settings().companies.size) return null;
  const db = await store.database();
  const job = await claim(db, company);
  if (!job) return null;
  try {
    if (job.attempts > MAX_ATTEMPTS) throw new Error('Source job exhausted its worker leases');
    const source = job.source === 'manual' ? { id: 'manual' } : settings().feeds.get(job.source);
    if (job.kind !== 'scan' && (!source || (source.company && source.company !== job.company))) throw new Error('Source is no longer configured');
    const page = job.kind === 'fetch' ? await fetchPage(db, job, source) : JSON.parse(job.payload);
    if (job.kind !== 'scan' && (page.records.length || page.original)) {
      const backend = await archive.backend();
      if (backend) page.archived = await backend.capture(job, page.records, page.original);
    }
    return await finish(db, job, source, page);
  } catch (error) {
    return failure(db, job, error);
  }
}

async function work(member, company) {
  allowed(member, company, ['admin']);
  return { result: await processOne(company) };
}

async function retry(member, company, id) {
  allowed(member, company, ['admin']);
  const db = await store.database();
  return db.tx(async (tx) => {
    await store.lock(tx, company);
    const updated = await tx.run(`UPDATE lg_job SET state='queued',attempts=0,available_at=?,lease_until=NULL,lease_token=NULL,
      finished_at=NULL,result=NULL WHERE company=? AND id=? AND state='failed'`, [store.instant(), company, id]);
    if (!updated.changes) throw new AppError(409, 'Only failed jobs can be retried.');
    await store.audit(tx, company, member.subject, 'job.retried', { id });
    return { queued: true };
  });
}

async function cron(headers, scheduleSyncs = true) {
  authorizedWorker(headers);
  const queued = scheduleSyncs ? await schedule() : 0;
  const results = [];
  const until = Date.now() + 16000;
  while (results.length < 8 && Date.now() < until) {
    const result = await processOne();
    if (!result) break;
    results.push(result);
  }
  return { queued, processed: results.length };
}

async function sources(member, company) {
  allowed(member, company);
  const db = await store.database();
  const configured = [...settings().feeds.values()].filter((f) => f.company === company);
  const lookups = await db.all('SELECT source,success_at,failure_at,failure,accepted,rejected FROM lg_sync WHERE company=?', [company]);
  const bySource = new Map(lookups.map((row) => [row.source, row]));
  const feeds = [...configured, { id: 'manual', name: 'Spreadsheet fallback', format: 'file' }].map(({ id, name, format, staleHours }) => {
    const info = bySource.get(id);
    const stale = format !== 'file' && (!info?.success_at || Date.now() - Date.parse(info.success_at) > staleHours * 3600000);
    return { id, name, format, ...info, stale };
  });
  const jobs = await db.all(`SELECT id,source,kind,state,attempts,created_at,finished_at,result
    FROM lg_job WHERE company=? ORDER BY created_at DESC,id DESC LIMIT 30`, [company]);
  return { feeds, jobs: jobs.map(({ result, ...job }) => ({ ...job, result: result ? JSON.parse(result) : null })) };
}

async function rejected(member, company, job) {
  allowed(member, company, ['admin', 'finance', 'reviewer']);
  const db = await store.database();
  return db.all('SELECT row_no,source,reason FROM lg_rejection WHERE company=? AND job_id=? ORDER BY row_no LIMIT 100', [company, job]);
}

module.exports = { acceptWebhook, upload, requestSync, work, retry, cron, sources, rejected, schedule, processOne };
