import { randomUUID } from 'node:crypto';
import {
  existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  docToPptx, docToWord, extractHtmlStyle, extractTemplateSummary, makeId, nowIso,
  renderDocumentHtml, summarizeDocument, templateKindFor,
} from './report-engine.js';

export const DEFAULT_LIBRARY_DIR = path.join(os.homedir(), '.starreport');
export const MAX_TEMPLATE_BYTES = 12 * 1024 * 1024;
const MAX_TEXT_TEMPLATE = 200_000;
const REPORT_ID = /^(?:rpt|rep)[a-z0-9_-]{4,80}$/i;
const TEMPLATE_ID = /^tpl[a-z0-9_-]{4,80}$/i;
const SAFE_SECTION_ID = /^sec[a-z0-9_-]{4,80}$/i;

export function resolveLibraryDir(config = {}) {
  const configured = typeof config?.libraryDir === 'string' ? config.libraryDir.trim() : '';
  if (configured) return path.resolve(configured);
  if (process.env.STARREPORT_HOME && process.env.STARREPORT_HOME.trim()) {
    return path.resolve(process.env.STARREPORT_HOME.trim());
  }
  return DEFAULT_LIBRARY_DIR;
}

function atomicJson(file, value) {
  const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  renameSync(tmp, file);
}

function readJson(file, fallback = null) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return fallback; }
}

function cleanFileName(value) {
  const base = path.basename(String(value || 'template'));
  const safe = base.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  return (safe || 'template').slice(0, 180);
}

function cleanName(value, fallback) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return (text || fallback).slice(0, 120);
}

function stripDataUrl(value) {
  const text = String(value || '');
  const comma = text.indexOf(',');
  return comma >= 0 && /^data:/i.test(text) ? text.slice(comma + 1) : text;
}

function asStringList(value, limit = 30, max = 500) {
  if (!Array.isArray(value)) return [];
  return value.map(item => String(item ?? '').trim()).filter(Boolean).slice(0, limit).map(item => item.slice(0, max));
}

function pickColors(text) {
  const counts = new Map();
  for (const match of String(text || '').matchAll(/#([0-9a-f]{6}|[0-9a-f]{3})\b/gi)) {
    const hex = match[1].length === 3 ? match[1].split('').map(c => c + c).join('') : match[1];
    counts.set(hex.toLowerCase(), (counts.get(hex.toLowerCase()) || 0) + 1);
  }
  const ignored = new Set(['000000', 'ffffff', 'ffffff', 'f8fafc', 'f1f5f9']);
  return [...counts.entries()]
    .filter(([hex]) => !ignored.has(hex))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([hex]) => `#${hex}`);
}

function outlineFromText(text) {
  return String(text || '').split(/\r?\n/)
    .map(line => /^#{1,4}\s+(.+?)\s*#*\s*$/.exec(line)?.[1] || /^第\s*\d+\s*页[：:]\s*(.+)$/.exec(line)?.[1] || '')
    .map(line => line.trim()).filter(Boolean).slice(0, 24);
}

function withoutLeadingSectionHeading(markdown, title) {
  const lines = String(markdown ?? '').split(/\r?\n/);
  const first = lines.findIndex(line => line.trim());
  if (first < 0) return markdown;
  const heading = /^(#{1,4})\s+(.+?)\s*#*\s*$/.exec(lines[first]);
  if (!heading || heading[2].trim() !== String(title ?? '').trim()) return markdown;
  lines.splice(0, first + 1);
  while (lines.length && !lines[0].trim()) lines.shift();
  return lines.join('\n');
}

/** Markdown section input becomes the typed block model used by both HTML and exports. */
export function markdownToBlocks(markdown) {
  const source = String(markdown ?? '').replace(/\r\n?/g, '\n').trim();
  if (!source) return [];
  const lines = source.split('\n');
  const out = [];
  const push = raw => out.push({ ...raw, id: makeId('blk') });
  const isBlockStart = line => /^\s*(```|#{1,4}\s|>|[-*+]\s|\d+[.)]\s|([-*_]\s?){3,}\s*$)/.test(line) || /^\s*\|.*\|\s*$/.test(line);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i += 1; continue; }
    if (/^\s*```/.test(line)) {
      const language = line.replace(/^\s*```/, '').trim() || 'text';
      const body = [];
      i += 1;
      while (i < lines.length && !/^\s*```/.test(lines[i])) body.push(lines[i++]);
      i += i < lines.length ? 1 : 0;
      push({ type: 'code', text: body.join('\n'), language });
      continue;
    }
    const heading = /^(#{1,4})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) { push({ type: 'heading', level: heading[1].length, text: heading[2] }); i += 1; continue; }
    if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) { push({ type: 'divider' }); i += 1; continue; }
    if (/^\s*[-*+]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*+]\s+/, ''));
      push({ type: 'bullets', items });
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*\d+[.)]\s+/, ''));
      push({ type: 'numbered', items });
      continue;
    }
    if (/^\s*>/.test(line)) {
      const quote = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) quote.push(lines[i++].replace(/^\s*>\s?/, ''));
      push({ type: 'quote', text: quote.join('\n') });
      continue;
    }
    if (i + 1 < lines.length && /\|/.test(line) && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1])) {
      const split = row => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => cell.trim());
      const columns = split(line);
      i += 2;
      const rows = [];
      while (i < lines.length && /\|/.test(lines[i]) && lines[i].trim()) rows.push(split(lines[i++]));
      push({ type: 'table', columns, rows });
      continue;
    }
    const para = [line.trim()];
    i += 1;
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) para.push(lines[i++].trim());
    push({ type: 'paragraph', text: para.join('\n') });
  }
  return out;
}

