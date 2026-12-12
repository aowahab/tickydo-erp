'use strict';

const crypto = require('node:crypto');
const { AppError } = require('../errors');
const { settings } = require('./config');

const ROOT = '/api/lossguard/enterprise';
const COOKIE = 'lossguard_enterprise';
const FLOW_COOKIE = 'lossguard_oidc';
let discovery;

function enabled() {
  return Boolean(process.env.LOSSGUARD_ENTERPRISE_KEY?.length >= 32 && process.env.LOSSGUARD_OIDC_ISSUER &&
    process.env.LOSSGUARD_OIDC_CLIENT_ID && process.env.LOSSGUARD_ENTERPRISE_ORIGIN);
}

function origin() {
  const url = new URL(process.env.LOSSGUARD_ENTERPRISE_ORIGIN);
  if (url.protocol !== 'https:' || url.href !== url.origin + '/') throw new Error('Expected an HTTPS LossGuard origin');
  return url.origin;
}

function signed(data, purpose, ttl) {
  const key = process.env.LOSSGUARD_ENTERPRISE_KEY || '';
  if (key.length < 32) throw new AppError(503, 'Corporate sign-in is not configured.');
  const body = Buffer.from(JSON.stringify({ ...data, expires: Date.now() + ttl * 1000 })).toString('base64url');
  const mac = crypto.createHmac('sha256', key).update(purpose + '.' + body).digest('base64url');
  return body + '.' + mac;
}

function verify(token, purpose) {
  const key = process.env.LOSSGUARD_ENTERPRISE_KEY || '';
  if (!token || token.length > 4096 || key.length < 32) return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts.every((part) => /^[A-Za-z0-9_-]+$/.test(part))) return null;
  const received = Buffer.from(parts[1], 'base64url');
  const mac = crypto.createHmac('sha256', key).update(purpose + '.' + parts[0]).digest();
  if (received.length !== mac.length || !crypto.timingSafeEqual(received, mac)) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString());
    return Number.isFinite(payload.expires) && payload.expires > Date.now() ? payload : null;
  } catch {
    return null;
  }
}

function readCookie(header, name) {
  return String(header || '').split(';').map((part) => part.trim())
    .find((part) => part.startsWith(name + '='))?.slice(name.length + 1);
}

function cookie(name, value, maxAge, sameSite, secure) {
  return `${name}=${value}; Path=${ROOT}; Max-Age=${maxAge}; HttpOnly; SameSite=${sameSite}${secure ? '; Secure' : ''}`;
}

function makeSession(subject, secure) {
  return cookie(COOKIE, signed({ subject }, 'session', 14400), 14400, 'Strict', secure);
}

function member(headers) {
  const token = verify(readCookie(headers.cookie, COOKIE), 'session');
  if (!token?.subject) return null;
  return settings().members.get(token.subject) || null;
}

async function oidc() {
  if (!enabled()) throw new AppError(503, 'Corporate sign-in is not configured.');
  if (!discovery) {
    discovery = import('openid-client').then(async (client) => {
      const issuer = new URL(process.env.LOSSGUARD_OIDC_ISSUER);
      if (issuer.protocol !== 'https:') throw new Error('Expected an HTTPS identity provider');
      const options = process.env.LOSSGUARD_OIDC_CLIENT_SECRET
        ? client.ClientSecretBasic(process.env.LOSSGUARD_OIDC_CLIENT_SECRET) : client.None();
      const config = await client.discovery(issuer, process.env.LOSSGUARD_OIDC_CLIENT_ID, undefined, options);
      // Verify signed ID tokens in addition to issuer, audience, expiry and nonce checks.
      client.enableNonRepudiationChecks(config);
      return { client, config };
    }).catch((error) => { discovery = undefined; throw error; });
  }
  return discovery;
}

async function login() {
  const { client, config } = await oidc();
  const verifier = client.randomPKCECodeVerifier();
  const state = client.randomState();
  const nonce = client.randomNonce();
  const url = client.buildAuthorizationUrl(config, {
    redirect_uri: origin() + ROOT + '/callback',
    scope: 'openid',
    code_challenge: await client.calculatePKCECodeChallenge(verifier),
    code_challenge_method: 'S256', state, nonce,
  });
  return {
    location: url.href,
    cookie: cookie(FLOW_COOKIE, signed({ state, nonce, verifier }, 'flow', 600), 600, 'Lax', true),
  };
}

async function callback(url, headers) {
  const flow = verify(readCookie(headers.cookie, FLOW_COOKIE), 'flow');
  if (!flow) throw new AppError(401, 'This sign-in expired. Start again from the Group workspace.');
  const { client, config } = await oidc();
  let tokens;
  try {
    tokens = await client.authorizationCodeGrant(config, new URL(origin() + ROOT + '/callback' + url.search), {
      pkceCodeVerifier: flow.verifier, expectedState: flow.state, expectedNonce: flow.nonce, idTokenExpected: true,
    });
  } catch {
    throw new AppError(401, 'Corporate sign-in could not be verified.');
  }
  const subject = tokens.claims()?.sub;
  if (!settings().members.get(subject)?.scopes.size) throw new AppError(403, 'Your account has no LossGuard workspace access.');
  return {
    location: '/lossguard/enterprise',
    cookies: [makeSession(subject, true), cookie(FLOW_COOKIE, '', 0, 'Lax', true)],
  };
}

const logout = (secure) => cookie(COOKIE, '', 0, 'Strict', secure);

module.exports = { enabled, member, login, callback, logout, makeSession };
