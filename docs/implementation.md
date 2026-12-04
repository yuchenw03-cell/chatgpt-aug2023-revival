# ChatGPT August 2023 Revival：实现说明

本文说明这个项目**怎样运行**：启动后有哪些组件，用户发一条消息时会依次调用什么，代码解释器如何在 Docker 里执行 Python，文件怎样上传和下载，以及前端如何把这些过程渲染成 2023 年的界面。

内容对应 2026-12-01 主目录的代码（分支 `revival/july-2023` 及其未提交改动）。文中路径都相对于项目根目录。

---

## 1. 一页总览

```mermaid
flowchart LR
  subgraph Browser["浏览器（React 19 + Vite）"]
    UI["App.tsx<br/>侧栏 / 模型菜单 / 输入框"]
    MR["components.tsx<br/>MessageRow · WorkPanel · FileTile"]
    API["api.ts<br/>fetch + SSE 解析 + 上传进度"]
  end
  subgraph Server["Node 24 服务（Express 5，server/）"]
    IDX["index.ts<br/>鉴权 · CSRF · 路由 · 并发锁 · 清理"]
    PRV["provider.ts<br/>generate() 生成循环"]
    PRM["prompts.ts<br/>历史 Prompt + 兼容层"]
    PLG["plugins.ts<br/>10 个本地插件"]
    SBX["docker-sandbox.ts<br/>容器生命周期 + RPC"]
    DB["('SQLite<br/>data/revival.sqlite')"]
    FS["('私有文件缓存<br/>data/files/')"]
  end
  subgraph Upstream["模型提供方"]
    RESP["Responses API<br/>（OpenAI 或兼容网关）"]
    HOSTED["托管 code_interpreter<br/>容器 / Files API"]
  end
  subgraph VM["Colima VM：july2023-revival"]
    C1["Python 沙箱容器<br/>july2023-python:1<br/>（每个会话一个）"]
  end
  UI --> API
  MR --> API
  API -- "同源 HTTP / SSE" --> IDX
  IDX --> PRV
  PRV --> PRM
  PRV --> PLG
  PRV -- "stream: true" --> RESP
  RESP -. "CODE_EXECUTOR=openai" .-> HOSTED
  PRV -- "CODE_EXECUTOR=docker" --> SBX
  SBX -- "docker --context … exec" --> C1
  IDX --> DB
  PRV --> DB
  PRV --> FS
```

**要点**

- 浏览器只和本机服务通信；API Key 只在服务端 `.env` 中，页面拿不到。
- 历史标签 GPT-3.5 / GPT-4 映射到 `.env` 中配置的现代模型。
- 代码解释器有两种执行器，二选一：
  - `CODE_EXECUTOR=openai`：使用提供方的托管 code_interpreter。
  - `CODE_EXECUTOR=docker`：在本机 Colima 虚拟机里为每个会话起一个隔离的 Python 容器。当前主目录使用这一种。
- **模型生成的代码绝不在宿主机执行**：Node 进程只负责转发和校验。

---

## 2. 目录结构

| 路径 | 作用 |
| --- | --- |
| `app/main.tsx` | 入口；路径为 `/share/:id` 时渲染只读分享页，其余渲染 `App` |
| `app/App.tsx` | 主控制器：会话状态、发送 / 流式处理、侧栏、模型菜单、输入框、设置、各类弹窗 |
| `app/components.tsx` | `MessageRow`（消息行，含动态头像）、`WorkPanel`（Working / Finished 胶囊）、`FileChip`（7 月 FileTile 附件卡）、首页、提示卡 |
| `app/Markdown.tsx` · `FormattedText.tsx` | 延迟加载的 Markdown / KaTeX / 代码高亮；`sandbox:` 与 `/mnt/data` 链接解析；流式光标 |
| `app/math-delimiters.ts` | 2023 年 `\( \)` `\[ \]` 数学分隔符兼容 |
| `app/task-kind.ts` | Python 任务分类：Working / Calculating |
| `app/motion.ts` | `usePresence`（退出动画）、`useTypewriter`（标题打字） |
| `app/Share.tsx` | 分享弹窗、只读分享页、Toast |
| `app/AuthPages.tsx` · `BillingModals.tsx` | 本地账号登录 / 注册、模拟 Plus 升级 |
| `app/api.ts` | 带 CSRF 的请求、SSE 读取、XHR 上传进度 |
| `server/index.ts` | Express 应用、全部路由、会话和 CSRF、并发控制、定时清理 |
| `server/provider.ts` | **生成循环** `generate()`、文件上传、产物缓存、标题生成 |
| `server/prompts.ts` · `prompts/` | 分模式系统提示词，2023-07-12 Code Interpreter 原文加 SHA-256 校验 |
| `server/docker-sandbox.ts` | Docker 沙箱：创建、复用、过期、回收、RPC |
| `server/plugins.ts` · `safe-math.ts` | 插件定义与执行（不使用 eval） |
| `server/chat-helpers.ts` | 消息 parts、分支树、沙箱内文件命名 |
| `server/store.ts` | SQLite 表与读写；分享快照 |
| `server/config.ts` | 读取并校验 `.env` |
| `sandbox/Dockerfile` · `runner.py` · `client.py` | 沙箱镜像与容器内程序 |
| `shared/types.ts` | 前后端共享类型 |
| `tests/*.test.ts` | Node 测试，使用合成上游与可选的真实 Docker |

