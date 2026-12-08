const { requireSession } = require('../../../utils/auth');

Page({
  onLoad() {
    const session = requireSession();
    if (!session) return;
    wx.showModal({
      title: '功能已停用',
      content: '旧版入职合规办理入口已停用，请返回员工详情。',
      showCancel: false,
      success: () => wx.navigateBack()
    });
  }
});
