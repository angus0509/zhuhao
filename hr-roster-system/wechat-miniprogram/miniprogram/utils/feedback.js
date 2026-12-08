const AUTH_MESSAGE_KEY = 'youyi_hr_auth_message';

function messageOf(error, fallback = '操作失败，请稍后重试') {
  const message = String(error?.message || error?.errMsg || fallback).trim().split(/\r?\n/)[0];
  return message.slice(0, 180) || fallback;
}

function contextualMessage(error, context = '', fallback = '') {
  const message = messageOf(error, fallback || '操作失败，请稍后重试');
  return context ? `${context}：${message}` : message;
}

function showOperationError(error, context = '', options = {}) {
  const message = contextualMessage(error, context, options.fallback);
  if (options.page && options.field) {
    options.page.setData({ [options.field]: message });
  }
  if (options.modal || message.length > 28) {
    wx.showModal({ title: options.title || '操作未完成', content: message, showCancel: false });
  } else {
    wx.showToast({ title: message, icon: 'none', duration: 3200 });
  }
  return message;
}

function showPartialFailure(context, error, page = null, field = 'partialWarning') {
  const message = contextualMessage(error, context || '部分数据加载失败');
  if (page && typeof page.setData === 'function') page.setData({ [field]: message });
  wx.showToast({ title: '部分数据加载失败，请查看页面提示', icon: 'none', duration: 3200 });
  return message;
}

function rememberAuthMessage(message) {
  wx.setStorageSync(AUTH_MESSAGE_KEY, String(message || '登录已过期，请重新登录'));
}

function consumeAuthMessage() {
  const message = String(wx.getStorageSync(AUTH_MESSAGE_KEY) || '');
  wx.removeStorageSync(AUTH_MESSAGE_KEY);
  return message;
}

function runNavigation(method, options = {}, context = '页面打开失败') {
  return new Promise((resolve, reject) => {
    const navigate = wx[method];
    if (typeof navigate !== 'function') {
      const error = new Error('当前微信版本不支持此页面跳转');
      showOperationError(error, context);
      reject(error);
      return;
    }
    navigate({
      ...options,
      success(result) {
        if (typeof options.success === 'function') options.success(result);
        resolve(result);
      },
      fail(error) {
        if (typeof options.fail === 'function') options.fail(error);
        showOperationError(error, context);
        reject(error);
      }
    });
  });
}

function navigateWithFeedback(method, url, context = '页面打开失败') {
  const navigate = wx[method];
  if (typeof navigate !== 'function') {
    showOperationError(new Error('当前微信版本不支持此页面跳转'), context);
    return false;
  }
  navigate({
    url,
    fail(error) {
      showOperationError(error, context);
    }
  });
  return true;
}

module.exports = {
  messageOf,
  contextualMessage,
  showOperationError,
  showPartialFailure,
  rememberAuthMessage,
  consumeAuthMessage,
  runNavigation,
  navigateWithFeedback
};
