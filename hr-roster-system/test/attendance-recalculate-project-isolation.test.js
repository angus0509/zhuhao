const assert = require('node:assert/strict');
const service = require('../src/services/attendance.service');

// 文件：test/attendance-recalculate-project-isolation.test.js；同一员工同日跨项目打卡不得混算。
async function run() {
  const schedule = {
    id: 301, projectId: 12, shiftDate: '2026-10-05', scheduleStatus: 'WORK',
    workStartTime: '08:00:00', workEndTime: '17:00:00', standardMinutes: 480
  };
  const client = {
    async execute(sql, params) {
      if (/FROM attendance_punches p/.test(sql)) {
        assert.equal(params.projectId, 12);
        assert.match(sql, /COALESCE\(a\.project_id,p\.project_id\)=:projectId/);
        return [[
          { punchType: 'IN', punchTime: '2026-10-05 08:00:00.000' },
          { punchType: 'OUT', punchTime: '2026-10-05 17:00:00.000' }
        ]];
      }
      if (/INSERT INTO attendance_daily_results/.test(sql)) return [{ affectedRows: 1 }];
      throw new Error(`unexpected SQL: ${sql}`);
    }
  };
  const result = await service.recalculateDaily(client, 3, 101, '2026-10-05', schedule);
  assert.equal(result.workedMinutes, 540);
}

run().then(() => console.log('attendance-recalculate-project-isolation-tests-ok')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
