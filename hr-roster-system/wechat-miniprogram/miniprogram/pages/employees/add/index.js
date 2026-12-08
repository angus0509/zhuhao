const request = require('../../../utils/request');
const { requireSession, hasPermission } = require('../../../utils/auth');
const { markDirty } = require('../../../utils/page-refresh');
const { showPartialFailure } = require('../../../utils/feedback');

const EMPLOYMENT_TYPES = ['全职', '兼职', '劳务', '实习', '外包', '派遣'];
const WORK_TYPES = ['计时', '计件', '混合'];
const MAX_OCR_IMAGE_BYTES = 6 * 1024 * 1024;

function today() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function sortPositionsForEmployeeForm(positions = []) {
  return [...positions].sort((left, right) => {
    const leftGeneral = left.positionCode === 'OP' || left.positionName === '普工';
    const rightGeneral = right.positionCode === 'OP' || right.positionName === '普工';
    if (leftGeneral !== rightGeneral) return leftGeneral ? -1 : 1;
    return String(left.positionName || '').localeCompare(String(right.positionName || ''), 'zh-CN');
  });
}

function chooseIdCardImage() {
  return new Promise((resolve, reject) => {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['camera', 'album'],
      camera: 'back',
      success: result => resolve(result.tempFiles?.[0]?.tempFilePath || ''),
      fail: reject
    });
  });
}

function compressIdCardImage(src) {
  return new Promise((resolve, reject) => {
    wx.compressImage({
      src,
      quality: 70,
      success: result => resolve(result.tempFilePath || src),
      fail: reject
    });
  });
}

function readImageBase64(filePath) {
  return new Promise((resolve, reject) => {
    wx.getFileSystemManager().readFile({
      filePath,
      encoding: 'base64',
      success: result => resolve(result.data || ''),
      fail: reject
    });
  });
}

