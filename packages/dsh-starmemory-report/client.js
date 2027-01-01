window.__ModuleLoader__.load({
  id: '@local/dsh-starmemory-report',
  factory(require) {
    const { createElement: h, Fragment, useEffect, useId, useRef, useState } = require('react');
    const locale = 'starmemory-report';
    const API = 'api/starmemory-report/api';
    const TAB_KIND = 'starmemory-report';
    const TAB_ID = '@local/dsh-starmemory-report/report-workspace';
    const dictionaries = {
      en: {
        title: 'StarMemory Report Studio',
        subtitle: 'Write one section at a time; the formatted page updates in place.',
        templates: 'Templates',
        upload: 'Upload templates',
        uploadHint: 'HTML, CSS, Markdown/TXT, DOCX, PPTX. HTML templates may put {{content}} where the report body should go.',
        uploading: 'Uploading…',
        noTemplates: 'No templates yet. Upload a few company layouts to guide the next report.',
        delete: 'Remove',
        reports: 'Reports',
        noReports: 'No reports yet. Ask the assistant to start a StarReport with an outline.',
        untitled: 'Untitled report',
        report: 'Report',
        slides: 'Slides',
        progress: 'sections',
        draft: 'Draft',
        complete: 'Complete',
        workspaceShort: 'Reports',
        openWorkspace: 'Open the StarReport workspace in the right sidebar',
        openWorkspaceFailed: 'Could not open the report workspace: ',
        export: 'Export files',
        exporting: 'Exporting…',
        downloadHtml: 'Download HTML',
        downloadDocx: 'Download Word',
        downloadPptx: 'Download PowerPoint',
        preview: 'Live preview',
        noPreview: 'Select a report to see its live page.',
        editHint: 'Click a section chip (✓) above to edit its Markdown. The preview text itself is not directly editable.',
        editing: 'Edit section',
        saveEdit: 'Save & render',
        savingEdit: 'Saving…',
        cancelEdit: 'Cancel',
        edited: 'Section saved; preview updated',
        editFailed: 'Could not save the section: ',
        loading: 'Loading…',
        refresh: 'Refresh',
        uploaded: 'Template uploaded',
        uploadFailed: 'Template upload failed',
        deleted: 'Template removed',
        exportFailed: 'Export failed',
      },
      zh: {
        title: 'StarMemory 报告室',
        subtitle: '逐节写作，排版后的页面即时刷新。',
        templates: '模板库',
        upload: '上传模板',
        uploadHint: '支持 HTML、CSS、Markdown/TXT、DOCX、PPTX。HTML 模板可在正文位置写 {{content}}。',
        uploading: '上传中…',
        noTemplates: '还没有模板。上传几份公司版式，供下一次报告参考。',
        delete: '删除',
        reports: '报告',
        noReports: '还没有报告。在对话里让智能体用 StarReport 给出分节大纲。',
        untitled: '未命名报告',
        report: '报告',
        slides: '演示稿',
        progress: '节',
        draft: '草稿',
        complete: '已完成',
        workspaceShort: '报告室',
        openWorkspace: '在右侧栏打开 StarReport 报告工作区',
        openWorkspaceFailed: '无法打开报告工作区：',
        export: '导出文件',
        exporting: '导出中…',
        downloadHtml: '下载 HTML',
        downloadDocx: '下载 Word',
        downloadPptx: '下载 PowerPoint',
        preview: '实时预览',
        noPreview: '选择一份报告查看实时页面。',
        editHint: '点上方带 ✓ 的小节标签可编辑正文；预览里的文字不能直接改。保存后立即重新生成 HTML。',
        editing: '编辑小节',
        saveEdit: '保存并渲染',
        savingEdit: '保存中…',
        cancelEdit: '取消',
        edited: '已保存，预览已更新',
        editFailed: '保存小节失败：',
        loading: '读取中…',
        refresh: '刷新',
        uploaded: '模板已上传',
        uploadFailed: '模板上传失败',
        deleted: '模板已删除',
        exportFailed: '导出失败',
      },
    };

    const styles = `
      .sr-root { padding:18px 22px 28px; height:100%; overflow:auto; container-type:inline-size; }
      .sr-title { margin:0; font-size:24px; }
      .sr-subtitle { margin:5px 0 16px; color:var(--dsw-alias-label-caption,#667085); font-size:13px; }
      .sr-grid { display:grid; grid-template-columns:270px minmax(0,1fr); gap:16px; align-items:start; }
      .sr-card { border:1px solid var(--dsw-alias-border-l1,#dfe5ec); border-radius:10px; padding:12px; background:var(--dsw-alias-bg-l1,#fff); }
      .sr-card h3 { margin:0 0 8px; font-size:14px; }
      .sr-muted { color:var(--dsw-alias-label-caption,#667085); font-size:12px; }
      .sr-btn { border:1px solid var(--dsw-alias-border-l1,#dfe5ec); border-radius:6px; padding:4px 8px; background:transparent; color:inherit; cursor:pointer; font-size:12px; }
      .sr-btn:hover:not(:disabled) { border-color:#0f766e; color:#0f766e; }
      .sr-btn:disabled { opacity:.5; cursor:default; }
      .sr-btn-primary { color:#0f766e; border-color:color-mix(in srgb,#0f766e 45%, transparent); }
      .sr-item { display:block; width:100%; text-align:left; margin-top:7px; padding:8px; border:1px solid var(--dsw-alias-border-l1,#dfe5ec); border-radius:8px; background:transparent; color:inherit; cursor:pointer; }
      .sr-item.is-active { border-color:#0f766e; background:color-mix(in srgb,#0f766e 8%, transparent); }
      .sr-item-title { display:block; font-size:13px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .sr-item-meta { display:block; margin-top:3px; color:var(--dsw-alias-label-caption,#667085); font-size:11px; }
      .sr-template { display:flex; align-items:flex-start; justify-content:space-between; gap:8px; padding:7px 0; border-top:1px solid var(--dsw-alias-border-l1,#dfe5ec); }
      .sr-template:first-of-type { border-top:0; }
      .sr-template-meta { min-width:0; }
      .sr-template-name { display:block; font-size:12px; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .sr-upload { margin-top:8px; border-top:1px dashed var(--dsw-alias-border-l1,#dfe5ec); padding-top:10px; display:grid; gap:6px; }
      .sr-upload input { max-width:100%; font-size:11px; }
      .sr-preview-head { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; margin-bottom:8px; }
      .sr-preview-title { font-size:14px; font-weight:600; }
      .sr-preview-bar { display:flex; gap:6px; align-items:center; flex-wrap:wrap; }
      .sr-sections { display:flex; gap:5px; flex-wrap:wrap; margin:6px 0 10px; }
      .sr-chip { font-size:11px; border:1px solid var(--dsw-alias-border-l1,#dfe5ec); border-radius:999px; padding:2px 7px; }
      .sr-chip.done { color:#0f766e; border-color:#0f766e; background:color-mix(in srgb,#0f766e 8%, transparent); }
      .sr-frame { display:block; width:100%; height:min(72vh, 1050px); min-height:420px; border:1px solid var(--dsw-alias-border-l1,#dfe5ec); border-radius:8px; background:#fff; }
      .sr-error { color:#b42318; font-size:12px; margin:6px 0; }
      .sr-ok { color:#0f766e; font-size:12px; margin:6px 0; }
      .sr-downloads { display:flex; gap:6px; flex-wrap:wrap; margin-top:6px; }
      .sr-chip { font:inherit; background:transparent; color:inherit; cursor:pointer; }
      .sr-chip:hover { border-color:#0f766e; }
      .sr-edit-hint { margin:0 0 8px; }
      .sr-editor { margin:8px 0 10px; padding:10px; border:1px solid var(--dsw-alias-border-l1,#dfe5ec); border-radius:8px; background:color-mix(in srgb,#0f766e 4%, transparent); }
      .sr-editor-title { margin-bottom:6px; font-size:12px; font-weight:600; }
      .sr-textarea { box-sizing:border-box; display:block; width:100%; min-height:190px; resize:vertical; padding:8px; border:1px solid var(--dsw-alias-border-l1,#dfe5ec); border-radius:6px; background:var(--dsw-alias-bg-base,#fff); color:inherit; font:12px/1.55 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; }
      .sr-edit-actions { display:flex; gap:6px; align-items:center; margin-top:6px; }
      .sr-launch { display:inline-flex; align-items:center; gap:4px; flex:none; padding:2px 6px; font-size:12px; }
      .sr-launch-error { color:#b42318; font-size:11px; }
      @container (max-width: 780px) {
        .sr-root { padding:14px 16px 24px; }
        .sr-title { font-size:20px; }
        .sr-grid { grid-template-columns:1fr; }
        .sr-frame { height:62vh; min-height:360px; }
      }
    `;

    function PanelIcon() {
      return h('svg', {
        width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      }, h('path', { d: 'M5 4h9l5 5v11H5z' }), h('path', { d: 'M14 4v5h5' }), h('path', { d: 'M8 13h8M8 16h5' }));
    }

    function readBase64(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('read failed'));
        reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
        reader.readAsDataURL(file);
      });
    }

    function StarReportPage({ t }) {
      const [templates, setTemplates] = useState([]);
      const [reports, setReports] = useState([]);
      const [selectedId, setSelectedId] = useState('');
      const [state, setState] = useState(null);
      const [error, setError] = useState('');
      const [notice, setNotice] = useState('');
      const [uploading, setUploading] = useState(false);
      const [exporting, setExporting] = useState(false);
      const [busyId, setBusyId] = useState('');
      const [editing, setEditing] = useState(null);
      const [savingEdit, setSavingEdit] = useState(false);
      const [editError, setEditError] = useState('');
      const [frameHtml, setFrameHtml] = useState('');
      const topReportRef = useRef('');
      const frameRef = useRef(null);
      const frameReportRef = useRef('');
      const frameHtmlRef = useRef('');
      const editorRef = useRef(null);
      const uploadId = useId();

      async function loadOverview() {
        try {
          const res = await fetch(`${API}?action=overview`, { credentials: 'same-origin' });
          const data = await res.json();
          if (!data?.ok) throw new Error(data?.error || 'overview failed');
          setTemplates(Array.isArray(data.templates) ? data.templates : []);
          const nextReports = Array.isArray(data.reports) ? data.reports : [];
          setReports(nextReports);
          const nextTop = nextReports[0]?.id || '';
          if (nextTop && nextTop !== topReportRef.current) {
            // A new report (or a newly written section) becomes the active preview.
            setSelectedId(nextTop);
            setEditing(null);
          } else {
            setSelectedId(prev => (prev && nextReports.some(item => item.id === prev) ? prev : nextTop));
          }
          topReportRef.current = nextTop;
          return data;
        } catch (err) {
          setError(err?.message || 'load failed');
          return null;
        }
      }

      async function loadState(reportId) {
        if (!reportId) { setState(null); return; }
        try {
          const res = await fetch(`${API}?action=state&reportId=${encodeURIComponent(reportId)}&_=${Date.now()}`, { credentials: 'same-origin' });
          const data = await res.json();
          if (!data?.ok) throw new Error(data?.error || 'load failed');
          setState(data);
        } catch (err) {
          setError(err?.message || 'load failed');
        }
      }

      useEffect(() => {
        let alive = true;
        (async () => {
          const data = await loadOverview();
          if (!alive) return;
          const first = selectedId || data?.reports?.[0]?.id || '';
          if (first) await loadState(first);
        })();
        return () => { alive = false; };
      }, []);

      useEffect(() => {
        let alive = true;
        const tick = async () => {
          if (!selectedId) return;
          try {
            const res = await fetch(`${API}?action=state&reportId=${encodeURIComponent(selectedId)}&_=${Date.now()}`, { credentials: 'same-origin' });
            const data = await res.json();
            if (alive && data?.ok) setState(data);
          } catch { /* keep the last successful preview */ }
        };
        tick();
        const timer = setInterval(async () => {
          const fresh = await loadOverview();
          if (!alive) return;
          if (fresh) await loadState(fresh?.reports?.some(item => item.id === selectedId) ? selectedId : (fresh?.reports?.[0]?.id || ''));
        }, 900);
        return () => { alive = false; clearInterval(timer); };
      }, [selectedId]);

      // Keep the document scroll position while replacing content. A changing
      // `srcDoc` would reload the iframe from the top on every streamed section.
      useEffect(() => {
        const html = state?.html;
        const reportId = state?.document?.id;
        if (!html || !reportId) return;
        if (frameReportRef.current !== reportId) {
          frameReportRef.current = reportId;
          frameHtmlRef.current = html;
          setFrameHtml(html);
          return;
        }
        if (frameHtmlRef.current === html) return;
        const frame = frameRef.current;
        let contentDoc = null;
        try { contentDoc = frame?.contentDocument || null; } catch { contentDoc = null; }
        const view = contentDoc?.defaultView;
        if (contentDoc?.body && view) {
          const previousY = view.scrollY || 0;
          try {
            const parsed = new DOMParser().parseFromString(html, 'text/html');
            contentDoc.title = parsed.title;
            contentDoc.body.innerHTML = parsed.body.innerHTML;
            frameHtmlRef.current = html;
            view.scrollTo(0, previousY);
            requestAnimationFrame(() => {
              try { view.scrollTo(0, previousY); } catch { /* document was replaced */ }
            });
            return;
          } catch { /* fall back to a full reload below */ }
        }
        frameHtmlRef.current = html;
        setFrameHtml(html);
      }, [state?.html, state?.document?.id]);

      useEffect(() => {
        if (!editing?.sectionId) return undefined;
        const frame = requestAnimationFrame(() => {
          const editor = editorRef.current;
          if (!editor) return;
          editor.scrollIntoView({ block: 'center' });
          try { editor.focus({ preventScroll: true }); } catch { /* ignore */ }
        });
        return () => cancelAnimationFrame(frame);
      }, [editing?.sectionId]);

      async function uploadTemplates(files) {
        if (!files?.length) return;
        setUploading(true);
        setError('');
        setNotice('');
        try {
          for (const file of files) {
            if (file.size > 12 * 1024 * 1024) throw new Error(`${file.name}: > 12 MB`);
            const base64 = await readBase64(file);
            const res = await fetch(API, {
              method: 'POST', credentials: 'same-origin',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'upload-template', name: file.name.replace(/\.[^.]+$/, ''), fileName: file.name, mime: file.type || '', base64 }),
            });
            const data = await res.json();
            if (!data?.ok) throw new Error(data?.error || 'upload failed');
          }
          setNotice(t('uploaded'));
          await loadOverview();
        } catch (err) {
          setError(`${t('uploadFailed')}: ${err?.message || err}`);
        } finally {
          setUploading(false);
        }
      }

      async function deleteTemplate(id) {
        setBusyId(id);
        setError('');
        try {
          const res = await fetch(API, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'delete-template', id }) });
          const data = await res.json();
          if (!data?.ok) throw new Error(data?.error || 'delete failed');
          setNotice(t('deleted'));
          await loadOverview();
        } catch (err) { setError(err?.message || 'delete failed'); }
        finally { setBusyId(''); }
      }

      async function exportFiles() {
        if (!selectedId) return;
        setExporting(true);
        setError('');
        try {
          const res = await fetch(API, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'export', reportId: selectedId, formats: ['html', 'docx', 'pptx'] }) });
          const data = await res.json();
          if (!data?.ok) throw new Error(data?.error || 'export failed');
          await loadState(selectedId);
        } catch (err) { setError(err?.message || t('exportFailed')); }
        finally { setExporting(false); }
      }

      function beginEdit(section) {
        setEditing({
          sectionId: section.id, title: section.title,
          markdown: typeof section.markdown === 'string' ? section.markdown : '',
        });
        setEditError('');
        setNotice('');
      }

      async function saveSectionEdit() {
        if (!editing?.sectionId) return;
        setSavingEdit(true);
        setEditError('');
        try {
          const res = await fetch(API, {
            method: 'POST', credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'write-section', reportId: selectedId,
              sectionId: editing.sectionId, markdown: editing.markdown,
            }),
          });
          const data = await res.json();
          if (!data?.ok) throw new Error(data?.error || 'save failed');
          setState(data);
          setEditing(null);
          setNotice(t('edited'));
          await loadOverview();
        } catch (err) {
          setEditError(`${t('editFailed')}${err?.message || err}`);
        } finally { setSavingEdit(false); }
      }

      const doc = state?.document;
      const progress = state?.progress || doc?.progress || { done: 0, total: 0 };
      const downloadUrl = format => `${API}?action=download&reportId=${encodeURIComponent(selectedId)}&format=${format}`;
      return h('div', { className: 'sr-root' },
        h('h1', { className: 'sr-title' }, t('title')),
        h('p', { className: 'sr-subtitle' }, t('subtitle')),
        error && h('p', { className: 'sr-error', role: 'alert' }, error),
        notice && h('p', { className: 'sr-ok', role: 'status' }, notice),
        h('div', { className: 'sr-grid' },
          h('aside', null,
            h('section', { className: 'sr-card' },
              h('h3', null, t('templates')),
              templates.length === 0 && h('p', { className: 'sr-muted' }, t('noTemplates')),
              templates.map(item => h('div', { key: item.id, className: 'sr-template' },
                h('div', { className: 'sr-template-meta' },
                  h('span', { className: 'sr-template-name', title: item.name }, item.name),
                  h('span', { className: 'sr-item-meta' }, `${item.kind} · ${item.fileSize || item.size || 0}`),
                ),
                h('button', { type: 'button', className: 'sr-btn', disabled: busyId === item.id, onClick: () => deleteTemplate(item.id) }, t('delete')),
              )),
              h('div', { className: 'sr-upload' },
                h('label', { htmlFor: uploadId, className: 'sr-btn sr-btn-primary' }, uploading ? t('uploading') : t('upload')),
                h('input', {
                  id: uploadId, type: 'file', multiple: true, accept: '.html,.htm,.css,.md,.markdown,.txt,.docx,.pptx',
                  disabled: uploading,
                  onChange: async event => { const files = [...(event.target.files || [])]; event.target.value = ''; await uploadTemplates(files); },
                }),
                h('span', { className: 'sr-muted' }, t('uploadHint')),
              ),
            ),
            h('section', { className: 'sr-card', style: { marginTop: '12px' } },
              h('h3', null, t('reports')),
              reports.length === 0 && h('p', { className: 'sr-muted' }, t('noReports')),
              reports.map(item => h('button', {
                type: 'button', key: item.id,
                className: `sr-item${item.id === selectedId ? ' is-active' : ''}`,
                onClick: () => { setSelectedId(item.id); setNotice(''); setEditing(null); setEditError(''); },
              },
                h('span', { className: 'sr-item-title' }, item.title || t('untitled')),
                h('span', { className: 'sr-item-meta' }, `${t(item.kind === 'slides' ? 'slides' : 'report')} · ${item.progress?.done || 0}/${item.progress?.total || 0} ${t('progress')} · ${item.status === 'complete' ? t('complete') : t('draft')}`),
              )),
            ),
          ),
          h('main', null,
            h('section', { className: 'sr-card' },
              h('div', { className: 'sr-preview-head' },
                h('div', { className: 'sr-preview-title' }, doc ? (doc.title || t('untitled')) : t('preview')),
                doc && h('div', { className: 'sr-preview-bar' },
                  h('span', { className: 'sr-muted' }, `${progress.done}/${progress.total} ${t('progress')} · v${state?.version ?? 0}`),
                  h('button', { type: 'button', className: 'sr-btn', onClick: () => loadState(selectedId) }, t('refresh')),
                  h('button', { type: 'button', className: 'sr-btn sr-btn-primary', disabled: exporting || !selectedId, onClick: exportFiles }, exporting ? t('exporting') : t('export')),
                ),
              ),
              doc && h('div', { className: 'sr-sections' }, doc.sections?.map(section => h('button', {
                type: 'button', key: section.id,
                className: `sr-chip${section.status === 'done' ? ' done' : ''}`,
                title: `${t('editHint')} · ${section.title}`,
                onClick: () => beginEdit(section),
              }, `${section.title}${section.status === 'done' ? ' ✓' : (section.status === 'writing' ? ' …' : '')}`))),
              doc && h('p', { className: 'sr-muted sr-edit-hint' }, t('editHint')),
              editing && h('div', { className: 'sr-editor' },
                h('div', { className: 'sr-editor-title' }, `${t('editing')} · ${editing.title}`),
                h('textarea', {
                  ref: editorRef,
                  className: 'sr-textarea', value: editing.markdown,
                  'aria-label': `${t('editing')} ${editing.title}`,
                  onChange: event => setEditing(prev => (prev ? { ...prev, markdown: event.target.value } : prev)),
                }),
                editError && h('p', { className: 'sr-error', role: 'alert' }, editError),
                h('div', { className: 'sr-edit-actions' },
                  h('button', { type: 'button', className: 'sr-btn sr-btn-primary', disabled: savingEdit, onClick: saveSectionEdit }, savingEdit ? t('savingEdit') : t('saveEdit')),
                  h('button', { type: 'button', className: 'sr-btn', disabled: savingEdit, onClick: () => { setEditing(null); setEditError(''); } }, t('cancelEdit')),
                ),
              ),
              doc && h('div', { className: 'sr-downloads' },
                h('a', { className: 'sr-btn', href: downloadUrl('html'), target: '_blank', rel: 'noreferrer' }, t('downloadHtml')),
                doc.exports?.docx && h('a', { className: 'sr-btn', href: downloadUrl('docx') }, t('downloadDocx')),
                doc.exports?.pptx && h('a', { className: 'sr-btn', href: downloadUrl('pptx') }, t('downloadPptx')),
              ),
              !doc && h('p', { className: 'sr-muted' }, t('noPreview')),
              doc && state?.html && h('iframe', {
                ref: frameRef,
                className: 'sr-frame', title: t('preview'), sandbox: 'allow-same-origin',
                srcDoc: frameHtml,
              }),
            ),
          ),
        ),
      );
    }

    function ReportLauncher({ t, onOpen }) {
      const [failure, setFailure] = useState('');
      const seenRef = useRef(null);
      const openNow = () => {
        try { onOpen(); setFailure(''); }
        catch (err) { setFailure(`${t('openWorkspaceFailed')}${err?.message || err}`); }
      };
      useEffect(() => {
        let alive = true;
        async function check() {
          try {
            const res = await fetch(`${API}?action=overview&_=${Date.now()}`, { credentials: 'same-origin' });
            const data = await res.json();
            if (!alive || !data?.ok) return;
            const latest = data.reports?.[0]?.updatedAt || '';
            if (seenRef.current === null) { seenRef.current = latest; return; }
            if (latest && latest !== seenRef.current) {
              seenRef.current = latest;
              try { onOpen(); setFailure(''); } catch { /* the button remains available */ }
            }
          } catch { /* the button remains available */ }
        }
        check();
        const timer = setInterval(check, 1200);
        return () => { alive = false; clearInterval(timer); };
      }, []);
      return h('button', {
        type: 'button', className: 'sr-btn sr-launch', title: t('openWorkspace'),
        'aria-label': t('openWorkspace'), onClick: openNow,
      }, h(PanelIcon), h('span', null, t('workspaceShort')), failure && h('span', { className: 'sr-launch-error' }, failure));
    }

    return {
      inject: ['slots', 'locale', 'sidebarRight', 'sidebarRightTabs'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(locale, dictionaries), 'starreport: localized page');
        ctx.effect(() => {
          const tag = document.createElement('style');
          tag.textContent = styles;
          document.head.append(tag);
          return () => tag.remove();
        }, 'starreport: styles');
        const bound = ctx.locale.bind(locale);
        ctx.effect(() => {
          const disposeType = ctx.sidebarRightTabs.register({
            id: TAB_ID, kind: TAB_KIND, title: () => bound('title'),
            guide: [{
              id: 'report-workspace', order: 35,
              title: () => bound('title'), description: () => bound('subtitle'), icon: PanelIcon,
            }],
          });
          const offBody = ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
            name: 'sidebar.right.pane.tab', key: TAB_ID, locale,
          }, StarReportPage));
          const LaunchButton = props => h(ReportLauncher, {
            ...props, onOpen: () => ctx.sidebarRight.openTab(TAB_KIND),
          });
          const offLaunch = ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
            name: 'conversation.input.left', id: 'starmemory-report-open', order: 30, locale,
          }, LaunchButton));
          return () => { offLaunch(); offBody(); disposeType(); };
        }, 'starreport: right-sidebar workspace');
      },
    };
  },
});
