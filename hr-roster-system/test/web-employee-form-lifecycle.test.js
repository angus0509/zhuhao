// test/web-employee-form-lifecycle.test.js：已有员工状态必须覆盖表单默认的面试状态。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8');
function extract(name) {
  let start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  if (source.slice(start - 6, start) === 'async ') start -= 6;
  return source.slice(start, source.indexOf('\n}', start) + 2);
}
const element = () => ({ value: '', classList: { toggle() {}, add() {} }, showModal() {}, querySelector() { return null; } });
function createForm(id) {
  const fields = Object.fromEntries(['name','customerId','projectId','positionId','employeeStatus'].map(key => [key,element()]));
  const statuses = id === 'employeeForm' ? ['1','2','6'] : ['1','6'];
  let selected = '6';
  Object.defineProperty(fields.employeeStatus, 'value', { get: () => selected, set(value) { selected = statuses.includes(String(value)) ? String(value) : ''; } });
  Object.defineProperty(fields.projectId, 'innerHTML', { set() { this.value = ''; } });
  return { id, dataset: {}, elements: fields, reset() { Object.values(fields).forEach(f => { f.value = ''; }); fields.employeeStatus.value = '6'; }, querySelector() { return null; } };
}
async function main() {
  for (const status of [1,2,3,5,6]) {
    for (const id of ['employeeForm','mobileEmployeeForm']) {
      const form = createForm(id), nodes = { ['#'+id]: form };
      const context = {
        state: { user: { id:9,dataScope:5 }, bootstrap: { customers:[],positions:[],projects:[{id:33,customerId:7,status:2}] } },
        $: selector => nodes[selector] || (nodes[selector] = element()),
        ensureRecruitmentChannelOptions:async()=>{},setEmployeeFormReadOnly(){},configureSensitiveEmployeeFields(){},canViewSensitiveEmployee:()=>false,
        syncEmployeeEntryPresentation(){},applyEmployeeFormDefaults(){},optionHtml:()=>'',
        api:async()=>({basicInfo:{id:99,name:'本地测试员工',customerId:7,projectId:33,employeeStatus:status}})
      };
      vm.createContext(context);
      vm.runInContext(['updateEmployeeProjectOptions','syncEmployeeFormRequirements','openEmployeeModal','openMobileEmployeeModal'].map(extract).join('\n'),context);
      await (id === 'employeeForm' ? context.openEmployeeModal(99) : context.openMobileEmployeeModal(99));
      assert.equal(form.elements.projectId.required,true,`${id} 状态 ${status} 不得沿用默认面试规则`);
      assert.equal(form.elements.projectId.value,'33','已有项目必须保留');
      if (status === 6) {
        form.elements.customerId.value = '';
        context.syncEmployeeFormRequirements(form);
        assert.equal(form.elements.projectId.required,false,'未分配客户的面试线索允许暂不关联项目');
        form.elements.customerId.value = '7';
        context.syncEmployeeFormRequirements(form);
        assert.equal(form.elements.projectId.required,true,'面试线索选择客户后必须选择授权项目');
      }
      context.syncEmployeeFormRequirements(form);
      assert.equal(form.elements.customerId.required,status!==6,'再次刷新规则必须保留已有员工状态');
    }
  }
  console.log('web-employee-form-lifecycle-tests-ok');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
