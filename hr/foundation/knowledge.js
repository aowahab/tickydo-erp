"use strict";

const { randomUUID } = require("node:crypto");
const { AppError } = require("../../lib/errors");
const { advanceCompanyRevision } = require("./store");
const { validId, safeLabel } = require("./policy");
const { references, tokens, normalize } = require("../../public/tickyone/notice-answers");
const { prepareAnswer } = require("./notice-assistant");
const search = require("../../public/tickyone/search");

const audiences = {
  hr: ["members", "review", "hr"],
  reviewer: ["members", "review"],
  employee: ["members"],
};
const pageSize = 40;
const readVersions = 25;
const stamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

function scopeFor(claims, workspaces, values) {
  if (!Object.hasOwn(audiences, claims.role)) throw new AppError(403, "Policy Library access denied.");
  if (!values || typeof values !== "object" || Array.isArray(values) || !validId(values.entityId)) throw new AppError(400, "Choose a company.");
  const entity = workspaces.find(({ id, modules }) => id === values.entityId && modules.includes("knowledge"));
  if (!entity) throw new AppError(403, "Policy Library is unavailable for this selection.");
  return [claims.tenantId, entity.id];
}

function text(value, max, label) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(value)) {
    throw new AppError(400, "Enter " + label + " of up to " + max + " characters.");
  }
  return value.trim().replace(/\r\n?/g, "\n").normalize("NFC");
}

const audienceFilter = (role) => "d.audience IN (" + audiences[role].map(() => "?").join(",") + ")";
const canDecide = (role, audience) => role === (audience === "hr" ? "hr" : "reviewer");
const contains = (term) => "%" + escapePattern(term) + "%";
const escapePattern = (value) => value.replace(/[!_%]/g, "!$&");

async function list(tx, claims, workspaces, values) {
  const scope = scopeFor(claims, workspaces, values);
  const operator = claims.role !== "employee";
  const { cursor } = values;
  if (cursor !== undefined && (!cursor || !validId(cursor.id) || typeof cursor.at !== "string" || !stamp.test(cursor.at))) {
    throw new AppError(400, "Invalid page cursor.");
  }
  const query = values.query === undefined ? null : text(values.query, 120, "a policy title");
  if (values.archived !== undefined && (!operator || typeof values.archived !== "boolean")) throw new AppError(400, "Invalid archive filter.");
  const versionFields = operator ? 'COALESCE(p.title,v.title) AS title,p.version AS "publishedVersion",v.version AS "latestVersion",v.status'
    : 'p.title,p.version AS "publishedVersion"';
  const rows = await tx.all(`SELECT d.id,d.category,d.audience,d.created_at AS "createdAt",d.archived_at AS "archivedAt",
      ${versionFields}
    FROM tickyone_policy_document d
    LEFT JOIN tickyone_policy_version p ON p.tenant_id=d.tenant_id AND p.entity_id=d.entity_id AND p.document_id=d.id AND p.status='published'
    ${operator ? `JOIN tickyone_policy_version v ON v.tenant_id=d.tenant_id AND v.entity_id=d.entity_id AND v.document_id=d.id
      AND v.version=(SELECT MAX(x.version) FROM tickyone_policy_version x
        WHERE x.tenant_id=d.tenant_id AND x.entity_id=d.entity_id AND x.document_id=d.id)` : ""}
    WHERE d.tenant_id=? AND d.entity_id=? AND ${audienceFilter(claims.role)}
      AND d.archived_at IS ${values.archived === true ? "NOT " : ""}NULL
      ${operator ? "" : "AND p.version IS NOT NULL"}
      ${query ? "AND LOWER(" + (operator ? "COALESCE(p.title,v.title)" : "p.title") + ") LIKE ? ESCAPE '!'" : ""}
      ${cursor ? "AND (d.created_at<? OR (d.created_at=? AND d.id<?))" : ""}
    ORDER BY d.created_at DESC,d.id DESC LIMIT ?`,
  [...scope, ...audiences[claims.role], ...(query ? ["%" + query.toLowerCase().replace(/[!_%]/g, "!$&") + "%"] : []),
    ...(cursor ? [cursor.at, cursor.at, cursor.id] : []), pageSize + 1]);
  const entries = rows.slice(0, pageSize).map((row) => ({ ...row }));
  const last = entries.at(-1);
  return { entries, next: rows.length > pageSize ? { at: last.createdAt, id: last.id } : null };
}