/** Rebuild editable Markdown for reports written before section.markdown existed. */
export function blocksToMarkdown(blocks) {
  const parts = [];
  for (const block of Array.isArray(blocks) ? blocks : []) {
    if (block.type === 'heading') parts.push(`${'#'.repeat(block.level || 3)} ${block.text || ''}`);
    else if (block.type === 'bullets') parts.push((block.items || []).map(item => `- ${item}`).join('\n'));
    else if (block.type === 'numbered') parts.push((block.items || []).map((item, index) => `${index + 1}. ${item}`).join('\n'));
    else if (block.type === 'quote') parts.push(String(block.text || '').split('\n').map(line => `> ${line}`).join('\n'));
    else if (block.type === 'code') parts.push(`\`\`\`${block.language || ''}\n${block.text || ''}\n\`\`\``);
    else if (block.type === 'divider') parts.push('---');
    else if (block.type === 'table') {
      const columns = block.columns || [];
      const rows = block.rows || [];
      const lines = [];
      if (columns.length) {
        lines.push(`| ${columns.join(' | ')} |`);
        lines.push(`| ${columns.map(() => '---').join(' | ')} |`);
      }
      for (const row of rows) lines.push(`| ${row.join(' | ')} |`);
      parts.push(lines.join('\n'));
    } else if (block.type === 'callout') {
      parts.push(`> ${block.title ? `**${block.title}**${block.text ? ' — ' : ''}` : ''}${block.text || ''}`);
    } else parts.push(block.text || '');
  }
  return parts.join('\n\n');
}

export class ReportStore {
  constructor(options = {}) {
    this.root = path.resolve(options.rootDir || resolveLibraryDir(options.config));
    this.templatesDir = path.join(this.root, 'templates');
    this.reportsDir = path.join(this.root, 'reports');
    this.exportsDir = path.join(this.root, 'exports');
    mkdirSync(this.templatesDir, { recursive: true });
    mkdirSync(this.reportsDir, { recursive: true });
    mkdirSync(this.exportsDir, { recursive: true });
  }

  templateDir(id) {
    if (!TEMPLATE_ID.test(id || '')) throw new Error('Invalid template id');
    return path.join(this.templatesDir, id);
  }

  reportPath(id) {
    if (!REPORT_ID.test(id || '')) throw new Error('Invalid report id');
    return path.join(this.reportsDir, `${id}.json`);
  }

  reportHtmlPath(id) {
    if (!REPORT_ID.test(id || '')) throw new Error('Invalid report id');
    return path.join(this.reportsDir, `${id}.html`);
  }

  templateMeta(id) {
    return readJson(path.join(this.templateDir(id), 'meta.json'));
  }

