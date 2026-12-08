const request = require('../../utils/request');
const {
  getSession,
  clearSessionAndRedirectToLogin,
  setPendingDestination,
  hasPermission,
  isEmployeeSession
} = require('../../utils/auth');
const { money } = require('../../utils/format');
const { shouldRefresh, markLoaded, markDirty } = require('../../utils/page-refresh');
const { syncTabBar } = require('../../utils/tab-bar');

Page({
  data: {
    identityReady: false,
    employeeMode: false,
    loading: true,
    error: '',
    batches: [],
    grossText: '¥0.00',
    netText: '¥0.00',
    unsignedTotal: 0,
    canManage: false,
    canReview: false,
    busyId: 0
  },

  onShow() {
    this.setData({ identityReady: false });
    const session = getSession();
    if (!session) {
      setPendingDestination('/pages/payroll/index');
      clearSessionAndRedirectToLogin();
      return;
    }
    const employeeMode = isEmployeeSession(session);
    syncTabBar(this, employeeMode ? 1 : 3);
    if (employeeMode) {
      wx.setNavigationBarTitle({ title: '我的工资条' });
      this.setData({
        identityReady: true,
        employeeMode: true,
        loading: false,
        error: '',
        batches: [],
        grossText: '¥0.00',
        netText: '¥0.00',
        unsignedTotal: 0,
        canManage: false,
        canReview: false,
        busyId: 0
      });
      return;
    }
    wx.setNavigationBarTitle({ title: '工资条发放' });
    this.setData({ identityReady: true, employeeMode: false });
    this._refreshKey = `payroll:${session.user.companyId || 0}:${session.user.id || 0}`;
    if (!hasPermission(session.user, 'payroll:view')) {
      this.setData({ loading: false, error: '当前账号没有工资查看权限' });
      return;
    }
    this.setData({
      canManage: hasPermission(session.user, 'payroll:manage'),
      canReview: hasPermission(session.user, 'payroll:review')
    });
    if (!this._hasLoaded || shouldRefresh(this._refreshKey, 20000)) this.loadData();
  },

  onPullDownRefresh() {
    if (this.data.employeeMode) {
      const employeeList = this.selectComponent && this.selectComponent('#employeePayslipList');
      Promise.resolve(employeeList?.refresh?.()).finally(() => wx.stopPullDownRefresh());
      return;
    }
    this.loadData().finally(() => wx.stopPullDownRefresh());
  },

  async loadData() {
    this.setData({ loading: true, error: '' });
    try {
      const data = await request({ url: '/payroll/overview' });
      this.setData({
        grossText: money(data.grossTotal),
        netText: money(data.netTotal),
        unsignedTotal: Number(data.unsignedTotal || 0),
        batches: (data.batches || []).map(item => ({
          ...item,
          grossText: money(item.grossTotal),
          netText: money(item.netTotal),
          published: item.status === 'PUBLISHED'
        }))
      });
      this._hasLoaded = true;
      markLoaded(this._refreshKey || 'payroll');
    } catch (error) {
      this.setData({ error: error.message });
    } finally {
      this.setData({ loading: false });
    }
  },

  // 管理端工资批次详情使用独立管理接口，不能跳入员工本人工资页。
  openBatchDetail(event) {
    const session = getSession();
    if (!session) {
      setPendingDestination('/pages/payroll/index');
      clearSessionAndRedirectToLogin();
      return;
    }
    if (isEmployeeSession(session) || !hasPermission(session.user, 'payroll:view')) {
      wx.showToast({ title: '当前账号没有工资查看权限', icon: 'none' });
      return;
    }
    const id = Number(event.currentTarget.dataset.id);
    if (!Number.isSafeInteger(id) || id <= 0 || this.data.busyId) return;
    wx.navigateTo({
      url: `/pages/payroll/detail/index?id=${id}`,
      fail: () => wx.showToast({ title: '工资明细打开失败，请重试', icon: 'none' })
    });
  },

  publish(event) {
    const id = Number(event.currentTarget.dataset.id);
    if (this.data.busyId) return;
    wx.showModal({
      title: '发布工资条',
      content: '发布后，该批次工资条将进入员工待签收状态。',
      confirmText: '确认发布',
      success: result => {
        if (result.confirm) this.doPublish(id);
      }
    });
  },

  submit(event) {
    const id = Number(event.currentTarget.dataset.id);
    if (this.data.busyId) return;
    wx.showModal({
      title: '提交工资复核',
      content: '提交后需由具备工资复核权限的账号审核。',
      success: result => { if (result.confirm) this.changeBatch(`/payroll/batches/${id}/submit`, {}, '已提交复核', id); }
    });
  },

  review(event) {
    const id = Number(event.currentTarget.dataset.id);
    const approved = Number(event.currentTarget.dataset.approved) === 1;
    if (this.data.busyId) return;
    if (approved) {
      wx.showModal({
        title: '工资复核', content: '确认金额与人员无误并进入待发放？',
        success: result => { if (result.confirm) this.changeBatch(`/payroll/batches/${id}/review`, { approved: true }, '复核通过', id); }
      });
      return;
    }
    wx.showModal({
      title: '退回工资批次', editable: true, placeholderText: '请输入退回原因',
      success: result => {
        if (result.confirm && String(result.content || '').trim()) {
          this.changeBatch(`/payroll/batches/${id}/review`, { approved: false, remark: result.content.trim() }, '已退回', id);
        }
      }
    });
  },

  async changeBatch(url, data, successText, id) {
    this.setData({ busyId: id });
    try {
      await request({ url, method: 'PUT', data });
      wx.showToast({ title: successText, icon: 'success' });
      markDirty('home');
      await this.loadData();
    } catch (error) {
      wx.showToast({ title: error.message, icon: 'none' });
    } finally {
      this.setData({ busyId: 0 });
    }
  },

  async doPublish(id) {
    this.setData({ busyId: id });
    try {
      await request({ url: `/payroll/batches/${id}/publish`, method: 'PUT', data: {} });
      wx.showToast({ title: '工资条已发布', icon: 'success' });
      markDirty('home');
      await this.loadData();
    } catch (error) {
      wx.showToast({ title: error.message, icon: 'none' });
    } finally {
      this.setData({ busyId: 0 });
    }
  }
});
