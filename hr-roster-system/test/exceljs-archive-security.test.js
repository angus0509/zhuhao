// test/exceljs-archive-security.test.js：仅在随机临时目录内验证解压边界和 ExcelJS 兼容性。
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { createRequire } = require('node:module');
const ExcelJS = require('exceljs');
const excelRequire = createRequire(require.resolve('exceljs/package.json'));
const JSZip = excelRequire('jszip');
const unzipper = excelRequire('unzipper');

async function extract(buffer, destination) {
  const extractor = unzipper.Extract({ path: destination });
  const completed = extractor.promise();
  Readable.from([buffer]).pipe(extractor);
  return completed;
}

async function main() {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'hr-excel-archive-test-'));
  try {
    const destination = path.join(temporary, 'destination');
    const outside = path.join(temporary, 'destination-sibling', 'probe.txt');
    const malicious = new JSZip();
    malicious.file('../destination-sibling/probe.txt', 'test-only');
    // 安全实现可以跳过或拒绝越界条目，但绝不能写入目标目录以外。
    await extract(await malicious.generateAsync({ type: 'nodebuffer' }), destination).catch(() => {});
    await assert.rejects(fs.access(outside), { code: 'ENOENT' }, '相同路径前缀的兄弟目录不能被误判为解压目录内部');

    const normal = new JSZip();
    normal.file('folder/正常文件.txt', '验证内容');
    await extract(await normal.generateAsync({ type: 'nodebuffer' }), destination);
    assert.equal(await fs.readFile(path.join(destination, 'folder/正常文件.txt'), 'utf8'), '验证内容');

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('导入导出验证');
    sheet.addRow(['项目', '金额', '日期']);
    sheet.addRow(['测试项目', 123.45, new Date('2026-12-08T00:00:00Z')]);
    sheet.getCell('B2').numFmt = '0.00';
    sheet.getCell('C2').numFmt = 'yyyy-mm-dd';
    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(buffer);
    assert.equal(loaded.getWorksheet(1).getCell('A2').value, '测试项目');
    assert.equal(loaded.getWorksheet(1).getCell('B2').value, 123.45);
    assert.equal(loaded.getWorksheet(1).getCell('C2').value.toISOString(), '2026-12-08T00:00:00.000Z');

    // 流式读取会真正调用 ExcelJS 的 unzipper 依赖，覆盖 override 的接口兼容性。
    const rows = [];
    // 流式夹具将工作簿元数据放在工作表之前，避免 ExcelJS 4.4.0 已有的乱序解析问题。
    const archive = await JSZip.loadAsync(buffer);
    const ordered = new JSZip();
    const firstEntries = ['xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/sharedStrings.xml', 'xl/styles.xml'];
    const files = [...firstEntries, ...Object.keys(archive.files).filter(name => !firstEntries.includes(name))];
    for (const name of files) {
      const file = archive.file(name);
      if (file) ordered.file(name, await file.async('nodebuffer'), { createFolders: false });
    }
    const streamBuffer = await ordered.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    const reader = new ExcelJS.stream.xlsx.WorkbookReader(Readable.from([streamBuffer]), { sharedStrings: 'cache', styles: 'cache' });
    for await (const worksheet of reader) {
      for await (const row of worksheet) rows.push(row.values.slice(1));
    }
    assert.equal(rows.length, 2);
    assert.deepEqual(rows[0], ['项目', '金额', '日期']);
    assert.equal(rows[1][0], '测试项目');
    assert.equal(rows[1][1], 123.45);
    assert.equal(rows[1][2].toISOString(), '2026-12-08T00:00:00.000Z');
    console.log('exceljs-archive-security-tests-ok');
  } finally {
    await fs.rm(temporary, { recursive: true, force: true });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