---

## 3. 启动与配置

```bash
npm run build      # tsc --noEmit + vite build → dist/
npm start          # NODE_ENV=production，监听 http://127.0.0.1:3083
```

Docker 执行器还需要先准备虚拟机和镜像，只需做一次：

```bash
./scripts/setup-sandbox.sh
```

脚本会做以下几件事：
1. 用 Homebrew 安装 colima 和 docker CLI。
2. 启动独立 profile `july2023-revival`（2 CPU / 2 GB 内存 / 12 GB 磁盘，`--mount none` 不共享宿主目录），并修复 DNS。
3. 在 docker context `colima-july2023-revival` 中构建镜像 `july2023-python:1`。

### 主要 `.env` 变量（`server/config.ts`）

| 变量 | 默认值 | 含义 |
| --- | --- | --- |
| `OPENAI_API_KEY` / `OPENAI_BASE_URL` | — / `https://api.openai.com/v1` | Responses API 凭据与地址；远端地址必须是 HTTPS |
| `MODEL_GPT35` / `MODEL_GPT4` / `MODEL_CODE` | `gpt-4.1-mini` / `gpt-4.1` / `gpt-4.1` | 三个历史标签各自对应的真实模型 |
| `RESPONSES_STATE_MODE` | `stateful` | `stateful` 用 `previous_response_id` 续接；`stateless` 每轮重放本地历史（兼容不支持续接的网关） |
| `CODE_EXECUTOR` | `openai` | `openai` 用托管容器；`docker` 用本地沙箱 |
| `DOCKER_CONTEXT` / `DOCKER_SANDBOX_IMAGE` | `colima-july2023-revival` / `july2023-python:1` | 本地沙箱的 Docker 上下文与镜像 |
| `SANDBOX_IDLE_MINUTES` | 20 | 沙箱空闲多久后视为过期 |
| `MAX_SANDBOXES` | 4 | 同时运行的沙箱上限；达到上限时回收最久未用的空闲沙箱 |
| `EXECUTION_TIMEOUT_MS` | 120000 | 单次 Python 执行（沙箱 RPC）和连接模型的上限 |
| `REPLY_IDLE_TIMEOUT_MS` | 300000 | 模型无输出多久后停止整条回复（工具运行期间暂停计时）；超时后销毁沙箱 |
| `REPLY_TIMEOUT_MS` | 1800000 | 整条回复的绝对上限 |
| `MAX_TOOL_ROUNDS` / `MAX_TOOL_CALLS` | 5 / 8 | 每条回答最多的工具轮数 / 工具调用次数 |
| `MAX_UPLOAD_MB` / `MAX_SESSION_MB` | 20 / 100 | 单个文件上限 / 每个浏览器会话的文件总量上限 |
| `FILE_TTL_HOURS` / `SESSION_TTL_HOURS` | 24 / 720 | 文件和浏览器会话的保留期 |
| `HOST` / `PORT` / `APP_ORIGIN` | `127.0.0.1` / 3083 / `http://127.0.0.1:3083` | 监听地址；Host 和 Origin 必须与 `APP_ORIGIN` 一致 |
| `ACCESS_TOKEN` | 空 | 非回环地址部署时必须设置（≥24 字符）的私有访问密码 |
| `DEEPSEEK_SEARCH_API_KEY` | 空 | Internet Research 插件的服务端默认 Key（也可以在插件商店里按会话填写） |
| `SUGGESTED_REPLIES` | `on` | 回复后的建议追问（2023-08-03）；`off` 关闭 |
| `EPHEMERAL_RETENTION_DAYS` | 30 | 关闭 Chat history 后创建的会话保留天数 |
| `GPT4_CAP` | 空（关闭） | 模拟 2023 年的 GPT-4 限额，例如 `50/3h`；按账号滑动窗口计数，超出返回 429 `gpt4_cap` |

---

## 4. 数据模型

### 4.1 SQLite 表（`server/store.ts`，文件 `data/revival.sqlite`）

```mermaid
erDiagram
  sessions ||--o{ chats : "owner"
  sessions ||--o{ files : "owner"
  sessions ||--o| session_prefs : "custom instructions"
  sessions ||--o| plugin_secrets : "DeepSeek key"
  users ||--o{ invoices : "simulated billing"
  chats ||--o{ files : "chat"
  chats ||--o| shares : "snapshot"
  sessions {
    text id PK "Cookie 令牌的 SHA-256"
    text csrf
    int expires
    int authenticated
    text user_id "登录后绑定"
  }
  chats {
    text id PK
    text owner
    text body "整条 Chat 的 JSON"
    int updated
  }
  files {
    text id PK "UUID，也是磁盘文件名"
    text owner
    text chat
    text name
    text provider "托管模式的 Files API id"
    text container "非空表示生成产物"
    int bytes
    text mime
    int expires
  }
  shares {
    text id PK
    text owner
    text chat
    text title
    text body "SharedChat 快照 JSON"
    int created
  }
  remote_cleanup {
    text kind "file / container / response"
    text id
  }
```

