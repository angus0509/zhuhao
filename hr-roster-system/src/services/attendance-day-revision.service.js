const { createError } = require('../utils/response');

// 文件：src/services/attendance-day-revision.service.js；调用方先锁项目，再按日期升序锁版本行。
async function lockDayRevision(client, { companyId, projectId, workDate }) {
  const values = { companyId, projectId, workDate };
  await client.execute(`INSERT IGNORE INTO attendance_day_revisions
    (company_id,project_id,work_date,revision)
    VALUES (:companyId,:projectId,:workDate,0)`, values);
  const [rows] = await client.execute(`SELECT revision FROM attendance_day_revisions
    WHERE company_id=:companyId AND project_id=:projectId AND work_date=:workDate
    FOR UPDATE`, values);
  return Number(rows[0].revision);
}

async function bumpDayRevisions(client, { companyId, projectId, workDates }) {
  const versions = new Map();
  for (const workDate of [...new Set(workDates)].sort()) {
    const values = { companyId, projectId, workDate };
    const current = await lockDayRevision(client, values);
    await client.execute(`UPDATE attendance_day_revisions SET revision=revision+1
      WHERE company_id=:companyId AND project_id=:projectId AND work_date=:workDate`, values);
    versions.set(workDate, current + 1);
  }
  return versions;
}

async function assertClosureInputRevision(client, { companyId, projectId, workDate, inputRevision }) {
  const current = await lockDayRevision(client, { companyId, projectId, workDate });
  if (current !== Number(inputRevision)) {
    throw createError('考勤确认后输入已变更，请重新打开并确认', 409,
      'ATTENDANCE_CHANGED_AFTER_CLOSURE');
  }
  return current;
}

module.exports = { lockDayRevision, bumpDayRevisions, assertClosureInputRevision };
