const assert = require('node:assert/strict');
const db = require('../src/db');
const router = require('../src/routes/attendance.routes');
const service = require('../src/services/attendance.service');

// 文件：test/attendance-retired-manual-schedule.test.js；旧客户端不可再人工排班。
async function run() {
  const route = router.stack.find(layer => layer.route?.path === '/attendance/schedules')?.route;
  assert.ok(route?.methods.put);
  await new Promise(resolve => route.stack[1].handle({ user: {
    id: 9, companyId: 3, permissions: ['attendance:view']
  } }, {}, error => {
    assert.equal(error?.statusCode, 403);
    resolve();
  }));
  const original = db.transaction;
  db.transaction = async () => { throw new Error('MANUAL_SCHEDULE_STARTED_WRITE_TRANSACTION'); };
  try {
    await assert.rejects(service.upsertSchedule(3, { id: 9, dataScope: 1 }, 9, {
      employeeId: 101, shiftRuleId: 7, shiftDate: '2026-10-05'
    }), error => error.statusCode === 410
      && error.businessCode === 'MANUAL_SCHEDULE_RETIRED');
  } finally {
    db.transaction = original;
  }
}

run().then(() => console.log('attendance-retired-manual-schedule-tests-ok')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
