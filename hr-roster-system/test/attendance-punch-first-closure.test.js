const assert = require('node:assert/strict');
const db = require('../src/db');
const closure = require('../src/services/attendance-closure.service');

// 文件：test/attendance-punch-first-closure.test.js；零打卡可确认且须快照输入版本。
async function run() {
  const original = db.transaction;
  const writes = [];
  db.transaction = async action => action({
    async execute(sql, params) {
      if (/^\s*(?:INSERT|UPDATE)\b/i.test(sql)) writes.push({ sql, params });
      if (/FROM labor_project p/.test(sql)) return [[{ projectId: 12 }]];
      if (/FROM attendance_daily_closure_events/.test(sql)) return [[]];
      if (/FROM attendance_daily_closures/.test(sql)) return [[]];
      if (/INSERT INTO attendance_daily_closures/.test(sql)) return [{ insertId: 81, affectedRows: 1 }];
      if (/AS pendingCount/.test(sql)) return [[{ pendingCount: 0 }]];
      if (/AS scheduleCount/.test(sql)) return [[{ scheduleCount: 0, missingCount: 0 }]];
      if (/AS punchedCount/.test(sql)) return [[{ punchedCount: 0, missingCount: 0 }]];
      if (/INSERT IGNORE INTO attendance_day_revisions/.test(sql)) return [{ affectedRows: 1 }];
      if (/SELECT revision FROM attendance_day_revisions/.test(sql)) return [[{ revision: 0 }]];
      return [{ affectedRows: 1 }];
    }
  });
  try {
    const result = await closure.confirmDailyClosure(3, { id: 9, companyId: 3, dataScope: 1 }, 9, {
      projectId: 12, shiftDate: '2026-10-04', clientRequestId: 'close_20261004_zero'
    });
    assert.equal(result.status, 'CONFIRMED');
    const updated = writes.find(item => /UPDATE attendance_daily_closures/.test(item.sql));
    assert.equal(updated.params.inputRevision, 0);
  } finally {
    db.transaction = original;
  }
}

run().then(() => console.log('attendance-punch-first-closure-tests-ok')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
