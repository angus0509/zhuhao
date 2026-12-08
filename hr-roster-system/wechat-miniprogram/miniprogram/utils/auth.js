const TOKEN_KEY = 'youyi_hr_token';
const USER_KEY = 'youyi_hr_user';
const REMEMBERED_MANAGER_LOGIN_KEY = 'youyi_hr_manager_remembered_login';
const PENDING_DESTINATION_KEY = 'youyi_hr_pending_destination';
const ALLOWED_PENDING_DESTINATIONS = new Set(['/pages/payroll/index']);
const ROLE_SCOPED_KEYS = ['onsite_customer_id', 'onsite_employee_stage'];

function getSession() {
  const token = wx.getStorageSync(TOKEN_KEY);
  const user = wx.getStorageSync(USER_KEY);
  return token && user ? { token, user } : null;
}

function sessionIdentity(session) {
  const user = session?.user || {};
  return [user.accountType || '', Number(user.companyId || 0), Number(user.id || 0), Number(user.employeeId || 0)].join(':');
}

function clearRoleScopedState() {
  ROLE_SCOPED_KEYS.forEach(key => wx.removeStorageSync(key));
}

function saveSession(session) {
  const previous = getSession();
  if (previous && sessionIdentity(previous) !== sessionIdentity(session)) clearRoleScopedState();
  wx.setStorageSync(TOKEN_KEY, session.token);
  wx.setStorageSync(USER_KEY, session.user);
  if (session.user?.accountType === 'MANAGER' && session.refreshToken && session.refreshExpiresAt) {
    wx.setStorageSync(REMEMBERED_MANAGER_LOGIN_KEY, {
      refreshToken: session.refreshToken,
      refreshExpiresAt: session.refreshExpiresAt,
      username: String(session.user.username || ''),
      realName: String(session.user.realName || session.user.username || '')
    });
  }
}

function clearSession() {
  wx.removeStorageSync(TOKEN_KEY);
  wx.removeStorageSync(USER_KEY);
  clearRoleScopedState();
}

function getRememberedManagerLogin() {
  const value = wx.getStorageSync(REMEMBERED_MANAGER_LOGIN_KEY);
  if (!value || typeof value !== 'object' || !value.refreshToken || !value.username) return null;
  const expiresAt = new Date(String(value.refreshExpiresAt || '').replace(' ', 'T'));
  if (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) {
    wx.removeStorageSync(REMEMBERED_MANAGER_LOGIN_KEY);
    return null;
  }
  return {
    refreshToken: String(value.refreshToken),
    refreshExpiresAt: String(value.refreshExpiresAt),
    username: String(value.username),
    realName: String(value.realName || value.username)
  };
}

function clearRememberedManagerLogin() {
  wx.removeStorageSync(REMEMBERED_MANAGER_LOGIN_KEY);
}

function setPendingDestination(destination) {
  const value = String(destination || '');
  if (!ALLOWED_PENDING_DESTINATIONS.has(value)) return false;
  wx.setStorageSync(PENDING_DESTINATION_KEY, value);
  return true;
}

function consumePendingDestination() {
  const value = String(wx.getStorageSync(PENDING_DESTINATION_KEY) || '');
  wx.removeStorageSync(PENDING_DESTINATION_KEY);
  return ALLOWED_PENDING_DESTINATIONS.has(value) ? value : '';
}

function isEmployeeSession(session) {
  return session?.user?.accountType === 'EMPLOYEE' && Number(session?.user?.employeeId) > 0;
}

function clearSessionAndRedirectToLogin() {
  clearSession();
  if (typeof getApp === 'function') {
    const app = getApp();
    if (app && typeof app.setSession === 'function') app.setSession(null);
    else if (app?.globalData) app.globalData.session = null;
  }
  wx.reLaunch({ url: '/pages/login/index' });
}

function requireSession() {
  const session = getSession();
  if (!session) {
    clearSessionAndRedirectToLogin();
    return null;
  }
  return session;
}

function requireManagerSession() {
  const session = requireSession();
  if (!session) return null;
  if (isEmployeeSession(session)) {
    wx.showToast({ title: '员工账号仅可访问员工端', icon: 'none', duration: 2200 });
    wx.switchTab({ url: '/pages/home/index' });
    return null;
  }
  return session;
}

function hasPermission(user, permissionCode) {
  const roles = user?.roles || [];
  if (roles.some(role => role.roleCode === 'company_admin')) return true;
  return (user?.permissions || []).includes(permissionCode);
}

module.exports = {
  getSession,
  saveSession,
  clearSession,
  getRememberedManagerLogin,
  clearRememberedManagerLogin,
  isEmployeeSession,
  setPendingDestination,
  consumePendingDestination,
  clearSessionAndRedirectToLogin,
  requireSession,
  requireManagerSession,
  hasPermission
};