另有 `users`（本地账号，scrypt 哈希）、`invoices`（模拟 $20/月）、`session_prefs`（Custom instructions）、`plugin_secrets`（会话级 DeepSeek Key）。

浏览器只持有随机的 HttpOnly + SameSite=Strict Cookie，数据库里只存它的 SHA-256。所有查询都按 owner 过滤：登录用户的 owner 为 `usr_<id>`，否则为会话 id。

### 4.2 一条会话（`shared/types.ts`）

```text
Chat
├─ id, title, model ("gpt35"|"gpt4"), mode ("default"|"code"|"plugins"), plugins[]
├─ backend            创建时锁定的真实模型名
├─ messages[]         当前可见分支（从 mapping 投影而来）
├─ mapping{}, currentNodeId   分支树：每个节点有 parentId / childrenIds / message
├─ codeExecutor       "openai" | "docker"
├─ containerId / containerUploads / containerNames / containerExpired / containerLastUsed
└─ customInstructions, providerResponses[]

Message
├─ role, text, status ("working"|"completed"|"failed"|"stopped"), error, incomplete
├─ parts[]   按时间顺序：{text} | {work: workId} | {image: artifactId} | {notice}
├─ work[]    Work { id, kind "python"|"plugin", name, code, outputs[], status, phase }
├─ artifacts[]  生成的文件 { id, name, image, source "file"|"inline-plot" }
├─ files[]   用户上传的附件
└─ feedback / feedbackDetail / comparison
```

`parts` 让前端可以按真实发生的顺序交错渲染：“文字 → 工作胶囊 → 文字 → 图片”。

---

## 5. 发一条消息时会发生什么

### 5.1 完整时序（Code Interpreter + 本地 Docker）

```mermaid
sequenceDiagram
  autonumber
  actor U as 用户
  participant FE as 浏览器 App.tsx
  participant API as index.ts 路由
  participant GEN as provider.generate()
  participant LLM as Responses API
  participant SBX as docker-sandbox.ts
  participant PY as 容器内 runner.py
  U->>FE: 选择 GPT-4 → Code Interpreter，点击 + 选文件
  FE->>API: POST /api/chats（首次时创建会话）
  FE->>API: POST /api/chats/:id/files（multipart，XHR 带进度）
  API->>API: 校验类型 / 大小 / 配额，写入 data/files/UUID
  U->>FE: 输入问题并回车
  FE->>API: POST /api/chats/:id/messages {action:"send", text, files[]}
  API->>API: 写入用户消息和空的助手消息（status: working）
  API-->>FE: SSE event: chat
  API->>GEN: generate(chat, answer, owner, signal, emit)
  GEN->>SBX: ensureSandbox()（复用 / 新建 / 必要时回收）
  SBX->>PY: op:"put" 以原文件名写入 /mnt/data
  GEN->>LLM: responses.create(stream, tools:[python], instructions)
  loop 流式输出
    LLM-->>GEN: output_text.delta
    GEN-->>FE: SSE delta（追加文字，▋ 光标跟随）
    LLM-->>GEN: function_call_arguments.delta（python 代码逐字到达）
    GEN-->>FE: SSE work（胶囊 Working...，可展开看代码）
  end
  GEN->>SBX: sandboxRPC({op:"run", code})
  SBX->>PY: docker exec … client.py（Unix socket）
  PY-->>SBX: {ok, logs, files: [变化的文件]}
  SBX-->>GEN: 结果
  GEN->>SBX: op:"get" 取回新文件，缓存到 data/files
  GEN-->>FE: SSE work（Finished）+ artifact（图片内联 / 文件链接）
  GEN->>LLM: 下一轮，附 function_call_output
  LLM-->>GEN: 最终总结文字（delta …）
  GEN-->>API: 完成
  API->>LLM: generateTitle()（仅首轮，用 GPT-3.5 映射模型）
  API-->>FE: SSE title（侧栏逐字打出）
  API-->>FE: SSE done（完整 Chat）
```

### 5.2 `POST /api/chats/:id/messages` 内部（`server/index.ts`）

```mermaid
flowchart TD
  A[收到请求] --> B{鉴权 / CSRF / Host / Origin}
  B -- 失败 --> X1[401 / 403]
  B --> C{已配置 Key？}
  C -- 否 --> X2[503：未配置，不伪造回答]
  C --> D{本会话或本用户<br/>是否已有生成或上传在进行？}
  D -- 是 --> X3[409]
  D --> E{action}
  E -- send --> E1[追加用户消息<br/>校验附件属于本会话]
  E -- regenerate --> E2[在同一用户消息下<br/>新建兄弟助手节点]
  E -- edit --> E3[在原用户消息的父节点下<br/>新建编辑后的用户消息 + 助手]
  E -- continue --> E4[续写最后一条<br/>incomplete 的助手消息]
  E2 & E3 --> F[新分支：销毁旧容器<br/>防止沿用被丢弃分支的变量]
  E1 & E4 & F --> G[保存并发出 SSE chat]
  G --> H["generate()<br/>整体受 REPLY_IDLE_TIMEOUT_MS / REPLY_TIMEOUT_MS 限制"]
  H -- 成功 --> I[status = completed]
  H -- 超时 / 停止 / 出错 --> J[status = stopped / failed<br/>Docker：销毁容器并标记过期]
  I & J --> K{标题仍是 New chat？}
  K -- 是 --> L["generateTitle()，失败则用首句截断<br/>SSE title"]
  K -- 否 --> M
  L --> M[保存 → SSE done → 结束响应]
```

