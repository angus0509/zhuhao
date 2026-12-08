const request = require('../../utils/request');
const { requireSession, hasPermission, isEmployeeSession } = require('../../utils/auth');
const { shouldRefresh, markLoaded } = require('../../utils/page-refresh');
const { syncTabBar } = require('../../utils/tab-bar');

Page({
  data: {
    identityReady: false,
    employeeMode: false,
    loading: true,
    error: '',
    user: null,
    onsiteCustomerName: '全部客户单位',
    onsiteCustomerActive: 0,
    onsiteCustomerPending: 0,
    onsiteCustomerLeft: 0,
    todayText: '',
    canCreateEmployee: false,
    canViewAttendance: false
  },

  onShow() {
    syncTabBar(this, 0);
    this.setData({ identityReady: false });
    const session = requireSession();
    if (!session) return;
    if (isEmployeeSession(session)) {
      wx.setNavigationBarTitle({ title: '员工首页' });
      this.setData({
        identityReady: true,
        employeeMode: true,
        loading: false,
        error: '',
        user: session.user,
        canCreateEmployee: false,
        canViewAttendance: false,
        onsiteCustomerName: '',
        onsiteCustomerActive: 0,
        onsiteCustomerPending: 0,
        onsiteCustomerLeft: 0
      });
      return;
    }
    wx.setNavigationBarTitle({ title: '驻厂工作台' });
    this.setData({ identityReady: true, employeeMode: false });
    this._refreshKey = `home:${session.user.companyId || 0}:${session.user.id || 0}`;
    this.setData({
      user: session.user,
        canCreateEmployee: hasPermission(session.user, 'employee:create'),
        canViewAttendance: hasPermission(session.user, 'attendance:view')
    });
    const storedCustomerId = String(wx.getStorageSync('onsite_customer_id') || 'ALL');
    const customerChanged = this._onsiteCustomerId !== undefined && this._onsiteCustomerId !== storedCustomerId;
    if (!this._hasLoaded || customerChanged || shouldRefresh(this._refreshKey, 20000)) this.loadData();
  },

  onPullDownRefresh() {
    if (this.data.employeeMode) {
      const panel = typeof this.selectComponent === 'function'
        ? this.selectComponent('#employeeHomePanel')
        : null;
      return Promise.resolve(panel?.loadProfile?.()).finally(() => wx.stopPullDownRefresh());
    }
    this.loadData().finally(() => wx.stopPullDownRefresh());
  },

  async loadData() {
    this.setData({ loading: true, error: '' });
    try {
      const onsiteOverview = await request({ url: '/employees/onsite-overview' });
      const storedCustomerId = wx.getStorageSync('onsite_customer_id');
      const customerStats = onsiteOverview.customerStats || [];
      const currentCustomer = storedCustomerId && storedCustomerId !== 'ALL'
        ? customerStats.find(item => String(item.customerId) === String(storedCustomerId))
        : null;
      const currentStats = currentCustomer || onsiteOverview.overall || {};
      this.setData({
        onsiteCustomerName: currentCustomer?.customerName || '全部客户单位',
        onsiteCustomerActive: Number(currentStats.activeCount || 0),
        onsiteCustomerPending: Number(currentStats.pendingCount || 0) + Number(currentStats.interviewCount || 0),
        onsiteCustomerLeft: Number(currentStats.leftCount || 0),
        todayText: new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' })
      });
      this._hasLoaded = true;
      this._onsiteCustomerId = String(storedCustomerId || 'ALL');
      markLoaded(this._refreshKey || 'home');
    } catch (error) {
      this.setData({ error: error.message });
    } finally {
      this.setData({ loading: false });
    }
  },

  goAddEmployee() {
    wx.navigateTo({ url: '/pages/employees/add/index' });
  },

  goAttendanceManagement() {
    wx.navigateTo({ url: '/pages/attendance-management/index' });
  },

  goEmployeeStage(event) {
    wx.setStorageSync('onsite_employee_stage', event.currentTarget.dataset.stage || '');
    wx.switchTab({ url: '/pages/employees/index' });
  }
});
