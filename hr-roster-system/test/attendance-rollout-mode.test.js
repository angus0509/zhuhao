// 文件：test/attendance-rollout-mode.test.js；模式只能由服务端持久配置和工作日决定。
const assert = require('node:assert/strict');

async function run() {
  let rollout;
  assert.doesNotThrow(() => { rollout = require('../src/services/attendance-rollout.service'); });

  const rows = new Map();
  const calls = [];
  const client = {
    execute: async (sql, params) => {
      calls.push({ sql, params });
      if (/FROM attendance_project_rollouts/.test(sql)) {
        return [[rows.get(`${params.companyId}:${params.projectId}`)].filter(Boolean)];
      }
      if (/FROM labor_project/.test(sql)) {
        return [[params.companyId === 3 && params.projectId === 12 ? { id: 12 } : undefined].filter(Boolean)];
      }
      throw new Error('UNEXPECTED_SQL');
    }
  };

  assert.deepEqual(await rollout.modeFor(client, 3, 12, '2026-10-07'), {
    attendanceMode: 'LEGACY', punchFirstFrom: null
  });
  rows.set('3:12', { status: 'LEGACY', punchFirstFrom: '2026-10-07' });
  assert.deepEqual(await rollout.modeFor(client, 3, 12, '2026-10-08'), {
    attendanceMode: 'LEGACY', punchFirstFrom: null
  });
  rows.set('3:12', { status: 'PUNCH_FIRST', punchFirstFrom: '2026-10-08' });
  assert.deepEqual(await rollout.modeFor(client, 3, 12, '2026-10-07'), {
    attendanceMode: 'LEGACY', punchFirstFrom: '2026-10-08'
  });
  assert.deepEqual(await rollout.modeFor(client, 3, 12, '2026-10-08'), {
    attendanceMode: 'PUNCH_FIRST', punchFirstFrom: '2026-10-08'
  });
  assert.deepEqual(await rollout.modeFor(client, 3, 12, '2026-10-09', { forUpdate: true }), {
    attendanceMode: 'PUNCH_FIRST', punchFirstFrom: '2026-10-08'
  });
  assert.match(calls.at(-1).sql, /FOR UPDATE/);
  assert.deepEqual(calls.at(-1).params, { companyId: 3, projectId: 12 });
  assert.deepEqual(await rollout.modeFor(client, 4, 12, '2026-10-09'), {
    attendanceMode: 'LEGACY', punchFirstFrom: null
  });
  assert.deepEqual(await rollout.modeFor(client, 3, 13, '2026-10-09'), {
    attendanceMode: 'LEGACY', punchFirstFrom: null
  });
  await assert.rejects(rollout.modeFor(client, 3, 12, '2026-02-30'),
    error => error.businessCode === 'INVALID_WORK_DATE');
  rows.set('3:12', { status: 'UNKNOWN', punchFirstFrom: '2026-10-08' });
  await assert.rejects(rollout.modeFor(client, 3, 12, '2026-10-09'),
    error => error.businessCode === 'INVALID_ATTENDANCE_ROLLOUT');
  const failedClient = { execute: async () => { throw new Error('DATABASE_UNAVAILABLE'); } };
  await assert.rejects(rollout.modeFor(failedClient, 3, 12, '2026-10-09'), /DATABASE_UNAVAILABLE/);
  await rollout.lockProject(client, 3, 12);
  assert.match(calls.at(-1).sql, /FOR UPDATE/);
  await assert.rejects(rollout.lockProject(client, 4, 12),
    error => error.businessCode === 'PROJECT_FORBIDDEN');
}

run().then(() => console.log('attendance-rollout-mode.test.js: passed')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
