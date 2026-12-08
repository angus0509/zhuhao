const request = require('../../utils/request');
const { saveSession } = require('../../utils/auth');

Page({
  data: {
    mode: 'phone',
    maskedName: '',
    name: '',
    idCardLast6: '',
    bindCode: '',
    bindTicket: '',
    loginCode: '',
    loading: false,
    error: ''
  },

  onLoad() {
    const app = getApp();
    const context = app.globalData.employeeBindContext;
    app.globalData.employeeBindContext = null;
    if (!context || (context.mode !== 'phone' && context.mode !== 'code')) {
      wx.showToast({ title: '绑定信息已失效，请重新登录', icon: 'none' });
      wx.reLaunch({ url: '/pages/login/index' });
      return;
    }
    this.setData({
      mode: context.mode,
      maskedName: context.maskedName || '',
      bindTicket: context.bindTicket || '',
      loginCode: context.loginCode || ''
    });
  },

  onName(event) {
    this.setData({ name: event.detail.value, error: '' });
  },

  onIdCardLast6(event) {
    const value = String(event.detail.value || '').replace(/\s/g, '').slice(0, 6).toUpperCase();
    this.setData({ idCardLast6: value, error: '' });
  },

  onBindCode(event) {
    const value = String(event.detail.value || '').replace(/\D/g, '').slice(0, 6);
    this.setData({ bindCode: value, error: '' });
  },

  validate() {
    if (this.data.mode === 'phone' && !/^[0-9A-Z]{6}$/.test(this.data.idCardLast6)) return '请输入身份证后六位';
    if (this.data.mode === 'code') {
      if (!this.data.name.trim()) return '请输入员工姓名';
      if (!/^\d{6}$/.test(this.data.bindCode)) return '请输入六位一次性绑定码';
    }
    return '';
  },

  finishBinding(session) {
    if (!session || !session.token || session.user?.accountType !== 'EMPLOYEE') {
      throw new Error('员工登录信息不完整，请重新绑定');
    }
    saveSession(session);
    getApp().setSession(session);
    wx.switchTab({ url: '/pages/home/index' });
  },

  async submit() {
    if (this.data.loading) return;
    const error = this.validate();
    if (error) {
      this.setData({ error });
      return;
    }

    this.setData({ loading: true, error: '' });
    try {
      const isPhoneMode = this.data.mode === 'phone';
      const session = await request({
        url: isPhoneMode ? '/auth/employee/bind-phone' : '/auth/employee/bind-code',
        method: 'POST',
        auth: false,
        data: isPhoneMode
          ? {
            bindTicket: this.data.bindTicket,
            idCardLast6: this.data.idCardLast6
          }
          : {
            loginCode: this.data.loginCode,
            name: this.data.name.trim(),
            bindCode: this.data.bindCode
          }
      });
      this.finishBinding(session);
    } catch (requestError) {
      this.setData({ error: requestError.message || '绑定失败，请稍后重试' });
    } finally {
      this.setData({ loading: false });
    }
  },

  cancel() {
    if (this.data.loading) return;
    wx.reLaunch({ url: '/pages/login/index' });
  }
});
