# Skydive 双通道原型

## 结论

官方 Skydive 是 ChatGPT Windows 桌面应用中的电脑控制界面。官方文档支持的用户流程是打开 ChatGPT、选择 Skydive、在界面中输入或说出任务，并由用户使用 Stop 或接管操作。官方没有发布第三方可调用的 Skydive 会话创建、任务投递、客户端启动 URI、任务状态查询、停止 API 或 MCP bridge。详细的一手资料见 [skydive-official-research.md](./skydive-official-research.md)。

因此本原型不会把内部进程、数据库、Cookie、WebRTC 或 loopback 端口当成稳定接口，也不会复用 ChatGPT 登录凭证调用中转站。

## 路由模型

`src/main/provider-router.ts` 提供两个显式路由。

| 路由 | 允许的 Profile | 传输 | 凭证边界 | 任务能力 |
| --- | --- | --- | --- | --- |
| `programming` | `third_party_responses`，包括订阅服务 Profile | OpenAI Responses 兼容中转站 | 只引用该 Profile 的 API key secret，不返回密钥 | 可继续走现有 Provider |
| `skydive` | `official_openai` + `chatgpt_account` | ChatGPT 官方桌面登录状态 | 不返回 API key，不产生 Authorization header | 桌面应用内可用，外部任务投递明确为 `unsupported` |

官方 Profile 不能被 `programming` 路由使用，中转站 Profile 不能被 `skydive` 路由使用。这样同一个管理器可以维护两种 Profile，凭证仍然完全隔离。现有 `ManagedProfile` 记录只有一个 Provider/Auth 组合，所以暂时不把两种凭证合并进同一条 Profile 记录。

`getDualChannelRoutes` 要求传入两个不同的 Profile ID，并返回两个不含密钥值的路由计划。它是双通道的最小可运行实现，不会把一个 Profile 的认证字段复制到另一个 Profile。

## 官方桌面入口

`skydive:open` 只接受官方 ChatGPT 账号 Profile，并调用已有的隔离 Profile 启动流程。它返回 `nextAction: "select_skydive_in_chatgpt"`，表示需要在官方应用 UI 中选择 Skydive。它不会注入任务、点击内部按钮、读取账号 Cookie 或绕过 Stop/额度确认。

`skydive:status` 返回本机是否检测到官方 ChatGPT/Codex 桌面客户端，并固定报告：

- `taskSubmission: "unsupported"`
- `taskStatusQuery: "unsupported"`
- `credentialIsolation: "enforced"`

## 本机观察记录

本机 Store 版客户端进程树包含 `ChatGPT.exe` 主进程和 Chromium renderer/utility 子进程。执行电脑控制时可见 `codex-computer-use-swift.exe --parent-pid <ChatGPT PID>`。Codex 安装目录还包含私有的 `@oai/sky` 运行时包和 `sky-window2-api.md`，其中描述窗口枚举、截图、点击、输入等内部电脑控制客户端能力。

这些观察结果只用于解释进程结构，不能作为外部集成协议。OpenAI 的公开页面没有承诺这个子进程的启动参数、IPC、命令格式或兼容性，因此原型不调用它。

## 验证

```powershell
npm run typecheck
npm run build
npm run verify:skydive-router
```

验证脚本会检查普通编程路由、官方 Skydive 路由、错误的凭证组合、返回对象中不存在 API key/access token，以及本机官方客户端检测结果。它不会使用真实密钥、发送真实任务或修改 ChatGPT/Codex 用户数据。
