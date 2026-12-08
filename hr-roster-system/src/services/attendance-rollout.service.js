// 文件：src/services/attendance-rollout.service.js；项目考勤模式的服务端判定边界。
const { createError } = require('../utils/response');

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function positiveId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
}

async function modeFor(client, companyIdValue, projectIdValue, workDate, options = {}) {
  const companyId = positiveId(companyIdValue);
  const projectId = positiveId(projectIdValue);
  if (!companyId || !projectId || !validDate(workDate)) {
    throw createError('项目或工作日无效', 400, 'INVALID_WORK_DATE');
  }
  const [rows] = await client.execute(`SELECT status,punch_first_from AS punchFirstFrom
    FROM attendance_project_rollouts
    WHERE company_id=:companyId AND project_id=:projectId LIMIT 1${options.forUpdate ? ' FOR UPDATE' : ''}`,
  { companyId, projectId });
  const row = rows[0];
  if (!row || row.status === 'LEGACY') {
    return { attendanceMode: 'LEGACY', punchFirstFrom: null };
  }
  if (row.status !== 'PUNCH_FIRST' || !validDate(row.punchFirstFrom)) {
    throw createError('项目考勤切换配置异常', 500, 'INVALID_ATTENDANCE_ROLLOUT');
  }
  return {
    attendanceMode: workDate >= row.punchFirstFrom ? 'PUNCH_FIRST' : 'LEGACY',
    punchFirstFrom: row.punchFirstFrom
  };
}

async function lockProject(client, companyIdValue, projectIdValue) {
  const companyId = positiveId(companyIdValue);
  const projectId = positiveId(projectIdValue);
  if (!companyId || !projectId) throw createError('项目不存在或无权访问', 403, 'PROJECT_FORBIDDEN');
  const [rows] = await client.execute(`SELECT id FROM labor_project
    WHERE company_id=:companyId AND id=:projectId LIMIT 1 FOR UPDATE`, { companyId, projectId });
  if (!rows[0]) throw createError('项目不存在或无权访问', 403, 'PROJECT_FORBIDDEN');
  return { companyId, projectId };
}

const conflictQueries = {
  attendance_schedules: `SELECT COUNT(*) AS count FROM attendance_schedules
    WHERE company_id=:companyId AND project_id=:projectId AND shift_date>=:workDate`,
  attendance_daily_results: `SELECT COUNT(*) AS count FROM attendance_daily_results
    WHERE company_id=:companyId AND project_id=:projectId AND shift_date>=:workDate`,
  attendance_daily_closures: `SELECT COUNT(*) AS count FROM attendance_daily_closures
    WHERE company_id=:companyId AND project_id=:projectId AND shift_date>=:workDate`,
  attendance_punches: `SELECT COUNT(*) AS count FROM attendance_punches
    WHERE company_id=:companyId AND project_id=:projectId AND shift_date>=:workDate`,
  attendance_punch_attributions: `SELECT COUNT(*) AS count FROM attendance_punch_attributions
    WHERE company_id=:companyId AND project_id=:projectId AND (work_date>=:workDate OR status='PENDING')`,
  wage_calculation_daily_lines: `SELECT COUNT(*) AS count FROM wage_calculation_daily_lines
    WHERE company_id=:companyId AND project_id=:projectId AND shift_date>=:workDate`,
  wage_daily_payments: `SELECT COUNT(*) AS count FROM wage_daily_payments
    WHERE company_id=:companyId AND project_id=:projectId AND shift_date>=:workDate`
};

function shanghaiToday(now) {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) throw createError('当前时间无效', 400, 'INVALID_WORK_DATE');
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(now);
}

function validShift(shift) {
  const time = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;
  const start = String(shift.workStartTime || '');
  const end = String(shift.workEndTime || '');
  if (!time.test(start) || !time.test(end) || start === end || !(Number(shift.hourlyRate) > 0)) return false;
  return shift.shiftType === 'DAY' ? start < end : shift.shiftType === 'NIGHT' && start > end;
}

