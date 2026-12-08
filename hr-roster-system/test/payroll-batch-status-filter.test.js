// test/payroll-batch-status-filter.test.js：批次状态在服务端筛选，分页不改变全量统计及项目范围。
const assert=require('node:assert/strict');
process.env.NODE_ENV='test';process.env.JWT_SECRET=process.env.JWT_SECRET||'test-jwt-secret-at-least-32-characters';
const db=require('../src/db'),service=require('../src/services/operations.service');
const user={id:9,companyId:1,dataScope:5,scopeDeptIds:[],permissions:['payroll:view']};
const original={first:db.first,query:db.query};let queries=[],deny=false;
const progress={total:80,pendingViewCount:24,pendingSignCount:26,signedCount:28,disputeCount:2,unboundCount:3};
db.first=async(sql,params)=>{queries.push({sql,params});return /COUNT\(d.id\)/.test(sql)?progress:deny?null:{id:61,batchStatus:5};};
db.query=async(sql,params)=>{queries.push({sql,params});return [{id:901,employeeId:88,employeeName:'本地测试员工',receiptStatus:1}];};
(async()=>{
 try{
  for(const [receiptFilter,expected] of [['all',80],['pending_view',24],['pending_sign',26],['signed',28],['dispute',2]]){
   queries=[];const data=await service.getPayrollBatchDetail(1,61,{page:2,pageSize:20,receiptFilter},user);
   assert.equal(data.total,expected,'返回当前筛选的总数');assert.equal(data.receiptFilter,receiptFilter);
   assert.equal(data.progress.total,80,'顶部统计仍属于整个批次');assert.equal(data.progress.signedRate,35);
   const row=queries.at(-1);assert.equal(row.params.receiptFilter,receiptFilter);assert.equal(row.params.pageSize,20);assert.equal(row.params.offset,20);
   assert.match(row.sql,/LIMIT :pageSize OFFSET :offset/);assert.match(row.sql,/sys_user_project/);
   assert.match(row.sql,/:receiptFilter\s*=\s*'pending_view'[\s\S]*NOT EXISTS/);
   assert.match(row.sql,/:receiptFilter\s*=\s*'pending_sign'[\s\S]*EXISTS/);
   assert.match(row.sql,/:receiptFilter\s*=\s*'dispute'[\s\S]*salary_dispute[\s\S]*handle_status IN \(0,1\)/);
   assert.match(row.sql,/view_log.company_id=d.company_id/);assert.match(row.sql,/open_dispute.employee_id=d.employee_id/);
   assert.ok(queries.every(q=>q.params.companyId===1&&q.params.batchId===61));
  }
  const all=await service.getPayrollBatchDetail(1,61,{},user);assert.equal(all.total,80,'旧客户端默认全量');
  for(const invalid of ['invalid',"' OR 1=1 --",['pending_view'],{}]){
   queries=[];await assert.rejects(service.getPayrollBatchDetail(1,61,{receiptFilter:invalid},user),/筛选/);assert.equal(queries.length,0,'非法筛选应在访问数据库前拒绝');
  }
  deny=true;queries=[];await assert.rejects(service.getPayrollBatchDetail(1,61,{receiptFilter:'dispute'},user),/无项目权限/);assert.equal(queries.length,1,'无权限不得读取员工明细');
  console.log('payroll-batch-status-filter-tests-ok');
 }finally{Object.assign(db,original);}
})().catch(e=>{console.error(e);process.exitCode=1;});
