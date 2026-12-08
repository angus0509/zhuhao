const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const db = require('../src/db');
const service = require('../src/services/attendance.service');

// 文件：test/attendance-punch-request-conflict.test.js；同一请求编号不能重放成不同打卡类型。
async function run() {
  const original = db.transaction;
  let legacyRequest = false;
  let projectExists = true;
  let projectId = 12;
  const originalBody = { punchType: 'IN', clientRequestId: 'punch_501_replay' };
  const originalFingerprint = createHash('sha256').update(
    '{"clientRequestId":"punch_501_replay","punchType":"IN"}'
  ).digest('hex');
  const writes = [];
  const calls = [];
  db.transaction = async handler => handler({
    async execute(sql, params) {
      calls.push({ sql, params });
      if (/^\s*(?:INSERT|UPDATE)\b/i.test(sql)) writes.push({ sql, params });
      if (/FROM hr_employee WHERE/.test(sql)) return [[{ id: 101 }]];
      if (/FROM attendance_punches WHERE/.test(sql) && /client_request_id/.test(sql)) {
        return [[{ id: 501, projectId: /project_id AS projectId/.test(sql) ? projectId : undefined,
          punchType: 'IN', punchTime: '2026-10-05 08:00:00',
          shiftDate: '2026-10-05', source: 'WECHAT',
          requestFingerprint: legacyRequest ? null : originalFingerprint }]];
      }
      if (/FROM labor_project/.test(sql)) return [projectExists ? [{ id: 12 }] : []];
      if (/FROM attendance_project_rollouts/.test(sql)) return [[]];
      throw new Error(`unexpected SQL: ${sql}`);
    }
  });
  try {
    const same = await service.punchEmployee(3, 101, originalBody, 101);
    assert.equal(same.duplicate, true);
    const projectLock = calls.findIndex(item => /FROM labor_project/.test(item.sql) && /FOR UPDATE/.test(item.sql)
      && item.params.companyId === 3 && item.params.projectId === 12);
    const modeLookup = calls.findIndex(item => /FROM attendance_project_rollouts/.test(item.sql)
      && item.params.companyId === 3 && item.params.projectId === 12
      && /FOR UPDATE/.test(item.sql));
    assert.ok(projectLock >= 0 && modeLookup > projectLock);
    projectExists = false;
    await assert.rejects(service.punchEmployee(3, 101, originalBody, 101),
      error => error.businessCode === 'PROJECT_FORBIDDEN');
    await assert.rejects(service.punchEmployee(3, 101, {
      punchType: 'OUT', clientRequestId: 'punch_501_replay'
    }, 101), error => error.businessCode === 'PROJECT_FORBIDDEN');
    projectExists = true;
    projectId = null;
    await assert.rejects(service.punchEmployee(3, 101, originalBody, 101),
      error => error.businessCode === 'PROJECT_HISTORY_UNRESOLVED');
    projectId = 12;
    await assert.rejects(service.punchEmployee(3, 101, {
      punchType: 'OUT', clientRequestId: 'punch_501_replay'
    }, 101), error => error.businessCode === 'PUNCH_REQUEST_CONFLICT');
    await assert.rejects(service.punchEmployee(3, 101, {
      ...originalBody, location: { failed: true, reason: '定位失败' }
    }, 101), error => error.businessCode === 'PUNCH_REQUEST_CONFLICT');
    legacyRequest = true;
    await assert.rejects(service.punchEmployee(3, 101, originalBody, 101),
      error => error.businessCode === 'PUNCH_REQUEST_CONFLICT');
    await assert.rejects(service.punchEmployee(3, 101, {
      punchType: 'IN', source: 'WEB', clientRequestId: 'punch_501_replay'
    }, 101), error => error.businessCode === 'PUNCH_REQUEST_CONFLICT');
    await assert.rejects(service.punchEmployee(3, 101, {
      punchType: 'IN', clientRequestId: 'punch_501_replay',
      location: { latitude: 31.8, longitude: 119.9, accuracy: 20 }
    }, 101), error => error.businessCode === 'PUNCH_REQUEST_CONFLICT');
    assert.equal(writes.length, 0);
  } finally {
    db.transaction = original;
  }
}

run().then(() => console.log('attendance-punch-request-conflict-tests-ok')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
