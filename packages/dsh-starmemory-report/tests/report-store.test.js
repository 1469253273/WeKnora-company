import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { markdownToBlocks } from '../report-store.js';
import { ReportStore } from '../report-store.js';

function tempStore() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'starreport-test-'));
  return { store: new ReportStore({ rootDir: root }), root };
}

const htmlTemplate = `<!doctype html><html><head><style>
body { background: #f4f7f9; color: #102a43; font-family: Georgia, serif; }
.cover { border-top: 6px solid #0f766e; }
</style></head><body><div class="cover"><h1>{{title}}</h1></div>
{{content}}
<footer>ACME Confidential</footer></body></html>`;

test('markdown becomes typed report blocks including tables and lists', () => {
  const blocks = markdownToBlocks(`# 结论

这是一段**重点**。

- 第一点
- 第二点

| 指标 | 数值 |
| --- | ---: |
| 收入 | 100 |

\`\`\`js
console.log(1)
\`\`\``);
  assert.deepEqual(blocks.map(block => block.type), ['heading', 'paragraph', 'bullets', 'table', 'code']);
  assert.equal(blocks[0].level, 1);
  assert.equal(blocks[3].columns[1], '数值');
});

test('templates can be uploaded and referenced by a report, then rendered progressively', async () => {
  const { store, root } = tempStore();
  try {
    const template = await store.addTemplate({
      name: '公司分析报告模板',
      fileName: 'company-report.html',
      mime: 'text/html',
      base64: Buffer.from(htmlTemplate).toString('base64'),
    });
    assert.equal(template.kind, 'html');
    assert.equal(template.hasContentPlaceholder, true);
    assert.ok(template.colors.includes('#102a43'));
    assert.deepEqual(template.outline, ['{{title}}']);
    assert.equal(store.listTemplates().length, 1);

    const started = store.startReport({
      title: '季度分析', kind: 'report', templateIds: [template.id],
      sections: ['背景', '分析', '结论'],
    });
    assert.equal(started.progress.total, 3);
    assert.equal(started.progress.done, 0);
    assert.equal(started.document.sections[0].status, 'writing');
    assert.match(started.html, /待撰写|正在撰写/);
    assert.match(started.html, /ACME Confidential/);

    const first = started.document.sections[0];
    const afterFirst = store.writeSection(started.document.id, first.id,
      '## 市场背景\n\n需求正在**增长**。\n\n- 客户 A\n- 客户 B');
    assert.equal(afterFirst.progress.done, 1);
    assert.match(afterFirst.document.sections[0].markdown, /## 市场背景/);
    assert.match(afterFirst.html, /市场背景/);
    assert.match(afterFirst.html, /<strong>增长<\/strong>/);
    assert.equal(afterFirst.document.sections[1].status, 'writing');

    const second = started.document.sections[1];
    const afterSecond = store.writeSection(started.document.id, second.id,
      '| 指标 | 数值 |\n| --- | --- |\n| 收入 | 100 |');
    assert.equal(afterSecond.progress.done, 2);
    assert.match(afterSecond.html, /<table>/);

    const afterAdd = store.addSection(started.document.id, '附录');
    assert.equal(afterAdd.progress.total, 4);
    assert.equal(store.listReports()[0].id, started.document.id);
    assert.doesNotThrow(() => store.getReportDocument(started.document.id));

    assert.ok(existsSync(store.reportHtmlPath(started.document.id)));
    assert.throws(() => store.getReportDocument('../../etc/passwd'), /Invalid report id/);
    assert.throws(() => store.getTemplate('../secret'), /Invalid template id/);
    assert.ok(root.includes('starreport-test-'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('exports real DOCX and PPTX files after sections are written', async () => {
  const { store, root } = tempStore();
  try {
    const started = store.startReport({ title: '导出测试', sections: ['概述'] });
    store.writeSection(started.document.id, started.document.sections[0].id,
      '# 概述\n\n这是一段分析。\n\n- 要点一\n- 要点二');
    const result = await store.exportReport(started.document.id, ['html', 'docx', 'pptx']);
    assert.deepEqual(Object.keys(result.files).sort(), ['docx', 'html', 'pptx']);
    for (const format of ['docx', 'pptx']) {
      const file = result.files[format].path;
      assert.ok(existsSync(file));
      assert.equal(readFileSync(file).subarray(0, 2).toString(), 'PK');
    }
    assert.match(readFileSync(result.files.html.path, 'utf8'), /这是一段分析/);
    assert.ok(store.getReportDocument(started.document.id).exports.docx);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
