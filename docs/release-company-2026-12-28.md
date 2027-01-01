# WeKnora 公司定制版发布说明

**发布日期：** 2026-12-28  
**Git tag：** `company-2026-12-28`  
**适用环境：** 公司内网（Windows DSH 0.2.x）  
**DSH 插件：** `local-dsh-weknora-visual-0.7.0-dsh0.2.tgz`
**报告插件：** `local-dsh-starmemory-report-0.2.5-dsh0.2.tgz`

本版本在 WeKnora v0.9.1 基础上增加部门、部门共享空间与 DSH 内部知识库插件。

## 新功能

### 1. 部门管理

- 系统管理员在 **系统管理员 → 部门管理** 中维护任意深度的部门树，支持新增、改名、调整上级和删除。
- 支持粘贴或上传 CSV 名单，按邮箱、用户名或姓名匹配已有用户并批量分配部门；也支持一级/二级/三级部门列。
- 每个部门自动创建一个可被搜索、加入需审批的部门共享空间。
- 部门成员默认可见：**自己所在部门**及**所有上级部门**的共享空间；不继承下级或兄弟部门的共享空间。
- 普通用户仍然可以自行创建共享空间，没有数量限制。

### 2. 关联已有共享空间

- 新增/编辑部门时可以把部门直接关联到已有共享空间，也可以保留默认的自动新建方式。
- 关联后原空间的知识库共享、智能体共享、成员关系原样保留，不复制、不改名。
- 部门成员通过新的部门共享空间继承规则获得访问权限。
- 该方案可覆盖“已有共享空间按部门存放”的情况；原本混在同一空间里的知识库拆分迁移不在本版范围内。

### 3. DSH 0.2.x 可视化插件（公司显示名：StarMemory）

- 基于社区版 `dsh-weknora-visual` 0.6.0 的 DSH 0.2.x 兼容基线打包，提供侧边栏知识库工作台、文档/Wiki/图谱、问答与输入框开关。
- 同步 WeKnora 部门权限：通过 `/api/v1/shared-knowledge-bases` 合并当前部门及上级部门的共享知识库，并显示“共享”标记和部门名称。
- 在 API Key 允许时同步部门共享智能体；普通只读 Key 自动回退。
- 普通助手回答操作栏（与复制、点赞/点踩、新对话分支同一行）新增 **“存入 StarMemory 知识库”**：选择目标知识库和标题，把当前回答保存为 Markdown 笔记。
- 用户可见的 WeKnora 品牌文案统一显示为 **StarMemory**；内部命令 `/weknora*`、工具名 `weknora_*`、API 路径和包名保持兼容不变。

### 4. 内置知识沉淀与审核闭环（不需要额外下载 dsh-mnemon）

- 设置 → StarMemory 知识库中新增「知识沉淀」设置：可以开启「自动沉淀已完成的对话」并指定目标知识库。
- 每轮对话结束后，插件自动把用户正文和模型回答正文放入待审核的「沉淀候选」；候选不参与检索，审核通过后才写入知识库。
- 候选箱支持审核通过并入库、拒绝；完全相同的待审核内容自动去重，已通过候选记录对应的知识文档 ID。
- 只收录用户消息和模型文本，不收录推理、工具调用或系统注入。
- 自动沉淀由插件自身监听 DSH 的回合事件完成，不需要另外安装 dsh-mnemon，也不使用第二个记忆存储。
- 原有「存入 StarMemory 知识库」按钮仍保留；自动沉淀需同时开启「允许写入知识库」。

### 5. 知识反馈飞轮

- 普通助手回答操作栏新增「知识反馈」：没找到 / 不准确 / 已过期 / 不完整 / 有资料但看不到 / 其他，并可以填写补充说明。
- 反馈保存在 StarMemory 服务端 `knowledge_feedback` 表；DSH 设置页的「知识反馈」列表可以标为已处理、忽略，或转为知识沉淀候选。
- 反馈仅用于知识缺口处理，不进入模型上下文；只有审核通过的知识库笔记才参与检索。

### 6. API Key 归属真实用户身份

- 登录用户创建 tenant API Key 时，服务端保存 `owner_user_id`；后续请求的部门共享可见性与个人长期记忆使用该用户身份。
- API Key 的 `capabilities` 与 `knowledge_base_ids` 仍单独作为 API 授权依据；账号被移出空间或停用后，Key 返回 401。
- 升级前的旧 Key 没有创建者字段，仍沿用租户级机器身份。升级后请用户重新创建自己的 API Key。
- 修复历史问题：部门共享不再只看租户默认 owner，避免所有用户共用一个人的部门与记忆。

### 7. 快搜模式

- 设置页高级选项提供 `fast`（默认）/ `standard` / `deep` 三档检索预算。
- 快搜：每轮最多 1 次 `weknora_search`（Top 6），禁止 `weknora_read_chunks`。
- 标准：每轮 1 次搜索 + 1 页分块读取（最多 8 个 chunk）；深度：不设插件级限制。
- 预算按会话和轮次计数；无 session 的调用不启用预算，避免误拦其他调用。

### 8. StarReport 报告室（独立 DSH 0.2.x 插件）

- 新增 `packages/dsh-starmemory-report` 插件：「报告室」按钮在对话输入区旁，点击后在**对话
  右侧**展开文档/PPT 工作区；聊天保持在中间。新报告或新一节写入时，右侧工作区会自动展开。
- 支持上传多份模板（HTML / CSS / Markdown / TXT / DOCX / PPTX）；HTML 可使用
  `{{title}}`、`{{toc}}`、`{{content}}`、`{{updated_at}}`，DOCX/PPTX 会提取文字结构与主题色。
