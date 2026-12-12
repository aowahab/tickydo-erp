'use strict';

const { AppError } = require('../errors');

const ROLES = ['admin', 'finance', 'reviewer', 'approver', 'cfo'];
const KINDS = ['order', 'receipt', 'invoice', 'payment', 'bank', 'credit', 'adjustment', 'fx'];
const KEY = /^[a-zA-Z0-9_-]{1,64}$/;

function settings() {
  const access = JSON.parse(process.env.LOSSGUARD_ENTERPRISE_ACCESS || '{"companies":[],"members":[]}');
  const sources = JSON.parse(process.env.LOSSGUARD_ENTERPRISE_FEEDS || '[]');
  const companies = new Map();
  for (const company of access.companies) {
    if (!KEY.test(company.id || '') || typeof company.name !== 'string' || !company.name.trim() || companies.has(company.id)) {
      throw new Error('Invalid LossGuard enterprise company configuration');
    }
    const toleranceMinor = company.toleranceMinor || {};
    const bankGraceDays = company.bankGraceDays ?? 3;
    if (Object.entries(toleranceMinor).some(([currency, amount]) => !/^[A-Z]{3}$/.test(currency) || !Number.isSafeInteger(amount) || amount < 0) ||
        !Number.isInteger(bankGraceDays) || bankGraceDays < 0 || bankGraceDays > 90) {
      throw new Error('Invalid LossGuard company reconciliation policy');
    }
    const aiDailyLimit = company.aiDailyLimit ?? 12;
    if (!Number.isInteger(aiDailyLimit) || aiDailyLimit < 1 || aiDailyLimit > 100) {
      throw new Error('Invalid LossGuard company AI request limit');
    }
    companies.set(company.id, { id: company.id, name: company.name.trim(), toleranceMinor, bankGraceDays,
      aiEnabled: company.aiEnabled === true, aiDailyLimit });
  }
  const members = new Map();
  for (const member of access.members) {
    if (typeof member.subject !== 'string' || !member.subject || members.has(member.subject)) {
      throw new Error('Invalid LossGuard enterprise member configuration');
    }
    const scopes = new Map();
    for (const [company, roles] of Object.entries(member.scopes || {})) {
      if (!companies.has(company) || !Array.isArray(roles) || roles.some((role) => !ROLES.includes(role))) {
        throw new Error('Invalid LossGuard enterprise member scope');
      }
      if (roles.length) scopes.set(company, [...new Set(roles)]);
    }
    members.set(member.subject, { subject: member.subject, name: String(member.name || 'Group user'), scopes });
  }

  const feeds = new Map();
  for (const source of sources) {
    if (!KEY.test(source.id || '') || !companies.has(source.company) || feeds.has(source.id) ||
        !KINDS.includes(source.kind) || !['json', 'csv', 'webhook'].includes(source.format)) {
      throw new Error('Invalid LossGuard enterprise feed configuration');
    }
    if (source.format !== 'webhook') {
      const url = new URL(source.url);
      if (url.protocol !== 'https:' || url.username || url.password || url.hash) throw new Error('LossGuard feed must use HTTPS');
    }
    for (const field of ['tokenEnv', 'secretEnv']) {
      if (source[field] && !/^LOSSGUARD_FEED_[A-Z0-9_]+$/.test(source[field])) throw new Error('Invalid LossGuard feed secret reference');
    }
    const staleHours = source.staleHours ?? 48;
    if (!Number.isInteger(staleHours) || staleHours < 1 || staleHours > 720) throw new Error('Invalid LossGuard feed freshness window');
    feeds.set(source.id, { ...source, staleHours, name: String(source.name || source.id) });
  }
  return { companies, members, feeds };
}

function allowed(member, company, roles) {
  const scopes = member?.scopes.get(company);
  if (!scopes?.length) throw new AppError(404, 'Company not found');
  if (roles && !scopes.some((role) => roles.includes(role))) throw new AppError(403, 'You do not have access to this action');
  return scopes;
}

module.exports = { settings, allowed, KEY, KINDS };
