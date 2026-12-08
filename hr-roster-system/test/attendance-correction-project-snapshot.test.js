const assert = require('node:assert/strict');
const fs = require('node:fs');
const db = require('../src/db');
const service = require('../src/services/attendance.service');

// 文件：test/attendance-correction-project-snapshot.test.js；缺卡也必须固定申请时的项目归属。
async function run() {
  const original = db.transaction;
  const originalQuery = db.query;
  const calls = [];
  let jobs = [{ projectId: 12, hireDate: '2026-01-01', leaveDate: null, nextHireDate: null }];
  let projectAvailable = true;
  let requestProjectId = 12;
  try {
    db.transaction = async action => action({
      async execute(sql, params) {
        calls.push({ sql, params });
        if (/FROM hr_employee\s+WHERE/.test(sql)) return [[{ id: 101 }]];
        if (/FROM hr_employee_job j/.test(sql)) return [jobs];
        if (/FROM labor_project p/.test(sql)) return [[{ projectId: 12 }]];
        if (/FROM labor_project\s+WHERE/.test(sql)) return [projectAvailable ? [{ id: 12 }] : []];
        if (/FROM attendance_correction_requests c/.test(sql)) return [[{
          id: 71, employee_id: 101, shift_date: '2026-10-04', request_type: 'MISSING_IN',
          requested_time: '2026-10-04 08:00:00', projectId: requestProjectId
        }]];
        if (/FROM attendance_project_rollouts/.test(sql)) return [[]];
        if (/FROM attendance_daily_closures/.test(sql)) return [[]];
        if (/FROM attendance_schedules s/.test(sql)) return [[]];
        if (/INSERT INTO attendance_correction_requests/.test(sql)) return [{ insertId: 71 }];
        if (/INSERT IGNORE INTO attendance_punches/.test(sql)) return [{ insertId: 501, affectedRows: 1 }];
        if (/^\s*UPDATE attendance_correction_requests/.test(sql)) return [{ affectedRows: 1 }];
        throw new Error(`unexpected SQL: ${sql}`);
      }
    });
    const body = { shiftDate: '2026-10-04', requestType: 'MISSING_IN',
      requestedTime: '2026-10-04 08:00:00', reason: '忘记打卡' };
    await service.createCorrection(3, 101, body);
    const inserted = calls.find(call => /INSERT INTO attendance_correction_requests/.test(call.sql));
    assert.equal(inserted.params.projectId, 12);
    assert.match(inserted.sql, /project_id/);
    assert.ok(calls.findIndex(call => /FROM labor_project\s+WHERE/.test(call.sql)) < calls.indexOf(inserted));

    calls.length = 0;
    jobs = [{ projectId: 13, hireDate: '2026-10-05' }]; // 转项目后审核仍用申请快照。
    const result = await service.reviewCorrection(3, { id: 9, dataScope: 1 }, 71, { action: 'APPROVE' });
    assert.equal(result.status, 'APPROVED');
    assert.equal(calls.find(call => /INSERT IGNORE INTO attendance_punches/.test(call.sql)).params.projectId, 12);
    assert.equal(calls.some(call => /FROM hr_employee_job/.test(call.sql)), false);

    const listCalls = [];
    db.query = async (sql, params) => {
      listCalls.push({ sql, params });
      if (/FROM labor_project p/.test(sql)) return [{ projectId: 12 }];
      if (/FROM attendance_correction_requests c/.test(sql)) return [];
      throw new Error(`unexpected list SQL: ${sql}`);
    };
    await service.listCorrections(3, { id: 9, dataScope: 1 }, { projectId: 12 });
    const listSql = listCalls.find(call => /FROM attendance_correction_requests c/.test(call.sql)).sql;
    assert.match(listSql, /WHEN c\.project_id IS NOT NULL THEN c\.project_id/);
    assert.match(listSql, /p\.project_id<>d\.project_id THEN NULL/);

    for (const invalidJobs of [[], [{ projectId: 12, hireDate: '2026-10-05' }],
      [{ projectId: 12, hireDate: '2026-01-01' }, { projectId: 13, hireDate: '2026-01-01' }]]) {
      calls.length = 0;
      jobs = invalidJobs;
      await assert.rejects(service.createCorrection(3, 101, body), error => error.businessCode === 'EMPLOYEE_PROJECT_FORBIDDEN' || error.businessCode === 'PROJECT_HISTORY_UNRESOLVED');
      assert.equal(calls.some(call => /INSERT INTO attendance_correction_requests/.test(call.sql)), false);
    }
    calls.length = 0;
    jobs = [{ projectId: 12, hireDate: '2026-01-01' }];
    projectAvailable = false;
    await assert.rejects(service.createCorrection(3, 101, body), error => error.businessCode === 'PROJECT_FORBIDDEN');
    assert.equal(calls.some(call => /INSERT INTO attendance_correction_requests/.test(call.sql)), false);

    calls.length = 0;
    requestProjectId = null;
    await assert.rejects(service.reviewCorrection(3, { id: 9, dataScope: 1 }, 71, { action: 'APPROVE' }),
      error => error.businessCode === 'PROJECT_HISTORY_UNRESOLVED');
    assert.equal(calls.some(call => /^\s*(?:INSERT|UPDATE)/.test(call.sql)), false);

    const source = fs.readFileSync('src/services/attendance.service.js', 'utf8');
    const inserts = source.match(/INSERT INTO attendance_correction_requests[\s\S]*?VALUES[\s\S]*?\)`,?/g) || [];
    assert.equal(inserts.length, 4);
    assert.ok(inserts.every(sql => /project_id/.test(sql)), '自动围栏申请也必须记录项目');
    const schema = fs.readFileSync('sql/schema.mysql.sql', 'utf8');
    assert.match(schema, /CREATE TABLE attendance_correction_requests \([\s\S]*?project_id BIGINT DEFAULT NULL/);
    const migration = fs.readFileSync('sql/migrate-attendance-correction-project-20261012.mysql.sql', 'utf8');
    assert.match(migration, /COLUMN_NAME='project_id'/);
    assert.doesNotMatch(migration, /\b(?:UPDATE|DELETE|DROP|TRUNCATE)\b/i);
  } finally { db.transaction = original; db.query = originalQuery; }
}

run().then(() => console.log('attendance-correction-project-snapshot-tests-ok')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
