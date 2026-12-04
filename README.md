# ChatGPT August 2023 Revival

一个**独立、非官方**的 2023 年 8 月 ChatGPT Plus 网页复刻，重点还原 **GPT-4 Code Interpreter（代码解释器）**。历史标签 GPT-3.5 / GPT-4 映射到你在服务端配置的现代模型；代码解释器可以使用提供方的托管沙箱，也可以使用本机 Docker 中完全隔离的 Python 沙箱。

本项目不使用 OpenAI 私有接口，不接收 OpenAI 账号凭据，**从不在宿主机执行模型生成的代码**。

## 功能一览

- **2023 年 8 月界面**：GPT-3.5 / GPT-4 分段切换，悬停打开 GPT-4 菜单（Default / Code Interpreter Beta / Plugins Beta），居中的 “ChatGPT PLUS”，2×2 提示卡，日期分组侧栏，深浅主题，移动端抽屉。
- **代码解释器**：
  - 上传文件（多文件、拖拽、粘贴）。
  - 文字与 “Working… / Finished working” 胶囊按时间顺序交错显示；Show work 展开代码和 STDOUT/STDERR。
  - 图表内联显示，生成文件可下载，Python 变量跨轮保留。
  - 会话过期后自动重开，并显示 “Code interpreter session expired”。
- **还原细节**：
  - 流式光标 ▋、AI 生成标题逐字打出。
  - 生成中头像随步骤变化（T / `</>` / 饼图 / 插件图标）。
  - 发送按钮使用模型色；菜单、抽屉、Toast 动效。
  - 版本切换 ‹1/2›、Regenerate 后的 Better / Worse / Same、赞踩反馈弹窗。
  - Custom instructions、快捷键（⌘/，含 ⌘⇧⌫ 删除会话）、分享链接。
  - 8 月 3 日的 Suggested replies（回复后的建议追问）；Data controls 中的 Chat history & training 开关（关闭后新会话不进侧栏，30 天后删除）。
  - 2023 风格的错误提示（一句话 + Details）；本地 Python 沙箱状态检测；Free 账号不显示 Beta；可选的 GPT-4 “50 条 / 3 小时” 模拟限额（`GPT4_CAP`）。
- **其他**：本地账号与模拟 $20/月 Plus；14 个本地重建插件：联网搜索（DeepSeek）、网页阅读、arXiv、Wikipedia、符号数学、Diagrams（Mermaid 本地绘制）、Image Generator（`MODEL_IMAGE`）、Market Quotes、Maps & Routes、天气、汇率与金融计算、单位换算、世界时钟、QR Code。

## 快速开始

需要 Node.js 24+。完整步骤见 **[START.md](START.md)**。

```bash
./scripts/install.sh          # 安装依赖、生成 .env、构建
# 编辑 .env：填 OPENAI_API_KEY 和模型映射
./scripts/setup-sandbox.sh    # 可选：本地 Docker 代码解释器（macOS 用 Colima）
npm start                     # 打开 http://127.0.0.1:3083
```

不填 Key 也能浏览完整界面，但发送消息和上传会明确提示“未配置”，不会伪造回答。

## 文档

| 文档 | 内容 |
| --- | --- |
| [START.md](START.md) | 启动教程：最短路径、开发模式、首次使用、常用命令 |
| [DEPLOY.md](DEPLOY.md) | 部署教程：本机、Linux 服务器（systemd + HTTPS 反向代理）、Docker Compose、升级备份、故障排查 |
| [docs/implementation.md](docs/implementation.md) | 实现说明：架构图、对话时序、生成循环、Docker 沙箱内部、SSE 事件、前端渲染 |
| [docs/ui-restoration-notes.md](docs/ui-restoration-notes.md) | 与 2023 年 8 月官方界面的逐项对照、取证与修复记录 |
| [docs/local-docker.md](docs/local-docker.md) · [docs/prompt-integration.md](docs/prompt-integration.md) | 本地沙箱与历史 Prompt 的补充说明 |
| [docs/architecture.md](docs/architecture.md) · [docs/historical-evidence.md](docs/historical-evidence.md) · [docs/test-report.md](docs/test-report.md) | 早期阶段的架构、史料与测试记录（历史文档，部分内容已被后续版本取代） |

## 测试

```bash
npm test                                   # 合成上游的协议与单元测试，不产生费用
RUN_DOCKER_TESTS=1 node --env-file-if-exists=.env --import tsx --test tests/docker.test.ts   # 真实 Docker 沙箱
npm run smoke:docker                       # 对正在运行的服务做端到端验收（会调用真实模型并产生费用）
```

## 打包

```bash
npm run package     # → release/chatgpt-aug2023-revival-<日期>.tar.gz / .zip + SHA256SUMS.txt
```

源码包只含源码、测试、脚本和文档，不含依赖、构建产物、运行数据、`.env` 或研究用的历史档案。打包前会扫描疑似密钥，发现即中止。

## 许可、致谢与边界

- **许可证**：源码、测试、脚本和文档以 [MIT License](LICENSE) 开源，适用范围见 [NOTICE](NOTICE)。以下内容**不在** MIT 授权范围内：`app/assets/avatars/` 中的 OpenAI 标志头像（商标归 OpenAI 所有，公开再分发前请替换）、`prompts/` 中社区记录的 2023 年 Code Interpreter 系统提示词摘录，以及 npm / pip 安装的第三方依赖（各自保留原许可证）。
- **致谢**：参考的 GitHub 项目（chatbot-ui、gpt-code-ui、LibreChat、chatgpt-source-watch、awesome-chatgpt-code-interpreter-experiments）、社区史料和全部依赖见 [ACKNOWLEDGEMENTS.md](ACKNOWLEDGEMENTS.md)。
- **边界**：商标、字体与历史资源的处理见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。界面是基于公开史料的重建，并非官方构建，与 OpenAI 无关联；页脚和 Settings → Backend 始终标明“非官方复刻”和实际使用的后端。
