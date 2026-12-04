# 落地计划：自适应工具预算 + 2023 Code Interpreter 环境还原（核心包）

状态：已实施（2026-12-03），实测结果见第 11 节。本计划只覆盖核心包，扩展包（OpenCV、ffmpeg、pyarrow、jieba 等）本期不做。审核结论见第 9 节。

## 0. 现状（实测）

| 项目 | 现值 | 位置 |
|---|---|---|
| Colima 虚拟机 | 2 CPU · 2 GiB 内存 · 12 GiB 磁盘 | `colima list` |
| 沙盒镜像 | `july2023-python:1`，652 MB | `sandbox/Dockerfile` |
| 已装 Python 包 | ipython、numpy、pandas、matplotlib、pillow、openpyxl、pypdf、xlrd | 同上 |
| 单容器限制 | 1 CPU · 512 MB（无 swap）· 64 进程 · 128 文件句柄 · 断网 · 只读根目录 | `server/docker-sandbox.ts:299-323` |
| `/mnt/data` | tmpfs 128 MB（计入容器内存） | 同上 |
| `/tmp` | tmpfs 64 MB | 同上 |
| 单次执行超时 | 120 s（`EXECUTION_TIMEOUT_MS`） | `server/config.ts:76` |
| 工具预算 | 固定 5 轮 / 8 次（`MAX_TOOL_ROUNDS` / `MAX_TOOL_CALLS`，上限 12 / 24） | `server/config.ts:77-78` |
| 预算写在哪 | 系统指令里（`buildToolBudgetBlock`）+ 每个工具结果的 `_tool_budget` 字段 | `server/prompts.ts:68`、`server/provider.ts:383` |
| 预算生效范围 | 只对 function 工具生效：本地 Docker 的 python、插件。OpenAI 托管的代码解释器不受此预算控制 | `server/provider.ts:590` |

已发现的问题：

1. 模型以为有 SciPy、scikit-learn、statsmodels 等，实际镜像里没有，`import` 会直接失败。
2. 上传上限是 10 个 × 20 MB = 200 MB，但 `/mnt/data` 只有 128 MB，而且 tmpfs 占的是容器那 512 MB 内存。
3. 预算数字写在系统指令里，如果每条消息预算不同，指令前缀每轮都变，会让刚加的提示缓存失效。
4. 中文 / 日文图表标签显示成方框（镜像里没有 CJK 字体）。

## 1. 目标与不做的事

目标：

- 按用户消息的复杂度自动选预算档位，简单问题少花轮次，复杂任务够用。
- 判断完全离线：本地规则打分，不额外调用模型，不花 token。
- 补齐 2023 年分析常用的核心包和中文字体，让沙盒行为更接近原版。
- 不破坏提示缓存。

不做：

- 扩展包（OpenCV、scikit-image、音视频、pyarrow、jieba、wordcloud、lightgbm）。
- 2023 年之后才有的功能（例如 2024 年的交互式表格）。
- 插件模式的自适应预算：本期插件仍固定 5 轮 / 8 次，见第 9 节决策点 2。
- 改动收录的 2023 系统提示词原文。

## 2. 复杂度判断（新文件 `server/complexity.ts`）

### 2.1 接口

```ts
export type BudgetTier = "T0" | "T1" | "T2" | "T3" | "T4";
export type ComplexityInput = {
  text: string;                 // 本条用户消息
  files: { name: string; size?: number }[];  // 本条消息附带的文件
  sessionFileCount: number;     // 本对话之前已上传、仍在沙盒里的文件数
  previous?: {                  // 上一条助手回复
    tier?: BudgetTier;
    tripped: boolean;           // 上次是否用完了预算
    endedWithError: boolean;    // 上次最后一次运行是否报错
  };
};
export type ComplexityResult = {
  tier: BudgetTier;
  score: number;
  reasons: string[];            // 例如 ["2 files", "regression", "chart"]，写日志、给模型、给设置页
};
export function classifyComplexity(input: ComplexityInput): ComplexityResult;
```

纯函数，无 I/O，便于单测。

### 2.2 打分规则（从 0 分开始）

