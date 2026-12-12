'use strict';

const { createHash } = require('node:crypto');
const { AppError } = require('../errors');
const { decimal, date, readSpreadsheet } = require('../lossguard-import');
const { KINDS } = require('./config');

const CURRENCIES = { BDT: 2, USD: 2, EUR: 2, GBP: 2, INR: 2, CNY: 2, SGD: 2, AED: 2, SAR: 2, JPY: 0, KWD: 3 };
const CSV_COLUMNS = ['kind', 'id', 'version', 'date', 'currency', 'amount', 'tax', 'supplier', 'reference',
  'invoice_ref', 'po_ref', 'item', 'quantity', 'direction', 'payment_refs', 'fee', 'due_date', 'applied', 'void', 'quote_currency', 'rate'];
const RATE_SCALE = 100_000_000;
const hash = (value) => createHash('sha256').update(value).digest('hex');
const key = (parts) => hash(JSON.stringify(parts));
const dhaka = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Dhaka', dateStyle: 'short' });
const today = () => dhaka.format(new Date());

function text(value, label, required = false) {
  if (value !== undefined && value !== null && !['string', 'number'].includes(typeof value)) {
    throw new AppError(400, `Invalid ${label}`);
  }
  const clean = String(value ?? '').trim().normalize('NFKC');
  if (clean.length > 120 || (required && !clean) || /[\u0000-\u001f]/.test(clean)) throw new AppError(400, `Invalid ${label}`);
  return clean;
}

function money(value, currency, label = 'amount') {
  if (!Object.hasOwn(CURRENCIES, currency)) throw new AppError(400, 'Unsupported currency');
  return decimal(value, label, CURRENCIES[currency], 1_000_000_000_000);
}

function normalize(raw, source) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new AppError(400, 'Expected a transaction object');
  const fields = (name) => raw[source.map?.[name] || name];
  const kind = source.kind || text(fields('kind'), 'kind', true).toLowerCase();
  if (!KINDS.includes(kind)) throw new AppError(400, 'Unsupported record kind');
  const externalId = text(fields('id'), 'record ID', true);
  const rawVersion = fields('version');
  const version = rawVersion === undefined || rawVersion === '' ? 1 :
    (/^[1-9]\d*$/.test(String(rawVersion)) ? Number(rawVersion) : NaN);
  if (!Number.isSafeInteger(version) || version < 1) throw new AppError(400, 'Record version must be a positive integer');
  const currency = text(fields('currency'), 'currency', true).toUpperCase();
  const day = date(fields('date'), 'transaction date');
  const reference = text(fields('reference'), 'reference', true);
  const voidMarker = String(fields('void') ?? '').toLowerCase();
  if (!['', 'true', 'false', '0', '1'].includes(voidMarker)) throw new AppError(400, 'Invalid reversal marker');
  const voided = ['true', '1'].includes(voidMarker);
  if (kind === 'fx') {
    const quote = text(fields('quote_currency'), 'quote currency', true).toUpperCase();
    if (!Object.hasOwn(CURRENCIES, currency) || !Object.hasOwn(CURRENCIES, quote) || currency === quote) {
      throw new AppError(400, 'Use two distinct supported currencies for the exchange rate');
    }
    const rate = decimal(fields('rate'), 'exchange rate', 8, RATE_SCALE * 100000);
    if (!rate) throw new AppError(400, 'Exchange rates must be positive');
    return { source: source.id, kind, externalId, version, date: day, currency, quote, rate, reference, voided,
      supplier: '', invoice: '', direction: '', amount: 0 };
  }
  const amount = money(kind === 'receipt' ? fields('amount') || 0 : fields('amount'), currency);
  const tax = money(fields('tax') || 0, currency, 'tax');
  const fee = money(fields('fee') || 0, currency, 'fee');
  const applied = money(fields('applied') || 0, currency, 'applied credit');
  if (tax > amount || fee > amount || applied > amount) throw new AppError(400, 'Tax, fee or applied credit exceeds the record amount');
  const supplier = text(fields('supplier'), 'supplier', ['order', 'receipt', 'invoice', 'payment', 'credit', 'adjustment'].includes(kind));
  const invoice = text(fields('invoice_ref'), 'invoice reference', ['payment', 'credit', 'adjustment'].includes(kind)) || (kind === 'invoice' ? reference : '');
  const po = text(fields('po_ref'), 'purchase order reference') || (kind === 'order' ? reference : '');
  const item = text(fields('item'), 'item');
  const quantity = fields('quantity') ? decimal(fields('quantity'), 'quantity', 3, 1_000_000_000) : 0;
  const direction = text(fields('direction'), 'bank direction').toLowerCase();
  if (kind === 'bank' && !['debit', 'credit'].includes(direction)) throw new AppError(400, 'Bank direction must be debit or credit');
  const list = fields('payment_refs') || [];
  const refs = Array.isArray(list) ? list : String(list).split('|');
  if (refs.length > 50) throw new AppError(400, 'Too many payment references');
  const paymentRefs = [...new Set(refs.map((v) => text(v, 'payment reference')).filter(Boolean))].sort();
  const due = kind === 'credit' ? date(fields('due_date'), 'credit due date') : '';
  if (due && due < day) throw new AppError(400, 'Credit due date precedes record date');
  return { source: source.id, kind, externalId, version, currency, date: day, amount, tax, fee, applied,
    supplier, reference, invoice, po, item, quantity, direction, paymentRefs, due, voided };
}

async function manualRows(file) {
  const { name, columns, rows } = await readSpreadsheet(file);
  if (new Set(columns.filter(Boolean)).size !== columns.filter(Boolean).length) throw new AppError(400, 'Duplicate column headers');
  if (!['kind', 'id', 'date', 'currency', 'reference'].every((field) => columns.includes(field))) {
    throw new AppError(400, 'Use the enterprise spreadsheet template.');
  }
  const records = rows.filter((row) => row.some((val) => val != null && val !== '')).map((row) =>
    Object.fromEntries(columns.map((field, index) => {
      const cell = row[index];
      return [field, cell instanceof Date ? date(cell, field) : cell ?? ''];
    }).filter(([field]) => field))
  );
  if (!records.length) throw new AppError(400, 'The spreadsheet contains no transactions.');
  return { name, records };
}

const identity = (record) => key([record.source, record.kind, record.externalId]);
const ref = (value) => value.trim().replace(/\s+/g, ' ').toUpperCase();
const related = (record) => key([record.currency, ref(record.supplier), ref(record.invoice)]);
const add = (a, b) => {
  const result = a + b;
  if (!Number.isSafeInteger(result)) throw new AppError(400, 'Monetary total exceeds the supported range');
  return result;
};
const total = (records, field = 'amount') => records.reduce((sum, item) => add(sum, item[field]), 0);

module.exports = { CSV_COLUMNS, CURRENCIES, RATE_SCALE, normalize, manualRows, today, identity, ref, related, key, hash, money, add, total, text };
