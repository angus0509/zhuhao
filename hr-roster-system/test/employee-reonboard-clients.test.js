// test/employee-reonboard-clients.test.js：运行真实客户端函数，验证确认、取消与异步身份变更。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const web = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
const miniPath = process.env.MINIAPP_ADD_PATH || path.join(root, 'wechat-miniprogram/miniprogram/pages/employees/add/index.js');
const duplicate = { passed: false, canReonboard: true, canOpen: false, employeeId: null, employeeStatus: 3 };
let response = { allowOnboarding: false, checks: { blacklist: { passed: true }, duplicate } };
let confirm = true;
let promptCount = 0;
let navigateCount = 0;
let onRequest = () => {};
const form = { id: 'mobileEmployeeForm', dataset: {}, elements: { name: { value: '测试员工' }, idCardNo: { value: '000000200001010000' } } };
const payload = () => ({ name: form.elements.name.value, idCardNo: form.elements.idCardNo.value, employeeStatus: 1 });
const context = vm.createContext({
  api: async () => { onRequest(); return response; },
  confirmDialog: async () => { promptCount++; return confirm; },
  toast: () => {}, state: {}, $: () => { throw new Error('不得打开旧档案'); },
  talentCheckKey: body => `${body.name}::${body.idCardNo}`
});
for (const [start, end] of [['async function checkWebTalentCandidates(', 'async function reactivateExistingEmployee('], ['async function openExistingEmployeeRecord(', '/* ==================== 空状态']]) {
  vm.runInContext(web.slice(web.indexOf(start), web.indexOf(end)), context);
}
let page;
vm.runInNewContext(fs.readFileSync(miniPath, 'utf8'), {
  Page: value => { page = value; },
  require: name => name.endsWith('/request') ? async () => { onRequest(); return response; } : {},
  wx: { showModal: options => { promptCount++; options.success({ confirm }); }, showToast: () => {}, redirectTo: () => { navigateCount++; } }
});
page.setData = changes => {
  for (const [key, value] of Object.entries(changes)) {
    if (key.startsWith('form.')) page.data.form[key.slice(5)] = value;
    else page.data[key] = value;
  }
};
async function main() {
  page.data.form = { ...payload() };
  const body = payload();
  assert.equal(await context.checkWebTalentCandidates(form, body), true);
  assert.equal(body.reonboardConfirmed, true);
  assert.equal(promptCount, 1);
  const miniBody = payload();
  assert.equal(await page.checkTalentCandidates(miniBody), true);
  assert.equal(miniBody.reonboardConfirmed, true);
  assert.equal(navigateCount, 0);
  confirm = false;
  const canceled = payload();
  assert.equal(await context.checkWebTalentCandidates(form, canceled), false);
  assert.ok(!canceled.reonboardConfirmed);
  assert.equal(await page.checkTalentCandidates(payload()), false);
  confirm = true;
  await assert.rejects(context.checkWebTalentCandidates(form, { ...payload(), employeeStatus: 6 }), /待到岗|入职/);
  await assert.rejects(page.checkTalentCandidates({ ...payload(), employeeStatus: 6 }), /待到岗|入职/);
  const beforeAuto = promptCount;
  await context.openExistingEmployeeRecord(duplicate, { mobile: true });
  await page.showExistingEmployee(duplicate);
  assert.equal(promptCount, beforeAuto, '输入时只提示，保存时再确认');
  assert.equal(navigateCount, 0);
  response = { ...response, checks: { ...response.checks, blacklist: { passed: false, reason: '测试' } } };
  await assert.rejects(context.checkWebTalentCandidates(form, payload()), /黑名单/);
  await assert.rejects(page.checkTalentCandidates(payload()), /黑名单/);
  response = { allowOnboarding: false, checks: { duplicate: { ...duplicate, canReonboard: false, employeeStatus: 2 } } };
  await assert.rejects(context.checkWebTalentCandidates(form, payload()), /转岗|管理员/);
  assert.equal(await page.checkTalentCandidates(payload()), false);
  response = { allowOnboarding: false, checks: { duplicate } };
  const stale = payload();
  onRequest = () => { form.elements.idCardNo.value = '000000200001010001'; };
  assert.equal(await context.checkWebTalentCandidates(form, stale), false);
  assert.ok(!stale.reonboardConfirmed);
  onRequest = () => { page.data.form.idCardNo = '000000200001010001'; };
  const staleMini = { ...page.data.form, employeeStatus: 1 };
  assert.equal(await page.checkTalentCandidates(staleMini), false);
  assert.ok(!staleMini.reonboardConfirmed);
  console.log('employee reonboard client tests passed');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
