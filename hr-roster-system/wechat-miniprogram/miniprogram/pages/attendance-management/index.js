const request = require('../../utils/request');
const { requireManagerSession, hasPermission } = require('../../utils/auth');

function dateText(value = new Date()) {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function hoursText(minutes) {
  const value = Number(minutes || 0);
  return `${Math.floor(value / 60)}小时${value % 60}分`;
}

function statusText(status) {
  return ({
    NORMAL: '正常', LATE: '迟到', EARLY_LEAVE: '早退',
    MISSING_PUNCH: '缺卡', ABSENT: '旷工', REST: '休息'
  })[status] || status || '待计算';
}

function geofenceText(status) {
  return ({
    INSIDE: '围栏内', OUTSIDE: '围栏外', LOW_ACCURACY: '定位精度不足',
    LOCATION_FAILED: '定位失败', NO_FENCE: '未配置围栏'
  })[status] || '-';
}

Page({
  data: {
    loading: true,
    error: '',
    date: '',
    month: '',
    projects: [],
    projectNames: [],
    projectIndex: 0,
    projectId: 0,
    projectLabel: '',
    dailyRows: [],
    monthlyRows: [],
    correctionRows: [],
    activeView: 'daily',
    canReview: false
  },

  onShow() {
    const session = requireManagerSession();
    if (!session) return Promise.resolve();
    if (!hasPermission(session.user, 'attendance:view')) {
      this.setData({ loading: false, error: '当前账号没有考勤查看权限' });
      return Promise.resolve();
    }
    const date = this.data.date || dateText();
    this.setData({ date, month: this.data.month || date.slice(0, 7), canReview: hasPermission(session.user, 'attendance:review') });
    return this.loadProjects();
  },

  onPullDownRefresh() {
    return this.loadProjects().finally(() => wx.stopPullDownRefresh());
  },

  async loadProjects() {
    this.setData({ loading: true, error: '' });
    try {
      const data = await request({ url: '/attendance/projects' });
      const projects = data.list || [];
      if (!projects.length) {
        this.setData({ loading: false, projects: [], projectNames: [], projectId: 0, projectLabel: '', error: '当前账号暂无授权项目' });
        return;
      }
      const currentIndex = projects.findIndex(item => Number(item.projectId) === Number(this.data.projectId));
      const projectIndex = currentIndex >= 0 ? currentIndex : 0;
      const selected = projects[projectIndex];
      this.setData({
        projects,
        projectNames: projects.map(item => `${item.customerName} / ${item.projectName}`),
        projectIndex,
        projectId: Number(selected.projectId),
        projectLabel: `${selected.customerName} / ${selected.projectName}`
      });
      await this.loadData();
    } catch (error) {
      this.setData({ loading: false, error: error.message || '授权项目加载失败' });
    }
  },

  async loadData() {
    if (!this.data.projectId) return;
    this.setData({ loading: true, error: '' });
    try {
      const projectId = encodeURIComponent(this.data.projectId);
      const tasks = [
        request({ url: `/attendance/daily?projectId=${projectId}&date=${encodeURIComponent(this.data.date)}` }),
        request({ url: `/attendance/monthly?projectId=${projectId}&month=${encodeURIComponent(this.data.month)}` })
      ];
      if (this.data.canReview) tasks.push(request({ url: `/attendance/corrections?status=PENDING&projectId=${projectId}` }));
      const [daily, monthly, corrections] = await Promise.all(tasks);
      this.setData({
        dailyRows: (daily.list || []).map(item => ({ ...item, workedText: hoursText(item.workedMinutes), statusText: statusText(item.resultStatus), geofenceText: geofenceText(item.geofenceStatus), abnormal: ['MISSING_PUNCH', 'ABSENT', 'LATE', 'EARLY_LEAVE'].includes(item.resultStatus) || ['OUTSIDE', 'LOW_ACCURACY', 'LOCATION_FAILED'].includes(item.geofenceStatus) })),
        monthlyRows: (monthly.list || []).map(item => ({ ...item, normalText: hoursText(item.approvedNormalMinutes), overtimeText: hoursText(item.approvedOvertimeMinutes) })),
        correctionRows: corrections?.list || []
      });
    } catch (error) {
      this.setData({ error: error.message || '考勤数据加载失败' });
    } finally {
      this.setData({ loading: false });
    }
  },

  changeView(event) {
    this.setData({ activeView: event.currentTarget.dataset.view });
  },

  changeProject(event) {
    const projectIndex = Number(event.detail.value || 0);
    const selected = this.data.projects[projectIndex];
    if (!selected) return Promise.resolve();
    this.setData({
      projectIndex,
      projectId: Number(selected.projectId),
      projectLabel: `${selected.customerName} / ${selected.projectName}`
    });
    return this.loadData();
  },

  changeDate(event) {
    this.setData({ date: event.detail.value });
    this.loadData();
  },

  changeMonth(event) {
    this.setData({ month: event.detail.value });
    this.loadData();
  },

  async reviewCorrection(event) {
    if (!this.data.canReview || !this.data.projectId) return;
    const id = Number(event.currentTarget.dataset.id || 0);
    const action = event.currentTarget.dataset.action;
    if (!id || !['APPROVE', 'REJECT'].includes(action)) return;
    const confirmed = await new Promise(resolve => wx.showModal({
      title: action === 'APPROVE' ? '通过异常申请' : '驳回异常申请',
      content: '确认后将记录审核结果。',
      confirmText: action === 'APPROVE' ? '通过' : '驳回',
      success: result => resolve(Boolean(result.confirm)),
      fail: () => resolve(false)
    }));
    if (!confirmed) return;
    try {
      await request({
        url: `/attendance/corrections/${id}/review`,
        method: 'PUT',
        data: { action, projectId: this.data.projectId, reviewComment: '小程序考勤审核' }
      });
      wx.showToast({ title: '审核结果已保存', icon: 'success' });
      await this.loadData();
    } catch (error) {
      wx.showToast({ title: error.message || '审核失败', icon: 'none' });
    }
  }
});