`POST /api/chats/:id/stop` 会中止上面的 AbortController。托管模式只能断开 HTTP，上游计算可能继续；Docker 模式会直接删除整个容器。

### 5.3 `generate()` 生成循环（`server/provider.ts`）

```mermaid
flowchart TD
  S[开始] --> P0{代码模式且会话<br/>已标记过期？}
  P0 -- 是 --> R0["restartExpiredSession：<br/>消息内插入 'Code interpreter session expired'<br/>并告诉模型旧变量已丢失"]
  P0 -- 否 --> P1
  R0 --> P1[组装 input：<br/>stateful 只发本轮；stateless 重放历史]
  P1 --> P2{执行器}
  P2 -- docker --> D1[ensureSandbox，<br/>上传未放入的文件（原文件名）]
  P2 -- openai --> O1[检查托管容器是否存活，<br/>附加新文件到 container]
  D1 --> T["tools = function 'python'{code}"]
  O1 --> T2["tools = code_interpreter{container}"]
  T & T2 --> L1[responses.create stream<br/>instructions 含历史 Prompt + 工具预算]
  L1 --> L2[消费流：text delta / 代码 delta / 工具项]
  L2 --> L3[托管模式：按引用和容器文件列表缓存产物]
  L3 --> Q{有 function_call？}
  Q -- 否 --> END[返回]
  Q -- 是 --> B1[轮数 +1，调用数累加]
  B1 --> B2{超过 MAX_TOOL_ROUNDS<br/>或 MAX_TOOL_CALLS？}
  B2 -- 超出部分 --> SK[多余调用回 skipped]
  B2 --> EX[逐个执行：<br/>python → sandboxRPC run<br/>插件 → runPlugin]
  EX --> OUT[把结果作为 function_call_output<br/>放进下一轮 input]
  SK --> BR
  OUT --> BR{预算耗尽？}
  BR -- 是 --> BRK["软熔断：插入提示，<br/>下一轮 tools=[] 只做总结"]
  BR -- 否 --> L1
  BRK --> L1
```

- **工具预算**：每轮的 `instructions` 都会附上剩余轮数和调用数。只剩最后一次时提示 “FINAL TOOL CHANCE”；耗尽后撤掉工具，要求模型直接总结，界面上出现一个黄色提示胶囊。
- **严格网关兼容**：若 `tools: []` 被网关以 400 拒绝，改为保留工具定义并加 `tool_choice: "none"` 重试一次。

---

## 6. 代码解释器

### 6.1 系统提示词（`server/prompts.ts`）

```mermaid
flowchart LR
  A["prompts/code-interpreter-2023-07-12.txt<br/>社区截取的历史原文<br/>启动时校验 SHA-256"] --> D
  B["运行时兼容层（应用附加）<br/>· 真实当前时间<br/>· python 工具的真实形态（docker / 托管）<br/>· /mnt/data、sandbox: 链接规则<br/>· 不得声称未执行的结果<br/>· 不可信内容处理"] --> D
  C["工具预算块 + 用户 Custom instructions"] --> D
  D["instructions（每轮发送）"]
```

普通聊天和插件模式使用应用自己写的 `applicationPrompt`，不套用代码解释器原文。

### 6.2 两种执行器对比

| | 托管（`openai`） | 本地 Docker（`docker`） |
| --- | --- | --- |
| 工具形态 | Responses 内置 `code_interpreter` | 注册的 function `python({code})` |
| 上传 | `files.create` → 首轮 `container:{type:"auto", file_ids}`；之后 `containers.files.create` | 文件留在本机；生成前通过 RPC `put` 写进容器 |
| 代码与输出来源 | `code_interpreter_call` 事件及 `outputs.logs` | 函数参数增量（边写边显示）；RPC `run` 返回的 logs |
| 生成文件 | 文本中的 `container_file_citation` 加容器文件列表 → 下载缓存 | `run` 返回变化的文件名 → RPC `get` → 缓存 |
| 停止 | 只能断开 HTTP，上游可能继续 | `docker rm --force` 销毁整个容器 |
| 过期 | 容器状态非 running / 404 → 自动开新容器 | 空闲超时 / 被回收 / 不存在 → 自动开新容器 |

### 6.3 Docker 里有什么

**虚拟机**：Colima profile `july2023-revival`，2 CPU / 2 GB / 12 GB，`--mount none`（看不到宿主任何目录）。服务端通过 `docker --context colima-july2023-revival …` 控制它，从不挂载 Docker socket 到任何容器。

**镜像 `july2023-python:1`（`sandbox/Dockerfile`）**

| 内容 | 说明 |
| --- | --- |
| 基础 | `python:3.12-slim` |
| Python 包 | ipython 9.8.0、numpy 2.3.5、pandas 2.3.3、matplotlib 3.10.7、pillow 13.0.0、openpyxl 3.1.5、pypdf 7.2.0、xlrd 2.0.2；pip 26.3 |
| 用户 | `sandbox`（uid 1000），非 root |
| 程序 | `/opt/revival/runner.py`（常驻内核）、`/opt/revival/client.py`（一次性转发器） |
| 环境 | `MPLBACKEND=Agg`、单线程 BLAS、`HOME=/tmp`、工作目录 `/mnt/data` |
| 启动命令 | `python /opt/revival/runner.py` |

