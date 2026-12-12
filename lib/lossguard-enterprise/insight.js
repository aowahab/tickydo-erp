'use strict';

const { randomUUID } = require('node:crypto');
const { AppError } = require('../errors');
const { allowed, settings } = require('./config');
const store = require('./store');
const { hash, today } = require('./records');

const PROMPT_VERSION = 'audit-review-v1';
const MODEL = 'openai/gpt-4.1-mini';
const SYSTEM = [
  'You assist a financial controls reviewer. The supplied JSON contains an anonymous rule-based finding.',
  'Give one short finding summary and three practical verification steps in both English and Bangla.',
  'Describe suspected exceptions as candidates. Do not claim fraud, payment, or recovery has been verified.',
  'Use only the provided issue and evidence types. Never invent parties, source identifiers, dates, amounts, or evidence.',
  'Use no digits in any reply field. The interface displays amounts from its ledger separately.',
  'Recommend evidence checks only. Do not instruct anyone to send funds, alter source records, or approve automatically.',
].join(' ');

const GUIDE = {
  invoice: {
    en: { summary: 'The invoice records show a supplier payment or receiving exception that needs review.',
      steps: ['Compare the purchase order, goods receipt and invoice.', 'Match payment references to the bank statement and check for reversals.', 'Record the source evidence before assigning a confirmed loss.'] },
    bn: { summary: 'সরবরাহকারীর বিল, পণ্য গ্রহণ বা পেমেন্টের হিসাবে একটি গরমিল যাচাই করা দরকার।',
      steps: ['ক্রয়াদেশ, পণ্য গ্রহণের রেকর্ড ও বিল মিলিয়ে দেখুন।', 'ব্যাংক স্টেটমেন্টে পেমেন্টের রেফারেন্স ও reversal যাচাই করুন।', 'ক্ষতির অঙ্ক নিশ্চিত করার আগে সোর্স প্রমাণ নথিভুক্ত করুন।'] },
  },
  bank: {
    en: { summary: 'The reconciliation rules could not fully match a payment or bank debit to the available records.',
      steps: ['Check the bank reference, booking date and fees.', 'Look for split payments or a reversal in the source ledger.', 'Record the matching evidence or keep the exception open for review.'] },
    bn: { summary: 'পেমেন্ট বা ব্যাংক ডেবিটটি পাওয়া রেকর্ডের সঙ্গে পুরোপুরি মেলেনি।',
      steps: ['ব্যাংক রেফারেন্স, বুকিংয়ের তারিখ ও ফি যাচাই করুন।', 'লেজারে ভাগ করা পেমেন্ট বা reversal আছে কি না দেখুন।', 'মিলে যাওয়া প্রমাণ নথিভুক্ত করুন, অথবা যাচাইয়ের জন্য কেস খোলা রাখুন।'] },
  },
  credit: {
    en: { summary: 'An overdue supplier credit appears to have an unapplied balance.',
      steps: ['Check the original credit note and its due date.', 'Compare applied credits with the supplier ledger and statement.', 'Attach proof of settlement before asking for recovery approval.'] },
    bn: { summary: 'মেয়াদ পেরোনো সরবরাহকারী ক্রেডিটের একটি অংশ এখনও সমন্বয় হয়নি বলে দেখা যাচ্ছে।',
      steps: ['মূল ক্রেডিট নোট ও মেয়াদ যাচাই করুন।', 'সরবরাহকারীর লেজার ও স্টেটমেন্টে সমন্বয়ের অঙ্ক মিলিয়ে দেখুন।', 'রিকভারি অনুমোদনের আগেই নিষ্পত্তির প্রমাণ যুক্ত করুন।'] },
  },
};

const LANGUAGE = {
  type: 'object', additionalProperties: false, required: ['summary', 'steps'],
  properties: { summary: { type: 'string' }, steps: { type: 'array', items: { type: 'string' } } },
};
const SCHEMA = { type: 'object', additionalProperties: false, required: ['en', 'bn'], properties: { en: LANGUAGE, bn: LANGUAGE } };

function facts(item) {
  const counts = {};
  for (const row of item.evidence) counts[row.kind] = (counts[row.kind] || 0) + 1;
  return {
    category: item.category,
    issues: item.issueCodes,
    evidenceTypes: Object.keys(counts).sort(),
    bankOrCreditEvidence: Boolean(counts.bank || counts.credit),
  };
}

function clean(reply) {
  const output = {};
  for (const language of ['en', 'bn']) {
    const entry = reply?.[language];
    const strings = [entry?.summary, ...(Array.isArray(entry?.steps) ? entry.steps : [])];
    if (strings.length !== 4 || strings.some((text) => typeof text !== 'string' || !text.trim() ||
      text.length > 320 || /[0-9০-৯]|https?:|[<>]/i.test(text))) throw new Error('Invalid model output');
    if (language === 'bn' && !strings.every((text) => /[\u0980-\u09FF]/.test(text))) throw new Error('Missing Bangla review text');
    output[language] = { summary: strings[0].trim(), steps: strings.slice(1).map((s) => s.trim()) };
  }
  return output;
}

