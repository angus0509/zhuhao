const { requireSession, clearSession, isEmployeeSession } = require('../../utils/auth');
const { roleNames } = require('../../utils/format');
const { syncTabBar } = require('../../utils/tab-bar');

Page({
  data: {
    identityReady: false,
    employeeMode: false,
    user: null,
    identityMark: '优',
    rolesText: '',
    permissionCount: 0,
    dataScopeText: '',
    versionText: '1.1.33',
    environmentText: '开发版'
  },

  onShow() {
    this.setData({ identityReady: false });
    const session = requireSession();
    if (!session) return;
    const employeeMode = isEmployeeSession(session);
    syncTabBar(this, employeeMode ? 2 : 4);
    if (employeeMode) {
      wx.setNavigationBarTitle({ title: '我的' });
      this.setData({
        identityReady: true,
        employeeMode: true,
        user: null,
        rolesText: '',
        permissionCount: 0,
        dataScopeText: ''
      });
      return;
    }
    wx.setNavigationBarTitle({ title: '我的账号' });
    this.setData({ identityReady: true, employeeMode: false });
    const app = getApp();
    if (typeof app.captureRuntimeVersion === 'function') app.captureRuntimeVersion();
    const runtimeVersion = app.globalData.runtimeVersion || {};
    const environmentText = ({ develop: '开发版', trial: '体验版', release: '正式版' })[runtimeVersion.envVersion] || '未知环境';
    this.setData({
      user: session.user,
      identityMark: String(session.user.realName || session.user.username || '优').slice(0, 1),
      rolesText: roleNames(session.user),
      permissionCount: (session.user.permissions || []).length,
      dataScopeText: ({ 1: '全公司', 2: '本部门及下级', 3: '本部门', 4: '本人', 5: '授权项目' })[session.user.dataScope] || '自定义',
      versionText: runtimeVersion.version || '1.1.33',
      environmentText
    });
  },

  logout() {
    wx.showModal({
      title: '退出登录',
      content: '退出后将清除本机一键登录，下次需要重新输入账号和密码。',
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
});
