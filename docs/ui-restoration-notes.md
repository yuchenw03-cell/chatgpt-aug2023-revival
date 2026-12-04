# 2023 年 8 月 GPT-4 Code Interpreter：UI 还原记录

> 本文按时间记录了与官方界面的对照分析、取证（2023-07-07 生产构建、真实截图、官方演示）和逐轮修复。前几节是分析时的“差距清单”，后续各节记录这些差距是如何被修复的；以最后几节的状态为准。

分析日期：2026-12-01
分析对象：主目录 `<项目根目录>` 当前**未提交**的新版代码（分支 `revival/july-2023`，在 `f8bf2ea` 之上改动 16 个文件，+7143/−1071 行，并新增 AuthPages、BillingModals、chat-helpers、safe-math 等文件）。
不分析 worktree 旧版，也不采用 `output/playwright/` 中已经过时的截图。

## 0. 依据与可信度标注

| 标记 | 含义 |
| --- | --- |
| **[实测]** | 本次 `npm run build && npm start` 后，在 1440×900 / 375×812 视口真实操作所见；Code Interpreter 一轮使用真实网关和本地 Docker 执行 |
| **[史料]** | `references/` 下 4 张 2023-07-13 / 07-20 真实截图：`code-july13.png`、`home-july13.jpeg`、`model-menu.png`、`settings.png` |
| **[记忆·高/中/低]** | 对 2023 年 7–8 月 ChatGPT 网页的记忆；“中/低”项在动手前应先找 Wayback / 社区截图取证 |

实测会话：Demo 账号（Plus）→ GPT-4 → Code Interpreter → 上传 `sales_2023.csv`（6 行）→ 要求“先说明计划、计算、画图、导出 profit.csv、总结”。结果：模型实际调用两次 Python，生成 1 张 PNG 和 1 个 CSV，耗时约 25 秒。

## 1. 结论摘要

- **交互骨架基本还原。** 2023 年 8 月 Code Interpreter 的主要交互都已实现并实测可用：GPT-3.5 / GPT-4 分段切换、悬停打开 GPT-4 菜单、Code Interpreter 选中后切换为紫色终端图标、居中的“ChatGPT PLUS”、8 月 3 日版 2×2 提示卡、输入框内 `+` 上传、多文件 / 拖拽 / 粘贴上传、文本与 “Finished working” 小胶囊**按时间顺序交错**、Show work 展开后显示代码与 RESULT、图片内联、sandbox 链接下载、Stop / Continue / Regenerate、版本切换 `‹ 1/2 ›`、点赞点踩、行内重命名、日期分组历史、Custom instructions、快捷键弹窗、右下角 `?`。
- **剩余差异分四类。** ① 细节保真：流式光标、会话标题、Header 吸顶、设置文案、菜单项；② Code Interpreter 特有的行为偏差：沙箱文件名带 UUID、`/mnt/data` 图片渲染失败、生成中提前显示操作按钮、失败与过期状态的措辞；③ 缺失的周边功能：Share、重新生成后的“更好 / 更差”反馈、点踩后的反馈弹窗、AI 生成标题；④ **动画与过渡几乎缺失**（见 3.5 节）：弹窗、菜单、侧栏、工作胶囊的开合实测动画数均为 0，大部分悬停没有颜色过渡，这是整体观感“死气沉沉”的主要原因。
- **主观估计**（非像素测量）：Code Interpreter 核心交互还原度约 85%；整页视觉保真约 75%，主要短板是 Söhne 字体无法使用，以及 Header、设置等细节；周边功能约 70%。

## 2. 已还原到位的部分 [实测]

| 区域 | 现状 | 与史料对照 |
| --- | --- | --- |
| 首页 | 只显示居中的“ChatGPT PLUS”，取消了三栏首页；底部 2×2 提示卡随模式切换 | 与 `home-july13.jpeg`、`model-menu.png` 背景一致；提示卡对应 8 月 3 日更新 |
| 模型切换 | 312 px 分段控件，悬停 GPT-4 弹出说明与三项菜单，Beta 标签为浅蓝底，选中项显示蓝色勾 | 与 `model-menu.png` 一致；选中 CI 后 GPT-4 按钮显示紫色 CI 图标，正确 |
| 默认模型 | Plus 默认 GPT-4 + Code Interpreter，并记住上次选择 | 对应 8 月 3 日“GPT-4 by default” |
| 消息行 | 深色 #343541 / #444654 交替，内容宽 768 px，正文 16px/28px，gap 24px | 颜色与史料一致 |
| 用户文件卡 | 灰色图标块 + 白色主体 + 黑色粗体文件名（深色模式下同样是白卡），位于文字下方 | 与 `code-july13.png` 一致 |
| 工作记录 | 收起时为 268×40 的深色小胶囊“✓ Finished working · Show work ⌄”；展开后变为宽面板，显示代码、RESULT 标签和输出 | 交错顺序正确：文本 → 胶囊 → 文本 → 胶囊 → 图 → 文本 |
| 图片 | Python 生成的 PNG 作为独立 part 内联在对应 Python 调用之后 | 正确 |
| 生成控制 | Stop generating / Continue generating / Regenerate；输入框在生成中显示三点动画；滚动到底部按钮只在未到底时出现 | 正确 |
| 历史栏 | Today / Yesterday / Previous 7 Days 分组；选中项显示编辑和删除；行内重命名 | 正确（缺少 Share，见 P1） |
| 8 月新功能 | Custom instructions 弹窗、Keyboard shortcuts（⌘/）、右下角 `?` | 已实现 |
| 设置 | 680 px 弹窗、左侧导航、绿色开关 | 布局与 `settings.png` 一致，文案不一致（见 P0-6） |
| 移动端 | 顶栏、单列、2 张提示卡、底部输入 | 基本一致 |

## 3. 差异清单（按优先级）

### P0：Code Interpreter 主流程中直接可见的偏差

| # | 差异 | 依据 | 位置 | 修复方案 |
| --- | --- | --- | --- | --- |
| P0-1 | **流式光标不跟随文本。** 只在“没有任何文本和工作记录”时显示一个独立方块；开始输出后光标消失 | [史料] `code-july13.png` 中灰色 `▋` 紧跟在最后一个字符后；[实测] | `app/components.tsx:615` | 生成中给最后一个文本 part 的最后一个块级元素追加 `::after{content:"▋"}`（类似 2023 年 `.result-streaming`）；工作胶囊正在运行时不显示光标 |
| P0-2 | **`/mnt/data/...` 图片渲染为“[External image omitted: …]”。** 模型写了 `![..](/mnt/data/sales_profit_chart.png)`（不带 `sandbox:` 前缀），前端只解析 `sandbox:` | [实测] 消息 parts 与 DOM 核对 | `app/Markdown.tsx` 的 `resolve` | 同时识别 `sandbox:/mnt/data/x`、`/mnt/data/x`、`sandbox:x`；若该图片已作为 image part 内联，正文中的同一张图直接隐藏，避免重复（2023 年图片只来自工具输出，正文不重复嵌入） |
| P0-3 | **沙箱内文件名带 UUID 前缀。** Show work 中显示 `'/mnt/data/3b8ea1c9-…_sales_2023.csv'`；2023 年为 `/mnt/data/sales_2023.csv` | [实测]；[史料] `code-july13.png` 中为 `/mnt/data/Droppii - Survey - Q2.xlsx` | `server/provider.ts` 上传路径 `${f.id}_${f.name}` | 容器内使用原文件名，重名时按 `name (1).csv` 规则改名；UUID 只保留在服务端映射表中。提示词里的可用文件列表同步改为原名 |
| P0-4 | **生成中就显示复制和赞/踩。** 流式输出时右上角已经出现三个图标 | [实测]；[记忆·中] 2023 年完成后才显示 | `MessageRow` 的 message-actions | `message.status === "working"` 时隐藏或设为 invisible |
| P0-5 | **执行失败的措辞。** 当前失败显示“Error analyzing”，这是 2023 年 10 月以后 Advanced Data Analysis 时期的措辞 | [记忆·中] 7–8 月失败时仍为“Finished working”，traceback 出现在 RESULT 中 | `components.tsx:248` | 8 月版改为“Finished working”加红色 traceback 输出，或用日期开关区分；先取证 |
| P0-6 | **Beta features 文案被改写。** 当前为“As a Plus revival user… from Summer 2023.”，两段描述也被改写，并多出“Custom instructions / Configure”一行 | [史料] `settings.png` 原文：“As a Plus user, enjoy early access to experimental new features, which may change during development.” 以及 Plugins、Code interpreter 两段原描述 | App.tsx Settings 的 Beta 部分 | 恢复原文逐字；现代后端说明全部移到 Backend 页；CI 行移除或改为与原版一致的开关（需取证 8 月是否有此行） |

