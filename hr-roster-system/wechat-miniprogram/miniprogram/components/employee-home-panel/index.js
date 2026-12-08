const request = require('../../utils/request');

function safeProfile(source = {}) {
  const latest = source.latestPayslip || null;
  return {
    employeeId: source.employeeId,
    name: source.name || '员工',
    customerName: source.customerName || '暂未关联客户',
    projectName: source.projectName || '暂未关联项目',
    positionName: source.positionName || '暂未登记岗位',
    employeeStatusName: source.employeeStatusName || '在职',
    latestPayslip: latest ? {
      id: latest.id,
      salaryMonth: latest.salaryMonth || '-',
      receiptStatus: latest.receiptStatus,
      receiptStatusName: latest.receiptStatusName || '待查看'
    } : null
  };
}

Component({
  data: {
    loading: true,
    error: '',
    profile: null
  },

  lifetimes: {
    attached() {
      this.loadProfile();
    }
  },

  methods: {
    async loadProfile() {
      this.setData({ loading: true, error: '' });
      try {
        const profile = await request({ url: '/me/profile' });
        this.setData({ profile: safeProfile(profile) });
      } catch (error) {
        this.setData({ error: error.message || '员工资料加载失败' });
      } finally {
        this.setData({ loading: false });
      }
    },

    goPayslip() {
      wx.switchTab({ url: '/pages/payroll/index' });
    },

    goAttendance() {
      wx.navigateTo({ url: '/pages/attendance/index' });
    }
  }
});
