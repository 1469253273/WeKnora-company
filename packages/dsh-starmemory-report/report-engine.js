import { randomUUID } from 'node:crypto';

export const REPORT_SCHEMA_VERSION = 1;
export const REPORT_FORMATS = ['html', 'docx', 'pptx'];
export const SUPPORTED_BLOCK_TYPES = [
  'heading', 'paragraph', 'bullets', 'numbered', 'quote', 'callout', 'table', 'code', 'divider',
];

const MAX_TEXT = 24000;
const MAX_ITEMS = 120;

export function makeId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${randomUUID().slice(0, 8)}`;
}

export function nowIso() {
  return new Date().toISOString();
}

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

function richText(value) {
  let text = escapeHtml(String(value ?? '').trim());
  text = text.replace(/`([^`]+)`/g, '<code>$1</code>');
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" rel="noopener">$1</a>');
  return text.replace(/\n/g, '<br>');
}

function clipped(value, max = MAX_TEXT) {
  return String(value ?? '').trim().slice(0, max);
}

function stringList(value, limit = MAX_ITEMS) {
  if (!Array.isArray(value)) return [];
  return value
    .map(item => clipped(item, 4000))
    .filter(Boolean)
    .slice(0, limit);
}

/** Validate the JSON a model sends for one content block. */
export function sanitizeBlock(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('block must be an object');
  }
  const type = String(raw.type || 'paragraph').toLowerCase();
  if (!SUPPORTED_BLOCK_TYPES.includes(type)) {
    throw new Error(`unsupported block type: ${type}`);
  }
  const id = typeof raw.id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(raw.id) ? raw.id : makeId('blk');
  if (type === 'divider') return { id, type };
  if (type === 'bullets' || type === 'numbered') {
    const items = stringList(raw.items);
    if (items.length === 0) throw new Error(`${type} requires non-empty items`);
    return { id, type, items };
  }
  if (type === 'table') {
    const columns = stringList(raw.columns, 20);
    const rows = (Array.isArray(raw.rows) ? raw.rows : [])
      .slice(0, 150)
      .map(row => stringList(row, 20));
    if (columns.length === 0 && rows.length === 0) throw new Error('table requires columns or rows');
    return { id, type, columns, rows };
  }
  if (type === 'code') {
    const text = clipped(raw.text);
    if (!text) throw new Error('code requires text');
    return { id, type, text, language: clipped(raw.language || 'text', 40) };
  }
  if (type === 'heading') {
    const text = clipped(raw.text, 400);
    if (!text) throw new Error('heading requires text');
    const level = Math.min(Math.max(Number(raw.level) || 3, 1), 4);
    return { id, type, text, level };
  }
  if (type === 'callout') {
    return {
      id, type,
      tone: ['info', 'warn', 'success'].includes(raw.tone) ? raw.tone : 'info',
      title: clipped(raw.title || '', 200),
      text: clipped(raw.text),
    };
  }
  const text = clipped(raw.text);
  if (!text) throw new Error(`${type} requires text`);
  return { id, type, text };
}

function renderBlock(block) {
  if (block.type === 'divider') return '<hr>';
  if (block.type === 'heading') {
    const level = Math.min(Math.max(Number(block.level) || 3, 1), 4);
    return `<h${level}>${richText(block.text)}</h${level}>`;
  }
  if (block.type === 'bullets') {
    return `<ul>${(block.items || []).map(item => `<li>${richText(item)}</li>`).join('')}</ul>`;
  }
  if (block.type === 'numbered') {
    return `<ol>${(block.items || []).map(item => `<li>${richText(item)}</li>`).join('')}</ol>`;
  }
  if (block.type === 'quote') return `<blockquote>${richText(block.text)}</blockquote>`;
  if (block.type === 'callout') {
    return `<aside class="callout ${escapeHtml(block.tone || 'info')}">${block.title ? `<strong>${escapeHtml(block.title)}</strong>` : ''}<p>${richText(block.text)}</p></aside>`;
  }
  if (block.type === 'table') {
    const columns = Array.isArray(block.columns) ? block.columns : [];
    const rows = Array.isArray(block.rows) ? block.rows : [];
    const head = columns.length
      ? `<thead><tr>${columns.map(value => `<th>${escapeHtml(value)}</th>`).join('')}</tr></thead>`
      : '';
    const body = rows.map(row => `<tr>${row.map(value => `<td>${richText(value)}</td>`).join('')}</tr>`).join('');
    return `<div class="table-wrap"><table>${head}<tbody>${body}</tbody></table></div>`;
  }
  if (block.type === 'code') {
    return `<pre><code>${escapeHtml(block.text || '')}</code></pre>`;
  }
  return `<p>${richText(block.text)}</p>`;
}