### P1：明显但不阻塞主流程

| # | 差异 | 依据 | 修复方案 |
| --- | --- | --- | --- |
| P1-1 | **会话标题直接截取首条消息**（“Please analyze this file: …”）。2023 年为模型生成的 3–6 词短标题，并在侧栏逐字打出 | [实测]；[记忆·高] | 首轮完成后后台用 GPT-3.5 映射模型生成标题，通过 SSE 推送；侧栏做逐字动画；失败时回退为截断 |
| P1-2 | **顶部“Model: Code Interpreter”栏吸顶**，半透明 `rgba(52,53,65,.92)`。2023 年它是消息流的第一行，会随滚动离开，背景为 gray-50 / 深色 #40414f 并带下边框 | [实测] computed style；[记忆·中] | 去掉 sticky，改成普通块，按 2023 年配色；先取证 |
| P1-3 | **侧栏缺少 Share。** 2023 年 5 月起，选中项有 编辑 / 分享 / 删除 三个图标，并有“Share link to Chat”弹窗 | [记忆·高] | 本地实现只读分享页 `/share/:id`（只在本机、需登录或 token），弹窗包含预览与“Copy Link”；Data controls 增加 Shared links 管理 |
| P1-4 | **重新生成后没有“Was this response better or worse? Better / Worse / Same”** | [实测] 代码中不存在；[记忆·中高] | Regenerate 完成后在新回复下方显示一次，选择结果写入 feedback |
| P1-5 | **点踩没有反馈弹窗。** 2023 年点踩后弹出“Provide additional feedback”，含文本框与 harmful / not true / not helpful 复选框 | [实测] 不存在；[记忆·高] | 增加弹窗，结果存本地 |
| P1-6 | **账户菜单多出 Plugin store、Clear conversations。** 2023 年 Clear 在 Settings → General，Plugin store 从插件下拉进入 | [实测]；[记忆·中] | 菜单收敛为 Custom instructions / Settings & Beta / Log out（My plan、Help & FAQ 需取证）；本地专属功能放进 Backend 页 |
| P1-7 | **会话过期的呈现。** 当前是独立的“Reset Python session”按钮加通知条；2023 年在工具输出中显示“Code interpreter session expired”，用户直接继续对话 | [记忆·中] | 保留重置能力（真实需要），视觉上改为工作胶囊内的过期提示，并在下一次发送时自动重置，避免多出一个历史上没有的按钮 |
| P1-8 | 尾部 artifacts 列表（带下载图标）只在未被正文引用时出现 | [实测] 本例未出现，逻辑正确 | 保持现状；确认 `inline-plot` 自动截图不会出现 `plot-<hash>.png` 下载链接 |

### P2：像素与小细节

| # | 差异 | 依据 | 方案 |
| --- | --- | --- | --- |
| P2-1 | 发送按钮在 GPT-4 下仍为绿色 #10a37f | [记忆·低-中] 当时 GPT-4 可能为紫色 #ab68ff | 先取证再改 |
| P2-2 | 移动端左上角是面板图标，2023 年为汉堡 ≡ | [记忆·中] | 换为 Menu 图标 |
| P2-3 | 展开后代码区自带“python / Copy code”标题栏，长行横向滚动 | [记忆·低] 不确定原版展开视图是否带标题栏 | 取证后调整 |
| P2-4 | 消息列宽固定 768 px；2023 年为 `md:max-w-2xl lg:max-w-[38rem] xl:max-w-3xl`（1024–1279 px 宽度下为 608 px） | [记忆·中] | 按断点补齐 |
| P2-5 | 8 月末改名 Advanced Data Analysis（约 8 月 28 日） | [记忆·中高] | 可选“版本日期”开关：August 3 Version 用 Code Interpreter，月末版改名 |
| P2-6 | 上传限制 20 MB；当时为 512 MB | 功能差异 | 保持（本地资源限制），在 Backend 页说明 |

### 永久差异（不建议追平）

- **字体**：原版使用 Söhne / Söhne Mono（专有，不能分发），当前为系统字体。字宽、字重差异是整体“观感不同”的最大来源。可选折中：使用度量接近的开源字体，但不能宣称一致。
- **Logo、头像、商标**：继续使用自绘或用户提供的素材，不复制官方资源。
- **后端**：模型与执行环境为现代实现。页脚和 Backend 页的告知需要保留。

## 3.5 动画与过渡（整体“死气沉沉”的主因）

### 现状盘点 [实测]

`app/style.css` 全文只有 4 个 keyframes 和 9 处 transition：

| 已有动效 | 作用对象 |
| --- | --- |
| `spin` | 上传按钮与“Working…”胶囊的旋转圈 |
| `dotBounce` | 生成中发送按钮位置的三点 |
| `blink` | 首个 token 之前的独立方块光标 |
| `subtlePulse` | “Working…”文字呼吸 |
| 0.12–0.15s transition | 提示卡、提示卡箭头、上传 / 发送按钮、消息操作区、工作胶囊、开关滑块、登录按钮的颜色或透明度 |

浏览器内用 `document.getAnimations()` 实测，以下交互触发的动画数为 **0**，元素都是瞬间出现或消失：

- 侧栏打开 / 关闭（`.sidebar` 用 `display:none` 切换，没法做过渡）
- 工作胶囊 Show work / Hide work（展开箭头 `.rotate` 也没有 transition）
- GPT-4 悬停菜单、账户菜单
- Settings 弹窗（`<dialog>` 无进入 / 退出动画，遮罩无淡入）

此外，以下元素也没有任何过渡：历史项 hover、New chat 按钮、Regenerate / Stop 按钮、滚动到底部按钮的出现、错误与通知横幅、新会话插入侧栏、标题更新、上传中的文件卡。

### 2023 年官方动效与差距

2023 年网页基于 Tailwind 加 Headless UI / Radix，时长基本取 Tailwind 默认的 100 / 150 / 200 / 300 ms，缓动为 `cubic-bezier(0.4,0,0.2,1)`。还原时应沿用这套参数，不要套用现代 ChatGPT 的弹性动效。

