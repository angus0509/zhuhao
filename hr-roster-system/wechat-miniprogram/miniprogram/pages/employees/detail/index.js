const request = require('../../../utils/request');
const { openProtectedAttachment } = require('../../../utils/download');
const { requireManagerSession, hasPermission } = require('../../../utils/auth');

Page({
  data: {
    loading: true,
    error: '',
    employeeId: '',
    basic: {},
    contracts: [],
    contractAttachments: [],
    socialSecurity: null,
    certificates: [],
    riskAlerts: [],
    resignation: null,
    contractStatus: '-',
    lifecycleProgress: 0,
    lifecycleTitle: '',
    lifecycleHint: '',
    isOffboarding: false,
    today: '',
    canResign: false,
    canTransfer: false,
    canOnboard: false,
    canEdit: false,
    canViewSensitive: false,
    sensitiveVisible: false
  },

  onLoad(options) {
    const session = requireManagerSession();
    if (!session) return;
    this.setData({
      employeeId: options.id || '',
      today: new Date().toISOString().slice(0, 10),
      canResign: hasPermission(session.user, 'employee:resign'),
      canTransfer: hasPermission(session.user, 'employee:transfer'),
      canOnboard: hasPermission(session.user, 'employee:update'),
      canEdit: hasPermission(session.user, 'employee:update'),
      canViewSensitive: hasPermission(session.user, 'employee:sensitive:view')
    });
  },

  onShow() {
    if (this.data.employeeId) this.loadDetail();
  },

  async loadDetail() {
    this.setData({ loading: true, error: '' });
    try {
      const data = await request({ url: `/employees/${this.data.employeeId}` });
      const basic = data.basicInfo || {};
      this._maskedBasic = basic;
      const contracts = data.contractList || [];
      const resignation = data.resignation || null;
      const contractStatus = contracts.length
        ? (contracts[0].contractStatusName || '-')
        : '未签';
      const hasSignedContract = contracts.some(item => Number(item.signStatus) === 1);
      const isOffboarding = basic.lifecycleStatus === 'OFFBOARDING';
      const isPending = Number(basic.employeeStatus) === 1;
      const isInterview = Number(basic.employeeStatus) === 6;
      const isUnjoined = Number(basic.employeeStatus) === 5;
      const isLeft = Number(basic.employeeStatus) === 3;
      const lifecycleProgress = isLeft
        ? 100
        : isOffboarding ? 80 : (isInterview || isPending) ? 25 : isUnjoined ? 15 : 65;
      const lifecycleTitle = isLeft ? '离职已归档' : isOffboarding ? '离职交接处理中' : (isInterview || isPending) ? '待确认到岗' : isUnjoined ? '未入职·人才库跟进' : '正常在职';
      const lifecycleHint = isLeft
        ? '员工已退出在职花名册，并自动进入人才库保留历史档案'
        : isOffboarding
          ? '请在离职页面一次完成现场交接并归档'
          : (isInterview || isPending) ? '核验身份、客户和岗位后确认入职' : isUnjoined ? '档案已进入人才库，可在确定到岗后重新录用' : '可查看和维护员工资料，或直接办理离职';

      this.setData({
        basic: {
          ...basic,
          avatarText: String(basic.name || '员').slice(0, 1)
        },
        contracts,
        contractAttachments: (data.attachmentList || []).filter(item => item.bizType === 'contract'),
        socialSecurity: data.socialSecurity,
        certificates: data.certificateList || [],
        riskAlerts: data.riskAlertList || [],
        resignation,
        contractStatus,
        isOffboarding,
        isInterview,
        isUnjoined,
        lifecycleProgress,
        lifecycleTitle,
        lifecycleHint
      });
    } catch (error) {
      this.setData({ error: error.message });
    } finally {
      this.setData({ loading: false });
    }
  },

  onHide() {
    this.clearSensitive();
  },

  onUnload() {
    this.clearSensitive();
  },

  clearSensitive() {
    if (!this.data.sensitiveVisible) return;
    const basic = this._maskedBasic || {};
    this.setData({
      basic: { ...basic, avatarText: String(basic.name || '员').slice(0, 1) },
      sensitiveVisible: false
    });
  },

  viewSensitive() {
    if (!this.data.canViewSensitive) return;
    if (this.data.sensitiveVisible) return this.clearSensitive();
    wx.showModal({
      title: '查看完整证件信息',
      content: '本次查看将记录账号、员工、时间和用途，仅用于驻厂员工资料核验。',
      confirmText: '确认查看',
      success: async result => {
        if (!result.confirm) return;
        try {
          const reason = encodeURIComponent('驻厂员工资料核验');
          const data = await request({ url: `/employees/${this.data.employeeId}?showSensitive=1&reason=${reason}` });
          const basic = data.basicInfo || {};
          this.setData({
            basic: { ...basic, avatarText: String(basic.name || '员').slice(0, 1) },
            sensitiveVisible: true
          });
        } catch (error) {
          wx.showToast({ title: error.message || '敏感信息读取失败', icon: 'none' });
        }
      }
    });
  },

  goOnboard() {
    wx.navigateTo({ url: `/pages/employees/onboard/index?id=${this.data.employeeId}` });
  },
  async reactivate() {
    const result = await new Promise(resolve => wx.showModal({
      title: '重新录用员工',
      content: '将保留历史档案，并把员工重新转入待到岗。请先确认客户、项目、岗位等资料已更新。',
      confirmText: '确认捞出',
      success: resolve,
      fail: () => resolve({ cancel: true })
    }));
    if (!result.confirm) return;
    try {
      await request({
        url: `/employees/${this.data.employeeId}/reactivate`,
        method: 'POST',
        data: { remark: '小程序员工档案重新录用' }
      });
      wx.showToast({ title: '已进入待到岗', icon: 'success' });
      setTimeout(() => this.loadDetail(), 400);
    } catch (error) {
      wx.showToast({ title: error.message, icon: 'none' });
    }
  },
  async openAttachment(event) {
    const attachment = this.data.contractAttachments[Number(event.currentTarget.dataset.index)];
    if (!attachment) return;
    try {
      await openProtectedAttachment(attachment);
    } catch (error) {
      wx.showToast({ title: error.message || '附件打开失败', icon: 'none' });
    }
  },
  goResign() {
    wx.navigateTo({ url: `/pages/employees/resign/index?id=${this.data.employeeId}` });
  },
  goTransfer() {
    wx.navigateTo({ url: `/pages/employees/transfer/index?id=${this.data.employeeId}` });
  },
  goEdit() {
    wx.navigateTo({ url: `/pages/employees/add/index?id=${this.data.employeeId}` });
  }
});
