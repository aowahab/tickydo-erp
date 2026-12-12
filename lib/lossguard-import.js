'use strict';

const { parse } = require('csv-parse/sync');
const yauzl = require('yauzl');
const { AppError } = require('./errors');

const MAX_FILE = 700_000;
const MAX_ROWS = 5_000;
const MAX_COLUMNS = 52;
const COLUMNS = [
  'type', 'record_id', 'date', 'vendor', 'invoice', 'item', 'location',
  'amount', 'approved_amount', 'unit_price', 'benchmark_unit_price',
  'quantity', 'discount_pct', 'approved_discount_pct', 'expected_qty',
  'counted_qty', 'unit_cost', 'claimed_amount', 'due_date',
];

function invalid(message) {
  throw new AppError(400, message);
}

function string(value, field, required = false) {
  const text = String(value ?? '').trim().normalize('NFKC');
  if (text.length > 120 || (required && !text)) invalid(`Enter a valid ${field} (up to 120 characters).`);
  return text;
}

function decimal(value, field, places = 2, limit = 10_000_000_000) {
  const text = String(value ?? '').trim();
  const pattern = places ? new RegExp(`^\\d+(?:\\.\\d{1,${places}})?$`) : /^\d+$/;
  if (!pattern.test(text)) {
    invalid(`Enter ${field} as a nonnegative number with up to ${places} decimal places.`);
  }
  const [whole, fraction = ''] = text.split('.');
  const result = Number(whole) * 10 ** places + Number(fraction.padEnd(places, '0'));
  if (!Number.isSafeInteger(result) || result > limit) invalid(`${field} exceeds the supported range.`);
  return result;
}

