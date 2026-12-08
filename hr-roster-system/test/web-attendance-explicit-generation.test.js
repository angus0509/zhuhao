const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createRequestGate } = require('../public/js/core/request-gate');
const { withSubmitLock } = require('../public/js/core/form-submit');

// 文件：test/web-attendance-explicit-generation.test.js；旧生成按钮移除后，实际视图读取仍不得写入。
const html = fs.readFileSync('public/index.html', 'utf8');
assert.doesNotMatch(html, /id="attendanceGenerate"/);
function element(value = '') {
  return {
    value, disabled: false, textContent: '', innerHTML: '', dataset: {}, style: {},
    classList: { contains: () => false, toggle: () => {}, add: () => {}, remove: () => {} },
    addEventListener(name, handler) { this.handlers ||= {}; this.handlers[name] = handler; },
    querySelectorAll: () => []
  };
}
const nodes = new Map();
for (const id of ['attendanceDate', 'attendanceMonth', 'attendanceDailyBody', 'attendanceMonthlyBody',
  'attendanceDailySummary', 'attendanceMonthlySummary', 'attendanceWorkspaceStatus',
  'attendanceExceptionBody', 'attendanceExceptionSummary', 'attendanceClosureStatus',
  'attendanceConfirmDay', 'attendanceReopenDay', 'attendanceDailySettlementLink',
  'attendanceProjectContext']) nodes.set(id, element());
nodes.get('attendanceDate').value = '2026-10-03';
nodes.get('attendanceMonth').value = '2026-10';
const calls = [];
const context = vm.createContext({
  state: { user: { permissions: ['attendance:view'] } }, createRequestGate, withSubmitLock,
  $: selector => nodes.get(selector.slice(1)) || null, $$: () => [],
  api: async (path, options) => { calls.push({ path, options }); return { list: [], summary: {} }; },
  confirmDialog: async () => false, toast: () => {}, escapeHtml: value => String(value), window: {}
});
vm.runInContext(fs.readFileSync('public/js/views/attendance.js', 'utf8'), context);
const run = expression => vm.runInContext(expression, context);
run('renderAttendanceProjectOptions = () => {}; loadAttendanceProjectSettings = async () => {}; loadAttendanceCalendar = async () => {}; loadAttendanceCustomerGeofences = async () => {}; loadAttendanceCorrections = async () => {}');

(async () => {
  run("attendanceState.projects = [{projectId:12, projectName:'北区项目', customerId:3, customerName:'甲客户'}]; attendanceState.projectId = 12");
  run('bindAttendanceEvents()');
  await run("loadAttendanceDaily(12, '2026-10-03')");
  await run("loadAttendanceMonthly(12, '2026-10')");
  assert.ok(calls.some(call => call.path.startsWith('/api/attendance/daily?')));
  assert.ok(calls.some(call => call.path.startsWith('/api/attendance/monthly?')));
  assert.equal(calls.some(call => call.options?.method === 'POST'), false);
  assert.equal(calls.some(call => call.path.includes('/generate')), false);
  console.log('web-attendance-explicit-generation-tests-ok');
})().catch(error => { console.error(error); process.exitCode = 1; });
