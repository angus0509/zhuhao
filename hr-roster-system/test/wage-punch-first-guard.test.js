const assert = require('node:assert/strict');
const db = require('../src/db');
const wage = require('../src/services/wage-calculation.service');
const daily = require('../src/services/daily-settlement.service');

// 文件：test/wage-punch-first-guard.test.js；同一秒新增打卡导致输入版本失配时不得预览或支付。
async function withVersionFixture(action) {
  const original = db.transaction;
  const writes = [];
  db.transaction = async handler => handler({
    async execute(sql, params) {
      if (/^\s*(?:INSERT|UPDATE)\b/i.test(sql)) writes.push({ sql, params });
      if (/FROM labor_project p/.test(sql)) return [[{ projectId: 12, projectName: '项目' }]];
      if (/FROM attendance_project_rollouts/.test(sql)) return [[{
        status: 'PUNCH_FIRST', punchFirstFrom: '2026-10-01'
      }]];
      if (/FROM wage_daily_payment_events/.test(sql)) return [[]];
      if (/FROM attendance_daily_closures/.test(sql)) return [[{
        id: 81, status: 'CONFIRMED', versionNo: 1, inputRevision: 0,
        shiftDate: '2026-10-04'
      }]];
      if (/INSERT IGNORE INTO attendance_day_revisions/.test(sql)) return [{ affectedRows: 0 }];
      if (/SELECT revision FROM attendance_day_revisions/.test(sql)) return [[{ revision: 1 }]];
      throw new Error(`version guard should stop before: ${sql}`);
    }
  });
  try { await action(writes); } finally { db.transaction = original; }
}

async function run() {
  await withVersionFixture(async writes => {
    await assert.rejects(wage.createPreview(3, { id: 9, companyId: 3, dataScope: 1 }, 9, {
      projectId: 12, salaryMonth: '2026-10'
    }), error => error.businessCode === 'ATTENDANCE_CHANGED_AFTER_CLOSURE');
    assert.equal(writes.some(item => /INSERT INTO wage_calculation_runs/.test(item.sql)), false);
  });
  await withVersionFixture(async writes => {
    await assert.rejects(daily.confirmBatch(3, { id: 9, companyId: 3, dataScope: 1 }, 9, {
      projectId: 12, shiftDate: '2026-10-04', runId: 101, closureVersion: 1,
      employeeIds: [501], clientRequestId: 'paid_20261004_501'
    }), error => error.businessCode === 'ATTENDANCE_CHANGED_AFTER_CLOSURE');
    assert.equal(writes.some(item => /INSERT INTO wage_daily_payments/.test(item.sql)), false);
  });
}

run().then(() => console.log('wage-punch-first-guard-tests-ok')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
