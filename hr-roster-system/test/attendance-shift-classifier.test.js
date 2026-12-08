const assert = require('node:assert/strict');
const { classifyFirstIn } = require('../src/services/attendance-shift-classifier.service');

// 文件：test/attendance-shift-classifier.test.js；班次只能由唯一时间候选决定。
const rules = [
  { shiftType: 'DAY', workStartTime: '08:00:00', projectShiftRuleId: 21 },
  { shiftType: 'NIGHT', workStartTime: '20:00:00', projectShiftRuleId: 22 }
];

assert.deepEqual(classifyFirstIn({ punchedAt: '2026-10-04T07:55:00+08:00', rules }), {
  status: 'RESOLVED', workDate: '2026-10-04', shiftType: 'DAY', ruleId: 21
});
assert.deepEqual(classifyFirstIn({ punchedAt: '2026-10-04T20:05:00+08:00', rules }), {
  status: 'RESOLVED', workDate: '2026-10-04', shiftType: 'NIGHT', ruleId: 22
});
assert.deepEqual(classifyFirstIn({ punchedAt: '2026-10-05T00:30:00+08:00', rules }), {
  status: 'RESOLVED', workDate: '2026-10-04', shiftType: 'NIGHT', ruleId: 22
});
assert.deepEqual(classifyFirstIn({ punchedAt: '2026-10-04T01:59:00+08:00', rules }), {
  status: 'RESOLVED', workDate: '2026-10-03', shiftType: 'NIGHT', ruleId: 22
});
assert.equal(classifyFirstIn({ punchedAt: '2026-10-04T03:00:00+08:00', rules }).status, 'PENDING');
assert.equal(classifyFirstIn({ punchedAt: '2026-10-04T09:00:00+08:00', rules: [
  rules[0], { shiftType: 'NIGHT', workStartTime: '10:00:00', projectShiftRuleId: 22 }
] }).reason, '班次候选冲突');
assert.equal(classifyFirstIn({ punchedAt: '2026-10-04T09:00:00+08:00', rules: [] }).reason,
  '无法按班次时间识别');
assert.equal(classifyFirstIn({ punchedAt: '2026-10-04T01:59:00Z', rules }).status, 'RESOLVED');
assert.deepEqual(classifyFirstIn({ punchedAt: '2026-10-05T00:30:00+08:00', rules: [
  { shiftType: 'NIGHT', workStartTime: '20:00:00', projectShiftRuleId: 22, effectiveWorkDate: '2026-10-04' },
  { shiftType: 'NIGHT', workStartTime: '19:00:00', projectShiftRuleId: 23, effectiveWorkDate: '2026-10-05' }
] }), { status: 'RESOLVED', workDate: '2026-10-04', shiftType: 'NIGHT', ruleId: 22 });

console.log('attendance-shift-classifier-tests-ok');
