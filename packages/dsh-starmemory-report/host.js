import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

export const REPORT_ROUTE = '/api/starmemory-report/api';

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

function admitBrowser(connection, request) {
  const admission = connection.admit({ headers: request.headers });
  if ('rejection' in admission) return admission.rejection;
  if (admission.peer !== connection.browserPeer) return 403;
  return null;
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function attachmentHeader(title, ext) {
  const fileName = `${String(title || 'StarReport').replace(/[\\/:*?"<>|\r\n]/g, '_').slice(0, 80)}.${ext}`;
  return `attachment; filename="report.${ext}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

function contentTypeFor(format) {
  if (format === 'docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (format === 'pptx') return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  return 'text/html; charset=utf-8';
}

/**
 * Same-origin HTTP bridge for the StarReport sidebar. All file mutations go
 * through the ReportStore so the host tools and the browser see one state.
 */
export function createReportHttpHandler({ connection, store }) {
  return async request => {
    const rejected = admitBrowser(connection, request);
    if (rejected) return jsonResponse({ ok: false, error: 'Unauthorized' }, rejected);
    try {
      const url = new URL(request.url);
      if (request.method === 'GET') {
        const action = url.searchParams.get('action') || 'overview';
        if (action === 'overview') {
          return jsonResponse({
            ok: true,
            templates: store.listTemplates().map(item => ({ ...item, summary: String(item.summary || '').slice(0, 1200) })),
            reports: store.listReports(),
          });
        }
        const reportId = url.searchParams.get('reportId') || '';
        if (action === 'state') return jsonResponse({ ok: true, ...store.getReportState(reportId) });
        if (action === 'download') {
          const format = (url.searchParams.get('format') || 'html').toLowerCase();
          const file = store.reportFilePath(reportId, format);
          const stat = statSync(file);
          const doc = store.getReportDocument(reportId);
          return new Response(readFileSync(file), {
            status: 200,
            headers: {
              'Content-Type': contentTypeFor(format),
              'Content-Length': String(stat.size),
              'Content-Disposition': attachmentHeader(doc.title, format),
              'Cache-Control': 'no-store',
              'X-Content-Type-Options': 'nosniff',
            },
          });
        }
        return jsonResponse({ ok: false, error: 'Unknown report API action' }, 404);
      }
      if (request.method !== 'POST') return jsonResponse({ ok: false, error: 'Method not allowed' }, 405);
      let body;
      try { body = await request.json(); } catch {
        return jsonResponse({ ok: false, error: 'Invalid JSON body' }, 400);
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return jsonResponse({ ok: false, error: 'Invalid report API payload' }, 400);
      }
      if (body.action === 'upload-template') {
        const template = await store.addTemplate({
          name: body.name, fileName: body.fileName, base64: body.base64, mime: body.mime,
        });
        return jsonResponse({ ok: true, template });
      }
      if (body.action === 'delete-template') {
        return jsonResponse({ ok: true, ...store.deleteTemplate(body.id) });
      }
      if (body.action === 'delete-report') {
        return jsonResponse({ ok: true, ...store.deleteReport(body.id) });
      }
      if (body.action === 'write-section') {
        return jsonResponse({
          ok: true,
          ...store.writeSection(body.reportId, body.sectionId, body.markdown),
        });
      }
      if (body.action === 'export') {
        const result = await store.exportReport(body.reportId, body.formats);
        return jsonResponse({ ok: true, ...result });
      }
      return jsonResponse({ ok: false, error: 'Unknown report API action' }, 400);
    } catch (error) {
      return jsonResponse({ ok: false, error: error instanceof Error ? error.message : String(error) }, 400);
    }
  };
}