// 文件：src/services/attendance-rollout.service.js；只读预检是诊断，不是激活许可。
async function preflightProject(client, companyIdValue, projectIdValue, workDate, operatorIdValue, options = {}) {
  const companyId = positiveId(companyIdValue);
  const projectId = positiveId(projectIdValue);
  const operatorId = positiveId(operatorIdValue);
  if (!companyId || !projectId || !operatorId || !validDate(workDate)) {
    throw createError('预检参数无效', 400, 'INVALID_ROLLOUT_PREFLIGHT');
  }
  const params = { companyId, projectId, operatorId, workDate };
  const [admins] = await client.execute(`SELECT u.id FROM sys_user u
    JOIN sys_user_role ur ON ur.user_id=u.id JOIN sys_role r ON r.id=ur.role_id
    WHERE u.id=:operatorId AND u.company_id=:companyId AND u.status=1 AND u.deleted_at IS NULL
      AND u.account_type='MANAGER' AND r.company_id=:companyId AND r.role_code='company_admin' AND r.status=1
    LIMIT 1`, params);
  if (!admins[0]) throw createError('需要企业管理员身份', 403, 'ROLLOUT_ADMIN_REQUIRED');
  const [projects] = await client.execute(`SELECT id,status FROM labor_project
    WHERE company_id=:companyId AND id=:projectId AND status=2 LIMIT 1`, params);
  if (!projects[0]) throw createError('项目不存在或已停用', 403, 'PROJECT_FORBIDDEN');
  if (workDate <= shanghaiToday(options.now || new Date())) {
    throw createError('切换日必须晚于上海当前日期', 400, 'ROLLOUT_DATE_NOT_FUTURE');
  }
  const [rules] = await client.execute(`SELECT id,work_weekdays AS workWeekdays FROM attendance_project_rules
    WHERE company_id=:companyId AND project_id=:projectId AND status=1 AND effective_from<=:workDate
    ORDER BY effective_from DESC,id DESC LIMIT 1`, params);
  const blockers = ['ACTIVATION_DISABLED', 'HISTORY_CHECK_INCOMPLETE'];
  if (!rules[0]) blockers.push('PROJECT_RULE_MISSING');
  const [calendar] = await client.execute(`SELECT day_type AS dayType FROM attendance_project_calendar
    WHERE company_id=:companyId AND project_id=:projectId AND calendar_date=:workDate AND status=1 LIMIT 1`, params);
  const isoWeekday = new Date(`${workDate}T00:00:00Z`).getUTCDay() || 7;
  const weekdays = String(rules[0]?.workWeekdays || '').split(',').map(Number);
  const dayType = calendar[0]?.dayType;
  if (dayType !== 'WORKDAY' && (dayType === 'REST_DAY' || !weekdays.includes(isoWeekday))) {
    throw createError('切换日不是项目工作日', 400, 'ROLLOUT_NOT_WORKDAY');
  }
  const [shifts] = rules[0] ? await client.execute(`SELECT shift_type AS shiftType,
      work_start_time AS workStartTime,work_end_time AS workEndTime,hourly_rate AS hourlyRate
    FROM attendance_project_shift_rules WHERE company_id=:companyId AND project_id=:projectId
      AND project_rule_id=:ruleId AND status=1`, { ...params, ruleId: rules[0].id }) : [[]];
  if (shifts.length !== 2 || !['DAY', 'NIGHT'].every(type => shifts.some(shift => shift.shiftType === type && validShift(shift)))) {
    blockers.push('SHIFT_RULE_INCOMPLETE');
  }
  const conflicts = {};
  for (const [name, sql] of Object.entries(conflictQueries)) {
    const [rows] = await client.execute(sql, params);
    const count = Number(rows[0]?.count);
    if (!Number.isSafeInteger(count) || count < 0) throw createError('历史冲突计数异常', 500, 'INVALID_CONFLICT_COUNT');
    conflicts[name] = count;
  }
  if (Object.values(conflicts).some(count => count > 0)) blockers.push('HISTORICAL_CONFLICT');
  return { companyId, projectId, workDate, activationAllowed: false, blockers, conflicts };
}

function activateProject() {
  throw createError('项目考勤激活尚未开放', 409, 'ROLLOUT_ACTIVATION_DISABLED');
}

function cancelProject() {
  throw createError('项目考勤撤销尚未开放', 409, 'ROLLOUT_ACTIVATION_DISABLED');
}

module.exports = { modeFor, lockProject, preflightProject, activateProject, cancelProject };
