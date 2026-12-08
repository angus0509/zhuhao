// 文件：test/attendance-rollout-preflight.test.js；只读预检不得把查询失败或不完整核验当成可激活。
const assert = require('node:assert/strict');
const { preflightProject } = require('../src/services/attendance-rollout.service');

function clientFor({ admin = true, project = true, rule = true, shifts = true, conflicts = {} } = {}) {
  const calls = [];
  const client = {
    async execute(sql, params) {
      calls.push({ sql, params });
      assert.equal(params.companyId, 3);
      assert.equal(params.projectId, 12);
      if (sql.includes('FROM sys_user u')) return [[admin ? { id: 9 } : undefined].filter(Boolean)];
      if (sql.includes('FROM labor_project')) return [[project ? { id: 12, status: 2 } : undefined].filter(Boolean)];
      if (sql.includes('FROM attendance_project_rules')) return [[rule ? { id: 5, workWeekdays: '1,2,3,4,5' } : undefined].filter(Boolean)];
      if (sql.includes('FROM attendance_project_calendar')) return [[]];
      if (sql.includes('FROM attendance_project_shift_rules')) return [shifts ? [
        { shiftType: 'DAY', workStartTime: '08:00:00', workEndTime: '17:00:00', hourlyRate: '22.00' },
        { shiftType: 'NIGHT', workStartTime: '20:00:00', workEndTime: '05:00:00', hourlyRate: '25.00' }
      ] : []];
      if (sql.includes('COUNT(*) AS count')) {
        const key = Object.keys(conflicts).find(table => sql.includes(`FROM ${table}`));
        return [[{ count: key ? conflicts[key] : 0 }]];
      }
      throw new Error(`UNEXPECTED_SQL: ${sql}`);
    }
  };
  return { client, calls };
}

async function run() {
  const noAdmin = clientFor({ admin: false });
  await assert.rejects(preflightProject(noAdmin.client, 3, 12, '2026-10-09', 9,
    { now: new Date('2026-10-06T00:00:00Z') }), error => error.businessCode === 'ROLLOUT_ADMIN_REQUIRED');
  assert.equal(noAdmin.calls.length, 1);

  const otherProject = clientFor({ project: false });
  await assert.rejects(preflightProject(otherProject.client, 3, 12, '2026-10-09', 9,
    { now: new Date('2026-10-06T00:00:00Z') }), error => error.businessCode === 'PROJECT_FORBIDDEN');
  assert.equal(otherProject.calls.length, 2);

  const noShift = clientFor({ shifts: false });
  const missing = await preflightProject(noShift.client, 3, 12, '2026-10-09', 9,
    { now: new Date('2026-10-06T00:00:00Z') });
  assert.ok(missing.blockers.includes('SHIFT_RULE_INCOMPLETE'));
  assert.equal(missing.activationAllowed, false);

  const history = clientFor({ conflicts: { attendance_schedules: 2, attendance_punch_attributions: 1 } });
  const result = await preflightProject(history.client, 3, 12, '2026-10-09', 9,
    { now: new Date('2026-10-06T00:00:00Z') });
  assert.equal(result.conflicts.attendance_schedules, 2);
  assert.equal(result.conflicts.attendance_punch_attributions, 1);
  assert.ok(result.blockers.includes('HISTORICAL_CONFLICT'));
  assert.equal(result.activationAllowed, false);
  assert.ok(history.calls.every(({ sql }) => /^\s*SELECT\b/i.test(sql)));
  assert.ok(history.calls.every(({ params }) => Object.values(params).every(value => value !== undefined)));

  const clean = clientFor();
  const cleanResult = await preflightProject(clean.client, 3, 12, '2026-10-09', 9,
    { now: new Date('2026-10-06T00:00:00Z') });
  assert.equal(cleanResult.activationAllowed, false);
  assert.ok(cleanResult.blockers.includes('ACTIVATION_DISABLED'));
  await assert.rejects(preflightProject(clean.client, 3, 12, '2026-10-06', 9,
    { now: new Date('2026-10-06T00:00:00Z') }), error => error.businessCode === 'ROLLOUT_DATE_NOT_FUTURE');
  await assert.rejects(preflightProject(clean.client, 3, 12, '2026-10-10', 9,
    { now: new Date('2026-10-06T00:00:00Z') }), error => error.businessCode === 'ROLLOUT_NOT_WORKDAY');

  const failed = { execute: async () => { throw new Error('DATABASE_UNAVAILABLE'); } };
  await assert.rejects(preflightProject(failed, 3, 12, '2026-10-09', 9,
    { now: new Date('2026-10-06T00:00:00Z') }), /DATABASE_UNAVAILABLE/);
}

run().then(() => console.log('attendance-rollout-preflight.test.js: passed')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
