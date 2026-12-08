// 文件：test/attendance-rollout-command.test.js；共锁验收前，激活和撤销均不能触库。
const assert = require('node:assert/strict');
const rollout = require('../src/services/attendance-rollout.service');

async function run() {
  const database = { execute: async () => { throw new Error('DATABASE_MUST_NOT_BE_TOUCHED'); } };
  for (const action of ['activateProject', 'cancelProject']) {
    assert.equal(typeof rollout[action], 'function');
    await assert.rejects(async () => rollout[action](database, 3, 12, '2026-10-09', 9),
      error => error.businessCode === 'ROLLOUT_ACTIVATION_DISABLED');
  }
}

run().then(() => console.log('attendance-rollout-command.test.js: passed')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
