// 文件：test/attendance-rollout-schema.test.js；在独立临时 MySQL 8.4 中复跑空配置迁移。
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const migrationPath = path.resolve(__dirname, '../sql/migrate-attendance-project-rollout-20261005.mysql.sql');
const name = `hr-rollout-test-${crypto.randomBytes(4).toString('hex')}`;
const password = `test-${crypto.randomBytes(16).toString('hex')}`;

function docker(args, options = {}) {
  return execFileSync('docker', args, { encoding: 'utf8', timeout: 60000, ...options });
}

function mysql(sqlOrFile, isFile = false) {
  const args = ['exec', '-i', '-e', `MYSQL_PWD=${password}`, name, 'mysql', '-uroot',
    '--default-character-set=utf8mb4', '-N', '-B', 'attendance_rollout_test'];
  return docker(isFile ? args : [...args, '-e', sqlOrFile], isFile ? { input: sqlOrFile } : {});
}

async function run() {
  assert.ok(fs.existsSync(migrationPath), '缺少项目考勤切换迁移文件');
  const migration = fs.readFileSync(migrationPath, 'utf8');
  let started = false;
  try {
    docker(['run', '--rm', '-d', '--name', name, '-e', `MYSQL_ROOT_PASSWORD=${password}`, 'mysql:8.4']);
    started = true;
    let ready = false;
    for (let attempt = 0; attempt < 45; attempt += 1) {
      const probe = spawnSync('docker', ['exec', '-e', `MYSQL_PWD=${password}`, name,
        'mysql', '-uroot', '-N', '-e', 'SELECT 1'], { encoding: 'utf8', timeout: 10000 });
      if (probe.status === 0) {
        ready = true;
        break;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
    }
    assert.ok(ready, '临时 MySQL 8.4 未启动');
    docker(['exec', '-e', `MYSQL_PWD=${password}`, name, 'mysql', '-uroot', '-e',
      'CREATE DATABASE attendance_rollout_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci']);
    mysql(migration, true);
    mysql(migration, true);
    const tableNames = mysql(`SELECT TABLE_NAME FROM information_schema.TABLES
      WHERE TABLE_SCHEMA='attendance_rollout_test' ORDER BY TABLE_NAME`).trim().split('\n');
    assert.deepEqual(tableNames, ['attendance_project_rollout_events', 'attendance_project_rollouts']);
    const columns = mysql(`SELECT TABLE_NAME,COLUMN_NAME,COLUMN_TYPE,IS_NULLABLE
      FROM information_schema.COLUMNS WHERE TABLE_SCHEMA='attendance_rollout_test'
      ORDER BY TABLE_NAME,ORDINAL_POSITION`);
    assert.match(columns, /attendance_project_rollouts\tcompany_id\tbigint\tNO/);
    assert.match(columns, /attendance_project_rollouts\tproject_id\tbigint\tNO/);
    assert.match(columns, /attendance_project_rollouts\tpunch_first_from\tdate\tYES/);
    assert.match(columns, /attendance_project_rollout_events\tclient_request_id\tvarchar\(64\)\tNO/);
    const indexes = mysql(`SELECT TABLE_NAME,INDEX_NAME,GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX)
      FROM information_schema.STATISTICS WHERE TABLE_SCHEMA='attendance_rollout_test'
      GROUP BY TABLE_NAME,INDEX_NAME ORDER BY TABLE_NAME,INDEX_NAME`);
    assert.match(indexes, /attendance_project_rollouts\tPRIMARY\tcompany_id,project_id/);
    assert.match(indexes, /attendance_project_rollout_events\tuk_attendance_rollout_request\tcompany_id,client_request_id/);
    assert.equal(mysql('SELECT COUNT(*) FROM attendance_project_rollouts').trim(), '0');
    assert.equal(mysql('SELECT COUNT(*) FROM attendance_project_rollout_events').trim(), '0');
  } finally {
    if (started) docker(['stop', name]);
  }
}

run().then(() => console.log('attendance-rollout-schema.test.js: passed')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
