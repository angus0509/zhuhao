const {
  getSession,
  clearSession,
  getRememberedManagerLogin,
  clearRememberedManagerLogin
} = require('./utils/auth');
const { API_BASE_URL } = require('./config/env');
const { showOperationError } = require('./utils/feedback');

App({
  updateManager: null,
  updateListenersBound: false,
  manualUpdateCheck: false,
  lastUpdateCheck: null,

  globalData: {
    session: null,
    runtimeVersion: { version: '1.1.33', envVersion: 'develop' }
  },

  onLaunch(options) {
    this.globalData.session = getSession();
    this.captureRuntimeVersion();
    this.checkForUpdate();
    if (this.globalData.session && (!options || options.path === 'pages/login/index')) {
      wx.switchTab({ url: '/pages/home/index' });
    }
  },

  onShow() {
    this.captureRuntimeVersion();
  },

  onUnhandledRejection(event) {
    showOperationError(event?.reason || new Error('页面操作出现异常'), '操作异常');
  },

  onError(message) {
    showOperationError(new Error(String(message || '页面运行异常')), '页面异常');
  },

  captureRuntimeVersion() {
    if (typeof wx.getAccountInfoSync !== 'function') return;
    try {
      const account = wx.getAccountInfoSync();
      const miniProgram = account && account.miniProgram ? account.miniProgram : {};
      this.globalData.runtimeVersion = {
        version: miniProgram.version || '1.1.33',
        envVersion: miniProgram.envVersion || 'develop'
      };
    } catch (_error) {
      // 老基础库不支持时使用候选版本兜底，不影响业务启动。
    }
  },

  checkForUpdate(options) {
    const manual = Boolean(options && options.manual);
    if (typeof wx.getUpdateManager !== 'function') {
      if (manual) wx.showToast({ title: '当前微信版本不支持更新检查', icon: 'none' });
      return;
    }
    this.manualUpdateCheck = this.manualUpdateCheck || manual;
    const updateManager = this.updateManager || wx.getUpdateManager();
    this.updateManager = updateManager;
    if (this.updateListenersBound) {
      if (manual) {
        const lastCheck = this.lastUpdateCheck;
        const title = lastCheck && lastCheck.hasUpdate
          ? '发现新版本，请重启小程序更新'
          : '启动时已自动检查，请重新打开小程序重试';
        wx.showToast({ title, icon: lastCheck && lastCheck.hasUpdate ? 'none' : 'success', duration: 2500 });
      }
      return;
    }
    this.updateListenersBound = true;
    updateManager.onCheckForUpdate(result => {
      this.lastUpdateCheck = {
        hasUpdate: Boolean(result && result.hasUpdate),
        checkedAt: Date.now()
      };
      if (this.manualUpdateCheck && !result.hasUpdate) {
        wx.showToast({ title: '当前已是最新版本', icon: 'success' });
      }
      this.manualUpdateCheck = false;
    });
    updateManager.onUpdateReady(() => {
      this.manualUpdateCheck = false;
      wx.showModal({
        title: '发现新版本',
        content: '为确保苹果和安卓使用同一版本，请立即重启更新。',
        showCancel: false,
        confirmText: '立即更新',
        success: result => {
          if (result.confirm) updateManager.applyUpdate();
        }
      });
    });
    updateManager.onUpdateFailed(() => {
      this.manualUpdateCheck = false;
      wx.showToast({ title: '版本更新失败，请重新打开小程序', icon: 'none', duration: 3000 });
    });
  },

  setSession(session) {
    this.globalData.session = session;
  },

  logout() {
    const remembered = getRememberedManagerLogin();
    if (remembered?.refreshToken) {
      wx.request({
        url: `${API_BASE_URL}/auth/logout`,
        method: 'POST',
        timeout: 5000,
        data: { refreshToken: remembered.refreshToken },
        fail() {
          // 本机凭证已清除；网络恢复后旧凭证仍会按服务端有效期自动失效。
        }
      });
    }
    clearSession();
    clearRememberedManagerLogin();
    this.globalData.session = null;
  }
});
