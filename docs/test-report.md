# 验证报告

日期：2026-12-01。目录：`<项目根目录>`。独立分支：`revival/july-2023`。所有服务仅使用回环地址；未注册 Sites 项目、未推送远端、未公开部署。

## 本地 Docker 解释器修复与真实验收（最新）

用户报告的上传错误已定位为网关 `/files` 与 `/containers` 返回 HTTP 404；并非上传成功后 Python 失败。探针只上传自建微型 CSV，未发送用户文件，记录见 `output/upload-provider-diagnostics.json`。按用户选择安装 Docker CLI / Colima，专用 profile 为 `july2023-revival`，禁用宿主目录共享；未改变 Mac 网络连接或全局 Docker context。修复了该虚拟机初始 `/etc/resolv.conf` 的失效链接。

服务端已使用 `CODE_EXECUTOR=docker`，Code Interpreter 模型映射为 `deepseek-v4.1-flash-1017`，普通 GPT-4 / GPT-3.5 映射保持用户配置。上传由本地接收，生成时才复制进每聊天独立 Python 容器；模型通过 Responses function calling 调用真实 `python` 函数。该网关会省略空 `annotations` 字段，已补兼容并加入回归测试。

| 验收 | 结果与证据 |
| --- | --- |
| TypeScript / Vite | 通过，`output/docker-build.log`；Markdown 分包体积提示仍在 |
| 完整回归（含真实 Docker） | 10 项通过、0 失败、0 跳过，`output/docker-all-tests.txt` |
| 真实容器运行 | CSV 和为 10，内存续轮为 17，PNG 签名字节和 CSV 内容通过，真实 ZeroDivisionError；`output/docker-runtime-checks.json` |
| 资源隔离与生命周期 | inspect + 容器内探针验证非 root / 无 bind / 无 Key 和 socket / 网络阻断；不同聊天变量与文件隔离、拥有者拒绝、空闲过期、取消和独立超时销毁通过；`tests/docker.test.ts` |
| 已配置网关与真实 Python | 文件上传 HTTP 201；模型实际调用 Python；CSV / PNG 下载、续轮变量、真实 traceback、跨 Cookie 文件 404、Reset 后原文件恢复与旧变量丢失均通过；`output/docker-gateway-live.json` |
| Playwright 真实页面 | 10 项断言通过：工作折叠、实际结果、位图渲染、CSV 下载、异常、运行后端、上传 201、无错误横幅、移动图片与无水平溢出；`output/playwright/docker-ui-checks.log` |

真实截图为 `docker-real-work.png`、`docker-real-chart-desktop.png`、`docker-real-chart-mobile.png`、`docker-upload-success.png` 和 `docker-backend-settings.png`，均在 `output/playwright/`。`docker-browser-result.csv` 是浏览器下载的真实结果。它们与旧的 fixture 截图区分，不使用合成 Python 输出。为浏览器复核保留的测试 Cookie 位于忽略的 `.auth/`，不会进入交付包。

新解释器使用网络关闭、只读根、资源受限的独立容器；执行超时和取消销毁整个容器。原历史 Prompt 摘录与哈希未变，本地工具和自动预览说明作为兼容层追加。安装和限制见 [本地 Docker 说明](local-docker.md)。

新 Python 依赖已核对 PyPI 官方漏洞数据，并升级有公告的 Pillow、pypdf 和基础镜像 pip；最终版本与审核范围见 `output/docker-python-packages.json`、`output/docker-python-audit.json`。这不是 OS 镜像或无漏洞证明。

本次真实网关试验未覆盖所有上传类型、长时自然空闲、Docker 守护进程突然失联或宿主重启。空闲回收的实际删除路径以调整 last-used 时间触发，未声称等待了完整 20 分钟。应用 Compose 和私有 HTTPS 仍未验收；本地解释器仅按主机 Node + Colima VM 运行。以下章节是此前阶段记录，未执行的项目不再覆盖上述最新验收结论。

## 本次网关配置与真实聊天验证

已将用户提供的地址、Key 和两款模型映射写入仅服务端可读的 `.env`（权限 600，Git 忽略），并重启 localhost 服务。模型列表查询确认两款模型存在；随后通过实际应用验证 `glm-5.3-flash` 和 `deepseek-v4.1-flash-1017` 的首轮及续问，四次请求均完成并返回预期测试短词。临时测试会话均已删除。不含 Key 的记录见 `output/gateway-config-live.json`。

