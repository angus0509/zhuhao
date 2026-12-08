const assert = require('node:assert/strict');
const db = require('../src/db');
const service = require('../src/services/attendance.service');

// 文件：test/attendance-punch-auto-shift.test.js；夜间打卡不能沿用员工预设白班。
async function run() {
  const original = db.transaction;
  const writes = [];
  let schedule = null;
  let closedDay = false;
  let priorOpenIn = false;
  db.transaction = async action => action({
    async execute(sql, params = {}) {
      if (/^\s*(?:INSERT|UPDATE)\b/i.test(sql)) writes.push({ sql, params });
      if (/FROM hr_employee WHERE/.test(sql)) return [[{ id: 101 }]];
      if (/FROM attendance_punches WHERE/.test(sql) && /client_request_id/.test(sql)) return [[]];
      if (/FROM attendance_punches p/.test(sql) && /attendance_punch_attributions/.test(sql)) {
        return [priorOpenIn && /a\.status='PENDING'/.test(sql) && params.includePending === 1
          ? [{ punchId: 500, projectId: 12,
          workDate: '2026-10-04', shiftType: 'NIGHT' }] : []];
      }
      if (/FROM attendance_schedules s/.test(sql)) return [schedule ? [schedule] : []];
      if (/FROM hr_employee_job j/.test(sql)) return [[{
        employeeId: 101, projectId: 12, hireDate: '2025-01-01',
        nextHireDate: null, leaveDate: null, deletedAt: null
      }]];
      if (/FROM labor_project/.test(sql)) return [[{ id: 12 }]];
      if (/FROM attendance_project_rollouts/.test(sql)) return [[{
        status: 'PUNCH_FIRST', punchFirstFrom: '2026-10-04'
      }]];
      if (/FROM attendance_daily_closures/.test(sql)) return [closedDay ? [{ status: 'CONFIRMED' }] : []];
      if (/FROM attendance_project_rules/.test(sql)) return [[{
        id: 21, projectId: 12, workWeekdays: '1,2,3,4,5', workStartTime: '08:00:00',
        workEndTime: '17:00:00', standardMinutes: 480
      }]];
      if (/FROM attendance_project_calendar/.test(sql)) return [[{ dayType: 'WORKDAY' }]];
      if (/FROM employee_pay_profiles/.test(sql)) return [[{ defaultShiftType: 'DAY' }]];
      if (/FROM attendance_project_shift_rules/.test(sql)) return [[
        { projectShiftRuleId: 31, shiftType: 'DAY', workStartTime: '08:00:00', workEndTime: '17:00:00' },
        { projectShiftRuleId: 32, shiftType: 'NIGHT', workStartTime: '20:00:00', workEndTime: '06:00:00' }
      ]];
      if (/INSERT IGNORE INTO attendance_schedules/.test(sql)) {
        schedule = {
          id: 301, projectId: 12, shiftDate: params.shiftDate,
          shiftType: params.shiftType, scheduleStatus: 'WORK',
          workStartTime: '20:00:00', workEndTime: '06:00:00', standardMinutes: 480
        };
        return [{ affectedRows: 1 }];
      }
      if (/FROM attendance_project_geofence/.test(sql)) return [[]];
      if (/INSERT INTO attendance_punches/.test(sql)) return [{ insertId: 501, affectedRows: 1 }];
      if (/INSERT INTO attendance_punch_attributions/.test(sql)) return [{ insertId: 601, affectedRows: 1 }];
      if (/INSERT IGNORE INTO attendance_day_revisions/.test(sql)) return [{ affectedRows: 1 }];
      if (/SELECT revision FROM attendance_day_revisions/.test(sql)) return [[{ revision: 0 }]];
      if (/UPDATE attendance_day_revisions/.test(sql)) return [{ affectedRows: 1 }];
      if (/SELECT p\.punch_type AS punchType/.test(sql)) return [[{
        punchType: 'IN', punchTime: '2026-10-04 20:05:00.000'
      }]];
      if (/INSERT INTO attendance_daily_results/.test(sql)) return [{ affectedRows: 1 }];
      throw new Error(`unexpected SQL: ${sql}`);
    }
  });
  try {
    const result = await service.punchEmployee(3, 101, {
      punchType: 'IN', clientRequestId: 'punch_20261004_night'
    }, 101, () => new Date('2026-10-04T20:05:00+08:00'));
    assert.equal(result.workDate, '2026-10-04');
    assert.equal(result.attendanceStatus, 'RESOLVED');
    assert.equal(writes.find(item => /INSERT IGNORE INTO attendance_schedules/.test(item.sql)).params.shiftType, 'NIGHT');
    assert.equal(writes.find(item => /INSERT INTO attendance_punch_attributions/.test(item.sql)).params.shiftType, 'NIGHT');

    // 已确认日收到新打卡应留原始事实、待核实归属，但不得新建内部班次或覆盖已确认结果。
    schedule = null;
    closedDay = true;
    writes.length = 0;
    const late = await service.punchEmployee(3, 101, {
      punchType: 'IN', clientRequestId: 'punch_20261004_late'
    }, 101, () => new Date('2026-10-04T20:05:00+08:00'));
    assert.equal(late.attendanceStatus, 'PENDING');
    assert.equal(writes.some(item => /INSERT IGNORE INTO attendance_schedules/.test(item.sql)), false);
    assert.equal(writes.some(item => /INSERT INTO attendance_daily_results/.test(item.sql)), false);

    // 同一未闭合班次的第二次上班卡必须留存为待核实，不得自动计薪。
    schedule = { id: 301, projectId: 12, shiftDate: '2026-10-04',
      shiftType: 'NIGHT', scheduleStatus: 'WORK', workStartTime: '20:00:00',
      workEndTime: '06:00:00', standardMinutes: 480 };
    closedDay = false;
    priorOpenIn = true;
    writes.length = 0;
    const repeatedIn = await service.punchEmployee(3, 101, {
      punchType: 'IN', clientRequestId: 'punch_20261004_repeat'
    }, 101, () => new Date('2026-10-04T20:10:00+08:00'));
    assert.equal(repeatedIn.attendanceStatus, 'PENDING');
    assert.equal(writes.find(item => /INSERT INTO attendance_punch_attributions/.test(item.sql)).params.reason,
      '重复上班卡待核实');
    assert.equal(writes.some(item => /INSERT INTO attendance_daily_results/.test(item.sql)), false);
  } finally {
    db.transaction = original;
  }
}

run().then(() => console.log('attendance-punch-auto-shift-tests-ok')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
