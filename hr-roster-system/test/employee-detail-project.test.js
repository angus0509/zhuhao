// test/employee-detail-project.test.js：详情项目名称须来自同企业任职项目，不能只返回项目 ID。
const assert=require('node:assert/strict');
const db=require('../src/db');
const service=require('../src/services/employee.service');
const original={first:db.first,query:db.query};
async function main(){
 let employeeSql='';
 db.query=async()=>[];
 db.first=async(sql,params)=>{
  if(!sql.includes('FROM hr_employee e'))return null;
  employeeSql=sql;assert.equal(params.companyId,7);assert.equal(params.employeeId,99);
  return {id:99,name:'本地测试员工',employee_status:1,project_id:33,customer_id:7,
   project_name:sql.includes('lp.project_name')?'测试客户小时工':undefined};
 };
 const detail=await service.getEmployeeDetail(7,99);
 assert.equal(detail.basicInfo.projectId,33);
 assert.equal(detail.basicInfo.projectName,'测试客户小时工');
 assert.match(employeeSql,/LEFT JOIN labor_project lp ON lp.id\s*=\s*j.project_id AND lp.company_id\s*=\s*e.company_id/,'项目关联必须隔离企业');
 console.log('employee-detail-project-tests-ok');
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>Object.assign(db,original));