初次续问收到提供商的 HTTP 400 / `RESPONSES_FEATURE_NOT_SUPPORTED`，明确不支持 `previous_response_id`。新增显式 `RESPONSES_STATE_MODE=stateless` 配置，使用本地历史重放后真实续问通过；默认官方接口方式保持 `stateful`。回归测试为 **9 项通过、0 失败**，新增测试使用会拒绝 `previous_response_id` 的协议夹具，覆盖普通多轮与插件调用/结果配对。证据：`output/gateway-config-build.log`、`output/gateway-config-tests.txt`。

此次只验证普通聊天，没有调用 Python、文件上传或容器接口；Code Interpreter 的模型映射保留原值，其真实执行能力仍未验收。以下章节保留此前各阶段的原始验证范围。

## 本次历史 Prompt 接入验证

新增 2023-07-12 Code Interpreter 摘录、分模式注册与历史 LaTeX 兼容后，最新构建通过（`output/prompt-integration-build.log`），完整 Node 测试为 **8 项通过、0 失败**（`output/prompt-integration-tests.txt`）。最新依赖审计为 0 条已知漏洞（`output/prompt-dependency-audit.json`）。

独立 Playwright 会话对本次改动执行 **5 项断言并通过**：代码模式显示历史 Prompt 名称、历史行内/块公式渲染、金额不被吞入公式、代码保留括号字面量、普通聊天保留独立提示词。证据见 `output/playwright/prompt-checks.log`、`prompt-profile-code.png`、`prompt-math-fixture.png`。公式页面使用明确标记的合成响应，不代表模型或 Python 真执行。

下载目录里的源 README 校验未变。Docker 的构建与运行阶段均已加入 prompts 文件，但没有 Docker 运行证据。现有 3083 服务由用户运行，本次验证使用隔离实例，未中断该进程；需重启现有服务加载新模块。以下是首版验证记录，保留其原始证据与范围。

## 结果

| 检查 | 实际结果 | 证据 |
| --- | --- | --- |
| TypeScript 严格类型检查 + Vite 生产构建 | 通过 | `output/build.log` |
| Node 单元 / 集成测试 | 4 项通过，0 失败；约 2.25 秒 | `output/tests.txt` |
| 正式生产构建的桌面/移动 UI | 11 项断言通过 | `output/playwright/ui-checks.log` |
| 合成协议实例的浏览器消息流 | 7 项断言通过，另执行工作折叠与 Regenerate | `output/playwright/fixture-checks.log` |
| npm 全量依赖审计 | 0 条已知漏洞 | `output/dependency-audit.json` |
| npm 生产依赖审计 | 0 条已知漏洞 | `output/dependency-audit-production.json` |
| 历史原件 SHA-256 | 658 文件未变化 | `output/archive-verification.log` |
| 安装 / 参考下载 / live smoke 脚本语法 | sh / node 语法检查通过 | 实际执行 `sh -n` / `node --check` |
| 真实模型 / Python smoke | **未执行**：未配置 API Key，脚本以 NOT RUN 结束 | `output/live-smoke.log` |
| Docker 镜像 / Compose 启动 | **未执行**：本机无 Docker 命令 | 提供待验证配置，未宣称部署成功 |

构建仍报告一个超过 500 kB 的延迟 Markdown 模块；首页 JS 约 259 kB，代码/数学模块约 604 kB，gzip 分别约 82 / 184 kB。这是体积提示，构建退出成功。npm 审计只代表当日数据库中的已知公告，不是无漏洞证明。

## 接口测试范围

`tests/protocol.test.ts` 启动独立的本地合成上游与临时 SQLite 数据目录，经过真实 HTTP / SSE 和实际 OpenAI SDK 解析，覆盖：

- 跨浏览器会话访问聊天和文件返回 404，写请求缺少 CSRF 或带外部 Origin 被拒绝。
- GPT-3.5 标签拒绝 Beta 模式；文件大小、扩展名、所属聊天校验。
- 原始上传进入上游 Files API，Code Interpreter 请求正确携带 auto container、file_ids 与 outputs include。
- 工具事件记录真实接收到的代码/日志，文件缓存下载与多轮 Response / container 复用。
- 同一远端文件 ID 在新一轮形成独立本地快照，避免覆盖后的文件继续提供旧字节。
- 过期容器进入恢复提示，Reset 清理旧状态；超时、显式停止保留 stopped 状态。
- 插件函数结果确实由本地换算器计算；模型选择工具的上游行为仍为夹具。
- 编辑截断后续分支、重命名、删除聊天后无法继续下载对应文件。

