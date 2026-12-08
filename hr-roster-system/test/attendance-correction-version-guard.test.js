const assert = require('node:assert/strict');
const db = require('../src/db');
const service = require('../src/services/attendance.service');

// 文件：test/attendance-correction-version-guard.test.js；已确认日不得直接通过补卡并重算。
async function withFixture(closed, action, options = {}) {
  const original = db.transaction;
  const calls = [];
  let requestReads = 0;
  db.transaction = async handler => handler({
    async execute(sql, params) {
      calls.push({ sql, params });
      if (/FROM attendance_correction_requests c/.test(sql)) {
        requestReads += 1;
        return [[{
        id: 71, employee_id: 101, shift_date: '2026-10-04',
        requested_time: '2026-10-04 20:00:00', request_type: 'MISSING_IN',
        projectId: options.changedProject && requestReads > 1 ? 13 : 12
      }]];
      }
      if (/FROM labor_project p/.test(sql)) return [[{ projectId: 12 }]];
      if (/FROM labor_project\s+WHERE/.test(sql)) return [[{ id: 12 }]];
      if (/FROM attendance_project_rollouts/.test(sql)) return [options.rolloutRow ? [options.rolloutRow] : []];
      if (/FROM attendance_daily_closures/.test(sql)) return [closed ? [{ status: 'CONFIRMED' }] : []];
      if (/FROM attendance_schedules s/.test(sql)) return [[{
        id: 301, projectId: options.scheduleProjectId ?? 12,
        shiftDate: '2026-10-04', shiftType: 'NIGHT',
        scheduleStatus: 'WORK', workStartTime: '20:00:00', workEndTime: '06:00:00',
        standardMinutes: 480
      }]];
      if (/INSERT IGNORE INTO attendance_punches/.test(sql)) return [{ insertId: 501, affectedRows: 1 }];
      if (/INSERT INTO attendance_punch_attributions/.test(sql)) return [{ insertId: 601, affectedRows: 1 }];
      if (/INSERT IGNORE INTO attendance_day_revisions/.test(sql)) return [{ affectedRows: 1 }];
      if (/SELECT revision FROM attendance_day_revisions/.test(sql)) return [[{ revision: 0 }]];
      if (/SELECT p\.punch_type AS punchType/.test(sql)) return [[
        { punchType: 'IN', punchTime: '2026-10-04 20:00:00' },
        { punchType: 'OUT', punchTime: '2026-10-05 06:00:00' }
      ]];
      if (/^\s*(?:INSERT|UPDATE)\b/i.test(sql)) return [{ affectedRows: 1 }];
      throw new Error(`unexpected SQL: ${sql}`);
    }
  });
  try { await action(calls); } finally { db.transaction = original; }
}

async function run() {
  const user = { id: 9, companyId: 3, dataScope: 1 };
  await withFixture(true, async calls => {
    await assert.rejects(service.reviewCorrection(3, user, 71, { action: 'APPROVE' }),
      error => error.businessCode === 'ATTENDANCE_CLOSED');
    assert.equal(calls.some(item => /UPDATE attendance_correction_requests/.test(item.sql)), false);
    assert.equal(calls.some(item => /INSERT IGNORE INTO attendance_punches/.test(item.sql)), false);
  });
  await withFixture(false, async calls => {
    const result = await service.reviewCorrection(3, user, 71, { action: 'APPROVE' });
    assert.equal(result.status, 'APPROVED');
    assert.equal(calls.filter(item => /INSERT IGNORE INTO attendance_punches/.test(item.sql)).length, 1);
    assert.equal(calls.filter(item => /INSERT INTO attendance_daily_results/.test(item.sql)).length, 1);
    assert.equal(calls.some(item => /^\s*(?:INSERT|UPDATE|DELETE)\b/i.test(item.sql)
      && /\battendance_punch_attributions\b/.test(item.sql)), false);
    assert.equal(calls.some(item => /^\s*(?:INSERT|UPDATE|DELETE)\b/i.test(item.sql)
      && /\battendance_day_revisions\b/.test(item.sql)), false);
  });
  await withFixture(false, async calls => {
    await assert.rejects(service.reviewCorrection(3, user, 71, { action: 'APPROVE' }),
      error => error.businessCode === 'CORRECTION_SCHEDULE_CONFLICT');
    assert.equal(calls.some(item => /^\s*(?:INSERT|UPDATE|DELETE)\b/i.test(item.sql)), false);
  }, { scheduleProjectId: 13 });
  await withFixture(false, async calls => {
    const result = await service.reviewCorrection(3, user, 71, { action: 'APPROVE' });
    assert.equal(result.status, 'APPROVED');
    const firstRead = calls.findIndex(item => /FROM attendance_correction_requests c/.test(item.sql));
    const projectLock = calls.findIndex(item => /FROM labor_project\s+WHERE/.test(item.sql) && /FOR UPDATE/.test(item.sql));
    const requestLock = calls.findIndex(item => /FROM attendance_correction_requests c/.test(item.sql) && /FOR UPDATE/.test(item.sql));
    const modeRead = calls.findIndex(item => /FROM attendance_project_rollouts/.test(item.sql) && /FOR UPDATE/.test(item.sql));
    const firstWrite = calls.findIndex(item => /^\s*(?:INSERT|UPDATE|DELETE)\b/i.test(item.sql));
    assert.ok(firstRead >= 0 && !/FOR UPDATE/.test(calls[firstRead].sql));
    assert.ok(projectLock > firstRead && requestLock > projectLock && modeRead > requestLock);
    assert.ok(firstWrite > modeRead);
    assert.equal(calls.filter(item => /INSERT INTO attendance_punch_attributions/.test(item.sql)).length, 1);
    assert.equal(calls.filter(item => /UPDATE attendance_day_revisions/.test(item.sql)).length, 1);
    assert.equal(calls.filter(item => /INSERT INTO attendance_daily_results/.test(item.sql)).length, 1);
  }, { rolloutRow: { status: 'PUNCH_FIRST', punchFirstFrom: '2026-10-01' } });
  await withFixture(false, async calls => {
    await assert.rejects(service.reviewCorrection(3, user, 71, { action: 'APPROVE' }),
      error => error.businessCode === 'CORRECTION_CHANGED');
    assert.equal(calls.some(item => /^\s*(?:INSERT|UPDATE|DELETE)\b/i.test(item.sql)), false);
  }, { changedProject: true });
}

run().then(() => console.log('attendance-correction-version-guard-tests-ok')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