function fallback(item, available = false) {
  return { method: 'rules', available, ...GUIDE[item.category] };
}

function sampleInsight(item, dataset) {
  const generation = dataset?.entries?.[hash(JSON.stringify(facts(item)))];
  if (!generation) return fallback(item);
  return { method: 'ai-sample', model: dataset.model, available: false, ...clean(generation) };
}

function options(company) {
  const policy = settings().companies.get(company);
  const token = process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN;
  const model = process.env.LOSSGUARD_AI_MODEL || MODEL;
  return { enabled: policy?.aiEnabled && Boolean(token), token, model, limit: policy?.aiDailyLimit || 12 };
}

function fingerprint(item, model) {
  return hash(JSON.stringify([PROMPT_VERSION, model, facts(item)]));
}

async function requestModel(model, token, input) {
  const response = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(14000),
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model, max_tokens: 900, temperature: 0.2,
      messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: JSON.stringify(input) }],
      response_format: { type: 'json_schema', json_schema: { name: 'lossguard_review', strict: true, schema: SCHEMA } },
      providerOptions: { gateway: { zeroDataRetention: true } },
    }),
  });
  if (!response.ok) throw new Error('Model request failed');
  const data = await response.json();
  const result = data?.choices?.[0];
  if (result?.finish_reason !== 'stop' || typeof result.message?.content !== 'string') throw new Error('Model output incomplete');
  return clean(JSON.parse(result.message.content));
}

async function cached(db, company, id, version) {
  return db.get('SELECT state,result,model,updated_at FROM lg_insight WHERE company=? AND case_id=? AND version=?', [company, id, version]);
}

function output(saved, item, enabled) {
  return saved?.state === 'done' ?
    { method: 'ai', available: enabled, model: saved.model, generatedAt: saved.updated_at, ...JSON.parse(saved.result) } :
    fallback(item, enabled);
}

async function read(member, company, id) {
  const db = await store.database();
  const item = await store.getCase(db, member, company, id);
  const config = options(company);
  // Disabling the company policy also hides previously generated recommendations.
  const permitted = settings().companies.get(company)?.aiEnabled === true;
  const saved = permitted ? await cached(db, company, id, fingerprint(item, config.model)) : null;
  return output(saved, item, config.enabled);
}

async function generate(member, company, id) {
  allowed(member, company, ['finance', 'reviewer', 'approver']);
  const config = options(company);
  if (!config.enabled) throw new AppError(503, 'Live AI is disabled for this company.');
  const db = await store.database();
  const item = await store.getCase(db, member, company, id);
  const version = fingerprint(item, config.model);
  const lease = randomUUID();
  const previously = await db.tx(async (tx) => {
    await store.lock(tx, company);
    const row = await cached(tx, company, id, version);
    if (row?.state === 'done') return row;
    if (row && Date.now() - Date.parse(row.updated_at) < 60000) {
      throw new AppError(429, 'A review request is already running or cooling down. Try again in a minute.');
    }
    const day = today();
    const current = await tx.get('SELECT used FROM lg_ai_daily WHERE company=? AND day=?', [company, day]);
    if ((current?.used || 0) >= config.limit) throw new AppError(429, 'The company has reached its daily AI review limit.');
    await tx.run(`INSERT INTO lg_ai_daily(company,day,used) VALUES (?,?,1)
      ON CONFLICT(company,day) DO UPDATE SET used=lg_ai_daily.used+1`, [company, day]);
    await tx.run(`INSERT INTO lg_insight(company,case_id,version,state,model,token,updated_at)
      VALUES (?,?,?,'running',?,?,?) ON CONFLICT(company,case_id,version) DO UPDATE SET
      state='running',token=excluded.token,updated_at=excluded.updated_at`, [company, id, version, config.model, lease, store.instant()]);
    return null;
  });
  if (previously) return output(previously, item, true);
  let result;
  try {
    result = await requestModel(config.model, config.token, facts(item));
  } catch {
    await db.run("UPDATE lg_insight SET state='failed',updated_at=? WHERE company=? AND case_id=? AND version=? AND token=?",
      [store.instant(), company, id, version, lease]);
    throw new AppError(503, 'AI guidance is temporarily unavailable. Rule guidance is still available.');
  }
  await db.tx(async (tx) => {
    await tx.run("UPDATE lg_insight SET state='done',result=?,updated_at=? WHERE company=? AND case_id=? AND version=? AND token=?",
      [JSON.stringify(result), store.instant(), company, id, version, lease]);
    await store.audit(tx, company, member.subject, 'ai.review_generated', { model: config.model, version: PROMPT_VERSION }, id);
  });
  return read(member, company, id);
}

module.exports = { read, generate, facts, clean, SYSTEM, MODEL, sampleInsight };
