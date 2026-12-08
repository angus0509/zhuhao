const request = require('../../utils/request');
const {
  saveSession,
  getSession,
  isEmployeeSession,
  consumePendingDestination,
  getRememberedManagerLogin,
  clearRememberedManagerLogin
} = require('../../utils/auth');
const { COMPANY_ID } = require('../../config/env');
const { consumeAuthMessage } = require('../../utils/feedback');

function getWechatLoginCode() {
  return new Promise((resolve, reject) => {
    wx.login({
      success(result) {
        if (result && result.code) {
          resolve(result.code);
          return;
        }
        reject(new Error('快捷登录凭证获取失败'));
      },
      fail() {
        reject(new Error('快捷登录暂时不可用，请稍后重试'));
      }
    });
  });
}

Page({
  data: {
    loginMode: 'employee',
    employeeStep: 'quick',
    employeeLoading: false,
    smsPhone: '',
    smsCode: '',
    smsSending: false,
    smsLoggingIn: false,
    smsCountdown: 0,
    username: '',
    password: '',
    rememberLogin: true,
    rememberedManagerName: '',
    rememberedLoginLoading: false,
    loading: false,
    error: ''
  },

  onLoad() {
    const authMessage = consumeAuthMessage();
    if (authMessage) this.setData({ error: authMessage });
    if (getSession()) {
      wx.switchTab({ url: '/pages/home/index' });
      return;
    }
    const remembered = getRememberedManagerLogin();
    if (remembered) {
      this._rememberedManagerLogin = remembered;
      this.setData({
        loginMode: 'manager',
        username: remembered.username,
        rememberedManagerName: remembered.realName || remembered.username,
        rememberLogin: true
      });
    }
  },

  onUnload() {
    if (this._smsTimer) clearInterval(this._smsTimer);
    this._smsTimer = null;
  },

  switchLoginMode(event) {
    const loginMode = event.currentTarget.dataset.mode === 'manager' ? 'manager' : 'employee';
    if (this.data.employeeLoading || this.data.loading) return;
    this.setData({ loginMode, error: '' });
  },

  onUsername(event) {
    this.setData({ username: event.detail.value, error: '' });
  },

  onPassword(event) {
    this.setData({ password: event.detail.value, error: '' });
  },

  onRememberLoginChange(event) {
    this.setData({ rememberLogin: Array.isArray(event.detail.value) && event.detail.value.includes('remember') });
  },

  onSmsPhone(event) {
    this.setData({ smsPhone: String(event.detail.value || '').replace(/\D/g, '').slice(0, 11), error: '' });
  },

  onSmsCode(event) {
    this.setData({ smsCode: String(event.detail.value || '').replace(/\D/g, '').slice(0, 6), error: '' });
  },

  enterHome(session) {
    if (!session || !session.token || !session.user) {
      throw new Error('登录信息不完整，请重新登录');
    }
    saveSession(session);
    getApp().setSession(session);
    const destination = consumePendingDestination();
    if (isEmployeeSession(session) && destination) {
      wx.switchTab({ url: destination });
      return;
    }
    wx.switchTab({ url: '/pages/home/index' });
  },

  startSmsCountdown(seconds) {
    if (this._smsTimer) clearInterval(this._smsTimer);
    this.setData({ smsCountdown: Number(seconds || 60) });
    this._smsTimer = setInterval(() => {
      const next = Math.max(0, Number(this.data.smsCountdown || 0) - 1);
      this.setData({ smsCountdown: next });
      if (!next && this._smsTimer) {
        clearInterval(this._smsTimer);
        this._smsTimer = null;
      }
    }, 1000);
  },

  async requestSmsCode() {
    if (this.data.smsSending) return;
    const phone = String(this.data.smsPhone || '');
    if (!/^1\d{10}$/.test(phone)) {
      this.setData({ error: '请输入正确的11位手机号' });
      return;
    }
    if (Number(this.data.smsCountdown || 0) > 0) return;
    this.setData({ smsSending: true, error: '' });
    try {
      const result = await request({
        url: '/auth/employee/sms-code', method: 'POST', auth: false,
        data: { companyId: COMPANY_ID, phone }
      });
      this.startSmsCountdown(Number(result?.retryAfterSeconds || 60));
      wx.showToast({ title: '如已登记，验证码将发送', icon: 'none' });
    } catch (error) {
      const message = error.businessCode === 'EMPLOYEE_PHONE_NOT_REGISTERED'
        ? '登记号码错误，请联系驻厂！'
        : (error.message || '验证码发送失败，请稍后重试');
      this.setData({ error: message });
    } finally {
      this.setData({ smsSending: false });
    }
  },

  async submitSmsLogin() {
    if (this.data.smsLoggingIn) return;
    const phone = String(this.data.smsPhone || '');
    const code = String(this.data.smsCode || '');
    if (!/^1\d{10}$/.test(phone)) {
      this.setData({ error: '请输入正确的11位手机号' });
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      this.setData({ error: '请输入6位短信验证码' });
      return;
    }
    this.setData({ smsLoggingIn: true, error: '' });
    try {
      const session = await request({
        url: '/auth/employee/sms-login', method: 'POST', auth: false,
        data: { companyId: COMPANY_ID, phone, code }
      });
      if (!isEmployeeSession(session)) throw new Error('未能确认员工身份，请联系驻厂或HR');
      this.enterHome(session);
    } catch (error) {
      this.setData({ error: error.message || '验证码登录失败' });
    } finally {
      this.setData({ smsLoggingIn: false });
    }
  },

  openEmployeeBind(context) {
    const app = getApp();
    app.globalData.employeeBindContext = context;
    wx.navigateTo({ url: '/pages/employee-bind/index' });
  },

  async onEmployeeWechatLogin() {
    if (this.data.employeeLoading) return;
    this.setData({ employeeLoading: true, error: '' });
    try {
      const loginCode = await getWechatLoginCode();
      const session = await request({
        url: '/auth/employee/wechat-login',
        method: 'POST',
        auth: false,
        data: { companyId: COMPANY_ID, loginCode }
      });
      if (!session?.user || session.user.accountType !== 'EMPLOYEE') {
        throw new Error('未能确认员工身份，请联系驻厂或HR');
      }
      this.enterHome(session);
    } catch (error) {
      const message = error.message || '员工登录失败，请稍后重试';
      if (error.businessCode === 'EMPLOYEE_PHONE_AUTH_REQUIRED') {
        this.setData({ employeeStep: 'phone', error: '' });
      } else {
        this.setData({ error: message });
      }
    } finally {
      this.setData({ employeeLoading: false });
    }
  },

  async onEmployeePhone(event) {
    if (this.data.employeeLoading) return;
    const phoneCode = event.detail && event.detail.code;
    if (!phoneCode) {
      this.setData({ error: '需要授权手机号才能匹配员工档案' });
      return;
    }

    this.setData({ employeeLoading: true, error: '' });
    try {
      const loginCode = await getWechatLoginCode();
      const result = await request({
        url: '/auth/employee/wechat-login',
        method: 'POST',
        auth: false,
        data: { companyId: COMPANY_ID, loginCode, phoneCode }
      });
      if (result && result.user && result.user.accountType === 'EMPLOYEE') {
        this.enterHome(result);
        return;
      }
      if (!result || !result.needIdentityVerify || !result.bindTicket) {
        throw new Error('未能确认员工身份，请联系驻厂或HR');
      }
      this.openEmployeeBind({
        mode: 'phone',
        bindTicket: result.bindTicket,
        maskedName: result.maskedName || ''
      });
    } catch (error) {
      this.setData({ error: error.message || '员工登录失败，请稍后重试' });
    } finally {
      this.setData({ employeeLoading: false });
    }
  },

  async onEmployeeBindCode() {
    if (this.data.employeeLoading) return;
    this.setData({ employeeLoading: true, error: '' });
    try {
      const loginCode = await getWechatLoginCode();
      this.openEmployeeBind({ mode: 'code', loginCode });
    } catch (error) {
      this.setData({ error: error.message || '快捷登录暂时不可用，请稍后重试' });
    } finally {
      this.setData({ employeeLoading: false });
    }
  },

  async submitManagerLogin() {
    if (this.data.loading) return;
    const username = this.data.username.trim();
    const password = this.data.password;
    if (!username || !password) {
      this.setData({ error: '请输入账号和密码' });
      return;
    }
    this.setData({ loading: true, error: '' });
    try {
      const session = await request({
        url: '/auth/login',
        method: 'POST',
        auth: false,
        data: { companyId: COMPANY_ID, username, password, rememberLogin: this.data.rememberLogin }
      });
      if (!this.data.rememberLogin) clearRememberedManagerLogin();
      this.enterHome(session);
    } catch (error) {
      this.setData({ error: error.message });
    } finally {
      this.setData({ loading: false });
    }
  },

  async submitRememberedManagerLogin() {
    if (this.data.rememberedLoginLoading) return;
    const remembered = this._rememberedManagerLogin || getRememberedManagerLogin();
    if (!remembered?.refreshToken) {
      this.setData({ rememberedManagerName: '', error: '一键登录已失效，请输入账号和密码' });
      return;
    }
    this.setData({ rememberedLoginLoading: true, error: '' });
    try {
      const session = await request({
        url: '/auth/refresh',
        method: 'POST',
        auth: false,
        data: { companyId: COMPANY_ID, refreshToken: remembered.refreshToken }
      });
      this._rememberedManagerLogin = {
        refreshToken: session.refreshToken,
        refreshExpiresAt: session.refreshExpiresAt,
        username: session.user?.username || remembered.username,
        realName: session.user?.realName || remembered.realName
      };
      this.enterHome(session);
    } catch (error) {
      clearRememberedManagerLogin();
      this._rememberedManagerLogin = null;
      this.setData({
        rememberedManagerName: '',
        error: error.message || '一键登录已失效，请输入账号和密码'
      });
    } finally {
      this.setData({ rememberedLoginLoading: false });
    }
  }
});
