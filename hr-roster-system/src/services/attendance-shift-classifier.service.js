// 文件：src/services/attendance-shift-classifier.service.js；只识别唯一的白/夜班时间候选。
const HOUR_MS = 60 * 60 * 1000;
const SHANGHAI = 'Asia/Shanghai';

function shanghaiDate(value) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: SHANGHAI, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(value);
  const part = type => parts.find(item => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function previousDate(date) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() - 1);
  return value.toISOString().slice(0, 10);
}

function classifyFirstIn({ punchedAt, rules = [] }) {
  const instant = punchedAt instanceof Date ? punchedAt : new Date(punchedAt);
  if (Number.isNaN(instant.getTime())) {
    throw new TypeError('打卡时间无效');
  }
  const workDate = shanghaiDate(instant);
  const candidates = [];
  for (const candidateDate of [previousDate(workDate), workDate]) {
    for (const rule of rules) {
      if (rule.effectiveWorkDate && rule.effectiveWorkDate !== candidateDate) continue;
      if (!['DAY', 'NIGHT'].includes(rule.shiftType)
        || !/^\d{2}:\d{2}(?::\d{2})?$/.test(String(rule.workStartTime || ''))
        || !Number.isInteger(Number(rule.projectShiftRuleId))) continue;
      const startMs = Date.parse(`${candidateDate}T${String(rule.workStartTime).slice(0, 8).padEnd(8, ':00')}+08:00`);
      if (!Number.isFinite(startMs)) continue;
      const punchedMs = instant.getTime();
      if (punchedMs >= startMs - 4 * HOUR_MS && punchedMs <= startMs + 6 * HOUR_MS) {
        candidates.push({ workDate: candidateDate, shiftType: rule.shiftType,
          ruleId: Number(rule.projectShiftRuleId) });
      }
    }
  }
  if (candidates.length !== 1) {
    return { status: 'PENDING', workDate, shiftType: null,
      reason: candidates.length ? '班次候选冲突' : '无法按班次时间识别' };
  }
  return { status: 'RESOLVED', ...candidates[0] };
}

module.exports = { classifyFirstIn };
