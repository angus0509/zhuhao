// test/web-project-options-refresh.test.js：实际客户新增/保存事件必须刷新员工可选项目。
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../public/app.js'),'utf8');
const start=source.indexOf("  $('#clientForm').addEventListener('submit'");
const end=source.indexOf("  $('#projectOnsiteForm').addEventListener",start);
assert.ok(start>=0&&end>start);
async function main(){
 for(const id of ['#clientForm','#clientManageForm']){
  const handlers={},calls=[];
  const fields=Object.fromEntries(['customerName','contactName','contactPhone','settlementCycle','address'].map(k=>[k,{value:'本地测试'}]));
  const nodes={};
  const context={
   $:key=>nodes[key]||(nodes[key]={...fields,value:'7',addEventListener(_type,fn){handlers[key]=fn;},close(){}}),
   submitSimpleForm:async(_f,_path,_message,_modal,reload)=>{calls.push('saved');await reload();},
   api:async()=>{calls.push('saved');return{};},collectCustomerProjects:()=>[],toast(){},
   loadProjects:async()=>{calls.push('projects');},loadOffice:async()=>{calls.push('office');},
   clearCache(){calls.push('clear-cache');},loadBootstrap:async()=>{calls.push('bootstrap');}
  };
  vm.createContext(context);
  const helper=source.indexOf('async function refreshProjectWorkspace(');
  if(helper>=0)vm.runInContext(source.slice(helper,source.indexOf('\n}',helper)+2),context);
  vm.runInContext(source.slice(start,end),context);
  handlers[id]({preventDefault(){},currentTarget:nodes[id]});
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(calls.includes('bootstrap'),`${id} 保存后员工录入选项必须更新`);
  assert.ok(calls.indexOf('saved')<calls.indexOf('clear-cache')&&calls.indexOf('clear-cache')<calls.indexOf('bootstrap'),'先保存成功，再失效缓存并重载项目');
  assert.ok(calls.includes('projects')&&calls.includes('office'));
 }
 console.log('web-project-options-refresh-tests-ok');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