**每个会话的容器（`ensureSandbox` 中的 `docker run` 参数）**

| 参数 | 作用 |
| --- | --- |
| `--network none` | 无网络 |
| `--read-only` + `--tmpfs /mnt/data:128m,noexec` + `--tmpfs /tmp:64m,noexec` | 根文件系统只读；只有两块内存盘可写，且不可执行 |
| `--cap-drop ALL` + `--security-opt no-new-privileges` + `--user 1000:1000` | 去掉全部能力，禁止提权 |
| `--cpus 1 --memory 512m --memory-swap 512m --pids-limit 64 --ulimit nofile=128` | 资源上限 |
| `--log-driver none` | 不留日志 |
| 标签 `revival.sandbox=v1`、`revival.owner=<hash>`、`revival.chat=<chatId>` | 用于归属校验、回收和清理 |
| 名称 `revival-ci-<uuid>` | 服务端只接受这种格式的 id |

容器里不放 API Key、不挂载宿主目录、没有 Docker socket。

### 6.4 宿主与容器之间的 RPC

```mermaid
sequenceDiagram
  participant N as Node（sandboxRPC）
  participant D as docker CLI
  participant C as client.py（每次新起）
  participant R as runner.py（常驻）
  N->>D: docker exec --interactive <id> python /opt/revival/client.py
  N->>C: stdin: {"op":"run","code":"..."}
  C->>R: 写入 Unix socket /tmp/revival.sock
  R->>R: inventory() 前 → IPython run_cell → 导出 matplotlib 图 → inventory() 后
  R-->>C: {"ok":true,"logs":"...","files":["chart.png","plot-<hex>.png"]}
  C-->>N: stdout
```

`runner.py` 支持三种操作：

| op | 输入 | 行为 |
| --- | --- | --- |
| `put` | `path`、`data`（base64） | 写入 `/mnt/data/<path>`；拒绝 `..`、符号链接、超过 20 MB 的文件 |
| `get` | `path` | 读回文件（≤20 MB，仅普通文件） |
| `run` | `code` | 在同一个 `InteractiveShell` 中执行（变量跨轮保留）；stdout / stderr 各截至 100 KB；把所有打开的 matplotlib 图保存为 `plot-<hex>.png`，富输出图片保存为 `display-<hex>.png`；通过前后 SHA-256 对比找出新增或改动的文件（最多 30 个） |

Node 侧的保护：
- 每次 RPC 都受 `EXECUTION_TIMEOUT_MS` 限制，输出上限 30 MB。
- 超时、取消、输出格式错误或内核失败时，**销毁整个容器**并标记过期，因为单杀 CLI 停不住容器里的代码。

### 6.5 沙箱生命周期

```mermaid
stateDiagram-v2
  [*] --> 无容器
  无容器 --> 创建中: ensureSandbox()<br/>（满额时先回收最久未用的空闲沙箱）
  创建中 --> 运行中: 等待 /tmp/revival.sock 就绪
  创建中 --> 已过期: 启动失败
  运行中 --> 运行中: run / put / get（刷新 lastUsed）
  运行中 --> 已过期: 空闲超过 SANDBOX_IDLE_MINUTES
  运行中 --> 已过期: 超时 / 停止 / RPC 出错（容器被销毁）
  运行中 --> 已过期: 被 LRU 回收（其他会话需要名额）
  运行中 --> 无容器: Regenerate / Edit / 切换分支 / Reset
  已过期 --> 创建中: 下一条消息：<br/>消息内显示 'Code interpreter session expired'，<br/>重新放入上传文件
```

- **名额与回收**：上限为 `MAX_SANDBOXES`（默认 4）。满额时按最后使用时间回收最旧的空闲沙箱。最后使用时间取进程内记录、会话里保存的 `containerLastUsed` 和容器启动时间三者中最新的一个，因此重启后依然准确。最近 `EXECUTION_TIMEOUT_MS + 30s` 内用过的沙箱、正在生成回复的会话的沙箱和本会话自己的沙箱不会被回收；全部都在忙时才报错。
- **孤儿清理**：每分钟一次的清理任务会删除没有任何会话引用、且空闲超过窗口的 `revival-ci-*` 容器，例如被中断的测试遗留的容器。
- **文件名**：上传文件在沙箱里使用原文件名（`/mnt/data/sales_2023.csv`），重名时为 `name (1).ext`。映射保存在 `chat.containerNames`，重置后保持不变。

---

## 7. 文件：上传、缓存、下载

