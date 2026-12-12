'use strict';

const { randomUUID } = require('node:crypto');
const { AppError } = require('../errors');
const { getWorkspaceDb, insertBatches } = require('../lossguard');
const { settings, allowed } = require('./config');
const schema = require('./schema');
const { normalize, hash, key, related, today, add, identity, ref } = require('./records');
const { reconcile } = require('./rules');
const { convert } = require('./fx');
const archive = require('./archive');

const instant = () => new Date().toISOString();
let ready;

async function database() {
  if (!ready) {
    ready = (async () => {
      const db = await getWorkspaceDb();
      await db.tx(async (tx) => {
        if (db.kind === 'pg') await tx.get('SELECT pg_advisory_xact_lock(7167531)');
        for (const statement of schema) await tx.run(statement);
      });
      return db;
    })().catch((error) => { ready = null; throw error; });
  }
  return ready;
}

async function lock(tx, company) {
  await tx.run('INSERT INTO lg_company (id) VALUES (?) ON CONFLICT (id) DO NOTHING', [company]);
  await tx.run('UPDATE lg_company SET revision=revision+1 WHERE id=?', [company]);
}

function audit(tx, company, subject, verb, detail, caseId = null) {
  return tx.run('INSERT INTO lg_event (company,id,case_id,actor,verb,at,detail) VALUES (?,?,?,?,?,?,?)',
    [company, randomUUID(), caseId, subject, verb, instant(), JSON.stringify(detail)]);
}

async function enqueue(tx, company, { id, source, kind, payload = {}, at = instant() }) {
  const change = await tx.run(`INSERT INTO lg_job (company,id,source,kind,state,payload,available_at,created_at)
    VALUES (?,?,?,?,'queued',?,?,?) ON CONFLICT (company,id) DO NOTHING`,
  [company, id, source, kind, JSON.stringify(payload), at, instant()]);
  return Boolean(change.changes);
}

const caseFromRow = ({ payload, ...columns }) => {
  const data = JSON.parse(payload);
  return { ...data, id: columns.id, company: columns.company, status: columns.status, revision: columns.revision,
    active: Boolean(columns.active), confirmed: columns.confirmed, recovered: columns.recovered };
};

