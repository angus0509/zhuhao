const request = require('../../../utils/request');
const { requireSession, hasPermission } = require('../../../utils/auth');
const { markDirty } = require('../../../utils/page-refresh');

Page({
  data: {
    employeeId: '', loading: true, submitting: false, employee: {},
    error: '', scopeRequiresProject: false, projectRequired: false,
    currentCustomerId: 0, currentProjectId: 0, currentPositionId: 0,
    customers: [], projects: [], allProjects: [], positions: [], customerNames: [], projectNames: [], positionNames: [],
    customerIndex: -1, projectIndex: -1, positionIndex: -1,
    effectiveDate: '', remark: ''
  },
  onLoad(options) {
    const session = requireSession();
    if (!session) return;
    if (!hasPermission(session.user, 'employee:transfer')) {
      wx.showToast({ title: '无转岗权限', icon: 'none' });
      setTimeout(() => wx.navigateBack(), 1200);
      return;
    }
    this.setData({
      employeeId: options.id || '',
      effectiveDate: new Date().toISOString().slice(0, 10),
      scopeRequiresProject: Number(session.user.dataScope) === 5
    });
    this.loadPage();
  },
  async loadPage() {
    try {
      const [bootstrap, detail] = await Promise.all([
        request({ url: '/bootstrap' }), request({ url: `/employees/${this.data.employeeId}` })
      ]);
      const customers = bootstrap.customers || [];
      const projects = bootstrap.projects || [];
      const positions = bootstrap.positions || [];
      const employee = detail.basicInfo || {};
      const currentCustomerId = Number(employee.customerId || 0);
      const currentProjectId = Number(employee.projectId || 0);
      const currentPositionId = Number(employee.positionId || 0);
      const customerIndex = customers.findIndex(item => Number(item.id) === currentCustomerId);
      const customerProjects = projects.filter(item => Number(item.customerId) === currentCustomerId);
      this.setData({
        employee, customers, projects: customerProjects, allProjects: projects, positions,
        customerNames: customers.map(item => item.customerName),
        projectNames: customerProjects.map(item => item.projectName),
        positionNames: positions.map(item => item.positionName),
        currentCustomerId,
        currentProjectId,
        currentPositionId,
        customerIndex,
        projectIndex: customerProjects.findIndex(item => Number(item.id) === currentProjectId),
        positionIndex: positions.findIndex(item => Number(item.id) === currentPositionId),
        projectRequired: this.data.scopeRequiresProject || Boolean(currentProjectId),
        loading: false,
        error: ''
      });
    } catch (error) {
      this.setData({ loading: false, error: error.message });
      wx.showToast({ title: error.message, icon: 'none' });
    }
  },
  onCustomer(event) {
    const customerIndex = Number(event.detail.value);
    const customerId = this.data.customers[customerIndex]?.id;
    const projects = this.data.allProjects.filter(item => Number(item.customerId) === Number(customerId));
    const sameCustomer = Number(customerId) === Number(this.data.currentCustomerId);
    const projectIndex = sameCustomer
      ? projects.findIndex(item => Number(item.id) === Number(this.data.currentProjectId))
      : -1;
    this.setData({
      customerIndex,
      projects,
      projectNames: projects.map(item => item.projectName),
      projectIndex,
      projectRequired: this.data.scopeRequiresProject || !sameCustomer || Boolean(this.data.currentProjectId),
      error: ''
    });
  },
  onProject(event) { this.setData({ projectIndex: Number(event.detail.value) }); },
  onPosition(event) { this.setData({ positionIndex: Number(event.detail.value) }); },
  onDate(event) { this.setData({ effectiveDate: event.detail.value }); },
  onRemark(event) { this.setData({ remark: event.detail.value }); },
  async submit() {
    if (this.data.customerIndex < 0 || this.data.positionIndex < 0) return wx.showToast({ title: '请选择客户和岗位', icon: 'none' });
    if (this.data.projectRequired && this.data.projectIndex < 0) return wx.showToast({ title: '请选择目标项目', icon: 'none' });
    if (!this.data.effectiveDate) return wx.showToast({ title: '请选择生效日期', icon: 'none' });
    this.setData({ submitting: true, error: '' });
    try {
      const result = await request({
        url: `/employees/${this.data.employeeId}/job-transfer`, method: 'POST',
        data: {
          newCustomerId: this.data.customers[this.data.customerIndex].id,
          newProjectId: this.data.projectIndex >= 0 ? this.data.projects[this.data.projectIndex].id : null,
          newPositionId: this.data.positions[this.data.positionIndex].id,
          effectiveDate: this.data.effectiveDate,
          remark: this.data.remark.trim() || null
        }
      });
      wx.showToast({ title: result.changeStatus ? '已提交待接收' : '转岗成功', icon: 'success' });
      markDirty('employees', 'home', 'advances');
      setTimeout(() => wx.navigateBack(), 400);
    } catch (error) {
      this.setData({ submitting: false, error: error.message });
      wx.showToast({ title: error.message, icon: 'none' });
    }
  }
});
