// 文件：test/attendance-rollout-release.test.js；发布包验收须拒绝缺少切换迁移的归档。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'attendance-rollout-release-'));
try {
  const archive = path.join(tempDir, 'missing-rollout-migration.tar.gz');
  fs.writeFileSync(path.join(tempDir, 'package.json'), '{}\n');
  const packed = spawnSync('tar', ['czf', archive, '-C', tempDir, 'package.json'], { encoding: 'utf8' });
  assert.equal(packed.status, 0, packed.stderr);
  const result = spawnSync('bash', ['scripts/verify-release-package.sh', archive], {
    cwd: path.resolve(__dirname, '..'), encoding: 'utf8', timeout: 30000
  });
  assert.notEqual(result.status, 0, '不完整的发布包必须被拒绝');
  assert.match(result.stderr, /缺少.*sql\/migrate-attendance-project-rollout-20261005\.mysql\.sql/);
} finally {
  fs.rmSync(tempDir, { recursive: true, force: true });
}

console.log('attendance-rollout-release.test.js: passed');
