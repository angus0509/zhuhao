const assert = require('node:assert/strict');
const {
  lockDayRevision, bumpDayRevisions, assertClosureInputRevision
} = require('../src/services/attendance-day-revision.service');

// 文件：test/attendance-day-revision.test.js；同秒新增打卡也必须改变输入版本。
const rows = new Map();
const updates = [];
const client = {
  async execute(sql, params) {
    assert.equal(params.companyId, 3);
    assert.equal(params.projectId, 12);
    assert.match(params.workDate, /^2026-10-0[45]$/);
    const key = `${params.companyId}:${params.projectId}:${params.workDate}`;
    if (/INSERT IGNORE INTO attendance_day_revisions/.test(sql)) {
      if (!rows.has(key)) rows.set(key, 0);
      return [{ affectedRows: 1 }];
    }
    if (/SELECT revision/.test(sql)) {
      assert.match(sql, /FOR UPDATE/);
      return [[{ revision: rows.get(key) }]];
    }
    if (/UPDATE attendance_day_revisions/.test(sql)) {
      rows.set(key, rows.get(key) + 1);
      updates.push(params.workDate);
      return [{ affectedRows: 1 }];
    }
    throw new Error(`unexpected SQL: ${sql}`);
  }
};

async function run() {
  assert.equal(await lockDayRevision(client, {
    companyId: 3, projectId: 12, workDate: '2026-10-04'
  }), 0);
  const versions = await bumpDayRevisions(client, {
    companyId: 3, projectId: 12,
    workDates: ['2026-10-05', '2026-10-04', '2026-10-04']
  });
  assert.deepEqual(updates, ['2026-10-04', '2026-10-05']);
  assert.equal(versions.get('2026-10-04'), 1);
  assert.equal(versions.get('2026-10-05'), 1);
  await assertClosureInputRevision(client, {
    companyId: 3, projectId: 12, workDate: '2026-10-04', inputRevision: 1
  });
  await assert.rejects(assertClosureInputRevision(client, {
    companyId: 3, projectId: 12, workDate: '2026-10-04', inputRevision: 0
  }), error => error.statusCode === 409 && error.businessCode === 'ATTENDANCE_CHANGED_AFTER_CLOSURE');
}

run().then(() => console.log('attendance-day-revision-tests-ok')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
