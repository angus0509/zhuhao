// test/web-mobile-employee-text.test.js：员工资料和错误文本按纯文本显示，不能变成页面标签。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..');
const app=fs.readFileSync(path.join(root,'public/app.js'),'utf8');
const utils=fs.readFileSync(path.join(root,'public/js/core/utils.js'),'utf8');
function extract(source,name){let start=source.indexOf('function '+name+'(');if(source.slice(start-6,start)==='async ')start-=6;return source.slice(start,source.indexOf('\n}',start)+2);}
async function main(){
 const node={innerHTML:''};
 const context={$:()=>node,state:{user:{permissions:['employee:update']}},isSessionSupersededError:()=>false,apiAllPages:async()=>{throw Error('<b>接口测试错误</b>');}};
 vm.createContext(context);vm.runInContext(extract(utils,'escapeHtml')+'\n'+extract(app,'renderMobileEmpCards')+'\n'+extract(app,'loadMobileEmployees'),context);
 context.renderMobileEmpCards([{id:99,employeeStatus:2,name:'<b>测试</b>',phone:'<b>电话</b>',customerName:'<b>客户</b>',positionName:'<b>岗位</b>',feeMode:'<b>计费</b>',hireDate:'<b>日期</b>'}]);
 assert.ok(!node.innerHTML.includes('<b>'),'员工字段不能注入 HTML 标签');
 assert.ok(node.innerHTML.includes('&lt;b&gt;测试&lt;/b&gt;'));
 assert.ok(node.innerHTML.includes('data-mobile-edit-employee="99"'),'保留编辑入口');
 await context.loadMobileEmployees();assert.ok(!node.innerHTML.includes('<b>'),'错误消息也应按纯文本显示');
 console.log('web-mobile-employee-text-tests-ok');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
