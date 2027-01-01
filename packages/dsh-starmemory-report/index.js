import Schema from '@deepseek-ai/schemastery';

import { createReportHttpHandler, REPORT_ROUTE } from './host.js';
import { ReportStore, resolveLibraryDir } from './report-store.js';

export const name = 'starmemory-report';
export const inject = ['connection', 'tools'];

export const Config = Schema.object({
  libraryDir: Schema.string().default('').description('可选：StarReport 模板与报告文件目录；留空使用 ~/.starreport'),
});

const OBJECT = { type: 'object', additionalProperties: true };

function text(value) {
  return Array.isArray(value) ? value.filter(Boolean).join('\n') : String(value ?? '');
}

function renderJson(_args, value) {
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }];
}

function sectionSummary(section) {
  return {
    id: section.id,
    title: section.title,
    status: section.status,
    blockCount: Array.isArray(section.blocks) ? section.blocks.length : 0,
  };
}

function toolReport(state) {
  const doc = state.document;
  const next = doc.sections.find(section => section.status === 'writing')
    || doc.sections.find(section => section.status !== 'done')
    || null;
  return {
    reportId: doc.id,
    title: doc.title,
    kind: doc.kind,
    status: doc.status,
    version: state.version,
    progress: state.progress,
    templateIds: doc.templateIds,
    sections: doc.sections.map(sectionSummary),
    nextSectionId: next?.id,
    nextSectionTitle: next?.title,
    livePreview: '对话右侧的 StarReport 报告工作区会自动打开并逐块刷新；如未打开，点击对话输入区旁的「报告室」按钮，或在右侧栏的引导页选择「StarMemory 报告室」。',
  };
}

function errorMessage(error) {
  return `StarReport 操作失败：${error?.message || error}`;
}