  publicTemplate(meta) {
    if (!meta) return null;
    return {
      id: meta.id, name: meta.name, fileName: meta.fileName, kind: meta.kind, mime: meta.mime,
      size: meta.size, createdAt: meta.createdAt, updatedAt: meta.updatedAt,
      summary: meta.summary || '', outline: Array.isArray(meta.outline) ? meta.outline : [],
      colors: Array.isArray(meta.colors) ? meta.colors : [],
      hasContentPlaceholder: Boolean(meta.hasContentPlaceholder),
    };
  }

  listTemplates() {
    const rows = [];
    for (const entry of readdirSync(this.templatesDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !TEMPLATE_ID.test(entry.name)) continue;
      const meta = this.templateMeta(entry.name);
      if (meta) rows.push(this.publicTemplate(meta));
    }
    return rows.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }

  getTemplate(id) {
    return this.templateMeta(id);
  }

  async addTemplate({ name, fileName, base64, mime = '' }) {
    const safeFileName = cleanFileName(fileName);
    const kind = templateKindFor(safeFileName);
    if (!kind) throw new Error('模板仅支持 HTML、CSS、Markdown/TXT、DOCX 或 PPTX 文件');
    const buffer = Buffer.from(stripDataUrl(base64), 'base64');
    if (!buffer.length) throw new Error('模板文件为空');
    if (buffer.length > MAX_TEMPLATE_BYTES) throw new Error('模板文件超过 12 MB 上限');
    const textContent = ['html', 'css', 'markdown'].includes(kind) ? buffer.toString('utf8') : '';
    if (textContent.length > MAX_TEXT_TEMPLATE) throw new Error('模板文本超过 200,000 字符上限');
    let summary = '';
    try { summary = await extractTemplateSummary(kind, buffer); } catch { summary = ''; }
    if (kind === 'html') summary = textContent.slice(0, 12000);
    if (kind === 'css') summary = textContent.slice(0, 12000);
    if (kind === 'markdown') summary = textContent.slice(0, 12000);
    const id = makeId('tpl');
    const dir = this.templateDir(id);
    mkdirSync(dir, { recursive: true });
    const extension = path.extname(safeFileName).toLowerCase().slice(1).replace(/[^a-z0-9]/g, '') || 'txt';
    const sourcePath = path.join(dir, `source.${extension}`);
    writeFileSync(sourcePath, buffer);
    const meta = {
      id, name: cleanName(name, safeFileName.replace(/\.[^.]+$/, '')), fileName: safeFileName,
      kind, mime: String(mime || '').slice(0, 120), size: buffer.length,
      createdAt: nowIso(), updatedAt: nowIso(), summary,
      content: textContent || summary,
      hasContentPlaceholder: kind === 'html' && /\{\{\s*(content|body)\s*\}\}/i.test(textContent),
      outline: kind === 'html'
        ? [...textContent.matchAll(/<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/gi)]
          .map(match => match[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim())
          .filter(Boolean).slice(0, 24)
        : outlineFromText(summary),
      colors: kind === 'html' || kind === 'css' ? pickColors(textContent) : pickColors(summary.replace(/主题色：/g, '')),
      sourceFile: path.basename(sourcePath),
    };
    atomicJson(path.join(dir, 'meta.json'), meta);
    return this.publicTemplate(meta);
  }

  deleteTemplate(id) {
    const dir = this.templateDir(id);
    if (!existsSync(dir)) throw new Error('模板不存在');
    rmSync(dir, { recursive: true, force: true });
    return { id, deleted: true };
  }

  getReportDocument(id) {
    const doc = readJson(this.reportPath(id));
    if (!doc || doc.schemaVersion !== 1) throw new Error('报告不存在');
    for (const section of Array.isArray(doc.sections) ? doc.sections : []) {
      if (typeof section.markdown !== 'string') section.markdown = blocksToMarkdown(section.blocks);
    }
    return doc;
  }

  saveReportDocument(doc) {
    atomicJson(this.reportPath(doc.id), doc);
    return doc;
  }

  templatesForDocument(doc) {
    const ids = Array.isArray(doc.templateIds) ? doc.templateIds : [];
    const templates = [];
    for (const id of ids) {
      const meta = this.getTemplate(id);
      if (meta) templates.push({ kind: meta.kind, content: meta.content || meta.summary || '' });
    }
    // A styled HTML report usually carries its design in <style>. Reuse it even
    // when the user did not add the explicit {{content}} placeholder.
    const html = templates.find(t => t.kind === 'html');
    if (html) templates.push({ kind: 'css', content: extractHtmlStyle(html.content) });
    return templates;
  }

  renderReportHtml(id) {
    const doc = this.getReportDocument(id);
    const html = renderDocumentHtml(doc, { templates: this.templatesForDocument(doc) });
    const file = this.reportHtmlPath(id);
    const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`;
    writeFileSync(tmp, html, 'utf8');
    renameSync(tmp, file);
    return html;
  }

  listReports() {
    const rows = [];
    for (const name of readdirSync(this.reportsDir)) {
      if (!name.endsWith('.json') || !REPORT_ID.test(name.slice(0, -5))) continue;
      const doc = readJson(path.join(this.reportsDir, name));
      if (doc && doc.schemaVersion === 1) rows.push(summarizeDocument(doc));
    }
    return rows.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }

  getReportState(id) {
    const doc = this.getReportDocument(id);
    const html = this.renderReportHtml(id);
    return {
      document: doc,
      summary: summarizeDocument(doc),
      html,
      version: doc.version || 0,
      progress: doc.sections?.filter(s => s.status === 'done').length === (doc.sections?.length || 0)
        ? { done: doc.sections?.length || 0, total: doc.sections?.length || 0 }
        : {
          done: doc.sections?.filter(s => s.status === 'done').length || 0,
          total: doc.sections?.length || 0,
        },
    };
  }

  startReport(input = {}) {
    const title = cleanName(input.title, '未命名报告');
    const kind = input.kind === 'slides' ? 'slides' : 'report';
    const templateIds = Array.isArray(input.templateIds)
      ? [...new Set(input.templateIds.map(id => String(id).trim()).filter(Boolean))]
      : [];
    for (const id of templateIds) {
      if (!this.getTemplate(id)) throw new Error(`模板不存在：${id}`);
    }
    const rawSections = Array.isArray(input.sections) ? input.sections : [];
    const sections = rawSections.slice(0, 80).map(item => {
      const source = typeof item === 'string' ? { title: item } : (item && typeof item === 'object' ? item : {});
      const id = typeof source.id === 'string' && SAFE_SECTION_ID.test(source.id) ? source.id : makeId('sec');
      return {
        id, title: cleanName(source.title, '未命名小节'), status: 'pending', blocks: [], markdown: '', updatedAt: nowIso(),
      };
    });
    if (sections.length === 0) sections.push({ id: makeId('sec'), title: '正文', status: 'pending', blocks: [], markdown: '', updatedAt: nowIso() });
    sections[0].status = 'writing';
    const sources = (Array.isArray(input.sources) ? input.sources : []).slice(0, 100).map(source => ({
      title: cleanName(source?.title, '未命名来源'),
      ...(typeof source?.url === 'string' && source.url.trim() ? { url: source.url.trim().slice(0, 1000) } : {}),
      ...(typeof source?.note === 'string' && source.note.trim() ? { note: source.note.trim().slice(0, 1000) } : {}),
    }));
    const now = nowIso();
    const doc = {
      schemaVersion: 1, id: makeId('rpt'), kind, title, templateIds,
      brief: typeof input.brief === 'string' ? input.brief.slice(0, 4000) : '',
      sections, sources, status: 'draft', createdAt: now, updatedAt: now, version: 1,
      exports: {},
    };
    this.saveReportDocument(doc);
    this.renderReportHtml(doc.id);
    return this.getReportState(doc.id);
  }

  findSection(doc, sectionId) {
    const section = doc.sections.find(item => item.id === sectionId);
    if (!section) throw new Error('小节不存在');
    return section;
  }

  writeSection(id, sectionId, markdown) {
    const doc = this.getReportDocument(id);
    const section = this.findSection(doc, sectionId);
    const source = withoutLeadingSectionHeading(markdown, section.title);
    const blocks = markdownToBlocks(source);
    if (!blocks.length) throw new Error('小节内容不能为空');
    section.blocks = blocks;
    section.markdown = String(source);
    section.status = 'done';
    section.updatedAt = nowIso();
    for (const item of doc.sections) {
      if (item.id !== sectionId && item.status === 'writing') item.status = 'pending';
    }
    const next = doc.sections.find(item => item.status === 'pending');
    if (next) next.status = 'writing';
    doc.status = doc.sections.every(item => item.status === 'done') ? 'complete' : 'draft';
    doc.updatedAt = nowIso();
    doc.version = (doc.version || 0) + 1;
    this.saveReportDocument(doc);
    this.renderReportHtml(id);
    return this.getReportState(id);
  }

  addSection(id, title, afterSectionId = '') {
    const doc = this.getReportDocument(id);
    const section = { id: makeId('sec'), title: cleanName(title, '未命名小节'), status: 'pending', blocks: [], markdown: '', updatedAt: nowIso() };
    const afterIndex = afterSectionId ? doc.sections.findIndex(item => item.id === afterSectionId) : -1;
    if (afterIndex >= 0) doc.sections.splice(afterIndex + 1, 0, section);
    else doc.sections.push(section);
    if (!doc.sections.some(item => item.status === 'writing')) section.status = 'writing';
    doc.updatedAt = nowIso();
    doc.version = (doc.version || 0) + 1;
    this.saveReportDocument(doc);
    this.renderReportHtml(id);
    return this.getReportState(id);
  }

  setSources(id, sources) {
    const doc = this.getReportDocument(id);
    doc.sources = (Array.isArray(sources) ? sources : []).slice(0, 100).map(source => ({
      title: cleanName(source?.title, '未命名来源'),
      ...(typeof source?.url === 'string' && source.url.trim() ? { url: source.url.trim().slice(0, 1000) } : {}),
      ...(typeof source?.note === 'string' && source.note.trim() ? { note: source.note.trim().slice(0, 1000) } : {}),
    }));
    doc.updatedAt = nowIso();
    doc.version = (doc.version || 0) + 1;
    this.saveReportDocument(doc);
    this.renderReportHtml(id);
    return this.getReportState(id);
  }

  async exportReport(id, formats = ['html', 'docx', 'pptx']) {
    const doc = this.getReportDocument(id);
    const requested = [...new Set((Array.isArray(formats) ? formats : ['html', 'docx', 'pptx'])
      .map(value => String(value).toLowerCase()).filter(value => ['html', 'docx', 'pptx'].includes(value)))];
    if (requested.length === 0) requested.push('html', 'docx', 'pptx');
    const outputs = {};
    if (requested.includes('html')) {
      const html = this.renderReportHtml(id);
      outputs.html = { path: this.reportHtmlPath(id), size: Buffer.byteLength(html) };
    }
    if (requested.includes('docx')) {
      const bytes = await docToWord(doc);
      const file = path.join(this.exportsDir, `${id}.docx`);
      writeFileSync(file, bytes);
      outputs.docx = { path: file, size: bytes.length };
    }
    if (requested.includes('pptx')) {
      const bytes = await docToPptx(doc);
      const file = path.join(this.exportsDir, `${id}.pptx`);
      writeFileSync(file, bytes);
      outputs.pptx = { path: file, size: bytes.length };
    }
    doc.exports = Object.fromEntries(Object.entries(outputs).map(([format, value]) => [format, value.path]));
    doc.updatedAt = nowIso();
    this.saveReportDocument(doc);
    return { reportId: id, title: doc.title, progress: this.getReportState(id).progress, files: outputs };
  }

  reportFilePath(id, format) {
    if (!REPORT_ID.test(id || '')) throw new Error('Invalid report id');
    if (format === 'html') return this.reportHtmlPath(id);
    if (format === 'docx' || format === 'pptx') return path.join(this.exportsDir, `${id}.${format}`);
    throw new Error('Unsupported export format');
  }

  deleteReport(id) {
    if (!REPORT_ID.test(id || '')) throw new Error('Invalid report id');
    for (const file of [this.reportPath(id), this.reportHtmlPath(id)]) {
      try { rmSync(file, { force: true }); } catch { /* ignore */ }
    }
    for (const ext of ['docx', 'pptx']) {
      try { rmSync(path.join(this.exportsDir, `${id}.${ext}`), { force: true }); } catch { /* ignore */ }
    }
    return { id, deleted: true };
  }
}
