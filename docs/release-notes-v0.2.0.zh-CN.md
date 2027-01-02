## v0.2.0 · 协作与工具

在左侧打开 **协作与工具**，可管理各个配置中的 Skills 和 MCP 服务，也可以让多个 Agent 在同一个 Git 项目中分工。

### 下载 Windows 版

| 处理器 | 安装版 | 便携版 |
| --- | --- | --- |
| Intel / AMD x64 | [下载 Setup](https://github.com/741-xiao/smooth-codex-app-cloner/releases/download/v0.2.0/smooth-Setup-0.2.0-x64.exe) | [下载 Portable](https://github.com/741-xiao/smooth-codex-app-cloner/releases/download/v0.2.0/smooth-Portable-0.2.0-x64.exe) |
| Windows ARM64 | [下载 Setup](https://github.com/741-xiao/smooth-codex-app-cloner/releases/download/v0.2.0/smooth-Setup-0.2.0-arm64.exe) | [下载 Portable](https://github.com/741-xiao/smooth-codex-app-cloner/releases/download/v0.2.0/smooth-Portable-0.2.0-arm64.exe) |

升级前请先结束正在运行的 Agent 任务并退出助手。安装版可运行对应架构的 Setup。便携版可保留原文件作为备份，再换用新版。无需卸载官方 Codex 或清除已有配置。

### 本次更新

- **Skills 与 MCP** 支持本地扫描、搜索、启停、依赖检查、配置对比和按条目同步。可从本地目录安装或更新 Skill，注册本地或 HTTP 服务，也可安装指定版本的公共 npm 包。
- **变更与恢复** 支持写入前预览、确认和逐次撤销。默认 Codex 配置与全局 Skills 仅作为读取来源。
- **多 Agent** 支持自定义角色、任务依赖、并发上限、独立 Git 工作树、审批、暂停、取消和重试。工作树以保存编排时的提交为起点，不会自动合并修改。

多 Agent 需要本机 Git、Codex CLI 和已授权的配置。执行任务可能产生模型费用。暂停单个任务会停止本次执行，恢复后在原工作树重新运行。详见[使用说明](https://github.com/741-xiao/smooth-codex-app-cloner/blob/v0.2.0/WORKSPACE.zh-CN.md)。

本次提供未签名的 Windows 包。ARM64 版本在 x64 上交叉构建，尚未在 ARM64 设备实测。下载后可用 PowerShell 的 `Get-FileHash` 对照 [SHA-256 校验清单](https://github.com/741-xiao/smooth-codex-app-cloner/releases/download/v0.2.0/SHA256SUMS-v0.2.0.txt)。普通用户只需下载一个对应的 EXE 文件。