| # | 动效 | 2023 年表现 | 当前 | 可信度 | 优先级 |
| --- | --- | --- | --- | --- | --- |
| M-1 | 流式光标 | `▋` 贴在最后一个字符后闪烁（`.result-streaming::after`，`steps(5,start)` 约 1s 周期）；首 token 之前单独闪烁 | 只有首 token 前的独立方块 | 史料 + 记忆·高 | M0 |
| M-2 | 会话标题逐字打出 | 首轮结束后新标题在侧栏逐字出现；新会话出现在 Today 顶部 | 直接替换为截断的首句 | 记忆·高 | M0 |
| M-3 | 弹窗进出 | 遮罩 300ms 淡入；面板 `opacity 0→1` + `scale .95→1`（移动端为 `translateY(16px)→0`），退出 200ms ease-in | 瞬间出现、瞬间消失 | 记忆·中高 | M0 |
| M-4 | 下拉 / 弹出菜单 | 账户菜单、GPT-4 菜单、插件下拉：100–200ms 淡入加 `scale .95→1`，退出 75–100ms；GPT-4 悬停菜单有进入 / 离开延迟，避免闪烁 | 瞬间 | 记忆·中 | M0 |
| M-5 | 移动端侧栏抽屉 | 300ms `translateX(-100%)→0`，遮罩同步淡入；关闭按钮淡入 | 瞬间 | 记忆·高 | M0 |
| M-6 | 悬停颜色过渡 | 历史项、New chat、菜单项、Regenerate / Stop、图标按钮统一 `transition-colors` 约 150ms；历史标题右端的渐隐遮罩随 hover / 选中变色 | 多数元素没有过渡；标题用省略号截断，没有渐隐遮罩 | 记忆·高 | M1 |
| M-7 | Toast 提示 | 复制分享链接等操作后，顶部居中弹出 toast，滑入后自动淡出 | 无 toast 组件 | 记忆·中高 | M1（与 Share 一起做） |
| M-8 | 上传进度 | 文件卡内的圆形进度环（stroke-dashoffset 递增），完成后变为文件图标 | 只有 `+` 按钮里的 spinner 和占位文字 | 记忆·中 | M1 |
| M-9 | 滚动到底部按钮 | 离开底部时淡入，回到底部时淡出；点击后平滑滚动 | 条件渲染，瞬间出现 | 记忆·中 | M1 |
| M-10 | 提示卡 | hover 时箭头按钮淡入并改变底色（约 200ms）；发送后卡片淡出 | 箭头有 0.12s 淡入；发送后瞬间消失 | 记忆·中 | M1 |
| M-11 | 生成中指示 | 发送按钮位置为三个点按顺序明暗闪烁（透明度变化，不是弹跳） | `dotBounce` 弹跳 | 记忆·中 | M1 |
| M-12 | 工作胶囊展开 | 展开 / 收起近似瞬间，箭头旋转 | 瞬间，箭头也是瞬间翻转 | 记忆·低 | M2：只给箭头加 150ms 旋转；正文高度动画作为可关闭的增强 |
| M-13 | 横幅与通知 | 错误、过期提示出现时有轻微淡入 | 瞬间 | 记忆·低 | M2 |
| M-14 | 桌面侧栏收起 | 2023 年 8 月桌面端大概率是瞬间切换，宽度动画是更晚的版本 | 瞬间 | 记忆·低 | M2：先取证，不确定就保持瞬间 |
| M-15 | 复制反馈 | 图标切换为对勾加“Copied!”，约 2s 后恢复 | 已有 | 已还原 | — |
| M-16 | 开关 | 滑块 100–150ms 平移 | 已有 0.15s | 已还原 | — |

### 实现方案（不引入动画库）

1. **统一动效变量。** 在 `:root` 增加 `--dur-100/150/200/300` 与 `--ease-std: cubic-bezier(0.4,0,0.2,1)`、`--ease-in: cubic-bezier(0.4,0,1,1)`、`--ease-out: cubic-bezier(0,0,0.2,1)`，所有新动效只引用这些变量，方便整体调校。
2. **为退出动画加挂载状态。** React 条件渲染会立刻卸载元素，退出动画来不及播放。新增一个小 hook `usePresence(open, ms)`，返回 `{mounted, state: "open" | "closing"}`：关闭时先切到 `data-state="closing"`，在 `animationend` 或超时后再卸载。用于菜单、toast、滚动按钮、横幅。
3. **`<dialog>` 弹窗。** 进入用 `dialog[open]` 上的 keyframes，遮罩用 `::backdrop` 淡入；关闭时先加 `.closing` 类播放退出动画，`animationend` 后再调用 `close()`。修改 `Modal` 组件一处即可覆盖 Settings、Custom instructions、快捷键、套餐等所有弹窗。
4. **侧栏。** 移动端由 `display` 切换改为常驻 DOM + `transform: translateX(-100%)` + `visibility` 过渡，遮罩改为 opacity 过渡；桌面端等取证后再决定。
5. **流式光标。** 生成中给最后一个文本 part 加 `.result-streaming` 类，用 CSS `:last-child::after` 输出 `▋`。若最后一个块是代码块或表格，挂到其后；工作胶囊处于 working 状态时不显示。
6. **标题打字机。** 服务端推送新标题后，侧栏条目按约 30–40ms / 字逐字显示。只对首次生成生效，重命名和刷新不播放。
7. **无障碍。** 保留并扩展现有的 `prefers-reduced-motion` 规则：所有新增动效在该模式下关闭，标题直接显示全文，光标不闪烁。

### 动效验收

- Playwright 脚本逐项触发交互，断言 `document.getAnimations()` 中出现了预期动画，时长落在 ±20ms 内；退出时元素在动画结束后才从 DOM 移除。
- 开启 `reducedMotion: 'reduce'` 后重跑，断言动画数为 0，功能正常。
- 用 `recordVideo` 录制 1440×900 和 375×812 各一段，覆盖：打开侧栏、悬停 GPT-4 菜单、发送、生成中光标、展开工作记录、打开设置、上传文件。人工逐帧检查没有闪烁、跳动或残影。
- 性能：只对 `opacity` / `transform` 做动画；长对话流式输出时，用 Performance 面板确认没有新增的布局抖动。

## 4. 分阶段规划

### 阶段 A：Code Interpreter 主流程保真（P0，预计 1–2 天）

1. 流式光标跟随文本（P0-1）
2. `/mnt/data` 图片解析与去重（P0-2），补单元测试：`sandbox:` 前缀、无前缀、编码文件名、已内联去重
3. 容器内使用原文件名（P0-3），补重名测试；同步修改提示词中的文件列表
4. 生成中隐藏消息操作（P0-4）
5. 失败措辞取证后修正（P0-5）
6. Beta features 文案恢复原文（P0-6）

**验收**：在真实网关上重跑本次 CSV 场景，以及一个故意报错的场景。截图要求：光标始终位于文本末尾；正文中没有“External image omitted”；同一张图只出现一次；Show work 中路径为原文件名；生成中右上角没有图标。逐项对照 `code-july13.png`、`settings.png` 截图。

### 阶段 A2：动效基础与 M0 动效（预计 1 天，可与阶段 A 并行）

动效变量 + `usePresence` → Modal 进出 → 菜单进出（含 GPT-4 悬停延迟）→ 移动端抽屉 → 流式光标（与 P0-1 合并实现）→ 标题打字机（与 P1-1 合并实现）。验收见 3.5 节“动效验收”。

