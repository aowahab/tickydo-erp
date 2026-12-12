'use strict';

const { createCipheriv, createDecipheriv, randomBytes } = require('node:crypto');
const { gzipSync, gunzipSync } = require('node:zlib');
const { AppError } = require('../errors');
const { hash } = require('./records');

const MAX_DRAFT = 24 * 1024 * 1024;
const MAX_SEALED = MAX_DRAFT + 65536;

function keyring() {
  const value = process.env.LOSSGUARD_ARCHIVE_KEYS;
  if (!value) return null;
  const entries = Object.entries(JSON.parse(value));
  const keys = new Map(entries.map(([id, key]) => {
    if (!/^[a-z0-9_-]{1,24}$/i.test(id) || typeof key !== 'string' || !/^[a-f0-9]{64}$/i.test(key)) {
      throw new Error('Invalid private evidence archive key');
    }
    return [id, Buffer.from(key, 'hex')];
  }));
  const active = process.env.LOSSGUARD_ARCHIVE_ACTIVE_KEY || entries[0]?.[0];
  if (!keys.has(active)) throw new Error('Private evidence archive key is missing');
  return { keys, active };
}

function format(json) {
  const data = Buffer.from(JSON.stringify(json));
  if (data.length > MAX_DRAFT) throw new AppError(400, 'Evidence batch is too large. Split it into smaller batches.');
  return data;
}

function seal(bytes, pathname, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(pathname));
  const encrypted = Buffer.concat([cipher.update(gzipSync(bytes)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
}

function unseal(bytes, pathname, key) {
  if (bytes.length < 29 || bytes.length > MAX_SEALED) throw new Error('Invalid evidence archive envelope');
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from(pathname));
  decipher.setAuthTag(bytes.subarray(12, 28));
  const compressed = Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]);
  return gunzipSync(compressed, { maxOutputLength: MAX_DRAFT });
}

async function readStream(stream) {
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > MAX_SEALED) throw new Error('Evidence archive exceeds size limit');
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function createArchive(client, ring) {
  return {
    async capture(job, records, original) {
      const payload = format({ records, original: original || null });
      const checksum = hash(payload);
      const pathname = `lossguard/evidence/${job.company}/${job.id}/${checksum}.${ring.active}.lg`;
      const data = seal(payload, pathname, ring.keys.get(ring.active));
      // The object address commits to the plaintext and key version, so replay writes equivalent evidence.
      await client.put(pathname, data, {
        access: 'private', contentType: 'application/octet-stream', addRandomSuffix: false,
        allowOverwrite: true, cacheControlMaxAge: 60, abortSignal: AbortSignal.timeout(12000),
      });
      return { pathname, checksum, keyId: ring.active };
    },
    async row(metadata, company, job, index) {
      const expected = `lossguard/evidence/${company}/${job}/${metadata.checksum}.${metadata.key_id}.lg`;
      if (metadata.pathname !== expected || !ring.keys.has(metadata.key_id)) throw new Error('Evidence archive key or location is invalid');
      const blob = await client.get(expected, { access: 'private', useCache: false, abortSignal: AbortSignal.timeout(10000) });
      if (!blob || blob.statusCode !== 200 || !blob.stream) throw new Error('Private evidence object is missing');
      const decrypted = unseal(await readStream(blob.stream), expected, ring.keys.get(metadata.key_id));
      if (hash(decrypted) !== metadata.checksum) throw new Error('Evidence archive checksum does not match');
      const { records } = JSON.parse(decrypted.toString('utf8'));
      if (!Array.isArray(records) || !Object.hasOwn(records, index)) throw new Error('Evidence row is missing from its archive');
      return records[index];
    },
    async health() {
      await client.list({ limit: 1, prefix: 'lossguard/evidence/', abortSignal: AbortSignal.timeout(8000) });
      return 'private-object';
    },
  };
}

async function backend() {
  const ring = keyring();
  if (!ring) return null;
  const blob = await import('@vercel/blob');
  return createArchive(blob, ring);
}

async function archiveStatus() {
  const active = await backend();
  return active ? active.health() : 'database';
}

module.exports = { backend, archiveStatus, createArchive };
