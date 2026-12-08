const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const index = read('public/index.html');
const app = read('public/app.js');
const dialog = read('public/js/core/confirm-dialog.js');

assert.match(index, /id="appConfirmDialog"/, '页面缺少统一确认弹窗');
assert.match(index, /src="\/js\/core\/confirm-dialog\.js\?v=20261208-confirm-chain-1"/, '确认弹窗修复必须更新浏览器缓存版本');
assert.match(dialog, /function confirmDialog\(/, '确认弹窗组件未暴露 confirmDialog');
assert.doesNotMatch(app, /window\.confirm\s*\(/, '关键业务仍在调用原生 window.confirm');
assert.match(app, /confirmDialog\([\s\S]*?danger:\s*true/, '危险操作未使用危险确认按钮');

// 浏览器的 close 事件异步派发：旧弹窗关闭后，下一个确认框可能已打开。
async function verifyDialogLifecycle() {
  const vm = require('node:vm');
  const closeEvents = [];
  const controls = Object.fromEntries(['title', 'message', 'accept', 'cancel'].map(key => [key, { focus() {} }]));
  const modal = {
    open: false,
    querySelector(selector) { return controls[selector.match(/data-confirm-(\w+)/)[1]]; },
    showModal() { this.open = true; },
    close() {
      if (!this.open) return;
      this.open = false;
      closeEvents.push(() => this.onclose?.());
    }
  };
  const context = vm.createContext({ document: { querySelector: () => modal }, window: { setTimeout() {} } });
  vm.runInContext(dialog, context);
  const flushClose = () => { while (closeEvents.length) closeEvents.shift()(); };

  let secondResult;
  const workflow = (async () => {
    if (!await context.confirmDialog({ title: '确认重新办理入职' })) return false;
    secondResult = await context.confirmDialog({ title: '确认补录已到岗员工' });
    return secondResult;
  })();
  controls.accept.onclick();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(controls.title.textContent, '确认补录已到岗员工');
  flushClose();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(secondResult, undefined, '旧 close 事件不得取消仍然打开的下一步确认');
  controls.accept.onclick();
  assert.equal(await workflow, true, '两次主动确认后应继续业务提交');
  flushClose();

  const canceled = context.confirmDialog();
  controls.cancel.onclick();
  assert.equal(await canceled, false);
  flushClose();
  const escaped = context.confirmDialog();
  let prevented = false;
  modal.oncancel({ preventDefault() { prevented = true; } });
  assert.equal(await escaped, false);
  assert.equal(prevented, true);
  flushClose();
  const externallyClosed = context.confirmDialog();
  modal.close();
  flushClose();
  assert.equal(await externallyClosed, false, '外部关闭仍应取消当前操作');

  const replaced = context.confirmDialog({ title: '旧请求' });
  const replacement = context.confirmDialog({ title: '新请求' });
  assert.equal(await replaced, false);
  flushClose();
  controls.accept.onclick();
  assert.equal(await replacement, true, '替换弹窗不应被旧关闭事件取消');
  flushClose();
}

verifyDialogLifecycle().then(() => console.log('web-confirm-dialog-tests-ok')).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