### 阶段 B：周边交互补齐（P1 + M1 动效，预计 3–4 天）

在 P1 各项之外，同步补齐 M1 动效：全局悬停颜色过渡、历史标题渐隐遮罩、toast（随 Share 一起做）、上传进度环、滚动按钮淡入淡出、提示卡退出、三点闪烁节奏。

AI 标题加逐字动画 → Header 去吸顶 → 点踩反馈弹窗与“更好 / 更差”提示 → 账户菜单收敛 → 过期提示改为内嵌 → 本地 Share（最大的一项，可单独排期）。

**验收**：Playwright 脚本覆盖每一项的出现条件与消失条件；无水平溢出；深浅主题各截一张。

### 阶段 C：像素校准（P2，依赖取证）

先完成第 5 节的取证，再按证据逐条修改，每条附“来源截图 → 修改前 → 修改后”三图对照。没有证据的条目不改，并在 `docs/historical-evidence.md` 中注明。

## 5. 取证清单（动手前需要补充的史料）

1. 2023 年 7–8 月 Code Interpreter **执行失败**时的胶囊文字与 RESULT 样式
2. **展开后的 Show work** 是否带“python / Copy code”标题栏
3. 对话顶部“Model: …”栏的背景色和是否吸顶
4. GPT-4 模式下**发送按钮**的颜色
5. 8 月 Plus **账户菜单**的完整项目
6. 8 月 Beta features 中是否存在 Custom instructions 开关
7. “Code interpreter session expired”在界面中的位置与样式
8. 动效时序：弹窗、菜单、移动抽屉的时长与缓动；生成中三点的节奏；标题打字速度；桌面侧栏收起是否有动画。最可靠的来源是 2023 年 8 月前后的录屏，可逐帧量取。

推荐来源：Wayback Machine 上的 `chat.openai.com` 快照（只能看到登录页）、OpenAI 社区论坛 2023-07 至 2023-09 的帖子截图、2023 年 8 月的 YouTube 教程录屏（可逐帧量取）、chatgpt-source-watch 中 8 月构建的 CHANGELOG（只研究文字和类名，不引入代码）。

## 6. 本次运行备注

- worktree 的 production 模式无法提供页面：Express 的 `sendFile` 会拒绝包含 `/.claude/` 点目录的路径。这只影响 worktree，不影响主目录。
- 实测会话保存在主目录 `data/` 中，属于 Demo 账号（标题“Please analyze this file…”），可在侧栏删除。
- 为执行 Docker Python，启动了 Colima profile `july2023-revival`。停止命令：`colima stop -p july2023-revival`。

## 7. 实施记录（2026-12-01，阶段 A / A2 / B）

改动直接落在主目录 `<项目根目录>` 的未提交工作区（用户确认），未提交、未推送。

### 新取证：2023-07-07 生产构建

动手前查阅了主目录 `archives/chatgpt-source-watch` 中 2023-07-07 的官方构建（仅研究，不复制代码），据此修正了以下几处原先凭记忆的判断：

| 项目 | 构建中的事实 | 处理 |
| --- | --- | --- |
| 工作胶囊 | 只有“Working...” / “Finished working”，没有“Error analyzing”。胶囊为 `text-xs rounded p-3 text-gray-900`，运行中 `bg-green-100 (#d2f4d3)`，完成后 `bg-gray-100 (#ececf1)`，没有暗色变体 | 按此重做；P0-5 确认 |
| 展开结果 | 代码以普通 ```python 代码块渲染（带标题栏）；输出为黑底 `STDOUT/STDERR` / `RESULT` 块，最高 256px，锚定底部；异常为红色左边框加 traceback | 按此重做；P2-3 结论：标题栏存在 |
| 流式光标 | `.result-streaming` 选择器、`▋`、`blink 1s steps(5,start)`、`margin-left:.25rem` | 逐项一致 |
| 生成中三点 | 三个 `·` 每 350ms 累加显示，字号 text-2xl，不是弹跳 | 已改 |
| 发送按钮 | 背景取当前模型色：GPT-3.5 `#19c37d`，GPT-4 `#AB68FF` | P2-1 确认并实现 |
| 对话头 | `bg-gray-50 / dark:bg-gray-700`，`p-3`，下边框；只有分享页吸顶 | P1-2 确认并实现 |
| 弹窗 | 遮罩 `bg-gray-500/90`、暗色 `bg-gray-800/90`；面板**没有进入动画** | 只改遮罩色；**不加**原计划 M-3 的缩放动画 |
| 移动抽屉 | `ease-in-out duration-300` 平移；遮罩 `bg-gray-600/75`，`ease-linear 300ms` | 已实现 |
| 弹出菜单 | 进入 `ease-out 200ms`（opacity + translate-y-1），退出 `ease-in 150ms`；Radix 菜单 `slideUpAndFade .4s cubic-bezier(.16,1,.3,1)` | 已实现 |
| Toast | 进入 `.24s cubic-bezier(.175,.885,.32,1.175)`，退出 `.12s` | 已实现 |
| 文案 | “Share Link to Chat”、分享说明两句、“Copy Link / Copying... / Copied! / Update and Copy Link”、“Copied shared conversation URL to clipboard!”、“Shared Links / You have no shared links.”、“Image output is not supported in a shared chat”、“Was this response better or worse? Better / Worse / Same”、“Provide additional feedback”及三个复选项、“Code interpreter session expired” | 逐字采用 |
| 账户菜单 | 有“Clear conversations”，没有“Plugin store” | 只移除 Plugin store（修正 P1-6） |

### 完成情况

| 编号 | 状态 | 验证 |
| --- | --- | --- |
| P0-1 流式光标 | ✅ | 真实生成中采样：`.result-streaming` 存在，`::after` 为 `▋`；首 token 前出现独立光标 |
| P0-2 `/mnt/data` 图片 | ✅ | 真实回答：0 处 “External image omitted”，同一张图只出现 1 次 |
| P0-3 原文件名 | ✅ | Show work 中为 `/mnt/data/sales_2023.csv`；重名单测；真实 Docker 测试通过 |
| P0-4 生成中隐藏操作 | ✅ | 生成期间采样 `actionsOnWorking=false` |
| P0-5 失败措辞 | ✅ | 依据构建；失败时显示红边 traceback（夹具覆盖，未用真实报错实测） |
| P0-6 Beta 文案 | ✅ | 逐字对照 `settings.png`；现代后端说明移到 Backend 页 |
| M-1 光标 / M-2 标题打字 | ✅ | 侧栏依次出现 “New chat” → “Mont…” → “Monthly Sales and Profit Analysis”（模型生成） |
| M-3 弹窗 | ⚠️ 按证据调整 | 只改遮罩色，不加面板动画 |
| M-4 菜单 | ✅ | 账户 / 帮助 / 插件菜单：popover-in 200ms、popover-out 150ms，结束后才卸载；GPT-4 菜单 slideUpAndFade 400ms |
| M-5 移动抽屉 | ✅ | translateX −280px → 0，300ms；遮罩 opacity 300ms |
| M-6 悬停过渡 | ✅ | 按钮、链接、历史项统一 150ms transition-colors |
| M-7 Toast | ✅ | 分享成功后弹出；弹窗内的错误改为在弹窗内显示，避免被顶层遮罩挡住 |
| M-8 上传进度环 | ✅ | MutationObserver 记录到进度环出现过 |
| M-9 滚动按钮 / M-10 提示卡 / M-11 三点 / M-12 箭头 / M-13 横幅 | ✅ | 样式与时长按上表 |
| P1-1 AI 标题 | ✅ | 使用 GPT-3.5 映射模型，15s 超时，失败时回退为首句截断 |
| P1-2 Header | ✅ | computed `position: static` |
| P1-3 Share | ✅ | 创建、重复分享保持同一 URL、他人可读不可删、只读页、Data controls → Shared links 管理；剪贴板被拒时在弹窗内显示链接供手动复制 |
| P1-4 更好 / 更差 | ✅ | 真实 Regenerate 后出现，点 Same 后保存并消失 |
| P1-5 反馈弹窗 | ✅ | 真实点踩后保存 `down + untrue + 文本`；改变评分会清除旧说明 |
| P1-6 账户菜单 | ✅ | 移除 Plugin store |
| P1-7 会话过期 | ✅ | 不再阻断：自动开新会话，消息内显示 “Code interpreter session expired”，并告知模型旧变量已丢失；托管路径由协议夹具测试覆盖 |
| P2-1 发送按钮色 | ✅ | GPT-4 实测为 `#AB68FF` |

