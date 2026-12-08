const assert = require('node:assert/strict');
const db = require('../src/db');
const service = require('../src/services/attendance-workbench.service');

async function run() {
  const originalQuery = db.query;
  const queries = [];
  db.query = async (sql, params) => {
    queries.push({ sql, params });
    if (/FROM attendance_project_rollouts/.test(sql)) return [{ status: 'PUNCH_FIRST', punchFirstFrom: '2026-09-01' }];
    if (/AS scheduled/.test(sql)) {
      return [{
        projectId: 12,
        closureStatus: 'OPEN',
        closureVersionNo: 0,
        confirmedAt: null,
        scheduled: 5,
        present: 3,
        normal: 1,
        late: 1,
        earlyLeave: 0,
        missingPunch: 1,
        absent: 1,
        geofenceException: 1,
        pendingReview: 1
      }];
    }
    if (/AS punched/.test(sql)) return [{ punched: 3, complete: 2, pendingAttribution: 0 }];
    if (/FROM attendance_punch_attributions a/.test(sql)) return [];
    if (/FROM hr_employee_job j/.test(sql)) return [];
    return [{
      resultId: 55,
      employeeId: 101,
      name: '张三',
      firstInAt: '2026-09-29 08:02:00',
      lastOutAt: null,
      workedMinutes: 240,
      approvedMinutes: 240,
      resultStatus: 'MISSING_PUNCH',
      geofenceStatus: 'INSIDE',
      pendingReason: '缺少打卡'
    }];
  };
  try {
    const result = await service.getWorkbench(3, {
      id: 9,
      companyId: 3,
      dataScope: 5
    }, {
      projectId: 12,
      date: '2026-09-29',
      status: 'PENDING',
      keyword: '张'
    });
    assert.deepEqual(result.summary, {
      scheduled: 5,
      present: 3,
      normal: 1,
      late: 1,
      earlyLeave: 0,
      missingPunch: 1,
      absent: 1,
      geofenceException: 1,
      pendingReview: 1,
      punched: 3, complete: 2, noPunch: 0
    });
    assert.deepEqual(result.closure, { status: 'OPEN', versionNo: 0, confirmedAt: null });
    assert.equal(result.list.length, 1);
    assert.equal(result.list[0].resultId, 55);
    assert.equal(JSON.stringify(result).includes('hourlyRate'), false);
    assert.equal(JSON.stringify(result).includes('earnedAmount'), false);
    const businessQueries = queries.filter(item => !/FROM attendance_project_rollouts/.test(item.sql));
    assert.equal(businessQueries.length, 5);
    assert.ok(businessQueries.every(item => /sys_user_project/.test(item.sql)), '汇总与明细都必须应用项目范围');
    const modeQuery = queries.find(item => /FROM attendance_project_rollouts/.test(item.sql));
    assert.deepEqual(modeQuery.params.companyId, 3);
    assert.deepEqual(modeQuery.params.projectId, 12);
    assert.match(queries[1].sql, /d\.id AS resultId/);
    assert.equal(queries[1].params.keyword, '%张%');
    assert.match(queries[1].sql, /review_status<>'APPROVED'/);

    await assert.rejects(
      service.getWorkbench(3, { id: 9, companyId: 3, dataScope: 1 }, {
        projectId: 12,
        date: '2026-02-30'
      }),
      error => error.businessCode === 'INVALID_WORKBENCH_QUERY'
    );
    await assert.rejects(
      service.getWorkbench(3, { id: 9, companyId: 3, dataScope: 1 }, {
        projectId: 12,
        date: '2026-09-29',
        keyword: '超'.repeat(51)
      }),
      error => error.businessCode === 'INVALID_WORKBENCH_QUERY'
    );
  } finally {
    db.query = originalQuery;
  }
}

run().then(() => console.log('attendance-workbench-tests-ok')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
