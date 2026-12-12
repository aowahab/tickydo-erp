'use strict';

const { identity, ref, related, key, total, add } = require('./records');

const RULE_VERSION = 'P2P-1';
const DAY = 86400000;
const basis = (record) => key([record.currency, ref(record.supplier), ref(record.po), ref(record.item)]);
const byIdentity = (a, b) => a.date.localeCompare(b.date) || identity(a).localeCompare(identity(b));

function groupIndex(items, index) {
  const groups = new Map();
  for (const item of items) {
    const group = index(item);
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(item);
  }
  return groups;
}

function rate(amount, quantity, divisor) {
  return Number((BigInt(amount) * BigInt(quantity) + BigInt(Math.floor(divisor / 2))) / BigInt(divisor));
}

function bankMatches(payments, bankDebits) {
  const index = groupIndex(payments, (p) => key([p.currency, ref(p.reference)]));
  const balance = new Map(payments.map((p) => [identity(p), p.amount]));
  const matched = new Map();
  const allocations = [];
  for (const bank of bankDebits.slice().sort(byIdentity)) {
    const refs = bank.paymentRefs.length ? bank.paymentRefs : [bank.reference];
    const candidates = refs.map((id) => index.get(key([bank.currency, ref(id)])) || []);
    if (candidates.some((matches) => matches.length !== 1)) continue;
    const linked = [...new Map(candidates.map(([payment]) => [identity(payment), payment])).values()];
    const ids = linked.map(identity);
    const available = ids.reduce((value, id) => add(value, balance.get(id)), 0);
    const net = bank.amount - bank.fee;
    // An explicitly split debit is allocated only when all of its referenced payments reconcile.
    if (net <= 0 || net > available || (ids.length > 1 && net !== available)) continue;
    for (const payment of linked) {
      const id = identity(payment);
      const applied = ids.length === 1 ? net : balance.get(id);
      if (!applied) continue;
      balance.set(id, balance.get(id) - applied);
      allocations.push({
        id: key([identity(bank), id]), currency: bank.currency, amount: applied,
        bank: { source: bank.source, id: bank.externalId, version: bank.version },
        payment: { source: payment.source, id: payment.externalId, version: payment.version },
      });
    }
    matched.set(identity(bank), linked);
  }
  return { balance, matched, allocations };
}

function lookback(items, currency) {
  let from = '9999-99-99';
  let to = '';
  for (const item of items) {
    if (item.currency !== currency) continue;
    if (item.date < from) from = item.date;
    if (item.date > to) to = item.date;
  }
  return { from, to };
}