测试：`npm test` 19 通过、0 失败、1 跳过（真实 Docker 测试需显式开启）；`RUN_DOCKER_TESTS=1` 的真实 Docker 测试单独通过；`npm run build` 通过。新增断言：标题事件早于 done、分享权限与快照、反馈说明、比较结果、过期自动重启、重名命名。

### 未完成或未验证

- **Docker 路径的过期自动重启**：需要等 20 分钟空闲才能触发，没有做真实验证；托管路径已由夹具覆盖。
- **`prefers-reduced-motion`**：CSS 与 JS 都已处理，但浏览器工具无法模拟该设置，没有实测。
- **两处 7 月证据与 8 月记忆可能不一致，暂不改**：按钮文字（7 月为 “Regenerate response”，现为 “Regenerate”）、占位符（7 月为 “Send a message.”，现无句号）。需要 8 月构建或截图才能定。
- **阶段 C 中仍无证据的项目没有动**：移动端汉堡图标、消息列宽断点、Help & FAQ 菜单项。

### 触及的文件（主目录）

修改：`shared/types.ts`、`server/chat-helpers.ts`、`server/provider.ts`、`server/store.ts`、`server/index.ts`、`app/App.tsx`、`app/components.tsx`、`app/Markdown.tsx`、`app/FormattedText.tsx`、`app/api.ts`、`app/main.tsx`、`app/style.css`、`tests/chat-helpers.test.ts`、`tests/protocol.test.ts`、`tests/stateless.test.ts`、`tests/tool-breaker.test.ts`
新增：`app/motion.ts`、`app/Share.tsx`
数据库：新增 `shares` 表（启动时自动创建）。

## 8. 动态头像与任务动词（2026-12-01 追加）

起因：用户提供的 4 张 OpenAI 官方演示截图，依次为 `</>` 加 “Working...”、“T” 加流式文本、饼图加 “Calculating...”、OpenAI 标志加 “Finished calculating”。

### 7 月构建中的证据

- **头像随步骤变化**：消息轮组件在**本轮仍在生成**且账户具备 Browsing / Code Interpreter / Plugins 任一能力时，按本轮最新一条消息的类型选择图标：文本为 `text`，浏览为 `browsing`，代码或代码输出为 `code`，插件为该插件的 logo（找不到时用 `plugin`）。生成结束后回到 `openai` 标志。
- **背景色**：取当前模型配置的 `backgroundColor`（GPT-3.5 为 `#19c37d`，GPT-4 为 `#AB68FF`）；只有缺少模型色时才回退到深绿 `#1a7f64`。这解释了截图中 `</>` 的绿色比 OpenAI 标志更深。
- **图标出处**：`text` 为 Feather “type”（即 T），`browsing` 为 Feather “search”，`plugin` 为 Feather “layers”，`code` 为 Heroicons v1 “code”（`</>` 带斜杠）。均为 MIT 开源图标；本项目改用 lucide（Feather 的延续）加 Heroicons 路径实现，没有复制产品代码。
- **动词**：7 月构建只有 “Working...” / “Finished working”。“Calculating...” / “Finished calculating” 和饼图头像只出现在用户提供的官方演示中，属于演示证据，不在 7 月构建里。

### 实现规则

| 本轮最新步骤（生成中） | 头像 | 胶囊文字 |
| --- | --- | --- |
| 正在流式输出文本 | T | — |
| Python，代码读写文件（`/mnt/data`、`open(`、`read_csv`、`to_csv`、`os.listdir` 等） | `</>` | Working... → Finished working |
| Python，纯计算或作图（保存图表的 `savefig` 不算文件操作） | 饼图 | Calculating... → Finished calculating |
| 插件 | 该插件图标 | Using X... → Used X |
| Python 输出的图片或内联提示 | 沿用上一步的图标 | — |
| 生成结束 | 回到原有静态头像 | — |

背景始终是模型色。代码尚未写出时，沿用同一回答中上一个 Python 步骤的类别，以减少标签跳变。分类逻辑在 `app/task-kind.ts`，单测 `tests/task-kind.test.ts` 以两张演示截图为基准。

### 实测（真实网关加本地 Docker）

- 作图请求（1/sin(x)）：头像依次为 静态 → 饼图 → T → 静态；胶囊为 “Calculating...” → “Finished calculating”；饼图背景实测 `rgb(171,104,255)`。
- 文件请求（重新读取 sales_2023.csv）：头像依次为 `</>`（Working... → Finished working）→ 饼图（对内存中的 DataFrame 计算，Calculating...）→ T → 静态。

### 已知取舍

- 静态头像已按 7 月构建统一为模型色底的 OpenAI 标志（Code Interpreter 模式也是紫底 `gpt-4.png`，用户确认）。原紫底终端图标 `code-interpreter.png` 不再被引用，文件仍保留在仓库中。
- 规则以“是否接触文件”区分，所以对已载入内存的数据做第二步分析会显示 “Calculating”。这与演示中的划分一致，但不是官方算法，官方规则未知。

## 9. 修复：“Four Python sessions are already running”（2026-12-01）

**原因。** 本地 Docker 执行器对整台 Colima VM 设有 4 个 Python 沙箱的上限。每个 Code Interpreter 会话的沙箱要空闲 20 分钟才回收，达到上限后新会话会被直接拒绝。此外，没有任何会话引用的孤儿容器永远不会被回收：这次占位约 1 小时的那个，是此前真实 Docker 测试使用临时数据库留下的。原版 2023 产品不存在用户可见的此类上限。

**修复。**
- 达到上限时，自动回收最久未用的空闲沙箱。最近约 2.5 分钟内用过（执行超时加 30 秒）或属于同一会话的沙箱不会被回收；只有所有沙箱都在忙时，才提示 “All 4 Python sessions are busy right now. Try again in a minute.”
- 空闲时间取三者中最新的一个：进程内记录、会话里保存的 `containerLastUsed`、容器启动时间。这样服务重启后仍然准确。
- 被回收沙箱的会话不受影响：下次发消息时，消息内显示 “Code interpreter session expired”，并自动开新会话。
- 定期清理会移除没有会话引用、且已超过空闲窗口的孤儿容器。
- 真实 Docker 测试结束时，会删除带本测试 owner 标签的全部容器。
- 上限可用 `MAX_SANDBOXES` 配置（默认 4，范围 1–32）。