export function apply(ctx, config = {}) {
  const store = new ReportStore({ config });

  function tryCall(fn) {
    try { return fn(); } catch (error) { throw new Error(errorMessage(error)); }
  }

  async function callAsync(fn) {
    try { return await fn(); } catch (error) { throw new Error(errorMessage(error)); }
  }

  const tools = [
    {
      name: 'starreport_templates',
      description: '列出 StarMemory 报告室当前可用的参考模板（用户可上传多份 HTML/CSS/Markdown/DOCX/PPTX）。开始写报告前先调用本工具，模板 ID 可传给 starreport_start。模板不会自动消费；需要细节时调用 starreport_template_info。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: { schema: OBJECT, render: renderJson },
      timeoutMs: 20_000,
      isConcurrencySafe: () => true,
      async execute() {
        return tryCall(() => ({
          templates: store.listTemplates().map(item => ({
            ...item,
            summary: String(item.summary || '').slice(0, 700),
            outline: item.outline.slice(0, 12),
          })),
          hint: '用 starreport_template_info 查看单个模板的结构摘要；不选择模板时用内置排版。',
        }));
      },
    },
    {
      name: 'starreport_template_info',
      description: '读取一个 StarMemory 报告模板的摘要、章节提纲、配色、是否有 HTML 内容占位符。写作前用模板的章节结构和语气作参考，不要逐字照抄模板正文。',
      parameters: {
        type: 'object',
        properties: { templateId: { type: 'string', description: '来自 starreport_templates 的模板 ID。' } },
        required: ['templateId'], additionalProperties: false,
      },
      output: { schema: OBJECT, render: renderJson },
      timeoutMs: 20_000,
      isConcurrencySafe: () => true,
      async execute(args) {
        const template = tryCall(() => store.getTemplate(args?.templateId));
        if (!template) throw new Error('模板不存在');
        return {
          id: template.id, name: template.name, kind: template.kind, fileName: template.fileName,
          summary: template.summary, outline: template.outline, colors: template.colors,
          hasContentPlaceholder: template.hasContentPlaceholder,
          note: template.kind === 'html' && !template.hasContentPlaceholder
            ? '这个 HTML 模板没有 {{content}} 占位符；样式会被复用，正文由内置排版生成。'
            : undefined,
        };
      },
    },
    {
      name: 'starreport_start',
      description: '新建一份 StarMemory 报告。必须先给出分节大纲：sections 是字符串标题数组，每节之后用 starreport_write_section 单独写入。调用后报告页立即出现各节骨架（待撰写），每写完一节才刷新对应正文。kind 可用 report（报告/论文）或 slides（演示稿）。templateIds 可引用用户上传的模板；sources 可以放经 weknora_search 等查到的出处。写完后用 starreport_export 导出 HTML/DOCX/PPTX。',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '报告标题' },
          kind: { type: 'string', description: 'report 或 slides' },
          templateIds: { type: 'array', items: { type: 'string' }, description: '可选：要参考的模板 ID 数组' },
          sections: { type: 'array', items: { type: 'string' }, description: '按顺序的章节标题（至少一个）' },
          brief: { type: 'string', description: '可选：写作要求/风格摘要' },
          sources: { type: 'array', items: { type: 'object', additionalProperties: true }, description: '可选：参考来源 [{title,url,note}]' },
        },
        required: ['title', 'sections'], additionalProperties: false,
      },
      output: { schema: OBJECT, render: renderJson },
      timeoutMs: 30_000,
      isConcurrencySafe: () => false,
      async execute(args) {
        return tryCall(() => toolReport(store.startReport({
          title: args?.title, kind: args?.kind, templateIds: args?.templateIds,
          sections: args?.sections, brief: args?.brief, sources: args?.sources,
        })));
      },
    },
    {
      name: 'starreport_write_section',
      description: '把一节正文写入现有 StarMemory 报告；每次成功后 report.html 会立刻重新生成，前端预览会原地更新，所以应当一节一节调用，不要等全文写完才调用。markdown 支持段落/列表/引用/表格/代码块；小节标题已由 section 显示，正文不要再重复同一个标题。重复调用同一 sectionId 可修订该节。用户也可以在右侧报告工作区点小节名手动编辑同样的 Markdown。',
      parameters: {
        type: 'object',
        properties: {
          reportId: { type: 'string', description: 'starreport_start 返回的 reportId' },
          sectionId: { type: 'string', description: '要写入的 sectionId' },
          markdown: { type: 'string', description: '这一节的 Markdown 正文' },
        },
        required: ['reportId', 'sectionId', 'markdown'], additionalProperties: false,
      },
      output: { schema: OBJECT, render: renderJson },
      timeoutMs: 30_000,
      isConcurrencySafe: () => false,
      async execute(args) {
        return tryCall(() => {
          const state = store.writeSection(args?.reportId, args?.sectionId, args?.markdown);
          const view = toolReport(state);
          return {
            ...view,
            justWrittenSectionId: args.sectionId,
            message: '这一节已经写入，实时预览已更新。继续写下一节，或在最后调用 starreport_export。',
          };
        });
      },
    },
    {
      name: 'starreport_add_section',
      description: '写作过程中加一节（比如研究后需要补充新章节）。返回新的 sectionId；新章节默认在末尾，可用 afterSectionId 插入到指定章节后面。',
      parameters: {
        type: 'object',
        properties: {
          reportId: { type: 'string' },
          title: { type: 'string', description: '新章节标题' },
          afterSectionId: { type: 'string', description: '可选：插到这一节后面' },
        },
        required: ['reportId', 'title'], additionalProperties: false,
      },
      output: { schema: OBJECT, render: renderJson },
      timeoutMs: 20_000,
      isConcurrencySafe: () => false,
      async execute(args) {
        return tryCall(() => toolReport(store.addSection(args?.reportId, args?.title, args?.afterSectionId || '')));
      },
    },
    {
      name: 'starreport_set_sources',
      description: '设置报告的参考来源列表（标题、可选 URL、可选说明）。每次更新也会立即刷新 HTML 的来源段落。',
      parameters: {
        type: 'object',
        properties: {
          reportId: { type: 'string' },
          sources: { type: 'array', items: { type: 'object', additionalProperties: true }, description: '标题/URL/说明数组' },
        },
        required: ['reportId', 'sources'], additionalProperties: false,
      },
      output: { schema: OBJECT, render: renderJson },
      timeoutMs: 20_000,
      isConcurrencySafe: () => false,
      async execute(args) {
        return tryCall(() => toolReport(store.setSources(args?.reportId, args?.sources)));
      },
    },
    {
      name: 'starreport_status',
      description: '查看一份 StarReport 报告的当前节状态、进度和下一步应写的 sectionId。不会读取所有正文。',
      parameters: {
        type: 'object',
        properties: { reportId: { type: 'string' } },
        required: ['reportId'], additionalProperties: false,
      },
      output: { schema: OBJECT, render: renderJson },
      timeoutMs: 20_000,
      isConcurrencySafe: () => true,
      async execute(args) {
        return tryCall(() => toolReport(store.getReportState(args?.reportId)));
      },
    },
    {
      name: 'starreport_list_reports',
      description: '列出最近创建的 StarReport 报告及其 ID、标题、类型和进度。继续修改已有报告时先调用它以找到 reportId。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: { schema: OBJECT, render: renderJson },
      timeoutMs: 20_000,
      isConcurrencySafe: () => true,
      async execute() {
        return tryCall(() => ({ reports: store.listReports() }));
      },
    },
    {
      name: 'starreport_export',
      description: '导出 StarReport：HTML 本身就是实时预览文件；同时用真实 OOXML 库生成可编辑 DOCX 和 PPTX。每个 section 会生成一张幻灯片（每张只取前 9 行摘要）。可随时导出，不必等所有节完成。',
      parameters: {
        type: 'object',
        properties: {
          reportId: { type: 'string' },
          formats: { type: 'array', items: { type: 'string' }, description: '可选：html/docx/pptx；默认三者都导出' },
        },
        required: ['reportId'], additionalProperties: false,
      },
      output: { schema: OBJECT, render: renderJson },
      timeoutMs: 120_000,
      isConcurrencySafe: () => false,
      async execute(args) {
        return callAsync(() => store.exportReport(args?.reportId, args?.formats));
      },
    },
  ];

  ctx.effect(() => {
    const disposers = [];
    for (const tool of tools) {
      try {
        const dispose = ctx.tools.register(tool);
        if (typeof dispose === 'function') disposers.push(dispose);
      } catch (error) {
        ctx.logger?.warn?.(`[starmemory-report] failed to register ${tool.name}: ${error?.message || error}`);
      }
    }
    return () => {
      for (const dispose of disposers) {
        try { dispose(); } catch { /* ignore */ }
      }
    };
  }, 'StarReport tools lifecycle');

  ctx.effect(() => ctx.connection.fetch.register({
    path: REPORT_ROUTE,
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    fetch: createReportHttpHandler({ connection: ctx.connection, store }),
  }), 'StarReport live preview API');
}

export { resolveLibraryDir };
