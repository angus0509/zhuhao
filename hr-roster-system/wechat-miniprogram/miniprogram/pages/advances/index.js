const request = require('../../utils/request');
const { requireSession, hasPermission, isEmployeeSession } = require('../../utils/auth');
const { money } = require('../../utils/format');
const { shouldRefresh, markLoaded, markDirty } = require('../../utils/page-refresh');
const { syncTabBar } = require('../../utils/tab-bar');
const { showPartialFailure } = require('../../utils/feedback');

const statusMap = {
  1: { text: '历史待审批', tone: 'warning' },
  2: { text: '历史待放款', tone: 'warning' },
  3: { text: '已驳回', tone: 'danger' },
  4: { text: '已登记', tone: 'success' },
  5: { text: '已扣回', tone: '' },
  6: { text: '已取消', tone: '' }
};

function currentDateTimeParts() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString();
  return { date: local.slice(0, 10), time: local.slice(11, 16) };
}

function displayDateTime(value) {
  return String(value || '').replace('T', ' ').slice(0, 16) || '-';
}

function currentMonth() {
  return currentDateTimeParts().date.slice(0, 7);
}

Page({
  data: {
    identityReady: false,
    employeeMode: false,
    loading: true,
    error: '',
    partialWarning: '',
    rows: [],
    selectedMonth: currentMonth(),
    monthLabel: currentMonth(),
    employees: [],
    employeeNames: [],
    employeeIndex: -1,
    selectedEmployee: {},
    pendingCount: 0,
    todayCount: 0,
    todayAmountText: '¥0.00',
    recoveredAmountText: '¥0.00',
    outstandingText: '¥0.00',
    canCreate: false,
    canApprove: false,
    canPay: false,
    busyId: 0,
    showRecordForm: false,
    submitting: false,
    recordForm: {
      advanceDate: currentDateTimeParts().date,
      advanceTime: currentDateTimeParts().time,
      applyAmount: '',
      purpose: ''
    }
  },

  onShow() {
    syncTabBar(this, 2);
    this.setData({ identityReady: false });
    const session = requireSession();
    if (!session) return;
    if (isEmployeeSession(session)) {
      wx.setNavigationBarTitle({ title: '消息' });
      this.setData({
        identityReady: true,
        employeeMode: true,
        loading: false,
        error: '',
        partialWarning: '',
        rows: [],
        employees: [],
        employeeNames: [],
        employeeIndex: -1,
        selectedEmployee: {},
        canCreate: false,
        canApprove: false,
        canPay: false,
        busyId: 0,
        showRecordForm: false,
        submitting: false
      });
      return;
    }
    wx.setNavigationBarTitle({ title: '驻厂预支记录' });
    this.setData({ identityReady: true, employeeMode: false });
    this._refreshKey = `advances:${session.user.companyId || 0}:${session.user.id || 0}`;
    if (!hasPermission(session.user, 'advance:view')) {
      this.setData({ loading: false, error: '当前账号没有工资预支查看权限' });
      return;
    }
    this.setData({
      canCreate: hasPermission(session.user, 'advance:create'),
      canApprove: hasPermission(session.user, 'advance:approve'),
      canPay: hasPermission(session.user, 'advance:pay')
    });
    if (!this._hasLoaded || shouldRefresh(this._refreshKey, 20000)) this.loadData();
  },

  onPullDownRefresh() {
    if (this.data.employeeMode) {
      wx.stopPullDownRefresh();
      return;
    }
    this.loadData().finally(() => wx.stopPullDownRefresh());
  },

  async loadAllAdvancePages() {
    const monthQuery = this.data.selectedMonth ? `&month=${encodeURIComponent(this.data.selectedMonth)}` : '';
    const first = await request({ url: `/advances?page=1&pageSize=200${monthQuery}` });
    const pageCount = Math.ceil(Number(first.total || 0) / 200);
    const list = [...(first.list || first || [])];
    // 每批最多并发 4 页，确保大批量预支记录完整且兼顾移动网络稳定性。
    for (let startPage = 2; startPage <= pageCount; startPage += 4) {
      const pageNumbers = Array.from(
        { length: Math.min(4, pageCount - startPage + 1) },
        (_, index) => startPage + index
      );
      const pages = await Promise.all(pageNumbers.map(page => request({
        url: `/advances?page=${page}&pageSize=200${monthQuery}`
      })));
      pages.forEach(data => list.push(...(data.list || [])));
    }
    return { list, summary: first.summary || {} };
  },

  async loadAllActiveEmployees() {
    const first = await request({ url: '/employees?page=1&pageSize=200' });
    const pageCount = Math.ceil(Number(first.total || 0) / 200);
    const list = [...(first.list || [])];
    for (let startPage = 2; startPage <= pageCount; startPage += 4) {
      const pages = Array.from({ length: Math.min(4, pageCount - startPage + 1) }, (_, index) => startPage + index);
      const results = await Promise.all(pages.map(page => request({ url: `/employees?page=${page}&pageSize=200` })));
      results.forEach(data => list.push(...(data.list || [])));
    }
    return list.filter(item => Number(item.employeeStatus) === 2 && item.lifecycleStatus !== 'OFFBOARDING');
  },

  async loadData() {
    this.setData({ loading: true, error: '', partialWarning: '' });
    try {
      const advanceResult = await this.loadAllAdvancePages();
      let employees = [];
      let partialWarning = '';
      if (this.data.canCreate) {
        try {
          employees = await this.loadAllActiveEmployees();
        } catch (error) {
          partialWarning = showPartialFailure('部分数据加载失败，暂时不能选择员工登记预支', error, this);
        }
      }
      const rows = advanceResult.list.map(item => ({
        ...item,
        statusText: statusMap[item.advanceStatus]?.text || '未知',
        statusTone: statusMap[item.advanceStatus]?.tone || '',
        applyAmountText: money(item.applyAmount),
        outstandingText: money(item.outstandingAmount),
        advanceAtText: displayDateTime(item.advanceAt),
        recordedByText: item.recordedByName || item.recordedByUsername || '-'
      }));
      const summary = advanceResult.summary || {};
      this.setData({
        rows,
        employees,
        partialWarning,
        employeeNames: employees.map(item => `${item.name} · ${item.customerName || '未分配客户'}`),
        employeeIndex: this.data.employeeIndex >= employees.length ? -1 : this.data.employeeIndex,
        pendingCount: rows.filter(item => Number(item.advanceStatus) === 1).length,
        todayCount: Number(summary.count || rows.length),
        todayAmountText: money(summary.advanceAmount || 0),
        recoveredAmountText: money(summary.recoveredAmount || 0),
        outstandingText: money(summary.outstandingAmount || 0)
      });
      this._hasLoaded = true;
      markLoaded(this._refreshKey || 'advances');
    } catch (error) {
      this.setData({ error: error.message });
    } finally {
      this.setData({ loading: false });
    }
  },

  onMonthChange(event) {
    const selectedMonth = event.detail.value;
    this.setData({ selectedMonth, monthLabel: selectedMonth });
    this.loadData();
  },

  showAllMonths() {
    this.setData({ selectedMonth: '', monthLabel: '全部月份' });
    this.loadData();
  },

  openRecordForm() {
    if (this.data.partialWarning && !this.data.employees.length) {
      wx.showModal({
        title: '暂时不能登记预支',
        content: this.data.partialWarning,
        showCancel: false
      });
      return;
    }
    const parts = currentDateTimeParts();
    this.setData({
      showRecordForm: true,
      employeeIndex: -1,
      selectedEmployee: {},
      recordForm: { advanceDate: parts.date, advanceTime: parts.time, applyAmount: '', purpose: '' }
    });
  },

  closeRecordForm() {
    if (!this.data.submitting) this.setData({ showRecordForm: false });
  },

  onEmployeeChange(event) {
    const employeeIndex = Number(event.detail.value);
    this.setData({ employeeIndex, selectedEmployee: this.data.employees[employeeIndex] || {} });
  },
  onAdvanceDateChange(event) { this.setData({ 'recordForm.advanceDate': event.detail.value }); },
  onAdvanceTimeChange(event) { this.setData({ 'recordForm.advanceTime': event.detail.value }); },
  onRecordField(event) { this.setData({ [`recordForm.${event.currentTarget.dataset.field}`]: event.detail.value }); },

  async submitRecord() {
    if (this.data.submitting) return;
    const employee = this.data.employees[this.data.employeeIndex];
    const form = this.data.recordForm;
    if (!employee) return wx.showToast({ title: '请选择在职员工', icon: 'none' });
    const amount = Number(form.applyAmount || 0);
    if (amount <= 0) return wx.showToast({ title: '请输入预支金额', icon: 'none' });
    if (!String(form.purpose || '').trim()) return wx.showToast({ title: '请填写预支用途', icon: 'none' });
    this.setData({ submitting: true });
    try {
      await request({
        url: '/advances',
        method: 'POST',
        data: {
          recordMode: 'onsite',
          employeeId: employee.id,
          customerId: employee.customerId,
          projectId: employee.projectId || null,
          advanceAt: `${form.advanceDate}T${form.advanceTime}`,
          applyAmount: amount,
          purpose: String(form.purpose).trim()
        }
      });
      wx.showToast({ title: '预支记录已保存', icon: 'success' });
      markDirty('home');
      this.setData({ showRecordForm: false, employeeIndex: -1, selectedEmployee: {} });
      await this.loadData();
    } catch (error) {
      wx.showToast({ title: error.message, icon: 'none' });
    } finally {
      this.setData({ submitting: false });
    }
  },

  approve(event) {
    const id = Number(event.currentTarget.dataset.id);
    const row = this.data.rows.find(item => Number(item.id) === id);
    this.mutate(id, `/advances/${id}/approve`, { status: 2, approvedAmount: row?.applyAmount || 0 }, '预支审批已通过');
  },

  pay(event) {
    const id = Number(event.currentTarget.dataset.id);
    this.mutate(id, `/advances/${id}/pay`, {}, '放款登记完成');
  },

  async mutate(id, url, data, message) {
    if (this.data.busyId) return;
    this.setData({ busyId: id });
    try {
      await request({ url, method: 'PUT', data });
      wx.showToast({ title: message, icon: 'success' });
      markDirty('home');
      await this.loadData();
    } catch (error) {
      wx.showToast({ title: error.message, icon: 'none' });
    } finally {
      this.setData({ busyId: 0 });
    }
  }
});