async function detail(tx, claims, workspaces, values) {
  const scope = scopeFor(claims, workspaces, values);
  const operator = claims.role !== "employee";
  const { id, version, before } = values;
  if (!validId(id) || (version !== undefined && (!Number.isSafeInteger(version) || version < 1)) ||
      (before !== undefined && (!Number.isSafeInteger(before) || before < 2 || !operator))) throw new AppError(400, "Choose a valid policy version.");
  const record = await tx.get(`SELECT d.id,d.category,d.audience,d.archived_at AS "archivedAt"
    FROM tickyone_policy_document d WHERE d.tenant_id=? AND d.entity_id=? AND d.id=? AND ${audienceFilter(claims.role)}
    ${operator ? "" : "AND d.archived_at IS NULL"}`, [...scope, id, ...audiences[claims.role]]);
  if (!record) throw new AppError(404, "Policy unavailable.");
  const versions = await tx.all(`SELECT version,title,status,proposed_at AS "proposedAt",decided_at AS "decidedAt"
    FROM tickyone_policy_version WHERE tenant_id=? AND entity_id=? AND document_id=?
      ${operator ? "" : "AND status='published'"}${before ? " AND version<?" : ""} ORDER BY version DESC LIMIT ?`,
  [...scope, id, ...(before ? [before] : []), operator ? readVersions + 1 : 1]);
  const target = version || versions[0]?.version;
  const current = target && await tx.get(`SELECT version,title,body,status,proposed_by,review_note AS "reviewNote",provider_allowed AS "providerAllowed",
      decided_at AS "decidedAt",acknowledgement_required AS "acknowledgementRequired"
    FROM tickyone_policy_version WHERE tenant_id=? AND entity_id=? AND document_id=? AND version=?
    ${operator ? "" : "AND status='published'"}`, [...scope, id, target]);
  if (!current) throw new AppError(404, "Policy version unavailable.");
  const { proposed_by, reviewNote, providerAllowed, acknowledgementRequired, ...content } = current;
  const hasAcknowledgement = Boolean(acknowledgementRequired && !record.archivedAt && current.status === "published");
  const receipt = !operator && hasAcknowledgement && await tx.get(`SELECT acknowledged_at AS "acknowledgedAt"
    FROM tickyone_policy_acknowledgement WHERE tenant_id=? AND entity_id=? AND document_id=? AND version=? AND subject_id=?`,
  [...scope, id, target, claims.subjectId]);
  const acknowledgements = claims.role === "hr" && hasAcknowledgement ? await tx.get(`SELECT COUNT(*) AS eligible,COUNT(r.subject_id) AS acknowledged
    FROM tickyone_grant g JOIN tickyone_subject s ON s.tenant_id=g.tenant_id AND s.id=g.subject_id AND s.enabled=1
    LEFT JOIN tickyone_policy_acknowledgement r ON r.tenant_id=g.tenant_id AND r.entity_id=g.entity_id AND r.subject_id=g.subject_id
      AND r.document_id=? AND r.version=?
    WHERE g.tenant_id=? AND g.entity_id=? AND g.role='employee'`, [id, target, ...scope]) : null;
  const history = versions.slice(0, readVersions).map((row) => ({ ...row }));
  return { document: { ...record }, content: { ...content, ...(operator ? { reviewNote, providerAllowed: Boolean(providerAllowed) } : {}) },
    history, next: versions.length > readVersions ? history.at(-1).version : null,
    ...(hasAcknowledgement ? { acknowledgementRequired: true } : {}),
    ...(receipt ? { acknowledgedAt: receipt.acknowledgedAt } : {}),
    ...(acknowledgements ? { acknowledgements: { ...acknowledgements } } : {}),
    canDecide: !record.archivedAt && canDecide(claims.role, record.audience) && current.status === "pending" && proposed_by !== claims.subjectId };
}

async function acknowledge(tx, kind, claims, actor, workspaces, values) {
  if (claims.role !== "employee") throw new AppError(403, "Employee policy acknowledgement access required.");
  const scope = scopeFor(claims, workspaces, values);
  const { id, version } = values;
  if (!validId(id) || !Number.isSafeInteger(version) || version < 1) throw new AppError(400, "Choose a published policy version.");
  const policy = await tx.get(`SELECT d.id FROM tickyone_policy_document d JOIN tickyone_policy_version v
    ON v.tenant_id=d.tenant_id AND v.entity_id=d.entity_id AND v.document_id=d.id
    WHERE d.tenant_id=? AND d.entity_id=? AND d.id=? AND d.audience='members' AND d.archived_at IS NULL
      AND v.version=? AND v.status='published' AND v.acknowledgement_required=1` + (kind === "pg" ? " FOR SHARE OF d,v" : ""),
  [...scope, id, version]);
  if (!policy) throw new AppError(404, "This policy version is unavailable for acknowledgement.");
  const key = [...scope, id, version, claims.subjectId];
  const at = new Date().toISOString();
  const created = await tx.get(`INSERT INTO tickyone_policy_acknowledgement
    (tenant_id,entity_id,document_id,version,subject_id,acknowledged_at) VALUES (?,?,?,?,?,?)
    ON CONFLICT DO NOTHING RETURNING acknowledged_at`, [...key, at]);
  if (!created) {
    const existing = await tx.get(`SELECT acknowledged_at FROM tickyone_policy_acknowledgement
      WHERE tenant_id=? AND entity_id=? AND document_id=? AND version=? AND subject_id=?`, key);
    return { acknowledgedAt: existing.acknowledged_at };
  }
  await tx.run(`INSERT INTO tickyone_audit (tenant_id,entity_id,id,subject_id,actor,action,record_id,at)
    VALUES (?,?,?,?,?,'policy-acknowledge',?,?)`, [...scope, randomUUID(), claims.subjectId, actor, id, at]);
  return { acknowledgedAt: created.acknowledged_at };
}

