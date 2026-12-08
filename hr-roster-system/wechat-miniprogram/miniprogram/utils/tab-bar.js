// 自定义底部菜单在每个 tab 页面都有独立实例，页面显示时主动同步当前页。
function syncTabBar(page, selected) {
  if (!page || typeof page.getTabBar !== 'function') return;
  const tabBar = page.getTabBar();
  if (!tabBar || typeof tabBar.setData !== 'function') return;
  // tab 页面会复用独立的自定义菜单实例。账号从管理端切换为员工端时，
  // 必须先刷新菜单角色，再判断选中序号，否则相同序号会让旧管理菜单被错误保留。
  if (typeof tabBar.syncAccountTabs === 'function') tabBar.syncAccountTabs();
  if (tabBar.data.selected === selected && !tabBar.data.switching) return;
  tabBar.setData({ selected, switching: false });
}

module.exports = { syncTabBar };