| 信号 | 规则 | 加分 |
|---|---|---|
| 附件数量 | 每个文件 +1，最多 +3 | 0–3 |
| 压缩包 | 含 `.zip` | +2 |
| 数据体量 | 本条附件总大小 > 5 MB | +1 |
| 引用已有文件 | 本条无附件，但对话里有文件且消息提到"这个文件 / 表 / 数据 / the file / this data / このファイル" | +1 |
| 子任务数 | 编号列表（1. 2. / ① ②）、分号分隔、"然后 / 并且 / 接着 / 再 / and then / also / それから / さらに"，★ 以及题目数量（"这 4 道题""5 problems""3つの問題"，"第二题"这类序数不算）；每多一个子任务 +1，最多 +3 | 0–3 |
| ★ 数学 | 函数、导数、积分、极值、单调、凹凸、拐点、渐近线、证明、不等式、矩阵、数列、概率、几何、derivative、integral、proof、inequality、微分、積分、証明 等（"correlation matrix" 不算） | +2 |
| ★ 详细作答 | 详细、详尽、深入、全面、逐题、解题过程、step by step、in detail、thorough、詳しく、丁寧に | +1 |
| ★ 图片附件 | 含 png / jpg / webp 等图片（需要识别图中内容） | +1 |
| 可视化 | 画图、图表、可视化、柱状图、折线图、plot、chart、graph、visualize、グラフ、可視化 | +1 |
| 多图 | "每个 / 分别 / 所有列 / for each / every column / それぞれ" 与可视化同时出现 | +1 |
| 统计 | 回归、相关、显著性、检验、方差分析、时间序列、regression、correlation、t-test、ANOVA、time series、回帰、相関、検定 | +2 |
| 机器学习 | 聚类、分类、预测、训练、模型、特征、cluster、classify、predict、forecast、train、model、feature、クラスタ、分類、予測、学習 | +2 |
| 数据清洗 | 清洗、合并、透视、去重、缺失值、clean、merge、join、pivot、dedupe、missing、結合、欠損 | +1 |
| 交付文档 | 报告、生成 Word / PPT / PDF、幻灯片、report、dashboard、docx、pptx、レポート、スライド | +2 |
| 导出表格 | 导出 / 保存为 Excel、CSV，export to xlsx / csv，エクスポート（一行代码即可，所以只 +1） | +1 |
| 迭代计算 | 模拟、优化、调参、对比多个、蒙特卡洛、simulate、optimize、tune、compare models、Monte Carlo、シミュレーション、最適化 | +2 |
| 消息长度 | > 400 字符 +1，> 1200 字符 +2 | 0–2 |

关键词表放在 `complexity.ts` 顶部的常量里，中英日各一组；同一类只计一次。

### 2.3 分数到档位

| 档位 | 条件 | 轮数 / 调用次数 | 单条回复总时长上限 |
|---|---|---|---|
| T0 | 无附件、无已有文件引用、没有任何计算 / 代码类关键词（纯解释、闲聊） | 2 / 3 | 4 分钟 |
| T1 | 0–1 分（如"2 的 100 次方是多少"、单位换算） | 4 / 6 | 5 分钟 |
| T2 | 2–3 分（一个文件 + 一张图、一道数学题） | 6 / 10 | 8 分钟 |
| T3 | 4–7 分（多文件、多图、统计建模、多道题） | 9 / 16 | 12 分钟 |
| T4 | ≥ 8 分（完整分析报告 + 多个导出文件、ML 流程、图片里的多道数学题详解） | 12 / 24 | 15 分钟 |

> 2026-12-03 重新校准：实际使用中 T1/T2 经常不够用（例如图片里 4 道函数题的详细分析只拿到 T1 的 3 轮 / 4 次）。T1–T3 的额度和时长都调高（原为 3/4、5/8、8/14），T3 的分数下限从 5 降到 4，并新增下面带 ★ 的信号。

上下文修正：

