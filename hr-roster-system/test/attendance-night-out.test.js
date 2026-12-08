const assert = require('node:assert/strict');
const db = require('../src/db');
const service = require('../src/services/attendance.service');

// 文件：test/attendance-night-out.test.js；次日下班卡必须跟随前日未闭合夜班。
async function run() {
  const original = db.transaction;
  const writes = [];
  let schedule = {
    id: 301, projectId: 12, shiftDate: '2026-10-04', shiftType: 'NIGHT',
    scheduleStatus: 'WORK', workStartTime: '20:00:00', workEndTime: '06:00:00',
    standardMinutes: 480
  };
  db.transaction = async action => action({
    async execute(sql, params = {}) {
      if (/^\s*(?:INSERT|UPDATE)\b/i.test(sql)) writes.push({ sql, params });
      if (/FROM hr_employee WHERE/.test(sql)) return [[{ id: 101 }]];
      if (/FROM attendance_punches WHERE/.test(sql) && /client_request_id/.test(sql)) return [[]];
      if (/FROM attendance_schedules s/.test(sql)) return [params.shiftDate === schedule.shiftDate ? [schedule] : []];
      if (/FROM hr_employee_job j/.test(sql)) return [[{
        employeeId: 101, projectId: 12, hireDate: '2025-01-01',
        nextHireDate: null, leaveDate: null, deletedAt: null
      }]];
      if (/FROM labor_project/.test(sql)) return [[{ id: 12 }]];
      if (/FROM attendance_project_rollouts/.test(sql)) return [[{
        status: 'PUNCH_FIRST', punchFirstFrom: '2026-10-04'
      }]];
      if (/FROM attendance_daily_closures/.test(sql)) return [[]];
      if (/FROM attendance_project_rules/.test(sql)) return [[{
        id: 21, workWeekdays: '1,2,3,4,5', workStartTime: '08:00:00',
        workEndTime: '17:00:00', standardMinutes: 480
      }]];
      if (/FROM attendance_project_calendar/.test(sql)) return [[{ dayType: 'WORKDAY' }]];
      if (/FROM attendance_project_shift_rules/.test(sql)) return [[
        { projectShiftRuleId: 31, shiftType: 'DAY', workStartTime: '08:00:00' },
        { projectShiftRuleId: 32, shiftType: 'NIGHT', workStartTime: '20:00:00' }
      ]];
      if (/INSERT IGNORE INTO attendance_schedules/.test(sql)) {
        schedule = { ...schedule, shiftDate: params.shiftDate, shiftType: params.shiftType };
        return [{ affectedRows: 1 }];
      }
      if (/FROM attendance_project_geofence/.test(sql)) return [[]];
      if (/INSERT INTO attendance_punches/.test(sql)) return [{ insertId: 502, affectedRows: 1 }];
      if (/INSERT INTO attendance_punch_attributions/.test(sql)) return [{ insertId: 602, affectedRows: 1 }];
      if (/INSERT IGNORE INTO attendance_day_revisions/.test(sql)) return [{ affectedRows: 1 }];
      if (/SELECT revision FROM attendance_day_revisions/.test(sql)) return [[{ revision: 1 }]];
      if (/UPDATE attendance_day_revisions/.test(sql)) return [{ affectedRows: 1 }];
      if (/SELECT p\.punch_type AS punchType/.test(sql)) return [[
        { punchType: 'IN', punchTime: '2026-10-04T20:05:00+08:00' },
        { punchType: 'OUT', punchTime: '2026-10-05T06:05:00+08:00' }
      ]];
      if (/INSERT INTO attendance_daily_results/.test(sql)) return [{ affectedRows: 1 }];
      if (/FROM attendance_punches p/.test(sql) && /attendance_punch_attributions/.test(sql)) return [[{
        punchId: 501, projectId: 12, workDate: '2026-10-04', shiftType: 'NIGHT'
      }]];
      throw new Error(`unexpected SQL: ${sql}`);
    }
  });
  try {
    const result = await service.punchEmployee(3, 101, {
      punchType: 'OUT', clientRequestId: 'punch_20261005_out'
    }, 101, () => new Date('2026-10-05T06:05:00+08:00'));
    assert.equal(result.workDate, '2026-10-04');
    assert.equal(writes.find(item => /INSERT INTO attendance_punch_attributions/.test(item.sql)).params.workDate,
      '2026-10-04');
    assert.equal(writes.find(item => /UPDATE attendance_day_revisions/.test(item.sql)).params.workDate,
      '2026-10-04');
    assert.equal(writes.some(item => /INSERT IGNORE INTO attendance_schedules/.test(item.sql)), false);
    assert.equal(writes.find(item => /INSERT INTO attendance_daily_results/.test(item.sql)).params.workedMinutes,
      600);
  } finally {
    db.transaction = original;
  }
}

run().then(() => console.log('attendance-night-out-tests-ok')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
