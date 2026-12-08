// test/employee-reonboard.test.js：使用虚构身份验证跨项目重新办理的事务边界。
const assert = require('node:assert/strict');
process.env.DATA_ENCRYPT_KEY = '12345678901234567890123456789012';
const db = require('../src/db');
const service = require('../src/services/employee.service');
const { sha256 } = require('../src/utils/crypto');
const original = { first: db.first, query: db.query, transaction: db.transaction };
const user = { id: 9, dataScope: 5, permissions: ['employee:create'] };
const body = { name: '回归测试员工', idCardNo: '000000200001010000', customerId: 22, projectId: 32, positionId: 42, employeeStatus: 1, reonboardConfirmed: true };
function fixture({ status = 3, companyId = 7, allowed = true, blacklisted = false } = {}) {
  let row = { id: 88, company_id: companyId, employee_no: 'TEST88', employee_status: status, id_card_hash: sha256(body.idCardNo) };
  const calls = [];
  const connection = { execute: async (sql, params) => {
    calls.push({ sql, params });
    if (/^\s*SELECT/.test(sql)) {
      if (sql.includes('FROM hr_company')) return [[{ id: 7 }]];
      if (sql.includes('dept_code=:deptCode')) return [[{ id: 8, status: 1 }]];
      if (sql.includes('FROM sys_user_project')) return [allowed ? [{ id: 32 }] : []];
      if (sql.includes('FROM hr_recruitment_channel')) return [[{ id: 16, status: 1 }]];
      if (sql.includes('FROM person_blacklist')) return [blacklisted ? [{ blacklist_reason: '测试限制' }] : []];
      if (sql.includes('FROM hr_employee') && sql.includes('FOR UPDATE')) {
        assert.equal(params.companyId, 7);
        assert.equal(params.idCardHash, sha256(body.idCardNo));
        assert.ok(sql.includes('deleted_at IS NULL'));
        return [row.company_id === params.companyId ? [{ ...row }] : []];
      }
      if (sql.includes('SELECT id FROM hr_employee')) {
        if (sql.includes('id_card_hash') && Number(params.employeeId) !== row.id && row.company_id === params.companyId) return [[{ id: row.id }]];
        return [[]];
      }
      if (sql.includes('FROM crm_customer') || sql.includes('FROM hr_department') || sql.includes('FROM hr_position') || sql.includes('FROM labor_project')) return [[{ id: 1 }]];
      if (sql.includes('SELECT e.id,e.name,e.id_card_hash')) return [[]];
      throw new Error('未模拟的读取：' + sql);
    }
    if (/UPDATE hr_employee\s/.test(sql)) row.employee_status = params.employeeStatus;
    return [{ affectedRows: 1, insertId: 301 }];
  } };
  // 模拟数据库事务的串行锁及回滚；另行断言真实 SQL 具有 FOR UPDATE。
  let queue = Promise.resolve();
  db.transaction = callback => {
    const result = queue.then(async () => {
      const before = { ...row };
      try { return await callback(connection); } catch (error) { row = before; throw error; }
    });
    queue = result.catch(() => {});
    return result;
  };
  return { calls };
}
async function main() {
  db.first = async sql => sql.includes('SELECT id,employee_status') ? { id: 88, employeeStatus: 3, lifecycleStatus: 'LEFT' } : null;
  db.query = async () => [];
  const precheck = await service.precheckEmployee(7, body, user);
  assert.equal(precheck.checks.duplicate.canReonboard, true, '范围外离职员工可申请重新办理');
  assert.equal(precheck.checks.duplicate.employeeId, null);
  assert.equal(precheck.checks.duplicate.canOpen, false);
  assert.equal(precheck.checks.duplicate.employeeName, '');
  assert.equal(precheck.checks.duplicate.projectName, '');
  assert.equal((await service.precheckEmployee(7, body, { ...user, permissions: [] })).checks.duplicate.canReonboard, false);
  for (const status of [3, 5]) {
    const { calls } = fixture({ status });
    assert.equal((await service.createEmployee(7, body, 9, user)).employeeId, 88);
    assert.equal(calls.filter(c => /INSERT INTO hr_employee\s/.test(c.sql)).length, 0);
    assert.equal(calls.filter(c => c.sql.includes('INSERT INTO hr_employee_job')).length, 1);
    assert.equal(calls.find(c => c.sql.includes('INSERT INTO hr_employee_job')).params.projectId, 32);
    assert.ok(calls.some(c => c.sql.includes('FOR UPDATE') && c.sql.includes('id_card_hash')));
    assert.ok(calls.some(c => c.sql.includes('UPDATE hr_employee_job SET job_status=2')));
    assert.ok(calls.some(c => c.params?.taskType === 'ARRIVAL' && c.params.sourceId === 301));
    assert.ok(!calls.some(c => /DELETE|UPDATE hr_employee_job.*customer_id/.test(c.sql)));
  }
  for (const status of [1, 2, 4, 6]) {
    const { calls } = fixture({ status });
    await assert.rejects(service.createEmployee(7, body, 9, user), /只有离职或未入职/);
    assert.ok(!calls.some(c => c.sql.includes('INSERT INTO hr_employee_job')));
  }
  fixture({ allowed: false });
  await assert.rejects(service.createEmployee(7, body, 9, user), /无权向该项目/);
  fixture({ companyId: 8 });
  await assert.rejects(service.createEmployee(7, body, 9, user), /未找到可重新办理/);
  fixture({ blacklisted: true });
  await assert.rejects(service.createEmployee(7, body, 9, user), /黑名单/);
  fixture();
  await assert.rejects(service.createEmployee(7, body, 9, { ...user, permissions: [] }), /无权重新办理/);
  fixture();
  await assert.rejects(service.createEmployee(7, { ...body, reonboardConfirmed: false }, 9, user), /已存在员工档案/);
  fixture();
  await assert.rejects(service.createEmployee(7, { ...body, employeeStatus: 6 }, 9, user), /待到岗或在职补录/);
  fixture();
  await assert.rejects(service.createEmployee(7, { ...body, employeeStatus: 2 }, 9, user), /先录入为待到岗/);
  const active = fixture();
  await service.createEmployee(7, { ...body, employeeStatus: 2, employmentType: 1, workType: 1, hireDate: '2026-12-08' }, 9, user, { allowHistoricalActive: true });
  assert.equal(active.calls.find(c => /UPDATE hr_employee\s/.test(c.sql)).params.employeeStatus, 2);
  assert.ok(!active.calls.some(c => c.params?.taskType === 'ARRIVAL'));
  fixture();
  await assert.rejects(service.createEmployee(7, { ...body, projectId: null }, 9, { ...user, dataScope: 1 }), /选择.*项目/);
  const submitted = fixture();
  await service.createEmployee(7, { ...body, channelSource: '本次渠道', remark: '本次备注', address: '测试地址', bankCardNo: '0000000000000000' }, 9, user);
  const saved = submitted.calls.find(c => /UPDATE hr_employee\s/.test(c.sql)).params;
  assert.equal(saved.channelSource, '本次渠道');
  assert.equal(saved.remark, '本次备注');
  assert.notEqual(saved.address, '测试地址');
  assert.notEqual(saved.bankCardNo, '0000000000000000');
  assert.ok(saved.bankCardNo);
  const repeated = fixture();
  const results = await Promise.allSettled([service.createEmployee(7, body, 9, user), service.createEmployee(7, body, 9, user)]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(repeated.calls.filter(c => c.sql.includes('INSERT INTO hr_employee_job')).length, 1);
  console.log('employee reonboard tests passed');
}
main().finally(() => Object.assign(db, original)).catch(error => { console.error(error); process.exitCode = 1; });
