const request = require('../../../utils/request');
const { uploadAttachment } = require('../../../utils/upload');
const { requireSession, hasPermission } = require('../../../utils/auth');
const { markDirty } = require('../../../utils/page-refresh');

const SIGN_STATUS_NAMES = ['未签', '已签'];
const SIGN_STATUS_VALUES = [0, 1];
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const ALLOWED_ATTACHMENT_EXTENSIONS = ['jpg', 'jpeg', 'png', 'pdf', 'doc', 'docx'];

function today() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

Page({
  data: {
    employeeId: '',
    loading: true,
    submitting: false,
    loadError: '',
    submitError: '',
    selectedAttachment: null,
    savedContractId: '',
    employee: {},
    signStatusNames: SIGN_STATUS_NAMES,
    signStatusIndex: 1,
    form: {
      contractDate: today()
    }
  },

  onLoad(options) {
    const session = requireSession();
    if (!session) return;
    wx.showModal({
      title: '功能已停用',
      content: '合同登记已停用，历史合同请在员工详情中查看。',
      showCancel: false,
      success: () => wx.navigateBack()
    });
    return;
    if (!hasPermission(session.user, 'contract:manage')) {
      wx.showToast({ title: '无劳动合同登记权限', icon: 'none' });
      setTimeout(() => wx.navigateBack(), 1200);
      return;
    }
    this.setData({ employeeId: options.id || '' });
    this.loadEmployee();
  },

  async loadEmployee() {
    this.setData({ loading: true, loadError: '' });
    try {
      const data = await request({ url: `/employees/${this.data.employeeId}` });
      const employee = data.basicInfo || {};
      this.setData({ employee, loading: false });
    } catch (error) {
      this.setData({ loading: false, loadError: error.message });
    }
  },

  chooseSignStatus(event) {
    this.setData({ signStatusIndex: Number(event.currentTarget.dataset.index), submitError: '' });
  },
  onContractDate(event) { this.setData({ 'form.contractDate': event.detail.value, submitError: '' }); },

  chooseAttachment() {
    if (this.data.submitting) return;
    wx.showActionSheet({
      itemList: ['拍摄或选择合同图片', '从微信文件中选择'],
      success: result => {
        if (result.tapIndex === 0) this.chooseContractImage();
        if (result.tapIndex === 1) this.chooseContractFile();
      }
    });
  },

  chooseContractImage() {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['camera', 'album'],
      success: result => {
        const file = result.tempFiles?.[0];
        if (file) this.setAttachment({ name: file.tempFilePath.split('/').pop() || '合同图片.jpg', path: file.tempFilePath, size: file.size || 0 });
      }
    });
  },

  chooseContractFile() {
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ALLOWED_ATTACHMENT_EXTENSIONS,
      success: result => {
        const file = result.tempFiles?.[0];
        if (file) this.setAttachment({ name: file.name || '合同附件', path: file.path, size: file.size || 0 });
      }
    });
  },

  setAttachment(file) {
    const extension = String(file.name || file.path || '').split('.').pop().toLowerCase();
    if (!ALLOWED_ATTACHMENT_EXTENSIONS.includes(extension)) {
      wx.showToast({ title: '仅支持图片、PDF和Word', icon: 'none' });
      return;
    }
    if (Number(file.size || 0) > MAX_ATTACHMENT_BYTES) {
      wx.showToast({ title: '附件不能超过10MB', icon: 'none' });
      return;
    }
    const size = Number(file.size || 0);
    this.setData({
      selectedAttachment: {
        ...file,
        size,
        sizeText: size ? `${(size / 1024 / 1024).toFixed(2)} MB` : '待上传'
      },
      submitError: ''
    });
  },

  clearAttachment() {
    if (!this.data.submitting) this.setData({ selectedAttachment: null, submitError: '' });
  },

  submit() {
    if (this.data.savedContractId) {
      if (!this.data.selectedAttachment) return wx.showToast({ title: '请选择需要重试上传的附件', icon: 'none' });
      this.uploadSavedContractAttachment();
      return;
    }
    const form = this.data.form;
    const signStatus = SIGN_STATUS_VALUES[this.data.signStatusIndex];
    if (!form.contractDate) return wx.showToast({ title: '请选择合同日期', icon: 'none' });
    if (signStatus === 1) {
      wx.showModal({
        title: '确认合同已签署',
        content: `确认 ${this.data.employee.name || '该员工'} 已实际完成劳动合同签署？保存后将关闭合同待办。`,
        success: result => { if (result.confirm) this.saveContract(); }
      });
      return;
    }
    this.saveContract();
  },

  async saveContract() {
    const form = this.data.form;
    const signStatus = SIGN_STATUS_VALUES[this.data.signStatusIndex];
    this.setData({ submitting: true, submitError: '' });
    try {
      const result = await request({
        url: `/employees/${this.data.employeeId}/contracts`,
        method: 'POST',
        data: { signStatus, contractDate: form.contractDate }
      });
      const contractId = result.contractId;
      if (this.data.selectedAttachment) {
        this.setData({ savedContractId: contractId });
        await this.uploadSavedContractAttachment(contractId);
        return;
      }
      this.finishSuccess('合同已登记');
    } catch (error) {
      this.setData({ submitting: false, submitError: error.message });
      wx.showToast({ title: error.message, icon: 'none' });
    }
  },

  async uploadSavedContractAttachment(contractId = this.data.savedContractId) {
    this.setData({ submitting: true, submitError: '' });
    try {
      await uploadAttachment({
        filePath: this.data.selectedAttachment.path,
        bizType: 'contract',
        bizId: contractId
      });
      this.finishSuccess('合同和附件已保存');
    } catch (error) {
      this.setData({
        submitting: false,
        submitError: `合同已保存，但附件上传失败：${error.message}。请保留当前页面并点击“重试上传附件”。`
      });
    }
  },

  finishSuccess(title) {
    markDirty('employees', 'home');
    wx.showToast({ title, icon: 'success' });
    setTimeout(() => wx.navigateBack(), 400);
  }
});
