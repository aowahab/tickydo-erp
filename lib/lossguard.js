'use strict';

const { getDb, openPg } = require('./db');
const schema = require('./lossguard-schema');
const { AppError } = require('./errors');
const { decimal, parseImport } = require('./lossguard-import');
const { TYPES, findings, rowId } = require('./lossguard-rules');

const OPEN = ['Review', 'Assigned', 'Tracking'];
const STATUSES = [...OPEN, 'Recovered', 'Dismissed'];
const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Dhaka', dateStyle: 'short' });
const operator = () => process.env.APP_USERNAME || 'ERP operator';
let dedicatedDb;

function getWorkspaceDb() {
  if (!process.env.LOSSGUARD_STORE_DSN) return getDb();
  if (!dedicatedDb) {
    dedicatedDb = (async () => {
      const db = openPg(process.env.LOSSGUARD_STORE_DSN);
      await db.exec(schema);
      return db;
    })().catch((error) => {
      dedicatedDb = null;
      throw error;
    });
  }
  return dedicatedDb;
}

function event({ kind, note = '', actor = operator(), at = new Date().toISOString(), changes = [] }) {
  return { kind, note, actor, at, changes };
}

function initial(finding, at) {
  return {
    ...finding, owner: TYPES[finding.type].team, status: 'Review', recovered: 0, createdAt: at,
    history: [event({ kind: 'Flagged', note: 'Matched the detection rule during the loss scan.', actor: 'LossGuard', at })],
  };
}

const summary = ({ evidence, history, ...fields }) => ({
  ...fields, evidenceCount: evidence.length, sample: evidence.some(({ source }) => source.sample === true),
});

function totals(cases) {
  const included = cases.filter((item) => item.status !== 'Dismissed');
  const active = cases.filter((item) => OPEN.includes(item.status));
  const exposure = included.reduce((sum, item) => sum + item.exposure, 0);
  const recovered = included.reduce((sum, item) => sum + item.recovered, 0);
  const outstanding = active.reduce((sum, item) => sum + item.exposure - item.recovered, 0);
  return {
    exposure, recovered, outstanding, open: active.length, types: new Set(included.map((item) => item.type)).size,
    level: outstanding >= 100_000_000 ? 'High' : outstanding >= 10_000_000 ? 'Elevated' : outstanding > 0 ? 'Low' : 'Clear',
  };
}

async function workspace() {
  const db = await getWorkspaceDb();
  const cases = (await db.all('SELECT payload, revision FROM loss_guard_cases')).map((record) =>
    summary({ ...JSON.parse(record.payload), revision: record.revision })
  ).sort((a, b) => b.exposure - a.exposure || a.code.localeCompare(b.code));
  const imports = await db.all('SELECT * FROM loss_guard_imports ORDER BY id DESC LIMIT 30');
  return { cases, imports, totals: totals(cases) };
}

async function detail(id) {
  const db = await getWorkspaceDb();
  const saved = await db.get('SELECT payload, revision FROM loss_guard_cases WHERE id = ?', [id]);
  if (!saved) throw new AppError(404, 'Case not found');
  return { ...JSON.parse(saved.payload), revision: saved.revision };
}

async function insertBatches(tx, statement, rows, suffix = '') {
  for (let i = 0; i < rows.length; i += 200) {
    const batch = rows.slice(i, i + 200);
    const placeholders = batch.map((row) => `(${row.map(() => '?').join(', ')})`);
    await tx.run(`${statement} VALUES ${placeholders.join(', ')} ${suffix}`, batch.flat());
  }
}

async function scan(tx, entries, at) {
  const cases = findings(entries, calendar.format(new Date(at)));
  let combined = 0n;
  for (const finding of cases) combined += BigInt(finding.exposure);
  if (combined > BigInt(Number.MAX_SAFE_INTEGER)) throw new AppError(400, 'Total exposure exceeds the supported monetary range.');
  const known = new Set((await tx.all('SELECT id FROM loss_guard_cases')).map((record) => record.id));
  const flagged = cases.filter(({ id }) => !known.has(id))
    .map((finding) => [finding.id, 0, JSON.stringify(initial(finding, at))]);
  await insertBatches(tx, 'INSERT INTO loss_guard_cases (id, revision, payload)', flagged);
  return flagged.length;
}

