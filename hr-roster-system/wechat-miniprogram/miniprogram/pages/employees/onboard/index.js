const request = require('../../../utils/request');
const { requireSession, hasPermission } = require('../../../utils/auth');
const { markDirty } = require('../../../utils/page-refresh');

Page({
  data: {
    employeeId: '',
    loading: true,
    submitting: false,
    error: '',
    employee: {},
    hireDate: '',
    onboardingChecked: false,
    profileComplete: false,
    missingFieldsText: '',
    remark: ''
  },

  onLoad(options) {
    const session = requireSession();
    if (!session) return;
    if (!hasPermission(session.user, 'employee:update')) {
      wx.showToast({ title: '无入职办理权限', icon: 'none' });
      setTimeout(() => wx.navigateBack(), 1200);
      return;
    }
    this.setData({ employeeId: options.id || '' });
    this.loadEmployee();
  },

  onShow() {
    if (this.data.employeeId && !this.data.loading) this.loadEmployee();
  },

  async loadEmployee() {
    try {
      const data = await request({ url: `/employees/${this.data.employeeId}` });
      const basic = data.basicInfo || {};
      const employee = { ...basic, avatarText: String(basic.name || '员').slice(0, 1) };
      const missingFields = [];
      if (!basic.idCardNo) missingFields.push('身份证号');
      if (!basic.customerId) missingFields.push('客户单位');
      if (!basic.positionId) missingFields.push('岗位');
      if (!basic.employmentType) missingFields.push('用工模式');
      if (!basic.workType) missingFields.push('工资类型');
      this.setData({
        employee,
        hireDate: employee.hireDate || new Date().toISOString().slice(0, 10),
        profileComplete: missingFields.length === 0,
        missingFieldsText: missingFields.join('、'),
        loading: false
      });
    } catch (error) {
      this.setData({ error: error.message, loading: false });
    }
  },

  onHireDate(event) { this.setData({ hireDate: event.detail.value }); },
  onRemark(event) { this.setData({ remark: event.detail.value }); },
  toggleOnboardingCheck() { this.setData({ onboardingChecked: !this.data.onboardingChecked }); },
  goCompleteProfile() {
    wx.navigateTo({ url: `/pages/employees/add/index?id=${this.data.employeeId}` });
  },

  showIncompleteProfilePrompt() {
    wx.showModal({
      title: '请补全入职信息',
      content: `还缺少：${this.data.missingFieldsText || '必要入职资料'}。补全后即可确认入职。`,
      confirmText: '去补全',
      cancelText: '暂不处理',
      success: result => {
        if (result.confirm) this.goCompleteProfile();
      }
    });
  },

  async submit() {
    if (!this.data.profileComplete) return this.showIncompleteProfilePrompt();
    if (!this.data.onboardingChecked) return wx.showToast({ title: '请确认入职资料已核验', icon: 'none' });
    if (!this.data.hireDate) return wx.showToast({ title: '请选择入职日期', icon: 'none' });

    this.setData({ submitting: true });
    try {
      await request({
        url: `/employees/${this.data.employeeId}/onboard`,
        method: 'POST',
        data: { hireDate: this.data.hireDate, remark: this.data.remark.trim() || null }
      });
      wx.showToast({ title: '入职确认成功', icon: 'success' });
      markDirty('employees', 'home', 'tasks', 'advances');
      setTimeout(() => {
        wx.navigateBack();
      }, 400);
    } catch (error) {
      wx.showToast({ title: error.message, icon: 'none' });
      this.setData({ submitting: false });
    }
  }
});