- 消息是"继续 / 接着 / continue / go on / 続けて"，且上一条回复用完了预算：档位 = 上一档 + 1（最高 T4）。
- 对话里已有文件：最低 T1（包括"谢谢"这类消息）。
- ★ 上一条回复用完了预算（不限于"继续"）：档位 = max(本条档位, 上一档) + 1（最高 T4）。
- 上一条回复以报错结束：本条起始多给 1 次修复额度（见 3.2）。

### 2.4 示例（会写进测试）

| 消息 | 附件 | 预期 |
|---|---|---|
| 解释一下什么是标准差 | 无 | T0 |
| 1 美元等于多少日元，按 150 算 1234 美元 | 无 | T1 |
| 帮我看看这个表，画一下每月销售额 | sales.csv | T2 |
| 合并这两个表，按地区做回归，并分别画出各地区的趋势图 | 2 个 csv | T3 |
| 清洗数据、聚类分析、写成 Word 报告并导出图表 | data.zip | T4 |

## 3. 预算运行时（改 `server/provider.ts`、`server/prompts.ts`、`server/config.ts`）

### 3.1 档位接入

- `generate()` 开始时，从 `c.messages` 取本条用户消息、`files`、上一条助手消息，调用 `classifyComplexity`。
- 把档位、原因写到助手消息上（新字段 `answer.budgetTier`、`answer.budgetTripped`），供下一轮的"继续"判断和设置页展示。
- 日志：`[budget] chat xxxxxxxx · T3 (2 files, regression, chart) → 8 rounds / 14 calls / 10 min`。

### 3.2 运行中调整

- **修复额度**：python 运行返回错误（payload 有 `error`，或输出里有 `Traceback`）时，若还剩修复额度（每条回复 2 次），轮数和调用次数各 +1，但不超过上限。
- **死循环检测**：连续两次报同一个错误（异常类型 + 最后一行相同），立刻触发熔断，让模型直接总结，不再浪费轮次。
- **总时长**：从回复开始计时，超过该档位的总时长上限后，下一轮开始前触发熔断。正在运行的代码不打断（仍受 120 s 单次超时约束）。

### 3.3 配置

| 环境变量 | 默认 | 说明 |
|---|---|---|
| `TOOL_BUDGET_MODE` | `adaptive` | `fixed` = 回到旧行为，用 `MAX_TOOL_ROUNDS` / `MAX_TOOL_CALLS` |
| `ADAPTIVE_MAX_ROUNDS` | 12 | 自适应模式的总上限（含修复额度） |
| `ADAPTIVE_MAX_CALLS` | 24 | 同上 |

你的 `.env` 里 `MAX_TOOL_ROUNDS=5` 不用改：自适应模式下它不再起作用，固定模式下照旧。

设置页 → 可选功能新增开关"自适应工具预算"（默认开）；关掉后该浏览器发出的请求走固定 5 / 8。

### 3.4 不破坏提示缓存

- 系统指令里的预算段落改成不含数字的固定文字："本条回复有工具预算，剩余额度见每个工具结果的 `_tool_budget` 字段"。所有档位、所有轮次，这段都一样。
- 本条回复的具体额度（"Tool budget for this reply: 8 rounds / 14 calls, tier T3: 2 files, regression, chart"）作为一条短说明附在输入最末尾，不影响前缀。
- "FINAL TOOL CHANCE"、"Tool access paused" 这类提醒也从指令挪到最后一个工具结果的 `_tool_budget.instruction` 里（现在就有这个字段）。
- 现有测试里依赖这些文字在指令中的断言会相应修改。

## 4. 沙盒环境还原（改 `sandbox/Dockerfile`、`sandbox/runner.py`）

