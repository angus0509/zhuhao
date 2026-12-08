const assert = require('node:assert/strict');
const db = require('../src/db');
const service = require('../src/services/attendance.service');
const router = require('../src/routes/attendance.routes');

// 文件：test/attendance-punch-review-api.test.js；归属核实须授权、留痕、幂等且不覆盖已确认日。
const body = {
  workDate: '2026-10-04', shiftType: 'NIGHT', reason: '核对跨日夜班下班卡',
  clientRequestId: 'review_punch_501_01'
};
const user = { id: 9, companyId: 3, dataScope: 5 };

async function withFixture(options, action) {
  const original = db.transaction;
  const calls = [];
  let schedule = null;
  db.transaction = async handler => handler({
    async execute(sql, params = {}) {
      calls.push({ sql, params });
      if (/FROM attendance_punches p[\s\S]*attendance_punch_attributions a/.test(sql) && !/SELECT p\.punch_type AS punchType/.test(sql)) {
        return [[{ punchId: 501, employeeId: 101, projectId: 12,
          workDate: '2026-10-05', shiftType: null, status: 'PENDING' }]];
      }
      if (/FROM labor_project p/.test(sql)) return [options.denied ? [] : [{ projectId: 12 }]];
      if (/FROM attendance_punch_attribution_events/.test(sql)) return [options.replay ? [{
        punchId: 501, projectId: 12, newWorkDate: body.workDate,
        newShiftType: body.shiftType, reason: body.reason
      }] : []];
      if (/FROM attendance_daily_closures/.test(sql)) return [options.closed ? [{ status: 'CONFIRMED' }] : []];
      if (/FROM attendance_project_rules/.test(sql)) return [[{
        id: 21, projectId: 12, workWeekdays: '1,2,3,4,5,6,7',
        workStartTime: '20:00:00', workEndTime: '06:00:00', standardMinutes: 480
      }]];
      if (/FROM attendance_project_calendar/.test(sql)) return [[]];
      if (/FROM attendance_project_shift_rules/.test(sql)) return [[{ projectShiftRuleId: 31, shiftType: 'NIGHT' }]];
      if (/FROM attendance_schedules s/.test(sql)) return [schedule ? [schedule] : []];
      if (/INSERT IGNORE INTO attendance_schedules/.test(sql)) {
        schedule = {
          id: 301, projectId: 12, shiftDate: body.workDate, shiftType: 'NIGHT',
          scheduleStatus: 'WORK', workStartTime: '20:00:00', workEndTime: '06:00:00',
          standardMinutes: 480
        };
        return [{ affectedRows: 1 }];
      }
      if (/INSERT IGNORE INTO attendance_day_revisions/.test(sql)) return [{ affectedRows: 1 }];
      if (/SELECT revision FROM attendance_day_revisions/.test(sql)) return [[{ revision: 0 }]];
      if (/SELECT p\.punch_type AS punchType/.test(sql)) return [[
        { punchType: 'IN', punchTime: '2026-10-04 20:00:00.000' },
        { punchType: 'OUT', punchTime: '2026-10-05 06:00:00.000' }
      ]];
      if (/^\s*(?:INSERT|UPDATE)\b/i.test(sql)) return [{ insertId: 701, affectedRows: 1 }];
      throw new Error(`unexpected SQL: ${sql}`);
    }
  });
  try { await action(calls); } finally { db.transaction = original; }
}

async function run() {
  const route = router.stack.find(layer => layer.route?.path === '/attendance/punch-attributions/:punchId/review')?.route;
  assert.ok(route?.methods.put, '必须提供审核路由');
  await new Promise(resolve => route.stack[2].handle({ user: {
    ...user, permissions: ['attendance:view']
  } }, {}, error => {
    assert.equal(error?.statusCode, 403);
    resolve();
  }));
  await assert.rejects(service.reviewPunchAttribution(3, user, 9, 501, {
    ...body, reason: ''
  }), error => error.businessCode === 'REVIEW_REASON_REQUIRED');
  await withFixture({ denied: true }, async calls => {
    await assert.rejects(service.reviewPunchAttribution(3, user, 9, 501, body),
      error => error.businessCode === 'PROJECT_FORBIDDEN');
    assert.equal(calls.some(item => /^\s*(?:INSERT|UPDATE)\b/i.test(item.sql)), false);
  });
  await withFixture({ closed: true }, async calls => {
    await assert.rejects(service.reviewPunchAttribution(3, user, 9, 501, body),
      error => error.businessCode === 'ATTENDANCE_CLOSED');
    assert.equal(calls.some(item => /UPDATE attendance_punch_attributions/.test(item.sql)), false);
  });
  await withFixture({}, async calls => {
    const result = await service.reviewPunchAttribution(3, user, 9, 501, body);
    assert.deepEqual(result, { punchId: 501, status: 'RESOLVED' });
    const changedDates = calls.filter(item => /UPDATE attendance_day_revisions/.test(item.sql))
      .map(item => item.params.workDate);
    assert.deepEqual(changedDates, ['2026-10-04', '2026-10-05']);
    assert.equal(calls.filter(item => /INSERT INTO attendance_punch_attribution_events/.test(item.sql)).length, 1);
    assert.equal(calls.filter(item => /INSERT INTO hr_operation_log/.test(item.sql)).length, 1);
    assert.equal(calls.filter(item => /UPDATE attendance_punches/.test(item.sql)).length, 0);
  });
  await withFixture({ replay: true }, async calls => {
    const result = await service.reviewPunchAttribution(3, user, 9, 501, body);
    assert.equal(result.replayed, true);
    assert.equal(calls.some(item => /^\s*(?:INSERT|UPDATE)\b/i.test(item.sql)), false);
  });
  await withFixture({ replay: true }, async () => {
    await assert.rejects(service.reviewPunchAttribution(3, user, 9, 501, {
      ...body, shiftType: 'DAY'
    }), error => error.businessCode === 'ATTENDANCE_REQUEST_CONFLICT');
  });
}

run().then(() => console.log('attendance-punch-review-api-tests-ok')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
