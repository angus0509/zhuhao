const { getSession, isEmployeeSession } = require('../utils/auth');

const MANAGER_TABS = [
  { pagePath: '/pages/home/index', text: '工作台', mark: '工' },
  { pagePath: '/pages/employees/index', text: '驻厂', mark: '驻' },
  { pagePath: '/pages/advances/index', text: '预支', mark: '支' },
  { pagePath: '/pages/payroll/index', text: '工资条', mark: '薪' },
  { pagePath: '/pages/profile/index', text: '我的', mark: '我' }
];

const EMPLOYEE_TABS = [
  { pagePath: '/pages/home/index', text: '首页', mark: '首' },
  { pagePath: '/pages/payroll/index', text: '工资条', mark: '薪' },
  { pagePath: '/pages/profile/index', text: '我的', mark: '我' }
];

function getTabList(session) {
  return isEmployeeSession(session) ? EMPLOYEE_TABS : MANAGER_TABS;
}

Component({
  data: {
    selected: 0,
    switching: false,
    overlayVisible: false,
    accountType: 'MANAGER',
    list: MANAGER_TABS
  },

  observers: {
    'selected, accountType'(_selected, accountType) {
      if (accountType === 'EMPLOYEE' && !this.data.switching) this.syncSelected();
    }
  },

  lifetimes: {
    attached() {
      this.syncAccountTabs();
      this.syncSelected();
    }
  },

  pageLifetimes: {
    show() {
      this.syncAccountTabs();
      this.syncSelected();
    }
  },

  methods: {
    syncAccountTabs() {
      const session = getSession();
      const accountType = isEmployeeSession(session) ? 'EMPLOYEE' : 'MANAGER';
      if (accountType !== this.data.accountType) {
        this.setData({ accountType, list: getTabList(session) });
      }
    },

    syncSelected() {
      const pages = getCurrentPages();
      const route = pages.length ? pages[pages.length - 1].route : '';
      const activePath = route ? `/${route}` : '';
      const selected = this.data.list.findIndex(item => item.pagePath === activePath);
      if (selected >= 0 && selected !== this.data.selected) this.setData({ selected });
    },

    switchTab(event) {
      const index = Number(event.currentTarget.dataset.index);
      const item = this.data.list[index];
      if (!item || this.data.switching || index === this.data.selected) return;
      const previous = this.data.selected;
      // 立即显示目标页的稳定选中态；不是按压态，不增加整块背景或闪烁。
      this.setData({ selected: index, switching: true });
      wx.switchTab({
        url: item.pagePath,
        success: () => this.setData({ switching: false }),
        fail: () => this.setData({ selected: previous, switching: false })
      });
    }
  }
});

module.exports = { getTabList };
