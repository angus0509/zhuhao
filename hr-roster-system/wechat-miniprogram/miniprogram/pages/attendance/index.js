const request = require('../../utils/request');
const { requireSession } = require('../../utils/auth');

Page({
  data: { loading: true, submitting: false, today: null, month: '', monthRows: [], error: '' },
  onShow() { this.load(); },
  async load() {
    if (!requireSession()) return;
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    this.setData({ loading: true, error: '', month });
    try {
      const [today, monthData] = await Promise.all([
        request({ url: '/employee/attendance/today' }),
        request({ url: `/employee/attendance/month?month=${month}` })
      ]);
      this.setData({ today, monthRows: monthData.list || [] });
    } catch (error) { this.setData({ error: error.message || '考勤加载失败' }); }
    finally { this.setData({ loading: false }); }
  },
  async punch(event) {
    if (this.data.submitting) return;
    const punchType = event.currentTarget.dataset.type;
    const clientRequestId = `wx_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    this.setData({ submitting: true, error: '' });
    try {
      const location = await new Promise(resolve => wx.getLocation({ type: 'gcj02', isHighAccuracy: true, highAccuracyExpireTime: 4000, success: result => resolve({ latitude: result.latitude, longitude: result.longitude, accuracy: result.accuracy }), fail: error => resolve({ failed: true, reason: error.errMsg || '定位失败' }) }));
      const result = await request({ url: '/employee/attendance/punch', method: 'POST', data: { punchType, clientRequestId, source: 'WECHAT', location } });
      const abnormal = ['OUTSIDE', 'LOW_ACCURACY', 'LOCATION_FAILED'].includes(result.geofenceStatus);
      wx.showToast({ title: abnormal ? '已打卡，位置待审核' : '打卡成功', icon: abnormal ? 'none' : 'success' });
      await this.load();
    }
    catch (error) { this.setData({ error: error.message || '打卡失败' }); }
    finally { this.setData({ submitting: false }); }
  }
});
