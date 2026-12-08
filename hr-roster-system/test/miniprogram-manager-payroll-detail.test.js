// test/miniprogram-manager-payroll-detail.test.js：执行真实页面函数并校验触摸入口、分页与身份隔离。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const mini = process.env.MINIAPP_ROOT || path.join(root, 'wechat-miniprogram/miniprogram');
const manager = { user: { id: 8, companyId: 1, accountType: 'MANAGER', permissions: ['payroll:view'] } };
let session = manager;
let reply = null;
let failure = null;
let pending = null;
const calls = [], navigations = [];
function load(relativePath) {
  let definition;
  const auth = {
    getSession: () => session,
    requireManagerSession: () => session?.user.accountType === 'MANAGER' ? session : null,
    hasPermission: (user, permission) => user.permissions.includes(permission),
    isEmployeeSession: value => value?.user.accountType === 'EMPLOYEE',
    clearSessionAndRedirectToLogin() {}, setPendingDestination() {}
  };
  vm.runInNewContext(fs.readFileSync(path.join(mini, relativePath), 'utf8'), {
    Page: value => { definition = value; }, console,
    wx: { showToast() {}, stopPullDownRefresh() {}, setNavigationBarTitle() {}, navigateTo: options => navigations.push(options.url) },
    require(name) {
      if (name.endsWith('/utils/request')) return async options => {
        calls.push(options); const value=reply, error=failure; if (pending) await pending; if (error) throw error; return value;
      };
      if (name.endsWith('/utils/auth')) return auth;
      if (name.endsWith('/utils/format')) return { money: value => `¥${Number(value || 0).toFixed(2)}` };
      if (name.endsWith('/utils/page-refresh')) return { shouldRefresh: () => true, markLoaded() {}, markDirty() {} };
      if (name.endsWith('/utils/tab-bar')) return { syncTabBar() {} };
      if (name.endsWith('/utils/feedback')) return { navigateWithFeedback: (_method, url) => { navigations.push(url); return true; } };
      throw new Error('未模拟依赖：' + name);
    }
  }, { filename: relativePath });
  return { ...definition, data: JSON.parse(JSON.stringify(definition.data)), setData(value) { Object.assign(this.data, value); } };
}
function response(page = 1) {
  return { batch: { id: 61, salaryMonth: '2026-12', projectName: '测试项目', grossTotal: 100, netTotal: 80, statusName: '已发放' },
    progress: { total: 21, signedCount: 1, pendingViewCount: 10, pendingSignCount: 9, disputeCount: 1 },
    page, pageSize: 20, total: 21, list: [{ id: page === 1 ? 901 : 902, employeeName: '测试员工', phone: '13800000000', phoneMasked: '138****0000',
      grossAmount: 100, netAmount: 80, displayStatus: '待签字', smsStatusName: '发送成功', signedAt: null, items: [
        { label: '基本工资', category: 'income', value: 100 },
        { label: '预支扣回', category: 'deduction', value: 20 },
        { label: '备注', category: 'display', value: '测试文字' },
        { label: '其他扣款', category: 'deduction', value: 0 }
      ] }] };
}
async function main() {
  const list = load('pages/payroll/index.js');
  assert.equal(typeof list.openBatchDetail, 'function', '管理端批次卡片缺少打开工资明细的实际事件');
  list.openBatchDetail({ currentTarget: { dataset: { id: 61 } } });
  assert.equal(navigations.pop(), '/pages/payroll/detail/index?id=61');
  const listMarkup = fs.readFileSync(path.join(mini, 'pages/payroll/index.wxml'), 'utf8');
  assert.match(listMarkup, /class="batch-card"[^>]*bindtap="openBatchDetail"/);
  assert.match(listMarkup, /查看工资明细/);
  for (const action of ['submit', 'review', 'publish']) {
    assert.ok(listMarkup.includes(`catchtap="${action}"`), '操作按钮不得冒泡触发详情跳转：' + action);
    assert.ok(!listMarkup.includes(`bindtap="${action}"`));
  }
  const app = JSON.parse(fs.readFileSync(path.join(mini, 'app.json'), 'utf8'));
  assert.ok(app.pages.includes('pages/payroll/detail/index'));
  reply = response();
  const detail = load('pages/payroll/detail/index.js');
  detail.onLoad({ id: '61' }); await detail.onShow();
  assert.equal(calls.at(-1).url, '/payroll/batches/61/details?page=1&pageSize=20');
  assert.equal(calls.at(-1).method || 'GET', 'GET');
  assert.equal(detail.data.rows[0].netText, '¥80.00');
  assert.equal(detail.data.rows[0].smsStatus, '发送成功');
  assert.equal(detail.data.rows[0].items[1].valueText, '¥20.00');
  assert.equal(detail.data.rows[0].items[2].valueText, '测试文字');
  assert.equal(detail.data.rows[0].items[3].valueText, '¥0.00');
  assert.ok(!JSON.stringify(detail.data).includes('13800000000'), '页面只接收脱敏手机号');
  detail.togglePayslip({ currentTarget: { dataset: { id: 901 } } });assert.equal(detail.data.expandedId, 901);
  detail.togglePayslip({ currentTarget: { dataset: { id: 901 } } });assert.equal(detail.data.expandedId, 0);
  reply = response(2);await detail.nextPage();assert.equal(detail.data.page, 2);assert.equal(detail.data.rows[0].id,902);
  const count=calls.length;await detail.nextPage();assert.equal(calls.length,count,'末页不得越界');
  reply=response(1);await detail.previousPage();assert.equal(detail.data.page,1);
  failure=new Error('工资批次不存在或无项目权限');await detail.onShow();assert.equal(detail.data.rows.length,0);assert.match(detail.data.error,/无项目权限/);
  failure=null;reply=response();await detail.retryLoad();assert.equal(detail.data.rows.length,1);
  let resolve;pending=new Promise(r=>{resolve=r;});const inFlight=detail.onShow();detail.onHide();resolve();await inFlight;pending=null;
  assert.equal(detail.data.rows.length,0,'页面离开后不得回填工资数据');
  for (const denied of [null,{ user:{...manager.user,permissions:[]} },{ user:{...manager.user,accountType:'EMPLOYEE'} }]) {
    session=denied;const before=calls.length;const page=load('pages/payroll/detail/index.js');page.onLoad({id:61});await page.onShow();
    assert.equal(calls.length,before,'未授权身份不得请求管理端工资接口');
    list.openBatchDetail({currentTarget:{dataset:{id:61}}});assert.equal(navigations.length,0);
  }
  for (const changed of [{user:{...manager.user,id:99}}, {user:{...manager.user,permissions:[]}}]) {
    session=manager;reply=response();pending=new Promise(r=>{resolve=r;});
    const loading=detail.onShow();session=changed;resolve();await loading;pending=null;
    assert.equal(detail.data.rows.length,0,'账号切换或撤权后不得回填工资数据');
    assert.equal(detail.data.canView,false);assert.match(detail.data.error,/账号状态已变化/);
  }
  session=manager;const invalid=load('pages/payroll/detail/index.js');invalid.onLoad({id:'invalid'});const before=calls.length;await invalid.onShow();assert.equal(calls.length,before);
  reply=response();reply.list[0].items=[];await detail.onShow();assert.equal(detail.data.rows[0].items.length,0,'无分项记录时不能编造金额项目');
  assert.equal(typeof detail.selectReceiptFilter,'function','签收统计必须能打开对应员工列表');
  const markup=fs.readFileSync(path.join(mini,'pages/payroll/detail/index.wxml'),'utf8');
  for(const filter of ['pending_view','pending_sign','signed','dispute','all']) {
    assert.ok(markup.includes(`data-filter="${filter}"`),'缺少筛选入口 '+filter);
    reply={...response(),total:2,receiptFilter:filter};
    await detail.selectReceiptFilter({currentTarget:{dataset:{filter}}});
    assert.equal(detail.data.receiptFilter,filter);
    assert.equal(detail.data.page,1);assert.equal(detail.data.total,2);
    if(filter!=='all')assert.match(calls.at(-1).url,new RegExp('receiptFilter='+filter));
  }
  reply={...response(),total:42,receiptFilter:'pending_sign'};
  await detail.selectReceiptFilter({currentTarget:{dataset:{filter:'pending_sign'}}});
  reply={...response(2),total:42,receiptFilter:'pending_sign'};await detail.nextPage();
  assert.match(calls.at(-1).url,/page=2.*receiptFilter=pending_sign/,'分页必须保留筛选');
  assert.equal(detail.data.page,2);
  reply={...response(),list:[],total:0,receiptFilter:'dispute'};
  await detail.selectReceiptFilter({currentTarget:{dataset:{filter:'dispute'}}});
  assert.equal(detail.data.rows.length,0);assert.equal(detail.data.total,0);assert.equal(detail.data.page,1);
  assert.equal(detail.data.progress.signedCount,1,'筛选结果不应覆盖批次全量统计');
  const requestsBefore=calls.length;await detail.selectReceiptFilter({currentTarget:{dataset:{filter:'invalid'}}});assert.equal(calls.length,requestsBefore);
  // 快速切换时，慢请求不得覆盖最后一次选中的名单。
  reply={...response(),receiptFilter:'pending_view'};pending=new Promise(r=>{resolve=r;});
  const slow=detail.selectReceiptFilter({currentTarget:{dataset:{filter:'pending_view'}}});
  pending=null;reply={...response(),list:[],total:0,receiptFilter:'dispute'};
  await detail.selectReceiptFilter({currentTarget:{dataset:{filter:'dispute'}}});resolve();await slow;
  assert.equal(detail.data.receiptFilter,'dispute');assert.equal(detail.data.rows.length,0);
  failure=new Error('本地模拟网络失败');await detail.loadData(1);assert.equal(detail.data.rows.length,0);
  failure=null;reply={...response(),receiptFilter:'dispute'};await detail.retryLoad();assert.match(calls.at(-1).url,/receiptFilter=dispute/);
  reply=response();await detail.loadData(1);assert.equal(detail.data.rows.length,0,'旧后端未回显筛选条件时不能展示全量名单');assert.match(detail.data.error,/暂不可用/);
  session={user:{...manager.user,permissions:[]}};await detail.selectReceiptFilter({currentTarget:{dataset:{filter:'signed'}}});assert.equal(detail.data.batch,null);assert.equal(detail.data.rows.length,0);
  console.log('miniprogram-manager-payroll-detail-tests-ok');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