async function learnRecords(tx, job, source, input, archived = null) {
  const at = instant();
  const revisions = [];
  const archivedRows = [];
  const rejected = [];
  const pending = [];
  const current = new Map();
  const amounts = new Map();
  let repeated = 0;
  const revisionId = (kind, id, version) => key([kind, id, version]);
  const reject = (index, error, raw) => {
    if (!(error instanceof AppError)) throw error;
    rejected.push([job.company, job.id, index + 1, source.id, error.message, JSON.stringify(raw)]);
  };

  for (const [index, raw] of input.entries()) {
    try {
      const record = normalize(raw, source);
      pending.push({ record, fingerprint: hash(JSON.stringify(record)), raw, index });
    } catch (error) {
      reject(index, error, raw);
    }
  }
  const known = new Map();
  for (let start = 0; start < pending.length; start += 150) {
    const rows = pending.slice(start, start + 150).map(({ record }) => [record.kind, record.externalId, record.version]);
    const existing = await tx.all(`SELECT kind,external_id,version,fingerprint FROM lg_record_revision WHERE company=? AND source=?
      AND (kind,external_id,version) IN (VALUES ${rows.map(() => '(?,?,CAST(? AS BIGINT))').join(',')})`,
    [job.company, source.id, ...rows.flat()]);
    for (const row of existing) known.set(revisionId(row.kind, row.external_id, row.version), row.fingerprint);
  }
  for (const { record, fingerprint, raw, index } of pending) {
    const version = revisionId(record.kind, record.externalId, record.version);
    const prior = known.get(version);
    if (prior === fingerprint) {
      repeated++;
      continue;
    }
    if (prior) {
      reject(index, new AppError(409, 'Record changed without a newer version'), raw);
      continue;
    }
    known.set(version, fingerprint);
    const args = [job.company, record.source, record.kind, record.externalId, record.version, fingerprint];
    revisions.push([...args, archived ? '{}' : JSON.stringify(raw), at, job.id]);
    if (archived) archivedRows.push([...args.slice(0, 5), job.id, index]);
    const recordId = identity(record);
    if ((current.get(recordId)?.[4] ?? 0) < record.version) {
      current.set(recordId, [...args, JSON.stringify(record), record.currency, related(record), record.direction]);
    }
    if (record.kind === 'fx') continue;
    const group = key([record.currency, record.date.slice(0, 7), record.kind]);
    const subtotal = amounts.get(group) || { currency: record.currency, month: record.date.slice(0, 7), kind: record.kind, rows: 0, amount: 0 };
    subtotal.rows++;
    subtotal.amount = add(subtotal.amount, record.voided ? 0 : record.amount);
    amounts.set(group, subtotal);
  }
  await insertBatches(tx, 'INSERT INTO lg_record_revision (company,source,kind,external_id,version,fingerprint,raw,received_at,job_id)', revisions);
  if (archived) {
    await tx.run('INSERT INTO lg_archive (company,job_id,pathname,checksum,key_id,created_at) VALUES (?,?,?,?,?,?)',
      [job.company, job.id, archived.pathname, archived.checksum, archived.keyId, at]);
    await insertBatches(tx, 'INSERT INTO lg_archive_row (company,source,kind,external_id,version,job_id,row_no)', archivedRows);
  }
  await insertBatches(tx, 'INSERT INTO lg_record (company,source,kind,external_id,version,fingerprint,normalized,currency,invoice_key,direction)',
    [...current.values()], `ON CONFLICT (company,source,kind,external_id) DO UPDATE SET version=excluded.version,fingerprint=excluded.fingerprint,
      normalized=excluded.normalized,currency=excluded.currency,invoice_key=excluded.invoice_key,direction=excluded.direction
    WHERE excluded.version > lg_record.version`);
  await insertBatches(tx, 'INSERT INTO lg_rejection (company,job_id,row_no,source,reason,raw)', rejected);
  return { accepted: revisions.length, repeated, rejected: rejected.length,
    storage: archived ? 'private-object' : 'database', controlTotals: [...amounts.values()] };
}