```mermaid
flowchart LR
  subgraph 上传
    U1[选择 / 拖拽 / 粘贴<br/>每条消息最多 10 个] --> U2[XHR multipart<br/>进度环徽标]
    U2 --> U3[服务端校验：扩展名白名单、<br/>≤MAX_UPLOAD_MB、会话 ≤100MB / 50 个]
    U3 --> U4["data/files/&lt;uuid&gt;（权限 0600）<br/>files 表记录 owner / chat"]
    U4 -->|托管模式| U5[Files API user_data（带过期）]
  end
  subgraph 生成产物
    G1[沙箱里新增或改动的文件] --> G2[RPC get / 托管容器下载]
    G2 --> G3["配额检查 → data/files/&lt;uuid&gt;"]
    G3 --> G4[artifact 事件：<br/>图片 → image part 内联；<br/>其他 → 正文 sandbox 链接或尾部下载]
  end
  subgraph 下载
    D1[GET /api/files/:id] --> D2{owner 匹配？}
    D2 -- 否 --> D3[404]
    D2 -- 是 --> D4[图片且 ?inline=1 → 内联；<br/>其他 → attachment 下载]
  end
```

- 允许的扩展名：csv、tsv、txt、json、pdf、xlsx、xls、docx、pptx、zip、png、jpg/jpeg、webp、gif、py、md。HTML / SVG / JS 一律拒绝。
- 模型在正文里写的 `sandbox:/mnt/data/x`、`sandbox:x` 或 `/mnt/data/x` 链接，前端会按文件名映射到 `/api/files/<id>`。已经内联显示过的图片不会在正文中重复出现；外部图片不自动加载。

---

## 8. 流式事件（SSE）与前端处理

服务端在 `text/event-stream` 上发送以下事件（`index.ts` 与 `provider.ts`），前端在 `App.tsx` 的 `send()` 中逐一处理：

| 事件 | 数据 | 前端动作 |
| --- | --- | --- |
| `chat` | 完整 Chat（含新消息） | 替换当前会话；首次出现时把 “New chat” 插到侧栏顶部 |
| `delta` | `{text}` | 追加到最后一个 text part；`.result-streaming` 让 ▋ 跟随末尾 |
| `work` | Work 对象 | 新增或更新工作胶囊（代码逐字增长，状态 working → completed / failed） |
| `artifact` | Artifact | 加入产物；图片同时追加 image part |
| `breaker` | `{text}` | 插入内联提示胶囊（预算耗尽、会话过期） |
| `notice` | `{message}` | 输入框上方的灰色提示条 |
| `failure` | `{code, error, detail}` | 写入当前回复：一行 2023 风格短句、可折叠的 Details（原始原因）和 Regenerate |
| `title` | `{id, title}` | 侧栏标题逐字打出（`useTypewriter`） |
| `done` | 完整 Chat | 以服务端最终状态为准；若是 Regenerate，显示 “Was this response better or worse?” |

每 15 秒发一次 `: heartbeat` 保活。连接中断时，前端重新 `GET /api/chats/:id` 取回已保存的状态。

---

## 9. 前端如何还原 2023 年的界面

```mermaid
flowchart TD
  M[MessageRow] --> AV{消息是否仍在生成？}
  AV -- 是 --> LV["动态头像（模型色底）：<br/>文字 → T ；Python 读写文件 → &lt;/&gt; ；<br/>Python 纯计算 → 饼图；插件 → 插件图标"]
  AV -- 否 --> ST[OpenAI 标志<br/>GPT-4 紫 #AB68FF / GPT-3.5 绿 #19c37d]
  M --> PT[按 parts 顺序渲染]
  PT --> TX[Markdown：KaTeX、高亮、Copy code、<br/>sandbox 链接、▋ 光标]
  PT --> WP[WorkPanel 胶囊]
  PT --> IM[内联图片]
  PT --> NT[内联提示胶囊]
  WP --> WL{task-kind.ts}
  WL -- 代码涉及文件 --> W1["Working... / Finished working"]
  WL -- 纯计算或作图 --> W2["Calculating... / Finished calculating"]
  WP --> EXP[展开：python 代码块 + 黑底 STDOUT/STDERR<br/>（最高 256px，锚定底部）；<br/>失败时显示红色左边框的 traceback]
```

| 界面元素 | 实现与依据 |
| --- | --- |
| 工作胶囊 | 运行中浅绿 `#d2f4d3`，完成后浅灰 `#ececf1`，12px，圆角 4px；暗色模式下也保持浅色（2023-07-07 构建） |
| 附件卡 FileTile | 灰色图标块 + 浅灰文件名块，高 36px；输入框中右上角为移除徽标或进度环；消息中悬停变黑并显示下载箭头 |
| 上传按钮 | 输入框左侧无边框灰色 FilePlus（8 月截图） |
| 发送按钮 | 背景为当前模型色；生成中替换为三个逐个出现的 `·`，每 350ms 一步 |
| 对话头 | “Model: Code Interpreter”，暗色 `#40414f` 底，随内容滚动 |
| 动效 | 菜单进入 200ms / 退出 150ms，GPT-4 菜单 slideUpAndFade 400ms，移动端抽屉 300ms，Toast 240ms / 120ms；全部遵守 `prefers-reduced-motion` |
| 其他 8 月功能 | 2×2 提示卡、日期分组侧栏、版本切换 ‹1/2›、赞踩 + 反馈弹窗、Custom instructions、快捷键（⌘/）、分享链接 |

---

## 10. 其他流程

### 10.1 标题生成
首轮完成后，用 `MODEL_GPT35` 映射的模型生成 2–6 个词的标题（15 秒超时，最多 400 输出 token）。通过 SSE `title` 推送，侧栏逐字打出；失败时回退为首条消息前 60 个字符。只有发送过消息的会话才会出现在侧栏（`listVisible`）。