`tests/access.test.ts` 覆盖私有入口密码、错误密码拒绝、登录与锁定、前端返回值不含密码，以及未配置 Key 时不创建任何伪造回答。`tests/plugins.test.ts` 验证单位维度、绝对零度、严格字段、时区和工具白名单。

**这些测试没有调用真实 OpenAI 服务，也没有运行 Python。** 夹具源码与所有夹具正文包含 TEST FIXTURE ONLY。测试通过仅证明本地协议处理与权限行为，不证明真实服务可用、Python 算法输出正确、图表真实生成或计费/权限满足。

## 浏览器范围

使用 Playwright CLI 驱动实际浏览器，桌面 1440×900、移动视口 390×844。不是手机真机，也不是 Safari / Firefox 覆盖。

正式实例检查：Beta 开关禁用模式入口、后端告知、商店打开/搜索/安装页、删除确认、移动端侧栏初始折叠、打开抽屉、输入框可见、页面无水平溢出。另通过真实点击保存深浅主题、模型菜单和设置截图。缺少 Key 的发送操作实际返回 503，并显示明确提示；未显示假回答。

夹具实例检查：HTML 不执行、数学渲染、代码高亮、文件下载名称、消息编辑、停止、刷新后历史仍存在；工作折叠与重新生成操作也完成。上传 CSV 通过文件选择器完成，下载内容检查含明确的测试标记。截图 `fixture-work-panel.png` 不是 Python 执行证据。

初轮生产检查发现 KaTeX 内嵌小字体被 font-src 拦截，已允许本地 data 字体；文件配额和写入问题也在测试中修复。最终生产首页与 UI 检查通过。原始开发控制台曾有 favicon 404、预期的未配置 503 和开发热重载记录；不把这些开发历史误报为最终生产错误。

## 截图

| 文件 | 含义 |
| --- | --- |
| baseline-chatbot-ui-desktop.png / mobile.png | 旧开源前端真实运行；模型列表替身；不是官方 7 月截图 |
| revival-desktop-dark.png / light.png | 正式无 Key 实例，真实桌面 |
| revival-mobile-dark.png / light.png | 正式实例的移动视口 |
| revival-model-menu.png | GPT-4 三模式菜单 |
| revival-settings-beta.png / mobile-settings.png | 桌面 / 手机视口设置 |
| revival-plugin-store.png | 自行重建的商店与工具 |
| revival-unconfigured.png | 未配置后端的真实错误边界 |
| fixture-work-panel.png | 仅用于折叠、代码/日志和下载 UI 测试，合成协议 |

全部位于 `output/playwright/`；比较页见 `output/comparison.html`。历史参考截图的来源与不确定性另见 `historical-evidence.md`。

## 首版尚未验收清单（历史记录；最新完成项见开头）

1. 在服务端 `.env` 配置 Key，并确认账户有模型与 Code Interpreter 权限。
2. 运行 `npm run smoke:live`，核验普通聊天、真实 Python、多轮变量、文件内容及下载。此命令会产生费用，不自动运行。
3. 在浏览器上传包含已知和数值的 CSV，要求 Python 求和并与本地预期比对；要求创建 PNG 图表和 CSV 输出，检查内嵌图、下载字节与权限。
4. 让代码产生可辨识错误，检查真实 traceback；停止较长任务，检查上游是否仍完成并确认后续状态。
5. 等待真实容器自然过期，再确认提示、重置、原上传恢复与变量丢失；模拟断网和提供商错误，观察重试删除。
6. 在装有 Docker 的环境执行 Compose 构建/启动/持久化/停止验证；若需要私有 HTTPS，另验证反向代理与 Secure Cookie。

这些项目完成前，不能把本项目称为“真实代码解释器端到端已验收”或“完全精确复原”。

## 开发流程对应

历史仓库检查、基准运行、独立分支、正式应用重构、依赖更新、API/文件/设置/插件实现、浏览器测试、README/脚本/部署文件均已完成本地交付。视觉精确校准仍受史料缺失限制；普通模型和本地 Docker 代码解释器的真实端到端验收已在最新章节完成；应用 Compose 与私有 HTTPS 部署仍待验收。
