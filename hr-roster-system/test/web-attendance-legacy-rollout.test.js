// 文件：test/web-attendance-legacy-rollout.test.js；旧模式工作台保留生产汇总口径。
const assert = require('node:assert/strict');
const db = require('../src/db');
const workbench = require('../src/services/attendance-workbench.service');

async function run() {
  const originalQuery = db.query;
  const businessQueries = [];
  db.query = async sql => {
    if (/FROM attendance_project_rollouts/.test(sql)) return [];
    businessQueries.push(sql);
    if (/AS scheduled/.test(sql)) return [{
      projectId: 12, closureStatus: 'OPEN', closureVersionNo: 0, confirmedAt: null,
      scheduled: 3, present: 2, normal: 1, late: 1, earlyLeave: 0,
      missingPunch: 0, absent: 1, geofenceException: 0, pendingReview: 0
    }];
    return [];
  };
  try {
    const result = await workbench.getWorkbench(3, { id: 9, companyId: 3, dataScope: 1 }, {
      projectId: 12, date: '2026-09-15', status: 'ALL'
    });
    assert.deepEqual(result.summary, {
      scheduled: 3, present: 2, normal: 1, late: 1, earlyLeave: 0,
      missingPunch: 0, absent: 1, geofenceException: 0, pendingReview: 0
    });
    assert.deepEqual(result.closure, { status: 'OPEN', versionNo: 0, confirmedAt: null });
    assert.deepEqual(result.list, []);
    assert.equal(businessQueries.length, 2);
  } finally {
    db.query = originalQuery;
  }
}

run().then(() => console.log('web-attendance-legacy-rollout.test.js: passed')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
