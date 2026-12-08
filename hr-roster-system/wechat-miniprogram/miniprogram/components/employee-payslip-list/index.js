const request = require('../../utils/request');

function moneyText(value) {
  const amount = Number(value || 0);
  return `¥${amount.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
}

function yearOptions() {
  const currentYear = new Date().getFullYear();
  return Array.from({ length: 5 }, (_, index) => String(currentYear - index));
}

function monthOptions() {
  return ['全部月份'].concat(
    Array.from({ length: 12 }, (_, index) => `${String(index + 1).padStart(2, '0')}月`)
  );
}

function periodText(year, monthIndex) {
  return monthIndex > 0 ? `${year}年${String(monthIndex).padStart(2, '0')}月` : `${year}年`;
}

function statusTone(status) {
  return {
    待查看: 'new',
    待签字: 'warning',
    已签收: 'success',
    有异议: 'danger'
  }[status] || 'new';
}

function formatPayslip(item) {
  return {
    ...item,
    netAmountText: moneyText(item.netAmount),
    projectName: item.projectName || '未关联项目',
    statusTone: statusTone(item.displayStatus)
  };
}

Component({
  data: {
    years: yearOptions(),
    yearIndex: 0,
    selectedYear: String(new Date().getFullYear()),
    months: monthOptions(),
    monthIndex: 0,
    selectedMonth: '',
    selectedMonthLabel: '全部月份',
    emptyPeriodText: `${new Date().getFullYear()}年`,
    loading: true,
    loadingMore: false,
    error: '',
    payslips: [],
    page: 1,
    pageSize: 20,
    total: 0,
    hasMore: false
  },

  lifetimes: {
    attached() {
      this.loadFirstPage();
    }
  },

  methods: {
    refresh() {
      return this.loadFirstPage();
    },

    async loadFirstPage() {
      this.setData({ loading: true, error: '', page: 1 });
      try {
        const data = await this.fetchPage(1);
        const payslips = (data.list || []).map(formatPayslip);
        this.setData({
          payslips,
          page: Number(data.page || 1),
          pageSize: Number(data.pageSize || 20),
          total: Number(data.total || 0),
          hasMore: payslips.length < Number(data.total || 0)
        });
      } catch (error) {
        this.setData({ error: error.message || '工资条加载失败' });
      } finally {
        this.setData({ loading: false });
      }
    },

    fetchPage(page) {
      const year = encodeURIComponent(this.data.selectedYear);
      const monthQuery = this.data.selectedMonth
        ? `&month=${encodeURIComponent(this.data.selectedMonth)}`
        : '';
      return request({
        url: `/me/payslips?year=${year}${monthQuery}&page=${page}&pageSize=${this.data.pageSize}`
      });
    },

    async loadMore() {
      if (this.data.loadingMore || !this.data.hasMore) return;
      this.setData({ loadingMore: true });
      try {
        const nextPage = this.data.page + 1;
        const data = await this.fetchPage(nextPage);
        const incoming = (data.list || []).map(formatPayslip);
        const payslips = this.data.payslips.concat(incoming);
        this.setData({
          payslips,
          page: Number(data.page || nextPage),
          total: Number(data.total || this.data.total),
          hasMore: payslips.length < Number(data.total || this.data.total)
        });
      } catch (error) {
        wx.showToast({ title: error.message || '加载失败', icon: 'none' });
      } finally {
        this.setData({ loadingMore: false });
      }
    },

    changeYear(event) {
      const yearIndex = Number(event.detail.value || 0);
      this.setData({
        yearIndex,
        selectedYear: this.data.years[yearIndex],
        monthIndex: 0,
        selectedMonth: '',
        selectedMonthLabel: '全部月份',
        emptyPeriodText: periodText(this.data.years[yearIndex], 0)
      });
      return this.loadFirstPage();
    },

    changeMonth(event) {
      const monthIndex = Number(event.detail.value || 0);
      const monthNumber = monthIndex > 0 ? String(monthIndex).padStart(2, '0') : '';
      this.setData({
        monthIndex,
        selectedMonth: monthNumber ? `${this.data.selectedYear}-${monthNumber}` : '',
        selectedMonthLabel: this.data.months[monthIndex] || '全部月份',
        emptyPeriodText: periodText(this.data.selectedYear, monthIndex)
      });
      return this.loadFirstPage();
    },

    openDetail(event) {
      const id = Number(event.currentTarget.dataset.id || 0);
      if (!id) return;
      wx.navigateTo({ url: `/pages/my-payslips/detail/index?id=${id}` });
    }
  }
});
