const assert = require('node:assert/strict');
const db = require('../src/db');
const service = require('../src/services/attendance-workbench.service');

// 文件：test/attendance-punch-first-workbench.test.js；无打卡名单来自有效任职，不生成旷工。
async function run() {
  const original = db.query;
  const queries = [];
  db.query = async (sql, params) => {
    assert.doesNotMatch(sql, /^\s*(?:INSERT|UPDATE|DELETE)\b/i);
    queries.push({ sql, params });
    if (/FROM attendance_project_rollouts/.test(sql)) return [{ status: 'PUNCH_FIRST', punchFirstFrom: '2026-10-01' }];
    if (/COALESCE\(closure.status/.test(sql)) return [{
      projectId: 12, closureStatus: 'OPEN', closureVersionNo: 0,
      scheduled: 0, present: 0, normal: 0, late: 0, earlyLeave: 0,
      missingPunch: 0, absent: 0, geofenceException: 0, pendingReview: 0
    }];
    if (/COUNT\(DISTINCT punch.employee_id\) AS punched/.test(sql)) return [{
      punched: 1, complete: 0, pendingAttribution: 1
    }];
    if (/FROM attendance_punch_attributions a/.test(sql)) return [{
      punchId: 501, employeeId: 101, name: '员工甲', punchType: 'IN',
      punchTime: '2026-10-04 20:05:00', reason: '班次待核实', geofenceStatus: 'INSIDE'
    }];
    if (/FROM hr_employee_job j/.test(sql)) return [{ employeeId: 102, name: '员工乙' }];
    return [];
  };
  try {
    const result = await service.getWorkbench(3, {
      id: 9, companyId: 3, dataScope: 5
    }, { projectId: 12, date: '2026-10-04', status: 'PENDING' });
    assert.equal(result.summary.punched, 1);
    assert.equal(result.summary.complete, 0);
    assert.equal(result.summary.noPunch, 1);
    assert.equal(result.summary.pendingReview, 1);
    assert.deepEqual(result.noPunchList, [{ employeeId: 102, name: '员工乙' }]);
    assert.equal(result.list[0].punchId, 501);
    assert.equal(result.list[0].pendingReason, '班次待核实');
    assert.ok(queries.filter(item => !/FROM attendance_project_rollouts/.test(item.sql))
      .every(item => /sys_user_project/.test(item.sql)));
    const modeQuery = queries.find(item => /FROM attendance_project_rollouts/.test(item.sql));
    assert.equal(modeQuery.params.companyId, 3);
    assert.equal(modeQuery.params.projectId, 12);
    assert.match(queries.find(item => /AS punched/.test(item.sql)).sql,
      /project\.id=COALESCE\(attribution\.project_id,punch\.project_id\)/);
    assert.equal(JSON.stringify(result).includes('hourlyRate'), false);
  } finally {
    db.query = original;
  }
}

run().then(() => console.log('attendance-punch-first-workbench-tests-ok')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
