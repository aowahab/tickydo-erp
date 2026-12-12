'use strict';

const { CURRENCIES, RATE_SCALE } = require('./records');

const DAY = 86400000;
const SERIES_KEY = (company, base, quote) => company + '|' + base + '|' + quote;
const METRICS = ['exposure', 'confirmed', 'recovered'];

function rateSeries(sources) {
  const index = new Map();
  for (const { company, record } of sources) {
    if (record.voided) continue;
    const key = SERIES_KEY(company, record.currency, record.quote);
    if (!index.has(key)) index.set(key, new Map());
    const days = index.get(key);
    const previous = days.get(record.date);
    const conflict = Boolean(previous && (previous.conflict || previous.rate !== record.rate));
    const first = !previous || record.reference.localeCompare(previous.reference) < 0 ? record : previous;
    days.set(record.date, { ...first, conflict });
  }
  for (const [key, days] of index) index.set(key, [...days.values()].sort((a, b) => a.date.localeCompare(b.date)));
  return index;
}

function selectRate(series, bucket, target, age) {
  const candidates = series.get(SERIES_KEY(bucket.company, bucket.currency, target)) || [];
  let start = 0;
  let end = candidates.length;
  while (start < end) {
    const middle = Math.floor((start + end) / 2);
    if (candidates[middle].date <= bucket.on) start = middle + 1;
    else end = middle;
  }
  const first = candidates[start - 1];
  if (!first) return { reason: 'No rate on or before the basis date' };
  if ((Date.parse(bucket.on) - Date.parse(first.date)) / DAY > age) return { reason: 'Rate outside the freshness window' };
  if (first.conflict) return { reason: 'Conflicting rates for the same date' };
  return { rate: first.rate, date: first.date, reference: first.reference, version: first.version };
}

function minorConversion(amount, base, target, rate) {
  const numerator = amount * BigInt(rate) * 10n ** BigInt(CURRENCIES[target]);
  const denominator = BigInt(RATE_SCALE) * 10n ** BigInt(CURRENCIES[base]);
  return (numerator + denominator / 2n) / denominator;
}

function convert(buckets, sources, target, age = 7) {
  const series = rateSeries(sources);
  const companies = new Map();
  const missing = [];
  const used = new Map();
  let excluded = 0;
  const totals = { exposure: 0n, confirmed: 0n, recovered: 0n };
  for (const bucket of buckets) {
    const values = METRICS.map((field) => BigInt(bucket[field] || 0));
    if (!values.some((amount) => amount > 0n)) continue;
    const selected = bucket.currency === target ? { rate: RATE_SCALE } : selectRate(series, bucket, target, age);
    const summary = companies.get(bucket.company) || { exposure: 0n, confirmed: 0n, recovered: 0n, excluded: 0 };
    companies.set(bucket.company, summary);
    if (!selected.rate) {
      excluded++;
      summary.excluded++;
      if (missing.length < 50) missing.push({ company: bucket.company, currency: bucket.currency, on: bucket.on, reason: selected.reason });
      continue;
    }
    if (selected.reference && used.size < 50) used.set([bucket.company, bucket.currency, selected.date, selected.reference].join('|'),
      { company: bucket.company, currency: bucket.currency, ...selected });
    for (const [index, field] of METRICS.entries()) {
      const converted = minorConversion(values[index], bucket.currency, target, selected.rate);
      summary[field] += converted;
      totals[field] += converted;
    }
  }
  const format = (values) => Object.fromEntries(METRICS.map((field) => [field, values[field].toString()]));
  return {
    currency: target, ...format(totals), complete: excluded === 0, excluded, rates: [...used.values()], missing, maxRateAge: age,
    companies: [...companies].map(([company, amounts]) => ({ company, ...format(amounts), excluded: amounts.excluded })),
  };
}

module.exports = { convert };
