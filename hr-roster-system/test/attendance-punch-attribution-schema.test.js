const assert = require('node:assert/strict');
const fs = require('node:fs');

// 文件：test/attendance-punch-attribution-schema.test.js；防止新打卡归属缺少发布迁移。
const migrationPath = 'sql/migrate-attendance-punch-attribution-20261004.mysql.sql';
assert.equal(fs.existsSync(migrationPath), true, '缺少打卡归属迁移');
const migration = fs.readFileSync(migrationPath, 'utf8');
const schema = fs.readFileSync('sql/schema.mysql.sql', 'utf8');
const deploy = fs.readFileSync('scripts/deploy-production.sh', 'utf8');
const verify = fs.readFileSync('scripts/verify-release-package.sh', 'utf8');

for (const table of ['attendance_punch_attributions', 'attendance_day_revisions',
  'attendance_punch_attribution_events']) {
  assert.match(migration, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}`));
  assert.match(schema, new RegExp(`CREATE TABLE ${table}`));
}
assert.match(migration, /UNIQUE KEY uk_company_punch \(company_id,punch_id\)/);
assert.match(migration, /UNIQUE KEY uk_attribution_review_request \(company_id,client_request_id\)/);
assert.match(migration, /PRIMARY KEY \(company_id,project_id,work_date\)/);
assert.match(migration, /information_schema\.COLUMNS/i);
assert.match(migration, /input_revision BIGINT UNSIGNED NOT NULL DEFAULT 0/);
assert.match(migration, /schedule_origin VARCHAR\(20\) NOT NULL DEFAULT ''LEGACY''/);
assert.match(migration, /ALTER TABLE attendance_punches ADD COLUMN request_fingerprint CHAR\(64\) DEFAULT NULL/);
assert.match(schema, /request_fingerprint CHAR\(64\) DEFAULT NULL/);
assert.match(schema, /input_revision BIGINT UNSIGNED NOT NULL DEFAULT 0/);
assert.match(schema, /schedule_origin VARCHAR\(20\) NOT NULL DEFAULT 'LEGACY'/);
assert.doesNotMatch(migration, /\b(?:DELETE|DROP|TRUNCATE)\b/i);
assert.ok(deploy.includes(`run_migration "$STAGE_DIR/${migrationPath}"`));
assert.ok(verify.includes(`M37="${migrationPath}"`));
assert.match(verify, /"\$M37"/);

console.log('attendance-punch-attribution-schema-tests-ok');
