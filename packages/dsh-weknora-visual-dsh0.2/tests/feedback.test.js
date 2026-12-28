import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCandidateHandler, createFeedbackHandler } from '../host.js';

function bridge() {
  const peer = {};
  return {
    browserPeer: peer,
    admit({ headers }) { return headers.has('cookie') ? { peer } : { rejection: 401 }; },
  };
}

const headers = { cookie: 'owner', 'content-type': 'application/json' };

test('feedback bridge submits, lists and updates the knowledge-gap inbox', async () => {
  const calls = [];
  const handler = createFeedbackHandler({
    connection: bridge(),
    async submitFeedback(input) { calls.push(['submit', input]); return { id: 7, ...input }; },
    async listFeedback(params) { calls.push(['list', params]); return { items: [], total: 0, counts: { open: 0 } }; },
    async updateFeedback(id, patch) { calls.push(['update', id, patch]); return { id, ...patch }; },
  });
  const url = 'http://localhost/api/weknora-visual/feedback';

  let response = await handler(new Request(`${url}?status=open`, { headers }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, items: [], total: 0, counts: { open: 0 } });

  response = await handler(new Request(url, {
    method: 'POST', headers,
    body: JSON.stringify({
      action: 'submit', sessionId: 's', messageId: 'm', query: 'q', answer: 'a',
      reason: 'outdated', comment: 'retired', sourceTitles: ['policy.pdf'],
    }),
  }));
  assert.equal(response.status, 200);
  assert.equal(calls[1][1].sessionId, 's');
  assert.equal(calls[1][1].reason, 'outdated');
  assert.deepEqual(calls[1][1].sourceTitles, ['policy.pdf']);

  response = await handler(new Request(url, {
    method: 'POST', headers, body: JSON.stringify({ action: 'update', id: 7, status: 'resolved' }),
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(calls[2], ['update', 7, { status: 'resolved' }]);

  response = await handler(new Request(url, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
  }));
  assert.equal(response.status, 401);
});

test('candidate bridge routes review actions and submit payloads', async () => {
  const calls = [];
  const handler = createCandidateHandler({
    connection: bridge(),
    async listCandidates(params) { calls.push(['list', params]); return { items: [], total: 0 }; },
    async submitCandidate(input) { calls.push(['submit', input]); return { candidate: { id: 3 } }; },
    async approveCandidate(id) { calls.push(['approve', id]); return { candidate: { id, status: 'approved' } }; },
    async rejectCandidate(id, note) { calls.push(['reject', id, note]); return { candidate: { id, status: 'rejected' } }; },
  });
  const url = 'http://localhost/api/weknora-visual/candidate';

  let response = await handler(new Request(`${url}?status=pending`, { headers }));
  assert.equal(response.status, 200);
  assert.equal(calls[0][0], 'list');

  response = await handler(new Request(url, {
    method: 'POST', headers, body: JSON.stringify({ action: 'submit', title: 'T', content: 'C', targetKnowledgeBaseId: 'kb' }),
  }));
  assert.equal(response.status, 200);
  assert.equal(calls[1][1].targetKnowledgeBaseId, 'kb');

  response = await handler(new Request(url, { method: 'POST', headers, body: JSON.stringify({ action: 'approve', id: 9 }) }));
  assert.equal(response.status, 200);
  assert.deepEqual(calls[2], ['approve', 9]);

  response = await handler(new Request(url, { method: 'POST', headers, body: JSON.stringify({ action: 'reject', id: 9, note: 'duplicate' }) }));
  assert.equal(response.status, 200);
  assert.deepEqual(calls[3], ['reject', 9, 'duplicate']);
});