| 项目 | 做法 |
|---|---|
| 核心包 | 见第 5 节，写进新文件 `sandbox/requirements.txt`，全部固定版本 |
| CJK 字体 | `apt install fonts-noto-cjk`（一个字体文件同时覆盖简体、繁体、日文、韩文） |
| matplotlib 默认字体 | 新文件 `sandbox/matplotlibrc`：`font.sans-serif: Noto Sans CJK SC, DejaVu Sans`，`axes.unicode_minus: False`；用 `MATPLOTLIBRC` 指向它 |
| 字体缓存 | 构建镜像时预先生成 matplotlib 字体缓存，容器启动时复制到 `/tmp/matplotlib`，避免每个新容器花几秒重建 |
| 预热 | runner 启动时在内核里预先 `import numpy, pandas, matplotlib.pyplot`，减少第一次运行的等待 |
| pandas 显示 | `display.max_columns=50`、`display.width=200`，让 DataFrame 以完整文本表输出 |
| 警告 | 过滤 FutureWarning / DeprecationWarning，避免刷屏 |
| 并行 | 环境变量 `LOKY_MAX_CPU_COUNT=1`，防止 scikit-learn 按宿主机核数开进程撞上 64 进程限制 |
| 输出截断 | 界面的"显示过程"照旧最多 10 万字符；回传给模型的输出按估算 token 截断，保留开头和结尾各一半，中间换成 `[... N characters truncated ...]`。`TOOL_OUTPUT_MODEL_TOKENS` 可调，默认 6400 |
| 编码 | 只安装 `charset-normalizer`，不修改 `pd.read_csv` 的行为 |

## 5. 核心包清单

镜像目标 ≤ 1.2 GB。以下大小为估计值，构建后实测并写回本文档。

| 包 | 用途 | 估计大小 |
|---|---|---|
| scipy | 科学计算、积分、信号、统计检验 | ~110 MB |
| statsmodels（含 patsy） | 回归、时间序列、方差分析 | ~45 MB |
| scikit-learn（含 joblib、threadpoolctl） | 聚类、分类、回归、预处理 | ~45 MB |
| seaborn | 统计图表 | ~2 MB |
| sympy（含 mpmath） | 符号数学、微积分 | ~75 MB |
| networkx | 网络图分析 | ~10 MB |
| python-docx、lxml | Word 文档 | ~15 MB |
| python-pptx | PPT 文件 | ~2 MB |
| reportlab | PDF 文档制作 | ~10 MB |
| pdfplumber（含 pdfminer.six） | PDF 表格和文字提取 | ~15 MB |
| xlsxwriter | 带格式的 Excel | ~2 MB |
| tabulate | 文本表格 | <1 MB |
| beautifulsoup4 | HTML 解析 | ~1 MB |
| charset-normalizer | 编码检测 | ~1 MB |
| pyxlsb、odfpy | `.xlsb` / `.ods` | ~2 MB |
| fonts-noto-cjk（apt） | 中日韩字体 | ~90 MB |

合计约 430 MB，镜像预计约 1.1 GB；虚拟机 12 GiB 磁盘足够。

新镜像打标签 `july2023-python:2`，保留 `:1` 方便回退。`scripts/` 里的构建脚本同步更新。

## 6. 资源调整（改 `server/docker-sandbox.ts`、`server/config.ts`）

| 环境变量 | 默认 | 说明 |
|---|---|---|
| `SANDBOX_MEMORY_MB` | 1024 | 原来写死 512；装了 scipy / sklearn 后，导入加计算需要更多余量 |
| `SANDBOX_DATA_MB` | 256 | `/mnt/data` 大小，原来写死 128。tmpfs 占容器内存，所以和上一项一起调 |
| `SANDBOX_CPUS` | 1 | 原来写死 1，仅改为可配置 |

虚拟机总共 2 GiB 内存：1 个容器用满 1 GiB 没问题；两个以上对话同时跑大数据时可能被系统杀掉。是否把虚拟机升到 4 GiB 见第 9 节决策点 3。

## 7. 界面与文档

- 设置 → 可选功能：新增"自适应工具预算"开关。
- 设置 → 后端：新增"工具预算"一行，显示模式和最近一条回复的档位，例如"自适应 · 上一条 T3（8 / 14）"。
- 新文字加入 `app/locales/zh.ts`、`app/locales/ja.ts`。
- 文档：`docs/implementation.md` 新增一节；`docs/local-docker.md` 更新镜像内容和资源参数；`.env.example`、`DEPLOY.md` 补新变量。

## 8. 测试与验收

