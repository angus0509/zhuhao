const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createRequestGate } = require('../public/js/core/request-gate');
const { withSubmitLock } = require('../public/js/core/form-submit');

// 文件：test/web-attendance-punch-review.test.js；待核实打卡必须可见、可由审核人提交核实。
function element(value = '') {
  return {
    value, disabled: false, textContent: '', innerHTML: '', dataset: {}, style: {},
    classList: { toggle: () => {}, contains: () => false, add: () => {}, remove: () => {} },
    addEventListener(name, handler) { this.handlers ||= {}; this.handlers[name] = handler; },
    querySelectorAll: () => []
  };
}
const nodes = new Map();
for (const id of ['attendanceDate', 'attendanceExceptionBody', 'attendanceExceptionSummary',
  'attendanceNoPunchList', 'attendanceClosureStatus', 'attendanceConfirmDay',
  'attendanceReopenDay', 'attendanceDailySettlementLink', 'attendanceExceptionStatusFilter',
  'attendanceEmployeeKeyword', 'attendanceDailyBody', 'attendanceDailySummary',
  'attendanceCorrectionBody']) nodes.set(id, element());
nodes.get('attendanceDate').value = '2026-10-05';
nodes.get('attendanceExceptionStatusFilter').value = 'PENDING';
const calls = [];
const notices = [];
const prompts = ['2026-10-04', 'NIGHT', '核对跨日夜班'];
const context = vm.createContext({
  state: { user: { permissions: ['attendance:view', 'attendance:review'] } },
  createRequestGate, withSubmitLock, $: selector => nodes.get(selector.slice(1)) || null,
  $$: () => [], escapeHtml: value => String(value), toast: (message, type) => notices.push({ message, type }),
  window: { prompt: () => prompts.shift() },
  api: async (path, options) => {
    calls.push({ path, options });
    if (path.startsWith('/api/attendance/workbench?')) return {
      closure: { status: 'OPEN' },
      summary: { punched: 1, complete: 0, noPunch: 1, pendingReview: 1 },
      noPunchList: [{ employeeId: 102, name: '员工乙' }],
      list: [{ punchId: 501, employeeId: 101, name: '员工甲',
        resultStatus: 'PENDING_ATTRIBUTION', pendingReason: '班次待核实',
        firstInAt: null, lastOutAt: '2026-10-05 06:05:00' }]
    };
    return { list: [], summary: {} };
  }
});
vm.runInContext(fs.readFileSync('public/js/views/attendance.js', 'utf8'), context);
const run = expression => vm.runInContext(expression, context);

(async () => {
  run('attendanceState.projectId = 12');
  await run("loadAttendanceWorkbench(12, '2026-10-05')");
  assert.match(nodes.get('attendanceExceptionBody').innerHTML, /data-review-punch-attribution="501"/);
  assert.match(nodes.get('attendanceNoPunchList').textContent, /员工乙/);
  const button = element();
  button.dataset.reviewPunchAttribution = '501';
  await run('reviewAttendancePunchAttribution')(501, button);
  const review = calls.find(item => item.path === '/api/attendance/punch-attributions/501/review');
  assert.equal(review.options.method, 'PUT');
  assert.equal(review.options.body.workDate, '2026-10-04');
  assert.equal(review.options.body.shiftType, 'NIGHT');
  assert.equal(review.options.body.reason, '核对跨日夜班');
  assert.ok(review.options.body.clientRequestId);
  assert.ok(notices.some(item => item.message === '打卡归属已核实'));
  assert.equal(notices.some(item => item.type === 'error'), false);
  console.log('web-attendance-punch-review-tests-ok');
})().catch(error => { console.error(error); process.exitCode = 1; });