async function ask(tx, claims, workspaces, values) {
  const scope = scopeFor(claims, workspaces, values);
  const question = text(values.question, 300, "a question");
  const words = tokens(question);
  if (!words.length) return { sources: [] };
  const score = words.map(() => "(CASE WHEN v.search_title LIKE ? ESCAPE '!' THEN 3 WHEN v.search_body LIKE ? ESCAPE '!' THEN 1 ELSE 0 END)");
  const rows = await tx.all(`WITH matches AS (
    SELECT d.id,d.entity_id AS "entityId",e.name AS company,v.title,v.body,v.version,
      v.provider_allowed AS "aiAllowed",${score.join(" + ")} AS score FROM tickyone_policy_document d
    JOIN tickyone_entity e ON e.tenant_id=d.tenant_id AND e.id=d.entity_id
    JOIN tickyone_policy_version v ON v.tenant_id=d.tenant_id AND v.entity_id=d.entity_id AND v.document_id=d.id AND v.status='published'
    WHERE d.tenant_id=? AND d.entity_id=? AND d.archived_at IS NULL AND ${audienceFilter(claims.role)}
  ) SELECT * FROM matches WHERE score>0 ORDER BY score DESC,title,id LIMIT 40`,
  [...words.flatMap((word) => [contains(word), contains(word)]), ...scope, ...audiences[claims.role]]);
  const sources = references(rows, question);
  return prepareAnswer(tx, claims, question, sources, values.useProvider, {
    model: process.env.TICKYONE_KNOWLEDGE_AI_MODEL, tenant: process.env.TICKYONE_KNOWLEDGE_AI_TENANT, feature: "policies",
  });
}

async function searchPolicies(tx, claims, workspaces, query) {
  if (!Object.hasOwn(audiences, claims.role)) return [];
  const companies = new Map(workspaces.filter(({ modules }) => modules.includes("knowledge")).map(({ id, name }) => [id, name]));
  if (!companies.size || !query.length) return [];
  const phrase = query.join(" ");
  const matches = query.map((word) => {
    const byCompany = [...companies].filter(([, name]) => normalize(name).includes(word)).map(([id]) => id);
    const inCompany = byCompany.length ? " OR d.entity_id IN (" + byCompany.map(() => "?").join(",") + ")" : "";
    return { sql: "(v.search_title || ' ' || d.search_category || ' ' || v.search_body LIKE ? ESCAPE '!'" + inCompany + ")",
      params: [contains(word), ...byCompany] };
  });
  const scoreTerms = query.map(() => "(CASE WHEN v.search_title LIKE ? ESCAPE '!' THEN 1 ELSE 0 END)");
  const rows = await tx.all(`SELECT d.id,d.entity_id AS "entityId",d.category,v.title,v.body,v.version,
    (CASE WHEN v.search_title=? THEN 8 ELSE 0 END) + (CASE WHEN v.search_title LIKE ? ESCAPE '!' THEN 4 ELSE 0 END)
      + ${scoreTerms.join(" + ")} AS score
    FROM tickyone_policy_document d
    JOIN tickyone_policy_version v ON v.tenant_id=d.tenant_id AND v.entity_id=d.entity_id AND v.document_id=d.id AND v.status='published'
    WHERE d.tenant_id=? AND d.entity_id IN (${[...companies].map(() => "?").join(",")}) AND d.archived_at IS NULL
      AND ${audienceFilter(claims.role)}
      AND ${matches.map(({ sql }) => sql).join(" AND ")}
    ORDER BY score DESC,v.title,d.id LIMIT 80`, [phrase, escapePattern(phrase) + "%", ...query.map(contains),
    claims.tenantId, ...companies.keys(), ...audiences[claims.role], ...matches.flatMap(({ params }) => params)]);
  return search.policies(rows.map((entry) => ({ ...entry, company: companies.get(entry.entityId) })), query);
}

