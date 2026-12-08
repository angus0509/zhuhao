// miniprogram/pages/payroll/detail/index.js：管理端工资批次只读详情。
const request = require('../../../utils/request');
const { getSession, requireManagerSession, hasPermission } = require('../../../utils/auth');
const { money } = require('../../../utils/format');
const RECEIPT_FILTERS = { all: '全部员工', pending_view: '待查看员工', pending_sign: '待签字员工', signed: '已签收员工', dispute: '有异议员工' };

function canRead(session) {
  return Boolean(session?.user && session.user.accountType !== 'EMPLOYEE' && hasPermission(session.user, 'payroll:view'));
}

function accountKey(session) {
  return `${session.user.companyId || 0}:${session.user.id || 0}`;
}

function displayItem(item, index) {
  const value = item.value;
  const monetary = ['income', 'deduction', 'summary'].includes(item.category);
  const present = value !== null && value !== undefined && String(value).trim() !== '';
  return {
    key: index,
    label: String(item.label || '工资项目'),
    valueText: !present ? '-' : monetary && Number.isFinite(Number(value)) ? money(value) : String(value)
  };
}

function displayRow(row) {
  // 只传递展示所需字段，不将接口的原始手机号等字段写入页面数据。
  return {
    id: Number(row.id),
    employeeName: row.employeeName || '员工',
    phoneMasked: row.phoneMasked || '',
    deptName: row.deptName || '',
    grossText: money(row.grossAmount),
    netText: money(row.netAmount),
    displayStatus: row.displayStatus || '未发布',
    deliveryStatus: row.deliveryStatus || '-',
    smsStatus: row.smsStatusName || '-',
    signedName: row.signedName || '',
    items: Array.isArray(row.items) ? row.items.filter(item => item && typeof item === 'object').map(displayItem) : []
  };
}

Page({
  data: {
    batchId: 0,
    canView: false,
    loading: true,
    error: '',
    batch: null,
    progress: {},
    rows: [],
    page: 1,
    pageSize: 20,
    total: 0,
    totalPages: 1,
    expandedId: 0,
    receiptFilter: 'all',
    filterLabel: '全部员工'
  },

  onLoad(options) {
    const id = Number(options?.id);
    this.setData({ batchId: Number.isSafeInteger(id) && id > 0 ? id : 0 });
  },

  onShow() {
    this._visible = true;
    const session = requireManagerSession();
    if (!canRead(session)) {
      this._loadSerial = (this._loadSerial || 0) + 1;
      this.setData({ canView: false, loading: false, batch: null, rows: [], progress: {}, error: '当前账号没有工资查看权限' });
      return Promise.resolve();
    }
    this.setData({ canView: true, batch: null, rows: [], progress: {} });
    return this.loadData(1);
  },

  onHide() {
    this._visible = false;
    this._loadSerial = (this._loadSerial || 0) + 1;
    this.setData({ batch: null, rows: [], progress: {}, expandedId: 0, loading: true, error: '' });
  },

  onUnload() {
    this._visible = false;
    this._loadSerial = (this._loadSerial || 0) + 1;
  },

  onPullDownRefresh() {
    return this.loadData(1).finally(() => wx.stopPullDownRefresh());
  },

  async loadData(page = 1) {
    const session = getSession();
    if (!this._visible) return;
    if (!canRead(session)) {
      this._loadSerial = (this._loadSerial || 0) + 1;
      this.setData({ canView: false, loading: false, batch: null, rows: [], progress: {}, error: '当前账号没有工资查看权限' });
      return;
    }
    if (!this.data.batchId) {
      this.setData({ loading: false, error: '工资批次无效，请返回重试' });
      return;
    }
    const serial = this._loadSerial = (this._loadSerial || 0) + 1;
    const owner = accountKey(session);
    this._targetPage = page;
    if (this._dataOwner && this._dataOwner !== owner) this.setData({ batch: null, progress: {} });
    const receiptFilter = this.data.receiptFilter;
    this.setData({ loading: true, error: '', rows: [], expandedId: 0 });
    try {
      const filterQuery = receiptFilter === 'all' ? '' : `&receiptFilter=${encodeURIComponent(receiptFilter)}`;
      const data = await request({ url: `/payroll/batches/${this.data.batchId}/details?page=${page}&pageSize=${this.data.pageSize}${filterQuery}` });
      // 新接口回显筛选条件；旧服务不得把未筛选数据标成对应员工名单。
      if (receiptFilter !== 'all' && data.receiptFilter !== receiptFilter) throw new Error('状态筛选暂不可用，请稍后重试');
      if (serial !== this._loadSerial || !this._visible) return;
      const current = getSession();
      if (!canRead(current) || accountKey(current) !== owner) {
        this.setData({ canView: false, batch: null, progress: {}, rows: [], error: '账号状态已变化，请重新进入工资明细' });
        return;
      }
      this._dataOwner = owner;
      const batch = data.batch || {};
      const total = Number(data.total || 0);
      const pageSize = Number(data.pageSize || this.data.pageSize);
      const progress = data.progress || {};
      this.setData({
        batch: {
          batchNo: batch.batchNo || '', salaryMonth: batch.salaryMonth || '',
          projectName: batch.projectName || '未关联项目', customerName: batch.customerName || '',
          statusName: batch.statusName || '', grossText: money(batch.grossTotal), netText: money(batch.netTotal)
        },
        progress: {
          signedCount: Number(progress.signedCount || 0), pendingViewCount: Number(progress.pendingViewCount || 0),
          pendingSignCount: Number(progress.pendingSignCount || 0), disputeCount: Number(progress.disputeCount || 0)
        },
        rows: (data.list || []).map(displayRow),
        page: Number(data.page || page), pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize))
      });
    } catch (error) {
      if (serial === this._loadSerial && this._visible) this.setData({ batch: null, progress: {}, error: error.message || '工资明细加载失败，请重试' });
    } finally {
      if (serial === this._loadSerial && this._visible) this.setData({ loading: false });
    }
  },

  selectReceiptFilter(event) {
    const filter = event.currentTarget.dataset.filter;
    if (!Object.prototype.hasOwnProperty.call(RECEIPT_FILTERS, filter) || filter === this.data.receiptFilter) return;
    this.setData({ receiptFilter: filter, filterLabel: RECEIPT_FILTERS[filter], page: 1, total: 0, totalPages: 1 });
    return this.loadData(1);
  },

  retryLoad() { return this.loadData(this._targetPage || 1); },
  previousPage() {
    if (this.data.loading || this.data.page <= 1) return;
    return this.loadData(this.data.page - 1);
  },
  nextPage() {
    if (this.data.loading || this.data.page >= this.data.totalPages) return;
    return this.loadData(this.data.page + 1);
  },
  togglePayslip(event) {
    const id = Number(event.currentTarget.dataset.id);
    if (!this.data.rows.some(row => row.id === id)) return;
    this.setData({ expandedId: this.data.expandedId === id ? 0 : id });
  }
});
