/**
 * Turn-to-note extraction for StarMemory's built-in knowledge precipitation.
 *
 * Only the human's own messages and final model text are kept. Reasoning,
 * tool calls, developer/system injections and retrieved memory blocks are not
 * part of the archive. The rules mirror the event fields used by DSH 0.2.x
 * agent sessions.
 */

export const DEFAULT_ARCHIVE_MAX_CHARS = 12000;

function blocksText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((block) => {
      if (!block || typeof block !== 'object') return '';
      if (block.type === 'text' && typeof block.text === 'string') return block.text;
      if (block.type === 'tool-result') return blocksText(block.content);
      return '';
    })
    .filter(Boolean)
    .join('\n');
}

function sessionLength(session) {
  if (typeof session?.seq === 'number') return session.seq;
  if (typeof session?.length === 'number') return session.length;
  let index = 0;
  while (index < 200000 && typeof session?.eventAt === 'function' && session.eventAt(index) !== undefined) index += 1;
  return index;
}

function sessionIdOf(session) {
  const id = session?.header?.id ?? session?.id ?? session?.sessionId;
  return typeof id === 'string' && id ? id : 'unknown';
}

/** Stable session identifier used by the search-budget ledger. */
export function archiveSessionID(session) {
  return sessionIdOf(session);
}

/** Last turn/start observed in the session, used to scope per-turn budgets. */
export function currentTurnNumber(session) {
  if (typeof session?.eventAt !== 'function') return undefined;
  const length = sessionLength(session);
  for (let i = length - 1; i >= 0; i -= 1) {
    const event = session.eventAt(i);
    if (event?.type === 'turn/start' && typeof event.data?.turn === 'number') return event.data.turn;
  }
  return undefined;
}

function isModelAssistantEvent(event) {
  if (event?.type !== 'assistant/message') return false;
  const message = event.data?.message;
  const kind = message?.source?.kind;
  return kind === 'model' || (kind === undefined && message?.role === 'assistant');
}

function completedTurnEvents(session, turn) {
  if (typeof session?.eventAt !== 'function' || typeof turn !== 'number') return [];
  const events = [];
  let started = false;
  const length = sessionLength(session);
  for (let i = 0; i < length; i += 1) {
    const event = session.eventAt(i);
    if (!event) break;
    if (!started) {
      if (event.type === 'turn/start' && event.data?.turn === turn) started = true;
      continue;
    }
    events.push(event);
    if (event.type === 'turn/end' && event.data?.turn === turn) break;
  }
  return events;
}

/** Last turn that has a turn/end event. */
export function latestCompletedTurn(session) {
  if (typeof session?.eventAt !== 'function') return undefined;
  const length = sessionLength(session);
  for (let i = length - 1; i >= 0; i -= 1) {
    const event = session.eventAt(i);
    if (event?.type === 'turn/end' && typeof event.data?.turn === 'number') return event.data.turn;
  }
  return undefined;
}

function localTime(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  try {
    return new Date(value).toLocaleString('zh-CN', { hour12: false });
  } catch {
    return new Date(value).toISOString();
  }
}

function clipText(text, maxChars) {
  const limit = Number.isFinite(maxChars) && maxChars > 0 ? Math.floor(maxChars) : DEFAULT_ARCHIVE_MAX_CHARS;
  if (text.length <= limit) return { text, truncated: false };
  const head = text.slice(0, Math.floor(limit / 2));
  const tail = text.slice(text.length - Math.ceil(limit / 2));
  return {
    text: `${head}\n\n…（内容过长，中间省略 ${text.length - limit} 字）…\n\n${tail}`,
    truncated: true,
  };
}

/**
 * Build a Markdown note from one completed turn.
 * Returns null when the turn has no human/model text or no turn boundary.
 */
export function formatCompletedTurnForArchive(session, turn, { maxChars = DEFAULT_ARCHIVE_MAX_CHARS } = {}) {
  const events = completedTurnEvents(session, turn);
  if (!events.some(event => event.type === 'turn/end' && event.data?.turn === turn)) return null;

  const messages = [];
  for (const event of events) {
    if (event.type === 'user/message') {
      if ((event.data?.source ?? {}).kind !== 'user') continue;
      const text = blocksText(event.data?.content).trim();
      if (text) messages.push({ role: 'user', text, time: event.time });
    } else if (isModelAssistantEvent(event)) {
      const text = blocksText(event.data?.message?.content).trim();
      if (text) messages.push({ role: 'assistant', text, time: event.time });
    }
  }
  if (messages.length === 0) return null;

  const sessionId = sessionIdOf(session);
  const firstTime = messages.find(message => typeof message.time === 'number')?.time;
  const stamp = localTime(firstTime) || localTime(Date.now());
  const clip = clipText(
    messages.map(message => `## ${message.role === 'user' ? '用户' : '助手'}\n\n${message.text}`).join('\n\n'),
    maxChars,
  );
  const title = `StarMemory 对话沉淀 · ${stamp} · ${sessionId.slice(0, 8)} · 第${turn}轮`;
  const content = [
    '# StarMemory 对话沉淀',
    '',
    `- 会话：${sessionId}`,
    `- 轮次：${turn}`,
    `- 时间：${stamp}`,
    '- 来源：StarMemory 插件自动沉淀（原文）',
    '',
    clip.text,
    '',
  ].join('\n');
  return { title, content, sessionId, turn, messageCount: messages.length, truncated: clip.truncated };
}
