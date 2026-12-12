'use strict';

const { normalize, today, CSV_COLUMNS, CURRENCIES } = require('./records');
const { findings } = require('./rules');
const { convert } = require('./fx');
const { sampleInsight } = require('./insight');
const sampleReviews = require('./sample-insights.json');

function example() {
  const asOf = today();
  const shift = (offset) => new Date(Date.parse(asOf) - offset * 86400000).toISOString().slice(0, 10);
  const rateRows = [
    { kind: 'fx', id: 'FX-USD-BDT', reference: 'Illustrative treasury closing rate USD/BDT', currency: 'USD', quote_currency: 'BDT', date: asOf, rate: '121.50' },
    { kind: 'fx', id: 'FX-BDT-USD', reference: 'Illustrative treasury closing rate BDT/USD', currency: 'BDT', quote_currency: 'USD', date: asOf, rate: '0.00823045' },
  ];
  const businesses = [
    {
      id: 'sample-manufacturing', name: 'Sample Manufacturing',
      transactions: [
        { kind: 'order', id: 'PO-193', reference: 'PO-193', item: 'Resin', quantity: 1000, amount: 800000 },
        { kind: 'receipt', id: 'GR-453', reference: 'GR-453', po_ref: 'PO-193', item: 'Resin', quantity: 850 },
        { kind: 'invoice', id: 'INV-2401-1', reference: 'INV-2401', po_ref: 'PO-193', item: 'Resin', quantity: 1000, amount: 900000 },
        { kind: 'payment', id: 'P-2101', reference: 'P-2101', invoice_ref: 'INV-2401', amount: 900000 },
        { kind: 'payment', id: 'P-2167', reference: 'P-2167', invoice_ref: 'INV-2401', amount: 900000 },
        { kind: 'bank', id: 'B-325', reference: 'B-325', payment_refs: 'P-2101|P-2167', direction: 'debit', amount: 1800250, fee: 250 },
        { kind: 'bank', id: 'B-326', reference: 'REFUND-326', invoice_ref: 'INV-2401', direction: 'credit', amount: 300000 },
        { kind: 'credit', id: 'CN-733', reference: 'CN-733', invoice_ref: 'INV-2311', due_date: shift(8), amount: 220000, applied: 25000 },
      ],
    },
    {
      id: 'sample-distribution', name: 'Sample Distribution',
      transactions: [
        { kind: 'invoice', id: 'INV-4005', reference: 'INV-4005', amount: 400000 },
        { kind: 'payment', id: 'P-3103', reference: 'P-3103', invoice_ref: 'INV-4005', amount: 125000 },
        { kind: 'payment', id: 'P-3104', reference: 'P-3104', invoice_ref: 'INV-4005', amount: 275000 },
        { kind: 'bank', id: 'B-561', reference: 'B-561', payment_refs: 'P-3103|P-3104', direction: 'debit', amount: 400080, fee: 80 },
        { kind: 'bank', id: 'B-562', reference: 'B-562', direction: 'debit', amount: 165000 },
        { kind: 'credit', id: 'CN-333', reference: 'CN-333', invoice_ref: 'INV-3955', due_date: shift(2), amount: 70000, applied: 12000 },
        { kind: 'credit', id: 'CN-USD-14', reference: 'CN-USD-14', invoice_ref: 'INV-USD-402', currency: 'USD', due_date: shift(3), amount: '2400.00', applied: '400.00' },
      ],
    },
  ];
  const cases = [];
  const records = {};
  const downloads = {};
  const rates = [];
  for (const business of businesses) {
    const raw = [...business.transactions, ...rateRows].map((row) => ({
      date: shift(26), currency: 'BDT', supplier: business.id.endsWith('manufacturing') ? 'Demo Industrial Supplies' : 'Demo Distribution Partners',
      version: 1, ...row,
    }));
    const normalized = raw.map((item) => normalize(item, { id: 'sample' }));
    rates.push(...normalized.filter(({ kind }) => kind === 'fx').map((record) => ({ company: business.id, record })));
    records[business.id] = raw;
    downloads[business.id] = CSV_COLUMNS.join(',') + '\r\n' + raw.map((record) => CSV_COLUMNS.map((column) => record[column] ?? '').join(',')).join('\r\n') + '\r\n';
    const flags = findings(normalized, asOf).map((item) => ({
      ...item, company: business.id, status: 'new', confirmed: 0, recovered: 0, active: true, insight: sampleInsight(item, sampleReviews),
      revision: 0, owner: '', due: '', pending: null, evidenceCount: item.evidence.length,
    }));
    cases.push(...flags);

  }
  return {
    companies: businesses.map(({ id, name }) => ({ id, name, roles: [] })),
    cases, records, downloads, rates, currencies: CURRENCIES, sample: true,
    template: CSV_COLUMNS.join(',') + '\r\n',
  };
}

function sampleReport(filters = {}) {
  const { rates, ...sample } = example();
  const { company, category, status, from, to, reporting } = filters;
  const cases = sample.cases.filter((item) => (!company || item.company === company) &&
    (!category || item.category === category) && (!status || item.status === status) &&
    (!from || item.detectedOn >= from) && (!to || item.detectedOn <= to));
  const groups = new Map();
  for (const item of cases) {
    const key = item.company + '|' + item.currency;
    const sum = groups.get(key) || { company: item.company, currency: item.currency, exposure: 0n, confirmed: '0', recovered: '0', open: 0, cases: 0 };
    sum.exposure += BigInt(item.exposure);
    sum.open++;
    sum.cases++;
    groups.set(key, sum);
  }
  const counts = [...groups.values()].map(({ exposure, ...row }) => ({ ...row, exposure: exposure.toString() }));
  const converted = reporting ? convert(counts.map((row) => ({ ...row, on: cases.find((item) => item.company === row.company).detectedOn })), rates, reporting) : null;
  return { ...sample, cases, counts, converted };
}

module.exports = { example, sampleReport };
