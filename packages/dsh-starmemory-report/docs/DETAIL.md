# StarMemory 报告室

StarReport 是 DSH 0.2.x 的渐进式报告插件：聊天保留在中间，右侧是报告工作区；按小节写入，
HTML 页面实时更新；模板可在工作区上传；最后导出 HTML、DOCX 或 PPTX。

核心流程是 `starreport_start` → 多次 `starreport_write_section` → `starreport_export`。
详细说明见包内 [README](../README.md)。
