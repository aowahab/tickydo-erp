'use strict';

const { randomUUID } = require('node:crypto');
const { AppError } = require('../errors');
const { allowed } = require('./config');
const { date } = require('../lossguard-import');
const { CURRENCIES, money, text } = require('./records');
const store = require('./store');

const STATES = ['new', 'investigating', 'confirmed', 'pending', 'partial', 'recovered', 'dismissed'];
const EDIT = ['finance', 'reviewer'];
const CATEGORIES = ['invoice', 'bank', 'credit'];
const noteFor = (input, required = true) => {
  const note = typeof input.note === 'string' ? input.note.trim() : '';
  if ((required && !note) || note.length > 1500) throw new AppError(400, 'Enter a note of up to 1,500 characters.');
  return note;
};

function filter(query) {
  const normalized = {
    company: query.company || '',
    from: query.from ? date(query.from, 'from date') : '',
    to: query.to ? date(query.to, 'to date') : '',
    status: query.status || '',
    category: query.category || '',
    reporting: query.reporting || '',
    offset: Number(query.offset || 0),
  };
  if (normalized.from && normalized.to && normalized.from > normalized.to) throw new AppError(400, 'Start date follows end date');
  if ((normalized.status && !STATES.includes(normalized.status)) || (normalized.category && !CATEGORIES.includes(normalized.category)) ||
      (normalized.reporting && !Object.hasOwn(CURRENCIES, normalized.reporting)) ||
      !Number.isSafeInteger(normalized.offset) || normalized.offset < 0 || normalized.offset > 100000) {
    throw new AppError(400, 'Invalid report filters');
  }
  return normalized;
}

function openStatus(item) {
  if (!item.confirmed) return 'investigating';
  if (item.recovered === item.confirmed) return 'recovered';
  return item.recovered ? 'partial' : 'confirmed';
}

async function settlement(tx, company, item, selection) {
  if (!selection || !['bank', 'credit', 'adjustment'].includes(selection.kind)) throw new AppError(400, 'Select settlement evidence.');
  const row = await tx.get(`SELECT normalized FROM lg_record WHERE company=? AND source=? AND kind=?
    AND external_id=? AND version=?`, [company, selection.source, selection.kind, selection.id, selection.version]);
  if (!row) throw new AppError(409, 'Settlement evidence changed. Select the latest record.');
  const record = JSON.parse(row.normalized);
  if (!store.isSettlement(item, record)) throw new AppError(400, 'Settlement does not match this case and currency.');
  return { record, available: await store.remaining(tx, company, record) };
}

async function caseAction(member, company, id, input) {
  const allowedRoles = {
    assign: EDIT, confirm: ['reviewer'], submit_recovery: EDIT, submit_dismissal: EDIT, approve: ['approver'], reject: ['approver'],
  };
  if (!Object.hasOwn(allowedRoles, input.action)) throw new AppError(400, 'Unknown case action');
  allowed(member, company, allowedRoles[input.action]);
  const db = await store.database();
  return db.tx(async (tx) => {
    await store.lock(tx, company);
    const item = await store.getCase(tx, member, company, id);
    if (item.revision !== input.revision) throw new AppError(409, 'This case changed. Reopen it before submitting.');
    const note = noteFor(input, input.action !== 'assign');
    const audit = { note };
    if (input.action === 'assign') {
      item.owner = text(input.owner, 'owner', true);
      item.due = input.due ? date(input.due, 'due date') : '';
      if (item.status === 'new') item.status = 'investigating';
      Object.assign(audit, { owner: item.owner, due: item.due });
    }
    if (input.action === 'confirm') {
      if (!item.active || item.status === 'dismissed' || item.recoveryEvidenceChanged) {
        throw new AppError(409, 'This case needs current findings and verified settlement evidence.');
      }
      if (item.pending) throw new AppError(409, 'Resolve the pending decision before changing the confirmed amount.');
      const amount = money(input.amount, item.currency);
      if (amount <= 0 || amount < item.recovered || amount > item.exposure) {
        throw new AppError(400, 'Confirmed loss must be within the current exposure and cover recorded recovery.');
      }
      item.confirmed = amount;
      item.needsReview = false;
      item.status = openStatus(item);
      audit.confirmed = amount;
    }
    if (input.action.startsWith('submit_')) {
      if (item.pending || item.status === 'dismissed' || item.status === 'recovered') {
        throw new AppError(409, 'This case cannot accept another decision request.');
      }
      if (input.action === 'submit_dismissal') {
        if (item.recovered) throw new AppError(400, 'A case with an approved recovery cannot be dismissed.');
        item.pending = { kind: 'dismissal', by: member.subject, note, at: store.instant() };
      } else {
        if (item.needsReview || !item.active || !item.confirmed) throw new AppError(409, 'Review and confirm the current finding first.');
        const { record, available } = await settlement(tx, company, item, input.evidence);
        const amount = money(input.amount, item.currency);
        if (!amount || amount > available || amount > item.confirmed - item.recovered) {
          throw new AppError(400, 'Recovery exceeds the available settlement or outstanding confirmed loss.');
        }
        item.pending = { kind: 'recovery', amount, by: member.subject, note, at: store.instant(),
          evidence: { source: record.source, kind: record.kind, id: record.externalId, version: record.version } };
      }
      item.status = 'pending';
      audit.proposal = item.pending;
    }
    if (input.action === 'approve' || input.action === 'reject') {
      const proposal = item.pending;
      if (!proposal) throw new AppError(409, 'This case has no pending decision.');
      if (proposal.by === member.subject) throw new AppError(403, 'A second person must decide this request.');
      audit.proposal = proposal;
      if (input.action === 'approve' && proposal.kind === 'recovery') {
        if (item.needsReview || !item.active) throw new AppError(409, 'Finding evidence changed. Reject this request and review the case again.');
        const { record, available } = await settlement(tx, company, item, proposal.evidence);
        if (proposal.amount > available || proposal.amount > item.confirmed - item.recovered) {
          throw new AppError(409, 'Some of this settlement or confirmed amount was already allocated.');
        }
        const recoveryId = randomUUID();
        await tx.run(`INSERT INTO lg_recovery
          (company,id,case_id,source,kind,external_id,version,amount,approved_at) VALUES (?,?,?,?,?,?,?,?,?)`,
        [company, recoveryId, id, record.source, record.kind, record.externalId, record.version, proposal.amount, store.instant()]);
        await tx.run('INSERT INTO lg_recovery_basis (company,id,settlement_on) VALUES (?,?,?)',
          [company, recoveryId, record.date]);
        item.recovered += proposal.amount;
      }
      if (input.action === 'approve' && proposal.kind === 'dismissal') {
        item.confirmed = 0;
        item.needsReview = false;
        item.status = 'dismissed';
      } else {
        item.status = openStatus(item);
      }
      item.pending = null;
    }
    await tx.run('UPDATE lg_case SET status=?,confirmed=?,recovered=?,due_on=?,revision=revision+1,payload=? WHERE company=? AND id=?',
      [item.status, item.confirmed, item.recovered, item.due, JSON.stringify(item), company, id]);
    await store.audit(tx, company, member.subject, 'case.' + input.action, audit, id);
    return { revision: item.revision + 1, status: item.status };
  });
}

module.exports = { filter, caseAction, STATES, CATEGORIES };
