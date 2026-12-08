const assert = require('node:assert/strict');
const fs = require('node:fs');

// 文件：test/web-attendance-punch-first.test.js；网页不得继续触发批量生成。
const html = fs.readFileSync('public/index.html', 'utf8');
const source = fs.readFileSync('public/js/views/attendance.js', 'utf8');
assert.doesNotMatch(html, /id="attendanceGenerate"/);
assert.doesNotMatch(source, /\/attendance\/projects\/\$\{projectId\}\/generate/);
assert.match(source, /打卡 0 人、计薪 0 人/);

console.log('web-attendance-punch-first-tests-ok');