async function updateCases(tx, company, date = today()) {
  const entries = await tx.all('SELECT normalized FROM lg_record WHERE company=?', [company]);
  const records = entries.map(({ normalized }) => JSON.parse(normalized));
  const { findings: flags, allocations } = reconcile(records, date, settings().companies.get(company));
  const oldMatches = new Set((await tx.all('SELECT id FROM lg_match WHERE company=? AND active=1', [company])).map(({ id }) => id));
  const unmatchedVersions = [];
  for (const match of allocations) {
    const version = key([match.id, match.bank.version, match.payment.version, match.amount]);
    if (!oldMatches.delete(version)) unmatchedVersions.push([company, version, 1, JSON.stringify(match), instant()]);
  }
  await insertBatches(tx, 'INSERT INTO lg_match (company,id,active,payload,first_seen)', unmatchedVersions,
    'ON CONFLICT(company,id) DO UPDATE SET active=1');
  const obsolete = [...oldMatches];
  for (let start = 0; start < obsolete.length; start += 150) {
    const ids = obsolete.slice(start, start + 150);
    await tx.run(`UPDATE lg_match SET active=0 WHERE company=? AND id IN (${ids.map(() => '?').join(',')})`, [company, ...ids]);
  }
  const existing = new Map((await tx.all('SELECT * FROM lg_case WHERE company=?', [company])).map((row) => [row.id, row]));
  const recordsByIdentity = new Map(records.map((record) => [identity(record), record]));
  const alteredRecovery = new Set();
  const recoveries = await tx.all('SELECT case_id,source,kind,external_id,version FROM lg_recovery WHERE company=?', [company]);
  for (const row of recoveries) {
    const record = recordsByIdentity.get(identity({ source: row.source, kind: row.kind, externalId: row.external_id }));
    if (!record || record.version !== row.version || record.voided) alteredRecovery.add(row.case_id);
  }
  let added = 0;
  let revised = 0;
  for (const flag of flags) {
    const { detectedOn, ...evidence } = flag;
    const fingerprint = hash(JSON.stringify(evidence));
    const old = existing.get(flag.id);
    existing.delete(flag.id);
    if (!old) {
      const data = { ...flag, owner: '', due: '', pending: null, needsReview: false, recoveryEvidenceChanged: false };
      await tx.run(`INSERT INTO lg_case
        (company,id,currency,category,status,detected_on,exposure,confirmed,recovered,active,revision,fingerprint,payload)
        VALUES (?,?,?,?,'new',?,?,0,0,1,0,?,?)`,
      [company, flag.id, flag.currency, flag.category, detectedOn, flag.exposure, fingerprint, JSON.stringify(data)]);
      await audit(tx, company, 'LossGuard', 'finding.created', { rule: flag.ruleVersion, exposure: flag.exposure }, flag.id);
      added++;
      continue;
    }
    const previous = caseFromRow(old);
    const recoveryEvidenceChanged = alteredRecovery.has(flag.id);
    if (old.active && old.fingerprint === fingerprint && previous.recoveryEvidenceChanged === recoveryEvidenceChanged) continue;
    const status = old.status === 'dismissed' ? 'new' : old.status;
    const data = { ...previous, ...evidence, recoveryEvidenceChanged,
      needsReview: !['new', 'investigating'].includes(status) || Boolean(previous.pending) || recoveryEvidenceChanged };
    await tx.run('UPDATE lg_case SET active=1,status=?,exposure=?,recovery_hold=?,revision=revision+1,fingerprint=?,payload=? WHERE company=? AND id=?',
      [status, flag.exposure, Number(recoveryEvidenceChanged), fingerprint, JSON.stringify(data), company, flag.id]);
    await audit(tx, company, 'LossGuard', 'finding.evidence_changed', { exposure: flag.exposure, recoveryEvidenceChanged }, flag.id);
    revised++;
  }
  for (const old of existing.values()) {
    const recoveryEvidenceChanged = alteredRecovery.has(old.id);
    const previous = caseFromRow(old);
    if (!old.active && previous.recoveryEvidenceChanged === recoveryEvidenceChanged) continue;
    await tx.run('UPDATE lg_case SET active=0,recovery_hold=?,revision=revision+1,payload=? WHERE company=? AND id=?',
      [Number(recoveryEvidenceChanged), JSON.stringify({ ...previous, needsReview: true, recoveryEvidenceChanged }), company, old.id]);
    await audit(tx, company, 'LossGuard', 'finding.no_longer_matches', { recoveryEvidenceChanged }, old.id);
    revised++;
  }
  return { evaluated: records.length, matched: allocations.length, added, revised };
}

async function getCase(db, member, company, id) {
  allowed(member, company);
  const row = await db.get('SELECT * FROM lg_case WHERE company=? AND id=?', [company, id]);
  if (!row) throw new AppError(404, 'Case not found');
  return caseFromRow(row);
}

function settlementValue(record) {
  if (record.voided) return 0;
  if (record.kind === 'bank' && record.direction === 'credit') return record.amount - record.fee;
  if (record.kind === 'credit') return record.applied;
  if (record.kind === 'adjustment') return record.amount;
  return 0;
}

