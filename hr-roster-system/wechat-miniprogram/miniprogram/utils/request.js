const { API_BASE_URL } = require('../config/env');
const { getSession, clearSessionAndRedirectToLogin } = require('./auth');
const { rememberAuthMessage } = require('./feedback');

function networkErrorMessage(error) {
  const message = String(error?.errMsg || '');
  if (message.includes('url not in domain list')) return '接口域名未加入微信合法域名';
  if (message.includes('ssl') || message.includes('certificate')) return '服务器安全证书校验失败';
  if (message.includes('timeout')) return '网络请求超时，请稍后重试';
  return '网络连接失败，请检查网络后重试';
}

function request(options) {
  const session = getSession();
  const authRequired = options.auth !== false;
  if (authRequired && !session?.token) {
    rememberAuthMessage('请先登录后再继续操作');
    clearSessionAndRedirectToLogin();
    return Promise.reject(new Error('请先登录'));
  }

  return new Promise((resolve, reject) => {
    wx.request({
      url: `${API_BASE_URL}${options.url}`,
      method: options.method || 'GET',
      data: options.data || {},
      timeout: 15000,
      header: {
        'content-type': 'application/json',
        ...(session?.token ? { authorization: `Bearer ${session.token}` } : {})
      },
      success(response) {
        const payload = response.data || {};
        if (response.statusCode === 401) {
          rememberAuthMessage(payload.message || '登录已过期，请重新登录');
          clearSessionAndRedirectToLogin();
          reject(new Error('登录已过期，请重新登录'));
          return;
        }
        if (response.statusCode < 200 || response.statusCode >= 300 || payload.code !== 0) {
          const error = new Error(payload.message || `请求失败（${response.statusCode}）`);
          if (payload.businessCode) error.businessCode = payload.businessCode;
          reject(error);
          return;
        }
        resolve(payload.data);
      },
      fail(error) {
        reject(new Error(networkErrorMessage(error)));
      }
    });
  });
}

module.exports = request;
