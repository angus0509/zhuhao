const { API_BASE_URL } = require('../config/env');
const { getSession, clearSession } = require('./auth');
const { rememberAuthMessage } = require('./feedback');

function openProtectedAttachment(attachment) {
  const session = getSession();
  if (!session?.token) {
    rememberAuthMessage('请先登录后再打开附件');
    wx.reLaunch({ url: '/pages/login/index' });
    return Promise.reject(new Error('请先登录'));
  }
  return new Promise((resolve, reject) => {
    wx.showLoading({ title: '正在打开附件' });
    wx.downloadFile({
      url: `${API_BASE_URL}${attachment.downloadUrl}`,
      header: { authorization: `Bearer ${session.token}` },
      timeout: 30000,
      success(response) {
        if (response.statusCode === 401) {
          rememberAuthMessage('登录已过期，请重新登录');
          clearSession();
          wx.reLaunch({ url: '/pages/login/index' });
          reject(new Error('登录已过期，请重新登录'));
          return;
        }
        if (response.statusCode !== 200) {
          reject(new Error(`附件下载失败（${response.statusCode}）`));
          return;
        }
        const filePath = response.tempFilePath;
        if (String(attachment.mimeType || '').startsWith('image/')) {
          wx.previewImage({ urls: [filePath], current: filePath, success: resolve, fail: reject });
          return;
        }
        wx.openDocument({ filePath, showMenu: true, success: resolve, fail: reject });
      },
      fail() { reject(new Error('附件下载失败，请检查网络后重试')); },
      complete() { wx.hideLoading(); }
    });
  });
}

module.exports = { openProtectedAttachment };
