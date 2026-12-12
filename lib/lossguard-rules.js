'use strict';

const { createHash } = require('node:crypto');

const TYPES = {
  duplicate: { label: 'Duplicate payment', team: 'Internal audit' },
  price: { label: 'Unusual purchase price', team: 'Procurement' },
  discount: { label: 'Excess discount', team: 'Finance' },
  stock: { label: 'Stock mismatch', team: 'Supply chain' },
  overpayment: { label: 'Payment over approval', team: 'Finance' },
  credit: { label: 'Unclaimed supplier credit', team: 'Accounts payable' },
};
const taka = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
const money = (amount) => `৳${taka.format(amount / 100)}`;
const qty = (amount) => taka.format(amount / 1000);
const pct = (value) => `${value / 100}%`;
const digest = (parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const canonical = (s) => s.toLowerCase().replace(/\s+/g, ' ');
const rowId = (row, sample) => digest(sample ? ['sample', row.type, canonical(row.recordId)] : [row.type, canonical(row.recordId)]);
const scale = (a, b, divisor) => Number((BigInt(a) * BigInt(b) + BigInt(divisor / 2)) / BigInt(divisor));

function findings(entries, today) {
  const results = [];
  const payments = new Map();
  function flag(type, key, title, exposure, explanation, evidence) {
    if (exposure <= 0) return;
    const id = digest([type, key]).slice(0, 20);
    results.push({
      id, code: `LG-${id.slice(0, 7).toUpperCase()}`, type, title, exposure, explanation, evidence,
    });
  }
  for (const entry of entries) {
    const { row } = entry;
    const key = rowId(row, entry.source.sample);
    const single = [entry];
    if (row.type === 'payment') {
      const match = digest([entry.source.sample === true, canonical(row.vendor), canonical(row.invoice), row.amount]);
      if (!payments.has(match)) payments.set(match, []);
      payments.get(match).push(entry);
    } else if (row.type === 'purchase' && row.unitPrice > row.benchmark) {
      flag('price', key, `${row.item} above benchmark`, scale(row.unitPrice - row.benchmark, row.quantity, 1000),
        `${row.vendor} charged ${money(row.unitPrice)} per unit against a benchmark of ${money(row.benchmark)}. The difference applies to ${qty(row.quantity)} units on invoice ${row.invoice}.`, single);
    } else if (row.type === 'discount' && row.discount > row.approvedDiscount) {
      flag('discount', key, `Excess discount on ${row.invoice}`, scale(row.amount, row.discount - row.approvedDiscount, 10000),
        `Invoice ${row.invoice} received a ${pct(row.discount)} discount. The approved limit was ${pct(row.approvedDiscount)} on ${money(row.amount)} in gross sales.`, single);
    } else if (row.type === 'stock' && row.expected !== row.counted) {
      const variance = Math.abs(row.expected - row.counted);
      const direction = row.expected > row.counted ? 'shortage' : 'overage';
      flag('stock', key, `${row.item} ${direction} at ${row.location}`, scale(row.unitCost, variance, 1000),
        `The count at ${row.location} was ${qty(row.counted)} units against ${qty(row.expected)} expected. The ${qty(variance)}-unit ${direction} was valued at ${money(row.unitCost)} per unit. Reconcile the count and ledger before confirming a loss.`, single);
    } else if (row.type === 'credit' && row.due < today) {
      flag('credit', key, `Overdue credit from ${row.vendor}`, row.amount - row.claimed,
        `Supplier credit ${row.invoice} was due on ${row.due}. Of ${money(row.amount)}, ${money(row.claimed)} has been claimed.`, single);
    }
  }
  for (const group of payments.values()) {
    const [original, ...matches] = group;
    const { row } = original;
    for (const extra of matches) {
      flag('duplicate', rowId(extra.row, extra.source.sample), `Repeated payment to ${row.vendor}`, extra.row.amount,
        `Payment ${extra.row.recordId} matches ${row.recordId} on supplier, invoice ${row.invoice}, and amount (${money(row.amount)}). Check the bank references before requesting recovery.`, [original, extra]);
    }
    if (row.approved !== null && row.amount > row.approved) {
      flag('overpayment', rowId(row, original.source.sample), `Payment above approval for ${row.vendor}`, row.amount - row.approved,
        `Payment ${row.recordId} for invoice ${row.invoice} was ${money(row.amount)}. The approved amount was ${money(row.approved)}.`, [original]);
    }
  }
  return results;
}

module.exports = { TYPES, findings, rowId };