function isSettlement(item, record) {
  if (!settlementValue(record) || item.currency !== record.currency) return false;
  if (item.invoice && record.invoice && record.supplier && ref(record.supplier) === ref(item.supplier) &&
      ref(record.invoice) === ref(item.invoice)) return true;
  return record.kind === 'bank' && item.evidence.some(({ reference, kind }) =>
    ['payment', 'bank'].includes(kind) && record.paymentRefs.some((candidate) => ref(candidate) === ref(reference)));
}

async function remaining(db, company, record) {
  const used = await db.get(`SELECT COALESCE(SUM(amount),0) AS allocated FROM lg_recovery
    WHERE company=? AND source=? AND kind=? AND external_id=?`,
  [company, record.source, record.kind, record.externalId]);
  return Math.max(0, settlementValue(record) - used.allocated);
}

async function choices(db, company, item) {
  const target = related(item);
  const records = await db.all(`SELECT normalized FROM lg_record WHERE company=? AND currency=? AND
    (invoice_key=? OR (kind='bank' AND direction='credit')) AND kind IN ('credit','adjustment','bank')`,
  [company, item.currency, target]);
  const candidates = [];
  for (const { normalized } of records) {
    const record = JSON.parse(normalized);
    if (!isSettlement(item, record)) continue;
    const available = await remaining(db, company, record);
    if (available > 0) candidates.push({ source: record.source, kind: record.kind, id: record.externalId,
      version: record.version, reference: record.reference, date: record.date, available });
    if (candidates.length >= 100) break;
  }
  return candidates;
}

async function getDetail(member, company, id) {
  const db = await database();
  const item = await getCase(db, member, company, id);
  const history = await db.all('SELECT actor,verb,at,detail FROM lg_event WHERE company=? AND case_id=? ORDER BY at DESC,id DESC LIMIT 150', [company, id]);
  return { ...item, history: history.map(({ detail, ...event }) => ({ ...event, detail: JSON.parse(detail) })),
    settlements: await choices(db, company, item) };
}

async function rawEvidence(member, company, id, index) {
  const db = await database();
  const item = await getCase(db, member, company, id);
  const reference = item.evidence[Number(index)];
  if (!Number.isSafeInteger(Number(index)) || !reference) throw new AppError(404, 'Evidence not found');
  const row = await db.get(`SELECT v.raw,v.fingerprint,v.received_at,a.pathname,a.checksum,a.key_id,m.job_id,m.row_no
    FROM lg_record_revision v LEFT JOIN lg_archive_row m ON m.company=v.company AND m.source=v.source AND m.kind=v.kind
      AND m.external_id=v.external_id AND m.version=v.version
    LEFT JOIN lg_archive a ON a.company=m.company AND a.job_id=m.job_id
    WHERE v.company=? AND v.source=? AND v.kind=? AND v.external_id=? AND v.version=?`,
  [company, reference.source, reference.kind, reference.id, reference.version]);
  if (!row) throw new AppError(404, 'Evidence not found');
  let raw;
  if (row.pathname) {
    try {
      const backend = await archive.backend();
      if (!backend) throw new Error('Evidence archive disabled');
      raw = await backend.row(row, company, row.job_id, row.row_no);
    } catch {
      throw new AppError(503, 'Private source evidence is temporarily unavailable.');
    }
  } else {
    raw = JSON.parse(row.raw);
  }
  await audit(db, company, member.subject, 'evidence.opened', { source: reference.source, version: reference.version }, id);
  return { reference, raw, storage: row.pathname ? 'private-object' : 'database',
    rawChecksum: hash(JSON.stringify(raw)), recordFingerprint: row.fingerprint, receivedAt: row.received_at };
}

function companyInfo(member) {
  const { companies } = settings();
  return [...member.scopes.entries()].map(([id, roles]) => ({ id, name: companies.get(id).name, roles }));
}

