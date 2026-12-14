"use strict";

const normalize = (value) => value.normalize("NFKC").toLowerCase();

const statements = [
  "ALTER TABLE tickyone_policy_document ADD COLUMN search_category TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE tickyone_policy_version ADD COLUMN search_title TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE tickyone_policy_version ADD COLUMN search_body TEXT NOT NULL DEFAULT ''",
];

async function backfill(tx) {
  let after = ["", "", ""];
  while (true) {
    const entries = await tx.all(`SELECT d.tenant_id,d.entity_id,d.id,d.category FROM tickyone_policy_document d
      WHERE (d.tenant_id,d.entity_id,d.id)>(?,?,?) ORDER BY d.tenant_id,d.entity_id,d.id LIMIT 100`, after);
    if (!entries.length) break;
    await tx.run(`WITH batch(tenant_id,entity_id,id,category) AS (VALUES ${entries.map(() => "(?,?,?,?)").join(",")})
      UPDATE tickyone_policy_document AS d SET search_category=batch.category FROM batch
      WHERE d.tenant_id=batch.tenant_id AND d.entity_id=batch.entity_id AND d.id=batch.id`,
    entries.flatMap(({ tenant_id, entity_id, id, category }) => [tenant_id, entity_id, id, normalize(category)]));
    const last = entries.at(-1);
    after = [last.tenant_id, last.entity_id, last.id];
  }
  after = ["", "", ""];
  while (true) {
    const entries = await tx.all(`SELECT tenant_id,entity_id,document_id,version,title,body FROM tickyone_policy_version
      WHERE status='published' AND (tenant_id,entity_id,document_id)>(?,?,?) ORDER BY tenant_id,entity_id,document_id LIMIT 100`, after);
    if (!entries.length) break;
    await tx.run(`WITH batch(tenant_id,entity_id,document_id,version,title,body) AS
      (VALUES ${entries.map(() => "(?,?,?,CAST(? AS INTEGER),?,?)").join(",")})
      UPDATE tickyone_policy_version AS v SET search_title=batch.title,search_body=batch.body FROM batch
      WHERE v.tenant_id=batch.tenant_id AND v.entity_id=batch.entity_id AND v.document_id=batch.document_id AND v.version=batch.version`,
    entries.flatMap(({ tenant_id, entity_id, document_id, version, title, body }) =>
      [tenant_id, entity_id, document_id, version, normalize(title), normalize(body)]));
    const last = entries.at(-1);
    after = [last.tenant_id, last.entity_id, last.document_id];
  }
}

module.exports = { statements, backfill };
