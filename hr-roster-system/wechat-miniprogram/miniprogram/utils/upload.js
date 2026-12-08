const { API_BASE_URL } = require('../config/env');
const { getSession, clearSession } = require('./auth');
const { rememberAuthMessage } = require('./feedback');

function parsePayload(data) {
  if (data && typeof data === 'object') return data;
  try {
    return JSON.parse(String(data || '{}'));
  } catch (_error) {
    return {};
  }
}

function uploadAttachment({ filePath, bizType, bizId }) {
  const session = getSession();
  if (!session?.token) {
    rememberAuthMessage('请先登录后再上传附件');
    wx.reLaunch({ url: '/pages/login/index' });
    return Promise.reject(new Error('请先登录'));
  }
  return new Promise((resolve, reject) => {
    wx.uploadFile({
      url: `${API_BASE_URL}/attachments`,
      filePath,
      name: 'file',
      formData: { bizType, bizId: String(bizId) },
      timeout: 30000,
      header: { authorization: `Bearer ${session.token}` },
      success(response) {
        const payload = parsePayload(response.data);
        if (response.statusCode === 401) {
          rememberAuthMessage(payload.message || '登录已过期，请重新登录');
          clearSession();
          wx.reLaunch({ url: '/pages/login/index' });
          reject(new Error('登录已过期，请重新登录'));
          return;
        }
        if (response.statusCode < 200 || response.statusCode >= 300 || payload.code !== 0) {
          reject(new Error(payload.message || `附件上传失败（${response.statusCode}）`));
          return;
        }
        resolve(payload.data);
      },
      fail(error) {
        const message = String(error?.errMsg || '');
        reject(new Error(message.includes('timeout') ? '附件上传超时，请检查网络后重试' : '附件上传失败，请检查网络后重试'));
      }
    });
  });
}

module.exports = { uploadAttachment, parsePayload };