### 10.2 分支、重新生成、编辑
每条消息都是 `mapping` 中的节点。Regenerate 在同一个用户消息下新增兄弟助手节点；Edit 在原用户消息的父节点下新增分支。`‹ 1/2 ›` 调用 `POST /api/chats/:id/branch` 切换 `currentNodeId`。切换分支时同时销毁沙箱，防止残留另一分支的变量。

### 10.3 分享
`POST /api/chats/:id/share` 保存当前可见分支的快照（去掉 responseId 和反馈）。同一会话重复分享时 URL 不变，内容更新。`/share/<uuid>` 为只读页面：任何持有链接、并通过站点访问门槛的人都可以查看；只有所有者能管理或删除。图片在分享页显示 “Image output is not supported in a shared chat”，附件不可下载。

### 10.4 反馈
赞或踩会写入 `feedback`，并弹出 “Provide additional feedback”（文字说明，踩时附三项复选）。改变评分会清除旧说明。Regenerate 后的 Better / Worse / Same 写入 `comparison`。

### 10.5 插件模式
同时最多启用 3 个插件。每个插件对应一个或多个严格 schema 的函数工具（例如 Internet Research = `internet_search` + `internet_fetch`），在 Node 中执行：
- 数学使用 `safe-math.ts` 的安全求值，不使用 eval。
- 联网插件带 SSRF 防护。
- 结果作为 `function_call_output` 回给模型，界面显示 “Using X... / Used X”。

### 10.6 定时清理（每分钟，`cleanup()`）
1. 标记空闲超时的 Docker 沙箱为过期，并排队删除。
2. 删除没有会话引用的孤儿沙箱。
3. 删除过期文件。
4. 删除过期浏览器会话及其全部会话。
5. 清理 7 天前的 GPT-4 用量记录（`model_usage` 表），以及超过保留期的临时会话（`ephemeral`）。
6. 重试远端删除：托管文件、容器、已存储的 Response。

### 10.7 建议追问与关闭历史

- **建议追问**：回复完成后由页面单独请求 `POST /api/chats/:id/messages/:messageId/suggestions`，避免拖慢生成；结果存进消息的 `suggestions` 字段，刷新后仍在。
- **关闭历史**：开关存于浏览器 `localStorage`（`revival-history`），创建会话时随 `history: false` 发送；服务端标记 `ephemeral`，`listVisible` 将其过滤，`cleanup()` 按保留期删除。

### 10.8 错误分类与沙箱可用性（`server/errors.ts`、`docker-sandbox.ts`）

- 生成失败时，`classifyGenerationError()` 把异常归为 `timeout / stopped / sandbox_unavailable / sandbox_busy / sandbox_error / rate_limited / too_long / network / upstream / unknown`。页面只显示一句话（如 “network error”、“Too many requests in 1 hour…”、“Code interpreter is unavailable right now…”）；原始报错放进 `errorDetail`，前端折叠在 Details 中，服务端日志也会记录一行。
- `GET /api/sandbox/health`：执行 `docker info` 和 `docker image inspect`（各 5 秒超时），结果缓存 30 秒（失败时 5 秒）。Docker 不可达时给出对应的启动命令（`colima-<profile>` 上下文对应 `colima start -p <profile>`；镜像缺失时对应 `./scripts/setup-sandbox.sh`）。
- 前端在选中 GPT-4 Code Interpreter、窗口重新获得焦点、打开 Settings → Backend 时检查；不可用时在输入框上方显示灰色提示和 “Check again”。`npm start` 启动时也会在终端打印一行警告。

---

### 10.9 可选功能（`app/options.ts`）

Settings → Optional features 的开关保存在浏览器 localStorage。`verifyExecution`、`style2023`、`context8k`、`speed2023` 通过消息请求的 `options` 字段（zod 严格校验，缺省全部为 false）传给服务器；其余只影响前端。删除账户走 `DELETE /api/account`（需邮箱 + `DELETE`，Demo 账号拒绝），先逐个 `deleteChat` 清理容器和文件，再由 `deleteUserAccount` 在一个事务里删除分享、用量、会话锚点（级联自定义指令与插件密钥）和用户（级联发票）。zip 导出由 `server/zip.ts` 以 store 模式生成，无新依赖。详见 `docs/ui-restoration-notes.md` 第 13 节。

### 10.10 提示缓存（省 token）

OpenAI 会自动缓存相同的提示前缀（≥1024 token），命中部分按缓存价计费且更快。为让前缀保持稳定：Code Interpreter 指令里的时间只到日期（原来是毫秒级时间戳，每次请求都不同，导致其后的整段对话都无法命中）；工具预算说明不再写“当前已用几轮”，实时余量只放在每个工具结果的 `_tool_budget` 里。每个对话的请求带 `prompt_cache_key: revival-<chatId>`（`PROMPT_CACHE_KEY=off` 关闭），可选 `PROMPT_CACHE_RETENTION=24h`；若网关以 400 拒绝这两个参数，自动去掉重试，并在本次进程内不再发送。每次模型请求在终端打印一行 `[tokens] … input N (cached M, P%) · output K`，Settings → Backend 显示服务器启动以来的命中率。

## 11. 安全边界