**验证。**
- 单测 `tests/sandbox-reclaim.test.ts`：按最久未用回收、保护窗口、同会话保护、超额多个回收。
- 全套 22 项通过。在已有 4 个沙箱运行时跑真实 Docker 测试也通过，且没有残留。
- 浏览器连续新建 3 个会话发送 “(988+188)×7741”：全部得到 9,103,416，沙箱数始终为 4。
- 被回收的会话再次发问：先显示过期提示，随后正常算出结果。这一步同时实测了 Docker 路径的过期自动重启（第 7 节中原列为未验证）。

## 10. 上传按钮与附件卡（2026-12-01）

### 证据

- **7 月 7 日构建的上传按钮**：`rounded-full bg-gray-500 p-0 text-white hover:bg-black`，内为小号 Feather “plus”，提示 “Upload file”。即实心灰圆加白色 “+”，不是我们之前的描边圆。
- **8 月的上传按钮**：用户提供的截图为输入框内左侧、无圆框的灰色 “file-plus” 图标（文档轮廓、右上折角、中下方 “+”）。推测随 8 月 3 日的多文件上传一起替换。目标是 8 月，因此采用此样式（lucide `FilePlus`）。
- **附件卡，来自 7 月构建的 `FileTile` 组件**：
  - 整体：`group relative inline-block text-xs text-gray-900`。
  - 左侧图标块：`rounded-l-md bg-gray-500 px-2 py-2 text-white`，内为 Heroicons v2 实心 document，20px。
  - 右侧文件名：`max-w-xs truncate rounded-r-md bg-gray-50 px-3 py-2 font-medium`。
  - 图片：40×40 圆角缩略图。
  - 输入框中：外层 `mb-3`，左对齐；只能移除，移除按钮为右上角的小圆徽标（灰底白 ×，悬停变黑，桌面端仅悬停显示，提示 “Remove file”）；上传进度为同一位置的蓝色小圆环（120 viewBox，r=45，描边 20）。
  - 消息中：可下载，悬停时图标块变黑并换成 Feather “download”。
  - 没有暗色变体。

### 原先的问题

附件卡高 40px、白底、粗边框加阴影、13.5px 粗体、× 在行内，比原版大且重，看起来别扭。上传按钮是描边圆加 “+”。

### 修改

- 上传按钮：无边框的灰色 FilePlus（16px），悬停变亮。
- 附件卡：按 FileTile 重做，实测高 36px（与 `py-2` 加 20px 图标一致）、左对齐；移除徽标、进度环、图片缩略图、消息内悬停下载均按证据实现。输入框中的卡不提供下载。
- 修复两处类名冲突：卡片的 `composer` / `message` 变体类与输入框 `.composer`、消息行 `.message` 的样式重名，曾导致卡片外套一层大框。现改为 `tile-composer` / `tile-message`。
- 上传文件会提前创建会话，导致侧栏留下空的 “New chat”。侧栏 API 现在只列出已发送过消息的会话（`listVisible`）；数量上限和过期清理仍使用完整列表，空会话照常计入、照常清理。

### 验证

- 22 项测试全部通过。认证测试改为通过 `GET /chats/:id` 验证跨会话持久化，并新增断言：空会话不出现在侧栏。
- 浏览器实测：输入框中的卡高 36px、左对齐；悬停只出现右上角移除徽标；发送后消息中的卡悬停变黑并显示下载箭头，链接正确；侧栏不再出现空的 “New chat”。

## 11. 阶段 D：状态与限额（2026-12-02）

依据 [aug2023-feature-gap-plan.md](aug2023-feature-gap-plan.md) 第 4 节的 G2、G6、G8、G9。

| 编号 | 改动 | 验证 |
| --- | --- | --- |
| G2 错误文案 | 新增 `server/errors.ts` 分类错误。回复里只显示一句 2023 风格短句（“Something went wrong…”、“network error”、“Too many requests in 1 hour…”、“The message you submitted was too long…”），原始原因收进可折叠的 Details；`failure` 事件不再弹页面级红条 | 单测 `tests/errors.test.ts`；浏览器实测 Docker 上下文不存在时显示 “Code interpreter is unavailable right now…”，Details 中含原始报错和启动命令 |
| G2 沙箱状态 | `GET /api/sandbox/health`；Settings → Backend 显示状态点和 “Check again”；GPT-4 Code Interpreter 模式下沙箱不可用时，输入框上方显示灰色提示；`npm start` 启动时打印一行警告 | 集成测试 `tests/limits.test.ts`；浏览器实测红点、提示、切到 GPT-3.5 后提示消失 |
| G6 快捷键 | ⌘⇧⌫ 弹出 “Delete chat?” 确认框；快捷键列表新增 Delete chat | 浏览器实测弹窗、删除后回到新会话 |
| G8 Free / Plus | Free 账号的设置中不再有 Beta features，账户菜单显示 “Settings”；GPT-4 介绍新增 “GPT-4 currently has a cap of 50 messages every 3 hours.” | 浏览器实测（新注册的 Free 测试账号） |
| G8 模拟限额 | `GPT4_CAP=50/3h`（默认关闭）：按账号滑动窗口计数，超出返回 429 `gpt4_cap`；页面显示 “You've reached the current usage cap for GPT-4…” 和 “Use default model” | 单测滑动窗口；集成测试第 3 条被拒、会话不新增消息、GPT-3.5 不受限；浏览器实测横幅与一键切换 |
| G9 保持登录 | `SESSION_TTL_HOURS` 默认 168 → 720（30 天） | `.env.example`、DEPLOY.md、implementation.md 已同步 |

顺带修正：原来的 Docker 超时文案仍提示 “Reset Python session”，但该按钮早已移除；现改为说明会话已重置、直接发消息即可继续。

测试：`npm test` 28 通过、0 失败、1 跳过（真实 Docker 测试需显式开启）；`npm run build` 通过。

**注意**：主目录 `.env` 里显式写了 `SESSION_TTL_HOURS=168`，会覆盖新默认值；要 30 天需手动改为 720 或删掉这一行。

**未验证**：`rate_limited`、`too_long`、`network` 三类只有单测覆盖，没有用真实网关触发过。

## 12. 阶段 E：对话增强（2026-12-02）

依据 [aug2023-feature-gap-plan.md](aug2023-feature-gap-plan.md) 第 4 节的 G1、G3。

| 编号 | 改动 | 验证 |
| --- | --- | --- |
| G1 Suggested replies | 回复完成后，页面另发 `POST /api/chats/:id/messages/:messageId/suggestions`，服务端用 GPT-3.5 映射模型生成 2–3 条用户可能的追问（JSON 数组，15 秒超时），存入该条消息的 `suggestions`。输入框上方以圆角小卡显示，点击即发送；开始输入、上传、生成中或发出新消息后淡出。不阻塞生成和 Stop 按钮；失败不缓存，日志记录一行。`SUGGESTED_REPLIES=off` 关闭 | 单测解析（JSON、列表、去重、截断）；集成测试：只为最新回复生成、结果存储并复用、非最新消息 404；浏览器实测真实网关生成 3 条、点击后发送 |
| G3 Chat history & training | Settings → Data controls 的开关（按浏览器保存，与 2023 年一致）。关闭后新会话带 `ephemeral: true`：不进侧栏、不生成标题，侧栏换成 “Chat History is off for this browser.” 说明和 “Enable chat history” 按钮；这类会话 30 天后由 `cleanup()` 删除（`EPHEMERAL_RETENTION_DAYS`）。重新开启后旧的临时会话不会出现 | 集成测试：临时会话不在 `/api/chats` 中、可直接打开、未调用标题生成；浏览器实测开关、侧栏说明、重新开启后列表不含临时会话 |