function progressOf(doc) {
  const sections = Array.isArray(doc.sections) ? doc.sections : [];
  const done = sections.filter(section => section.status === 'done').length;
  return { done, total: sections.length };
}

const BASE_CSS = `
:root { color-scheme: light; --ink:#172033; --muted:#667085; --line:#dfe5ec; --accent:#0f766e; --soft:#f0fdfa; --paper:#ffffff; --bg:#f4f6f8; }
* { box-sizing:border-box; }
html,body { margin:0; padding:0; background:var(--bg); color:var(--ink); }
body { font-family: "PingFang SC","Microsoft YaHei","Noto Sans CJK SC",Arial,sans-serif; line-height:1.72; }
.page { max-width:980px; margin:24px auto; padding:48px 58px 64px; background:var(--paper); border:1px solid var(--line); border-radius:6px; box-shadow:0 14px 42px rgba(15,23,42,.06); }
.report-header { border-bottom:2px solid var(--accent); padding-bottom:22px; margin-bottom:26px; }
.eyebrow { font-size:12px; font-weight:700; letter-spacing:.14em; color:var(--accent); text-transform:uppercase; }
h1 { font-size:34px; line-height:1.25; margin:10px 0 8px; }
h2 { font-size:24px; margin:0 0 12px; line-height:1.3; }
h3 { font-size:19px; margin:22px 0 8px; }
h4 { font-size:16px; margin:18px 0 6px; }
.meta { color:var(--muted); font-size:12.5px; display:flex; flex-wrap:wrap; gap:8px 18px; }
.toc { margin:20px 0 30px; padding:18px 22px; background:var(--soft); border-left:4px solid var(--accent); border-radius:4px; }
.toc strong { display:block; margin-bottom:7px; }
.toc ol { margin:0; padding-left:22px; }
.toc a { color:var(--ink); text-decoration:none; }
.section { padding:12px 0 26px; border-bottom:1px solid var(--line); }
.section:last-of-type { border-bottom:0; }
.section-head { display:flex; gap:10px; align-items:baseline; }
.section-no { color:var(--accent); font-weight:700; font-size:14px; }
.section-body p { margin:10px 0; }
.section-body ul, .section-body ol { margin:10px 0; padding-left:24px; }
.section-body blockquote { margin:14px 0; padding:8px 16px; border-left:3px solid #94a3b8; color:#475569; background:#f8fafc; }
.pending { padding:22px; border:1px dashed #94a3b8; color:var(--muted); border-radius:5px; margin-top:8px; }
.pending strong { color:var(--accent); }
.callout { border-left:4px solid #0284c7; background:#eff6ff; padding:12px 16px; margin:14px 0; }
.callout.warn { border-color:#d97706; background:#fffbeb; }
.callout.success { border-color:#16a34a; background:#f0fdf4; }
.callout p { margin:5px 0 0; }
.table-wrap { overflow-x:auto; margin:14px 0; }
table { border-collapse:collapse; width:100%; font-size:13px; }
th,td { border:1px solid var(--line); padding:8px 10px; text-align:left; vertical-align:top; }
th { background:var(--soft); font-weight:700; }
pre { background:#0f172a; color:#e2e8f0; padding:14px 16px; border-radius:5px; overflow:auto; font-size:12.5px; }
code { font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; font-size:.9em; }
hr { border:0; border-top:1px solid var(--line); margin:22px 0; }
.sources { margin-top:30px; padding-top:16px; border-top:2px solid var(--line); }
.sources h2 { font-size:18px; }
.sources li { margin:5px 0; color:#475569; }
.footer { color:var(--muted); font-size:11px; margin-top:26px; }
.progress-note { font-size:12px; color:var(--muted); margin-top:7px; }
.slide-deck { padding:30px 24px; }
.slide { width:100%; max-width:960px; aspect-ratio:16/9; margin:0 auto 26px; padding:42px 54px; background:var(--paper); border:1px solid var(--line); border-top:6px solid var(--accent); box-shadow:0 12px 28px rgba(15,23,42,.08); display:flex; flex-direction:column; overflow:hidden; }
.slide .slide-title { margin:0 0 14px; font-size:28px; }
.slide .slide-number { color:var(--accent); font-size:12px; letter-spacing:.1em; }
.slide .section-body { font-size:16px; line-height:1.6; flex:1; overflow:hidden; }
.slide .section-body h2 { font-size:20px; }
@media print { body { background:#fff; } .page { box-shadow:none; border:0; margin:0; padding:0; max-width:none; } .slide { break-after:page; box-shadow:none; border:0; } }
@media (max-width:700px) { .page { margin:0; border:0; padding:24px 20px; border-radius:0; } h1 { font-size:28px; } }
`;

