import { createHash } from 'node:crypto';
import Schema from '@deepseek-ai/schemastery';
import {
  createImageHandler,
  createCandidateHandler,
  createFeedbackHandler,
  createModeHandler,
  createSettingsHandler,
  createTestHandler,
  createWorkbenchHandler,
  DEFAULT_MODE_SESSION_KEY,
  CANDIDATE_ROUTE,
  FEEDBACK_ROUTE,
  IMAGE_ROUTE,
  loadModeStore,
  loadSavedSettings,
  maskSecret,
  MODE_ROUTE,
  normalizeConversationKey,
  normalizeModeState,
  normalizeModeStore,
  normalizeWorkbenchActions,
  prepareChunksResult,
  prepareResult,
  prepareSearchResult,
  prepareWikiPageResult,
  registerShortImageUrls,
  saveModeStorePatch,
  saveSettings,
  SETTINGS_ROUTE,
  TEST_ROUTE,
  WORKBENCH_ROUTE,
} from './host.js';
import { createWeknoraClient, normalizeBaseUrl, WeknoraError } from './weknora.js';
import { archiveSessionID, currentTurnNumber, formatCompletedTurnForArchive, latestCompletedTurn } from './knowledge.js';

export const name = 'weknora-visual';
export const inject = ['commands', 'connection', 'credentials', 'tools'];

export const Config = Schema.object({
  baseUrl: Schema.string().default('').description('StarMemory 服务地址（可带或不带 /api/v1 后缀，例如 https://weknora.example.com）'),
  apiKey: Schema.string().role('secret').default('').description('StarMemory API Key（直接在此填写，留空则自动读取下方凭证引用）'),
  apiKeyEnv: Schema.string().pattern(/^[A-Za-z_][A-Za-z0-9_]*$/)
    .role('credential-ref').default('WEKNORA_API_KEY').description('DSH 凭证名称或环境变量名（上方 API Key 留空时生效）'),
  tenantId: Schema.string().default('').description('可选：StarMemory 租户 ID（X-Tenant-ID）'),
  knowledgeBaseIds: Schema.array(Schema.string()).default([]).description('可选：限定默认检索的知识库 ID 列表；留空则使用当前 Key 可见的全部知识库'),
  storageOrigins: Schema.array(Schema.string()).default([]).description('可选：允许加载外部公开图片的 HTTPS 源地址列表'),
  defaultSearchCount: Schema.number().step(1).min(1).max(20).default(6).description('纯检索（/weknora-search）默认返回切片数'),
  searchMode: Schema.union(['fast', 'standard', 'deep']).default('fast').description('检索预算模式：fast 只搜一次且不读 chunk；standard 允许一次分块读取；deep 不限'),
  defaultChatMode: Schema.union(['knowledge', 'agent']).default('knowledge').description('默认问答模式：knowledge（标准 RAG）或 agent（智能体对话）'),
  defaultAgentId: Schema.string().default('').description('可选：默认使用的 StarMemory 智能体 ID（agent 模式生效）'),
  webSearchEnabled: Schema.boolean().default(false).description('默认开启联网搜索（需 StarMemory 服务端支持）'),
  allowWrite: Schema.boolean().default(false).description('允许写入知识库（只读保护开关，默认关闭；开启后才允许 /weknora-save 与写入类工具）'),
  autoArchiveEnabled: Schema.boolean().default(false).description('自动知识沉淀：每轮对话完成后，把用户和助手正文保存为 StarMemory 知识库笔记'),
  autoArchiveKnowledgeBaseId: Schema.string().default('').description('自动知识沉淀的目标知识库 ID'),
  requestTimeoutMs: Schema.number().step(1).min(1_000).max(120_000).default(30_000).description('普通接口请求超时（毫秒）'),
  chatTimeoutMs: Schema.number().step(1).min(5_000).max(900_000).default(180_000).description('知识库问答总超时（毫秒）'),
  streamIdleTimeoutMs: Schema.number().step(1).min(5_000).max(300_000).default(60_000).description('问答流无新数据空闲超时（毫秒）'),
});

const TOOL_IMAGE_ITEM = {
  type: 'object',
  properties: {
    source: { type: 'string' },
    alt: { type: 'string' },
    path: { type: 'string' },
    shortId: { type: 'string' },
    shortUrl: { type: 'string' },
    title: { type: 'string' },
  },
  required: ['source', 'alt', 'path'],
};

const TOOL_ASK_OUTPUT = {
  type: 'object',
  properties: {
    answer: { type: 'string' },
    sources: { type: 'array', items: { type: 'string' } },
    imageCount: { type: 'number' },
    images: { type: 'array', items: TOOL_IMAGE_ITEM },
    sessionId: { type: 'string' },
    mode: { type: 'string' },
    noMatch: { type: 'boolean' },
    truncated: { type: 'boolean' },
  },
  required: ['answer', 'sources', 'imageCount', 'noMatch', 'truncated'],
  additionalProperties: false,
};

const TOOL_SEARCH_OUTPUT = {
  type: 'object',
  properties: {
    query: { type: 'string' },
    knowledgeBases: { type: 'array', items: { type: 'string' } },
    results: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          excerpt: { type: 'string' },
          knowledgeBase: { type: 'string' },
          score: { type: 'number' },
          imageCount: { type: 'number' },
        },
        required: ['title', 'excerpt', 'knowledgeBase', 'imageCount'],
      },
    },
    images: { type: 'array', items: TOOL_IMAGE_ITEM },
  },
  required: ['query', 'results'],
  additionalProperties: false,
};

const TOOL_KBS_OUTPUT = {
  type: 'object',
  properties: {
    knowledgeBases: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          description: { type: 'string' },
          type: { type: 'string' },
          shared: { type: 'boolean' },
          organizationId: { type: 'string' },
          organizationName: { type: 'string' },
          permission: { type: 'string' },
        },
        required: ['id', 'name'],
      },
    },
  },
  required: ['knowledgeBases'],
  additionalProperties: false,
};

const TOOL_DOCS_OUTPUT = {
  type: 'object',
  properties: {
    knowledgeBase: { type: 'string' },
    knowledgeBaseId: { type: 'string' },
    isFaq: { type: 'boolean' },
    total: { type: 'number' },
    documents: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          type: { type: 'string' },
          parseStatus: { type: 'string' },
          chunkCount: { type: 'number' },
        },
        required: ['id', 'title'],
      },
    },
    tags: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
        },
        required: ['id', 'name'],
      },
    },
  },
  required: ['knowledgeBase', 'knowledgeBaseId', 'total', 'documents'],
  additionalProperties: false,
};

const TOOL_CHUNKS_OUTPUT = {
  type: 'object',
  properties: {
    knowledgeId: { type: 'string' },
    total: { type: 'number' },
    chunks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          index: { type: 'number' },
          content: { type: 'string' },
        },
        required: ['id', 'index', 'content'],
      },
    },
    images: { type: 'array', items: TOOL_IMAGE_ITEM },
  },
  required: ['knowledgeId', 'total', 'chunks'],
  additionalProperties: false,
};

const TOOL_WIKI_LIST_OUTPUT = {
  type: 'object',
  properties: {
    knowledgeBase: { type: 'string' },
    knowledgeBaseId: { type: 'string' },
    total: { type: 'number' },
    pages: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          slug: { type: 'string' },
          title: { type: 'string' },
          pageType: { type: 'string' },
          folderName: { type: 'string' },
          summary: { type: 'string' },
        },
        required: ['slug', 'title'],
      },
    },
  },
  required: ['knowledgeBase', 'knowledgeBaseId', 'total', 'pages'],
  additionalProperties: false,
};

const TOOL_WIKI_READ_OUTPUT = {
  type: 'object',
  properties: {
    knowledgeBase: { type: 'string' },
    knowledgeBaseId: { type: 'string' },
    slug: { type: 'string' },
    title: { type: 'string' },
    pageType: { type: 'string' },
    content: { type: 'string' },
    truncated: { type: 'boolean' },
    outLinks: { type: 'array', items: { type: 'string' } },
    inLinks: { type: 'array', items: { type: 'string' } },
    images: { type: 'array', items: TOOL_IMAGE_ITEM },
  },
  required: ['knowledgeBase', 'knowledgeBaseId', 'slug', 'title', 'content', 'outLinks', 'inLinks'],
  additionalProperties: false,
};

const TOOL_GRAPH_SEARCH_OUTPUT = {
  type: 'object',
  properties: {
    knowledgeBase: { type: 'string' },
    knowledgeBaseId: { type: 'string' },
    query: { type: 'string' },
    nodeCount: { type: 'number' },
    edgeCount: { type: 'number' },
    nodes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          slug: { type: 'string' },
          title: { type: 'string' },
          pageType: { type: 'string' },
          group: { type: 'string' },
        },
        required: ['id', 'title'],
      },
    },
    edges: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          source: { type: 'string' },
          target: { type: 'string' },
          label: { type: 'string' },
        },
        required: ['source', 'target'],
      },
    },
  },
  required: ['knowledgeBase', 'knowledgeBaseId', 'nodeCount', 'edgeCount', 'nodes', 'edges'],
  additionalProperties: false,
};

const TOOL_SAVE_OUTPUT = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    title: { type: 'string' },
    type: { type: 'string' },
    knowledgeBase: { type: 'string' },
    knowledgeBaseId: { type: 'string' },
    parseStatus: { type: 'string' },
    url: { type: 'string' },
  },
  required: ['id', 'title', 'type', 'knowledgeBase', 'knowledgeBaseId', 'parseStatus'],
  additionalProperties: false,
};

const ERRORS = {
  MISSING_BASE_URL: '尚未配置 StarMemory 服务地址（baseUrl）。请打开 DSH「设置 → StarMemory 知识库」填写后重试。',
  MISSING_CREDENTIAL: '尚未配置 StarMemory API Key。请打开 DSH「设置 → StarMemory 知识库」填写 API Key，或在 DSH 凭证管理中配置 WEKNORA_API_KEY。',
  INVALID_CONFIG: 'StarMemory 配置无效，请检查服务地址、租户 ID 或外部图片源配置。',
  INVALID_QUERY: '请输入要查询的问题或关键词。',
  WRITE_DISABLED: '当前处于只读保护模式，未开启知识库写入权限。请打开 DSH「设置 → StarMemory 知识库」开启「允许写入知识库」开关后重试。',
  MODE_DISABLED: '当前会话未开启 StarMemory 知识库开关，请直接基于自身知识回答用户问题，勿再调用 StarMemory 工具。',
  UNAUTHORIZED_KNOWLEDGE_BASE: '指定的知识库不存在，或当前 API Key 无权访问。可先运行 /weknora-kbs 查看可用知识库。',
  NO_KNOWLEDGE_BASES: '当前 API Key 下没有可用的知识库。',
  NETWORK_ERROR: '无法连接到 StarMemory 服务器，请检查服务地址与网络状态。',
  INVALID_RESPONSE: 'StarMemory 返回了无法解析的响应格式。',
  CHAT_ERROR: 'StarMemory 无法完成此次回答，请检查服务端模型或检索配置。',
  INCOMPLETE_STREAM: 'StarMemory 回答流在完成前中断，请重试。',
  TIMEOUT: 'StarMemory 请求超时，请稍后重试或改用 /weknora-search 进行快速检索。',
  CANCELLED: 'StarMemory 查询已取消。',
};

function messageFor(error, signal) {
  if (signal?.aborted) return ERRORS.CANCELLED;
  if (error instanceof WeknoraError) {
    if (error.status === 401) return 'StarMemory 拒绝了当前 API Key（401），请检查设置中的密钥。';
    if (error.status === 403) return 'StarMemory 拒绝访问（403），请检查该 Key 是否具有检索与问答权限。';
    if (error.status === 429) return 'StarMemory 请求频率受限（429），请稍后再试。';
    const base = ERRORS[error.code] ?? 'StarMemory 请求失败。';
    return error.detail ? `${base}\n详情：${error.detail}` : base;
  }
  return 'StarMemory 插件无法完成此次查询。';
}

