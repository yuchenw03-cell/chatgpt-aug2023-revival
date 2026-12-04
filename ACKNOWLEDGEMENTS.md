# 致谢 / Acknowledgements

本项目是对 2023 年 7–8 月 ChatGPT（GPT-4 Code Interpreter 时期）网页界面的独立、非官方重建。它站在许多开源项目和社区记录的肩膀上，在此致谢。

> 本项目与 OpenAI 没有任何关联。OpenAI、ChatGPT 及相关标志是 OpenAI 的商标。各项目的许可证以其仓库中的原文为准；下表“许可证”一栏为本项目核对时的结果（2026-12-02）。

## 1. 参考的 GitHub 项目

| 项目 | 作者 | 许可证 | 我们如何使用 |
| --- | --- | --- | --- |
| [mckaywrigley/chatbot-ui](https://github.com/mckaywrigley/chatbot-ui)（`legacy` 分支 `863d8d8`，2023-03-31） | Mckay Wrigley | MIT | 主要的历史界面参考：深色配色（#343541 / #444654 / #202123）、消息流和输入框交互、侧栏布局。界面为独立重写，未复制其代码 |
| [ricklamers/gpt-code-ui](https://github.com/ricklamers/gpt-code-ui)（`82dbd1d`，2023-07-29） | Rick Lamers | MIT | Code Interpreter 开源实现的架构参考：模型生成代码 → 内核执行 → 结果回传的循环。本项目的 Docker 沙箱为独立实现 |
| [LibreChat-AI/LibreChat](https://github.com/LibreChat-AI/LibreChat)（原名 ChatGPT Clone，`ffcfb69`，2023-03-15） | Danny Avila 及贡献者 | MIT | 次要布局参考：三栏首页、明暗主题和移动端结构 |
| [0xdevalias/chatgpt-source-watch](https://github.com/0xdevalias/chatgpt-source-watch)（`00cab3d`，2023-07-07） | Glenn 'devalias' Grant 及贡献者 | 内容 CC BY 4.0，代码 MIT；`orig/`、`unpacked/` 中的构建文件归原作者所有 | 研究用：阅读 2023-07-07 生产构建的类名、文案和时序，用于核对工作胶囊、输出块、光标、弹窗动效等细节。**未复制任何官方代码**；该存档不进入 Git、构建或发布包 |
| [SkalskiP/awesome-chatgpt-code-interpreter-experiments](https://github.com/SkalskiP/awesome-chatgpt-code-interpreter-experiments) | Piotr Skalski | 仓库未声明许可证 | README 中 “Accessing Code Interpreter System Prompt” 一节记录的 2023-07-12 Code Interpreter 系统提示词摘录。仅引用该摘录（附出处与哈希，见 `prompts/manifest.json`），不属于本项目 MIT 授权范围 |

## 2. 社区史料

- OpenAI 开发者社区 2023 年 7 月的讨论帖截图（GPT-4 菜单、设置页、Beta 开关、代码解释器对话），出处与日期记录在 `references/sources.json`。截图仅作本地研究证据，不随项目分发。
- 2023 年 8 月 3 日 ChatGPT 更新的公开报道（Search Engine Journal、Tom's Guide、BGR、Android Headlines 等），用于确定 8 月功能基线，见 `docs/aug2023-feature-gap-plan.md`。

## 3. 运行时依赖（npm）

| 包 | 许可证 | 用途 |
| --- | --- | --- |
| [React](https://github.com/facebook/react) / react-dom | MIT | 前端 |
| [Vite](https://github.com/vitejs/vite) / @vitejs/plugin-react | MIT | 构建与开发服务器 |
| [TypeScript](https://github.com/microsoft/TypeScript) | Apache-2.0 | 类型检查 |
| [tsx](https://github.com/privatenumber/tsx) | MIT | 直接运行 TypeScript 服务端 |
| [Express](https://github.com/expressjs/express)、[multer](https://github.com/expressjs/multer) | MIT | HTTP 服务与上传 |
| [helmet](https://github.com/helmetjs/helmet)、[express-rate-limit](https://github.com/express-rate-limit/express-rate-limit) | MIT | 安全头与限流 |
| [openai-node](https://github.com/openai/openai-node) | Apache-2.0 | Responses API 客户端 |
| [zod](https://github.com/colinhacks/zod) | MIT | 请求校验 |
| [react-markdown](https://github.com/remarkjs/react-markdown)、[unified](https://github.com/unifiedjs/unified)、remark-parse、[remark-gfm](https://github.com/remarkjs/remark-gfm)、[remark-math / rehype-katex](https://github.com/remarkjs/remark-math)、[rehype-highlight](https://github.com/rehypejs/rehype-highlight) | MIT | Markdown、表格、公式与代码高亮渲染 |
| [KaTeX](https://github.com/KaTeX/KaTeX) | MIT | 数学公式 |
| [highlight.js](https://github.com/highlightjs/highlight.js) | BSD-3-Clause | 代码高亮 |
| [Lucide](https://github.com/lucide-icons/lucide)（lucide-react） | ISC | 界面图标 |
| [Mermaid](https://github.com/mermaid-js/mermaid) | MIT | Diagrams 插件在浏览器内本地绘制流程图、时序图等 |
| [node-qrcode](https://github.com/soldair/node-qrcode)（qrcode） | MIT | QR Code 插件在服务器本地生成二维码 |
| [DefinitelyTyped](https://github.com/DefinitelyTyped/DefinitelyTyped)（@types/*） | MIT | 类型定义 |

完整的传递依赖及其许可证以 `package-lock.json` 锁定的版本为准，安装后可在 `node_modules/<包名>/` 中查看各自的 LICENSE。

### 插件调用的公开数据服务

插件运行时直接请求以下公开服务，不随项目分发任何数据；使用时请遵守各自的条款与限流：

- [OpenStreetMap](https://www.openstreetmap.org/copyright) 数据（© OpenStreetMap contributors，ODbL），经 [Photon](https://photon.komoot.io)（komoot）、[Nominatim](https://nominatim.org) 与 [FOSSGIS OSRM](https://routing.openstreetmap.de) 提供地点、周边与路线（Maps & Routes）。
- [Yahoo Finance](https://finance.yahoo.com) 的非官方公开接口（Market Quotes），数据可能延迟，不构成投资建议。
- [Open-Meteo](https://open-meteo.com)（CC BY 4.0，Weather Now）、[Frankfurter](https://frankfurter.dev)／欧洲央行汇率（Currency & Finance）、[arXiv API](https://info.arxiv.org/help/api/index.html)（arXiv Papers）、[Wikipedia / MediaWiki API](https://www.mediawiki.org/wiki/API:Main_page)（CC BY-SA，Wikipedia）、DeepSeek Search & Fetch API（Internet Research，需自备密钥）。
- Image Generator 使用部署者在 `.env` 中配置的生图模型（`MODEL_IMAGE`），费用与条款以该服务商为准。

## 4. Python 沙箱镜像（`sandbox/Dockerfile`）

基于官方 `python:3.12-slim` 镜像，安装 [IPython](https://github.com/ipython/ipython)（BSD-3-Clause）、[NumPy](https://github.com/numpy/numpy)（BSD-3-Clause）、[pandas](https://github.com/pandas-dev/pandas)（BSD-3-Clause）、[Matplotlib](https://github.com/matplotlib/matplotlib)（Matplotlib License，基于 PSF）、[Pillow](https://github.com/python-pillow/Pillow)（MIT-CMU）、[openpyxl](https://foss.heptapod.net/openpyxl/openpyxl)（MIT）、[pypdf](https://github.com/py-pdf/pypdf)（BSD-3-Clause）、[xlrd](https://github.com/python-excel/xlrd)（BSD）。本地虚拟机使用 [Colima](https://github.com/abiosoft/colima)（MIT）。这些软件在构建镜像时由 pip / Docker 下载，不包含在本项目源码中。

## 5. 研究与思路

代码解释器“推理与行动交替、用代码代替心算”的思路可追溯到 ReAct、PAL / Program-of-Thoughts、Toolformer 等 2022–2023 年的研究工作；本项目的工具预算、软熔断等机制是在这些思路上的独立实现。

---

感谢以上所有作者和社区成员。如果你认为某项致谢或许可证信息有误，欢迎提出 issue 修正。
