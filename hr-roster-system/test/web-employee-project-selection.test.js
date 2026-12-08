// test/web-employee-project-selection.test.js：执行真实项目选项和表单规则逻辑，防止重开后丢失项目。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
function extract(name) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0);
  return source.slice(start, source.indexOf('\n}', start) + 2);
}
const state = { user: { dataScope: 5 }, bootstrap: { projects: [
  { id: 33, customerId: 7, projectName: '小时工', status: 2 },
  { id: 34, customerId: 7, projectName: '正式工', status: 2 },
  { id: 35, customerId: 8, projectName: '其他客户小时工', status: 2 },
  { id: 36, customerId: 7, projectName: '已停用项目', status: 3 }
] } };
const context = { state, syncEmployeeEntryPresentation() {}, optionHtml: items => items.map(p => `<option value="${p.id}">${p.projectName}</option>`).join('') };
vm.createContext(context);
vm.runInContext(extract('updateEmployeeProjectOptions') + '\n' + extract('syncEmployeeFormRequirements'), context);
function formFor(id) {
  const project = { value: '', required: false, options: '' };
  // 原生 select 在替换全部选项后会回到首项，用该行为复现回填后被清空。
  Object.defineProperty(project, 'innerHTML', { set(html) { this.options = html; this.value = ''; } });
  return { id, dataset: { editing: '1', employeeStatus: '2' }, elements: {
    customerId: { value: '7' }, projectId: project, employeeStatus: { value: '2' }
  } };
}
for (const id of ['employeeForm', 'mobileEmployeeForm']) {
  const form = formFor(id);
  for (const savedProject of [33, 34]) {
    context.updateEmployeeProjectOptions(form, savedProject);
    context.syncEmployeeFormRequirements(form, 2);
    assert.equal(form.elements.projectId.value, String(savedProject), `${id} 重开并刷新表单规则后必须保留保存项目`);
    context.syncEmployeeFormRequirements(form, 1);
    assert.equal(form.elements.projectId.value, String(savedProject), '切换录入状态不应丢失项目');
  }
  form.elements.customerId.value = '8';
  context.updateEmployeeProjectOptions(form);
  assert.equal(form.elements.projectId.value, '', '切换客户必须清空原客户项目');
  assert.ok(!form.elements.projectId.options.includes('value="33"'));
  form.elements.customerId.value = '7';
  context.updateEmployeeProjectOptions(form, 36);
  context.syncEmployeeFormRequirements(form, 2);
  assert.equal(form.elements.projectId.value, '', '不得恢复停用项目');
  context.updateEmployeeProjectOptions(form, 999);
  context.syncEmployeeFormRequirements(form, 2);
  assert.equal(form.elements.projectId.value, '', '不得恢复不在授权选项中的项目');
  assert.equal(form.elements.projectId.required, true);
}
console.log('web-employee-project-selection-tests-ok');
