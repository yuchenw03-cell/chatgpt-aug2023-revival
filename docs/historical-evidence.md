# 历史证据与重建边界

本版目标是 2023 年 7 月 Plus 网页的经典布局。历史资料存在缩放、扩展和局部截图问题，因此不声称逐像素一致。网页脚注、设置 Backend 与项目说明持续揭示非官方复刻和现代后端，避免把历史 Plus / GPT 标签误当作实际账户权益。

## 已核验的资料

后续补充：用户提供的 Code Interpreter Prompt 摘录已用于代码解释器模式，记录日期 2023-07-12。原文与兼容层分开保存；出处为社区记录，未独立认证为完整官方 Prompt。见 [Prompt 接入说明](prompt-integration.md)。

| 依据 | 时间 | 用途与限制 |
| --- | --- | --- |
| chatbot-ui 固定历史提交及真实本地基准 | 2023-03-31 | 深色主背景 #343541、助手行 #444654、边栏 #202123；旧消息流与输入交互。不是 7 月官方像素基准 |
| LibreChat Landing / style / mobile / ThemeContext | 2023-03-15 | 三栏首页、文案、明暗主题和移动端结构，属于开源复刻参考 |
| [Foxalabs 的 GPT-4 菜单截图](https://community.openai.com/t/unable-to-find-code-interpreter/292394/4) | 2023-07-13 | 双模型切换、介绍面板、Default / Code Interpreter / Plugins、Beta 标签；红色手绘圈不复刻 |
| [同帖用户的设置截图](https://community.openai.com/t/unable-to-find-code-interpreter/292394/3) | 2023-07-13 | macOS Preview 内展示、含缩放；用于确认设置页类别和开关，不用于绝对像素测量 |
| [Foxalabs 的 Beta settings](https://community.openai.com/t/unable-to-find-code-interpreter/292394/6) | 2023-07-20 | 680 px 弹窗、左侧 General / Beta features / Data controls、绿色开关、分隔线 |
| [真实代码解释器问题截图](https://community.openai.com/t/is-code-interpreter-having-problem/297284) | 2023-07-13 | 用户/助手消息底色、附件块；存在 AIPRM 扩展水印和非标准头像，未采用这些修改 |
| Source Watch CHANGELOG / 7 月 7 日资源 | 2023-07-07 | 当时功能命名与构建历史，仅研究；未加载或打包官方 JS |

原始截图的精确 URL、日期、说明保存在 `references/sources.json`。下载的截图仅存本地研究目录；运行应用不使用这些图像。源截图没有统一视口和设备比例，不能据此计算可信的全页面像素相似率。

## 尺寸与样式策略

| 部分 | 当前值或行为 | 依据强度 |
| --- | --- | --- |
| 桌面侧栏 | 260 px | 历史开源实现与常见当时桌面布局；在本机真实视口验证 |
| 主/助手/边栏颜色 | #343541 / #444654 / #202123 | 历史源码明确值 |
| GPT-4 菜单 | 302 px 宽，三项，介绍与选项分隔 | 459×510 历史局部截图约 302 px 面板 |
| Settings | 680 px 宽，左侧约 180 px 导航 | 756×465 参考图中弹窗宽约 680 px |
| 文字内容宽度 | 最大 768 px；小屏内边距自适应 | 历史开源布局与截图比例重建，尚非官网 CSS 证明 |
| 字体与头像 | 系统字体、独立绘制的近似结形头像、用户字母头像 | 未分发专有 Söhne 字体或官网图标代码；形状和度量不保证一致 |
| 移动端 | 767 px 以下顶部栏、抽屉、单列首页、底部输入 | 由历史开源移动布局重建；缺少同期原生手机全屏截图 |
| 动画 | 克制的状态光标、旋转状态、开关位移；支持 reduced motion | 自行重建，未获得同期动画录像做时序认证 |

## 明确属于自行重建的部分

Plugin Store 的卡片、安装/筛选、两种工具名称和图标；原平台没有接入。缺少可信且统一视口的同期 Store 截图，因此仅称历史风格重建。Settings 的 Backend 页与现代后端告知是本项目新增。工作面板的折叠与状态交互按照历史使用概念实现，精确边框和动画未获得完整原始素材验证。页脚使用项目名，未伪称正在运行某个官方历史构建。

首页的“2021 年之后知识有限”和 Plus 标志保留为历史界面内容；实际模型知识范围由后端决定。登录名为本地 Revival User，并非 OpenAI 账户。没有加入现代 ChatGPT 的圆形输入胶囊、GPT 商店、Projects、Canvas、现代模型列表或联网账户入口。

## 截图阅读

`baseline-chatbot-ui-desktop.png` 是实际启动的旧开源前端，模型列表被测试替身替换，未生成回答。`revival-*.png` 是正式无 Key 实例的真实浏览器截图。`fixture-*.png` 明确为合成上游协议测试页面，正文含 TEST FIXTURE ONLY，绝不作为 Python 真执行或模型回答证据。

比较页 `output/comparison.html` 并排展示旧开源基准与复刻，附上证据链接与重建说明。此比较说明设计变化，不把 3 月开源站等同于 7 月官网。