async function runScan(input) {
  const file = input ? await parseImport(input) : null;
  const sample = file && Buffer.from(require('./lossguard-demo')().csv).toString('base64') === input.content;
  const db = await getWorkspaceDb();
  return db.tx(async (tx) => {
    // Serialize imports and scans across instances to keep the first payment and case ID stable.
    const { revision } = await tx.get('UPDATE loss_guard_workspace SET revision = revision + 1 WHERE id = 1 RETURNING revision');
    const at = new Date().toISOString();
    const stored = await tx.all('SELECT id, payload FROM loss_guard_records ORDER BY batch, line');
    const entries = new Map(stored.map(({ id, payload }) => [id, JSON.parse(payload)]));
    if (!file) return { flagged: await scan(tx, entries.values(), at) };

    const added = [];
    let skipped = 0;
    for (const entry of file.entries) {
      if (sample) entry.source.sample = true;
      const id = rowId(entry.row, entry.source.sample);
      const existing = entries.get(id);
      if (!existing) {
        entries.set(id, entry);
        added.push([id, revision, entry.source.line, JSON.stringify(entry)]);
      } else {
        if (JSON.stringify(existing.row) !== JSON.stringify(entry.row)) {
          throw new AppError(409, `Row ${entry.source.line}: record ${entry.row.recordId} already exists with different values. The import was canceled.`);
        }
        skipped++;
      }
    }
    await insertBatches(tx, 'INSERT INTO loss_guard_records (id, batch, line, payload)', added);
    const flagged = await scan(tx, entries.values(), at);
    await tx.run(`INSERT INTO loss_guard_imports (id, filename, imported_at, added, skipped, flagged)
      VALUES (?, ?, ?, ?, ?, ?)`, [revision, file.name, at, added.length, skipped, flagged]);
    return { added: added.length, skipped, flagged };
  });
}

async function update(id, input) {
  const saved = await detail(id);
  const current = { ...saved };
  delete current.revision;
  const owner = typeof input.owner === 'string' ? input.owner.trim() : '';
  const note = typeof input.note === 'string' ? input.note.trim() : '';
  const status = input.status;
  if (input.revision !== saved.revision) throw new AppError(409, 'This case changed. Reopen it before saving.');
  if (owner.length > 120 || note.length > 1000 || !owner || !STATUSES.includes(status)) {
    throw new AppError(400, 'Choose a valid status, enter an owner, and keep the note within 1,000 characters.');
  }
  const recovered = decimal(input.recovered, 'recovered amount', 2, Number.MAX_SAFE_INTEGER);
  if (recovered > current.exposure || (status === 'Dismissed' && recovered) || (status === 'Recovered' && !recovered)) {
    throw new AppError(400, 'Recovery must be within the flagged exposure. Recovered cases need an amount and dismissed cases need zero.');
  }
  const updates = { owner, status, recovered };
  const changes = Object.entries(updates).filter(([field, value]) => current[field] !== value)
    .map(([field, value]) => ({ field, from: current[field], to: value }));
  if (!changes.length && !note) return saved;
  if (((status !== current.status && !OPEN.includes(status)) || recovered !== current.recovered) && !note) {
    throw new AppError(400, 'Add a note when recording recovery or closing the case.');
  }
  const payload = {
    ...current, ...updates,
    history: [...current.history, event({ kind: changes.length ? 'Case updated' : 'Note added', note, changes })],
  };
  const db = await getWorkspaceDb();
  const result = await db.run('UPDATE loss_guard_cases SET payload = ?, revision = revision + 1 WHERE id = ? AND revision = ?',
    [JSON.stringify(payload), id, saved.revision]);
  if (!result.changes) throw new AppError(409, 'This case changed. Reopen it before saving.');
  return { ...payload, revision: saved.revision + 1 };
}

async function health() {
  const db = await getWorkspaceDb();
  await db.get('SELECT 1 FROM loss_guard_cases LIMIT 1');
  return { ok: true };
}

module.exports = { workspace, detail, runScan, update, initial, totals, health, getWorkspaceDb, insertBatches };
