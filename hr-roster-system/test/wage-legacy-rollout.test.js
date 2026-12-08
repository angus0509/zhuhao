// 文件：test/wage-legacy-rollout.test.js；旧模式预览不得依赖新考勤输入版本。
const assert = require('node:assert/strict');
const db = require('../src/db');
const wage = require('../src/services/wage-calculation.service');

async function run() {
  const originalTransaction = db.transaction;
  const visited = [];
  db.transaction = async handler => handler({
    execute: async sql => {
      visited.push(sql);
      if (/input_revision AS inputRevision FROM attendance_daily_closures/.test(sql)) {
        throw new Error('LEGACY_PREVIEW_MUST_NOT_REQUIRE_INPUT_REVISION');
      }
      if (/FROM labor_project p/.test(sql)) return [[{ projectId: 12, projectName: '测试项目' }]];
      if (/INSERT INTO wage_calculation_runs/.test(sql)) return [{ insertId: 81 }];
      if (/^(?:SELECT|WITH)\b/i.test(sql.trim())) return [[]];
      return [{ affectedRows: 1 }];
    }
  });
  try {
    const result = await wage.createPreview(3, { id: 9, companyId: 3, dataScope: 1 }, 9, {
      projectId: 12, salaryMonth: '2026-09'
    });
    assert.deepEqual(result, {
      runId: 81, projectId: 12, salaryMonth: '2026-09', revisionNo: 1,
      totalEarned: '0.00', totalDailyPaid: '0.00', totalPayable: '0.00', blockedCount: 0
    });
    assert.ok(visited.some(sql => /INSERT INTO wage_calculation_runs/.test(sql)));
  } finally {
    db.transaction = originalTransaction;
  }
}

run().then(() => console.log('wage-legacy-rollout.test.js: passed')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