export function parseCommandArgs(rawInput) {
  const input = typeof rawInput === 'string' ? rawInput.trim() : '';
  const knowledgeBaseIds = [];
  const tagIds = [];
  let matchCount;
  let forceNew = false;
  let sessionId;
  let mode;
  let agentId;
  let webSearchEnabled;
  let title;
  let rest = input;

  while (rest) {
    const kbMatch = /^(?:--kb|-k)(?:=|\s+)(?:"([^"]+)"|'([^']+)'|(\S+))(?:\s+|$)/u.exec(rest);
    if (kbMatch) {
      const value = kbMatch[1] ?? kbMatch[2] ?? kbMatch[3] ?? '';
      for (const item of value.split(',').map(s => s.trim()).filter(Boolean)) {
        knowledgeBaseIds.push(item);
      }
      rest = rest.slice(kbMatch[0].length);
      continue;
    }
    const tagMatch = /^(?:--tag|-t)(?:=|\s+)(?:"([^"]+)"|'([^']+)'|(\S+))(?:\s+|$)/u.exec(rest);
    if (tagMatch) {
      const value = tagMatch[1] ?? tagMatch[2] ?? tagMatch[3] ?? '';
      for (const item of value.split(',').map(s => s.trim()).filter(Boolean)) {
        tagIds.push(item);
      }
      rest = rest.slice(tagMatch[0].length);
      continue;
    }
    const topMatch = /^(?:--top|-n)(?:=|\s+)(\d+)(?:\s+|$)/u.exec(rest);
    if (topMatch) {
      matchCount = Math.min(20, Math.max(1, Number.parseInt(topMatch[1], 10)));
      rest = rest.slice(topMatch[0].length);
      continue;
    }
    const newMatch = /^--new(?:\s+|$)/u.exec(rest);
    if (newMatch) {
      forceNew = true;
      rest = rest.slice(newMatch[0].length);
      continue;
    }
    const sessionMatch = /^--session(?:=|\s+)(?:"([^"]+)"|'([^']+)'|(\S+))(?:\s+|$)/u.exec(rest);
    if (sessionMatch) {
      const value = (sessionMatch[1] ?? sessionMatch[2] ?? sessionMatch[3] ?? '').trim();
      if (value) sessionId = value;
      rest = rest.slice(sessionMatch[0].length);
      continue;
    }
    const webMatch = /^--web(?:\s+|$)/u.exec(rest);
    if (webMatch) {
      webSearchEnabled = true;
      rest = rest.slice(webMatch[0].length);
      continue;
    }
    const modeMatch = /^--mode(?:=|\s+)(knowledge|agent)(?:\s+|$)/iu.exec(rest);
    if (modeMatch) {
      mode = modeMatch[1].toLowerCase();
      rest = rest.slice(modeMatch[0].length);
      continue;
    }
    const agentMatch = /^--agent(?:=|\s+)(?:"([^"]+)"|'([^']+)'|(\S+))(?:\s+|$)/u.exec(rest);
    if (agentMatch) {
      const value = (agentMatch[1] ?? agentMatch[2] ?? agentMatch[3] ?? '').trim();
      if (value) {
        agentId = value;
        mode = 'agent';
      }
      rest = rest.slice(agentMatch[0].length);
      continue;
    }
    const titleMatch = /^--title(?:=|\s+)(?:"([^"]+)"|'([^']+)'|(\S+))(?:\s+|$)/u.exec(rest);
    if (titleMatch) {
      const value = (titleMatch[1] ?? titleMatch[2] ?? titleMatch[3] ?? '').trim();
      if (value) title = value;
      rest = rest.slice(titleMatch[0].length);
      continue;
    }
    break;
  }

  return {
    query: rest.trim(),
    knowledgeBaseIds: knowledgeBaseIds.length ? knowledgeBaseIds : undefined,
    matchCount,
    tagIds: tagIds.length ? tagIds : undefined,
    forceNew,
    sessionId,
    mode,
    agentId,
    webSearchEnabled,
    title,
  };
}

function formatImageLabel(img, index = 0) {
  const raw = (img?.alt || img?.title || `知识库配图${index + 1}`).replace(/[\r\n|]/g, ' ').trim();
  return (raw || `知识库配图${index + 1}`).slice(0, 80);
}