function expressions(companies, query, options = {}) {
  const params = [...companies];
  const conditions = [`company IN (${companies.map(() => '?').join(',')})`];
  for (const [filter, column] of [['from', 'detected_on>=?'], ['to', 'detected_on<=?'], ['status', 'status=?'], ['category', 'category=?']]) {
    if (query[filter]) {
      conditions.push(column);
      params.push(query[filter]);
    }
  }
  if (options.active) conditions.push("(active=1 OR confirmed>0 OR recovered>0 OR status='pending')");
  return { where: conditions.join(' AND '), params };
}

async function reportingCurrency(db, { where, params }, companies, currency) {
  const evidenceDateTotals = await db.all(`SELECT company,currency,detected_on AS on_date,
    CAST(COALESCE(SUM(CASE WHEN active=1 AND status<>'dismissed' THEN exposure ELSE 0 END),0) AS TEXT) AS exposure,
    CAST(COALESCE(SUM(confirmed),0) AS TEXT) AS confirmed
    FROM lg_case WHERE ${where} GROUP BY company,currency,detected_on`, params);
  const recoveries = await db.all(`SELECT c.company,c.currency,COALESCE(b.settlement_on,SUBSTR(r.approved_at,1,10)) AS on_date,
    CAST(SUM(r.amount) AS TEXT) AS recovered
    FROM (SELECT company,id,currency,recovery_hold FROM lg_case WHERE ${where}) c
    JOIN lg_recovery r ON r.company=c.company AND r.case_id=c.id
    LEFT JOIN lg_recovery_basis b ON b.company=r.company AND b.id=r.id
    WHERE c.recovery_hold=0 GROUP BY c.company,c.currency,on_date`, params);
  const fx = await db.all(`SELECT company,normalized FROM lg_record WHERE kind='fx' AND company IN (${companies.map(() => '?').join(',')})`, companies);
  const dated = [...evidenceDateTotals, ...recoveries].map(({ on_date, ...row }) => ({ ...row, on: on_date }));
  return convert(dated, fx.map(({ company, normalized }) => ({ company, record: JSON.parse(normalized) })), currency);
}

async function report(member, query) {
  const db = await database();
  const companies = query.company ? (allowed(member, query.company), [query.company]) : [...member.scopes.keys()];
  if (!companies.length) return { counts: [], companies: [], cases: [] };
  const { where, params } = expressions(companies, query, { active: true });
  const cases = await db.all(`SELECT * FROM lg_case WHERE ${where} ORDER BY exposure DESC,company,id LIMIT 100 OFFSET ?`,
    [...params, query.offset]);
  const counts = await db.all(`SELECT company,currency,COUNT(*) AS cases,
    CAST(COALESCE(SUM(CASE WHEN active=1 AND status<>'dismissed' THEN exposure ELSE 0 END),0) AS TEXT) AS exposure,
    CAST(COALESCE(SUM(confirmed),0) AS TEXT) AS confirmed,
    CAST(COALESCE(SUM(CASE WHEN recovery_hold=0 THEN recovered ELSE 0 END),0) AS TEXT) AS recovered,
    SUM(CASE WHEN status NOT IN ('recovered','dismissed') OR recovery_hold=1 THEN 1 ELSE 0 END) AS open,
    SUM(CASE WHEN due_on<>'' AND due_on<? AND status NOT IN ('recovered','dismissed') THEN 1 ELSE 0 END) AS overdue
    FROM lg_case WHERE ${where} GROUP BY company,currency ORDER BY company,currency`, [today(), ...params]);
  const converted = query.reporting ? await reportingCurrency(db, { where, params }, companies, query.reporting) : null;
  return { counts, converted, companies: companyInfo(member), cases: cases.map((row) => {
    const { evidence, pending, ...item } = caseFromRow(row);
    return { ...item, evidenceCount: evidence.length, pending: Boolean(pending) };
  }) };
}

module.exports = {
  database, lock, audit, enqueue, learnRecords, updateCases, getCase, getDetail, rawEvidence,
  companyInfo, report, caseFromRow, settlementValue, isSettlement, remaining, instant,
};
