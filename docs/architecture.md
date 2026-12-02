# 历史源码检查与独立应用架构

检查日期：2026-12-01。四个仓库均下载固定提交，提交和资源地址见 `references/sources.json`；不是下载它们的当前主分支。检查覆盖各仓库的依赖、入口、会话/消息组件、执行与文件链路及许可；并未声称逐行人工审计全部历史构建包。

## 历史仓库

| 仓库 | 固定版本 | 实际结构与发现 | 处理 |
| --- | --- | --- | --- |
| chatbot-ui | `863d8d8`，2023-03-31 | Next 13.2.4、React 18.2、TS 4.9、Tailwind 3、OpenAI SDK 3；Chat / ChatInput / ChatMessage；浏览器保存对话与 Key，API routes 代理模型 | 主要交互、结构与色彩开发参考；不在正式应用保留历史 Key 输入和旧 Next 运行时 |
| chatgpt-source-watch | `00cab3d`，2023-07-07 | orig / unpacked / CHANGELOG；7 月 7 日多个构建记录；并非完整可独立启动的官网源码 | 仅研究组件词汇和历史证据；不执行或复制官方 bundle |
| gpt-code-ui | `82dbd1d`，2023-07-29 | Flask + Vite/React；消息桥接到 Jupyter kernel，上传与工作区下载；存在 subprocess 启动本机内核、dangerouslySetInnerHTML 渲染输出 | 借鉴文件/工作记录交互；正式执行交给托管沙箱或独立 Docker 容器 |
| librechat | `ffcfb69`，2023-03-15 | 当时称 ChatGPT Clone；client React/Redux、webpack、Tailwind；api 后端；Landing 中经典三栏，另有 mobile.css 和 ThemeContext | 首页内容、响应式和主题的备用历史参考 |

用户未给出已有本地路径，确认新建独立项目后获取以上版本。chatbot-ui 的历史位于 `legacy` 分支，`main` 的日期查询为空；LibreChat 已迁移到 LibreChat-AI 组织。gpt-code-ui 未指定精确日期，选择 2023 年 7 月末的最后提交，已在清单注明。

## 历史基准

将 chatbot-ui 复制到忽略的 `.baseline/`，只在副本中 `npm ci --ignore-scripts`。设置占位 Key 和回环不可达的 API Host，Playwright 仅替换 `/api/models` 的模型列表，未发送聊天请求。启动在 `127.0.0.1:3084`，英文路由 `/en`，待水合结束后保存真实截图。它是 3 月开源前端基准，**不是 7 月官方站的截图**。

沙箱首次禁止监听端口；获得执行权限后仅绑定回环地址。旧依赖没有进入正式应用。`npm run verify:archives` 用初始哈希校验全部 658 文件不变。

## 正式应用

本次采用独立 React/Vite 重建，而非逐文件保留 Next 13 应用。历史组件结构作为主要开发基础，服务端边界重写。此选择避免继续运行旧版路由、浏览器 Key 输入和本机内核执行，是对“以旧前端为基础”的现代化实现，并非已经完整升级历史仓库本身。

```mermaid
flowchart LR
  UI[经典 React 界面] -->|同源 HTTP / SSE| API[Express 授权与输入校验]
  API --> DB[(SQLite 会话与资源归属)]
  API --> DISK[私有文件缓存]
  API -->|服务端 Key| RESP[OpenAI Responses API]
  RESP --> PY[OpenAI 托管 Python 容器]
  API -->|受限函数调用| DOCKER[专用 Colima VM / 独立 Python 容器]
  GC --> DOCKER
  API --> TOOLS[有限白名单工具]
  GC[期限清理与删除重试] --> DB
  GC --> DISK
  GC --> RESP
```

| 模块 | 责任 |
| --- | --- |
| app/App.tsx | 会话控制器、历史栏、模型选择、输入、设置及商店 |
| app/components.tsx | 可复用对话框、首页、消息行和工作记录 |
| app/Markdown.tsx / FormattedText.tsx | 延迟加载 Markdown、数学、代码高亮；不启用 HTML 插件 |
| app/api.ts | 带 CSRF 的同源请求及 SSE 解析 |
| server/index.ts | Cookie / 私有密码 / Origin / Host / CSRF、接口、并发、超时、清理调度 |
| server/store.ts | SQLite、会话摘要令牌、归属约束、重启后的中断状态修正 |
| server/provider.ts | Responses 流式事件、真实工具代码/日志、容器与文件缓存、远端资源删除 |
| server/prompts.ts / prompts/ | 分模式提示词注册、2023-07-12 社区截取 Prompt、原文校验与现代工具兼容层 |
| server/docker-sandbox.ts / sandbox/ | 本地容器创建与拥有者验证、资源隔离、IPython RPC、超时销毁和文件提取 |
| server/plugins.ts | 严格参数的单位换算和世界时钟；无 eval / shell / 任意 URL |
| shared/types.ts | 前后端共有的数据结构 |

会话创建时固定真实模型映射，防止后端配置变更悄悄改变既有会话。普通多轮使用前一成功 Response 的 ID；失败分支或容器重置时以已保存的文本历史重建上下文。工作代码与结果不从模型普通文本中猜测或标记。

第三方网关可显式配置 `RESPONSES_STATE_MODE=stateless`：不发送 `previous_response_id`，每轮重放本地文本历史；插件工具循环附带本轮函数调用及对应的 `function_call_output`，不丢失原始请求。此模式使用 `store=false`，不把响应加入远端已存储 Response 的删除队列。默认 `stateful` 行为保持不变。

Code Interpreter 首轮使用 `container: {type: 'auto', file_ids: [...]}`。工具事件提供 container_id 后同会话复用；新上传通过 Containers Files API 附加。文件引用与容器文件列表经受限下载缓存，再映射到拥有者受控的 `/api/files/:id`，不会把上游 Key、文件 URL 或宿主路径交给浏览器。

每会话独立托管容器；重新生成、编辑早期消息时重置容器，避免保留未来分支变量。容器过期需要用户明确点击重置，恢复文本与仍存活的上传；不会声称可以恢复已经丢失的 Python 对象。

## 已落实的安全边界

- Node 应用没有模型代码执行器，不调用宿主 Python、shell 或 Docker；开发/测试脚本中的进程调用仅用于构建、参考资料解包和隔离测试服务。
- 服务端密钥、独立私有入口密码、随机 Cookie 会话和数据库拥有者检查；所有写请求校验 CSRF，跨来源与不匹配的 Host 被拒绝。
- 文件白名单、大小与会话总量限制、每次一个上传、并发限制、执行请求等待超时、访问校验、到期清理。磁盘路径仅由 UUID 构造。
- Markdown 不接受原始 HTML；外部图片不自动加载；数学渲染关闭 trust；下载响应限制可内嵌类型。
- 正式依赖固定版本及 lockfile。KaTeX 传递依赖统一到已修复版本，审计报告记录当日结果，不保证未来没有新公告。

## 尚未实现或实证的边界

真实 Key 下的远端调用、图表与文件端到端、实际自然过期和上游删除重试尚未验收。HTTP 中断不等于停止远端容器 CPU；文档和 UI 有说明。多用户账号、跨设备登录、磁盘加密、分布式锁、多实例共享存储、Docker Python 沙箱不在本版实现中。单进程并发锁不能直接扩展到多副本部署。

本地执行器的上传不经过模型网关的 Files API。原上传保存在授权的私有缓存；生成前复制进聊天独立容器。Python 的代码、stdout、异常和文件变化由真实 kernel 返回，模型再收到对应函数结果。具体边界见 [本地 Docker 说明](local-docker.md)。
