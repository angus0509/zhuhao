// 文件：test/attendance-rollout-punch.test.js；默认旧模式无排班不写卡，已切换项目保留待核实事实。
const assert = require('node:assert/strict');
const db = require('../src/db');
const attendance = require('../src/services/attendance.service');

async function exercise(rolloutRow, withRules = false) {
  const originalTransaction = db.transaction;
  const operations = [];
  db.transaction = async handler => handler({
    async execute(sql, params = {}) {
      const kind = /^\s*(?:INSERT|UPDATE|DELETE)\b/i.test(sql) ? 'write' : 'read';
      operations.push({ kind, sql, params });
      if (/FROM hr_employee WHERE/.test(sql)) return [[{ id: 101 }]];
      if (/FROM attendance_punches WHERE/.test(sql) && /client_request_id/.test(sql)) return [[]];
      if (/FROM attendance_schedules s/.test(sql)) return [[]];
      if (/FROM hr_employee_job j/.test(sql)) return [[{
        employeeId: 101, projectId: 12, hireDate: '2025-01-01',
        nextHireDate: null, leaveDate: null, deletedAt: null
      }]];
      if (/FROM labor_project/.test(sql)) return [[{ id: 12 }]];
      if (/FROM attendance_project_rollouts/.test(sql)) return [rolloutRow ? [rolloutRow] : []];
      if (/FROM attendance_project_rules/.test(sql)) return [withRules ? [{
        id: 25, projectId: 12, workWeekdays: '1,2,3,4,5'
      }] : []];
      if (/FROM attendance_project_calendar/.test(sql)) return [[]];
      if (/FROM attendance_project_shift_rules/.test(sql)) return [[
        { projectShiftRuleId: 251, shiftType: 'DAY', workStartTime: '08:00:00' },
        { projectShiftRuleId: 252, shiftType: 'NIGHT', workStartTime: '20:00:00' }
      ]];
      if (/FROM attendance_daily_closures/.test(sql)) return [[]];
      if (/INSERT IGNORE INTO attendance_schedules/.test(sql)) return [{ affectedRows: 1 }];
      if (/FROM attendance_project_geofence/.test(sql)) return [[]];
      if (/INSERT INTO attendance_punches/.test(sql)) return [{ insertId: 501, affectedRows: 1 }];
      if (/INSERT INTO attendance_punch_attributions/.test(sql)) return [{ insertId: 601, affectedRows: 1 }];
      if (/INSERT IGNORE INTO attendance_day_revisions/.test(sql)) return [{ affectedRows: 1 }];
      if (/SELECT revision FROM attendance_day_revisions/.test(sql)) return [[{ revision: 0 }]];
      if (/UPDATE attendance_day_revisions/.test(sql)) return [{ affectedRows: 1 }];
      throw new Error(`UNEXPECTED_SQL: ${sql}`);
    }
  });
  try {
    const request = attendance.punchEmployee(3, 101, {
      punchType: 'IN', clientRequestId: rolloutRow ? 'punch_new_20261008' : 'punch_old_20261008'
    }, 101, () => new Date('2026-10-08T08:05:00+08:00'));
    if (rolloutRow) {
      const result = await request;
      assert.equal(result.attendanceStatus, 'PENDING');
      assert.equal(operations.filter(item => /INSERT INTO attendance_punches/.test(item.sql)).length, 1);
    } else {
      await assert.rejects(request, error => error.businessCode === 'NO_SCHEDULE');
      assert.equal(operations.filter(item => item.kind === 'write').length, 0);
    }
    const lockIndex = operations.findIndex(item => /FROM labor_project/.test(item.sql) && /FOR UPDATE/.test(item.sql));
    const modeIndex = operations.findIndex(item => /FROM attendance_project_rollouts/.test(item.sql));
    assert.ok(lockIndex >= 0 && modeIndex > lockIndex);
    const firstWrite = operations.findIndex(item => item.kind === 'write');
    assert.ok(firstWrite < 0 || firstWrite > modeIndex);
  } finally {
    db.transaction = originalTransaction;
  }
}

async function run() {
  await exercise(null);
  await exercise(null, true);
  await exercise({ status: 'PUNCH_FIRST', punchFirstFrom: '2026-10-08' });
}

run().then(() => console.log('attendance-rollout-punch.test.js: passed')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