function styleFromTemplate(templates) {
  return (Array.isArray(templates) ? templates : [])
    .filter(template => template && template.kind === 'css')
    .map(template => String(template.content || ''))
    .join('\n');
}

function htmlTemplateFrom(templates) {
  return (Array.isArray(templates) ? templates : [])
    .find(template => template && template.kind === 'html' && /\{\{\s*(content|body)\s*\}\}/i.test(String(template.content || '')));
}

/** Render a report or slide deck to a self-contained, script-free HTML document. */
export function renderDocumentHtml(doc, options = {}) {
  const templateFiles = Array.isArray(options.templates) ? options.templates : [];
  const sections = Array.isArray(doc.sections) ? doc.sections : [];
  const styles = styleFromTemplate(templateFiles);
  const progress = progressOf(doc);
  const toc = `<nav class="toc"><strong>目录</strong><ol>${sections.map(section => `<li><a href="#section-${escapeHtml(section.id)}">${escapeHtml(section.title || '未命名')}</a></li>`).join('')}</ol></nav>`;
  const sourceBlock = Array.isArray(doc.sources) && doc.sources.length
    ? `<section class="sources"><h2>参考来源</h2><ol>${doc.sources.map(source => {
      const title = escapeHtml(source.title || 'Untitled source');
      if (/^https?:\/\//i.test(source.url || '')) return `<li><a href="${escapeHtml(source.url)}" rel="noopener">${title}</a>${source.note ? ` — ${escapeHtml(source.note)}` : ''}</li>`;
      return `<li>${title}${source.note ? ` — ${escapeHtml(source.note)}` : ''}</li>`;
    }).join('')}</ol></section>`
    : '';

  let content;
  if (doc.kind === 'slides') {
    content = sections.map((section, index) => {
      const body = (section.blocks || []).map(renderBlock).join('\n');
      const placeholder = section.status === 'done'
        ? ''
        : `<p class="pending"><strong>${section.status === 'writing' ? '正在撰写' : '待撰写'}</strong></p>`;
      return `<article class="slide" id="section-${escapeHtml(section.id)}"><div class="slide-number">${String(index + 1).padStart(2, '0')} / ${String(sections.length).padStart(2, '0')}</div><h2 class="slide-title">${escapeHtml(section.title || '未命名幻灯片')}</h2><div class="section-body">${body || placeholder}</div></article>`;
    }).join('\n');
  } else {
    content = sections.map((section, index) => {
      const body = (section.blocks || []).map(renderBlock).join('\n');
      const placeholder = section.status === 'done' ? '' : `<p class="pending"><strong>${section.status === 'writing' ? '正在撰写' : '待撰写'}</strong>${section.status === 'writing' ? ' — 下一段马上出现' : ''}</p>`;
      return `<section class="section" id="section-${escapeHtml(section.id)}"><div class="section-head"><span class="section-no">${String(index + 1).padStart(2, '0')}</span><h2>${escapeHtml(section.title || '未命名小节')}</h2></div><div class="section-body">${body}${placeholder}</div></section>`;
    }).join('\n');
  }

  const kindLabel = doc.kind === 'slides' ? 'StarMemory 演示稿' : 'StarMemory 分析报告';
  const body = `<main class="${doc.kind === 'slides' ? 'slide-deck' : 'page'}">
${doc.kind === 'slides' ? '' : '<header class="report-header">'}<div class="meta"><span class="eyebrow">${kindLabel}</span><span>${progress.done}/${progress.total} 节已完成</span><span>更新于 ${escapeHtml(doc.updatedAt || '')}</span></div><h1>${escapeHtml(doc.title || '未命名报告')}</h1>${doc.kind === 'slides' ? '' : `${toc}</header>`}
${content || '<p class="pending">还没有小节。先让智能体写一个提纲。</p>'}
${sourceBlock}
<footer class="footer">由 StarMemory 报告室生成 · 逐块写作，自动刷新预览</footer>
</main>`;
  const generated = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(doc.title || 'StarMemory Report')}</title>