function date(value, field) {
  if (value instanceof Date && !Number.isFinite(+value)) invalid(`Enter ${field} as YYYY-MM-DD.`);
  const input = value instanceof Date ? value.toISOString().slice(0, 10) : String(value ?? '').trim();
  const parsed = new Date(`${input}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input) || !Number.isFinite(+parsed) || parsed.toISOString().slice(0, 10) !== input) {
    invalid(`Enter ${field} as YYYY-MM-DD.`);
  }
  return input;
}

function normalize(row) {
  const type = string(row.type, 'type', true).toLowerCase();
  const recordId = string(row.record_id, 'record_id', true);
  const base = { type, recordId, date: date(row.date, 'date') };
  const text = (field) => string(row[field], field, true);
  const money = (field) => decimal(row[field], field);
  const qty = (field) => decimal(row[field], field, 3, 100_000_000);
  const pct = (field) => decimal(row[field], field, 2, 10_000);
  switch (type) {
    case 'payment':
      return { ...base, vendor: text('vendor'), invoice: text('invoice'), amount: money('amount'),
        approved: String(row.approved_amount ?? '').trim() === '' ? null : money('approved_amount') };
    case 'purchase':
      return { ...base, vendor: text('vendor'), item: text('item'), invoice: text('invoice'),
        unitPrice: money('unit_price'), benchmark: money('benchmark_unit_price'), quantity: qty('quantity') };
    case 'discount':
      return { ...base, invoice: text('invoice'), amount: money('amount'),
        discount: pct('discount_pct'), approvedDiscount: pct('approved_discount_pct') };
    case 'stock':
      return { ...base, item: text('item'), location: text('location'), expected: qty('expected_qty'),
        counted: qty('counted_qty'), unitCost: money('unit_cost') };
    case 'credit': {
      const credit = { ...base, vendor: text('vendor'), invoice: text('invoice'), amount: money('amount'),
        claimed: money('claimed_amount'), due: date(row.due_date, 'due_date') };
      if (credit.claimed > credit.amount || credit.due < credit.date) invalid('Check the claimed amount and due date.');
      return credit;
    }
    default:
      return invalid('Type must be payment, purchase, discount, stock or credit.');
  }
}

function checkWorksheet(bytes, Parser) {
  const parser = new Parser();
  let worksheet;
  let rows = 0;
  parser.on('openTag', (name, attrs, decode) => {
    const tag = name.split(':').pop();
    if (worksheet === undefined) worksheet = tag === 'worksheet';
    if (!worksheet) return;
    if (tag !== 'row' && tag !== 'c') return;
    const address = decode(attrs().r || '');
    if (tag === 'row') {
      rows++;
      if (rows > MAX_ROWS + 1 || (address && (!/^\d+$/.test(address) || Number(address) > MAX_ROWS + 1))) {
        throw new Error('Worksheet row limit exceeded');
      }
    } else {
      const cell = /^([A-Z]{1,2})([1-9]\d*)$/.exec(address);
      const col = cell?.[1].split('').reduce((sum, char) => sum * 26 + char.charCodeAt(0) - 64, 0);
      if (!cell || col > MAX_COLUMNS || Number(cell[2]) > MAX_ROWS + 1) {
        throw new Error('Worksheet dimensions exceed import limits');
      }
    }
  });
  parser.on('error', (error) => { throw error; });
  parser.parse(bytes.toString('utf8'));
}

async function checkWorkbook(buffer) {
  const { Parser } = await import('saxen');
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (error, zip) => {
      if (error) return reject(error);
      let expanded = 0;
      const limit = 12_000_000;
      zip.on('error', reject);
      zip.on('end', resolve);
      if (zip.entryCount > 128) {
        zip.close();
        return reject(new Error('Too many spreadsheet entries'));
      }
      zip.on('entry', (entry) => {
        expanded += entry.uncompressedSize;
        if (expanded > limit) {
          zip.close();
          return reject(new Error('Spreadsheet is too large when expanded'));
        }
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError) {
            zip.close();
            return reject(streamError);
          }
          const chunks = /\.xml$/i.test(entry.fileName) ? [] : null;
          stream.on('error', (err) => { zip.close(); reject(err); });
          stream.on('end', () => {
            try {
              if (chunks) checkWorksheet(Buffer.concat(chunks), Parser);
              zip.readEntry();
            } catch (err) {
              zip.close();
              reject(err);
            }
          });
          if (chunks) stream.on('data', (chunk) => chunks.push(chunk));
          stream.resume();
        });
      });
      zip.readEntry();
    });
  });
}

async function readSpreadsheet({ filename, content }) {
  const name = string(filename, 'file name', true);
  const ext = /\.(csv|xlsx)$/i.exec(name)?.[1].toLowerCase();
  if (!ext) invalid('Choose a CSV or Excel (.xlsx) file.');
  if (typeof content !== 'string' || content.length > Math.ceil(MAX_FILE / 3) * 4 ||
      content.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(content)) invalid('Choose a file up to 700 KB.');
  const bytes = Buffer.from(content, 'base64');
  if (!bytes.length || bytes.length > MAX_FILE) invalid('Choose a file up to 700 KB.');
  let rows;
  try {
    if (ext === 'csv') {
      const csv = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      rows = parse(csv, { bom: true, relax_column_count_less: true, max_record_size: 16000 });
    } else {
      await checkWorkbook(bytes);
      const { readSheet } = await import('read-excel-file/node');
      rows = await readSheet(bytes);
    }
  } catch {
    invalid('Could not read the spreadsheet. Use the CSV template or save it as an unencrypted .xlsx workbook.');
  }
  if (rows.length > MAX_ROWS + 1) invalid('Import up to 5,000 data rows per file.');
  const columns = (rows.shift() || []).map((value) => String(value ?? '').trim().toLowerCase());
  if (columns.length > MAX_COLUMNS) invalid('Import up to 52 columns per file.');
  return { name, columns, rows };
}

async function parseImport(input) {
  const { name, columns, rows } = await readSpreadsheet(input);
  for (const field of ['type', 'record_id', 'date']) {
    if (!columns.includes(field)) invalid(`Missing the ${field} column. Download the template to see the supported columns.`);
  }
  const supported = columns.filter((field) => COLUMNS.includes(field));
  if (new Set(supported).size !== supported.length) invalid('The spreadsheet contains duplicate column headers.');
  const entries = [];
  for (const [index, cells] of rows.entries()) {
    if (cells.every((value) => value == null || String(value).trim() === '')) continue;
    const fields = Object.fromEntries(columns.map((column, i) => [column, cells[i]]).filter(([key]) => COLUMNS.includes(key)));
    try {
      entries.push({ row: normalize(fields), source: { filename: name, line: index + 2 } });
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      invalid(`Row ${index + 2}: ${error.message}`);
    }
  }
  if (!entries.length) invalid('Add at least one data row below the header.');
  return { name, entries };
}

module.exports = { COLUMNS, normalize, parseImport, decimal, date, readSpreadsheet };
