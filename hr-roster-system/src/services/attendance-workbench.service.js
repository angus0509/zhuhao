const database = require('../db');
const { createError } = require('../utils/response');
const { projectScope } = require('../utils/data-scope');
const { modeFor } = require('./attendance-rollout.service');

const STATUS_FILTERS = new Set([
  'ALL',
  'PENDING',
  'NORMAL',
  'LATE',
  'EARLY_LEAVE',
  'MISSING_PUNCH',
  'ABSENT',
  'GEOFENCE'
]);

function positiveId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : 0;
}

function validDate(value) {
  const text = String(value || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

function geofenceException(alias = 'd') {
  return `EXISTS (SELECT 1 FROM attendance_punches punch
    WHERE punch.company_id=${alias}.company_id AND punch.project_id=${alias}.project_id
      AND punch.employee_id=${alias}.employee_id AND punch.shift_date=${alias}.shift_date
      AND punch.geofence_status IN ('OUTSIDE','LOW_ACCURACY','LOCATION_FAILED'))`;
}

function pendingCorrection(alias = 'd') {
  return `EXISTS (SELECT 1 FROM attendance_correction_requests correction
    LEFT JOIN attendance_punches correction_punch
      ON correction_punch.id=correction.punch_id AND correction_punch.company_id=correction.company_id
    WHERE correction.company_id=${alias}.company_id AND correction.employee_id=${alias}.employee_id
      AND correction.shift_date=${alias}.shift_date AND correction.status='PENDING'
      AND COALESCE(correction_punch.project_id,${alias}.project_id)=${alias}.project_id)`;
}

function statusCondition(status) {
  const fence = geofenceException('d');
  const correction = pendingCorrection('d');
  const conditions = {
    PENDING: `((d.review_status<>'APPROVED' AND (d.result_status='MISSING_PUNCH' OR ${fence})) OR ${correction})`,
    NORMAL: "d.result_status='NORMAL'",
    LATE: "(d.result_status='LATE' OR d.late_minutes>0)",
    EARLY_LEAVE: "(d.result_status='EARLY_LEAVE' OR d.early_leave_minutes>0)",
    MISSING_PUNCH: "d.result_status='MISSING_PUNCH'",
    ABSENT: "d.result_status='ABSENT'",
    GEOFENCE: fence
  };
  return conditions[status] ? ` AND ${conditions[status]}` : '';
}

function numericSummary(row) {
  return {
    scheduled: Number(row.scheduled || 0),
    present: Number(row.present || 0),
    normal: Number(row.normal || 0),
    late: Number(row.late || 0),
    earlyLeave: Number(row.earlyLeave || 0),
    missingPunch: Number(row.missingPunch || 0),
    absent: Number(row.absent || 0),
    geofenceException: Number(row.geofenceException || 0),
    pendingReview: Number(row.pendingReview || 0)
  };
}

async function getWorkbench(companyId, user, query = {}) {
  const projectId = positiveId(query.projectId);
  const date = String(query.date || '');
  const status = String(query.status || 'PENDING').toUpperCase();
  const keywordText = String(query.keyword || '').trim();
  if (!projectId || !validDate(date) || !STATUS_FILTERS.has(status) || keywordText.length > 50) {
    throw createError('考勤工作台查询参数无效', 400, 'INVALID_WORKBENCH_QUERY');
  }

  const aggregateParams = { companyId, projectId, date };
  const aggregateScope = projectScope(user, aggregateParams, 'p');
  const fence = geofenceException('d');
  const correction = pendingCorrection('d');
  const aggregateRows = await database.query(`SELECT p.id AS projectId,
      COALESCE(closure.status,'OPEN') AS closureStatus,
      COALESCE(closure.version_no,0) AS closureVersionNo,closure.confirmed_at AS confirmedAt,
      COUNT(DISTINCT CASE WHEN s.schedule_status<>'REST' THEN s.employee_id END) AS scheduled,
      COUNT(DISTINCT CASE WHEN d.first_in_at IS NOT NULL OR d.last_out_at IS NOT NULL THEN d.employee_id END) AS present,
      COUNT(DISTINCT CASE WHEN d.result_status='NORMAL' THEN d.employee_id END) AS normal,
      COUNT(DISTINCT CASE WHEN d.result_status='LATE' OR d.late_minutes>0 THEN d.employee_id END) AS late,
      COUNT(DISTINCT CASE WHEN d.result_status='EARLY_LEAVE' OR d.early_leave_minutes>0 THEN d.employee_id END) AS earlyLeave,
      COUNT(DISTINCT CASE WHEN d.result_status='MISSING_PUNCH' THEN d.employee_id END) AS missingPunch,
      COUNT(DISTINCT CASE WHEN d.result_status='ABSENT' THEN d.employee_id END) AS absent,
      COUNT(DISTINCT CASE WHEN ${fence} THEN d.employee_id END) AS geofenceException,
      COUNT(DISTINCT CASE WHEN (d.review_status<>'APPROVED'
        AND (d.result_status='MISSING_PUNCH' OR ${fence})) OR ${correction} THEN d.employee_id END) AS pendingReview
    FROM labor_project p
    LEFT JOIN attendance_schedules s ON s.company_id=p.company_id AND s.project_id=p.id AND s.shift_date=:date
    LEFT JOIN attendance_daily_results d ON d.company_id=s.company_id AND d.project_id=s.project_id
      AND d.employee_id=s.employee_id AND d.shift_date=s.shift_date
    LEFT JOIN attendance_daily_closures closure ON closure.company_id=p.company_id
      AND closure.project_id=p.id AND closure.shift_date=:date
    WHERE p.company_id=:companyId AND p.id=:projectId${aggregateScope}
    GROUP BY p.id,closure.status,closure.version_no,closure.confirmed_at`, aggregateParams);
  const aggregate = aggregateRows[0];
  if (!aggregate) throw createError('项目不存在或无权访问', 403, 'PROJECT_FORBIDDEN');

  const detailParams = { companyId, projectId, date };
  const detailScope = projectScope(user, detailParams, 'p');
  let keywordCondition = '';
  if (keywordText) {
    detailParams.keyword = `%${keywordText}%`;
    keywordCondition = ' AND e.name LIKE :keyword';
  }
  const list = await database.query(`SELECT d.id AS resultId,d.employee_id AS employeeId,e.name,
      d.first_in_at AS firstInAt,d.last_out_at AS lastOutAt,d.worked_minutes AS workedMinutes,
      (d.approved_normal_minutes+d.approved_overtime_minutes) AS approvedMinutes,d.result_status AS resultStatus,
      (SELECT punch.geofence_status FROM attendance_punches punch
        WHERE punch.company_id=d.company_id AND punch.project_id=d.project_id
          AND punch.employee_id=d.employee_id AND punch.shift_date=d.shift_date
        ORDER BY punch.punch_time DESC LIMIT 1) AS geofenceStatus,
      CASE
        WHEN ${pendingCorrection('d')} THEN '存在待审核申请'
        WHEN d.result_status='MISSING_PUNCH' THEN '缺少打卡'
        WHEN ${geofenceException('d')} THEN '定位异常待核实'
        ELSE NULL
      END AS pendingReason
    FROM attendance_daily_results d
    JOIN labor_project p ON p.id=d.project_id AND p.company_id=d.company_id
    JOIN hr_employee e ON e.id=d.employee_id AND e.company_id=d.company_id
    WHERE d.company_id=:companyId AND d.project_id=:projectId AND d.shift_date=:date${detailScope}
      ${statusCondition(status)}${keywordCondition}
    ORDER BY e.name,d.employee_id`, detailParams);

  const mode = await modeFor({ execute: async (sql, values) => [await database.query(sql, values)] },
    companyId, projectId, date);
  if (mode.attendanceMode === 'LEGACY') {
    return {
      closure: {
        status: aggregate.closureStatus || 'OPEN',
        versionNo: Number(aggregate.closureVersionNo || 0),
        confirmedAt: aggregate.confirmedAt || null
      },
      summary: numericSummary(aggregate),
      list
    };
  }

  const attributionParams = { companyId, projectId, date };
  const attributionScope = projectScope(user, attributionParams, 'project');
  let attributionKeyword = '';
  if (keywordText) {
    attributionParams.keyword = `%${keywordText}%`;
    attributionKeyword = ' AND e.name LIKE :keyword';
  }
  const pendingAttributions = await database.query(`SELECT a.punch_id AS punchId,
      p.employee_id AS employeeId,e.name,p.punch_type AS punchType,
      p.punch_time AS punchTime,p.geofence_status AS geofenceStatus,a.reason
    FROM attendance_punch_attributions a
    JOIN attendance_punches p ON p.id=a.punch_id AND p.company_id=a.company_id
    JOIN hr_employee e ON e.id=p.employee_id AND e.company_id=p.company_id
    JOIN labor_project project ON project.id=a.project_id AND project.company_id=a.company_id
    WHERE a.company_id=:companyId AND a.project_id=:projectId AND a.work_date=:date
      AND a.status='PENDING'${attributionScope}${attributionKeyword}
    ORDER BY e.name,p.punch_time,p.id`, attributionParams);

  const punchParams = { companyId, projectId, date };
  const punchScope = projectScope(user, punchParams, 'project');
  const punchRows = await database.query(`SELECT
      COUNT(DISTINCT punch.employee_id) AS punched,
      COUNT(DISTINCT CASE WHEN daily.first_in_at IS NOT NULL AND daily.last_out_at IS NOT NULL
        THEN punch.employee_id END) AS complete,
      COUNT(DISTINCT CASE WHEN attribution.status='PENDING' THEN punch.employee_id END) AS pendingAttribution
    FROM attendance_punches punch
    LEFT JOIN attendance_punch_attributions attribution ON attribution.company_id=punch.company_id
      AND attribution.punch_id=punch.id
    JOIN labor_project project ON project.company_id=punch.company_id
      AND project.id=COALESCE(attribution.project_id,punch.project_id)
    LEFT JOIN attendance_daily_results daily ON daily.company_id=punch.company_id
      AND daily.project_id=project.id AND daily.employee_id=punch.employee_id
      AND daily.shift_date=COALESCE(attribution.work_date,punch.shift_date)
    WHERE project.company_id=:companyId AND project.id=:projectId${punchScope}
      AND COALESCE(attribution.work_date,punch.shift_date)=:date`, punchParams);

  const noPunchParams = { companyId, projectId, date };
  const noPunchScope = projectScope(user, noPunchParams, 'project');
  const noPunchList = await database.query(`SELECT j.employee_id AS employeeId,e.name
    FROM hr_employee_job j
    JOIN hr_employee e ON e.id=j.employee_id AND e.company_id=j.company_id
    JOIN labor_project project ON project.id=j.project_id AND project.company_id=j.company_id
    WHERE j.company_id=:companyId AND j.project_id=:projectId${noPunchScope}
      AND j.hire_date IS NOT NULL AND j.hire_date<=:date
      AND (e.deleted_at IS NULL OR DATE(e.deleted_at)>:date)
      AND NOT EXISTS (SELECT 1 FROM hr_employee_job newer
        WHERE newer.company_id=j.company_id AND newer.employee_id=j.employee_id
          AND newer.hire_date IS NOT NULL AND newer.hire_date<=:date
          AND (newer.hire_date>j.hire_date OR
            (newer.hire_date=j.hire_date AND newer.id>j.id)))
      AND NOT EXISTS (SELECT 1 FROM hr_resignation resignation
        WHERE resignation.company_id=j.company_id AND resignation.employee_id=j.employee_id
          AND resignation.leave_date>=j.hire_date AND resignation.leave_date<:date
          AND resignation.leave_date<COALESCE((SELECT MIN(next_job.hire_date)
            FROM hr_employee_job next_job WHERE next_job.company_id=j.company_id
              AND next_job.employee_id=j.employee_id AND next_job.hire_date>j.hire_date),'9999-12-31'))
      AND NOT EXISTS (SELECT 1 FROM attendance_punches punch
        LEFT JOIN attendance_punch_attributions attribution ON attribution.company_id=punch.company_id
          AND attribution.punch_id=punch.id
        WHERE punch.company_id=j.company_id AND punch.employee_id=j.employee_id
          AND COALESCE(attribution.project_id,punch.project_id)=:projectId
          AND COALESCE(attribution.work_date,punch.shift_date)=:date)
    ORDER BY e.name,j.employee_id`, noPunchParams);

  const punchSummary = punchRows[0] || {};
  const oldSummary = numericSummary(aggregate);

  return {
    closure: {
      status: aggregate.closureStatus || 'OPEN',
      versionNo: Number(aggregate.closureVersionNo || 0),
      confirmedAt: aggregate.confirmedAt || null
    },
    summary: {
      ...oldSummary,
      punched: Number(punchSummary.punched || 0),
      complete: Number(punchSummary.complete || 0),
      noPunch: noPunchList.length,
      pendingReview: oldSummary.pendingReview + Number(punchSummary.pendingAttribution || 0)
    },
    list: ['PENDING', 'ALL'].includes(status) ? [
      ...pendingAttributions.map(row => ({
        punchId: Number(row.punchId), employeeId: Number(row.employeeId), name: row.name,
        firstInAt: row.punchType === 'IN' ? row.punchTime : null,
        lastOutAt: row.punchType === 'OUT' ? row.punchTime : null,
        workedMinutes: 0, approvedMinutes: 0, resultStatus: 'PENDING_ATTRIBUTION',
        geofenceStatus: row.geofenceStatus, pendingReason: row.reason || '打卡归属待核实'
      })), ...list
    ] : list,
    noPunchList
  };
}

module.exports = { getWorkbench, validDate, statusCondition };
