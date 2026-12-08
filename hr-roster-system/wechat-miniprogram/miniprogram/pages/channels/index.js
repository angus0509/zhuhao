const request = require('../../utils/request');
const { requireManagerSession, hasPermission } = require('../../utils/auth');

Page({
  data: {
    loading: true,
    error: '',
    keyword: '',
    channels: [],
    visibleChannels: [],
    selectedChannel: null,
    selectedEmployees: [],
    detailLoading: false,
    totalEmployees: 0,
    totalCustomers: 0,
    activeChannels: 0
  },

  onShow() {
    const session = requireManagerSession();
    if (!session) return;
    if (!hasPermission(session.user, 'employee:view')) {
      this.setData({ loading: false, error: '当前账号没有招聘渠道查看权限' });
      return;
    }
    this.loadChannels();
  },

  onPullDownRefresh() {
    this.loadChannels().finally(() => wx.stopPullDownRefresh());
  },

  async loadChannels() {
    this.setData({ loading: true, error: '' });
    try {
      const channels = await request({ url: '/recruitment-channels' });
      this.setData({
        channels,
        visibleChannels: channels,
        totalEmployees: channels.reduce((sum, item) => sum + Number(item.employeeCount || 0), 0),
        totalCustomers: new Set(channels.flatMap(item => String(item.customerNames || '').split('、').filter(Boolean))).size,
        activeChannels: channels.filter(item => Number(item.status) === 1).length
      });
    } catch (error) {
      this.setData({ error: error.message });
    } finally {
      this.setData({ loading: false });
    }
  },

  onKeyword(event) {
    const keyword = event.detail.value.trim();
    const visibleChannels = this.data.channels.filter(item => !keyword || [item.channelName, item.customerNames, item.employeeNames, item.feeModes].some(value => String(value || '').includes(keyword)));
    this.setData({ keyword, visibleChannels });
  },

  async openChannel(event) {
    const channelId = Number(event.currentTarget.dataset.id);
    this.setData({ detailLoading: true, selectedChannel: null, selectedEmployees: [] });
    try {
      const data = await request({ url: `/recruitment-channels/${channelId}/employees` });
      this.setData({ selectedChannel: data, selectedEmployees: data.rows || [] });
    } catch (error) {
      wx.showToast({ title: error.message, icon: 'none' });
    } finally {
      this.setData({ detailLoading: false });
    }
  },

  closeDetail() {
    this.setData({ selectedChannel: null, selectedEmployees: [] });
  },

  // 详情弹窗内部仅用于阻止点击事件冒泡，避免误触关闭弹窗。
  noop() {},

  goEmployee(event) {
    wx.navigateTo({ url: `/pages/employees/detail/index?id=${event.currentTarget.dataset.id}` });
  }
});
