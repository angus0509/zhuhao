const assert = require('node:assert/strict');
const db = require('../src/db');
const service = require('../src/services/attendance.service');

// 文件：test/attendance-punch-first.test.js；无计薪班次也必须保留真实打卡。
async function run() {
  const original = db.transaction;
  const writes = [];
  const reads = [];
  let fenced = false;
  db.transaction = async action => action({
    async execute(sql, params) {
      if (/^\s*(?:INSERT|UPDATE)\b/i.test(sql)) writes.push({ sql, params });
      if (/^\s*SELECT\b/i.test(sql)) reads.push({ sql, params });
      if (/FROM hr_employee WHERE/.test(sql)) return [[{ id: 101 }]];
      if (/FROM attendance_punches WHERE/.test(sql) && /client_request_id/.test(sql)) return [[]];
      if (/FROM attendance_punches p/.test(sql) && /attendance_punch_attributions/.test(sql)) return [[]];
      if (/FROM attendance_schedules s/.test(sql)) return [[]];
      if (/FROM hr_employee_job j/.test(sql)) return [[{
        employeeId: 101, projectId: 12, hireDate: '2025-01-01',
        nextHireDate: null, leaveDate: null, deletedAt: null
      }]];
      if (/FROM labor_project/.test(sql)) return [[{ id: 12 }]];
      if (/FROM attendance_project_rollouts/.test(sql)) return [[{
        status: 'PUNCH_FIRST', punchFirstFrom: '2026-10-01'
      }]];
      if (/FROM attendance_project_rules/.test(sql)) return [[]];
      if (/FROM attendance_project_geofence/.test(sql)) return [fenced ? [{
        id: 71, latitude: 31.8, longitude: 119.9, radiusMeters: 200, maxAccuracyMeters: 100
      }] : []];
      if (/INSERT INTO attendance_punches/.test(sql)) return [{ insertId: 501, affectedRows: 1 }];
      if (/INSERT INTO attendance_punch_attributions/.test(sql)) return [{ insertId: 601, affectedRows: 1 }];
      if (/INSERT INTO attendance_correction_requests/.test(sql)) return [{ insertId: 701, affectedRows: 1 }];
      if (/INSERT IGNORE INTO attendance_day_revisions/.test(sql)) return [{ affectedRows: 1 }];
      if (/SELECT revision FROM attendance_day_revisions/.test(sql)) return [[{ revision: 0 }]];
      if (/UPDATE attendance_day_revisions/.test(sql)) return [{ affectedRows: 1 }];
      throw new Error(`unexpected SQL: ${sql}`);
    }
  });
  try {
    const result = await service.punchEmployee(3, 101, {
      punchType: 'IN', clientRequestId: 'punch_20261004_001'
    }, 101);
    assert.equal(result.punchId, 501);
    assert.equal(result.attendanceStatus, 'PENDING');
    assert.equal(writes.filter(item => /INSERT INTO attendance_punches/.test(item.sql)).length, 1);
    assert.match(writes.find(item => /INSERT INTO attendance_punches/.test(item.sql)).params.requestFingerprint,
      /^[a-f0-9]{64}$/);
    assert.equal(writes.filter(item => /INSERT INTO attendance_punch_attributions/.test(item.sql)).length, 1);
    assert.equal(writes.filter(item => /UPDATE attendance_day_revisions/.test(item.sql)).length, 1);
    assert.ok(reads.filter(item => /FROM hr_employee_job j/.test(item.sql))
      .every(item => /j\.job_status=1/.test(item.sql)), '待核实打卡也必须只匹配有效任职');
    fenced = true;
    writes.length = 0;
    const fencedResult = await service.punchEmployee(3, 101, {
      punchType: 'IN', clientRequestId: 'punch_20261004_fence'
    }, 101);
    assert.equal(fencedResult.geofenceStatus, 'LOCATION_FAILED');
    assert.equal(writes.filter(item => /INSERT INTO attendance_correction_requests/.test(item.sql)).length, 1);
  } finally {
    db.transaction = original;
  }

  const nextWrites = [];
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
  db.transaction = async action => action({
    async execute(sql, params) {
      if (/^\s*(?:INSERT|UPDATE)\b/i.test(sql)) nextWrites.push({ sql, params });
      if (/FROM hr_employee WHERE/.test(sql)) return [[{ id: 101 }]];
      if (/FROM attendance_punches WHERE/.test(sql) && /client_request_id/.test(sql)) return [[]];
      if (/FROM attendance_punches p/.test(sql) && /attendance_punch_attributions/.test(sql)) return [[]];
      if (/FROM attendance_schedules s/.test(sql)) return [[{
        id: 301, projectId: 12, shiftDate: today, scheduleStatus: 'WORK',
        shiftType: 'DAY', workStartTime: '00:00:00', workEndTime: '23:59:00', standardMinutes: 1440
      }]];
      if (/FROM attendance_daily_closures/.test(sql)) return [[{ status: 'CONFIRMED' }]];
      if (/FROM attendance_project_geofence/.test(sql)) return [[]];
      if (/INSERT INTO attendance_punches/.test(sql)) return [{ insertId: 502, affectedRows: 1 }];
      if (/INSERT INTO attendance_punch_attributions/.test(sql)) return [{ insertId: 602, affectedRows: 1 }];
      if (/INSERT IGNORE INTO attendance_day_revisions/.test(sql)) return [{ affectedRows: 1 }];
      if (/SELECT revision FROM attendance_day_revisions/.test(sql)) return [[{ revision: 0 }]];
      if (/UPDATE attendance_day_revisions/.test(sql)) return [{ affectedRows: 1 }];
      if (/SELECT p\.punch_type AS punchType/.test(sql)) return [[{
        punchType: 'IN', punchTime: new Date().toISOString()
      }]];
      if (/INSERT INTO attendance_daily_results/.test(sql)) return [{ affectedRows: 1 }];
      if (/FROM labor_project/.test(sql)) return [[{ id: 12 }]];
      if (/FROM attendance_project_rollouts/.test(sql)) return [[{
        status: 'PUNCH_FIRST', punchFirstFrom: '2026-10-01'
      }]];
      throw new Error(`unexpected SQL: ${sql}`);
    }
  });
  try {
    const result = await service.punchEmployee(3, 101, {
      punchType: 'IN', clientRequestId: 'punch_20261004_002'
    }, 101);
    assert.equal(result.punchId, 502);
    assert.equal(nextWrites.filter(item => /INSERT INTO attendance_punch_attributions/.test(item.sql)).length, 1);
    assert.equal(nextWrites.filter(item => /UPDATE attendance_day_revisions/.test(item.sql)).length, 1);
    assert.equal(nextWrites.find(item => /INSERT INTO attendance_punch_attributions/.test(item.sql)).params.status,
      'PENDING');
    assert.equal(nextWrites.some(item => /INSERT INTO attendance_daily_results/.test(item.sql)), false);
  } finally {
    db.transaction = original;
  }
}

run().then(() => console.log('attendance-punch-first-tests-ok')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