- 报告先有分节骨架；每条 `starreport_write_section` 完成后立即重新生成 `report.html`，
  右侧预览约 1 秒内原地刷新，不需要等全文写完。修复无报告时上传模板后列表不自动刷新的问题。
- 右侧手动编辑：点击小节 chip，在文本框里改该节的 Markdown，点「保存并渲染」即写回报告并重新
  生成 HTML；新报告或新节写入时自动选中最新的报告。
- 点击小节标签后会自动把编辑框滚入视野并聚焦（修复编辑框在屏幕下、点了像没反应的问题），
  并明确提示：点上方的小节标签编辑，预览正文不能直接改。
- 右侧 HTML 更新改为在原 iframe 文档中替换正文（`allow-same-origin` 但是不启用脚本），
  不再改变 `srcDoc` 重载整个页面；同一报告刷新时保留滚动位置。切换报告才回到顶部。
- 提供 `starreport_templates`、`starreport_template_info`、`starreport_start`、
  `starreport_write_section`、`starreport_add_section`、`starreport_set_sources`、
  `starreport_status`、`starreport_list_reports`、`starreport_export` 九个工具。
- `starreport_export` 可同时生成 HTML、可编辑 DOCX 和可编辑 PPTX。可先把 StarMemory 检索到的
  文档标题、链接和说明放入报告来源。修复 Word/PPT 导出仍显示 `**` 等 Markdown 字面符号的问题；
  DOCX 是真正的段落/表格，PPTX 是原生文本框，可用 Word/PowerPoint 或 python-docx/pptx 编辑。
- 模板和报告默认保存在本机 `~/.starreport`，不需要额外插件或联网。
- 包内附带适配好的 OpenReports Strategy Report 示例模板（MIT，保留署名），可直接上传。
- 安装：`dsh plugin --profile web add ./local-dsh-starmemory-report-0.2.5-dsh0.2.tgz`。
  说明见包内 `README.md`。
- StarReport 安装包 SHA-256：`7aa819e32e974c0606647d05f2dba0db77d3149c9f45c13a719218ac9bd75e98`

## 升级步骤

### WeKnora 服务端

1. 拉取本仓库 `main` 并重新构建服务端与前端。
2. 启动时执行数据库迁移：
   - PostgreSQL：`migrations/versioned/000148_departments.up.sql` → `000149_tenant_api_key_owner.up.sql` → `000150_knowledge_feedback.up.sql` → `000151_knowledge_candidates.up.sql`
   - SQLite：`migrations/sqlite/000062_departments.up.sql` → `000063_tenant_api_key_owner.up.sql` → `000064_knowledge_feedback.up.sql` → `000065_knowledge_candidates.up.sql`
3. 在 **系统管理员 → 部门管理** 中建立部门树，导入名单；已有共享空间用“编辑部门 → 共享空间”完成关联。
4. 让每个用户用自己的登录账号重新创建 API Key，并将新 Key 填回 DSH 设置；旧 Key 仍是租户级身份。平台型 API Key 的合成身份没有部门关系，不会带出部门共享空间。
5. DSH 0.2 用户安装 StarReport 报告插件（见上方安装包）。报告写入 `~/.starreport` 目录。

### DSH 0.2.x 插件

内网环境可直接使用仓库里的离线包：

```sh
dsh plugin --profile web add ./local-dsh-weknora-visual-0.7.0-dsh0.2.tgz
dsh web
```

安装包 SHA-256：`e20af94d171a49e87ad57f95795e2cca97f27f4a3d8a4abcda38f274daacd4a0`

安装后打开 **设置 → StarMemory 知识库**，填写 WeKnora 服务地址与 API Key，然后点击“测试连接并拉取知识库”。

插件声明 `engines.dsh: ^0.2.2-rc.5`，已在 DSH `0.2.2-rc.5` 和 `0.2.3-alpha.4` 实测加载。DSH 0.3.0 / 0.4.0 请使用社区上游 0.7.x，不要使用本兼容包。

## 验证

- 后端部门、身份桥接、反馈/候选 Go 测试通过（含部门层级、名单导入、关联已有空间、共享智能体、Key 归属身份与知识反馈）。
- 前端 `vue-tsc` 类型检查、i18n 和 settings route 测试通过。
- 插件 40 项 Node 测试通过。
- 在临时安装的 DSH `0.2.2-rc.5` 和 `0.2.3-alpha.4` 中确认 WeKnora 侧栏、工作台与设置页可加载；品牌已显示为 StarMemory。

## 已知限制

- 部门的增删改、名单导入和共享空间绑定仍在 WeKnora 主站维护，DSH 插件只同步权限结果。
- 仅支持整个共享空间关联给部门；按单个知识库连同引用智能体拆分迁移的向导未实现。
- DSH 插件中 `/weknora*` 命令和 `weknora_*` 工具名是兼容标识，未随显示名改为 StarMemory。
- 共享智能体列表的同步依赖 API Key 拥有 `manage_spaces` 或 full-access 权限。

## 本次提交

`db4ac78` → `39bc957` → `1735cd0` → `86f1e48` → `bd70e22` → `a4959ce` → `279b3f6`

- 部门树、部门共享空间与名单导入
- 关联已有共享空间、部门成员继承共享智能体
- DSH 0.2.x 可视化插件及部门共享空间同步
- StarMemory 显示品牌与普通回答“存入知识库”操作
- 0.6.3：内置知识沉淀（无需 dsh-mnemon）
- 0.7.0：API Key 用户身份绑定、沉淀候选审核、知识反馈、快搜模式
- 0.2.5 StarReport：点小节标签后编辑框自动滚入视野并聚焦；0.2.4：刷新保留滚动；0.2.3：右侧编辑、自动切换、Word/PPT 导出修复
