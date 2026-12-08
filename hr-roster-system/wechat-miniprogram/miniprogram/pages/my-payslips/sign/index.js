const request = require('../../../utils/request');
const { API_BASE_URL } = require('../../../config/env');
const { getSession, requireSession, isEmployeeSession } = require('../../../utils/auth');
const { markDirty } = require('../../../utils/page-refresh');
const {
  createSignatureTracker,
  startStroke,
  addPoint,
  endStroke,
  validateSignatureQuality
} = require('../../../utils/signature-quality');

function pointFromEvent(event) {
  const touch = event?.touches?.[0] || event?.changedTouches?.[0];
  if (!touch) return null;
  const x = Number(touch.x ?? touch.clientX);
  const y = Number(touch.y ?? touch.clientY);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

function exportSignature(page) {
  return new Promise((resolve, reject) => {
    wx.canvasToTempFilePath({
      canvasId: 'signatureCanvas',
      fileType: 'png',
      quality: 1,
      destWidth: 1200,
      destHeight: 560,
      success: result => resolve(result.tempFilePath),
      fail: () => reject(new Error('签名图片生成失败，请清除后重试'))
    }, page);
  });
}

function getUploadFailureMessage(error) {
  const detail = String(error?.errMsg || '').toLowerCase();
  if (detail.includes('url not in domain list') || detail.includes('domain list')) {
    return '接口域名未加入微信上传合法域名，请联系管理员配置后重试';
  }
  if (detail.includes('file not found') || detail.includes('no such file')) {
    return '签名图片生成失败，请重新签写后上传';
  }
  if (detail.includes('timeout')) {
    return '签名上传超时，请检查网络后重试';
  }
  return '签名上传失败，请检查网络后重试';
}

function uploadSignature({ payslipId, filePath, signedName, challengeId, challengeToken }) {
  const session = getSession();
  if (!session?.token) return Promise.reject(new Error('登录已过期，请重新登录'));
  return new Promise((resolve, reject) => {
    wx.uploadFile({
      url: `${API_BASE_URL}/me/payslips/${payslipId}/signature`,
      filePath,
      name: 'signature',
      header: { authorization: `Bearer ${session.token}` },
      formData: {
        signedName,
        statementVersion: '2.1',
        challengeId: String(challengeId),
        challengeToken
      },
      timeout: 20000,
      success(response) {
        let payload;
        try {
          payload = JSON.parse(response.data || '{}');
        } catch (_error) {
          reject(new Error('签名上传响应异常，请稍后重试'));
          return;
        }
        if (response.statusCode < 200 || response.statusCode >= 300 || payload.code !== 0) {
          const error = new Error(payload.message || `签名上传失败（${response.statusCode}）`);
          if (payload.businessCode) error.businessCode = payload.businessCode;
          reject(error);
          return;
        }
        resolve(payload.data || {});
      },
      fail(error) {
        reject(new Error(getUploadFailureMessage(error)));
      }
    });
  });
}

function downloadSignature(payslipId) {
  const session = getSession();
  if (!session?.token) return Promise.reject(new Error('登录已过期，请重新登录'));
  return new Promise((resolve, reject) => {
    wx.downloadFile({
      url: `${API_BASE_URL}/me/payslips/${payslipId}/signature`,
      header: { authorization: `Bearer ${session.token}` },
      timeout: 20000,
      success(response) {
        if (response.statusCode < 200 || response.statusCode >= 300 || !response.tempFilePath) {
          reject(new Error('原手写签名加载失败'));
          return;
        }
        resolve(response.tempFilePath);
      },
      fail: () => reject(new Error('原手写签名加载失败'))
    });
  });
}

Page({
  data: {
    payslipId: 0,
    loading: true,
    error: '',
    payslip: null,
    signedName: '',
    confirmed: false,
    drawing: false,
    hasInk: false,
    signatureId: 0,
    signatureSaved: false,
    signaturePreviewPath: '',
    signaturePreviewError: '',
    submitting: false,
    progressText: ''
  },

  onLoad(options) {
    const session = requireSession();
    if (!session || !isEmployeeSession(session)) {
      this.setData({ loading: false, error: '仅员工本人可以签收工资条' });
      return;
    }
    const payslipId = Number(options.id || 0);
    if (!Number.isSafeInteger(payslipId) || payslipId <= 0) {
      this.setData({ loading: false, error: '工资条参数无效' });
      return;
    }
    this.setData({
      payslipId,
      signedName: String(session.user.realName || '').trim()
    });
    this.clearSignChallenge();
    this.prepareCanvas();
    this.loadPayslip();
  },

  prepareCanvas() {
    this._canvas = wx.createCanvasContext('signatureCanvas', this);
    this._signatureTracker = createSignatureTracker();
    this.applyCanvasStyle();
  },

  applyCanvasStyle() {
    this._canvas.setStrokeStyle('#0b3158');
    this._canvas.setLineWidth(5);
    this._canvas.setLineCap('round');
    this._canvas.setLineJoin('round');
  },

  async loadPayslip() {
    this.setData({ loading: true, error: '' });
    try {
      const payslip = await request({ url: `/me/payslips/${this.data.payslipId}` });
      if (Number(payslip.receiptStatus) !== 1) throw new Error('该工资条已经完成处理');
      if (payslip.openDispute) throw new Error('工资异议处理中，暂不能签收');
      const active = payslip.activeSignature || null;
      this.setData({
        payslip,
        signatureId: Number(active?.id || 0),
        signatureSaved: Boolean(active),
        signedName: active?.signedName || this.data.signedName
      });
      if (active) await this.loadSignaturePreview();
    } catch (error) {
      this.setData({ error: error.message || '工资条加载失败' });
    } finally {
      this.setData({ loading: false });
    }
  },

  async loadSignaturePreview() {
    this.setData({ signaturePreviewPath: '', signaturePreviewError: '' });
    try {
      const signaturePreviewPath = await downloadSignature(this.data.payslipId);
      this.setData({ signaturePreviewPath });
    } catch (error) {
      this.setData({ signaturePreviewError: error.message || '原手写签名加载失败' });
    }
  },

  onTouchStart(event) {
    if (this.data.submitting || this.data.signatureSaved) return;
    const point = pointFromEvent(event);
    if (!point) return;
    this.applyCanvasStyle();
    startStroke(this._signatureTracker, point);
    this._lastPoint = point;
    this.setData({ drawing: true });
  },

  onTouchMove(event) {
    if (!this.data.drawing || this.data.submitting || this.data.signatureSaved) return;
    const point = pointFromEvent(event);
    if (!point || !this._lastPoint) return;
    this._canvas.beginPath();
    this._canvas.moveTo(this._lastPoint.x, this._lastPoint.y);
    this._canvas.lineTo(point.x, point.y);
    this._canvas.stroke();
    this._canvas.draw(true);
    addPoint(this._signatureTracker, point);
    this._lastPoint = point;
    if (!this.data.hasInk) this.setData({ hasInk: true });
  },

  onTouchEnd() {
    this._lastPoint = null;
    endStroke(this._signatureTracker);
    if (this.data.drawing) this.setData({ drawing: false });
  },

  clearSignature() {
    if (this.data.submitting || this.data.signatureSaved) return;
    this._lastPoint = null;
    this._canvas.clearRect(0, 0, 1200, 560);
    this._canvas.draw(false);
    this._signatureTracker = createSignatureTracker();
    this.setData({ drawing: false, hasInk: false });
  },

  toggleConfirmed() {
    if (this.data.submitting) return;
    this.setData({ confirmed: !this.data.confirmed });
  },

  clearSignChallenge() {
    this._signChallengeId = null;
    this._signChallengeToken = null;
  },

  async requestSignChallenge() {
    this.clearSignChallenge();
    const challenge = await request({
      url: `/me/payslips/${this.data.payslipId}/sign-challenge`,
      method: 'POST',
      data: {}
    });
    const challengeId = Number(challenge?.challengeId || 0);
    const challengeToken = String(challenge?.challengeToken || '');
    if (!Number.isSafeInteger(challengeId) || challengeId <= 0
      || !/^[A-Za-z0-9_-]{43}$/.test(challengeToken)) {
      throw new Error('签收挑战生成失败，请重试');
    }
    this._signChallengeId = challengeId;
    this._signChallengeToken = challengeToken;
  },

  async uploadNewSignature(filePath, allowChallengeRefresh = true) {
    await this.requestSignChallenge();
    try {
      const signature = await uploadSignature({
        payslipId: this.data.payslipId,
        filePath,
        signedName: this.data.signedName,
        challengeId: this._signChallengeId,
        challengeToken: this._signChallengeToken
      });
      this.clearSignChallenge();
      return signature;
    } catch (error) {
      const challengeExpired = error?.businessCode === 'PAYSLIP_CHALLENGE_EXPIRED';
      const challengeInvalid = error?.businessCode === 'PAYSLIP_CHALLENGE_INVALID';
      if (challengeExpired || challengeInvalid) this.clearSignChallenge();
      if (challengeExpired && allowChallengeRefresh) {
        return this.uploadNewSignature(filePath, false);
      }
      throw error;
    }
  },

  async submitSignature() {
    if (this.data.submitting) return;
    if (!this.data.confirmed) {
      wx.showToast({ title: '请阅读并同意电子签收声明', icon: 'none' });
      return;
    }
    if (!this.data.signatureId && !this.data.hasInk) {
      wx.showToast({ title: '请先完成手写签名', icon: 'none' });
      return;
    }
    if (!this.data.signedName) {
      wx.showToast({ title: '员工姓名缺失，请联系HR核对档案', icon: 'none' });
      return;
    }
    if (!this.data.signatureId) {
      const quality = validateSignatureQuality(this._signatureTracker, this.data.signedName);
      if (!quality.valid) {
        wx.showToast({ title: quality.message, icon: 'none', duration: 3000 });
        return;
      }
    }

    this.setData({ submitting: true, progressText: this.data.signatureId ? '正在确认签收...' : '正在生成签名...' });
    try {
      let signatureId = Number(this.data.signatureId || 0);
      if (!signatureId) {
        const filePath = await exportSignature(this);
        this.setData({ progressText: '正在申请签收凭证...' });
        const signature = await this.uploadNewSignature(filePath);
        signatureId = Number(signature.signatureId || 0);
        if (!signatureId) throw new Error('签名保存结果异常，请稍后重试');
        this.setData({
          signatureId,
          signatureSaved: true,
          signaturePreviewPath: filePath,
          signaturePreviewError: '',
          progressText: '正在确认签收...'
        });
      }
      const receipt = await request({
        url: `/me/payslips/${this.data.payslipId}/receipt`,
        method: 'POST',
        data: { action: 'accept', confirmed: true, signatureId }
      });
      if (Number(receipt?.receiptStatus) === 2 && !String(receipt?.receiptUrl || '').trim()) {
        throw new Error('电子签收回执生成异常，请稍后重试');
      }
      markDirty('payroll', 'home');
      wx.showToast({ title: '工资条签收成功', icon: 'success' });
      wx.navigateBack();
    } catch (error) {
      wx.showToast({ title: error.message || '签收失败，请稍后重试', icon: 'none' });
    } finally {
      if (this.data.signatureSaved) this.clearSignChallenge();
      this.setData({ submitting: false, progressText: '' });
    }
  }
});