Page({
  data: {
    loaded: false,
    submitting: false,
    ocrLoading: false,
    ocrStatus: '',
    ocrStatusTone: '',
    submitError: '',
    partialWarning: '',
    editingEmployeeId: '',
    pageTitle: '录入新员工',
    entryMode: 'interview',
    projectRequired: false,
    scopeRequiresProject: false,
    currentUserId: 0,
    legacyUnassignedAllowed: false,
    legacyCustomerId: 0,
    originalBasic: {},
    canViewSensitiveEmployee: false,
    talentCandidates: [],
    selectedTalentId: '',
    ignoredTalentCheckKey: '',
    duplicateChecking: false,
    lastDuplicateCheckIdCard: '',

    // 下拉数据
    customers: [],
    positions: [],
    departments: [],
    projects: [],
    allProjects: [],
    customerNames: [],
    positionNames: [],
    deptNames: [],
    projectNames: [],
    recruitmentChannels: [],
    customerIndex: -1,
    positionIndex: -1,
    deptIndex: -1,
    projectIndex: -1,
    employmentTypeNames: EMPLOYMENT_TYPES,
    workTypeNames: WORK_TYPES,
    employmentTypeIndex: -1,
    workTypeIndex: 0,

    // 表单
    form: {
      name: '',
      gender: 1,
      phone: '',
      idCardNo: '',
      address: '',
      feeMode: '',
      channelSource: '',
      remark: '',
      hireDate: today()
    }
  },

  onLoad(options) {
    const editingEmployeeId = options.id || '';
    this.setData({
      editingEmployeeId,
      pageTitle: editingEmployeeId ? '编辑员工资料' : '录入新员工'
    });
    wx.setNavigationBarTitle({ title: editingEmployeeId ? '编辑员工' : '新增员工' });
  },

  onShow() {
    const session = requireSession();
    if (!session) return;
    const requiredPermission = this.data.editingEmployeeId ? 'employee:update' : 'employee:create';
    if (!hasPermission(session.user, requiredPermission)) {
      wx.showToast({ title: this.data.editingEmployeeId ? '无编辑员工权限' : '无新增员工权限', icon: 'none' });
      setTimeout(() => wx.navigateBack(), 1500);
      return;
    }
    const scopeRequiresProject = Number(session.user.dataScope) === 5;
    const canViewSensitiveEmployee = hasPermission(session.user, 'employee:sensitive:view');
    this.setData({
      projectRequired: Boolean(this.data.editingEmployeeId) || this.data.entryMode === 'direct'
        ? scopeRequiresProject
        : false,
      scopeRequiresProject,
      currentUserId: Number(session.user.id || 0),
      canViewSensitiveEmployee
    });
    if (!this.data.loaded) this.loadBootstrap();
  },

  async loadBootstrap() {
    try {
      const data = await request({ url: '/bootstrap' });
      let recruitmentChannels = [];
      let partialWarning = '';
      try {
        recruitmentChannels = await request({ url: '/recruitment-channels' });
      } catch (error) {
        partialWarning = showPartialFailure('部分数据加载失败，招聘渠道暂未载入', error, this);
      }
      const customers = data.customers || [];
      // 后端已统一返回顺序，这里再做一次防御性排序，保证旧接口缓存下“普工”仍排第一。
      const positions = sortPositionsForEmployeeForm(data.positions || []);
      const departments = data.departments || [];
      const projects = data.projects || [];
      const defaultPositionIndex = this.data.editingEmployeeId
        ? -1
        : positions.findIndex(item => item.positionCode === 'OP' || item.positionName === '普工');
      this.setData({
        customers,
        positions,
        departments,
        projects: [],
        allProjects: projects,
        customerNames: customers.map(c => c.customerName),
        positionNames: positions.map(p => p.positionName),
        positionIndex: defaultPositionIndex >= 0 ? defaultPositionIndex : (positions.length ? 0 : -1),
        deptNames: departments.map(d => d.deptName),
        projectNames: [],
        recruitmentChannels: (recruitmentChannels || []).filter(item => Number(item.status) === 1).slice(0, 8),
        partialWarning,
        loaded: true
      });
      if (this.data.editingEmployeeId) await this.loadEmployee();
    } catch (error) {
      this.setData({ submitError: '加载基础数据失败: ' + error.message, loaded: true });
    }
  },

  async loadEmployee() {
    const canViewSensitiveEmployee = this.data.canViewSensitiveEmployee;
    const data = await request({
      url: canViewSensitiveEmployee
        ? `/employees/${this.data.editingEmployeeId}?showSensitive=1&reason=${encodeURIComponent('小程序编辑员工档案')}`
        : `/employees/${this.data.editingEmployeeId}`
    });
    const basic = data.basicInfo || {};
    const customerIndex = this.data.customers.findIndex(item => Number(item.id) === Number(basic.customerId));
    const projects = this.data.allProjects.filter(item => Number(item.customerId) === Number(basic.customerId));
    const legacyUnassignedAllowed = !basic.projectId && Number(basic.createdBy) === Number(this.data.currentUserId);
    this.setData({
      originalBasic: basic,
      customerIndex,
      projects,
      projectNames: projects.map(item => item.projectName),
      projectIndex: projects.findIndex(item => Number(item.id) === Number(basic.projectId)),
      projectRequired: this.data.scopeRequiresProject && !legacyUnassignedAllowed,
      legacyUnassignedAllowed,
      legacyCustomerId: Number(basic.customerId || 0),
      positionIndex: this.data.positions.findIndex(item => Number(item.id) === Number(basic.positionId)),
      deptIndex: this.data.departments.findIndex(item => Number(item.id) === Number(basic.deptId)),
      employmentTypeIndex: Number(basic.employmentType || 0) - 1,
      workTypeIndex: Number(basic.workType || 0) - 1,
      form: {
        name: basic.name || '',
        gender: Number(basic.gender || 1),
        phone: canViewSensitiveEmployee ? (basic.phone || '') : '',
        idCardNo: canViewSensitiveEmployee ? (basic.idCardNo || '') : '',
        address: canViewSensitiveEmployee ? (basic.address || '') : '',
        feeMode: basic.feeMode || '',
        channelSource: basic.recruitmentChannelName || basic.channelSource || '',
        remark: basic.remark || '',
        hireDate: basic.hireDate || ''
      }
    });
  },

  onField(event) {
    const field = event.currentTarget.dataset.field;
    const value = event.detail.value;
    const identityChanged = field === 'name' || field === 'idCardNo';
    this.setData({
      ['form.' + field]: value,
      submitError: '',
      ...(identityChanged ? { talentCandidates: [], selectedTalentId: '', ignoredTalentCheckKey: '', lastDuplicateCheckIdCard: '' } : {})
    });
    if (field === 'idCardNo' && /^\d{17}[\dXx]$/.test(String(value || '').trim()) && !this.data.editingEmployeeId) {
      this.checkExistingEmployee(String(value).trim()).catch(error => this.setData({ submitError: error.message }));
    }
  },

  talentCheckKey(payload) {
    return `${String(payload.name || '').trim()}::${String(payload.idCardNo || '').trim().toUpperCase()}`;
  },

  applyTalentCandidate(event) {
    const talentId = Number(event?.currentTarget?.dataset?.id || event || 0);
    const candidate = this.data.talentCandidates.find(item => Number(item.id) === talentId);
    if (!candidate) return;
    const customerIndex = candidate.customerId
      ? this.data.customers.findIndex(item => Number(item.id) === Number(candidate.customerId))
      : this.data.customerIndex;
    const customerId = customerIndex >= 0 ? this.data.customers[customerIndex]?.id : null;
    const projects = customerId
      ? this.data.allProjects.filter(item => Number(item.customerId) === Number(customerId))
      : this.data.projects;
    const projectIndex = candidate.projectId
      ? projects.findIndex(item => Number(item.id) === Number(candidate.projectId))
      : this.data.projectIndex;
    const positionIndex = candidate.positionId
      ? this.data.positions.findIndex(item => Number(item.id) === Number(candidate.positionId))
      : this.data.positionIndex;
    const nextName = candidate.name || this.data.form.name;
    const nextIdCardNo = candidate.idCardNo || this.data.form.idCardNo;
    this.setData({
      selectedTalentId: String(candidate.id),
      customerIndex,
      projects,
      projectNames: projects.map(item => item.projectName),
      projectIndex,
      positionIndex,
      'form.name': nextName,
      'form.idCardNo': nextIdCardNo,
      'form.phone': candidate.phone || this.data.form.phone,
      'form.channelSource': candidate.sourceChannel || this.data.form.channelSource,
      'form.remark': candidate.remark || this.data.form.remark,
      ignoredTalentCheckKey: this.talentCheckKey({ name: nextName, idCardNo: nextIdCardNo }),
      submitError: ''
    });
    wx.showToast({ title: '已拉取人才库信息', icon: 'success' });
  },

  async checkTalentCandidates(payload) {
    delete payload.reonboardConfirmed;
    const identityUnchanged = () => this.talentCheckKey(payload) === this.talentCheckKey(this.data.form);
    const precheck = await request({ url: '/employees/precheck', method: 'POST', data: payload });
    if (!identityUnchanged()) return false;
    if (!precheck.allowOnboarding) {
      const blacklist = precheck.checks?.blacklist;
      const duplicate = precheck.checks?.duplicate;
      if (blacklist && blacklist.passed === false) throw new Error(`该人员命中黑名单：${blacklist.reason || '禁止录入'}`);
      if (duplicate && duplicate.passed === false) {
        if (duplicate.canReonboard) {
          if (Number(payload.employeeStatus) === 6) throw new Error('该人员已有历史档案，请选择待到岗重新办理入职');
          const result = await new Promise(resolve => wx.showModal({
            title: '确认重新办理入职',
            content: '该人员已有离职或未入职档案。将保留历史记录，按本次填写的客户、项目和岗位新增任职。请确认已选择本次入职项目。',
            confirmText: '重新办理',
            cancelText: '返回修改',
            success: resolve,
            fail: () => resolve({ cancel: true })
          }));
          if (!result.confirm || !identityUnchanged()) return false;
          payload.reonboardConfirmed = true;
          return true;
        }
        await this.showExistingEmployee(duplicate);
        return false;
      }
      throw new Error('员工预检查未通过，请核对人员信息');
    }
    const candidates = precheck.talentCandidates || [];
    const checkKey = this.talentCheckKey(payload);
    if (!candidates.length || this.data.ignoredTalentCheckKey === checkKey || this.data.selectedTalentId) return true;
    this.setData({ talentCandidates: candidates });
    const first = candidates[0];
    const result = await new Promise(resolve => wx.showModal({
      title: '人才库发现相似人员',
      content: `发现${candidates.length}条同名或同身份证记录。是否拉取“${first.name}”的信息？也可以继续按当前内容录入。`,
      confirmText: '拉取信息',
      cancelText: '继续录入',
      success: resolve,
      fail: () => resolve({ cancel: true })
    }));
    if (result.confirm) {
      this.applyTalentCandidate(first.id);
      return false;
    }
    this.setData({ ignoredTalentCheckKey: checkKey });
    return true;
  },

  async checkExistingEmployee(idCardNo) {
    if (this.data.lastDuplicateCheckIdCard === idCardNo) return;
    this.setData({ duplicateChecking: true, lastDuplicateCheckIdCard: idCardNo });
    try {
      const precheck = await request({
        url: '/employees/precheck',
        method: 'POST',
        data: { name: this.data.form.name.trim(), idCardNo }
      });
      if (String(this.data.form.idCardNo || '').trim() !== idCardNo) return;
      if (precheck.checks?.blacklist?.passed === false) throw new Error('该人员命中黑名单，禁止办理入职');
      const duplicate = precheck.checks?.duplicate;
      if (duplicate && duplicate.passed === false) await this.showExistingEmployee(duplicate);
    } finally {
      this.setData({ duplicateChecking: false });
    }
  },

  async showExistingEmployee(duplicate) {
    if (duplicate?.canReonboard) {
      wx.showToast({ title: '已有历史档案，保存时可重新办理', icon: 'none' });
      return false;
    }
    if (!duplicate?.canOpen || !duplicate.employeeId) {
      await new Promise(resolve => wx.showModal({
        title: '身份证号已存在',
        content: '该人员已有进行中的员工档案，当前账号无权查看。如需调整项目，请通过转岗或联系企业管理员处理。',
        confirmText: '知道了',
        showCancel: false,
        success: resolve,
        fail: () => resolve()
      }));
      return false;
    }
    const locationText = [duplicate.customerName, duplicate.projectName].filter(Boolean).join(' / ') || '暂未分配客户项目';
    const result = await new Promise(resolve => wx.showModal({
      title: '身份证号已存在',
      content: `${duplicate.employeeName || '员工'} · ${duplicate.lifecycleStatus || '已有档案'}\n${locationText}\n请打开原员工档案编辑，避免重复录入。`,
      confirmText: '打开档案',
      cancelText: '返回修改',
      success: resolve,
      fail: () => resolve({ cancel: true })
    }));
    if (!result.confirm) return false;
    wx.redirectTo({ url: `/pages/employees/detail/index?id=${duplicate.employeeId}&from=duplicate` });
    return true;
  },

  selectRecruitmentChannel(event) {
    this.setData({ 'form.channelSource': event.currentTarget.dataset.name || '' });
  },

  setGender(event) {
    this.setData({ 'form.gender': Number(event.currentTarget.dataset.value) });
  },

  async scanIdCard() {
    if (this.data.ocrLoading) return;
    if (this.data.editingEmployeeId) {
      wx.showToast({ title: '身份证识别仅用于新增员工', icon: 'none' });
      return;
    }

    this.setData({
      ocrLoading: true,
      ocrStatus: '正在压缩并识别身份证，请稍候...',
      ocrStatusTone: 'loading'
    });
    try {
      const sourcePath = await chooseIdCardImage();
      if (!sourcePath) throw new Error('未获取到身份证图片');
      const compressedPath = await compressIdCardImage(sourcePath);
      const base64 = await readImageBase64(compressedPath);
      const estimatedBytes = Math.ceil(base64.length * 3 / 4);
      if (!base64) throw new Error('身份证图片读取失败，请重新拍摄');
      if (estimatedBytes > MAX_OCR_IMAGE_BYTES) {
        throw new Error('图片仍然过大，请靠近身份证后重新拍摄');
      }

      const result = await request({
        url: '/ocr/idcard',
        method: 'POST',
        data: { image: `data:image/jpeg;base64,${base64}` }
      });
      if (!result?.name && !result?.idCardNo) throw new Error('未识别到身份证人像面信息');

      this.setData({
        'form.name': result.name || this.data.form.name,
        'form.gender': [1, 2].includes(Number(result.gender)) ? Number(result.gender) : this.data.form.gender,
        'form.idCardNo': result.idCardNo || this.data.form.idCardNo,
        'form.address': result.address || this.data.form.address,
        ocrStatus: '识别完成，已自动回填姓名、性别、身份证号和地址，请核对后提交。',
        ocrStatusTone: 'success'
      });
      if (result.idCardNo) await this.checkExistingEmployee(String(result.idCardNo).trim());
      wx.showToast({ title: '识别成功，请核对', icon: 'success' });
    } catch (error) {
      const message = String(error?.errMsg || error?.message || '身份证识别失败');
      if (message.includes('cancel')) {
        this.setData({ ocrStatus: '', ocrStatusTone: '' });
      } else {
        this.setData({
          ocrStatus: `${message}，您仍可手工填写。`,
          ocrStatusTone: 'error'
        });
      }
    } finally {
      this.setData({ ocrLoading: false });
    }
  },

  onCustomerChange(event) {
    const customerIndex = Number(event.detail.value);
    const customerId = this.data.customers[customerIndex]?.id;
    const projects = this.data.allProjects.filter(item => Number(item.customerId) === Number(customerId));
    const allowLegacyBlank = this.data.legacyUnassignedAllowed
      && Number(customerId) === Number(this.data.legacyCustomerId);
    this.setData({
      customerIndex,
      projects,
      projectNames: projects.map(item => item.projectName),
      projectIndex: -1,
      projectRequired: this.data.scopeRequiresProject && !allowLegacyBlank,
      submitError: ''
    });
  },
  onPositionChange(event) {
    this.setData({ positionIndex: Number(event.detail.value), submitError: '' });
  },
  onDeptChange(event) {
    this.setData({ deptIndex: Number(event.detail.value) });
  },
  onProjectChange(event) { this.setData({ projectIndex: Number(event.detail.value) }); },
  setEntryMode(event) {
    if (this.data.editingEmployeeId) return;
    const entryMode = event.currentTarget.dataset.mode === 'direct' ? 'direct' : 'interview';
    this.setData({
      entryMode,
      projectRequired: entryMode === 'direct' && this.data.scopeRequiresProject,
      submitError: ''
    });
  },
  onEmploymentTypeChange(event) {
    this.setData({ employmentTypeIndex: Number(event.detail.value) });
  },
  onWorkTypeChange(event) {
    this.setData({ workTypeIndex: Number(event.detail.value) });
  },
  onHireDateChange(event) {
    this.setData({ 'form.hireDate': event.detail.value });
  },

  async submit() {
    const f = this.data.form;
    const interview = !this.data.editingEmployeeId && this.data.entryMode === 'interview';
    if (!f.name.trim()) return wx.showToast({ title: '请输入姓名', icon: 'none' });
    const sensitiveRequired = !this.data.editingEmployeeId || this.data.canViewSensitiveEmployee;
    if (sensitiveRequired && f.phone && !/^1[3-9]\d{9}$/.test(f.phone)) return wx.showToast({ title: '手机号格式不正确', icon: 'none' });
    if (sensitiveRequired && f.idCardNo && !/^\d{17}[\dXx]$/.test(f.idCardNo)) return wx.showToast({ title: '身份证号格式不正确', icon: 'none' });
    if (!interview && sensitiveRequired && !f.idCardNo) return wx.showToast({ title: '请填写身份证号', icon: 'none' });
    if (!interview && this.data.customerIndex < 0) return wx.showToast({ title: '请选择客户单位', icon: 'none' });
    if (!interview && this.data.positionIndex < 0) return wx.showToast({ title: '请选择岗位', icon: 'none' });
    if (!interview && this.data.projectRequired && this.data.projectIndex < 0) return wx.showToast({ title: '请选择所属项目', icon: 'none' });

    this.setData({ submitting: true, submitError: '' });
    try {
      const deptId = this.data.deptIndex >= 0 ? this.data.departments[this.data.deptIndex].id : this.data.departments[0]?.id;
      const original = this.data.originalBasic || {};
      const payload = {
          name: f.name.trim(),
          gender: f.gender,
          ...(sensitiveRequired ? { phone: f.phone.trim() || null, idCardNo: f.idCardNo.trim() || null, address: f.address.trim() || null } : {}),
          email: original.email || null,
          education: original.education || null,
          bankName: original.bankName || null,
          ...(sensitiveRequired ? { bankCardNo: original.bankCardNo || null } : {}),
          emergencyContact: original.emergencyContact || null,
          ...(sensitiveRequired ? { emergencyPhone: original.emergencyPhone || null } : {}),
          customerId: this.data.customerIndex >= 0 ? this.data.customers[this.data.customerIndex].id : null,
          projectId: this.data.projectIndex >= 0 ? this.data.projects[this.data.projectIndex].id : null,
          positionId: this.data.positionIndex >= 0 ? this.data.positions[this.data.positionIndex].id : null,
          deptId: deptId,
          employmentType: this.data.employmentTypeIndex >= 0 ? this.data.employmentTypeIndex + 1 : null,
          feeMode: f.feeMode.trim(),
          workType: this.data.workTypeIndex >= 0 ? this.data.workTypeIndex + 1 : null,
          hireDate: f.hireDate || null,
          employeeStatus: this.data.entryMode === 'interview' ? 6 : 1,
          selectedTalentId: this.data.selectedTalentId ? Number(this.data.selectedTalentId) : null,
          channelSource: f.channelSource.trim(),
          remark: f.remark.trim() || null
      };
      if (this.data.editingEmployeeId) delete payload.employeeStatus;
      if (!this.data.editingEmployeeId) {
        const canContinue = await this.checkTalentCandidates(payload);
        if (!canContinue) {
          this.setData({ submitting: false });
          return;
        }
      }
      await request({
        url: this.data.editingEmployeeId ? `/employees/${this.data.editingEmployeeId}` : '/employees',
        method: this.data.editingEmployeeId ? 'PUT' : 'POST',
        data: payload
      });
      wx.showToast({ title: this.data.editingEmployeeId ? '保存成功' : '录入成功', icon: 'success' });
      markDirty('employees', 'home', 'advances');
      setTimeout(() => wx.navigateBack(), 400);
    } catch (error) {
      this.setData({ submitError: error.message, submitting: false });
    }
  }
});
