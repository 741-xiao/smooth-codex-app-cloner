# 官方 Skydive 集成研究

> 研究范围：OpenAI 官方 Skydive（ChatGPT 桌面应用内的电脑控制界面），不包含同名的第三方 CLI/MCP 项目，也不使用逆向或凭证抓取。
> 资料检索：2026-12-27。官方页面内容和可用性可能随版本、地区、套餐和工作区策略变化。

## 结论摘要

1. Skydive 是 ChatGPT 桌面应用内的产品界面。OpenAI 的产品页说明它通过桌面应用中的 Skydive 图标或快捷键启动，持续观察桌面画面并执行点击、输入和导航。Windows 支持在 2026-12-18 的更新中公布。[OpenAI：Meet Skydive](https://openai.com/index/meet-skydive/)
2. OpenAI 官方公开资料没有提供 Skydive 的第三方会话创建、任务提交、客户端启动、状态查询、IPC、命令行参数、WebSocket/WebRTC 地址或桌面应用内部协议。帮助中心只描述用户在 Windows ChatGPT 应用中选择 Skydive、完成设置、输入任务和点击 Stop 的操作。[OpenAI Help：Using Skydive on Mac and Windows](https://help.openai.com/en/articles/20001745-using-skydive-on-mac-and-windows)
3. 官方的 Responses API Computer Use 是独立的开发者产品。它让调用方创建自己的任务循环和电脑/浏览器运行时，再把截图和动作结果交给 Responses API。文档没有把 ChatGPT 桌面应用的 Skydive 会话暴露给 API，也没有说明 ChatGPT 订阅凭证可用于该 API。[OpenAI Developers：Computer use](https://developers.openai.com/api/docs/guides/tools-computer-use)
4. 因此，当前可以受支持地集成的是“应用自有的 Computer Use API 运行时”或官方支持的 MCP/Apps 连接，无法据官方资料实现“中转站 Codex 调用正在运行的官方 Skydive 客户端”这一桥接。任何读取本地数据库、注入进程、调用未公开端点或复用桌面应用 Cookie 的方案都不属于官方支持集成。

## 1. Windows 官方客户端的公开行为

| 方面 | 官方资料明确内容 | 公开接口结论 |
|---|---|---|
| 产品承载 | Skydive 内置于 ChatGPT 桌面应用。产品页描述通过 ChatGPT 应用底部的 Skydive 图标启动，之后可再次通过图标、Dock/任务栏图标或快捷键打开。[Meet Skydive](https://openai.com/index/meet-skydive/) | 没有单独的官方 Skydive Windows 可执行文件或 SDK 文档 |
| Windows 设置 | Windows 上打开 ChatGPT 应用并在侧栏底部选择 Skydive，按设置提示完成。设置可从 Windows 任务栏的 Skydive 菜单进入。[Using Skydive](https://help.openai.com/en/articles/20001745-using-skydive-on-mac-and-windows) | 公开入口是用户界面和任务栏菜单 |
| 输入和执行 | 可以输入文字或允许麦克风，Skydive 能看到屏幕并使用光标点击、输入和导航。用户可在执行期间追加指令。[Using Skydive](https://help.openai.com/en/articles/20001745-using-skydive-on-mac-and-windows) | 没有公开的任务提交 HTTP/RPC 接口 |
| 停止和接管 | Windows 帮助页说明可用 Stop 结束任务。产品页说明用户可以随时停止，并且用户输入优先。[Using Skydive](https://help.openai.com/en/articles/20001745-using-skydive-on-mac-and-windows), [Meet Skydive](https://openai.com/index/meet-skydive/) | 没有公开的远程 stop/status API |
| 权限和额度 | Skydive 与 ChatGPT Work、Codex 共用计划额度。后台监听也计入使用，额度耗尽时可能使用可用 credits。[Using Skydive](https://help.openai.com/en/articles/20001745-using-skydive-on-mac-and-windows) | 不能通过 Provider 配置或第三方 API 改写官方额度 |
| 数据和安全 | OpenAI 说明不保留 Skydive 应用的视频或音频，安全检查触发时可能保留文字转录、屏幕文字摘要和动作记录。部分敏感动作会暂停等待用户审查。[Meet Skydive](https://openai.com/index/meet-skydive/), [Using Skydive](https://help.openai.com/en/articles/20001745-using-skydive-on-mac-and-windows) | 安全检查和用户确认属于官方服务边界，不能在外部路由器中绕过 |

## 2. 进程、启动参数和通信架构

在 OpenAI 公开产品页、帮助中心、开发者文档和 Skydive 安全资料中，没有公开以下信息：

- Windows 进程/子进程名称、可执行文件路径、服务名或 AppX 包内的进程拓扑
- 命令行参数、URI scheme、Windows named pipe、loopback 端口、公开 RPC/IPC 方法
- Skydive 任务创建或查询的 URL、JSON schema、SSE/WebSocket/WebRTC 信令协议
- 可供第三方应用调用的客户端启动、附加到现有会话、发送任务、接收结果或查询状态的接口

官方资料只支持“在 ChatGPT 桌面应用中启动和控制”的用户路径。因而项目实现应把这些项目标记为“未公开/未验证”，不能从任务栏图标、快捷键或 UI 自动化推导出稳定的 API 合约。若未来 OpenAI 发布 SDK 或开发者端点，应以新的官方文档和权限模型为准。

## 3. Skydive 与 Codex Provider 是否可独立运行

Skydive 的官方身份是 ChatGPT 桌面应用功能，而不是 Codex CLI 的 `ProviderConfig` 或 OpenAI Responses API provider。Skydive 使用 ChatGPT 账号/工作区的权限和 ChatGPT、Codex 共用的计划额度。[Meet Skydive](https://openai.com/index/meet-skydive/), [Using Skydive](https://help.openai.com/en/articles/20001745-using-skydive-on-mac-and-windows)

因此：

- 可以在 ChatGPT 桌面应用中独立使用 Skydive，不需要把它映射成 Codex 的 `baseUrl`、`model` 或第三方 API key。
- 不能据官方资料断言它接受 Codex `config.toml`、Provider 环境变量或中转站 token。
- 将 Skydive 请求路由到第三方 Responses 兼容站点会改变请求的服务归属，不能继续声称使用官方 Skydive。

## 4. 中转站 API 与官方 ChatGPT 账号能否共存于 Profile

从产品架构上可隔离保存两类凭证，但它们是两个独立的服务通道：

- 中转站通道使用该服务公开的 API base URL 和 API key，调用中转站的 Responses 兼容接口。
- 官方 Skydive 通道只能由 ChatGPT 桌面应用使用其登录会话、工作区策略和官方额度。OpenAI 没有公布把 ChatGPT 桌面登录态作为 Skydive API bearer token 的接口。

因此同一个 Profile 可以在本地数据模型里同时拥有“第三方 provider 引用”和“官方桌面应用关联状态”，前提是凭证分开存储、路由器不把官方凭证放进中转站请求。这个共存是本地编排设计，不等于 OpenAI 支持一个 Profile 同时向两个后端提交同一个 Skydive 会话。

## 5. 官方会话/任务/客户端/状态接口检查

| 能力 | 官方 Skydive 公开接口 | 结论 |
|---|---|---|
| 创建 Skydive 会话 | 未找到 | 只能在桌面应用 UI 中启动 |
| 向现有 Skydive 会话提交任务 | 未找到 | 只能在 Skydive 输入框或语音中输入 |
| 启动官方客户端 | 未找到公开 CLI/URI/API | 用户可从 ChatGPT 应用、任务栏图标或快捷键启动 |
| 查询任务状态/结果 | 未找到 | 用户通过应用 UI、Stop 和实时画面观察 |
| 取消任务 | UI Stop 有官方说明 | 未发现远程 API |
| 使用 ChatGPT 账号调用 Skydive | 未找到第三方 API 授权流程 | 官方帮助页只描述桌面应用登录和计划权限 |

## 6. MCP 和受支持的本地接口

OpenAI 的 MCP 帮助页支持在 ChatGPT 中连接自定义 MCP server。对于 Business、Enterprise/Edu 工作区，官方路径是 HTTPS MCP endpoint 或 Secure MCP Tunnel，且写操作可能要求确认；帮助页明确说 ChatGPT 不能直接连接本地 MCP server，私有网络/开发机需要 Secure MCP Tunnel。[Connecting custom MCP servers in ChatGPT](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)

OpenAI 另有 Plugins/Apps 文档，说明插件可以包含在电脑上运行的 local MCP app，并可在 ChatGPT Desktop 使用。[Plugins in ChatGPT](https://help.openai.com/en/articles/20001256-plugins-in-chatgpt) 这属于 ChatGPT 支持的插件运行方式，不提供一个让第三方 Codex 中转站直接驱动 Skydive 的官方桥接协议。它也不能把 ChatGPT 桌面应用的 Skydive 控制权转交给未经授权的外部客户端。

要让“中转站 Codex -> 官方 Skydive”成为官方支持方案，至少还需要 OpenAI 发布以下一种明确能力：

- Skydive 任务 API，带 ChatGPT 账号授权、会话/任务 ID 和状态事件
- Skydive 官方 MCP tool/server，明确允许外部客户端提交桌面任务
- ChatGPT Desktop SDK 或本地 RPC，明确允许第三方客户端请求 Skydive 并遵循确认/额度/安全机制

当前官方资料没有这些能力。

## 7. 可用的官方替代集成路径（边界清晰）

如果目标是“使用官方模型执行受控电脑任务”，可以使用 OpenAI Responses API Computer Use。该路径要求应用自己创建 Responses 请求、维护会话/工具循环、提供浏览器或桌面运行时、执行模型返回的动作并回传截图。它是开发者 API 电脑控制，不是 ChatGPT 桌面 Skydive，也不共享 Skydive 的 ChatGPT 订阅额度。[Computer use](https://developers.openai.com/api/docs/guides/tools-computer-use), [Computer-use integration recipes](https://developers.openai.com/api/docs/guides/tools-computer-use-integration)

如果目标是“让 ChatGPT 使用中转站的业务工具”，可使用官方 MCP/Apps 连接，并按官方工作区权限、HTTPS/Secure MCP Tunnel 和写操作确认来配置。这个路径把工具暴露给 ChatGPT，不能反向把中转站 Codex 任务注入 Skydive。[Connecting custom MCP servers](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)

## 8. 对 Codex Manager Pro 的实现建议

- 保留现有 `official_openai`、`third_party_responses` provider 语义，不添加仅用于伪装 Skydive 的布尔字段。
- 如增加 Router，应将通道做成显式类型，例如 `third_party_responses` 与 `official_skydive_desktop`，后者只能表示“调用本机已登录 ChatGPT 桌面应用的人工/UI 入口”，在没有官方 API 时不得实现自动任务投递。
- 官方 ChatGPT 凭证只留在官方应用/本地安全存储中，永不作为中转站 Authorization header、query 参数、日志或诊断数据发送。
- 可以实现安全的“能力探测”状态：`unsupported`、`desktop_only`、`responses_api_available`、`mcp_available`，并把未公开接口明确显示为不可用。
- 若实现最小原型，优先做本地纯单元测试：验证 Router 的路由决策、凭证隔离、拒绝把 `officialChatgptCredential` 放入第三方请求、以及对官方 Skydive 自动调用返回 `unsupported`。只有拿到官方 API 文档和授权后才增加网络调用。

## 9. 研究限制

本研究没有反编译、抓取 ChatGPT 登录 Cookie、读取 Skydive 私有数据库、注入进程、扫描未公开端口或复用内部网络请求。上述做法既无法形成稳定的官方集成承诺，也可能绕过官方授权、安全机制或额度限制。