| 测试 | 内容 |
|---|---|
| `tests/complexity.test.ts`（新） | 约 60 条中英日样例（`tests/fixtures/complexity.json`），每条写明附件和预期档位，必须全部命中 |
| `tests/tool-breaker.test.ts` | 增加：各档位额度、修复额度、同一错误连续两次熔断、总时长熔断、`fixed` 模式与旧行为一致 |
| `tests/prompts.test.ts` | 增加：不同档位、不同轮次生成的系统指令完全相同（缓存前缀不变） |
| `scripts/sandbox-selfcheck.py`（新）+ `npm run smoke:sandbox` | 在新镜像里逐个导入核心包并记录耗时和内存峰值；画一张中文标签的图并检查没有缺字警告；生成 docx / pptx / pdf 各一个 |

验收标准：

- 镜像 ≤ 1.2 GB。
- 预热后容器内存 < 300 MB；导入全部核心包 < 8 s（冷启动）。
- 中文、日文图表标签正常显示。
- `npx tsc --noEmit` 和全部测试通过；`npm run build` 成功。

## 9. 审核结论（2026-12-03）

1. 档位数字：按第 2.3 节执行。
2. 插件模式：本期不用自适应预算，仍固定 5 轮 / 8 次。
3. 虚拟机内存：暂不升级，除非内存明显不足、已影响正常运行。
4. 回传给模型的输出：扩大到约 6400 token（按估算 token 截断，不按字符）。
5. 启动预热：采用。
6. `.env` 的 `DOCKER_SANDBOX_IMAGE` 改为 `:2`：以后再定，由你自己改。

## 10. 实施顺序

| 步骤 | 内容 | 主要文件 |
|---|---|---|
| 1 | 镜像：requirements、字体、matplotlibrc、字体缓存、runner 预热与显示设置、自检脚本；构建 `:2` 并实测 | `sandbox/Dockerfile`、`sandbox/requirements.txt`、`sandbox/matplotlibrc`、`sandbox/runner.py`、`scripts/sandbox-selfcheck.py` |
| 2 | 资源参数可配置、输出截断 | `server/docker-sandbox.ts`、`server/config.ts`、`server/provider.ts` |
| 3 | 复杂度打分与样例测试 | `server/complexity.ts`、`tests/complexity.test.ts`、`tests/fixtures/complexity.json` |
| 4 | 预算运行时：档位接入、修复额度、死循环检测、总时长、缓存安全的提示位置 | `server/provider.ts`、`server/prompts.ts`、`shared/types.ts` |
| 5 | 设置开关、后端显示、翻译、文档 | `app/App.tsx`、`app/options.ts`、`app/locales/*`、`docs/*`、`.env.example`、`DEPLOY.md` |
| 6 | 全量验证：类型检查、全部测试、构建、沙盒自检 | — |

## 11. 实施结果（2026-12-03）

| 验收项 | 目标 | 实测 |
|---|---|---|
| 镜像大小 | ≤ 1.2 GB | 1.11 GB（删除各包自带的 tests 目录后；删除前 1.34 GB） |
| 导入全部核心包（冷启动） | < 8 s | 1.6–1.8 s |
| 导入后内存 | < 300 MB | 约 295 MB；跑完回归和聚类后峰值约 310 MB |
| 中文 / 日文图表标签 | 正常显示 | 通过（无缺字警告） |
| docx / pptx / pdf / xlsx 生成 | 正常 | 通过 |
| 真实容器测试（`RUN_DOCKER_TESTS=1`） | 通过 | 通过 |

与计划不同的地方：

- 子任务加分上限由 +3 改为 +2；"导出 Excel / CSV"从交付文档中拆出，只 +1。原因：样例测试中"ANOVA + 箱线图 + 导出 Excel"被判成 T4，明显过高。
- matplotlib 只能以 `Noto Sans CJK JP` 名称注册该字体集合（它同样包含全部简体、繁体汉字），并且逐字回退只在 `font.family` 列出的字体之间进行，所以 `matplotlibrc` 直接把两种字体写进 `font.family`。
- 镜像增加 `revival.libraries` 标签，服务端据此在提示词里列出可用库；`.env` 仍指向 `:1` 时提示词保持原来的库列表，不会让模型去导入不存在的包。
