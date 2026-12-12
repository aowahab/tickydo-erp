'use strict';

const fs = require('node:fs/promises');
const { createHash, createHmac } = require('node:crypto');
const { manualRows } = require('../lib/lossguard-enterprise/records');
const { KEY } = require('../lib/lossguard-enterprise/config');

async function main() {
  const [, , file, id] = process.argv;
  const endpoint = process.env.LOSSGUARD_ENTERPRISE_ORIGIN;
  const secret = process.env.LOSSGUARD_FEED_SECRET;
  if (!file || !KEY.test(id || '') || !endpoint || !secret || secret.length < 24) {
    throw new Error('Supply the source file, feed ID, LOSSGUARD_ENTERPRISE_ORIGIN and LOSSGUARD_FEED_SECRET.');
  }
  const url = new URL(endpoint);
  if (url.protocol !== 'https:' || url.href !== url.origin + '/') throw new Error('Expected an HTTPS group-workspace origin.');
  const info = await fs.stat(file);
  if (info.size > 700000) throw new Error('Use feed files up to 700 KB.');
  const bytes = await fs.readFile(file);
  let rows;
  if (file.toLowerCase().endsWith('.json')) {
    try { rows = JSON.parse(bytes.toString('utf8')); } catch { throw new Error('The source file is not valid JSON.'); }
  } else {
    rows = (await manualRows({ filename: file.split(/[\\/]/).at(-1), content: bytes.toString('base64') })).records;
  }
  if (!Array.isArray(rows) || rows.length > 5000) throw new Error('Expected an array of up to 5,000 records.');
  const payload = JSON.stringify({ id: createHash('sha256').update(bytes).digest('hex'), records: rows });
  if (Buffer.byteLength(payload) > 650000) throw new Error('Split this feed into smaller batches.');
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', secret).update(timestamp + '.' + payload).digest('hex');
  const result = await fetch(new URL('/api/lossguard/enterprise/hooks/' + id, url), {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { 'Content-Type': 'application/json', 'X-LossGuard-Timestamp': timestamp, 'X-LossGuard-Signature': 'sha256=' + signature },
    body: JSON.stringify({ payload }),
  });
  if (!result.ok) throw new Error('Feed request failed with HTTP ' + result.status);
  const response = await result.json();
  console.log(response.queued ? 'File queued for reconciliation.' : 'This file was already queued.');
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
