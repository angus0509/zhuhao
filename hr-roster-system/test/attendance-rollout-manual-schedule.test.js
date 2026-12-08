// 文件：test/attendance-rollout-manual-schedule.test.js；新模式禁止手工项目排班，旧模式保持原入口。
const assert = require('node:assert/strict');
const db = require('../src/db');
const attendance = require('../src/services/attendance.service');

async function exercise(rolloutRow) {
  const operations = [];
  const originalTransaction = db.transaction;
  db.transaction = async handler => handler({
    async execute(sql, params = {}) {
      if (/^\s*(?:INSERT|UPDATE|DELETE)\b/i.test(sql)) operations.push({ kind: 'write', sql, params });
      if (/FROM labor_project p/.test(sql)) {
        operations.push({ kind: 'access' });
        return [[{ projectId: 12, projectName: '项目' }]];
      }
      if (/FROM labor_project\s+WHERE/.test(sql) && /FOR UPDATE/.test(sql)) {
        operations.push({ kind: 'lock' });
        return [[{ id: 12 }]];
      }
      if (/FROM attendance_project_rollouts/.test(sql)) {
        operations.push({ kind: 'mode', params, sql });
        return [rolloutRow ? [rolloutRow] : []];
      }
      if (/FROM attendance_project_rules/.test(sql)) return [[{ id: 25, workWeekdays: '1,2,3,4,5' }]];
      if (/FROM attendance_project_calendar/.test(sql)) return [[]];
      if (/FROM hr_employee_job j/.test(sql)) return [[{ employeeId: 101 }]];
      if (/FROM attendance_project_shift_rules/.test(sql)) return [[{ projectShiftRuleId: 251, shiftType: 'DAY' }]];
      if (/INSERT INTO attendance_schedules/.test(sql)) return [{ affectedRows: 1 }];
      throw new Error(`UNEXPECTED_SQL: ${sql}`);
    }
  });
  try {
    const request = attendance.upsertProjectSchedules(3, { id: 9, companyId: 3, dataScope: 1 }, 9, 12, {
      shiftDate: '2026-10-09', assignments: [{ employeeId: 101, shiftType: 'DAY' }]
    });
    if (rolloutRow) {
      await assert.rejects(request, error => error.businessCode === 'MANUAL_SCHEDULE_RETIRED');
      assert.equal(operations.filter(item => item.kind === 'write').length, 0);
    } else {
      assert.deepEqual(await request, { projectId: 12, shiftDate: '2026-10-09', updatedCount: 1 });
      assert.equal(operations.filter(item => item.kind === 'write').length, 1);
    }
    assert.deepEqual(operations.slice(0, 3).map(item => item.kind), ['access', 'lock', 'mode']);
    assert.equal(operations.find(item => item.kind === 'mode').params.projectId, 12);
    assert.equal(operations.find(item => item.kind === 'mode').params.companyId, 3);
  } finally {
    db.transaction = originalTransaction;
  }
}

async function run() {
  await exercise({ status: 'PUNCH_FIRST', punchFirstFrom: '2026-10-08' });
  await exercise(null);
}

run().then(() => console.log('attendance-rollout-manual-schedule.test.js: passed')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
