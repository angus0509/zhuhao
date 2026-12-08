const request = require('../../utils/request');
const { clearSession } = require('../../utils/auth');

function safeProfile(source = {}) {
  return {
    name: source.name || '员工',
    idCardMasked: source.idCardMasked || '暂未登记',
    phoneMasked: source.phoneMasked || '暂未登记',
    customerName: source.customerName || '暂未关联客户',
    projectName: source.projectName || '暂未关联项目',
    positionName: source.positionName || '暂未登记岗位',
    employeeStatusName: source.employeeStatusName || '在职',
    wechatBound: Boolean(source.wechatBound)
  };
}

Component({
  data: {
    loading: true,
    error: '',
    profile: null,
    identityMark: '优',
    versionText: '1.1.33',
    environmentText: '开发版'
  },

  lifetimes: {
    attached() {
      const app = getApp();
      if (typeof app.captureRuntimeVersion === 'function') app.captureRuntimeVersion();
      const runtimeVersion = app.globalData.runtimeVersion || {};
      this.setData({
        versionText: runtimeVersion.version || '1.1.33',
        environmentText: ({ develop: '开发版', trial: '体验版', release: '正式版' })[runtimeVersion.envVersion] || '未知环境'
      });
      this.loadProfile();
    }
  },

  methods: {
    async loadProfile() {
      this.setData({ loading: true, error: '' });
      try {
        const profile = safeProfile(await request({ url: '/me/profile' }));
        this.setData({ profile, identityMark: String(profile.name || '优').slice(0, 1) });
      } catch (error) {
        this.setData({ error: error.message || '员工资料加载失败' });
      } finally {
        this.setData({ loading: false });
      }
    },

    logout() {
      wx.showModal({
        title: '退出登录',
        content: '退出后需要重新进行员工身份验证。',
        success: result => {
          if (!result.confirm) return;
          clearSession();
          getApp().logout();
          wx.reLaunch({ url: '/pages/login/index' });
        }
      });
    },

    checkUpdate() {
      const app = getApp();
      if (typeof app.checkForUpdate === 'function') app.checkForUpdate({ manual: true });
    }
  }
});
