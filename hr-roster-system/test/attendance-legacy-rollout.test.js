// 文件：test/attendance-legacy-rollout.test.js；锁定生产旧模式的查询生成契约。
const assert = require('node:assert/strict');
const db = require('../src/db');
const attendance = require('../src/services/attendance.service');

async function run() {
  const originalQuery = db.query;
  const originalTransaction = db.transaction;
  const generationAttempt = new Error('LEGACY_GENERATION_ATTEMPT');
  let generationCount = 0;
  const user = { id: 9, companyId: 3, dataScope: 1 };

  db.query = async sql => {
    if (/FROM labor_project p/.test(sql)) return [{ projectId: 12, projectName: '测试项目' }];
    if (/FROM attendance_project_rollouts/.test(sql)) return [];
    if (/COUNT\(\*\) AS unresolvedHistoryCount/.test(sql)) return [{ unresolvedHistoryCount: 0 }];
    return [];
  };
  db.transaction = async () => {
    generationCount += 1;
    throw generationAttempt;
  };

  try {
    // 生产旧版日报和月报会进入生成事务；删除该行为会使本回归失败。
    const outcomes = await Promise.allSettled([
      attendance.listDaily(3, user, { projectId: 12, date: '2026-09-15' }),
      attendance.listMonthly(3, user, { projectId: 12, month: '2026-09' })
    ]);
    assert.deepEqual(outcomes.map(item => item.status), ['rejected', 'rejected']);
    assert.ok(outcomes.every(item => item.reason === generationAttempt));
    assert.equal(generationCount, 2);
  } finally {
    db.query = originalQuery;
    db.transaction = originalTransaction;
  }
}

run().then(() => console.log('attendance-legacy-rollout.test.js: passed')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
