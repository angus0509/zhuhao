function money(value) {
  return `¥${Number(value || 0).toFixed(2)}`;
}

function dateText(value) {
  return value ? String(value).slice(0, 10) : '-';
}

function roleNames(user) {
  return (user?.roles || []).map(item => item.roleName).join('、') || '普通用户';
}

module.exports = { money, dateText, roleNames };
