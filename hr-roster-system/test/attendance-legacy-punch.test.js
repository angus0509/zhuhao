// 文件：test/attendance-legacy-punch.test.js；旧模式已有排班沿用原打卡，不写新归属与版本。
const assert = require('node:assert/strict');
const db = require('../src/db');
const attendance = require('../src/services/attendance.service');

async function run() {
  await exercise(false);
  await exercise(true);
}

async function exercise(legacyScheduleWithoutProject) {
  const originalTransaction = db.transaction;
  const operations = [];
  db.transaction = async handler => handler({
    async execute(sql, params = {}) {
      operations.push({ sql, params });
      if (/FROM hr_employee WHERE/.test(sql)) return [[{ id: 101 }]];
      if (/FROM attendance_punches WHERE/.test(sql) && /client_request_id/.test(sql)) return [[]];
      if (/FROM attendance_schedules s/.test(sql)) return [[{
        id: 301, projectId: legacyScheduleWithoutProject ? null : 12,
        shiftDate: '2026-10-08', scheduleStatus: 'WORK',
        shiftType: 'DAY', workStartTime: '08:00:00', workEndTime: '17:00:00',
        standardMinutes: 480, lateGraceMinutes: 0, earlyGraceMinutes: 0,
        overtimeMinMinutes: 30
      }]];
      if (/FROM hr_employee_job/.test(sql)) return [[{ projectId: 12 }]];
      if (/FROM labor_project/.test(sql)) return [[{ id: 12 }]];
      if (/FROM attendance_project_rollouts/.test(sql)) return [[]];
      if (/FROM attendance_punches p/.test(sql) && /attendance_punch_attributions/.test(sql)) return [[]];
      if (/FROM attendance_daily_closures/.test(sql)) return [[]];
      if (/FROM attendance_project_geofence/.test(sql)) return [[]];
      if (/INSERT INTO attendance_punches/.test(sql)) return [{ insertId: 501, affectedRows: 1 }];
      if (/INSERT INTO attendance_punch_attributions/.test(sql)) return [{ insertId: 601, affectedRows: 1 }];
      if (/INSERT IGNORE INTO attendance_day_revisions/.test(sql)) return [{ affectedRows: 1 }];
      if (/SELECT revision FROM attendance_day_revisions/.test(sql)) return [[{ revision: 0 }]];
      if (/UPDATE attendance_day_revisions/.test(sql)) return [{ affectedRows: 1 }];
      if (/SELECT p\.punch_type AS punchType/.test(sql)) return [[{
        punchType: 'IN', punchTime: '2026-10-08 08:05:00.000'
      }]];
      if (/INSERT INTO attendance_daily_results/.test(sql)) return [{ affectedRows: 1 }];
      if (/UPDATE attendance_schedules/.test(sql)) return [{ affectedRows: 1 }];
      throw new Error(`UNEXPECTED_SQL: ${sql}`);
    }
  });
  try {
    const result = await attendance.punchEmployee(3, 101, {
      punchType: 'IN', clientRequestId: 'punch_legacy_20261008'
    }, 101, () => new Date('2026-10-08T08:05:00+08:00'));
    assert.equal(result.punchId, 501);
    assert.ok(result.dailyStatus);
    assert.equal(result.attendanceStatus, undefined);
    assert.equal(operations.filter(item => /INSERT INTO attendance_punches/.test(item.sql)).length, 1);
    assert.equal(operations.filter(item => /INSERT INTO attendance_daily_results/.test(item.sql)).length, 1);
    assert.equal(operations.some(item => /\b(?:INTO|UPDATE) attendance_punch_attributions\b/.test(item.sql)), false);
    assert.equal(operations.some(item => /\battendance_day_revisions\b/.test(item.sql)), false);
    const lockIndex = operations.findIndex(item => /FROM labor_project/.test(item.sql) && /FOR UPDATE/.test(item.sql));
    const modeIndex = operations.findIndex(item => /FROM attendance_project_rollouts/.test(item.sql));
    const writeIndex = operations.findIndex(item => /^\s*(?:INSERT|UPDATE)\b/i.test(item.sql));
    assert.ok(lockIndex >= 0 && modeIndex > lockIndex && writeIndex > modeIndex);
    const backfillIndex = operations.findIndex(item => /UPDATE attendance_schedules/.test(item.sql));
    assert.equal(backfillIndex >= 0, legacyScheduleWithoutProject);
    if (legacyScheduleWithoutProject) assert.ok(backfillIndex > lockIndex);
  } finally {
    db.transaction = originalTransaction;
  }
}

run().then(() => console.log('attendance-legacy-punch.test.js: passed')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
