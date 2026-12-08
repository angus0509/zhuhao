const request = require('../../../utils/request');
const { requireSession, isEmployeeSession } = require('../../../utils/auth');
const { markDirty } = require('../../../utils/page-refresh');

function moneyText(value) {
  const amount = Number(value || 0);
  return `¥${amount.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
}

function amountItem(label, value) {
  return { key: label, label, value: Number(value || 0), valueText: moneyText(value), empty: Number(value || 0) === 0 };
}

function displayItem(item) {
  const monetary = ['income', 'deduction', 'summary'].includes(item.category);
  return {
    ...item,
    key: `${item.sortOrder}-${item.label}`,
    valueText: monetary ? moneyText(item.value) : String(item.value == null ? '-' : item.value),
    empty: monetary && Number(item.value) === 0
  };
}

function buildPayslipItems(item) {
  const usesDynamicItems = Array.isArray(item.items) && item.items.length > 0;
  if (!usesDynamicItems) {
    return {
      usesDynamicItems: false,
      incomeItems: [
        amountItem('基本工资', item.baseSalary),
        amountItem('岗位工资', item.positionSalary),
        amountItem('绩效工资', item.performanceSalary),
        amountItem('补贴', item.allowanceAmount),
        amountItem('计件工资', item.pieceAmount),
        amountItem('1.5倍加班', item.overtime15Amount),
        amountItem('2倍加班', item.overtime20Amount),
        amountItem('3倍加班', item.overtime30Amount)
      ].filter(entry => !entry.empty),
      deductionItems: [
        amountItem('社保扣款', item.socialDeduction),
        amountItem('个人所得税', item.taxDeduction),
        amountItem('工资预支', item.advanceDeduction),
        amountItem('其他扣款', item.otherDeduction)
      ].filter(entry => !entry.empty),
      summaryItems: [],
      displayItems: []
    };
  }
  const groups = { incomeItems: [], deductionItems: [], summaryItems: [], displayItems: [] };
  const groupNames = {
    income: 'incomeItems',
    deduction: 'deductionItems',
    summary: 'summaryItems',
    display: 'displayItems'
  };
  item.items.forEach(source => {
    const group = groupNames[source.category];
    if (!group) return;
    const rendered = displayItem(source);
    groups[group].push(rendered);
  });
  return { usesDynamicItems: true, ...groups };
}

Page({
  data: {
    payslipId: 0,
    loading: true,
    error: '',
    payslip: null,
    incomeItems: [],
    deductionItems: [],
    summaryItems: [],
    displayItems: [],
    usesDynamicItems: false,
    canSign: false,
    canDispute: false,
    disputeVisible: false,
    disputeReason: '',
    disputeCount: 0,
    submittingDispute: false
  },

  onLoad(options) {
    const session = requireSession();
    if (!session || !isEmployeeSession(session)) {
      wx.showToast({ title: '仅员工本人可查看工资条', icon: 'none' });
      return;
    }
    const payslipId = Number(options.id || 0);
    if (!Number.isSafeInteger(payslipId) || payslipId <= 0) {
      this.setData({ loading: false, error: '工资条参数无效' });
      return;
    }
    this.setData({ payslipId });
  },

  onShow() {
    if (this.data.payslipId) this.loadDetail();
  },

  async loadDetail() {
    this.setData({ loading: true, error: '', payslip: null, incomeItems: [], deductionItems: [], summaryItems: [], displayItems: [], canSign: false, canDispute: false });
    try {
      const item = await request({ url: `/me/payslips/${this.data.payslipId}` });
      const payslip = {
        ...item,
        grossAmountText: moneyText(item.grossAmount),
        netAmountText: moneyText(item.netAmount)
      };
      const payslipItems = buildPayslipItems(item);
      this.setData({
        payslip,
        ...payslipItems,
        canSign: Number(item.receiptStatus) === 1 && !item.openDispute,
        canDispute: Number(item.receiptStatus) === 1
          && !item.openDispute
          && !item.activeSignature
      });
      markDirty('payroll');
    } catch (error) {
      const message = error.message || '工资条加载失败';
      this.setData({ error: message });
    } finally {
      this.setData({ loading: false });
    }
  },

  goSign() {
    if (!this.data.canSign || !this.data.payslipId) return;
    wx.navigateTo({ url: `/pages/my-payslips/sign/index?id=${this.data.payslipId}` });
  },

  openDispute() {
    if (!this.data.canDispute) return;
    this.setData({ disputeVisible: true });
  },

  closeDispute() {
    if (this.data.submittingDispute) return;
    this.setData({ disputeVisible: false });
  },

  onDisputeInput(event) {
    const disputeReason = String(event.detail.value || '');
    this.setData({ disputeReason, disputeCount: disputeReason.trim().length });
  },

  noop() {},

  async submitDispute() {
    if (this.data.submittingDispute) return;
    const reason = String(this.data.disputeReason || '').trim();
    if (reason.length < 10 || reason.length > 500) {
      wx.showToast({ title: '工资异议原因需填写10至500字', icon: 'none' });
      return;
    }
    this.setData({ submittingDispute: true });
    try {
      await request({
        url: `/me/payslips/${this.data.payslipId}/dispute`,
        method: 'POST',
        data: { reason }
      });
      markDirty('payroll', 'home');
      this.setData({ disputeVisible: false, disputeReason: '', disputeCount: 0 });
      wx.showToast({ title: '工资异议已提交', icon: 'success' });
      await this.loadDetail();
    } catch (error) {
      wx.showToast({ title: error.message || '异议提交失败', icon: 'none' });
    } finally {
      this.setData({ submittingDispute: false });
    }
  }
});

module.exports = { _testing: { buildPayslipItems, displayItem } };
