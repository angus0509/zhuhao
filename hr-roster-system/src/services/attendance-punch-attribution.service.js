// 文件：src/services/attendance-punch-attribution.service.js；原始打卡的衍生归属单独留存。
async function recordAttribution(client, values) {
  const [inserted] = await client.execute(`INSERT INTO attendance_punch_attributions
    (company_id,punch_id,project_id,work_date,shift_type,status,reason)
    VALUES (:companyId,:punchId,:projectId,:workDate,:shiftType,:status,:reason)`, values);
  return { id: Number(inserted.insertId), workDate: values.workDate,
    shiftType: values.shiftType, status: values.status };
}

async function findOpenIn(client, { companyId, employeeId, punchTime,
  includePending = false, projectId = null, workDate = null }) {
  const [rows] = await client.execute(`SELECT p.id AS punchId,a.project_id AS projectId,
      a.work_date AS workDate,a.shift_type AS shiftType
    FROM attendance_punches p
    JOIN attendance_punch_attributions a ON a.company_id=p.company_id AND a.punch_id=p.id
    WHERE p.company_id=:companyId AND p.employee_id=:employeeId AND p.punch_type='IN'
      AND (a.status='RESOLVED' OR (:includePending=1 AND a.status='PENDING'))
      AND (:projectId IS NULL OR a.project_id=:projectId)
      AND (:workDate IS NULL OR a.work_date=:workDate)
      AND p.punch_time<=:punchTime
      AND p.punch_time>=DATE_SUB(:punchTime,INTERVAL 24 HOUR)
      AND NOT EXISTS (SELECT 1 FROM attendance_punches out_p
        JOIN attendance_punch_attributions out_a ON out_a.company_id=out_p.company_id
          AND out_a.punch_id=out_p.id
        WHERE out_p.company_id=p.company_id AND out_p.employee_id=p.employee_id
          AND out_p.punch_type='OUT' AND out_a.project_id=a.project_id
          AND out_a.work_date=a.work_date AND out_a.status='RESOLVED'
          AND out_p.punch_time>p.punch_time AND out_p.punch_time<:punchTime)
    ORDER BY p.punch_time DESC LIMIT 2 FOR UPDATE`, {
    companyId, employeeId, punchTime, includePending: includePending ? 1 : 0,
    projectId, workDate
  });
  return rows;
}

module.exports = { recordAttribution, findOpenIn };
