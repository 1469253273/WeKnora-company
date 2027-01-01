import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { apply, Config } from '../index.js';

test('registers StarReport tools, API route, and writes a report through them', async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'starreport-index-test-'));
  const tools = new Map();
  const routes = new Map();
  const ctx = {
    effect(fn) { return fn(); },
    logger: { warn() {} },
    tools: { register(tool) { tools.set(tool.name, tool); return () => tools.delete(tool.name); } },
    connection: { fetch: { register(route) { routes.set(route.path, route); } } },
  };
  try {
    apply(ctx, Config({ libraryDir: root }));
    assert.ok(routes.has('/api/starmemory-report/api'));
    assert.ok(tools.has('starreport_start'));
    assert.ok(tools.has('starreport_write_section'));
    assert.ok(tools.has('starreport_export'));

    const started = await tools.get('starreport_start').execute({
      title: '工具链路测试', sections: ['背景', '结论'], kind: 'report',
    }, {});
    assert.equal(started.progress.total, 2);
    const firstId = started.sections[0].id;
    const wrote = await tools.get('starreport_write_section').execute({
      reportId: started.reportId, sectionId: firstId, markdown: '## 背景\n\n这是一段背景。',
    }, {});
    assert.equal(wrote.progress.done, 1);
    assert.equal(wrote.nextSectionTitle, '结论');
    const added = await tools.get('starreport_add_section').execute({
      reportId: started.reportId, title: '附录',
    }, {});
    assert.equal(added.progress.total, 3);
    const status = await tools.get('starreport_status').execute({ reportId: started.reportId }, {});
    assert.equal(status.reportId, started.reportId);

    const exported = await tools.get('starreport_export').execute({
      reportId: started.reportId, formats: ['docx', 'pptx'],
    }, {});
    assert.ok(exported.files.docx.path.startsWith(root));
    assert.ok(exported.files.pptx.path.startsWith(root));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
