const assert = require('node:assert/strict');
const db = require('../src/db');
const service = require('../src/services/attendance.service');

// 文件：test/attendance-retired-generation.test.js；旧批量生成入口不得再写入无打卡旷工。
async function run() {
  const originalQuery = db.query;
  const originalTransaction = db.transaction;
  const queries = [];
  db.query = async (sql, params) => {
    queries.push({ sql, params });
    if (/FROM labor_project p/.test(sql)) return [{ projectId: 12 }];
    throw new Error(`unexpected query: ${sql}`);
  };
  db.transaction = async () => { throw new Error('OLD_GENERATION_STARTED_WRITE_TRANSACTION'); };
  try {
    await assert.rejects(service.generateProjectAttendance(3, {
      id: 9, companyId: 3, dataScope: 1
    }, 9, 12, '2026-10-04'), error => error.statusCode === 410
      && error.businessCode === 'ATTENDANCE_GENERATION_RETIRED');
    assert.equal(queries.length, 1);
  } finally {
    db.query = originalQuery;
    db.transaction = originalTransaction;
  }
}

run().then(() => console.log('attendance-retired-generation-tests-ok')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
