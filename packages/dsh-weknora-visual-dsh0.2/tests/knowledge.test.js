import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currentTurnNumber, formatCompletedTurnForArchive, latestCompletedTurn } from '../knowledge.js';

function makeSession(events) {
  return {
    seq: events.length,
    header: { id: 'sess-12345678-abcd' },
    eventAt(index) { return events[index]; },
  };
}

test('formats a completed turn from user and model text only', () => {
  const events = [
    { type: 'turn/start', data: { turn: 1 } },
    { type: 'user/message', time: 1790000000000, data: { source: { kind: 'user' }, content: [{ type: 'text', text: '报销流程是什么？' }] } },
    { type: 'assistant/message', time: 1790000001000, data: { message: { role: 'assistant', source: { kind: 'model' }, content: [
      { type: 'reasoning', text: 'internal reasoning' },
      { type: 'text', text: '先提交申请，再由财务审批。' },
    ] } } },
    { type: 'assistant/message', time: 1790000002000, data: { message: { role: 'assistant', source: { kind: 'developer' }, content: [{ type: 'text', text: 'injected context' }] } } },
    { type: 'turn/end', data: { turn: 1 } },
    { type: 'turn/start', data: { turn: 2 } },
    { type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'unfinished' }] } },
  ];
  const session = makeSession(events);
  assert.equal(latestCompletedTurn(session), 1);
  assert.equal(currentTurnNumber(session), 2);
  const note = formatCompletedTurnForArchive(session, 1);
  assert.ok(note);
  assert.match(note.title, /^StarMemory 对话沉淀 · .* · sess-123 · 第1轮$/u);
  assert.match(note.content, /报销流程是什么？/u);
  assert.match(note.content, /先提交申请，再由财务审批。/u);
  assert.doesNotMatch(note.content, /internal reasoning/u);
  assert.doesNotMatch(note.content, /injected context/u);
  assert.doesNotMatch(note.content, /unfinished/u);
  assert.equal(note.messageCount, 2);
  assert.equal(note.truncated, false);
  assert.equal(formatCompletedTurnForArchive(session, 2), null);
});

test('truncates overlong turn text with an explicit marker', () => {
  const events = [
    { type: 'turn/start', data: { turn: 0 } },
    { type: 'user/message', time: 1, data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'x'.repeat(200) }] } },
    { type: 'turn/end', data: { turn: 0 } },
  ];
  const note = formatCompletedTurnForArchive(makeSession(events), 0, { maxChars: 120 });
  assert.equal(note.truncated, true);
  assert.match(note.content, /中间省略/u);
  assert.ok(note.content.length < 500);
});