- **宿主不执行模型代码**：Python 只在无网络、只读、低权限、限资源的独立容器中运行。
- **凭据只在服务端**：前端、容器、分享快照都拿不到 Key。DeepSeek Key 只返回掩码。
- **请求防护**：Host / Origin 必须与 `APP_ORIGIN` 一致；所有写请求校验 CSRF 头；API 限流（每分钟 180 次，消息接口每分钟 20 次）。
- **资源归属**：会话、文件、沙箱都按 owner 校验，访问他人资源一律返回 404。容器标签中的 owner 哈希也会再次比对。
- **内容安全**：Markdown 不渲染原始 HTML；KaTeX `trust:false`；外部图片不自动加载；下载接口只对位图内联。
- **非回环部署**：必须设置 ≥24 字符的 `ACCESS_TOKEN`。

---

## 12. 测试

```bash
npm test
```

上面的命令运行 22 项测试（另有 1 项真实 Docker 测试，需显式开启）：

```bash
RUN_DOCKER_TESTS=1 node --env-file-if-exists=.env --import tsx --test tests/docker.test.ts
```

| 文件 | 覆盖 |
| --- | --- |
| `protocol.test.ts` | 合成上游下的完整 HTTP / SSE 协议：权限、CSRF、上传、工具事件、产物、续轮、过期自动重启、超时和停止、插件、标题事件、分享、反馈 |
| `stateless.test.ts` | 不支持 `previous_response_id` 的网关：历史重放和函数调用配对 |
| `tool-breaker.test.ts` | 工具预算与软熔断 |
| `docker.test.ts` | 真实容器：文件、变量持久、作图、异常、网络阻断、隔离、空闲过期、取消和超时销毁，并清理自身全部容器 |
| `sandbox-reclaim.test.ts` | LRU 回收：保护窗口、同会话保护、超额回收 |
| `chat-helpers.test.ts` · `task-kind.test.ts` · `math.test.ts` · `plugins.test.ts` · `prompts.test.ts` · `access.test.ts` · `auth-billing.test.ts` | 分支和 parts、沙箱命名、任务动词、数学分隔符、插件安全、Prompt 校验、访问密码、账号和计费 |

合成上游的所有正文都带 “TEST FIXTURE ONLY”，只证明协议处理正确，不代表模型或 Python 的真实输出。

---

## 13. 已知限制

- 托管模式下的“停止”只能断开 HTTP，不能保证上游立刻停止计算。
- “Working / Calculating” 的划分依据官方演示截图推断，官方的真实规则未知；7 月构建中只有 Working。
- `prefers-reduced-motion` 已实现，但没有在真机上验证。
- 应用的 Docker Compose 部署和跨主机 HTTPS 未验收。
- 前端仍保留对 `container_expired` 事件的处理，但服务端已不再发送该事件（过期改为自动重启）。可以删除，不影响功能。
- 字体为系统字体（Söhne 为专有字体，不分发），这是与原版观感差异最大的一项。

### 10.11 界面语言（i18n）

- `app/i18n.ts`：模块级当前语言 + `useSyncExternalStore` 订阅；`App` 调用 `useLang()`，切换语言时整棵树重新渲染（项目里没有 `React.memo`，所以不会漏掉子组件）。
- `tx(key, vars)`：`DICTS[lang][key] ?? key`，再替换 `{var}`。英文是源语言，也是回退。
- 日期：`formatDate()` 用对应 locale（en-US / zh-CN / ja-JP）；侧边栏月份分组随语言重新计算。
- 服务器返回的错误文字（如 `message.error`、沙箱原因）在前端经 `tx()` 显示，所以只翻译已知的固定句子，未知内容原样显示英文。
- 详见 `docs/ui-restoration-notes.md` §14。

### 10.12 自适应工具预算与沙盒镜像 2

- `server/complexity.ts`：纯函数 `classifyComplexity`，按附件、子任务数、中英日关键词、长度和上下文（"继续"、上次报错）打分，映射到 T0–T4（`TIER_LIMITS`）。60 条样例见 `tests/fixtures/complexity.json`。
- `server/provider.ts`：仅本地 Docker 代码解释器启用（插件和 `TOOL_BUDGET_MODE=fixed` 仍用 `MAX_TOOL_*`）。每轮先收集工具结果，轮末统一结算：修复额度（失败一次 +1 轮 +1 次，最多 2 次）、同一错误连续两次熔断、单条回复总时长熔断，然后把同一份 `_tool_budget` 写入本轮所有结果。熔断原因写在 `_tool_budget.paused_because`。
- `server/prompts.ts`：`buildToolBudgetBlock` 对任何预算状态返回同一段文字，系统指令在一条回复内和不同档位之间都不变（测试覆盖），保证提示缓存命中。Docker 提示词中的库列表来自镜像标签。
- Python 输出回传给模型前用 `truncateForModel` 截到约 `TOOL_OUTPUT_MODEL_TOKENS`（6400）token。
- 沙盒资源改为可配置（`SANDBOX_MEMORY_MB` / `SANDBOX_DATA_MB` / `SANDBOX_CPUS`，默认 1 GiB / 256 MiB / 1），启动时校验 tmpfs 不会挤占 Python 所需内存。
- 镜像 `july2023-python:2` 见 `docs/local-docker.md`“镜像内容”。
