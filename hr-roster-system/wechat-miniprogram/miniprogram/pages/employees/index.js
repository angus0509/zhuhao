const request = require('../../utils/request');
const { requireManagerSession, hasPermission } = require('../../utils/auth');
const { markDirty, shouldRefresh, markLoaded } = require('../../utils/page-refresh');
const { syncTabBar } = require('../../utils/tab-bar');

Page({
  data: {
    keyword: '',
    loading: true,
    error: '',
    employees: [],
    allEmployees: [],
    total: 0,
    activeCount: 0,
    pendingCount: 0,
    interviewCount: 0,
    unjoinedCount: 0,
    offboardingCount: 0,
    leftCount: 0,
    siteActiveCount: 0,
    sitePendingCount: 0,
    siteInterviewCount: 0,
    siteUnjoinedCount: 0,
    siteOffboardingCount: 0,
    siteLeftCount: 0,
    customers: [],
    customerStats: [],
    channelStats: [],
    customerOptions: [],
    customerNames: [],
    customerIndex: 0,
    channelOptions: [],
    channelNames: [],
    channelIndex: 0,
    preferredCustomerId: '',
    customerEmployeeCount: 0,
    activeCustomerId: '',
    activeChannel: '',
    activeStage: '',
    activeStageName: '全部人员',
    activeCustomerName: '全部客户单位',
    canCreate: false,
    canUpdate: false,
    canResign: false,
    canViewSensitive: false,
    canManageBlacklist: false,
    blacklistVisible: false,
    blacklistSubmitting: false,
    blacklistForm: { personName: '', idCardNo: '', phone: '', blacklistReason: '' },
    actionSubmittingId: ''
  },

  onShow() {
    syncTabBar(this, 1);
    this.syncBlacklistTabBar(this.data.blacklistVisible);
    const session = requireManagerSession();
    if (!session) return;
    if (!hasPermission(session.user, 'employee:view')) {
      this.setData({ loading: false, error: '当前账号没有员工查看权限' });
      return;
    }
    const storedStage = wx.getStorageSync('onsite_employee_stage');
    const storedCustomerId = wx.getStorageSync('onsite_customer_id');
    if (storedStage) wx.removeStorageSync('onsite_employee_stage');
    const refreshKey = `employees:${session.user.companyId || 0}:${session.user.id || 0}`;
    this._refreshKey = refreshKey;
    const needsRefresh = !this._hasLoaded || shouldRefresh(refreshKey, 20000);
    this.setData({
      activeStage: storedStage || this.data.activeStage,
      activeStageName: this.stageName(storedStage || this.data.activeStage),
      preferredCustomerId: storedCustomerId || this.data.preferredCustomerId,
      canCreate: hasPermission(session.user, 'employee:create'),
      canUpdate: hasPermission(session.user, 'employee:update'),
      canResign: hasPermission(session.user, 'employee:resign'),
      canViewSensitive: hasPermission(session.user, 'employee:sensitive:view'),
      canManageBlacklist: hasPermission(session.user, 'blacklist:manage')
    }, () => {
      if (needsRefresh) this.loadPage();
      else if (storedStage) this.applyFilters();
    });
  },

  // 自定义菜单有独立渲染层，弹窗期间显式隐藏，避免遮住底部按钮。
  syncBlacklistTabBar(visible) {
    const tabBar = typeof this.getTabBar === 'function' ? this.getTabBar() : null;
    if (tabBar && typeof tabBar.setData === 'function') tabBar.setData({ overlayVisible: Boolean(visible) });
  },

  onHide() {
    this.syncBlacklistTabBar(false);
  },

  onPullDownRefresh() {
    this.loadPage().finally(() => wx.stopPullDownRefresh());
  },

  async loadPage() {
    try {
      this.setData({ loading: true, error: '' });
      const [bootstrap, overview] = await Promise.all([
        request({ url: '/bootstrap' }),
        request({ url: '/employees/onsite-overview' })
      ]);
      const customers = bootstrap.customers || [];
      const overviewMap = new Map((overview.customerStats || []).map(item => [String(item.customerId), item]));
      const emptyStats = { employeeCount: 0, activeCount: 0, pendingCount: 0, interviewCount: 0, unjoinedCount: 0, offboardingCount: 0, leftCount: 0 };
      const customerStats = customers.map(customer => ({
        ...customer,
        ...emptyStats,
        ...(overviewMap.get(String(customer.id)) || {})
      }));
      const overall = { ...emptyStats, ...(overview.overall || {}) };
      const customerOptions = [{ id: '', customerName: '全部客户单位', ...overall }, ...customerStats];
      const preferredCustomerId = this.data.preferredCustomerId;
      let activeCustomerId = this.data.activeCustomerId;
      if (!activeCustomerId) {
        if (preferredCustomerId === 'ALL') activeCustomerId = '';
        else if (preferredCustomerId && customers.some(item => Number(item.id) === Number(preferredCustomerId))) activeCustomerId = preferredCustomerId;
        else if (customers.length) activeCustomerId = customers[0].id;
      }
      const customerIndex = Math.max(0, customerOptions.findIndex(item => String(item.id) === String(activeCustomerId)));
      this._overview = { overall, customerStats };
      this._employeeCache = Object.create(null);
      this.setData({
        customers,
        customerStats,
        customerOptions,
        customerNames: customerOptions.map(item => `${item.customerName}（${item.employeeCount}人）`),
        customerIndex,
        activeCustomerId,
        activeCustomerName: customerOptions[customerIndex]?.customerName || '全部客户单位',
        activeCount: overall.activeCount,
        pendingCount: overall.pendingCount,
        interviewCount: overall.interviewCount,
        unjoinedCount: overall.unjoinedCount,
        offboardingCount: overall.offboardingCount,
        leftCount: overall.leftCount
      });
      const employeesLoaded = await this.loadEmployees();
      if (employeesLoaded) {
        this._hasLoaded = true;
        markLoaded(this._refreshKey || 'employees');
      }
    } catch (error) {
      this.setData({ error: error.message, loading: false });
    }
  },

  onKeyword(event) {
    this.setData({ keyword: event.detail.value });
  },

  search() {
    this.loadEmployees();
  },

  onCustomerChange(event) {
    const customerIndex = Number(event.detail.value || 0);
    const selected = this.data.customerOptions[customerIndex] || this.data.customerOptions[0] || { id: '', customerName: '全部客户单位' };
    const activeCustomerId = selected.id || '';
    wx.setStorageSync('onsite_customer_id', activeCustomerId || 'ALL');
    // 工作台展示同一客户上下文，切换后应跳过其 20 秒缓存并立即同步。
    markDirty('home');
    this.setData({
      activeCustomerId,
      preferredCustomerId: activeCustomerId || 'ALL',
      customerIndex,
      activeCustomerName: selected.customerName || '全部客户单位',
      activeChannel: '',
      channelIndex: 0
    }, () => this.loadEmployees());
  },

  filterByStage(event) {
    const activeStage = event.currentTarget.dataset.stage || '';
    this.setData({ activeStage, activeStageName: this.stageName(activeStage) }, () => this.applyFilters());
  },

  stageName(stage) {
    return {
      '': '全部人员',
      pending: '待到岗',
      active: '在职员工',
      left: '已离职'
    }[stage] || '全部人员';
  },

  onChannelChange(event) {
    const channelIndex = Number(event.detail.value || 0);
    const selected = this.data.channelOptions[channelIndex] || this.data.channelOptions[0] || { value: '' };
    this.setData({ activeChannel: selected.value || '', channelIndex }, () => this.applyFilters());
  },

  goAddEmployee() {
    wx.navigateTo({ url: '/pages/employees/add/index' });
  },

  openBlacklist() {
    if (!this.data.canManageBlacklist) return;
    this.setData({
      blacklistVisible: true,
      blacklistForm: { personName: '', idCardNo: '', phone: '', blacklistReason: '' }
    });
    this.syncBlacklistTabBar(true);
  },

  closeBlacklist() {
    if (this.data.blacklistSubmitting) return;
    this.setData({ blacklistVisible: false });
    this.syncBlacklistTabBar(false);
  },

  noop() {},

  onBlacklistField(event) {
    const field = event.currentTarget.dataset.field;
    if (!field) return;
    this.setData({ [`blacklistForm.${field}`]: event.detail.value });
  },

  async submitBlacklist() {
    if (!this.data.canManageBlacklist || this.data.blacklistSubmitting) return;
    const form = this.data.blacklistForm || {};
    const personName = String(form.personName || '').trim();
    const idCardNo = String(form.idCardNo || '').trim().toUpperCase();
    const blacklistReason = String(form.blacklistReason || '').trim();
    const phone = String(form.phone || '').trim();
    if (!personName || !idCardNo || !blacklistReason) {
      wx.showToast({ title: '请填写姓名、身份证号码和黑名单原因', icon: 'none' });
      return;
    }
    if (!/^\d{17}[\dX]$/.test(idCardNo)) {
      wx.showToast({ title: '身份证号码格式不正确', icon: 'none' });
      return;
    }
    if (phone && !/^1[3-9]\d{9}$/.test(phone)) {
      wx.showToast({ title: '手机号格式不正确', icon: 'none' });
      return;
    }
    this.setData({ blacklistSubmitting: true });
    try {
      await request({
        url: '/blacklist',
        method: 'POST',
        data: { personName, idCardNo, phone: phone || null, blacklistReason }
      });
      this.setData({
        blacklistVisible: false,
        blacklistForm: { personName: '', idCardNo: '', phone: '', blacklistReason: '' }
      });
      this.syncBlacklistTabBar(false);
      wx.showToast({ title: '已录入公司黑名单', icon: 'success' });
    } catch (error) {
      wx.showToast({ title: error.message || '黑名单录入失败', icon: 'none' });
    } finally {
      this.setData({ blacklistSubmitting: false });
    }
  },

  goDetail(event) {
    const id = event.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/employees/detail/index?id=${id}` });
  },

  goOnboard(event) {
    wx.navigateTo({ url: `/pages/employees/onboard/index?id=${event.currentTarget.dataset.id}` });
  },

  goEdit(event) {
    wx.navigateTo({ url: `/pages/employees/add/index?id=${event.currentTarget.dataset.id}` });
  },

  goResign(event) {
    wx.navigateTo({ url: `/pages/employees/resign/index?id=${event.currentTarget.dataset.id}` });
  },

  handleArrivalResult(event) {
    const employeeId = event.currentTarget.dataset.id;
    wx.showModal({
      title: '确认未入职',
      content: '该人员将退出驻厂列表并流转到人才库。',
      success: modal => {
        if (!modal.confirm) return;
        this.submitStageResult(employeeId, `/employees/${employeeId}/arrival-result`, { result: 'UNJOINED' });
      }
    });
  },

  async submitStageResult(employeeId, url, data) {
    if (this.data.actionSubmittingId) return;
    this.setData({ actionSubmittingId: String(employeeId) });
    try {
      await request({ url, method: 'PUT', data });
      this._employeeCache = Object.create(null);
      markDirty('employees', 'home', 'tasks', 'advances');
      wx.showToast({ title: '处理成功', icon: 'success' });
      await this.loadPage();
    } catch (error) {
      wx.showToast({ title: error.message, icon: 'none' });
    } finally {
      this.setData({ actionSubmittingId: '' });
    }
  },

  async loadAllEmployeePages(keyword, customerId = '') {
    const query = `${keyword ? `&keyword=${keyword}` : ''}${customerId ? `&customerId=${encodeURIComponent(customerId)}` : ''}`;
    const first = await request({ url: `/employees?page=1&pageSize=200${query}` });
    const pageCount = Math.ceil(Number(first.total || 0) / 200);
    const list = [...(first.list || [])];
    // 每批最多并发 4 页，兼顾大花名册完整统计和移动网络稳定性。
    for (let startPage = 2; startPage <= pageCount; startPage += 4) {
      const pageNumbers = Array.from(
        { length: Math.min(4, pageCount - startPage + 1) },
        (_, index) => startPage + index
      );
      const pages = await Promise.all(pageNumbers.map(page => request({
        url: `/employees?page=${page}&pageSize=200${query}`
      })));
      pages.forEach(data => list.push(...(data.list || [])));
    }
    return list;
  },

  async loadEmployees() {
    this.setData({ loading: true, error: '' });
    try {
      const keyword = encodeURIComponent(this.data.keyword.trim());
      const customerId = this.data.activeCustomerId || '';
      const cacheKey = `${customerId || 'ALL'}::${keyword}`;
      const cachedRows = !keyword && this._employeeCache?.[cacheKey];
      const rows = cachedRows || await this.loadAllEmployeePages(keyword, customerId);
      if (!keyword) {
        if (!this._employeeCache) this._employeeCache = Object.create(null);
        this._employeeCache[cacheKey] = rows;
      }
      const allEmployees = rows.map(item => {
        const isOffboarding = item.lifecycleStatus === 'OFFBOARDING';
        const isPending = Number(item.employeeStatus) === 1 || Number(item.employeeStatus) === 6;
        const isInterview = Number(item.employeeStatus) === 6;
        const isUnjoined = Number(item.employeeStatus) === 5;
        const isLeft = Number(item.employeeStatus) === 3;
        const lifecycleText = isOffboarding
          ? '离职交接中'
          : isPending ? '待确认到岗' : isUnjoined ? '未入职·已入人才库' : isLeft ? '已离职归档' : '正常在职';
        const lifecycleTone = isOffboarding ? 'danger' : (isPending || isUnjoined) ? 'warning' : isLeft ? '' : 'success';
        return {
          ...item,
          avatarText: String(item.name || '员').slice(0, 1),
          isOffboarding,
          isPending,
          isInterview,
          isUnjoined,
          isActive: Number(item.employeeStatus) === 2 && !isOffboarding,
          isLeft,
          lifecycleText,
          lifecycleTone
        };
      });
      const channelMap = new Map();
      allEmployees.forEach(item => {
        const name = item.recruitmentChannelName || item.channelSource || '未填写渠道';
        channelMap.set(name, (channelMap.get(name) || 0) + 1);
      });
      const channelStats = Array.from(channelMap.entries()).map(([channelName, employeeCount]) => ({ channelName, employeeCount }));
      this.setData({
        allEmployees,
        channelStats,
        total: allEmployees.length
      }, () => this.applyFilters());
      return true;
    } catch (error) {
      this.setData({ error: error.message });
      return false;
    } finally {
      this.setData({ loading: false });
    }
  },

  applyFilters() {
    const stage = this.data.activeStage;
    const channel = this.data.activeChannel;
    const customerEmployees = this.data.allEmployees || [];
    const channelMap = new Map();
    customerEmployees.forEach(item => {
      const name = item.recruitmentChannelName || item.channelSource || '未填写渠道';
      channelMap.set(name, (channelMap.get(name) || 0) + 1);
    });
    const availableChannelStats = Array.from(channelMap.entries()).map(([channelName, employeeCount]) => ({ channelName, employeeCount }));
    const channelOptions = [{ value: '', label: '全部招聘渠道' }, ...availableChannelStats.map(item => ({
      value: item.channelName,
      label: `${item.channelName}（${item.employeeCount}人）`
    }))];
    const activeChannel = channelOptions.some(item => item.value === channel) ? channel : '';
    const channelIndex = Math.max(0, channelOptions.findIndex(item => item.value === activeChannel));
    const employees = customerEmployees.filter(item => {
      if (stage === 'pending' && !item.isPending) return false;
      if (stage === 'active' && !item.isActive) return false;
      if (stage === 'left' && !item.isLeft) return false;
      if (activeChannel && (item.recruitmentChannelName || item.channelSource || '未填写渠道') !== activeChannel) return false;
      return true;
    });
    const selectedStats = this.data.customerOptions[this.data.customerIndex] || {};
    this.setData({
      employees,
      activeChannel,
      channelOptions,
      channelNames: channelOptions.map(item => item.label),
      channelIndex,
      total: employees.length,
      customerEmployeeCount: Number(selectedStats.employeeCount || customerEmployees.length),
      siteActiveCount: Number(selectedStats.activeCount || 0),
      sitePendingCount: Number(selectedStats.pendingCount || 0),
      siteInterviewCount: Number(selectedStats.interviewCount || 0),
      siteUnjoinedCount: Number(selectedStats.unjoinedCount || 0),
      siteOffboardingCount: Number(selectedStats.offboardingCount || 0),
      siteLeftCount: Number(selectedStats.leftCount || 0)
    });
  }
});
