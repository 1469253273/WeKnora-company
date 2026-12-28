# dsh-weknora-visual · StarMemory 知识库工作台插件（DSH 0.2.x 兼容版）

[![DeepSeek Harness](https://img.shields.io/badge/DeepSeek%20Harness-Plugin-16a34a?style=flat-square)](https://github.com/pc439527/dsh-weknora-visual)
[![StarMemory API](https://img.shields.io/badge/WeKnora-API%20v1-3b82f6?style=flat-square)](https://github.com/Tencent/WeKnora)
[![Version](https://img.shields.io/badge/version-0.7.0--dsh0.2-22c55e?style=flat-square)](#)
[![Tests](https://img.shields.io/badge/tests-40%20passed-22c55e?style=flat-square)](#开发与测试)

> **DSH 0.2.x 兼容版**：基于社区版 `0.6.0`（commit `c8db0a7`），保留其 DSH 0.2.x 接口。
> 已实测通过 DSH `0.2.2-rc.5` 和 `0.2.3-alpha.4`；DSH 0.3.0 及以上请使用上游 0.7.0。

> **名称说明**：本插件在公司内部显示为 **StarMemory**，界面文案、提示和工具描述都已按 StarMemory 显示。底层仍是 WeKnora，API 路径、包名、`/weknora*` 命令和 `weknora_*` 工具名保持原样以维持兼容。

在 **DeepSeek Harness（DSH）** 中无缝接入腾讯开源知识库 [StarMemory](https://github.com/Tencent/WeKnora) —— 将 **侧边栏知识库工作台（文档 / Wiki / 知识图谱）**、**正文高清图文问答**、**多轮与 Agent 对话**、**一键沉淀入库** 以及 **输入框按需开关** 融为一体。

---

## 界面预览

### 1. 左侧栏「StarMemory 知识库」工作台（文档 · Wiki · 图谱）

参照原版 StarMemory 界面构建，支持切换/新建知识库、拖拽上传多文件、网页与笔记入库、点击行内全文/分块预览、原文件下载、Wiki 目录树与双向链阅读，以及交互式 SVG 知识图谱。

![StarMemory 知识库工作台预览](docs/workbench-preview.svg)

### 2. 对话内图文问答 & 输入框一键开关

输入框左侧提供 **StarMemory 开关按钮**（绿点亮起即启用知识库工具，关闭时动态注销工具不干扰普通对话）；回答支持 Markdown 表格、代码块、正文内嵌知识库原图（点击灯箱放大）以及多轮追问快捷操作。

![StarMemory 图文问答与开关预览](docs/chat-preview.svg)

---

## 在 DSH 0.2.x 中安装

1. 在 DSH 0.2.x 的机器上准备好本兼容版的 `.tgz` 包（`local-dsh-weknora-visual-0.7.0-dsh0.2.tgz`，可用 `npm pack` 生成）。
2. 安装到正在使用的 profile：

   ```sh
   dsh plugin --profile web add ./local-dsh-weknora-visual-0.7.0-dsh0.2.tgz
   ```

3. 启动 `dsh web`，在 **设置 → StarMemory 知识库** 填写服务地址和 API Key；保存后点「测试连接并拉取知识库」。

也可以从本目录安装（需先在目录里执行 `npm install --omit=dev`）：

```sh
dsh plugin --profile web add ./dsh-weknora-visual-0.2
```

---

## 普通回答一键存入 StarMemory 知识库

除了 `/weknora` 专用卡片上的「存入 StarMemory 知识库」外，普通助手回答旁的 DSH 操作栏（复制、点赞/点踩、新对话分支所在的那一行）现在也新增了「**存入 StarMemory 知识库**」按钮。

- 按钮注册在 DSH 的 `conversation.chat.assistant-actions` 插槽，每条已定稿的助手回答都会显示。
- 点击后弹出确认框，可选择目标知识库、编辑笔记标题，确认后把当前回答正文保存为 Markdown 笔记。
- 使用与 WeKnora 卡片相同的 `save-manual` 保存路径；不修改当前对话，也不会把回答发给模型或外部网络。
- 共享知识库也会出现在目标知识库下拉列表中，并显示其部门/共享空间信息。

### 自动知识沉淀（内置，无需 dsh-mnemon）

在 **设置 → StarMemory 知识库 → 知识沉淀** 开启「自动沉淀已完成的对话」，
填入目标知识库 ID，并确认已开启「允许写入知识库」。之后每轮对话完成时，
插件会把这一轮的用户正文和模型回答正文放进待审核的 **「沉淀候选」**。

- 只收录用户的消息和模型的文本回答；不收录推理过程、工具调用、系统/开发者注入内容。
- 候选默认**不参与检索**；在设置页的「沉淀候选」里点击「审核通过并入库」后，才创建正式 Markdown 知识库笔记。候选可以拒绝，完全相同的待审核内容会自动去重。
- 知识沉淀由 StarMemory 插件自身完成，不需要下载或安装 dsh-mnemon，也不使用第二个记忆存储。
- 部门共享知识库同样可以作为沉淀目标；写入权限仍由 StarMemory 服务端判断。

### 知识反馈与审核闭环

- 每条普通回答的操作栏新增「知识反馈」按钮：选择没有找到 / 不准确 / 已过期 / 不完整 / 看不到资料 / 其他，可补充说明；问题、回答和来源标题会保存在 StarMemory 后端的 `knowledge_feedback` 表。
- 设置页的「知识反馈」列表展示待处理项，可标为已处理或忽略；也可以「转为知识候选」并自动写入沉淀候选箱。
- 「沉淀候选」区支持审核通过并入库、拒绝；通过与入库由插件调用服务端 API 完成，候选 ID 与正式知识文档 ID 会记录下来。
- 候选、反馈都不进入模型上下文，只有审核通过的知识库笔记才会被检索。

### 按用户 API Key 绑定身份

登录用户在「API 集成」创建 API Key 时，服务端记录 `owner_user_id`。使用这类 Key 时：

- 部门共享空间可见性按 Key 所属用户计算，个人长期记忆也使用同一个用户主体；
- Key 的 `capabilities` 和 `knowledge_base_ids` 仍然单独约束 API 权限；
- Key 所属账号被移出空间或停用后，Key 会返回 401；
- 升级前创建的旧 Key 没有 `owner_user_id`，仍是租户级机器身份。升级后请用户重新创建自己的 API Key。

### 快搜模式

设置页的高级选项提供 `fast` / `standard` / `deep` 三档检索预算（默认 `fast`）：

- **fast**：每轮最多 1 次 `weknora_search`，Top 6；禁止调用 `weknora_read_chunks`。
- **standard**：每轮 1 次搜索 + 1 次分块读取，单次最多 8 个 chunk。
- **deep**：不设插件级限制。

预算按会话和轮次计数；超出时工具会提示模型基于现有片段回答，不要再循环取 chunk。

---

## 部门共享空间同步

本兼容版已经接入 StarMemory 的部门/共享空间可见性：

- 插件在读取 `/api/v1/knowledge-bases` 的同时读取 `/api/v1/shared-knowledge-bases`，按知识库 ID 去重后合并到工作台、设置页和 Agent 工具里。是否为部门成员、是否可见上级部门共享空间、是否能看下级/兄弟部门，完全由 StarMemory 服务端现有的部门权限判断，插件不绕过权限。
- 部门共享知识库会显示「共享」标记，并带出所属共享空间 / 部门名；`weknora_list_kbs` 还会返回 `shared`、`organizationId`、`organizationName` 和 `permission`。
- 插件也会尝试读取 `/api/v1/shared-agents`，合并当前部门链可用的共享智能体；接口要求 API Key 具备 `manage_spaces` 或 full-access 权限，否则自动回退为只看自己的智能体。
- 部门的新增、改名、层级调整、CSV 名单导入和共享空间绑定仍在 StarMemory 主站的 **系统管理员 → 部门管理** 里维护；插件会同步它的权限结果，不另外重复一套管理界面。

注意：新版中，登录用户创建的 API Key 会以该用户身份计算部门共享可见性与个人长期记忆；升级前的旧 Key 仍沿用租户默认身份，需要用户重新创建。平台型 API Key 的合成身份没有部门关系，不能带出部门共享空间。

---

## 核心特性

| 模块 | 能力亮点 |
| :--- | :--- |
| **侧边栏知识工作台** | 左侧栏独立入口「StarMemory 知识库」，支持切换/新建知识库、文档搜索与分页、解析中自动轮询进度、批量打标/批量删除、完整标签管理（新建/重命名/删除）、FAQ 问答对增删改、拖拽上传多文件与网页/笔记导入 |
| **工作台 ↔ 对话双向联动** | 文档预览抽屉、Wiki 页面与图谱详情均支持一键复制 `/weknora` 提问命令；对话卡片与工具卡片的来源徽章支持一键定位到侧边栏工作台对应文档/Wiki/图谱 |
| **文档点击预览 & 下载** | 点击任意文档行即展开预览面板，支持「全文预览 / 分块视图」切换、内嵌图片点击放大、长文档翻页以及「下载原文件」 |
| **Wiki & 知识图谱** | 顶栏 `文档 / Wiki / 图谱` 三页签：Wiki 支持索引页、知识/摘要双栏、目录树、服务端搜索、`[[双向链接]]` 跳转、阅读历史前进/后退、TOC 大纲定位与正文安全代理原图；图谱支持类型图例筛选、自动适配视图（Fit）、1跳/2跳邻域聚焦、实体检索与一键跳转 Wiki |
| **正文图文并茂** | 基于 `AES-256-GCM` 密封令牌与浏览器会话鉴权的图片安全代理，支持 `/weknora` 卡片与普通对话回复正文（`weknora-image` 块）高清内嵌渲染，永不暴露上游 API Key |
| **多轮 · Agent · 联网 · 标签** | `/weknora` 按会话隔离复用上下文（支持 `--new` 开新会话、`--session <ID>` 精准续接），支持 `--agent <ID>`、`--web`、`--tag <标签>`，回答卡片支持一键「存入知识库」 |
| **知识沉淀（内置）** | 每条普通回答的操作栏可一键「存入 StarMemory 知识库」；设置页还可开启「自动沉淀已完成的对话」，每轮结束后把用户和助手正文写入指定知识库，无需 dsh-mnemon |
| **快捷控制面板 & 状态持久化** | 输入框 `StarMemory` 按钮持久化开关状态并附带 `▾` 快捷面板，可随时勾选当前检索知识库、切换 `RAG / Agent` 模式与联网搜索；默认开启「只读保护（`allowWrite: false`）」 |

---

## 架构概览

```mermaid
flowchart LR
  subgraph DSH["DeepSeek Harness (DSH)"]
    UI["左侧栏工作台<br/>文档 · Wiki · 图谱"]
    Chat["对话界面<br/>StarMemory 开关 · 卡片 · 原图渲染"]
    Settings["DSH 原生设置页<br/>热保存 · 测试连接"]
  end

  subgraph Plugin["dsh-weknora-visual (Host)"]
    Routes["安全路由 (浏览器会话鉴权)<br/>/workbench · /image · /mode · /settings · /test"]
    Cmds["斜杠命令 & Agent 工具<br/>/weknora* · weknora_*"]
    Seal["AES-256-GCM 图片令牌 & 脱敏层"]
  end

  subgraph WK["StarMemory Server (/api/v1)"]
    RAG["knowledge-chat · agent-chat<br/>knowledge-search · hybrid-search"]
    Docs["knowledge-bases · knowledge/file<br/>manual · url · chunks · download · faq"]
    WG["wiki/pages · wiki/index<br/>wiki/graph · graph-search"]
  end

  UI --> Routes
  Chat --> Routes
  Chat --> Cmds
  Settings --> Routes
  Routes --> Seal --> WK
  Cmds --> Seal
```

---

## 快速配置

在 DSH 当前 Profile 中安装并启用本插件后，打开 **设置 → StarMemory 知识库**（保存后立即生效，无需重启）：

| 配置项 | 说明 | 默认值 |
| :--- | :--- | :--- |
| `baseUrl` | **必填**，StarMemory 服务地址（可带或不带 `/api/v1` 后缀，例如 `https://your-weknora.example.com`） | `""` |
| `apiKey` | **推荐**，StarMemory API Key（脱敏存储）；留空则回退读取 `apiKeyEnv` | `""` |
| `apiKeyEnv` | DSH 凭证名称或环境变量名（`apiKey` 留空时生效） | `WEKNORA_API_KEY` |
| `tenantId` | 可选，租户 ID（`X-Tenant-ID`） | `""` |
| `knowledgeBaseIds` | 可选，默认检索的知识库 ID 列表（点击「测试连接」可直接勾选）；留空表示全部可见知识库 | `[]` |
| `defaultChatMode` | 默认问答模式：`knowledge`（标准 RAG）或 `agent`（智能体对话） | `knowledge` |
| `defaultAgentId` | 可选，默认使用的 StarMemory 智能体 ID（测试连接自动拉取列表） | `""` |
| `webSearchEnabled` | 默认开启联网搜索（需 StarMemory 服务端支持） | `false` |
| `allowWrite` | **只读保护开关**：开启后才允许 `/weknora-save` 及写入类 Agent 工具写入知识库 | `false` |
| `defaultSearchCount` | `/weknora-search` 默认返回切片数（1–20） | `6` |
| `storageOrigins` | 可选，允许加载外部公开图片的 HTTPS 源列表 | `[]` |
| `requestTimeoutMs` / `chatTimeoutMs` / `streamIdleTimeoutMs` | 普通请求 / 问答总超时 / 流空闲超时（毫秒） | `30000` / `180000` / `60000` |

> 点击设置页 **「测试连接并拉取知识库」** 可一次校验连通性、延迟、可见知识库、可用智能体及服务端能力（VLM / Agent / WebSearch / FAQ）。

---

## 斜杠命令

| 命令 | 说明 | 示例 |
| :--- | :--- | :--- |
| `/weknora [--new] [--session <ID>] [--kb <库>] [--tag <标签>] [--agent <ID>] [--web] <问题>` | 发起图文知识库问答，按对话隔离复用会话（`--new` 开新会话，`--session` 指定会话），卡片支持一键存入知识库 | `/weknora --kb 运维知识库 --web SS4 传输路径？` |
| `/weknora-search [--kb <库>] [--tag <标签>] [--top <数量>] <关键词>` | 秒级纯检索原文切片与配图（不走慢速生成，自动降级至单库混合检索） | `/weknora-search --top 8 --tag 架构 端口` |
| `/weknora-kbs` | 列出当前 API Key 可访问的全部知识库，支持一键插入提问 / 检索 / 文档命令 | `/weknora-kbs` |
| `/weknora-docs [--kb <库>] [关键词]` | 列出知识库内的文档或 FAQ 清单、ID、分块数与解析状态 | `/weknora-docs --kb 运维知识库 SAP` |
| `/weknora-save --kb <库> [--title <标题>] [--tag <标签>] <URL 或笔记>` | 将网页 URL 或 Markdown 笔记沉淀写入知识库（受 `allowWrite` 保护） | `/weknora-save --kb 运维知识库 --title "排障结论" ...` |
| `/weknora-status` | 诊断服务地址、鉴权来源、延迟、知识库/智能体数量、服务端能力与写入权限 | `/weknora-status` |

---

## Agent 工具（供 DSH 大模型按需调用）

点亮输入框旁的 **`StarMemory`** 按钮后，以下 10 个工具将动态注册供大模型自主调用（关闭按钮即刻注销；开关与快捷面板作用域持久化保存，重启自动恢复）：

| 工具名 | 用途 |
| :--- | :--- |
| `weknora_list_kbs` | 获取可用知识库列表（名称、ID、类型、描述） |
| `weknora_search` | 快速检索知识库原文切片与配图（支持 `knowledgeBaseIds`、`tagIds`、`matchCount`） |
| `weknora_ask` | 端到端 RAG / Agent 问答（支持 `mode`、`agentId`、`webSearchEnabled`、`sessionId` 多轮追问） |
| `weknora_list_docs` | 列出指定知识库内的文档或 FAQ 清单（含 `knowledge_id`、状态与可用标签列表） |
| `weknora_read_chunks` | 按 `knowledge_id` 读取文档完整分块与内嵌原图，补全检索切片上下文并支持正文出图 |
| `weknora_wiki_list` | 列出指定知识库的 Wiki 页面与摘要目录，获取 `slug` 供进一步阅读 |
| `weknora_wiki_read` | 阅读指定 Wiki 索引页或具体页面全文，并返回双向链接（`outLinks` / `inLinks`） |
| `weknora_graph_search` | 按实体检索知识图谱关系，或留空 `query` 拉取全库 Wiki 关系图谱概览 |
| `weknora_save_note` | 将排障总结或 Markdown 笔记写入知识库（需开启 `allowWrite`） |
| `weknora_import_url` | 抓取网页 URL 导入知识库（需开启 `allowWrite`） |

---

## 开发与测试

```bash
node --check index.js && node --check host.js && node --check weknora.js && node --check client.js
npm test
```

当前包含 **30 项单元测试**，覆盖配置与 URL 校验、知识库缓存与按名称解析、模式开关与快捷作用域持久化、多会话 LRU 隔离与 `--session`/404 重建、Agent/联网/标签过滤与增删改、文档批量改标/分块原图/FAQ 增删改/文件上传/删除、Wiki 页面图片密封与知识图谱接口及 Agent 工具、只读保护拦截、SSE 断流与空闲超时、错误脱敏及加密图片代理鉴权。
