# StarMemory 报告室（StarReport）· DSH 0.2.x 插件

逐节写作，页面上新完成的一节会立即出现。不是等整篇报告写完才渲染。

## 它做什么

- **渐进式报告，右侧工作区**：聊天始终留在中间。右边是 StarReport 报告工作区（和 Claude
  Artifacts 类似的分栏）：`starreport_start` 先创建带占位小节的骨架；每调用一次
  `starreport_write_section`，`report.html` 立即重新生成，右侧 iframe 约 1 秒内原地刷新。
  新报告或新一节写入时，工作区会自动展开；也可随时点击对话输入区旁的「报告室」按钮打开。
  同一报告内容更新时只在原文档里替换正文，不会重新加载 iframe，保留当前滚动位置。
- **模板库**：在面板上传 HTML、CSS、Markdown/TXT、DOCX 或 PPTX。支持多份同时留存。
  HTML 模板可以使用 `{{title}}`、`{{toc}}`、`{{content}}`、`{{updated_at}}` 占位符；
  没有 `{{content}}` 的 HTML 会复用其 `<style>`。DOCX/PPTX 会提取正文、幻灯片标题和主题色
  作为写作参考。
- **多格式导出**：`starreport_export` 会输出 HTML、可编辑 DOCX、可编辑 PPTX。PPTX 中每个
  小节生成一页（最多取 9 行摘要）；无须等全文写完即可导出当前版本。
- **右侧手动编辑**：点击任意小节 chip，在右侧工作区的文本框里改该节的 Markdown，点「保存并渲染」
  后会写回同一份报告并重新生成 HTML。改的是节正文（不是整页 HTML 标签）；模板决定版式。
  DOCX/PPTX 下载后是原生 OOXML，可用 Word/PowerPoint 继续编辑。
- **与 StarMemory 配合**：先在 StarMemory 知识库里检索，再把查到的标题、链接和说明传给
  `starreport_start` 的 `sources` 或 `starreport_set_sources`，报告自动生成「参考来源」段。
- **本地存储**：默认在 `~/.starreport/`；报告 JSON、HTML、导出文件和模板原件都在本机，
  插件没有外部网络请求。

## 用法

1. 安装并重启 DSH 0.2.x 后，对话输入区旁出现 **报告室** 按钮；点击它会把报告工作区打开在
   对话右侧（不会把聊天替换掉）。也可以在右侧栏引导页选择「StarMemory 报告室」。
2. 在工作区的「模板库」上传 1–5 份模板。
3. 对助手说：*「用公司报告模板做一份 2026 年 Q4 分析，先建框架再逐节写。」*
4. 助手会按顺序调用：

   ```
   starreport_templates
   starreport_template_info
   starreport_start { title, kind: 'report'|'slides', templateIds, sections }
   starreport_write_section { reportId, sectionId, markdown }   ← 每写一节，立即刷新
   starreport_write_section { reportId, sectionId, markdown }   ← 再写下一节
   starreport_export { reportId, formats: ['html','docx','pptx'] }
   ```

5. 右侧工作区会显示当前报告的进度、节状态和实时页面；可下载 HTML/Word/PowerPoint。

包内附一份已适配 `{{title}}` / `{{content}}` 的示例模板：
[`templates/strategy-report.html`](templates/strategy-report.html)，来自 MIT 许可的
[OpenReports Strategy Report](https://github.com/lukassem1/OpenReports)（署名和许可见
`templates/NOTICE.md`、`templates/LICENSE.OpenReports`）。

## Agent 工具

| 工具 | 用途 |
| --- | --- |
| `starreport_templates` | 列出模板及短摘要 |
| `starreport_template_info` | 读取一份模板的摘要、提纲、颜色和占位符信息 |
| `starreport_start` | 用标题、类型、大纲、模板和来源创建报告 |
| `starreport_write_section` | 写入/修订一个小节；立即重新生成 HTML |
| `starreport_add_section` | 研究过程中补充一个新小节 |
| `starreport_set_sources` | 更新参考来源 |
| `starreport_status` | 查看进度、节 ID、下一节 |
| `starreport_list_reports` | 找回已有 reportId |
| `starreport_export` | 导出 HTML/DOCX/PPTX |

## 安装

```sh
dsh plugin --profile web add ./local-dsh-starmemory-report-0.1.0-dsh0.2.tgz
```

也支持放在项目目录中以本地路径安装。装载后会注册 `StarMemory 报告室` 侧栏入口和
`/api/starmemory-report/api` 同源路由（模板上传、状态轮询、下载）。

## 已知边界

- 上传的 HTML/CSS 样式会用于 HTML 页面；DOCX/PPTX 模板只抽取文字结构与主题色，不能保证
  像素级套用原生母版。要使用公司 PPTX 原生母版，可另外使用 `dsh-ppt` 做最终演示稿精修。
- HTML 的 Markdown 块支持标题、段落、加粗/斜体/行内代码/链接、列表、引用、表格、代码块和
  分隔线。复杂的 LaTeX、图表脚本不执行。
- 预览 iframe 使用空 `sandbox`，模板中的脚本不会执行。
- 报告 HTML/Word/PPT 都保存在本机 `~/.starreport`；无云端同步。

## 测试

```sh
npm test
```

本包当前 4 项 Node 测试：模板与渐进渲染、Markdown 块解析、真实 DOCX/PPTX 导出、agent 工具链路。
