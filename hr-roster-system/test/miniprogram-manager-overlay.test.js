// test/miniprogram-manager-overlay.test.js：黑名单弹层不被自定义菜单遮挡，关闭/提交后恢复导航。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const mini=process.env.MINIAPP_ROOT||path.join(__dirname,'../wechat-miniprogram/miniprogram');
let pageDefinition,componentDefinition,fail=false,writes=0;
const tab={data:{overlayVisible:false},setData(p){Object.assign(this.data,p);}};
vm.runInNewContext(fs.readFileSync(path.join(mini,'pages/employees/index.js'),'utf8'),{
 Page:p=>pageDefinition=p,wx:{showToast(){},getStorageSync(){return '';},removeStorageSync(){}},
 require(name){
  if(name.endsWith('/request'))return async()=>{writes++;if(fail)throw new Error('本地模拟失败');return {};};
  if(name.endsWith('/auth'))return {requireManagerSession:()=>({user:{id:1,companyId:1}}),hasPermission:()=>true};
  if(name.endsWith('/page-refresh'))return {markDirty(){},markLoaded(){},shouldRefresh:()=>false};
  if(name.endsWith('/tab-bar'))return {syncTabBar(){}};
  throw new Error(name);
 }
});
const page={...pageDefinition,data:JSON.parse(JSON.stringify(pageDefinition.data)),getTabBar:()=>tab,setData(p,callback){Object.assign(this.data,p);callback?.();}};
(async()=>{
 page.data.canManageBlacklist=true;page.openBlacklist();assert.equal(tab.data.overlayVisible,true,'打开弹窗时底部菜单应隐藏');
 page.data.blacklistSubmitting=true;page.closeBlacklist();assert.equal(tab.data.overlayVisible,true,'提交中不可恢复底部菜单');
 page.data.blacklistSubmitting=false;page.closeBlacklist();assert.equal(tab.data.overlayVisible,false);
 page.openBlacklist();page.onHide();assert.equal(tab.data.overlayVisible,false,'离开页面恢复菜单');page._hasLoaded=true;page.onShow();assert.equal(tab.data.overlayVisible,true,'返回未关闭的弹窗仍应隐藏菜单');
 // 仅进入 VM 模拟请求，不向任何服务器提交测试信息。
 const fill=()=>{page.data.blacklistForm={personName:'本地测试',idCardNo:'000000000000000000',phone:'',blacklistReason:'本地模拟'};};
 fill();fail=true;await page.submitBlacklist();assert.equal(tab.data.overlayVisible,true,'失败时保留弹窗与隐藏菜单');
 fail=false;await page.submitBlacklist();assert.equal(tab.data.overlayVisible,false,'提交成功后恢复菜单');assert.equal(page.data.blacklistVisible,false);assert.equal(writes,2);
 page.data.canManageBlacklist=false;page.openBlacklist();assert.equal(tab.data.overlayVisible,false,'无权限不应隐藏菜单');
 vm.runInNewContext(fs.readFileSync(path.join(mini,'custom-tab-bar/index.js'),'utf8'),{Component:d=>componentDefinition=d,module:{exports:{}},require:()=>({getSession:()=>null,isEmployeeSession:()=>false})});
 assert.equal(componentDefinition.data.overlayVisible,false);
 assert.match(fs.readFileSync(path.join(mini,'custom-tab-bar/index.wxml'),'utf8'),/wx:if="{{!overlayVisible}}"/);
 console.log('miniprogram-manager-overlay-tests-ok');
})().catch(e=>{console.error(e);process.exitCode=1;});