function reconcile(records, date, { toleranceMinor = {}, bankGraceDays = 3 } = {}) {
  const active = records.filter((record) => !record.voided);
  const byKind = groupIndex(active, (record) => record.kind);
  const rows = (kind) => byKind.get(kind) || [];
  const invoices = rows('invoice');
  const unique = new Map();
  for (const payment of rows('payment').slice().sort(byIdentity)) {
    const match = key([related(payment), ref(payment.reference), payment.amount, payment.date]);
    if (!unique.has(match)) unique.set(match, payment);
  }
  const payments = [...unique.values()];
  const bankDebits = rows('bank').filter((row) => row.direction === 'debit');
  const orderByItem = groupIndex(rows('order'), basis);
  const receiptsByItem = groupIndex(rows('receipt'), basis);
  const entryGroups = groupIndex([...invoices, ...payments], related);
  const reconciled = bankMatches(payments, bankDebits);
  const relatedBanks = new Map();
  for (const bank of bankDebits) {
    for (const group of new Set((reconciled.matched.get(identity(bank)) || []).map(related))) {
      if (!relatedBanks.has(group)) relatedBanks.set(group, []);
      relatedBanks.get(group).push(bank);
    }
  }
  const purchaseChecks = new Map();
  // Allocate an order item's received quantity once across all its invoice lines.
  for (const [purchaseKey, items] of groupIndex(invoices.filter((item) => item.po && item.item), basis)) {
    const orders = orderByItem.get(purchaseKey) || [];
    const receipts = receiptsByItem.get(purchaseKey) || [];
    const ordered = total(orders, 'quantity');
    if (!ordered || !receipts.length) continue;
    let remaining = Math.min(ordered, total(receipts, 'quantity'));
    const price = total(orders) - total(orders, 'tax');
    for (const item of items.slice().sort(byIdentity)) {
      if (!item.quantity) continue;
      const quantity = Math.min(item.quantity, remaining);
      remaining -= quantity;
      purchaseChecks.set(identity(item), {
        excess: Math.max(0, item.amount - item.tax - rate(price, quantity, ordered)),
        sources: [...orders, ...receipts],
      });
    }
  }
  const output = [];
  const cutoff = new Date(Date.parse(date) - bankGraceDays * DAY).toISOString().slice(0, 10);
  const includedPayments = new Set();

  function flag(category, stableKey, exposure, issueCodes, records, title, confidence, calculations) {
    if (exposure <= (toleranceMinor[records[0].currency] || 0)) return;
    const unique = new Map(records.map((record) => [identity(record), record]));
    const evidence = [...unique.values()].sort(byIdentity).map((record) => ({
      source: record.source, kind: record.kind, id: record.externalId, version: record.version,
      date: record.date, reference: record.reference, currency: record.currency, amount: record.amount,
    }));
    const first = records[0];
    output.push({
      id: key([category, stableKey]).slice(0, 24), category, title, currency: first.currency,
      supplier: first.supplier, invoice: first.invoice, exposure, confidence,
      evidence, issueCodes, calculations, ruleVersion: RULE_VERSION, detectedOn: date,
    });
  }

  for (const [group, members] of entryGroups) {
    const tolerance = toleranceMinor[members[0].currency] || 0;
    const invoiceRows = members.filter((item) => item.kind === 'invoice');
    const paid = members.filter((item) => item.kind === 'payment').sort(byIdentity);
    let duplicates = 0;
    const uniquePayments = groupIndex(paid, (item) => item.amount);
    for (const same of uniquePayments.values()) {
      if (same.length > 1) duplicates = add(duplicates, total(same.slice(1)));
    }
    const paidOver = invoiceRows.length ? Math.max(0, total(paid) - total(invoiceRows)) : 0;
    let threeWay = 0;
    const additional = [];
    for (const item of invoiceRows) {
      const check = purchaseChecks.get(identity(item));
      if (!check) continue;
      threeWay = add(threeWay, check.excess);
      for (const source of check.sources) additional.push(source);
    }
    const issues = [];
    if (duplicates > tolerance) issues.push('Duplicate payment candidate');
    if (paidOver > tolerance) issues.push('Payments above invoiced total');
    if (threeWay > tolerance) issues.push('Invoice exceeds received or ordered value');
    const exposure = Math.max(duplicates, paidOver, threeWay);
    if (!issues.length || exposure <= tolerance) continue;
    const evidence = [...members, ...additional];
    for (const payment of paid) includedPayments.add(identity(payment));
    for (const bank of relatedBanks.get(group) || []) evidence.push(bank);
    flag('invoice', group, exposure, issues, evidence,
      `${members[0].supplier} · ${members[0].invoice}`, paidOver > tolerance || threeWay > tolerance ? 'Document match' : 'Review duplicate',
      [{ label: 'Repeated equal-amount payments', amount: duplicates },
        { label: 'Payments less invoiced total', amount: paidOver },
        { label: 'Net invoice less received quantity at order price', amount: threeWay }]);
  }

  const currencies = new Set(active.map((item) => item.currency));
  const bankCoverage = new Map([...currencies].map((currency) => [currency, lookback(bankDebits, currency)]));
  const paymentCoverage = new Map([...currencies].map((currency) => [currency, lookback(payments, currency)]));
  for (const p of payments) {
    const coverage = bankCoverage.get(p.currency);
    if (p.date > cutoff || p.date < coverage.from || p.date > coverage.to || includedPayments.has(identity(p))) continue;
    const amount = reconciled.balance.get(identity(p));
    flag('bank', identity(p), amount, ['Unmatched ledger payment'], [p], `Payment ${p.reference}`, 'Review match',
      [{ label: 'Payment amount less allocated bank debits', amount }]);
  }
  for (const b of bankDebits) {
    const coverage = paymentCoverage.get(b.currency);
    if (b.date > cutoff || b.date < coverage.from || b.date > coverage.to || reconciled.matched.has(identity(b))) continue;
    flag('bank', identity(b), b.amount - b.fee, ['Unmatched bank debit'], [b], `Bank debit ${b.reference}`, 'Review match',
      [{ label: 'Unmatched debit excluding bank fee', amount: b.amount - b.fee }]);
  }
  for (const credit of rows('credit')) {
    if (credit.due >= date) continue;
    flag('credit', identity(credit), credit.amount - credit.applied,
      ['Overdue unapplied credit'], [credit], `Credit ${credit.reference}`, 'Document match',
      [{ label: 'Credit amount less applied credit', amount: credit.amount - credit.applied }]);
  }
  return { findings: output, allocations: reconciled.allocations };
}

const findings = (...args) => reconcile(...args).findings;
module.exports = { findings, reconcile, RULE_VERSION };
