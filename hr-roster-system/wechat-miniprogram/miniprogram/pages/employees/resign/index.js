const request = require('../../../utils/request');
const { requireSession, hasPermission } = require('../../../utils/auth');
const { markDirty } = require('../../../utils/page-refresh');

const LEAVE_TYPES = ['主动离职', '辞退', '协商解除', '合同到期'];

Page({
  data: {
    employeeId: '',
    resignationId: '',
    loading: true,
    submitting: false,
    error: '',
    employee: {},
    pageTitle: '办理员工离职',
    progressMode: false,
    completedMode: false,
    progressCompletedCount: 0,
    leaveTypeNames: LEAVE_TYPES,
    form: {
      leaveDate: '',
      leaveTypeIndex: 0,
      leaveReason: '',
      badgeReturned: false,
      toolsReturned: false,
      dormCleared: false,
      attendanceConfirmed: false,
    }
  },

  onLoad(options) {
    const session = requireSession();
    if (!session) return;
    if (!hasPermission(session.user, 'employee:resign')) {
      wx.showToast({ title: '无员工离职办理权限', icon: 'none' });
      setTimeout(() => wx.navigateBack(), 1200);
      return;
    }
    this.setData({
      employeeId: options.id || '',
      'form.leaveDate': new Date().toISOString().slice(0, 10)
    });
    this.loadEmployee();
  },

  async loadEmployee() {
    try {
      const data = await request({ url: `/employees/${this.data.employeeId}` });
      const employee = data.basicInfo || {};
      const resignation = data.resignation || null;
      const progressMode = employee.lifecycleStatus === 'OFFBOARDING' && resignation && !resignation.completedAt;
      const completedMode = Number(employee.employeeStatus) === 3 || Boolean(resignation?.completedAt);
      const form = (progressMode || completedMode) && resignation
        ? {
            leaveDate: resignation.leaveDate || '',
            leaveTypeIndex: Math.max(0, Number(resignation.leaveType || 1) - 1),
            leaveReason: resignation.leaveReason || '',
            badgeReturned: Boolean(resignation.badgeReturned),
            toolsReturned: Boolean(resignation.toolsReturned),
            dormCleared: Boolean(resignation.dormCleared),
            attendanceConfirmed: Boolean(resignation.attendanceConfirmed)
          }
        : { ...this.data.form };
      this.setData({
        employee,
        form,
        progressMode,
        completedMode,
        resignationId: resignation?.id || '',
        pageTitle: completedMode ? '离职已完成' : '办理员工离职',
        loading: false,
        error: ''
      }, () => this.updateProgress());
      wx.setNavigationBarTitle({ title: completedMode ? '离职已完成' : '办理离职' });
    } catch (error) {
      this.setData({ error: error.message, loading: false });
    }
  },

  onField(event) {
    this.setData({ [`form.${event.currentTarget.dataset.field}`]: event.detail.value });
  },
  onDate(event) {
    this.setData({ 'form.leaveDate': event.detail.value });
  },
  onLeaveType(event) {
    this.setData({ 'form.leaveTypeIndex': Number(event.detail.value) });
  },
  onHandoverChange(event) {
    const selected = new Set(event.detail.value || []);
    this.setData({
      'form.badgeReturned': selected.has('badgeReturned'),
      'form.toolsReturned': selected.has('toolsReturned'),
      'form.dormCleared': selected.has('dormCleared'),
      'form.attendanceConfirmed': selected.has('attendanceConfirmed')
    }, () => this.updateProgress());
  },

  updateProgress() {
    const form = this.data.form;
    const completed = [
      form.badgeReturned,
      form.toolsReturned,
      form.dormCleared,
      form.attendanceConfirmed
    ].filter(Boolean).length;
    this.setData({ progressCompletedCount: completed });
  },

  submit() {
    const form = this.data.form;
    if (!form.leaveDate) return wx.showToast({ title: '请选择离职日期', icon: 'none' });
    if (!form.leaveReason.trim()) return wx.showToast({ title: '请填写离职原因', icon: 'none' });
    wx.showModal({
      title: '确认离职并归档',
      content: '确认完成离职？保存后员工将转入花名册“已离职”，并同步进入人才库。',
      success: result => { if (result.confirm) this.doSubmit(); }
    });
  },

  async doSubmit() {
    const form = this.data.form;
    const data = {
      leaveDate: form.leaveDate,
      leaveType: form.leaveTypeIndex + 1,
      leaveReason: form.leaveReason.trim(),
      badgeReturned: form.badgeReturned ? 1 : 0,
      toolsReturned: form.toolsReturned ? 1 : 0,
      dormCleared: form.dormCleared ? 1 : 0,
      attendanceConfirmed: form.attendanceConfirmed ? 1 : 0
    };
    this.setData({ submitting: true });
    try {
      await request({
        url: this.data.progressMode
          ? `/resignations/${this.data.resignationId}/progress`
          : `/employees/${this.data.employeeId}/resign`,
        method: this.data.progressMode ? 'PUT' : 'POST',
        data
      });
      wx.showToast({ title: '离职已办结', icon: 'success' });
      wx.setStorageSync('onsite_employee_stage', 'left');
      markDirty('employees', 'home', 'tasks', 'advances');
      setTimeout(() => wx.switchTab({ url: '/pages/employees/index' }), 400);
    } catch (error) {
      wx.showToast({ title: error.message, icon: 'none' });
      this.setData({ submitting: false });
    }
  },

  closeCompleted() {
    wx.setStorageSync('onsite_employee_stage', 'left');
    wx.switchTab({ url: '/pages/employees/index' });
  }
});