async function change(tx, claims, actor, entity, action, values) {
  const deciding = ["policy-publish", "policy-decline"].includes(action);
  if (!(deciding ? ["hr", "reviewer"] : ["hr"]).includes(claims.role)) throw new AppError(403, "Policy Library change access denied.");
  const scope = [claims.tenantId, entity.id];
  const create = action === "policy-create";
  const id = create ? randomUUID() : values.id;
  if (!validId(id)) throw new AppError(400, "Choose a policy document.");
  const revision = await advanceCompanyRevision(tx, claims.tenantId, entity);
  const at = new Date().toISOString();
  if (create) {
    const { audience } = values;
    if (!audiences.hr.includes(audience)) throw new AppError(400, "Choose a document audience.");
    const category = safeLabel(values.category);
    await tx.run(`INSERT INTO tickyone_policy_document
      (tenant_id,entity_id,id,category,audience,created_by,created_at,search_category) VALUES (?,?,?,?,?,?,?,?)`,
    [...scope, id, category, audience, claims.subjectId, at, normalize(category)]);
  } else {
    const document = await tx.get(`SELECT d.audience,d.archived_at FROM tickyone_policy_document d
      WHERE d.tenant_id=? AND d.entity_id=? AND d.id=? AND ${audienceFilter(claims.role)}`, [...scope, id, ...audiences[claims.role]]);
    if (!document) throw new AppError(404, "Policy unavailable.");
    if (document.archived_at) throw new AppError(409, "This policy is archived.");
    if (deciding) {
      if (!canDecide(claims.role, document.audience)) throw new AppError(403, "This policy requires a different review role.");
      if (!Number.isSafeInteger(values.version) || values.version < 1) throw new AppError(400, "Choose a submitted version.");
      const pending = await tx.get(`SELECT proposed_by,title,body FROM tickyone_policy_version
        WHERE tenant_id=? AND entity_id=? AND document_id=? AND version=? AND status='pending'`, [...scope, id, values.version]);
      if (!pending) throw new AppError(409, "This policy version is no longer awaiting review.");
      if (pending.proposed_by === claims.subjectId) throw new AppError(403, "A different person must review this version.");
      const publish = action === "policy-publish";
      if (values.providerAllowed !== undefined && typeof values.providerAllowed !== "boolean") {
        throw new AppError(400, "Choose whether provider excerpts are allowed.");
      }
      if (values.providerAllowed === true && (!publish || document.audience !== "members")) {
        throw new AppError(403, "Only company-wide published versions may allow provider excerpts.");
      }
      if (values.acknowledgementRequired !== undefined && typeof values.acknowledgementRequired !== "boolean") {
        throw new AppError(400, "Choose whether acknowledgement is required.");
      }
      if (values.acknowledgementRequired === true && (!publish || document.audience !== "members")) {
        throw new AppError(403, "Only company-wide publications may require employee acknowledgement.");
      }
      const note = publish && !values.note ? null : text(values.note, 600, "a review note");
      if (publish) await tx.run(`UPDATE tickyone_policy_version SET status='superseded'
        WHERE tenant_id=? AND entity_id=? AND document_id=? AND status='published'`, [...scope, id]);
      await tx.run(`UPDATE tickyone_policy_version SET status=?,approved_by=?,decided_at=?,review_note=?,provider_allowed=?,search_title=?,search_body=?,
        acknowledgement_required=?
        WHERE tenant_id=? AND entity_id=? AND document_id=? AND version=?`,
      [publish ? "published" : "declined", claims.subjectId, at, note, Number(values.providerAllowed === true),
        publish ? normalize(pending.title) : "", publish ? normalize(pending.body) : "", Number(values.acknowledgementRequired === true),
        ...scope, id, values.version]);
    } else if (action === "policy-archive") {
      await tx.run("UPDATE tickyone_policy_document SET archived_at=? WHERE tenant_id=? AND entity_id=? AND id=?", [at, ...scope, id]);
    }
  }
  if (create || action === "policy-revise") {
    const latest = await tx.get(`SELECT version,status FROM tickyone_policy_version
      WHERE tenant_id=? AND entity_id=? AND document_id=? ORDER BY version DESC LIMIT 1`, [...scope, id]);
    if (latest?.status === "pending") throw new AppError(409, "Review the pending version before proposing another.");
    await tx.run(`INSERT INTO tickyone_policy_version (tenant_id,entity_id,document_id,version,title,body,proposed_by,proposed_at,status)
      VALUES (?,?,?,?,?,?,?,?,'pending')`, [...scope, id, (latest?.version ?? 0) + 1,
      safeLabel(values.title), text(values.body, 12000, "policy text"), claims.subjectId, at]);
  }
  await tx.run(`INSERT INTO tickyone_audit (tenant_id,entity_id,id,subject_id,actor,action,record_id,at)
    VALUES (?,?,?,?,?,?,?,?)`, [...scope, randomUUID(), claims.subjectId, actor, action, id, at]);
  entity.revision = revision;
}

module.exports = { list, detail, ask, acknowledge, change, searchPolicies };