**取舍与未验证：**
- Suggested replies 的外观已有一手证据（2026-12-03 更新）：Dharmesh Shah 在 2023-08-03（功能上线当天）发的推文截图（https://x.com/dharmesh/status/1686959157390331904）显示，建议回复在回复下方的操作行里，与 Regenerate 同一行：左边是两张带浅色边框、小圆角的卡片，文字左对齐、可换行，没有图标；右边是 Regenerate 按钮。推文原话说追问建议显示在输出的底部。现在默认按此实现（最多 2 条，与 Regenerate 同一行，不再单独占行，避免挤压阅读区域）；可选功能"Suggested replies under the reply"改为放在对话末尾、随对话滚动。
- 注意区分：多家媒体（VentureBeat、Analytics India Magazine）配图标为"suggested replies"，实际是新对话里输入框上方的四张 Prompt examples 卡片，不是追问建议。
- 说明文案改写了与本地项目不符的部分：不提“用于训练模型”，改为“存储在本服务器不超过 30 天”。
- 30 天清理只读过代码，没有做时间推进的自动化测试。

测试：`npm test` 30 通过、0 失败、1 跳过；`npm run build` 通过。

## 13. 可选功能（Settings → Optional features，2026-12-02）

所有项都是按浏览器保存的开关（localStorage `revival-optional-features`），默认只开「Verify that code actually ran」。服务器相关的几项随每次发送请求一起提交（`options`）。

| 开关 | 作用 | 位置 |
| --- | --- | --- |
| Verify that code actually ran（默认开） | 回答里链接了本轮没有任何代码生成的 `/mnt/data` 文件时，服务器插入提示并要求模型实际运行一次；前端把找不到的文件链接显示为删除线 +「File not found」 | `server/provider.ts`、`app/Markdown.tsx` |
| Compact sandbox notice | 沙箱不可用提示收成一行（Details 展开命令），只在新对话显示 | `App.tsx` |
| Interface version | August 3 / August 29：切换 Code Interpreter ↔ Advanced Data Analysis 的菜单、页眉、Beta 开关、页脚版本 | `app/options.ts` `ciName` |
| 2023 answer style | 指令追加 2023 年中风格约束 | `STYLE_2023` |
| 2023 context window | GPT-4 8K / GPT-3.5 4K：从本地历史重建并裁剪，回答上限 2048/1024 token | `contextLimits`、`trimToTokenBudget` |
| 2023 GPT-4 typing speed | SSE 文本按约 12 token/s 放出，事件顺序不变；Stop 立即放完剩余 | `server/index.ts` `tokenChunks` |
| Let the model see uploaded images（Code Interpreter 组，默认关） | 用户消息里的 PNG/JPEG/WebP/GIF 上传同时作为 `input_image`（detail high）发给模型，每次请求最多 4 张、优先最新的；先校验文件头，只声称是图片的文件不发送。有状态模式只附当前这条消息的图片，无状态网关重放历史时附最近的图片。模型或网关拒绝图片（400）时自动去掉图片重试一次，并告诉模型图片只在 /mnt/data 里。2023 年 7 月的 Code Interpreter 看不到图片，所以默认关 | `server/provider.ts` `attachUploadedImages`、`stripImageParts`；`tests/vision.test.ts` |
| Unlimited GPT-4 messages（Usage limits 组，默认关） | GPT-4 对话跳过 `GPT4_CAP` 限额（这些消息也不计入窗口）和每个对话 200 条消息的上限；模型菜单不再显示限额句子；打开时清掉限额横幅。GPT-3.5 不受影响 | `server/index.ts` `unlimited`、`App.tsx` |
| “Regenerate response” label / Suggested replies under the reply / Mobile menu icon | 证据不足的界面细节，做成可切换 | `App.tsx` |

> 2026-12-03：August footer、Help menu items、Plugin store footer、Delete account、2023-style export 五项已有 8 月 23 日构建的证据，改为默认行为并移除开关（见 §15）。

同时修正（不是开关）：页面加载时账户信息到达前模型切换器先占位，不再闪 GPT-3.5；侧边栏当前对话标题不再被三个操作图标盖住；Esc 可以关闭「?」菜单和账户菜单。

## 14. 界面语言（Settings → General → Language，2026-12-02）

- 选项：Auto-detect（默认，按浏览器语言选 中文 / 日本語 / English）、English、简体中文、日本語。保存在 localStorage `revival-language`，切换后立即生效，不需刷新；同时设置 `<html lang>`。
- 实现：`app/i18n.ts` 提供 `tx(英文原文, {变量})`、`useLang()`、`formatDate()`。英文原文就是键，`app/locales/zh.ts`、`app/locales/ja.ts` 是对照表（各 517 条），缺失的键回退为英文。带变量的句子使用 `{name}`、`{n}` 等占位符。
- 不翻译：品牌和技术名词（ChatGPT、GPT-4、Plus、Beta、API Key、STDOUT/STDERR、测试卡格式等），以及模型生成的回复内容和插件返回的数据。
- 加新文字时：在组件里写 `tx("English text")`，再把同一键加入两个 locale 文件；没加时界面显示英文，不会报错。

## 15. 边缘设置对齐 2023-08-23 构建（2026-12-03）

证据：Wayback Machine 存档的 2023-08-23 ChatGPT 前端 chunk（`https://web.archive.org/web/20230823023156id_/https://chat.openai.com/_next/static/chunks/2899-4f0d4cd5f7a1ad5d.js`、`1230-6973216b61ca76c5.js` 及 08-03 / 08-23 的 `_app`），从中提取 react-intl `defaultMessage` 约 341 条，只用作文字与行为参考，没有复制官方代码。

