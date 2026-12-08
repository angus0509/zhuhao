const request = require('../../../utils/request');
const { requireSession, hasPermission } = require('../../../utils/auth');
const { markDirty } = require('../../../utils/page-refresh');

Page({
  data: {
    changeId: '',
    task: {},
    loading: true,
    submitting: false,
    error: ''
  },

  onLoad(options) {
    const session = requireSession();
    if (!session) return;
    if (!hasPermission(session.user, 'employee:transfer')) {
      wx.showToast({ title: '无转岗接收权限', icon: 'none' });
      setTimeout(() => wx.navigateBack(), 1200);
      return;
    }
    const task = wx.getStorageSync('onsite_transfer_task') || {};
    const changeId = options.changeId || task.sourceId || '';
    if (!changeId || (task.sourceId && Number(task.sourceId) !== Number(changeId))) {
      this.setData({ loading: false, error: '转岗待办信息已失效，请返回工作台刷新后重试' });
      return;
    }
    this.setData({ changeId, task, loading: false });
  },

  accept() {
    this.confirmHandle(true);
  },

  reject() {
    this.confirmHandle(false);
  },

  confirmHandle(approved) {
    if (this.data.submitting) return;
    const employeeName = this.data.task.employeeName || '该员工';
    wx.showModal({
      title: approved ? '确认接收转岗' : '确认拒绝转岗',
      content: approved
        ? `确认接收 ${employeeName}？接收后员工将进入目标项目花名册。`
        : `确认拒绝 ${employeeName} 的转岗申请？员工将保留在原项目。`,
      confirmText: approved ? '确认接收' : '确认拒绝',
      confirmColor: approved ? '#217626' : '#b3443b',
      success: result => { if (result.confirm) this.handle(approved); }
    });
  },

  async handle(approved) {
    this.setData({ submitting: true, error: '' });
    try {
      await request({
        url: `/employee-transfers/${this.data.changeId}/handle`,
        method: 'PUT',
        data: { approved: approved ? 1 : 0 }
      });
      wx.removeStorageSync('onsite_transfer_task');
      wx.showToast({ title: approved ? '转岗已接收' : '转岗已拒绝', icon: 'success' });
      markDirty('employees', 'home', 'advances');
      setTimeout(() => wx.navigateBack(), 400);
    } catch (error) {
      this.setData({ submitting: false, error: error.message });
      wx.showToast({ title: error.message, icon: 'none' });
    }
  }
});
