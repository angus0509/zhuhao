const assert = require('node:assert/strict');
const db = require('../src/db');
const service = require('../src/services/attendance.service');
const router = require('../src/routes/attendance.routes');

// 文件：test/attendance-explicit-generation.test.js；已切换项目的查询只读与生成入口禁写回归。
async function run() {
  const originalQuery = db.query;
  const originalTransaction = db.transaction;
  const user = { id: 9, companyId: 3, dataScope: 5 };
  const queries = [];
  db.transaction = async () => { throw new Error('UNEXPECTED_WRITE_TRANSACTION'); };
  db.query = async (sql, params) => {
    if (/\b(?:INSERT|UPDATE|DELETE)\b/i.test(sql)) throw new Error('UNEXPECTED_WRITE_SQL');
    queries.push({ sql, params });
    if (/FROM labor_project p/.test(sql)) return [{ projectId: 12, projectName: '测试项目' }];
    if (/FROM attendance_project_rollouts/.test(sql)) return [{ status: 'PUNCH_FIRST', punchFirstFrom: '2026-09-01' }];
    if (/COUNT\(\*\) AS unresolvedHistoryCount/.test(sql)) return [{ unresolvedHistoryCount: 0 }];
    return [];
  };
  try {
    const daily = await service.listDaily(3, user, { projectId: 12, date: '2026-09-15' });
    const monthly = await service.listMonthly(3, user, { projectId: 12, month: '2026-09' });
    assert.deepEqual(daily.list, []);
    assert.deepEqual(daily.summary, {
      scheduled: 0, normal: 0, late: 0, earlyLeave: 0,
      missingPunch: 0, absent: 0, geofenceException: 0
    });
    assert.deepEqual(monthly.list, []);
    assert.deepEqual(monthly.summary, {
      employeeCount: 0, approvedNormalMinutes: 0, approvedOvertimeMinutes: 0
    });
    assert.equal(queries.filter(item => /FROM labor_project p/.test(item.sql)).length, 2);

    const route = router.stack.find(layer => layer.route?.path === '/attendance/projects/:projectId/generate')?.route;
    assert.ok(route?.methods.post, '旧客户端路由须保留并鉴权');
    await new Promise(resolve => route.stack[2].handle({ user: { ...user, permissions: ['attendance:view'] } }, {}, error => {
      assert.equal(error?.statusCode, 403);
      resolve();
    }));
    await assert.rejects(service.generateProjectAttendance(3, user, 9, 12, '2026-09-15'),
      error => error.statusCode === 410 && error.businessCode === 'ATTENDANCE_GENERATION_RETIRED');
    assert.equal(queries.filter(item => /FROM labor_project p/.test(item.sql)).length, 3);
  } finally {
    db.query = originalQuery;
    db.transaction = originalTransaction;
  }
}

run().then(() => console.log('attendance-explicit-generation.test.js: all assertions passed')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