<style>${BASE_CSS}\n${styles}</style>
</head>
<body>${body}</body>
</html>`;

  const layout = htmlTemplateFrom(templateFiles);
  if (layout) {
    const tocHtml = doc.kind === 'slides' ? '' : toc;
    const replaced = String(layout.content)
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/\{\{\s*title\s*\}\}/gi, escapeHtml(doc.title || '未命名报告'))
      .replace(/\{\{\s*toc\s*\}\}/gi, tocHtml)
      .replace(/\{\{\s*content\s*\}\}/gi, content)
      .replace(/\{\{\s*body\s*\}\}/gi, content)
      .replace(/\{\{\s*updated_at\s*\}\}/gi, escapeHtml(doc.updatedAt || ''));
    return /<html[\s>]/i.test(replaced) ? replaced : `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${escapeHtml(doc.title || 'StarMemory Report')}</title><style>${BASE_CSS}\n${styles}</style></head><body>${replaced}</body></html>`;
  }
  return generated;
}

export function documentProgress(doc) {
  return progressOf(doc);
}

export function nextOpenSection(doc) {
  const sections = Array.isArray(doc.sections) ? doc.sections : [];
  return sections.find(section => section.status !== 'done') || null;
}

export function summarizeDocument(doc) {
  const progress = progressOf(doc);
  return {
    id: doc.id,
    title: doc.title,
    kind: doc.kind,
    status: doc.status,
    templateIds: Array.isArray(doc.templateIds) ? doc.templateIds : [],
    progress,
    updatedAt: doc.updatedAt,
  };
}

export function docToWord(doc) {
  return dynamicWordExport(doc);
}

function plainInline(value) {
  return String(value ?? '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/_([^_]+)_/g, '$1');
}

async function dynamicWordExport(doc) {
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType } = await import('docx');
  const { done } = progressOf(doc);
  const children = [
    new Paragraph({ text: doc.title || 'Untitled report', heading: HeadingLevel.TITLE }),
    new Paragraph({ children: [new TextRun({ text: `${done}/${progressOf(doc).total} sections complete · updated ${doc.updatedAt || ''}`, italics: true, size: 18 })] }),
  ];
  for (const [index, section] of (doc.sections || []).entries()) {
    children.push(new Paragraph({ text: `${index + 1}. ${section.title || 'Section'}`, heading: HeadingLevel.HEADING_1 }));
    for (const block of (section.blocks || [])) {
      if (block.type === 'heading') children.push(new Paragraph({ text: plainInline(block.text || ''), heading: block.level <= 1 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3 }));
      else if (block.type === 'bullets') for (const item of (block.items || [])) children.push(new Paragraph({ text: plainInline(item), bullet: { level: 0 } }));
      else if (block.type === 'numbered') for (const item of (block.items || [])) children.push(new Paragraph({ text: plainInline(item), bullet: { level: 0 } }));
      else if (block.type === 'quote') children.push(new Paragraph({ text: plainInline(block.text || ''), indent: { left: 360 }, italics: true }));
      else if (block.type === 'code') children.push(new Paragraph({ children: [new TextRun({ text: block.text || '', font: 'Consolas', size: 18 })] }));
      else if (block.type === 'callout') children.push(new Paragraph({ children: [new TextRun({ text: plainInline(block.title || ''), bold: true }), new TextRun({ text: block.text ? `: ${plainInline(block.text)}` : '' })] }));
      else if (block.type === 'divider') children.push(new Paragraph({ text: '—' }));
      else if (block.type === 'table') {
        const rows = [block.columns || [], ...(block.rows || [])];
        if (rows.length) children.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: rows.map(row => new TableRow({ children: row.map(cell => new TableCell({ children: [new Paragraph({ text: plainInline(String(cell ?? '')) })] })) })) }));
      } else children.push(new Paragraph({ text: plainInline(block.text || '') }));
    }
  }
  if (Array.isArray(doc.sources) && doc.sources.length) {
    children.push(new Paragraph({ text: 'Sources', heading: HeadingLevel.HEADING_1 }));
    for (const source of doc.sources) children.push(new Paragraph({ text: `• ${source.title || 'Untitled'}${source.url ? ` — ${source.url}` : ''}${source.note ? ` (${source.note})` : ''}` }));
  }
  const file = new Document({ sections: [{ children }] });
  return Buffer.from(await Packer.toBuffer(file));
}

export async function docToPptx(doc) {
  const PptxGenJS = (await import('pptxgenjs')).default;
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.title = doc.title || 'StarMemory report';
  const sections = Array.isArray(doc.sections) ? doc.sections : [];
  if (sections.length === 0) {
    const slide = pptx.addSlide();
    slide.addText(doc.title || 'StarMemory report', { x: 0.7, y: 2.2, w: 11.9, h: 1.2, fontSize: 30, bold: true, color: '0F172A' });
    slide.addText('Outline pending', { x: 0.8, y: 3.5, w: 11.3, h: 0.5, fontSize: 16, color: '64748B' });
  }
  for (const [index, section] of sections.entries()) {
    const slide = pptx.addSlide();
    slide.background = { color: 'FFFFFF' };
    slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 13.333, h: 0.18, fill: { color: '0F766E' }, line: { color: '0F766E' } });
    slide.addText(`${String(index + 1).padStart(2, '0')} / ${String(sections.length).padStart(2, '0')}`, { x: 0.65, y: 0.35, w: 2, h: 0.3, fontSize: 10, color: '0F766E', bold: true, charSpacing: 2 });
    slide.addText(section.title || `Section ${index + 1}`, { x: 0.65, y: 0.7, w: 12, h: 0.9, fontSize: 28, bold: true, color: '0F172A' });
    const lines = [];
    for (const block of (section.blocks || [])) {
      if (block.type === 'bullets' || block.type === 'numbered') for (const [itemIndex, item] of (block.items || []).entries()) lines.push(block.type === 'numbered' ? `${itemIndex + 1}. ${plainInline(item)}` : plainInline(item));
      else if (block.type === 'paragraph' || block.type === 'quote' || block.type === 'callout') lines.push(plainInline(block.text || ''));
      else if (block.type === 'heading') lines.push(plainInline(block.text || ''));
      else if (block.type === 'table' && block.rows?.length) for (const row of block.rows) lines.push(row.map(cell => plainInline(cell)).join(' | '));
    }
    if (lines.length) {
      const chunks = lines.slice(0, 9).map(line => `• ${String(line).slice(0, 280)}`).join('\n');
      slide.addText(chunks, { x: 0.75, y: 1.65, w: 11.8, h: 4.7, fontSize: 17, color: '334155', valign: 'top', margin: 4, breakLine: false, fit: 'shrink' });
    }
    slide.addText('StarMemory Report Studio', { x: 0.65, y: 7.1, w: 5, h: 0.3, fontSize: 9, color: '94A3B8' });
  }
  return await pptx.write({ outputType: 'nodebuffer' });
}

export function templateKindFor(name) {
  const extension = String(name || '').toLowerCase().split('.').pop();
  if (['md', 'markdown', 'txt'].includes(extension)) return 'markdown';
  if (['html', 'htm'].includes(extension)) return 'html';
  if (extension === 'css') return 'css';
  if (extension === 'docx') return 'docx';
  if (extension === 'pptx') return 'pptx';
  return null;
}

function decodeXml(value) {
  return String(value || '').replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (match, entity) => {
    if (entity === 'lt') return '<';
    if (entity === 'gt') return '>';
    if (entity === 'amp') return '&';
    if (entity === 'quot') return '"';
    if (entity === 'apos') return "'";
    if (/^#x/i.test(entity)) return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
    return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
  });
}

/** Extract readable content from uploaded templates for the writer to reference. */
export async function extractTemplateSummary(kind, buffer) {
  if (kind === 'markdown' || kind === 'html' || kind === 'css') {
    return Buffer.from(buffer).toString('utf8').slice(0, 12000);
  }
  if (kind === 'docx' || kind === 'pptx') {
    try {
      const JSZip = (await import('jszip')).default;
      const zip = await JSZip.loadAsync(buffer);
      if (kind === 'docx') {
        const xml = (await zip.file('word/document.xml')?.async('string')) || '';
        const parts = xml.split(/<\/w:p>/i).map(part => [...part.matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)].map(match => decodeXml(match[1])).join('')).filter(text => text.trim());
        return ('Word 文档文本：\n' + parts.join('\n')).slice(0, 12000);
      }
      const slideNames = Object.keys(zip.files)
        .filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name))
        .sort((a, b) => Number(a.match(/(\d+)\.xml/)[1]) - Number(b.match(/(\d+)\.xml/)[1]));
      const slideTexts = [];
      for (const name of slideNames) {
        const xml = await zip.file(name)?.async('string') || '';
        const text = [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map(match => decodeXml(match[1])).join(' ');
        slideTexts.push(text.trim());
      }
      const themeFile = zip.file('ppt/theme/theme1.xml');
      const themeXml = themeFile ? await themeFile.async('string') : '';
      const colors = [...new Set([...themeXml.matchAll(/<a:srgbClr val="([0-9A-Fa-f]{6})"/g)].map(match => match[1]))].slice(0, 8);
      return [`PowerPoint 模板：${slideNames.length} 页`, `主题色：${colors.join(', ') || '未识别'}`, ...slideTexts.map((text, index) => `第 ${index + 1} 页：${text}`)].join('\n').slice(0, 12000);
    } catch (error) {
      return `模板文件已上传，但文本摘要解析失败：${error?.message || error}`;
    }
  }
  return '';
}

export function extractHtmlStyle(html) {
  const source = String(html || '');
  const blocks = [...source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(match => match[1]);
  return blocks.join('\n').slice(0, 40000);
}
