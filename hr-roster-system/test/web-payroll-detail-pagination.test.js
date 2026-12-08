// test/web-payroll-detail-pagination.test.js：整批筛选后分页，覆盖第 101 人之后和异步批次切换。
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.join(__dirname,'..'),source=fs.readFileSync(path.join(root,'public/app.js'),'utf8');
function extract(text,name){let i=text.indexOf('function '+name+'(');assert.ok(i>=0,name);if(text.slice(i-6,i)==='async ')i-=6;return text.slice(i,text.indexOf('\n}',i)+2);}
const rows=Array.from({length:205},(_,i)=>({id:i+1,employeeName:i===204?'末页目标员工':`测试员工${i+1}`,displayStatus:i<100?'已签收':i<204?'待签字':'有异议',items:[]}));
function fixture(){
 const nodes={},requests=[];const node=()=>({value:'',innerHTML:'',textContent:'',open:false,showModal(){this.open=true;}});
 const context={state:{},URLSearchParams,PayrollWorkbench:require('../public/js/core/payroll-workbench'),$:s=>nodes[s]||(nodes[s]=node()),
  setPanelLoading(){},setPanelLoaded(){},renderPayrollSmsSummary(){},money:v=>String(v||0),badge:v=>v||'',payrollDetailTone:()=>'',emptyRow:(_n,t)=>t,escapeHtml:v=>String(v??''),toast(){},isSessionSupersededError:()=>false,
  api:async url=>{requests.push(url);if(url.includes('sms-summary'))return{};const q=new URL(url,'http://local');const page=Number(q.searchParams.get('page')||1),size=Number(q.searchParams.get('pageSize')||100);return {batch:{id:Number(q.pathname.split('/')[4])},progress:{},total:rows.length,page,pageSize:size,list:rows.slice((page-1)*size,page*size)};}
 };
 vm.createContext(context);
 const labels=source.slice(source.indexOf('const payrollDetailStatusLabels ='),source.indexOf('\n};',source.indexOf('const payrollDetailStatusLabels ='))+3);
 vm.runInContext(labels+'\n'+['renderPayrollBatchStatusTabs','renderPayrollBatchEmployeeRows','openPayrollBatchDetail'].map(n=>extract(source,n)).join('\n')+'\n'+extract(fs.readFileSync(path.join(root,'public/js/core/api.js'),'utf8'),'apiAllPages'),context);
 return {context,nodes,requests};
}
async function main(){
 const {context:c,nodes:n,requests}=fixture();
 await c.openPayrollBatchDetail(7);
 assert.equal(c.state.payrollBatchDetail.list.length,205,'批次筛选不能只覆盖第一页 100 人');
 assert.match(n['#payrollBatchProgress'].innerHTML,/<strong>205<\/strong>/);
 assert.equal((n['#payrollBatchEmployeeBody'].innerHTML.match(/<tr>/g)||[]).length,100);
 c.state.payrollDetailFilter='viewed_unsigned';c.renderPayrollBatchEmployeeRows();
 assert.match(n['#payrollBatchEmployeeBody'].innerHTML,/测试员工101/);
 assert.match(n['#payrollBatchDetailPager'].innerHTML,/第 1 \/ 2 页/);
 const requestCount=requests.length;c.renderPayrollBatchEmployeeRows(2);
 assert.equal((n['#payrollBatchEmployeeBody'].innerHTML.match(/<tr>/g)||[]).length,4);
 assert.equal(requests.length,requestCount,'已加载批次翻页无需重新请求');
 c.state.payrollDetailFilter='all';c.state.payrollDetailKeyword='末页目标员工';c.renderPayrollBatchEmployeeRows();
 assert.match(n['#payrollBatchEmployeeBody'].innerHTML,/末页目标员工/);
 assert.match(n['#payrollBatchDetailPager'].innerHTML,/共 1 名员工/);
 c.state.payrollDetailKeyword='不存在';c.renderPayrollBatchEmployeeRows();assert.match(n['#payrollBatchDetailPager'].innerHTML,/共 0 名员工/);
 const failed=fixture();await failed.context.openPayrollBatchDetail(7);
 failed.context.api=async()=>{throw new Error('本地模拟加载失败');};
 await assert.rejects(failed.context.openPayrollBatchDetail(8),/加载失败/);
 assert.equal(failed.context.state.payrollBatchDetail,null,'失败后不能继续操作上一个批次');
 assert.equal(failed.nodes['#payrollBatchDetailPager'].innerHTML,'','失败后不保留旧分页');
 const race=fixture(),pending={};race.context.api=url=>new Promise((resolve,reject)=>{pending[url]={resolve,reject};});
 const first=race.context.openPayrollBatchDetail(1),second=race.context.openPayrollBatchDetail(2);
 function settle(id){for(const [url,p] of Object.entries(pending)){if(url.includes('/'+id+'/'))p.resolve(url.includes('sms-summary')?{}:{batch:{id},progress:{},total:0,page:1,pageSize:100,list:[]});}}
 settle(2);await second;settle(1);await first;
 assert.equal(race.context.state.payrollBatchDetail.batch.id,2,'迟到的旧请求不能覆盖刚打开的批次');
 console.log('web-payroll-detail-pagination-tests-ok');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
