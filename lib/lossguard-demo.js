'use strict';

const { COLUMNS, normalize } = require('./lossguard-import');
const { findings } = require('./lossguard-rules');
const { initial, totals } = require('./lossguard');

function demo() {
  const rows = [];
  function add(type, record_id, fields) {
    rows.push({ type, record_id, date: '2026-05-06', ...fields });
  }
  const duplicate = [
    ['Delta Packaging', 1250000], ['Eastern Logistics', 375000], ['Meghna Supplies', 250000],
  ];
  for (const [i, [vendor, amount]] of duplicate.entries()) {
    const fields = { vendor, amount, invoice: `DP-${706 + i}`, approved_amount: amount };
    add('payment', `PAY-11${i}`, fields);
    add('payment', `PAY-21${i}`, { ...fields, date: '2026-05-07' });
  }
  const purchases = [
    ['Crown Industrial', 'Carton board', 950000],
    ['Riverbend Trading', 'Pallet wrap', 400000],
    ['Dhaka Fasteners', 'Steel fittings', 175000],
  ];
  for (const [i, [vendor, item, exposure]] of purchases.entries()) {
    add('purchase', `PUR-30${i}`, { vendor, item, invoice: `PO-${560 + i}`, unit_price: 5000 + exposure / 1000,
      benchmark_unit_price: 5000, quantity: 1000 });
  }
  for (const [i, amount] of [780000, 275000, 145000].entries()) {
    add('discount', `SALE-40${i}`, { invoice: `SO-${6670 + i}`, amount: amount * 5, discount_pct: 25, approved_discount_pct: 5 });
  }
  const stock = [
    ['Finished cartons', 'Chattogram warehouse', 690000], ['Seal kits', 'Gazipur plant', 320000], ['Drums', 'Dhaka depot', 165000],
  ];
  for (const [i, [item, location, exposure]] of stock.entries()) {
    add('stock', `STK-50${i}`, { item, location, expected_qty: 600, counted_qty: 100, unit_cost: exposure / 500 });
  }
  const payments = [
    ['Bayline Textiles', 540000], ['Metro Engineering', 290000], ['Padma Transport', 145000],
  ];
  for (const [i, [vendor, exposure]] of payments.entries()) {
    add('payment', `PAY-60${i}`, { vendor, invoice: `VN-${900 + i}`, amount: 200000 + exposure, approved_amount: 200000 });
  }
  const credits = [
    ['Summit Paper', 420000], ['Northstar Trading', 210000], ['Bridgeway Metals', 120000],
  ];
  for (const [i, [vendor, exposure]] of credits.entries()) {
    add('credit', `CR-70${i}`, { vendor, invoice: `CRN-${730 + i}`, amount: 20000 + exposure, claimed_amount: 20000, due_date: '2026-05-12' });
  }
  const name = 'lossguard-sample.csv';
  const entries = rows.map((row, i) => ({ row: normalize(row), source: { filename: name, line: i + 2, sample: true } }));
  const at = '2026-05-15T06:00:00.000Z';
  const cases = findings(entries, '2026-05-15').map((finding) => {
    const item = initial(finding, at);
    if (finding.type === 'stock' || finding.type === 'credit') {
      item.status = 'Tracking';
      item.recovered = Math.floor(finding.exposure / 10);
      item.history.push({
        kind: 'Case updated', note: 'Partial recovery verified against the supplier or stock reconciliation.',
        actor: item.owner, at: '2026-05-16T06:00:00.000Z',
        changes: [{ field: 'status', from: 'Review', to: item.status }, { field: 'recovered', from: 0, to: item.recovered }],
      });
    }
    if (finding.type === 'duplicate') {
      item.status = 'Assigned';
      item.history.push({
        kind: 'Case updated', note: 'Audit assigned to verify payment references.',
        actor: item.owner, at: '2026-05-16T06:00:00.000Z',
        changes: [{ field: 'status', from: 'Review', to: item.status }],
      });
    }
    return { ...item, evidenceCount: item.evidence.length };
  }).sort((a, b) => b.exposure - a.exposure);
  const template = COLUMNS.join(',') + '\r\n';
  const csv = template + rows.map((row) => COLUMNS.map((field) => row[field] ?? '').join(',')).join('\r\n') + '\r\n';
  return { cases, totals: totals(cases), imports: [{ filename: name, imported_at: at, added: rows.length, skipped: 0, flagged: cases.length }], template, csv };
}

module.exports = demo;
