const request = require('../../utils/request');
const { requireManagerSession, hasPermission } = require('../../utils/auth');
const { markDirty } = require('../../utils/page-refresh');
const { showOperationError, navigateWithFeedback } = require('../../utils/feedback');

const TASK_META = {
  ARRIVAL: { kind: 'lifecycle', kindLabel: '确认到岗', actionText: '确认入职' },
  DOCUMENT: { kind: 'lifecycle', kindLabel: '员工资料', actionText: '补充资料' },
  OFFBOARD: { kind: 'lifecycle', kindLabel: '离职交接', actionText: '继续交接' },
  TRANSFER_ACCEPTANCE: { kind: 'lifecycle', kindLabel: '转岗接收', actionText: '处理转岗' }
};

Page({
  data: {
    loading: true,
    error: '',
    partialWarning: '',
    mode: 'operations',
    requestedTaskType: '',
    pageTitle: '驻厂待办',
    allItems: [],
    items: [],
    canUpdate: false,
    canResign: false,
    canTransfer: false
  },

  onLoad(options) {
    const mode = 'operations';
    const requestedTaskType = TASK_META[options.taskType] ? options.taskType : '';
    const requestedTitle = requestedTaskType ? TASK_META[requestedTaskType].kindLabel : '';
    this.setData({
      mode,
      requestedTaskType,
      pageTitle: requestedTitle || '驻厂待办'
    });
    wx.setNavigationBarTitle({ title: this.data.pageTitle });
  },

  onShow() {
    const session = requireManagerSession();
    if (!session) return;
    this.setData({
      canUpdate: hasPermission(session.user, 'employee:update'),
      canResign: hasPermission(session.user, 'employee:resign'),
      canTransfer: hasPermission(session.user, 'employee:transfer')
    });
    this.loadData();
  },

  onPullDownRefresh() {
    this.loadData().finally(() => wx.stopPullDownRefresh());
  },

  async loadData() {
    this.setData({ loading: true, error: '', partialWarning: '' });
    try {
      const taskGroups = await Promise.all([
        request({ url: '/work-tasks?taskStatus=0' }),
        request({ url: '/work-tasks?taskStatus=1' })
      ]);
      const tasks = [...(taskGroups[0] || []), ...(taskGroups[1] || [])];
      const items = [];
      const keys = new Set();
      tasks.filter(item => {
        if (!TASK_META[item.taskType]) return false;
        if (this.data.requestedTaskType) return item.taskType === this.data.requestedTaskType;
        return this.data.mode === 'operations';
      }).forEach(item => {
        const meta = TASK_META[item.taskType];
        const kind = meta.kind;
        const key = `${item.employeeId}:${kind}`;
        if (keys.has(key)) return;
        keys.add(key);
        items.push({
          id: `task-${item.id}`,
          taskId: item.id,
          taskStatus: item.taskStatus,
          employeeId: item.employeeId,
          employeeName: item.employeeName,
          avatarText: String(item.employeeName || '员').slice(0, 1),
          customerName: item.customerName,
          projectName: item.targetProjectName,
          positionName: item.positionName,
          kind,
          kindLabel: meta.kindLabel,
          taskType: item.taskType,
          sourceId: item.sourceId,
          title: item.taskTitle,
          content: item.taskContent || item.taskTypeName,
          riskLevel: Number(item.riskLevel || 1),
          statusTone: Number(item.riskLevel) === 3 ? 'danger' : Number(item.taskStatus) === 1 ? 'warning' : '',
          statusText: Number(item.taskStatus) === 1 ? '处理中' : '待处理',
          actionText: meta.actionText
        });
      });
      this.setData({
        allItems: items,
        items,
        partialWarning: ''
      });
    } catch (error) {
      this.setData({ error: error.message });
    } finally {
      this.setData({ loading: false });
    }
  },

  async handleItem(event) {
    const item = this.data.items[Number(event.currentTarget.dataset.index)];
    if (!item?.employeeId) return;
    if (item.taskId && Number(item.taskStatus) === 0 && this.data.canUpdate) {
      // 状态更新与页面跳转并行，避免现场人员点击后等待网络往返。
      request({ url: `/work-tasks/${item.taskId}/start`, method: 'PUT', data: {} })
        .then(() => markDirty('home'))
        .catch(error => showOperationError(error, '待办状态更新失败'));
    }
    if (item.taskType === 'ARRIVAL' && this.data.canUpdate) {
      navigateWithFeedback('navigateTo', `/pages/employees/onboard/index?id=${item.employeeId}`, '打开入职确认页面失败');
      return;
    }
    if (item.taskType === 'DOCUMENT' && this.data.canUpdate) {
      navigateWithFeedback('navigateTo', `/pages/employees/add/index?id=${item.employeeId}`, '打开员工编辑页面失败');
      return;
    }
    if (item.taskType === 'OFFBOARD' && this.data.canResign) {
      navigateWithFeedback('navigateTo', `/pages/employees/resign/index?id=${item.employeeId}`, '打开离职交接页面失败');
      return;
    }
    if (item.taskType === 'TRANSFER_ACCEPTANCE' && this.data.canTransfer && item.sourceId) {
      wx.setStorageSync('onsite_transfer_task', item);
      navigateWithFeedback('navigateTo', `/pages/employees/transfer-handle/index?changeId=${item.sourceId}`, '打开转岗接收页面失败');
      return;
    }
    wx.showToast({ title: '当前账号无直接处理权限，已打开员工档案', icon: 'none' });
    navigateWithFeedback('navigateTo', `/pages/employees/detail/index?id=${item.employeeId}`, '打开员工档案失败');
  },

  goEmployee(event) {
    navigateWithFeedback('navigateTo', `/pages/employees/detail/index?id=${event.currentTarget.dataset.id}`, '打开员工档案失败');
  }
});