| 区域 | 改动 | 位置 |
| --- | --- | --- |
| 页脚 | Plus 用户不显示 “Free Research Preview.”；链接文字 “ChatGPT August 3 Version”（Aug 29 模式显示 August 29），打开 Release notes；复刻说明单独一个 “(Revival)” 按钮 | `App.tsx` |
| 「?」菜单 | 只剩 Help & FAQ、Keyboard shortcuts；深色 175px、12px 字 | `App.tsx`、`style.css` |
| 对话页眉 | 开启自定义指令的对话标题旁显示 ⓘ，悬停提示 “Custom instructions are on and can only be changed at the beginning of the chat.” | `CustomInstructionsInfo` |
| Clear all chats | 标题 “Clear your conversation history - are you sure?”，按钮 Cancel / Confirm deletion | `App.tsx` |
| Data controls | Chat history & training（含 Learn more → Privacy policy）、Shared links Manage、Export data、Delete account 四行；存储说明移到本地 Privacy policy 页面 | `App.tsx` |
| 历史关闭的对话 | 6 小时无活动后过期：GET/发送返回 410 `history_off_expired`，界面显示官方句子；`EPHEMERAL_IDLE_HOURS`（默认 6）可调；30 天清理不变 | `server/index.ts`、`config.ts` |
| Delete account | 4 句警告、无 Cancel；单个全宽按钮，未填好显示 Locked；需 10 分钟内登录过，否则显示提示 + Refresh login（服务器同样校验，返回 403 `session_too_old`） | `App.tsx`、`sessions.logged_in_at` |
| Custom instructions | 新组件：标题 ⓘ 提示、7 行文本框、`n/1500` 计数、Show/Hide tips、右侧 Thought starters 卡片、超 1500 字变红并禁止保存、未改动时 Save 禁用、未保存退出确认（Back / Exit）、首次打开的 “Introducing Custom Instructions” 介绍 | `app/CustomInstructions.tsx` |
| 重新生成后的 👎 | 先弹 “Pick the best answer to improve the model”（Original / New 并排，Neither / Skip），再进入文字反馈；选原答案会切回原分支 | `App.tsx` `pickBestAnswer` |
| 分享弹窗 | 显示 “姓名 · 日期”，“…” 切换 Share your name / Share anonymously（默认匿名）；Code Interpreter 与自定义指令提示；只有标题或署名改动后才显示 Update and Copy Link | `app/Share.tsx`、`shares.anonymous` |
| 分享页面 | 标题 + “作者 • 日期” + 提示框；页脚 Report content \| Terms of use \| Privacy policy；举报弹窗写入 `share_reports` 表；沙箱文件链接显示 “File download not supported in a shared chat” | `app/Share.tsx`、`Markdown.tsx` |
| Shared links 管理 | Name / Date shared 表格，“…” 菜单 Delete all shared links（`DELETE /api/shares`） | `App.tsx` |
| 新账户引导 | 注册 24 小时内首次进入显示 “Tips for getting started”（Ask away / Don't share sensitive info / Check your facts，Okay, let's go） | `App.tsx` |
| 上传错误 | “File is too large. Maximum file size is {size}MB” / “Too many files uploaded. Maximum number of files at a time is {maxNum}” | `App.tsx` |
| GPT-4 限额 | 重置时间到后横幅改为 “You previously reached your usage cap for GPT-4, but you can now try sending your message again” + Try again | `App.tsx` |

测试：`tests/aug23-parity.test.ts` 覆盖 loginAt、匿名分享与署名、举报、删除全部分享、6 小时过期、10 分钟登录限制。

未核实：August 29 构建的同类 chunk、侧边栏/账户菜单所在 chunk 没有存档，这两处仍按旧证据。

## 16. 插件商店补齐（2026-12-03）

依据仍是 2023-08-23 构建中的 `PluginStoreModal.*`、`StoreDisclaimerModal.*` 文案。

| 项目 | 改动 | 位置 |
| --- | --- | --- |
| 首次打开说明 | 第一次打开插件商店弹出 “About plugins”：第三方提供、可能发送对话/自定义指令/所在地、自动决定何时使用三句官方原文；About plugins + OK（localStorage `revival-plugin-store-disclaimer`） | `App.tsx` |
| Developer info | 每张卡片底部 “Developer info” 弹出：提供方、数据会发到哪里、网站 / 使用条款 / 隐私政策链接 | `Plugin.developer`（`server/plugins.ts`） |
| 搜索无结果 | 显示 “Try a different query or category” | `App.tsx` |
| Installing / Uninstalling | 安装、卸载时按钮显示过渡状态，等服务器保存完成 | `toggleInstallPlugin` |
| 安装列表跟账号走 | 新表 `plugin_prefs`，`PUT /api/plugins/prefs`，bootstrap 返回 `pluginPrefs`；第一次使用时把浏览器里原有的列表上传一次 | `server/store.ts`、`server/index.ts` |
| 中性名称 | ScholarAI (arXiv) → arXiv Papers，Link Reader → Web Page Reader，Show Me Diagrams → Diagrams，描述去掉 “Wolfram-style”；内部工具 id 不变，旧对话不受影响 | `server/plugins.ts` |
| Diagrams 出图 | 插件校验 Mermaid 后，用 `MODEL_IMAGE`（默认 wan2.7-image）经同一 API 地址和 Key 的 `/images/generations` 生成图片；返回 URL 时服务器立即下载（仅 https、仅图片字节、≤10 MB），存为对话文件并内联显示，图下标注 “Generated by plugin”。图片不回传给模型，只告诉它“已显示”。生图失败时仍返回 Mermaid 源码 | `generatePluginImage`、`storePluginImage`（`server/provider.ts`） |

测试：`tests/plugin-store.test.ts`（账号级保存、非法 id、出图并内联、生图失败回退、名称与开发者信息）。

## 17. 新增 4 个高频插件（2026-12-04）

不引入自制插件或第三方插件安装（商店底部原有的“开发你自己的插件 / 安装未经验证的插件”仍只是 2023 界面的说明入口）。

| 插件 | 工具 | 数据来源 | 说明与限制 |
| --- | --- | --- | --- |
| Image Generator（创作） | `generate_image` {prompt, shape} | `.env` 的 `MODEL_IMAGE` 经 `OPENAI_BASE_URL` 的 `/images/generations` | square 用 `IMAGE_SIZE`，landscape 1280x720，portrait 720x1280；网关 400 时退回 `IMAGE_SIZE`。每次调用都会真实计费。图片存为对话文件（“由插件生成”），不回传给模型。 |
| Market Quotes（金融） | `market_quote` {operation: quote/search, symbol, query, range} | Yahoo Finance 非官方公开接口（chart v8 / search v1） | 美股、A 股（.SS/.SZ）、港股（.HK）、日股（.T）、指数、外汇（=X）、加密（-USD）；名称自动先搜索再取价；走势降采样至 ≤30 点；价格可能延迟，不构成投资建议。 |
| Maps & Routes（出行） | `maps` {operation: geocode/nearby/route, …} | Photon（地理编码）、Nominatim（周边，bounded 搜索）、FOSSGIS OSRM（car/bike/foot 路线） | 周边 20 个类别，半径 100–5000 m，直线距离排序，最多 15 条；路线给距离、时长与 OSM 导航链接；无实时路况、无公交换乘、无营业时间/评分。遵守 OSM 公平使用。 |
| QR Code（实用工具） | `qr_code` {text ≤1200, label} | 本机 `qrcode` 库（MIT） | 完全离线；512px PNG，纠错等级 M；识别链接 / Wi-Fi / vCard。 |

商店分类新增“创作”“出行”；图标：ImagePlus、ChartCandlestick、MapPinned、QrCode。测试：`tests/new-plugins.test.ts`（二维码 PNG、形状→尺寸、Yahoo 与 OSM 解析用 mock fetch、生图/二维码在真实服务端成为内联文件、方形回退）。

### 17.1 Diagrams 改为本地绘制（2026-12-04）

生图约 3 美分一张，流程图这类结构化图不值得走模型。`diagram_maker` 现在只校验 Mermaid 源码，服务端在回复里加一个 `{type:"diagram", title, mermaid}` 片段（SSE 事件 `diagram`），浏览器用打包进来的 `mermaid@12`（MIT，按需加载的独立 chunk，不访问 CDN）以 `securityLevel: "strict"`、`htmlLabels: false` 画成 SVG，白底卡片同内联图表。卡片下方：“本地绘制 · SVG · PNG · 查看源码”；PNG 由 canvas 转换（无 foreignObject，不会污染画布）。语法错误时显示“无法绘制此图表”和源码。工具输出只给模型一句“已本地渲染并展示”，不再回传源码。需要插画、照片类图片时才用 Image Generator 调模型。

