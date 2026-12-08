// 文件：test/attendance-rollout-month.test.js；同月切换后不能给新模式工作日补旧排班。
const assert = require('node:assert/strict');
const db = require('../src/db');
const attendance = require('../src/services/attendance.service');

async function run() {
  const originalQuery = db.query;
  const originalTransaction = db.transaction;
  const generatedDates = [];
  let transactionCount = 0;
  db.query = async sql => {
    if (/FROM labor_project p/.test(sql)) return [{ projectId: 12, projectName: '项目' }];
    if (/FROM attendance_project_rollouts/.test(sql)) {
      return [{ status: 'PUNCH_FIRST', punchFirstFrom: '2026-09-16' }];
    }
    if (/unresolvedHistoryCount/.test(sql)) return [{ unresolvedHistoryCount: 0 }];
    return [];
  };
  db.transaction = async handler => {
    transactionCount += 1;
    return handler({
      execute: async (sql, params) => {
        if (/FROM labor_project p/.test(sql)) return [[{ projectId: 12, projectName: '项目' }]];
        if (/FROM hr_employee_job j/.test(sql)) {
          generatedDates.push(params.shiftDate);
          return [[]];
        }
        if (/FROM attendance_project_rules/.test(sql)) return [[]];
        throw new Error(`UNEXPECTED_SQL: ${sql}`);
      }
    });
  };
  try {
    const result = await attendance.listMonthly(3, { id: 9, companyId: 3, dataScope: 1 }, {
      projectId: 12, month: '2026-09'
    });
    assert.equal(transactionCount, 1);
    assert.deepEqual(generatedDates, Array.from({ length: 15 }, (_, index) =>
      `2026-09-${String(index + 1).padStart(2, '0')}`));
    assert.deepEqual(result.list, []);
  } finally {
    db.query = originalQuery;
    db.transaction = originalTransaction;
  }
}

run().then(() => console.log('attendance-rollout-month.test.js: passed')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
