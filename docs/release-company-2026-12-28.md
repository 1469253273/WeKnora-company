# WeKnora 公司定制版发布说明

**发布日期：** 2026-12-28  
**Git tag：** `company-2026-12-28`  
**适用环境：** 公司内网（Windows DSH 0.2.x）  
**DSH 插件：** `local-dsh-weknora-visual-0.6.2-dsh0.2.tgz`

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

### 4. 与 dsh-mnemon 的知识沉淀组合

补充了 [`starmemory-dsh-mnemon.md`](../packages/dsh-weknora-visual-dsh0.2/docs/starmemory-dsh-mnemon.md)：使用 dsh-mnemon 的
Memory Space Provider 机制，把 StarMemory 知识库当作记忆空间，支持逐轮归档、
按轮召回和可选的模型整理。已在临时 DSH `0.2.2-rc.5` 安装
`dsh-mnemon@1.0.8` 与 `dsh-mnemon-weknora@0.4.7` 并确认“记忆系统”能加载。
文档同时给出 0.2.x 的 Provider 登记补丁和 WeKnora Provider 连接字段。

## 升级步骤

### WeKnora 服务端

1. 拉取本仓库 `main` 并重新构建服务端与前端。
2. 启动时执行数据库迁移：
   - PostgreSQL：`migrations/versioned/000148_departments.up.sql`
   - SQLite：`migrations/sqlite/000062_departments.up.sql`
3. 在 **系统管理员 → 部门管理** 中建立部门树，导入名单；已有共享空间用“编辑部门 → 共享空间”完成关联。
4. 如果 DSH 使用租户 API Key 来读取部门共享空间，请确保该 Key 在服务端映射到的租户 owner 用户也在部门名单中。平台型 API Key 的合成身份没有部门关系，不会带出部门共享空间。

### DSH 0.2.x 插件

内网环境可直接使用仓库里的离线包：

```sh
dsh plugin --profile web add ./local-dsh-weknora-visual-0.6.2-dsh0.2.tgz
dsh web
```

安装包 SHA-256：`7dd81558f89f0ac6e352eb8d11f2612883acaa2613c63e0d07d8c172c105511e`

安装后打开 **设置 → StarMemory 知识库**，填写 WeKnora 服务地址与 API Key，然后点击“测试连接并拉取知识库”。

插件声明 `engines.dsh: ^0.2.2-rc.5`，已在 DSH `0.2.2-rc.5` 和 `0.2.3-alpha.4` 实测加载。DSH 0.3.0 / 0.4.0 请使用社区上游 0.7.x，不要使用本兼容包。

## 验证

- 后端部门相关 Go 测试通过（含部门层级、名单导入、关联已有空间、共享智能体）。
- 前端 `vue-tsc` 类型检查、i18n 和 settings route 测试通过。
- 插件 36 项 Node 测试通过。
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