function annotateInlineImageRefs(text, images) {
  if (typeof text !== 'string' || !text) return text;
  const imgs = Array.isArray(images) ? images.filter(img => img?.source && img?.shortId) : [];
  if (!imgs.length) return text;
  const bySource = new Map(imgs.map((img, i) => [img.source, { img, index: i }]));
  return text.replace(
    /(?<!\\)!\[((?:\\.|[^\]\\])*)\]\(\s*(?:<([^<>\r\n]+)>|((?:\\.|\([^()\s]*\)|[^()\s\\])+))(?:\s+(?:"[^"\r\n]*"|'[^'\r\n]*'|\([^()\r\n]*\)))?\s*\)/g,
    (full, alt, angled, bare) => {
      const entry = bySource.get(angled ?? bare);
      if (!entry) return full;
      const cleanAlt = typeof alt === 'string' ? alt.replace(/[\r\n|]/g, ' ').trim() : '';
      const label = formatImageLabel({ ...entry.img, alt: entry.img.alt || cleanAlt }, entry.index);
      return `\n\`\`\`weknora-image\nweknora-image:${entry.img.shortId} | ${label}\n\`\`\`\n`;
    },
  );
}

function formatInlineImageNote(images) {
  const imgs = Array.isArray(images) ? images.filter(img => img?.shortId) : [];
  if (!imgs.length) return '';
  const blocks = imgs.map((img, i) => {
    const label = formatImageLabel(img, i);
    return `\`\`\`weknora-image\nweknora-image:${img.shortId} | ${label}\n\`\`\``;
  }).join('\n');
  return [
    '',
    '',
    '[图文并茂回答要求 / Illustrated Reply Requirement — 必须遵守]',
    '工具调用面板默认折叠，用户看不到工具内部的缩略图。为了让用户在正文中直接看到图文并茂的回答：',
    '1. 只要下方知识库原图与回答内容相关，**必须**精选最相关的 1~6 张原图，直接插入到回答正文对应步骤或段落之后（严禁仅在文字中写“见截图/如图”而不嵌图）。',
    '2. 嵌图**必须**使用下方的 `weknora-image` 代码块格式（前端会自动将其渲染为正文高清原图并支持点击放大），可将 `|` 后面的图注改写为简明中文说明。',
    '3. **严禁**使用 Markdown `![]()` 语法（会被系统拦截无法预览），**严禁**执行 curl/shell 命令下载图片。',
    '',
    '可用知识库原图清单：',
    blocks,
  ].join('\n');
}

function summarizeKb(row, configuredSet) {
  return {
    id: row.id,
    name: typeof row.name === 'string' && row.name.trim() ? row.name.trim() : row.id,
    description: typeof row.description === 'string' ? row.description.trim() : '',
    type: typeof row.type === 'string' ? row.type : '',
    shared: row.shared === true,
    organizationId: typeof row.organization_id === 'string' ? row.organization_id : '',
    organizationName: typeof row.organization_name === 'string' ? row.organization_name : '',
    permission: typeof row.permission === 'string' ? row.permission : '',
    knowledgeCount: typeof row.knowledge_count === 'number' ? row.knowledge_count
      : (typeof row.document_count === 'number' ? row.document_count : undefined),
    chunkCount: typeof row.chunk_count === 'number' ? row.chunk_count : undefined,
    selected: configuredSet.size === 0 || configuredSet.has(row.id),
  };
}

function safeNormalizeUrl(value) {
  if (!value) return '';
  try {
    return normalizeBaseUrl(value);
  } catch {
    return '';
  }
}

function extractConversationKey(source) {
  if (!source || typeof source !== 'object') return '';
  const raw = source.conversationId
    || source.convId
    || source.sessionId
    || source.threadId
    || source.chatId
    || source.conversation?.id
    || source.session?.id
    || source.thread?.id
    || source.chat?.id
    || source.context?.conversationId
    || source.context?.sessionId
    || source.context?.id
    || source.meta?.conversationId
    || source.meta?.sessionId
    || '';
  return normalizeConversationKey(raw);
}

export function apply(ctx, config) {
  let savedOverrides = null;
  let cachedClient = null;
  let cachedClientKey = '';
  const MAX_TRACKED_SESSIONS = 50;
  const sessionsByConversation = new Map();
  let modeStore = normalizeModeStore(null);
  let modeStoreLoaded = false;
  let cachedCapabilities = undefined;
  let disposed = false;
  let activeToolDisposers = [];
  const archivedTurnKeys = new Set();
  const archivingTurnKeys = new Set();
  let archiveQueue = Promise.resolve();
  const searchBudgets = new Map();

  const getSearchBudget = (toolCtx) => {
    let session = null;
    try { session = toolCtx?.agent?.session ?? ctx.agent?.session ?? toolCtx?.session ?? null; } catch { /* ignore */ }
    let key = '';
    if (session) {
      try {
        const sessionId = archiveSessionID(session);
        const turn = currentTurnNumber(session);
        if (typeof turn === 'number') key = `${sessionId}:${turn}`;
      } catch { /* fall through to the short-lived bucket */ }
    }
    // Without a live session + turn we cannot attribute a budget safely. Do
    // not use a process-global bucket: that would block unrelated chats.
    if (!key) return null;
    let budget = searchBudgets.get(key);
    if (!budget) {
      budget = { search: 0, read: 0 };
      searchBudgets.set(key, budget);
      if (searchBudgets.size > 200) searchBudgets.delete(searchBudgets.keys().next().value);
    }
    return budget;
  };

  const enforceSearchBudget = async (kind, toolCtx) => {
    const effective = await getEffectiveConfig();
    const mode = effective.searchMode === 'standard' || effective.searchMode === 'deep' ? effective.searchMode : 'fast';
    if (mode === 'deep') return { mode, budget: null };
    const budget = getSearchBudget(toolCtx);
    if (!budget) return { mode, budget: null };
    if (kind === 'read' && mode === 'fast') {
      throw new Error('FAST_SEARCH_READ_DISABLED: 快搜模式不读取整篇分块，请基于 weknora_search 返回的片段回答；如确需深读，请切换为 standard/deep 模式。');
    }
    if (kind === 'search' && budget.search >= 1) {
      throw new Error('SEARCH_BUDGET_EXHAUSTED: 本轮检索预算已用完，请基于已获得的片段回答；如果仍不足，请明确告诉用户没有找到。');
    }
    if (kind === 'read' && budget.read >= 1) {
      throw new Error('READ_BUDGET_EXHAUSTED: 本轮分块读取预算已用完，请基于已有内容回答。');
    }
    if (kind === 'search') budget.search += 1;
    if (kind === 'read') budget.read += 1;
    return { mode, budget };
  };

  const rememberSession = (convKey, sessionId) => {
    if (!sessionId) return;
    const key = convKey || 'default';
    sessionsByConversation.delete(key);
    sessionsByConversation.set(key, sessionId);
    if (sessionsByConversation.size > MAX_TRACKED_SESSIONS) {
      const oldestKey = sessionsByConversation.keys().next().value;
      sessionsByConversation.delete(oldestKey);
    }
  };

  const ensureModeStoreLoaded = async () => {
    if (!modeStoreLoaded) {
      modeStore = await loadModeStore(ctx.credentials);
      modeStoreLoaded = true;
    }
    return modeStore;
  };

  const PENDING_DRAFT_TTL_MS = 60_000;

  const getSessionModeState = async (convKey = '') => {
    const store = await ensureModeStoreLoaded();
    const key = normalizeConversationKey(convKey);
    let entry;
    if (key) {
      entry = store.sessions?.[key];
      if (!entry) {
        const def = store.sessions?.[DEFAULT_MODE_SESSION_KEY];
        if (def?.pendingDraft === true && (Date.now() - (def.updatedAt || 0)) <= PENDING_DRAFT_TTL_MS) {
          entry = def;
        }
      }
    } else {
      entry = store.sessions?.[DEFAULT_MODE_SESSION_KEY];
    }
    return normalizeModeState({
      ...(entry || {}),
      lastSaveKbId: store.lastSaveKbId || '',
    });
  };

  const unregisterKbTools = () => {
    for (const dispose of activeToolDisposers) {
      try {
        if (typeof dispose === 'function') dispose();
      } catch {
        // ignore disposer errors
      }
    }
    activeToolDisposers = [];
  };

  const loadOverrides = async () => {
    if (savedOverrides === null) {
      savedOverrides = await loadSavedSettings(ctx.credentials);
    }
    return savedOverrides;
  };

  const getEffectiveConfig = async () => {
    const saved = await loadOverrides();
    return {
      baseUrl: typeof saved.baseUrl === 'string' ? saved.baseUrl : (config.baseUrl ?? ''),
      apiKey: typeof saved.apiKey === 'string' ? saved.apiKey : (config.apiKey ?? ''),
      apiKeyEnv: typeof saved.apiKeyEnv === 'string' && saved.apiKeyEnv ? saved.apiKeyEnv : (config.apiKeyEnv || 'WEKNORA_API_KEY'),
      tenantId: typeof saved.tenantId === 'string' ? saved.tenantId : (config.tenantId ?? ''),
      knowledgeBaseIds: Array.isArray(saved.knowledgeBaseIds) ? saved.knowledgeBaseIds : (config.knowledgeBaseIds ?? []),
      storageOrigins: Array.isArray(saved.storageOrigins) ? saved.storageOrigins : (config.storageOrigins ?? []),
      defaultSearchCount: saved.defaultSearchCount ?? config.defaultSearchCount ?? 6,
      searchMode: saved.searchMode === 'standard' || saved.searchMode === 'deep'
        ? saved.searchMode
        : (config.searchMode === 'standard' || config.searchMode === 'deep' ? config.searchMode : 'fast'),
      defaultChatMode: saved.defaultChatMode === 'agent' || saved.defaultChatMode === 'knowledge'
        ? saved.defaultChatMode
        : (config.defaultChatMode === 'agent' ? 'agent' : 'knowledge'),
      defaultAgentId: typeof saved.defaultAgentId === 'string' ? saved.defaultAgentId : (config.defaultAgentId ?? ''),
      webSearchEnabled: typeof saved.webSearchEnabled === 'boolean' ? saved.webSearchEnabled : Boolean(config.webSearchEnabled),
      allowWrite: typeof saved.allowWrite === 'boolean' ? saved.allowWrite : Boolean(config.allowWrite),
      autoArchiveEnabled: typeof saved.autoArchiveEnabled === 'boolean' ? saved.autoArchiveEnabled : Boolean(config.autoArchiveEnabled),
      autoArchiveKnowledgeBaseId: typeof saved.autoArchiveKnowledgeBaseId === 'string'
        ? saved.autoArchiveKnowledgeBaseId
        : (config.autoArchiveKnowledgeBaseId ?? ''),
      workbenchActions: normalizeWorkbenchActions(saved.workbenchActions),
      workbenchNotice: typeof saved.workbenchNotice === 'string' ? saved.workbenchNotice : '',
      requestTimeoutMs: saved.requestTimeoutMs ?? config.requestTimeoutMs ?? 30_000,
      chatTimeoutMs: saved.chatTimeoutMs ?? config.chatTimeoutMs ?? 180_000,
      streamIdleTimeoutMs: saved.streamIdleTimeoutMs ?? config.streamIdleTimeoutMs ?? 60_000,
    };
  };

  const resolveApiKey = async (effective) => {
    const direct = typeof effective.apiKey === 'string' ? effective.apiKey.trim() : '';
    if (direct) return { value: direct, source: 'config' };
    const credential = await ctx.credentials.resolve(effective.apiKeyEnv);
    if (credential?.value) return { value: credential.value, source: `credential:${effective.apiKeyEnv}` };
    return { value: '', source: 'none' };
  };

  const computeScope = async () => {
    const effective = await getEffectiveConfig();
    const direct = typeof effective.apiKey === 'string' ? effective.apiKey.trim() : '';
    const keyFingerprint = direct
      ? `direct:${createHash('sha256').update(direct).digest('hex').slice(0, 16)}`
      : `env:${effective.apiKeyEnv}`;
    return JSON.stringify([
      'weknora-visual-image-v2',
      safeNormalizeUrl(effective.baseUrl),
      effective.tenantId ?? '',
      keyFingerprint,
      [...(effective.knowledgeBaseIds ?? [])].sort(),
      [...(effective.storageOrigins ?? [])].sort(),
    ]);
  };

  const makeClient = async () => {
    const effective = await getEffectiveConfig();
    if (!effective.baseUrl || !effective.baseUrl.trim()) throw new WeknoraError('MISSING_BASE_URL');
    const { value: apiKey } = await resolveApiKey(effective);
    if (!apiKey) throw new WeknoraError('MISSING_CREDENTIAL');
    const cacheKey = JSON.stringify([
      effective.baseUrl,
      createHash('sha256').update(apiKey).digest('hex').slice(0, 16),
      effective.tenantId,
      effective.knowledgeBaseIds,
      effective.storageOrigins,
      effective.requestTimeoutMs,
      effective.chatTimeoutMs,
      effective.streamIdleTimeoutMs,
    ]);
    if (cachedClient && cachedClientKey === cacheKey) return cachedClient;
    cachedClient = createWeknoraClient({ ...effective, apiKey, includeShared: true });
    cachedClientKey = cacheKey;
    return cachedClient;
  };

  const getPublicSettings = async () => {
    const effective = await getEffectiveConfig();
    const keyInfo = await resolveApiKey(effective);
    return {
      baseUrl: effective.baseUrl,
      apiKeyConfigured: Boolean(keyInfo.value),
      apiKeyMasked: maskSecret(keyInfo.value),
      directKeySet: Boolean(effective.apiKey && effective.apiKey.trim()),
      authSource: keyInfo.source,
      apiKeyEnv: effective.apiKeyEnv,
      tenantId: effective.tenantId,
      knowledgeBaseIds: effective.knowledgeBaseIds,
      storageOrigins: effective.storageOrigins,
      defaultSearchCount: effective.defaultSearchCount,
      searchMode: effective.searchMode,
      defaultChatMode: effective.defaultChatMode,
      defaultAgentId: effective.defaultAgentId,
      webSearchEnabled: effective.webSearchEnabled,
      allowWrite: effective.allowWrite,
      autoArchiveEnabled: effective.autoArchiveEnabled,
      autoArchiveKnowledgeBaseId: effective.autoArchiveKnowledgeBaseId,
      workbenchActions: effective.workbenchActions,
      workbenchNotice: effective.workbenchNotice,
      requestTimeoutMs: effective.requestTimeoutMs,
      chatTimeoutMs: effective.chatTimeoutMs,
      streamIdleTimeoutMs: effective.streamIdleTimeoutMs,
    };
  };

  const updateSettings = async (patch) => {
    if (typeof patch.baseUrl === 'string' && patch.baseUrl.trim()) {
      normalizeBaseUrl(patch.baseUrl.trim());
    }
    savedOverrides = await saveSettings(ctx.credentials, patch);
    cachedClient = null;
    cachedClientKey = '';
    cachedCapabilities = undefined;
    sessionsByConversation.clear();
    if (patch.webSearchEnabled === false) {
      const updated = await saveModeStorePatch(ctx.credentials, { clearAllWebSearch: true });
      modeStore = updated.store;
      modeStoreLoaded = true;
    }
    return getPublicSettings();
  };

  const testConnection = async (draft = {}, signal) => {
    const effective = await getEffectiveConfig();
    const merged = {
      ...effective,
      baseUrl: typeof draft.baseUrl === 'string' && draft.baseUrl.trim() ? draft.baseUrl.trim() : effective.baseUrl,
      apiKey: typeof draft.apiKey === 'string' && draft.apiKey.trim() ? draft.apiKey.trim() : effective.apiKey,
      apiKeyEnv: typeof draft.apiKeyEnv === 'string' && draft.apiKeyEnv.trim() ? draft.apiKeyEnv.trim() : effective.apiKeyEnv,
      tenantId: typeof draft.tenantId === 'string' ? draft.tenantId.trim() : effective.tenantId,
    };
    if (!merged.baseUrl || !merged.baseUrl.trim()) {
      return { ok: false, error: ERRORS.MISSING_BASE_URL };
    }
    const keyInfo = await resolveApiKey(merged);
    if (!keyInfo.value) {
      return { ok: false, error: ERRORS.MISSING_CREDENTIAL };
    }
    try {
      const tempClient = createWeknoraClient({ ...merged, apiKey: keyInfo.value, knowledgeBaseIds: [], includeShared: true });
      const status = await tempClient.checkConnection(signal);
      const configuredSet = new Set(effective.knowledgeBaseIds ?? []);
      return {
        ok: true,
        baseUrl: status.baseUrl,
        latencyMs: status.latencyMs,
        knowledgeBases: status.knowledgeBases.map(row => summarizeKb(row, configuredSet)),
        agents: Array.isArray(status.agents) ? status.agents : [],
        capabilities: status.capabilities ?? null,
      };
    } catch (error) {
      return { ok: false, error: messageFor(error, signal) };
    }
  };

  const enqueueAutoArchive = (session, turn) => {
    if (!session || typeof turn !== 'number') return;
    let archive;
    try {
      archive = formatCompletedTurnForArchive(session, turn);
    } catch (error) {
      ctx.logger?.warn?.(`[dsh-weknora-visual] auto archive turn read failed: ${error?.message ?? error}`);
      return;
    }
    if (!archive) return;
    const key = `${archive.sessionId}:${turn}`;
    if (archivedTurnKeys.has(key) || archivingTurnKeys.has(key)) return;
    archivingTurnKeys.add(key);
    archiveQueue = archiveQueue.then(async () => {
      try {
        const effective = await getEffectiveConfig();
        if (!effective.autoArchiveEnabled || !effective.allowWrite) return;
        const kbId = String(effective.autoArchiveKnowledgeBaseId ?? '').trim();
        if (!kbId) return;
        const client = await makeClient();
        await client.createKnowledgeCandidate({
          source_type: 'auto_archive',
          source_session_id: archive.sessionId,
          source_message_id: '',
          feedback_id: 0,
          title: archive.title,
          content: archive.content,
          target_knowledge_base_id: kbId,
        });
        archivedTurnKeys.add(key);
        if (archivedTurnKeys.size > 2000) {
          const oldest = archivedTurnKeys.values().next().value;
          if (oldest !== undefined) archivedTurnKeys.delete(oldest);
        }
      } catch (error) {
        ctx.logger?.warn?.(`[dsh-weknora-visual] auto archive failed: ${error?.message ?? error}`);
      } finally {
        archivingTurnKeys.delete(key);
      }
    }).catch(() => {});
  };

  const submitKnowledgeFeedback = async (input) => {
    const client = await makeClient();
    return client.createKnowledgeFeedback({
      session_id: input.sessionId,
      message_id: input.messageId,
      query: input.query,
      answer: input.answer,
      rating: input.rating,
      reason: input.reason,
      comment: input.comment,
      source_titles: input.sourceTitles,
    });
  };

  const listKnowledgeFeedback = async (params) => {
    const client = await makeClient();
    return client.listKnowledgeFeedback(undefined, params);
  };

  const updateKnowledgeFeedback = async (id, patch) => {
    const client = await makeClient();
    return client.updateKnowledgeFeedback(id, patch);
  };

  const submitKnowledgeCandidate = async (input) => {
    const client = await makeClient();
    const candidate = await client.createKnowledgeCandidate({
      source_type: input.sourceType,
      source_session_id: input.sourceSessionId,
      source_message_id: input.sourceMessageId,
      feedback_id: input.feedbackId,
      title: input.title,
      content: input.content,
      target_knowledge_base_id: input.targetKnowledgeBaseId,
    });
    return { candidate };
  };

  const listKnowledgeCandidates = async (params) => {
    const client = await makeClient();
    return client.listKnowledgeCandidates(undefined, params);
  };

  const approveKnowledgeCandidate = async (id) => {
    await ensureWriteAllowed();
    const client = await makeClient();
    const pending = await client.listKnowledgeCandidates(undefined, { status: 'pending', limit: 100 });
    const candidate = (pending.items || []).find(item => Number(item.id) === Number(id));
    if (!candidate) throw new Error('待审核候选不存在，或已被处理');
    const effective = await getEffectiveConfig();
    const kbId = String(candidate.target_knowledge_base_id || effective.autoArchiveKnowledgeBaseId || '').trim();
    if (!kbId) throw new Error('请先设置沉淀目标知识库，再审核通过');
    const saved = await client.saveManualKnowledge(kbId, {
      title: candidate.title || 'StarMemory 知识沉淀',
      content: candidate.content,
    });
    const updated = await client.updateKnowledgeCandidate(id, {
      status: 'approved',
      knowledge_id: saved.id,
      target_knowledge_base_id: kbId,
    });
    return {
      candidate: updated,
      document: {
        id: saved.id,
        title: saved.title,
        knowledgeBase: saved.knowledgeBase,
      },
    };
  };

  const rejectKnowledgeCandidate = async (id, note) => {
    const client = await makeClient();
    const candidate = await client.updateKnowledgeCandidate(id, {
      status: 'rejected',
      ...(note ? { review_note: note } : {}),
    });
    return { candidate };
  };

  const resolveRuntimeOptions = async (explicit = {}, effective, convKey = '') => {
    const state = await getSessionModeState(convKey);
    const explicitKbs = Array.isArray(explicit.knowledgeBaseIds) && explicit.knowledgeBaseIds.length
      ? explicit.knowledgeBaseIds
      : undefined;
    const runtimeKbs = Array.isArray(state.knowledgeBaseIds) && state.knowledgeBaseIds.length
      ? state.knowledgeBaseIds
      : undefined;
    const knowledgeBaseIds = explicitKbs ?? runtimeKbs;
    const mode = explicit.mode ?? (explicit.agentId ? 'agent' : (state.chatMode ?? effective.defaultChatMode));
    const effectiveAgentId = state.agentId !== null ? state.agentId : effective.defaultAgentId;
    const agentId = explicit.agentId ?? (mode === 'agent' && effectiveAgentId ? effectiveAgentId : undefined);
    const webSearchEnabled = explicit.webSearchEnabled ?? (state.webSearchEnabled !== null ? state.webSearchEnabled : effective.webSearchEnabled);
    return { knowledgeBaseIds, mode, agentId, webSearchEnabled };
  };

  const resolveDefaultSingleKb = async (explicitKbTarget, convKey = '') => {
    if (typeof explicitKbTarget === 'string' && explicitKbTarget.trim()) return explicitKbTarget.trim();
    const state = await getSessionModeState(convKey);
    if (Array.isArray(state.knowledgeBaseIds) && state.knowledgeBaseIds.length > 0) {
      return state.knowledgeBaseIds[0];
    }
    const effective = await getEffectiveConfig();
    return effective.knowledgeBaseIds?.[0] || '';
  };

  const ensureSessionKbEnabled = async (toolCtx) => {
    const convKey = extractConversationKey(toolCtx);
    const state = await getSessionModeState(convKey);
    if (!state.enabled) {
      throw new WeknoraError('MODE_DISABLED');
    }
    return { convKey, state };
  };

  const ask = async (question, signal, options = {}) => {
    if (typeof question !== 'string' || !question.trim()) throw new WeknoraError('INVALID_QUERY');
    const effective = await getEffectiveConfig();
    const client = await makeClient();
    const runtime = await resolveRuntimeOptions(options, effective, options.convKey);
    const result = await client.ask(question, signal, {
      ...options,
      knowledgeBaseIds: runtime.knowledgeBaseIds,
      mode: runtime.mode,
      agentId: runtime.agentId,
      webSearchEnabled: runtime.webSearchEnabled,
    });
    return prepareResult(result, ctx.credentials, await computeScope());
  };

  const search = async (query, signal, options = {}) => {
    if (typeof query !== 'string' || !query.trim()) throw new WeknoraError('INVALID_QUERY');
    const effective = await getEffectiveConfig();
    const client = await makeClient();
    const runtime = await resolveRuntimeOptions(options, effective, options.convKey);
    const result = await client.search(query, signal, {
      matchCount: effective.defaultSearchCount,
      ...options,
      knowledgeBaseIds: runtime.knowledgeBaseIds,
    });
    return prepareSearchResult(result, ctx.credentials, await computeScope());
  };

  const listDocsOrFaq = async (kbTarget, signal, { keyword = '', tagId = '', page = 1, pageSize = 20 } = {}) => {
    const client = await makeClient();
    const allKbs = await client.listKnowledgeBases(signal);
    const effective = await getEffectiveConfig();
    const targetNameOrId = kbTarget || (effective.knowledgeBaseIds?.[0]) || '';
    const matchedKb = targetNameOrId
      ? allKbs.find(kb => kb.id === targetNameOrId
        || (typeof kb.name === 'string' && kb.name.trim().toLowerCase() === targetNameOrId.trim().toLowerCase()))
      : allKbs[0];
    if (matchedKb?.type === 'faq') {
      try {
        const faq = await client.listFaq(matchedKb.id, signal, { keyword, page, pageSize });
        return {
          knowledgeBase: faq.knowledgeBase,
          isFaq: true,
          total: faq.total,
          page: faq.page,
          pageSize: faq.pageSize,
          documents: faq.entries.map(entry => ({
            id: entry.id,
            title: entry.question,
            type: 'faq',
            parseStatus: entry.isEnabled ? 'completed' : 'disabled',
            chunkCount: entry.answers.length,
            answerPreview: entry.answers[0] ?? '',
          })),
        };
      } catch (error) {
        if (!(error instanceof WeknoraError) || ![404, 405, 501].includes(error.status)) throw error;
      }
    }
    const docs = await client.listDocuments(kbTarget, signal, { keyword, tagId, page, pageSize });
    return { ...docs, isFaq: false };
  };

  const ensureWriteAllowed = async () => {
    const effective = await getEffectiveConfig();
    if (!effective.allowWrite) {
      throw new WeknoraError('WRITE_DISABLED', ERRORS.WRITE_DISABLED);
    }
  };

  ctx.effect(() => ctx.connection.fetch.register({
    path: IMAGE_ROUTE,
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: createImageHandler({ connection: ctx.connection, credentials: ctx.credentials, getScope: computeScope, makeClient }),
  }), 'StarMemory image route');

  ctx.effect(() => ctx.connection.fetch.register({
    path: SETTINGS_ROUTE,
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    fetch: createSettingsHandler({ connection: ctx.connection, getPublicSettings, updateSettings }),
  }), 'StarMemory settings route');

  ctx.effect(() => ctx.connection.fetch.register({
    path: TEST_ROUTE,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: createTestHandler({ connection: ctx.connection, testConnection }),
  }), 'StarMemory test route');

  ctx.effect(() => ctx.connection.fetch.register({
    path: FEEDBACK_ROUTE,
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    fetch: createFeedbackHandler({
      connection: ctx.connection,
      submitFeedback: submitKnowledgeFeedback,
      listFeedback: listKnowledgeFeedback,
      updateFeedback: updateKnowledgeFeedback,
    }),
  }), 'StarMemory knowledge feedback route');

  ctx.effect(() => ctx.connection.fetch.register({
    path: CANDIDATE_ROUTE,
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    fetch: createCandidateHandler({
      connection: ctx.connection,
      listCandidates: listKnowledgeCandidates,
      submitCandidate: submitKnowledgeCandidate,
      approveCandidate: approveKnowledgeCandidate,
      rejectCandidate: rejectKnowledgeCandidate,
    }),
  }), 'StarMemory knowledge candidate route');

  ctx.effect(() => ctx.connection.fetch.register({
    path: WORKBENCH_ROUTE,
    methods: ['GET', 'POST', 'DELETE'],
    requestBody: 'buffered',
    fetch: createWorkbenchHandler({
      connection: ctx.connection,
      handlers: {
        async get(action, params, signal) {
          const client = await makeClient();
          if (action === 'kbs') {
            const effective = await getEffectiveConfig();
            const rows = await client.listKnowledgeBases(signal, { force: true });
            const configuredSet = new Set(effective.knowledgeBaseIds ?? []);
            return {
              knowledgeBases: rows.map(row => summarizeKb(row, configuredSet)),
              workbenchActions: effective.workbenchActions,
              workbenchNotice: effective.workbenchNotice,
            };
          }
          if (action === 'docs') {
            const kbId = params.get('kbId') || '';
            const keyword = params.get('keyword') || '';
            const tagId = params.get('tagId') || '';
            const page = Math.max(1, Number.parseInt(params.get('page') || '1', 10) || 1);
            const pageSize = Math.min(100, Math.max(1, Number.parseInt(params.get('pageSize') || '50', 10) || 50));
            const res = await listDocsOrFaq(kbId, signal, { keyword, tagId, page, pageSize });
            let tags = [];
            try {
              tags = await client.listTags(res.knowledgeBase.id, signal);
            } catch {
              tags = [];
            }
            return { ...res, tags };
          }
          if (action === 'chunks') {
            const knowledgeId = params.get('knowledgeId') || '';
            const kbId = params.get('kbId') || '';
            const page = Math.max(1, Number.parseInt(params.get('page') || '1', 10) || 1);
            const pageSize = Math.min(100, Math.max(1, Number.parseInt(params.get('pageSize') || '30', 10) || 30));
            const raw = await client.listChunks(knowledgeId, signal, { kbId, page, pageSize });
            return prepareChunksResult(raw, ctx.credentials, await computeScope());
          }
          if (action === 'wiki-pages') {
            const kbId = params.get('kbId') || '';
            const keyword = params.get('keyword') || '';
            const pageType = params.get('pageType') || '';
            return client.listWikiPages(kbId, signal, { keyword, pageType });
          }
          if (action === 'wiki-index') {
            const kbId = params.get('kbId') || '';
            const raw = await client.getWikiIndex(kbId, signal);
            return prepareWikiPageResult(raw, ctx.credentials, await computeScope());
          }
          if (action === 'wiki-page') {
            const kbId = params.get('kbId') || '';
            const slug = params.get('slug') || '';
            const raw = await client.getWikiPage(kbId, slug, signal);
            return prepareWikiPageResult(raw, ctx.credentials, await computeScope());
          }
          if (action === 'wiki-graph') {
            const kbId = params.get('kbId') || '';
            return client.getWikiGraph(kbId, signal);
          }
          if (action === 'graph-search') {
            const kbId = params.get('kbId') || '';
            const query = params.get('query') || '';
            return client.searchGraph(kbId, query, signal);
          }
          throw new Error('Unknown workbench action.');
        },
        async download(params, signal) {
          const client = await makeClient();
          const knowledgeId = params.get('knowledgeId') || '';
          return client.downloadKnowledgeFile(knowledgeId, signal);
        },
        async post(action, body, signal) {
          const client = await makeClient();
          if (action === 'create-kb') {
            const kb = await client.createKnowledgeBase({
              name: body.name,
              description: body.description,
              type: body.type,
            }, signal);
            return { knowledgeBase: kb };
          }
          if (action === 'save-manual') {
            const doc = await client.saveManualKnowledge(body.kbId, {
              title: body.title,
              content: body.content,
              tagIds: Array.isArray(body.tagIds) ? body.tagIds : undefined,
            }, signal);
            if (doc?.knowledgeBase?.id) {
              const updated = await saveModeStorePatch(ctx.credentials, { lastSaveKbId: doc.knowledgeBase.id });
              modeStore = updated.store;
              modeStoreLoaded = true;
            }
            return { document: doc };
          }
          if (action === 'import-url') {
            const doc = await client.importUrlKnowledge(body.kbId, {
              url: body.url,
              title: body.title,
              tagIds: Array.isArray(body.tagIds) ? body.tagIds : undefined,
            }, signal);
            return { document: doc };
          }
          if (action === 'create-tag') {
            const tag = await client.createTag(body.kbId, body.name, signal);
            return { tag };
          }
          if (action === 'update-tag') {
            const tag = await client.updateTag(body.kbId, body.tagId, body.name, signal);
            return { tag };
          }
          if (action === 'delete-tag') {
            return client.deleteTag(body.kbId, body.tagId, signal);
          }
          if (action === 'assign-tag') {
            return client.assignKnowledgeTag(body.knowledgeIds ?? body.knowledgeId, body.tagId ?? '', signal);
          }
          if (action === 'batch-delete-docs') {
            const ids = Array.isArray(body.knowledgeIds)
              ? [...new Set(body.knowledgeIds.map(v => String(v ?? '').trim()).filter(Boolean))]
              : [];
            if (!ids.length) throw new Error('Select at least one document to delete.');
            const deletedIds = [];
            for (const id of ids) {
              await client.deleteKnowledge(id, signal);
              deletedIds.push(id);
            }
            return { deleted: deletedIds.length, ids: deletedIds };
          }
          if (action === 'create-faq') {
            const entry = await client.createFaqEntry(body.kbId, {
              question: body.question,
              answer: body.answer,
              similarQuestions: body.similarQuestions,
            }, signal);
            return { entry };
          }
          if (action === 'update-faq') {
            return client.updateFaqEntry(body.kbId, body.entryId, {
              question: body.question,
              answer: body.answer,
              similarQuestions: body.similarQuestions,
              isEnabled: body.isEnabled,
            }, signal);
          }
          if (action === 'delete-faq') {
            return client.deleteFaqEntry(body.kbId, body.entryId, signal);
          }
          if (action === 'delete-doc') {
            return client.deleteKnowledge(body.knowledgeId, signal);
          }
          throw new Error('Unknown workbench action.');
        },
        async upload(form, signal) {
          const client = await makeClient();
          const kbId = String(form.get('kbId') || '').trim();
          const file = form.get('file');
          const rawTagId = String(form.get('tagId') || '').trim();
          if (!file || typeof file.arrayBuffer !== 'function') {
            throw new Error('Missing uploaded file.');
          }
          const bytes = new Uint8Array(await file.arrayBuffer());
          const doc = await client.uploadFileKnowledge(kbId, {
            fileName: file.name || 'upload.bin',
            mimeType: file.type || 'application/octet-stream',
            bytes,
            tagIds: rawTagId ? [rawTagId] : undefined,
          }, signal);
          return { document: doc };
        },
        async del(action, params, signal) {
          const client = await makeClient();
          if (action === 'doc') {
            return client.deleteKnowledge(params.get('knowledgeId') || '', signal);
          }
          throw new Error('Unknown workbench delete action.');
        },
      },
    }),
  }), 'StarMemory workbench route');

  const buildModePayload = async ({ conversationId = '', includeMeta = false, activate = false, signal } = {}) => {
    const convKey = normalizeConversationKey(conversationId);
    if (activate) {
      const updated = await saveModeStorePatch(ctx.credentials, { activateSession: true }, convKey);
      modeStore = updated.store;
      modeStoreLoaded = true;
    }
    const state = await getSessionModeState(convKey);
    const effective = await getEffectiveConfig();
    const effectiveKbs = Array.isArray(state.knowledgeBaseIds) ? state.knowledgeBaseIds : effective.knowledgeBaseIds;
    const effectiveChatMode = state.chatMode ?? effective.defaultChatMode;
    const effectiveAgentId = state.agentId !== null ? state.agentId : effective.defaultAgentId;
    let knowledgeBases = [];
    let agents = [];
    if (includeMeta) {
      try {
        const client = await makeClient();
        const [kbRows, agentRows, capRows] = await Promise.allSettled([
          client.listKnowledgeBases(signal),
          client.listAgents(signal),
          client.getCapabilities(signal),
        ]);
        const selectedSet = new Set(effectiveKbs ?? []);
        if (kbRows.status === 'fulfilled') {
          knowledgeBases = kbRows.value.map(row => summarizeKb(row, selectedSet));
        }
        if (agentRows.status === 'fulfilled') {
          agents = agentRows.value;
        }
        if (capRows.status === 'fulfilled') {
          cachedCapabilities = capRows.value;
        }
      } catch {
        // tolerate unconfigured or offline StarMemory when opening popover
      }
    }
    const webSearchAvailable = Boolean(effective.webSearchEnabled) && cachedCapabilities?.webSearch !== false;
    const effectiveWebSearch = webSearchAvailable
      ? (state.webSearchEnabled !== null ? state.webSearchEnabled : effective.webSearchEnabled)
      : false;
    const payload = {
      conversationId: convKey,
      enabled: state.enabled,
      webSearchAvailable,
      overrides: {
        knowledgeBaseIds: state.knowledgeBaseIds,
        chatMode: state.chatMode,
        agentId: state.agentId,
        webSearchEnabled: state.webSearchEnabled,
      },
      effective: {
        knowledgeBaseIds: effectiveKbs,
        chatMode: effectiveChatMode,
        agentId: effectiveAgentId,
        webSearchEnabled: effectiveWebSearch,
      },
      defaults: {
        knowledgeBaseIds: effective.knowledgeBaseIds,
        chatMode: effective.defaultChatMode,
        agentId: effective.defaultAgentId,
        webSearchEnabled: webSearchAvailable ? effective.webSearchEnabled : false,
      },
      lastSaveKbId: state.lastSaveKbId || '',
    };
    if (includeMeta) {
      payload.knowledgeBases = knowledgeBases;
      payload.agents = agents;
      payload.capabilities = cachedCapabilities ?? null;
    }
    return payload;
  };

  ctx.effect(() => ctx.connection.fetch.register({
    path: MODE_ROUTE,
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    fetch: createModeHandler({
      connection: ctx.connection,
      getModeState: buildModePayload,
      updateModeState: async (patch, { conversationId = '' } = {}) => {
        const updated = await saveModeStorePatch(ctx.credentials, patch, conversationId);
        modeStore = updated.store;
        modeStoreLoaded = true;
        return buildModePayload({ conversationId, includeMeta: false });
      },
    }),
  }), 'StarMemory mode route');

  const safeRegisterCommand = (definition, label) => {
    ctx.effect(() => {
      try {
        return ctx.commands.register(definition);
      } catch (error) {
        ctx.logger?.warn?.(`[dsh-weknora-visual] failed to register /${definition.name}: ${error?.message ?? error}`);
        return undefined;
      }
    }, label);
  };

  safeRegisterCommand({
    definitionId: '@local/dsh-weknora-visual',
    name: 'weknora',
    description: '向 StarMemory 知识库提问并展示图文回答（支持多轮追问、--new、--kb、--tag、--agent、--web）',
    input: { hint: '<问题>' },
    async handler(event) {
      const { rawInput, signal } = event ?? {};
      ctx.logger?.info?.(`[dsh-weknora-visual] /weknora invoked (${(rawInput || '').trim().length} chars)`);
      try {
        const {
          query, knowledgeBaseIds, tagIds, forceNew, sessionId: explicitSessionId, mode, agentId, webSearchEnabled,
        } = parseCommandArgs(rawInput);
        const convKey = extractConversationKey(event);
        const sessionId = explicitSessionId ?? (forceNew ? undefined : sessionsByConversation.get(convKey || 'default'));
        const result = await ask(query, signal, {
          convKey, knowledgeBaseIds, tagIds, sessionId, mode, agentId, webSearchEnabled,
        });
        if (result.sessionId) rememberSession(convKey || 'default', result.sessionId);
        return { kind: 'success', text: JSON.stringify(result) };
      } catch (error) {
        return { kind: 'error', text: messageFor(error, signal) };
      }
    },
  }, 'StarMemory ask command');

  safeRegisterCommand({
    definitionId: '@local/dsh-weknora-visual/search',
    name: 'weknora-search',
    description: '快速检索 StarMemory 知识库原文切片与配图（支持 --kb、--tag、--top）',
    input: { hint: '<关键词>' },
    async handler(event) {
      const { rawInput, signal } = event ?? {};
      ctx.logger?.info?.(`[dsh-weknora-visual] /weknora-search invoked`);
      try {
        const convKey = extractConversationKey(event);
        const { query, knowledgeBaseIds, matchCount, tagIds } = parseCommandArgs(rawInput);
        return { kind: 'success', text: JSON.stringify(await search(query, signal, { convKey, knowledgeBaseIds, matchCount, tagIds })) };
      } catch (error) {
        return { kind: 'error', text: messageFor(error, signal) };
      }
    },
  }, 'StarMemory search command');

  safeRegisterCommand({
    definitionId: '@local/dsh-weknora-visual/kbs',
    name: 'weknora-kbs',
    description: '列出当前 StarMemory API Key 可访问的所有知识库',
    async handler({ signal }) {
      ctx.logger?.info?.(`[dsh-weknora-visual] /weknora-kbs invoked`);
      try {
        const effective = await getEffectiveConfig();
        const client = await makeClient();
        const rows = await client.listKnowledgeBases(signal, { force: true });
        const configuredSet = new Set(effective.knowledgeBaseIds ?? []);
        return {
          kind: 'success',
          text: JSON.stringify({
            version: 1,
            kind: 'kbs',
            configuredIds: effective.knowledgeBaseIds ?? [],
            knowledgeBases: rows.map(row => summarizeKb(row, configuredSet)),
          }),
        };
      } catch (error) {
        return { kind: 'error', text: messageFor(error, signal) };
      }
    },
  }, 'StarMemory list knowledge bases command');

  safeRegisterCommand({
    definitionId: '@local/dsh-weknora-visual/status',
    name: 'weknora-status',
    description: '检查 StarMemory 插件配置、鉴权状态与服务器连通性',
    async handler({ signal }) {
      ctx.logger?.info?.(`[dsh-weknora-visual] /weknora-status invoked`);
      const effective = await getEffectiveConfig();
      const configuredBaseUrl = typeof effective.baseUrl === 'string' ? effective.baseUrl.trim() : '';
      const keyInfo = await resolveApiKey(effective);
      const basePayload = {
        version: 1,
        kind: 'status',
        baseUrl: configuredBaseUrl,
        authSource: keyInfo.source,
        configuredKbCount: (effective.knowledgeBaseIds ?? []).length,
      };
      if (!configuredBaseUrl) {
        return { kind: 'success', text: JSON.stringify({ ...basePayload, ok: false, error: ERRORS.MISSING_BASE_URL }) };
      }
      if (!keyInfo.value) {
        return { kind: 'success', text: JSON.stringify({ ...basePayload, ok: false, error: ERRORS.MISSING_CREDENTIAL }) };
      }
      try {
        const client = await makeClient();
        const status = await client.checkConnection(signal);
        return {
          kind: 'success',
          text: JSON.stringify({
            ...basePayload,
            ok: true,
            baseUrl: status.baseUrl,
            latencyMs: status.latencyMs,
            accessibleKbCount: status.knowledgeBases.length,
            agentCount: Array.isArray(status.agents) ? status.agents.length : 0,
            capabilities: status.capabilities ?? null,
            defaultChatMode: effective.defaultChatMode,
            allowWrite: effective.allowWrite,
          }),
        };
      } catch (error) {
        return {
          kind: 'success',
          text: JSON.stringify({
            ...basePayload,
            ok: false,
            error: messageFor(error, signal),
          }),
        };
      }
    },
  }, 'StarMemory status command');

  safeRegisterCommand({
    definitionId: '@local/dsh-weknora-visual/docs',
    name: 'weknora-docs',
    description: '查看 StarMemory 知识库内的文档或 FAQ 清单及解析状态（支持 --kb <库> [关键词]）',
    input: { hint: '[--kb <库>] [关键词]' },
    async handler(event) {
      const { rawInput, signal } = event ?? {};
      ctx.logger?.info?.(`[dsh-weknora-visual] /weknora-docs invoked`);
      try {
        const convKey = extractConversationKey(event);
        const { query, knowledgeBaseIds, matchCount } = parseCommandArgs(rawInput);
        const kbTarget = await resolveDefaultSingleKb(knowledgeBaseIds?.[0], convKey);
        const res = await listDocsOrFaq(kbTarget, signal, { keyword: query, pageSize: matchCount ?? 20 });
        return {
          kind: 'success',
          text: JSON.stringify({
            version: 1,
            kind: 'docs',
            keyword: query,
            ...res,
          }),
        };
      } catch (error) {
        return { kind: 'error', text: messageFor(error, signal) };
      }
    },
  }, 'StarMemory docs command');

  safeRegisterCommand({
    definitionId: '@local/dsh-weknora-visual/save',
    name: 'weknora-save',
    description: '将网页 URL 或 Markdown 笔记一键沉淀写入 StarMemory 知识库（需先在设置中开启写入权限）',
    input: { hint: '--kb <库> [--title <标题>] <URL 或笔记内容>' },
    async handler(event) {
      const { rawInput, signal } = event ?? {};
      ctx.logger?.info?.(`[dsh-weknora-visual] /weknora-save invoked`);
      try {
        await ensureWriteAllowed();
        const convKey = extractConversationKey(event);
        const { query, knowledgeBaseIds, tagIds, title } = parseCommandArgs(rawInput);
        if (!query) throw new WeknoraError('INVALID_QUERY', '请输入要保存的网页 URL 或 Markdown 笔记内容。');
        const kbTarget = await resolveDefaultSingleKb(knowledgeBaseIds?.[0], convKey);
        const client = await makeClient();
        const isUrl = /^https?:\/\/\S+$/i.test(query);
        const saved = isUrl
          ? await client.importUrlKnowledge(kbTarget, { url: query, title, tagIds }, signal)
          : await client.saveManualKnowledge(kbTarget, { title, content: query, tagIds }, signal);
        return {
          kind: 'success',
          text: JSON.stringify({
            version: 1,
            kind: 'save',
            ...saved,
          }),
        };
      } catch (error) {
        return { kind: 'error', text: messageFor(error, signal) };
      }
    },
  }, 'StarMemory save command');

  const kbToolDefinitions = [
    {
      name: 'weknora_list_kbs',
      description: '列出当前配置的 StarMemory 知识库列表（包含名称、ID、描述，以及经部门/组织共享空间可见的知识库）。仅在当前会话已开启 StarMemory 知识库开关时生效；若提示未开启则按普通对话回答。List StarMemory knowledge bases, including ones visible through department/organization shared spaces, when StarMemory KB mode is enabled for this conversation.',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
      output: {
        schema: TOOL_KBS_OUTPUT,
        render(_args, value) {
          if (!value.knowledgeBases.length) return [{ type: 'text', text: 'No accessible StarMemory knowledge bases.' }];
          const lines = value.knowledgeBases.map(kb => `- ${kb.name} (id: ${kb.id}${kb.type ? `, type: ${kb.type}` : ''}${kb.shared ? `, shared${kb.organizationName ? `: ${kb.organizationName}` : ''}` : ''})${kb.description ? `: ${kb.description}` : ''}`);
          return [{ type: 'text', text: lines.join('\n') }];
        },
      },
      timeoutMs: (config.requestTimeoutMs ?? 30_000) + 5_000,
      isConcurrencySafe: () => true,
      async execute(_args, toolCtx = {}) {
        const { signal } = toolCtx;
        try {
          await ensureSessionKbEnabled(toolCtx);
          const client = await makeClient();
          const rows = await client.listKnowledgeBases(signal);
          return {
            knowledgeBases: rows.map(row => ({
              id: row.id,
              name: typeof row.name === 'string' && row.name ? row.name : row.id,
              description: typeof row.description === 'string' ? row.description : '',
              type: typeof row.type === 'string' ? row.type : '',
              shared: row.shared === true,
              organizationId: typeof row.organization_id === 'string' ? row.organization_id : '',
              organizationName: typeof row.organization_name === 'string' ? row.organization_name : '',
              permission: typeof row.permission === 'string' ? row.permission : '',
            })),
          };
        } catch (error) {
          throw new Error(messageFor(error, signal));
        }
      },
    },
    {
      name: 'weknora_search',
      description: '检索私有 StarMemory 知识库原文切片与配图。仅当当前会话已开启 StarMemory 知识库开关或用户明确要求查询知识库时调用；若工具返回提示当前会话未开启知识库开关，则直接按普通对话回答，勿重复调用。【图文并茂】若返回结果包含知识库原图（weknora-image 代码块），必须在回答正文对应段落直接嵌入相关原图代码块，切勿把图片留在默认折叠的工具调用面板里。Search private StarMemory knowledge bases (active only when StarMemory KB mode is enabled for the current conversation) and embed relevant `weknora-image` blocks inline in your reply.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search query or keywords.' },
          knowledgeBaseIds: {
            type: 'array',
            items: { type: 'string' },
            description: 'Optional list of knowledge base IDs or names to narrow retrieval.',
          },
          tagIds: {
            type: 'array',
            items: { type: 'string' },
            description: 'Optional list of tag IDs or tag names to filter chunks.',
          },
          matchCount: {
            type: 'number',
            description: 'Maximum number of matching chunks to return (1-20).',
          },
        },
        required: ['query'],
        additionalProperties: false,
      },
      output: {
        schema: TOOL_SEARCH_OUTPUT,
        render(_args, value) {
          const kbNames = Array.isArray(value.knowledgeBases) ? value.knowledgeBases.filter(Boolean) : [];
          const kbNote = kbNames.length ? ` (${kbNames.join(', ')})` : '';
          if (!value.results.length) return [{ type: 'text', text: `No matching chunks found in StarMemory${kbNote} for "${value.query}".` }];
          const blocks = value.results.map((item, idx) => {
            const score = item.score !== undefined ? ` | score: ${item.score.toFixed(3)}` : '';
            const imgs = item.imageCount ? ` | images: ${item.imageCount}` : '';
            const excerpt = annotateInlineImageRefs(item.excerpt, value.images);
            return `[${idx + 1}] ${item.title || 'Untitled'} (${item.knowledgeBase}${score}${imgs})\n${excerpt}`;
          });
          return [{ type: 'text', text: `${blocks.join('\n\n---\n\n')}${formatInlineImageNote(value.images)}` }];
        },
        presentationMeta(_args, value) {
          const results = Array.isArray(value?.results) ? value.results : [];
          const images = Array.isArray(value?.images) ? value.images.filter(img => img?.path) : [];
          const kbNames = Array.isArray(value?.knowledgeBases) && value.knowledgeBases.length
            ? value.knowledgeBases.filter(Boolean)
            : [...new Set(results.map(r => r?.knowledgeBase).filter(Boolean))];
          return {
            kind: 'weknora_search',
            query: typeof value?.query === 'string' ? value.query : '',
            knowledgeBase: kbNames.slice(0, 3).join(' / '),
            resultCount: results.length,
            sources: [...new Set(results.map(r => r?.title).filter(Boolean))].slice(0, 6),
            images,
          };
        },
      },
      timeoutMs: (config.requestTimeoutMs ?? 30_000) * 2 + 5_000,
      isConcurrencySafe: () => true,
      async execute(args, toolCtx = {}) {
        const { signal } = toolCtx;
        try {
          const { convKey } = await ensureSessionKbEnabled(toolCtx);
          const { mode } = await enforceSearchBudget('search', toolCtx);
          let matchCount = args?.matchCount;
          if (mode === 'fast') {
            const effective = await getEffectiveConfig();
            const requested = Number.isInteger(matchCount) && matchCount >= 1 ? Math.min(matchCount, 20) : effective.defaultSearchCount;
            matchCount = Math.min(requested, 6);
          }
          const result = await search(args?.query, signal, {
            convKey,
            knowledgeBaseIds: args?.knowledgeBaseIds,
            tagIds: args?.tagIds,
            matchCount,
          });
          const seenPaths = new Set();
          const images = [];
          for (const item of result.results) {
            for (const img of (item.images ?? [])) {
              if (!img?.path || seenPaths.has(img.path)) continue;
              seenPaths.add(img.path);
              images.push({
                source: img.source,
                alt: img.alt || '',
                path: img.path,
                ...(item.title ? { title: item.title } : {}),
              });
            }
          }
          await registerShortImageUrls(ctx.credentials, images);
          const searchedKbs = Array.isArray(result.knowledgeBases)
            ? result.knowledgeBases.map(kb => kb?.name || kb?.id).filter(Boolean)
            : [];
          return {
            query: result.query,
            ...(searchedKbs.length ? { knowledgeBases: searchedKbs } : {}),
            results: result.results.map(item => ({
              title: item.title,
              excerpt: item.excerpt,
              knowledgeBase: item.knowledgeBaseName ?? item.knowledgeBaseId ?? '',
              ...(item.score !== undefined ? { score: item.score } : {}),
              imageCount: item.images.length,
            })),
            images,
          };
        } catch (error) {
          throw new Error(messageFor(error, signal));
        }
      },
    },
    {
      name: 'weknora_ask',
      description: '向私有 StarMemory 知识库发起端到端问答并返回综合回答与出处（仅在当前会话已开启 StarMemory 知识库开关时生效）。建议先调用 weknora_search 快速获取原文切片，必要时再调用本工具。【图文并茂】若返回结果包含 weknora-image 代码块，必须在回答正文对应段落直接嵌入相关原图。Ask private StarMemory knowledge bases when enabled for this conversation and embed returned `weknora-image` blocks inline in your reply.',
      parameters: {
        type: 'object',
        properties: {
          question: { type: 'string', description: 'Question to send to StarMemory.' },
          knowledgeBaseIds: {
            type: 'array',
            items: { type: 'string' },
            description: 'Optional list of knowledge base IDs or names to narrow the question.',
          },
          tagIds: {
            type: 'array',
            items: { type: 'string' },
            description: 'Optional list of tag IDs or tag names to filter knowledge.',
          },
          mode: {
            type: 'string',
            enum: ['knowledge', 'agent'],
            description: 'Optional chat mode: knowledge (standard RAG) or agent (StarMemory agent chat).',
          },
          agentId: {
            type: 'string',
            description: 'Optional StarMemory agent ID when using agent mode.',
          },
          webSearchEnabled: {
            type: 'boolean',
            description: 'Optional flag to enable web search in StarMemory.',
          },
          sessionId: {
            type: 'string',
            description: 'Optional StarMemory session ID returned from an earlier weknora_ask call for multi-turn follow-up.',
          },
        },
        required: ['question'],
        additionalProperties: false,
      },
      output: {
        schema: TOOL_ASK_OUTPUT,
        render(_args, value) {
          const sources = value.sources.length ? `\n\nSources:\n${value.sources.map(title => `- ${title}`).join('\n')}` : '';
          const state = value.noMatch ? 'StarMemory returned no matching source.\n' : '';
          const truncated = value.truncated ? '\n\nStarMemory returned a shortened answer.' : '';
          const answer = annotateInlineImageRefs(value.answer, value.images);
          return [{ type: 'text', text: `${state}${answer}${sources}${truncated}${formatInlineImageNote(value.images)}` }];
        },
        presentationMeta(_args, value) {
          const images = Array.isArray(value?.images) ? value.images.filter(img => img?.path) : [];
          return {
            kind: 'weknora_ask',
            sources: Array.isArray(value?.sources) ? value.sources.filter(Boolean).slice(0, 6) : [],
            images,
          };
        },
      },
      timeoutMs: (config.chatTimeoutMs ?? 180_000) + 2 * (config.requestTimeoutMs ?? 30_000) + 5_000,
      isConcurrencySafe: () => true,
      async execute(args, toolCtx = {}) {
        const { signal } = toolCtx;
        try {
          const { convKey } = await ensureSessionKbEnabled(toolCtx);
          const result = await ask(args?.question, signal, {
            convKey,
            knowledgeBaseIds: args?.knowledgeBaseIds,
            tagIds: args?.tagIds,
            mode: args?.mode,
            agentId: args?.agentId,
            webSearchEnabled: args?.webSearchEnabled,
            sessionId: args?.sessionId,
          });
          const seenPaths = new Set();
          const images = [];
          for (const img of [...(result.images ?? []), ...(result.references ?? []).flatMap(r => (r.images ?? []).map(i => ({ ...i, title: r.title })))]) {
            if (!img?.path || seenPaths.has(img.path)) continue;
            seenPaths.add(img.path);
            images.push({
              source: img.source,
              alt: img.alt || '',
              path: img.path,
              ...(img.title ? { title: img.title } : {}),
            });
          }
          await registerShortImageUrls(ctx.credentials, images);
          return {
            answer: result.answer,
            sources: result.references.map(reference => reference.title),
            imageCount: images.length,
            images,
            ...(result.sessionId ? { sessionId: result.sessionId } : {}),
            ...(result.mode ? { mode: result.mode } : {}),
            noMatch: result.noMatch,
            truncated: result.truncated,
          };
        } catch (error) {
          throw new Error(messageFor(error, signal));
        }
      },
    },
    {
      name: 'weknora_list_docs',
      description: '列出指定 StarMemory 知识库内的文档或 FAQ 清单（含 knowledge_id、标题与解析状态；仅在当前会话已开启 StarMemory 开关时生效）。List documents or FAQ entries inside a StarMemory knowledge base when enabled for this conversation.',
      parameters: {
        type: 'object',
        properties: {
          knowledgeBaseId: { type: 'string', description: 'Optional knowledge base ID or name (defaults to first accessible base).' },
          keyword: { type: 'string', description: 'Optional title/filename keyword filter.' },
          page: { type: 'number', description: 'Optional page number (default 1).' },
          pageSize: { type: 'number', description: 'Optional page size (1-100, default 20).' },
        },
        additionalProperties: false,
      },
      output: {
        schema: TOOL_DOCS_OUTPUT,
        render(_args, value) {
          const tagNote = Array.isArray(value.tags) && value.tags.length
            ? `\nTags: ${value.tags.map(t => `${t.name} (${t.id})`).join(', ')}`
            : '';
          if (!value.documents.length) return [{ type: 'text', text: `No documents found in "${value.knowledgeBase}".${tagNote}` }];
          const lines = value.documents.map(doc => `- ${doc.title || 'Untitled'} (id: ${doc.id}${doc.parseStatus ? `, status: ${doc.parseStatus}` : ''}${doc.chunkCount !== undefined ? `, chunks: ${doc.chunkCount}` : ''})`);
          return [{ type: 'text', text: `${value.knowledgeBase} (${value.total} total):\n${lines.join('\n')}${tagNote}` }];
        },
      },
      timeoutMs: (config.requestTimeoutMs ?? 30_000) + 5_000,
      isConcurrencySafe: () => true,
      async execute(args, toolCtx = {}) {
        const { signal } = toolCtx;
        try {
          const { convKey } = await ensureSessionKbEnabled(toolCtx);
          const kbTarget = await resolveDefaultSingleKb(args?.knowledgeBaseId, convKey);
          const res = await listDocsOrFaq(kbTarget, signal, {
            keyword: args?.keyword,
            page: args?.page,
            pageSize: args?.pageSize,
          });
          let tags = [];
          try {
            const client = await makeClient();
            const rawTags = await client.listTags(res.knowledgeBase.id, signal);
            tags = rawTags.slice(0, 50).map(t => ({ id: t.id, name: t.name }));
          } catch {
            tags = [];
          }
          return {
            knowledgeBase: res.knowledgeBase.name,
            knowledgeBaseId: res.knowledgeBase.id,
            isFaq: res.isFaq,
            total: res.total,
            documents: res.documents.map(doc => ({
              id: doc.id,
              title: doc.title,
              ...(doc.type ? { type: doc.type } : {}),
              ...(doc.parseStatus ? { parseStatus: doc.parseStatus } : {}),
              ...(doc.chunkCount !== undefined ? { chunkCount: doc.chunkCount } : {}),
            })),
            ...(tags.length ? { tags } : {}),
          };
        } catch (error) {
          throw new Error(messageFor(error, signal));
        }
      },
    },
    {
      name: 'weknora_read_chunks',
      description: '按 knowledgeId 读取 StarMemory 文档的完整分块原文与内嵌原图，解决检索切片上下文不全的问题（仅在当前会话已开启 StarMemory 开关时生效）。【图文并茂】若返回结果包含 weknora-image 代码块，回答时必须将相关原图直接嵌入正文对应段落。Read ordered chunks and embedded images of a StarMemory document when enabled for this conversation.',
      parameters: {
        type: 'object',
        properties: {
          knowledgeId: { type: 'string', description: 'Document knowledge_id from weknora_list_docs.' },
          knowledgeBaseId: { type: 'string', description: 'Optional knowledge base ID (improves image resource resolution when chunk metadata omits it).' },
          page: { type: 'number', description: 'Optional page number (default 1).' },
          pageSize: { type: 'number', description: 'Optional chunks per page (1-100, default 20).' },
        },
        required: ['knowledgeId'],
        additionalProperties: false,
      },
      output: {
        schema: TOOL_CHUNKS_OUTPUT,
        render(_args, value) {
          if (!value.chunks.length) return [{ type: 'text', text: `No chunks found for document ${value.knowledgeId}.` }];
          const blocks = value.chunks.map(chunk => `[#${chunk.index}] ${annotateInlineImageRefs(chunk.content, value.images)}`);
          return [{ type: 'text', text: `${blocks.join('\n\n---\n\n')}${formatInlineImageNote(value.images)}` }];
        },
        presentationMeta(_args, value) {
          const chunks = Array.isArray(value?.chunks) ? value.chunks : [];
          const images = Array.isArray(value?.images) ? value.images.filter(img => img?.path) : [];
          return {
            kind: 'weknora_chunks',
            knowledgeId: typeof value?.knowledgeId === 'string' ? value.knowledgeId : '',
            resultCount: chunks.length,
            total: typeof value?.total === 'number' ? value.total : chunks.length,
            images,
          };
        },
      },
      timeoutMs: (config.requestTimeoutMs ?? 30_000) + 5_000,
      isConcurrencySafe: () => true,
      async execute(args, toolCtx = {}) {
        const { signal } = toolCtx;
        try {
          const { convKey } = await ensureSessionKbEnabled(toolCtx);
          const { mode } = await enforceSearchBudget('read', toolCtx);
          const client = await makeClient();
          const kbId = await resolveDefaultSingleKb(args?.knowledgeBaseId, convKey);
          const pageSize = mode === 'standard'
            ? Math.min(Number.isInteger(args?.pageSize) && args.pageSize >= 1 ? args.pageSize : 8, 8)
            : args?.pageSize;
          const raw = await client.listChunks(args?.knowledgeId, signal, {
            kbId: kbId || undefined,
            page: args?.page,
            pageSize,
          });
          const res = await prepareChunksResult(raw, ctx.credentials, await computeScope());
          const seenPaths = new Set();
          const images = [];
          for (const chunk of (res.chunks ?? [])) {
            for (const img of (chunk.images ?? [])) {
              if (!img?.path || seenPaths.has(img.path)) continue;
              seenPaths.add(img.path);
              images.push({
                source: img.source,
                alt: img.alt || '',
                path: img.path,
              });
            }
          }
          await registerShortImageUrls(ctx.credentials, images);
          return {
            knowledgeId: res.knowledgeId,
            total: res.total,
            chunks: res.chunks.map(chunk => ({
              id: chunk.id,
              index: chunk.index,
              content: chunk.content,
            })),
            ...(images.length ? { images } : {}),
          };
        } catch (error) {
          throw new Error(messageFor(error, signal));
        }
      },
    },
    {
      name: 'weknora_wiki_list',
      description: '列出指定知识库的 Wiki 目录页面与摘要页，快速浏览全库知识结构并获取 slug 供 weknora_wiki_read 阅读（仅在当前会话已开启 StarMemory 开关时生效）。List Wiki pages and summaries in a StarMemory knowledge base when enabled for this conversation.',
      parameters: {
        type: 'object',
        properties: {
          knowledgeBaseId: { type: 'string', description: 'Optional knowledge base ID or name (defaults to active/first KB).' },
          keyword: { type: 'string', description: 'Optional keyword to filter Wiki pages.' },
          pageType: { type: 'string', description: 'Optional page type filter (e.g. knowledge, summary).' },
        },
        additionalProperties: false,
      },
      output: {
        schema: TOOL_WIKI_LIST_OUTPUT,
        render(_args, value) {
          if (!value.pages.length) return [{ type: 'text', text: `No Wiki pages found in "${value.knowledgeBase}".` }];
          const lines = value.pages.map(p => `- ${p.title} (slug: ${p.slug}${p.pageType ? `, type: ${p.pageType}` : ''}${p.folderName ? `, folder: ${p.folderName}` : ''})`);
          return [{ type: 'text', text: `${value.knowledgeBase} Wiki (${value.total} pages):\n${lines.join('\n')}\n\nUse weknora_wiki_read with slug to inspect full content.` }];
        },
      },
      timeoutMs: (config.requestTimeoutMs ?? 30_000) + 5_000,
      isConcurrencySafe: () => true,
      async execute(args, toolCtx = {}) {
        const { signal } = toolCtx;
        try {
          const { convKey } = await ensureSessionKbEnabled(toolCtx);
          const client = await makeClient();
          const kbTarget = await resolveDefaultSingleKb(args?.knowledgeBaseId, convKey);
          const res = await client.listWikiPages(kbTarget, signal, {
            keyword: args?.keyword,
            pageType: args?.pageType,
          });
          const folderById = new Map((res.folders ?? []).map(f => [f.id, f.name]));
          const pages = (res.pages ?? []).slice(0, 80).map(p => ({
            slug: p.slug,
            title: p.title || p.slug,
            ...(p.pageType ? { pageType: p.pageType } : {}),
            ...(p.folderName || folderById.get(p.folderId) ? { folderName: p.folderName || folderById.get(p.folderId) } : {}),
            ...(p.summary ? { summary: p.summary.slice(0, 200) } : {}),
          }));
          return {
            knowledgeBase: res.knowledgeBase.name,
            knowledgeBaseId: res.knowledgeBase.id,
            total: res.pages?.length ?? pages.length,
            pages,
          };
        } catch (error) {
          throw new Error(messageFor(error, signal));
        }
      },
    },
    {
      name: 'weknora_wiki_read',
      description: '阅读指定 StarMemory 知识库的 Wiki 索引页或具体页面全文，并返回双向链接（outLinks / inLinks）与页面原图（仅在当前会话已开启 StarMemory 开关时生效）。【图文并茂】若返回结果包含 weknora-image 代码块，回答时必须将相关原图直接嵌入正文对应段落。Read a StarMemory Wiki page when enabled for this conversation and embed relevant `weknora-image` blocks inline.',
      parameters: {
        type: 'object',
        properties: {
          knowledgeBaseId: { type: 'string', description: 'Optional knowledge base ID or name (defaults to active/first KB).' },
          slug: { type: 'string', description: 'Wiki page slug from weknora_wiki_list or outLinks; omit or pass "index" for the Wiki index page.' },
        },
        additionalProperties: false,
      },
      output: {
        schema: TOOL_WIKI_READ_OUTPUT,
        render(_args, value) {
          const outNote = value.outLinks.length ? `\n\nRelated (outLinks): ${value.outLinks.join(', ')}` : '';
          const inNote = value.inLinks.length ? `\nBacklinks (inLinks): ${value.inLinks.join(', ')}` : '';
          const truncNote = value.truncated ? '\n\n[Content truncated]' : '';
          const content = annotateInlineImageRefs(value.content, value.images);
          return [{ type: 'text', text: `# ${value.title} (${value.knowledgeBase} / ${value.slug})\n\n${content}${truncNote}${outNote}${inNote}${formatInlineImageNote(value.images)}` }];
        },
        presentationMeta(_args, value) {
          const images = Array.isArray(value?.images) ? value.images.filter(img => img?.path) : [];
          return {
            kind: 'weknora_wiki_read',
            title: typeof value?.title === 'string' ? value.title : '',
            slug: typeof value?.slug === 'string' ? value.slug : '',
            knowledgeBase: typeof value?.knowledgeBase === 'string' ? value.knowledgeBase : '',
            outLinks: Array.isArray(value?.outLinks) ? value.outLinks.slice(0, 8) : [],
            inLinks: Array.isArray(value?.inLinks) ? value.inLinks.slice(0, 8) : [],
            images,
          };
        },
      },
      timeoutMs: (config.requestTimeoutMs ?? 30_000) + 5_000,
      isConcurrencySafe: () => true,
      async execute(args, toolCtx = {}) {
        const { signal } = toolCtx;
        try {
          const { convKey } = await ensureSessionKbEnabled(toolCtx);
          const client = await makeClient();
          const kbTarget = await resolveDefaultSingleKb(args?.knowledgeBaseId, convKey);
          const slug = typeof args?.slug === 'string' && args.slug.trim() ? args.slug.trim() : 'index';
          const raw = slug === 'index'
            ? await client.getWikiIndex(kbTarget, signal)
            : await client.getWikiPage(kbTarget, slug, signal);
          const res = await prepareWikiPageResult(raw, ctx.credentials, await computeScope());
          const seenPaths = new Set();
          const images = [];
          for (const img of (res.page?.images ?? [])) {
            if (!img?.path || seenPaths.has(img.path)) continue;
            seenPaths.add(img.path);
            images.push({
              source: img.source,
              alt: img.alt || '',
              path: img.path,
              ...(res.page?.title ? { title: res.page.title } : {}),
            });
          }
          await registerShortImageUrls(ctx.credentials, images);
          const rawContent = res.page?.content || res.page?.summary || '';
          const MAX_WIKI_CHARS = 24_000;
          const truncated = rawContent.length > MAX_WIKI_CHARS;
          const content = truncated ? rawContent.slice(0, MAX_WIKI_CHARS) : rawContent;
          return {
            knowledgeBase: res.knowledgeBase.name,
            knowledgeBaseId: res.knowledgeBase.id,
            slug: res.page?.slug || slug,
            title: res.page?.title || slug,
            ...(res.page?.pageType ? { pageType: res.page.pageType } : {}),
            content,
            ...(truncated ? { truncated: true } : {}),
            outLinks: Array.isArray(res.page?.outLinks) ? res.page.outLinks : [],
            inLinks: Array.isArray(res.page?.inLinks) ? res.page.inLinks : [],
            ...(images.length ? { images } : {}),
          };
        } catch (error) {
          throw new Error(messageFor(error, signal));
        }
      },
    },
    {
      name: 'weknora_graph_search',
      description: '按实体名称检索知识图谱关系，或留空 query 获取全库 Wiki 关系图谱概览（仅在当前会话已开启 StarMemory 开关时生效）。Search entities and relations in the StarMemory knowledge graph when enabled for this conversation.',
      parameters: {
        type: 'object',
        properties: {
          knowledgeBaseId: { type: 'string', description: 'Optional knowledge base ID or name (defaults to active/first KB).' },
          query: { type: 'string', description: 'Optional entity keyword to search in the knowledge graph; omit for full Wiki graph overview.' },
        },
        additionalProperties: false,
      },
      output: {
        schema: TOOL_GRAPH_SEARCH_OUTPUT,
        render(_args, value) {
          if (!value.nodes.length) {
            return [{ type: 'text', text: `No knowledge graph entities found in "${value.knowledgeBase}"${value.query ? ` for "${value.query}"` : ''}.` }];
          }
          const titleById = new Map(value.nodes.map(n => [n.id, n.title || n.id]));
          const nodeLines = value.nodes.map(n => `- ${n.title}${n.pageType ? ` [${n.pageType}]` : ''}${n.slug && n.slug !== n.title ? ` (slug: ${n.slug})` : ''}`);
          const edgeLines = value.edges.map(e => `- ${titleById.get(e.source) || e.source} --${e.label ? `[${e.label}]` : ''}--> ${titleById.get(e.target) || e.target}`);
          const parts = [
            `Knowledge Graph (${value.knowledgeBase}${value.query ? ` · query: "${value.query}"` : ''}): ${value.nodeCount} nodes, ${value.edgeCount} edges`,
            `Entities:\n${nodeLines.join('\n')}`,
          ];
          if (edgeLines.length) parts.push(`Relations:\n${edgeLines.join('\n')}`);
          return [{ type: 'text', text: parts.join('\n\n') }];
        },
        presentationMeta(_args, value) {
          return {
            kind: 'weknora_graph_search',
            query: typeof value?.query === 'string' ? value.query : '',
            knowledgeBase: typeof value?.knowledgeBase === 'string' ? value.knowledgeBase : '',
            nodeCount: typeof value?.nodeCount === 'number' ? value.nodeCount : 0,
            edgeCount: typeof value?.edgeCount === 'number' ? value.edgeCount : 0,
            sources: Array.isArray(value?.nodes) ? value.nodes.map(n => n.title).filter(Boolean).slice(0, 6) : [],
            images: [],
          };
        },
      },
      timeoutMs: (config.requestTimeoutMs ?? 30_000) + 5_000,
      isConcurrencySafe: () => true,
      async execute(args, toolCtx = {}) {
        const { signal } = toolCtx;
        try {
          const { convKey } = await ensureSessionKbEnabled(toolCtx);
          const client = await makeClient();
          const kbTarget = await resolveDefaultSingleKb(args?.knowledgeBaseId, convKey);
          const query = typeof args?.query === 'string' ? args.query.trim() : '';
          const res = query
            ? await client.searchGraph(kbTarget, query, signal)
            : await client.getWikiGraph(kbTarget, signal);
          const nodes = (res.nodes ?? []).slice(0, 40).map(n => ({
            id: n.id,
            ...(n.slug ? { slug: n.slug } : {}),
            title: n.title || n.id,
            ...(n.pageType ? { pageType: n.pageType } : {}),
            ...(n.group ? { group: n.group } : {}),
          }));
          const keptIds = new Set(nodes.map(n => n.id));
          const edges = (res.edges ?? [])
            .filter(e => keptIds.has(e.source) && keptIds.has(e.target))
            .slice(0, 60)
            .map(e => ({
              source: e.source,
              target: e.target,
              ...(e.label ? { label: e.label } : {}),
            }));
          return {
            knowledgeBase: res.knowledgeBase.name,
            knowledgeBaseId: res.knowledgeBase.id,
            ...(query ? { query } : {}),
            nodeCount: res.nodes?.length ?? nodes.length,
            edgeCount: res.edges?.length ?? edges.length,
            nodes,
            edges,
          };
        } catch (error) {
          throw new Error(messageFor(error, signal));
        }
      },
    },
    {
      name: 'weknora_save_note',
      description: '将排障结论、操作手册或 Markdown 笔记写入用户的 StarMemory 知识库（仅在当前会话已开启 StarMemory 开关且设置页开启「允许写入知识库」后生效）。Save a Markdown note into a StarMemory knowledge base (requires KB mode enabled for this conversation and allowWrite enabled in settings).',
      parameters: {
        type: 'object',
        properties: {
          knowledgeBaseId: { type: 'string', description: 'Target knowledge base ID or name.' },
          title: { type: 'string', description: 'Note title.' },
          content: { type: 'string', description: 'Markdown content to save.' },
          tagIds: { type: 'array', items: { type: 'string' }, description: 'Optional tag IDs or names.' },
        },
        required: ['content'],
        additionalProperties: false,
      },
      output: {
        schema: TOOL_SAVE_OUTPUT,
        render(_args, value) {
          return [{ type: 'text', text: `Saved note "${value.title}" to ${value.knowledgeBase} (id: ${value.id}, status: ${value.parseStatus}).` }];
        },
      },
      timeoutMs: (config.requestTimeoutMs ?? 30_000) + 5_000,
      isConcurrencySafe: () => false,
      async execute(args, toolCtx = {}) {
        const { signal } = toolCtx;
        try {
          await ensureWriteAllowed();
          const { convKey } = await ensureSessionKbEnabled(toolCtx);
          const kbTarget = await resolveDefaultSingleKb(args?.knowledgeBaseId, convKey);
          const client = await makeClient();
          const saved = await client.saveManualKnowledge(kbTarget, {
            title: args?.title,
            content: args?.content,
            tagIds: args?.tagIds,
          }, signal);
          return {
            id: saved.id,
            title: saved.title,
            type: saved.type,
            knowledgeBase: saved.knowledgeBase.name,
            knowledgeBaseId: saved.knowledgeBase.id,
            parseStatus: saved.parseStatus,
          };
        } catch (error) {
          throw new Error(messageFor(error, signal));
        }
      },
    },
    {
      name: 'weknora_import_url',
      description: '抓取指定网页 URL 并导入用户的 StarMemory 知识库（仅在当前会话已开启 StarMemory 开关且设置页开启「允许写入知识库」后生效）。Import a webpage URL into a StarMemory knowledge base (requires KB mode enabled for this conversation and allowWrite enabled in settings).',
      parameters: {
        type: 'object',
        properties: {
          knowledgeBaseId: { type: 'string', description: 'Target knowledge base ID or name.' },
          url: { type: 'string', description: 'HTTP/HTTPS webpage URL to import.' },
          title: { type: 'string', description: 'Optional custom title.' },
          tagIds: { type: 'array', items: { type: 'string' }, description: 'Optional tag IDs or names.' },
        },
        required: ['url'],
        additionalProperties: false,
      },
      output: {
        schema: TOOL_SAVE_OUTPUT,
        render(_args, value) {
          return [{ type: 'text', text: `Imported URL "${value.url || value.title}" into ${value.knowledgeBase} (id: ${value.id}, status: ${value.parseStatus}).` }];
        },
      },
      timeoutMs: (config.requestTimeoutMs ?? 30_000) + 5_000,
      isConcurrencySafe: () => false,
      async execute(args, toolCtx = {}) {
        const { signal } = toolCtx;
        try {
          await ensureWriteAllowed();
          const { convKey } = await ensureSessionKbEnabled(toolCtx);
          const kbTarget = await resolveDefaultSingleKb(args?.knowledgeBaseId, convKey);
          const client = await makeClient();
          const saved = await client.importUrlKnowledge(kbTarget, {
            url: args?.url,
            title: args?.title,
            tagIds: args?.tagIds,
          }, signal);
          return {
            id: saved.id,
            title: saved.title,
            type: saved.type,
            knowledgeBase: saved.knowledgeBase.name,
            knowledgeBaseId: saved.knowledgeBase.id,
            parseStatus: saved.parseStatus,
            ...(saved.url ? { url: saved.url } : {}),
          };
        } catch (error) {
          throw new Error(messageFor(error, signal));
        }
      },
    },
  ];

  const syncKbTools = () => {
    unregisterKbTools();
    if (disposed) return;
    for (const def of kbToolDefinitions) {
      try {
        const dispose = ctx.tools.register(def);
        if (typeof dispose === 'function') activeToolDisposers.push(dispose);
      } catch (error) {
        ctx.logger?.warn?.(`[dsh-weknora-visual] failed to register tool ${def.name}: ${error?.message ?? error}`);
      }
    }
  };

  ctx.effect(() => {
    const disposers = [];
    if (typeof ctx.on === 'function') {
      try {
        const off = ctx.on('agent/turn-stopping', (payload) => {
          const session = ctx.agent?.session;
          if (session && typeof payload?.turn === 'number') enqueueAutoArchive(session, payload.turn);
        });
        if (typeof off === 'function') disposers.push(off);
      } catch (error) {
        ctx.logger?.warn?.(`[dsh-weknora-visual] failed to listen agent/turn-stopping: ${error?.message ?? error}`);
      }
      try {
        const off = ctx.on('agent/pre-step', async (input, next) => {
          const decision = await next();
          try {
            if (decision && decision.kind === 'enter') {
              const session = input?.agent?.session ?? ctx.agent?.session;
              if (session) {
                const turn = latestCompletedTurn(session);
                if (typeof turn === 'number') enqueueAutoArchive(session, turn);
              }
            }
          } catch {
            // A failed backfill must never block the next step.
          }
          return decision;
        }, { prepend: true });
        if (typeof off === 'function') disposers.push(off);
      } catch (error) {
        ctx.logger?.warn?.(`[dsh-weknora-visual] failed to listen agent/pre-step: ${error?.message ?? error}`);
      }
    }
    return () => {
      for (const off of disposers) {
        try { off(); } catch { /* already disposed */ }
      }
    };
  }, 'StarMemory automatic knowledge precipitation');

  ctx.effect(() => {
    disposed = false;
    syncKbTools();
    void ensureModeStoreLoaded().catch(() => {});
    return () => {
      disposed = true;
      unregisterKbTools();
    };
  }, 'StarMemory dynamic tools lifecycle');
}
