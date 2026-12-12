'use strict';

const { normalize, today, CSV_COLUMNS, CURRENCIES } = require('./records');
const { findings } = require('./rules');

function example() {
  const asOf = today();
  const shift = (offset) => new Date(Date.parse(asOf) - offset * 86400000).toISOString().slice(0, 10);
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
      ],
    },
  ];
  const cases = [];
  const records = {};
  const downloads = {};
  const counts = [];
  for (const business of businesses) {
    const raw = business.transactions.map((row) => ({
      date: shift(26), currency: 'BDT', supplier: business.id.endsWith('manufacturing') ? 'Demo Industrial Supplies' : 'Demo Distribution Partners',
      version: 1, ...row,
    }));
    const normalized = raw.map((item) => normalize(item, { id: 'sample' }));
    records[business.id] = raw;
    downloads[business.id] = CSV_COLUMNS.join(',') + '\r\n' + raw.map((record) => CSV_COLUMNS.map((column) => record[column] ?? '').join(',')).join('\r\n') + '\r\n';
    const flags = findings(normalized, asOf).map((item) => ({
      ...item, company: business.id, status: 'new', confirmed: 0, recovered: 0, active: true,
      revision: 0, owner: '', due: '', pending: null, evidenceCount: item.evidence.length,
    }));
    cases.push(...flags);
    counts.push({ company: business.id, currency: 'BDT', cases: flags.length, exposure: String(flags.reduce((sum, item) => sum + item.exposure, 0)),
      confirmed: '0', recovered: '0', open: flags.length });
  }
  return {
    companies: businesses.map(({ id, name }) => ({ id, name, roles: [] })),
    cases, counts, records, downloads, currencies: CURRENCIES, sample: true,
    template: CSV_COLUMNS.join(',') + '\r\n',
  };
}

module.exports = { example };
