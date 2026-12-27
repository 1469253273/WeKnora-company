# StarMemory × dsh-mnemon：知识沉淀接入说明

## 结论

StarMemory 插件里已经有**手动知识沉淀**：每条已完成的助手回答都有
「存入 StarMemory 知识库」按钮，可以选择目标知识库、改标题，再保存为
Markdown 笔记。

如果要的是 dsh-mnemon 那种**自动归档、按轮召回、可选模型提炼**，不建议把
一整套记忆引擎复制进 StarMemory 插件。合适的方式是使用 dsh-mnemon 的
**Memory Space Provider（记忆空间 Provider）** 接口：把 StarMemory 的知识库
作为 dsh-mnemon 的一个记忆空间。

社区里已有现成的 MIT 整合套件 `dsh-mnemon-weknora`，它把 dsh-mnemon、
WeKnora Provider、逐轮归档、召回和可选整理串在一起。本说明按 0.2.x 的实际
安装路径补充注意事项，不另造一个不兼容的记忆存储。

## 已做的验证

在临时环境用 DSH `0.2.2-rc.5`、Node `24.21.0` 安装并启动：

```sh
dsh plugin --profile web add dsh-mnemon@1.0.8 dsh-mnemon-weknora@0.4.7
```

结果：

- dsh-mnemon 与 WeKnora 套件均能激活，侧栏出现「记忆系统」。
- 「记忆空间 → 记忆 Provider」在手工补齐 Provider 清单后出现 **WeKnora** 项
  （0/10 已启用）。
- 这是安装/加载验证；没有在测试环境接真实 StarMemory 服务做完整读写和模型
  整理验证。

## 安装（DSH 0.2.x）

在可访问 npm 的机器上安装。**如果使用 npmmirror，可能还拿不到本套件要求的
`dsh-weknora-panel@0.3.4` / `dsh-weknora-journal@0.6.0`；此时请使用 npm 官方源。**

```powershell
$env:npm_config_registry = 'https://registry.npmjs.org'
dsh plugin --profile web add dsh-mnemon@1.0.8 dsh-mnemon-weknora@0.4.7
```

安装后确认 profile 的 `dsh.profile.bundles` 中同时有 `dsh-mnemon` 与
`dsh-mnemon-weknora`，然后重启 `dsh web`。不要在 profile 里重复添加套件的
子包；`dsh-mnemon-weknora` 已经包含它们。

### 0.2.x 的 Provider 登记补丁

在 0.2.2-rc.5 的实测中，`dsh-mnemon-weknora@0.4.7` 的自动 Provider 登记没有
让 WeKnora 出现在记忆空间列表里。确认「记忆空间 → 记忆 Provider」没有
WeKnora 时，在 `%USERPROFILE%\.dsh\profiles\web\cordis.patch.yml`
（macOS 为 `~/.dsh/profiles/web/cordis.patch.yml`）追加下面的 provider
清单，再重启 DSH。这里必须写完整清单，因为 patch 是整块替换 config。

```yaml
- id: mnemon-source-memory-spaces
  config:
    providers:
      - use: dsh-mnemon-provider-mnemon-native
        instanceId: mnemon-native
      - use: dsh-mnemon-provider-openviking
        instanceId: openviking
      - use: dsh-mnemon-provider-honcho
        instanceId: honcho
      - use: dsh-mnemon-provider-mem0
        instanceId: mem0
      - use: dsh-mnemon-provider-hindsight
        instanceId: hindsight
      - use: dsh-mnemon-provider-holographic
        instanceId: holographic
      - use: dsh-mnemon-provider-retaindb
        instanceId: retaindb
      - use: dsh-mnemon-provider-byterover
        instanceId: byterover
      - use: dsh-mnemon-provider-supermemory
        instanceId: supermemory
      - use: dsh-mnemon-provider-weknora
        instanceId: weknora
```

## 连接 StarMemory

1. 在 DSH 打开 **记忆系统 → 记忆空间 → 记忆 Provider 配置**，找到 **WeKnora** 并启用。
2. 填写连接：
   - **Endpoint**：StarMemory 的 WeKnora API 根地址，例如 `http://starmemory:8080`（不要写前端 80 端口）。
   - **API Key**：在 WeKnora 中创建的 Key；用于知识库检索和写入，按需要授予检索/写入能力。
   - **Knowledge base ID**：作为记忆空间的那个知识库 ID；可逗号分隔多个。
   - `wikiPages`、`memoryItems` 可保留默认（2 / 0）。
3. 保存并启用该 Provider，再在记忆空间里创建/激活要使用的空间。

注意：`memory/items` 接口需要 full-access API Key；如果把 `memoryItems` 设为大于 0，
请确认所用的 Key 有对应权限。默认 `memoryItems: 0` 时主要走知识库检索与写入。

## 知识沉淀如何工作

安装这套组件后，dsh-mnemon 会提供独立于 StarMemory 插件 UI 的「记忆系统」：

- **`dsh-mnemon`**：记忆系统侧栏，管理运行时记忆、项目档案、记忆空间与「存入记忆」。
- **`dsh-mnemon-provider-weknora`**：把 StarMemory 的知识库当作记忆空间后端（检索、写入）。
- **`dsh-weknora-journal`**：逐轮记日记，按周期归档到 StarMemory 知识库；可选的每日
  “梦境整理”会调用 **DSH 当前模型**，把已结束的日记提炼后写入指定的知识库（默认关闭）。
- **`dsh-weknora-recall`**：每轮按问题从知识库召回少量内容并注入上下文。
- **`dsh-mnemon-source-journal`**：把对话账本作为一个可检索来源。
- **`dsh-weknora-panel`**：宿主机侧的反代和 API 路由，不提供新的侧栏 UI。

维护入口：

- 知识库范围、归档库 ID（archiveKbId）和蒸馏库 ID（digestKbId）在对应的
  DSH Mnemon / 记忆归档设置里填写。
- 手动沉淀仍可用 StarMemory 插件的「存入 StarMemory 知识库」按钮；dsh-mnemon 的
  「存入记忆」则可以把一条回复存成记忆空间的记忆或记忆条目。
- 两者共用同一个 StarMemory 服务，不复制、不迁移原知识库。

## 边界

- 这套整合套件是社区第三方 MIT 项目，不是 StarMemory 官方包；本仓库只记录和验证
  安装/兼容路径，不修改其内部存储协议。
- dsh-mnemon 的“自动整理”依赖 DSH 当前模型和真实预算；不开 `digestEnabled` 时，
  仍然可以通过逐轮日记归档做基础沉淀，且不会额外调用模型。
- DSH 0.3.0 及以上用社区上游 0.7.x 的 StarMemory 可视化插件；本说明对应的
  dsh-mnemon 版本组合是在 DSH 0.2.2-rc.5 上验证的。

参考：

- [dsh-mnemon](https://github.com/omdsh-dev/dsh-mnemon)
- [dsh-mnemon-weknora on npm](https://www.npmjs.com/package/dsh-mnemon-weknora)
- [dsh-mnemon 扩展开发文档](https://github.com/omdsh-dev/dsh-mnemon/blob/main/docs/zh-CN/development/extensions.md)
