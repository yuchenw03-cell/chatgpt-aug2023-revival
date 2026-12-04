# 部署教程

本文介绍怎样把项目长期、安全地跑起来：本机常驻、局域网或公网访问（HTTPS 反向代理）、Docker Compose，以及升级、备份和故障排查。第一次只想先跑起来，请看 [START.md](START.md)。

---

## 1. 选择部署方式

| 方式 | 适合 | 代码解释器 | 说明 |
| --- | --- | --- | --- |
| **A. 单机（macOS / Linux）+ 本地 Docker 沙箱** | 个人使用，功能最完整 | ✅ 本地 Docker（任何支持 function calling 的网关都可用）或托管 | **推荐**，已完整实测 |
| **B. Linux 服务器 + systemd + HTTPS 反向代理** | 多人或远程访问 | ✅ 同上 | 在 A 的基础上增加常驻服务和域名 |
| **C. Docker Compose** | 想把应用本身也容器化 | ⚠️ 只能用托管执行器（`CODE_EXECUTOR=openai`），需要提供方支持 Files / Containers API | 出于安全不向应用容器暴露 Docker socket；本机未安装 compose 插件，**未实测** |

**组件关系**：浏览器 ⇄ Node 服务（本项目，默认 `127.0.0.1:3083`）⇄ 模型 API。代码解释器为 Docker 执行器时，Node 服务通过 `docker` CLI 在专用的 Docker 环境中为每个会话起一个隔离容器。详见 [docs/implementation.md](docs/implementation.md)。

---

## 2. 系统要求

| 项目 | 要求 |
| --- | --- |
| CPU / 内存 | 应用本身 1 核 / 512 MB 足够；Docker 沙箱每个容器限 1 CPU / 512 MB，默认最多 4 个同时运行（macOS 的 Colima VM 默认分配 2 CPU / 2 GB） |
| 磁盘 | 源码加依赖约 300 MB；沙箱镜像约 600 MB；运行数据在 `data/`，上限由文件配额决定 |
| Node.js | 24+ |
| Docker | macOS：Colima（脚本自动安装）；Linux：Docker Engine 24+ |
| 网络 | 能访问你配置的模型 API。沙箱容器本身**没有网络** |

---

## 3. 方式 A：单机部署

### 3.1 放置目录（macOS 注意）

把项目放在 `~/apps/chatgpt-aug2023-revival` 这类普通目录。

- **不要**放在 `~/Documents`、`~/Desktop`、`~/Downloads` 里，然后用 launchd 后台启动：macOS 的隐私保护会拒绝后台进程访问这些目录（报 `Operation not permitted`）。
- **不要**放在路径中带点开头目录的位置（例如 `.../.claude/worktrees/...`）：生产模式的静态文件服务会拒绝这类路径，页面会返回 `{"error":"Request failed. Check the server log."}`。

```bash
mkdir -p ~/apps && cd ~/apps
tar -xzf chatgpt-aug2023-revival-*.tar.gz
cd chatgpt-aug2023-revival
./scripts/install.sh
```

### 3.2 配置 `.env`

参考 [START.md 第 3 节](START.md#3-填写-env) 选择 A / B / C 三种写法之一。下表列出影响部署的关键变量：

| 变量 | 建议值 | 说明 |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | 只在本机监听。需要局域网直连时才改成 `0.0.0.0`（见 3.6） |
| `PORT` / `APP_ORIGIN` | `3083` / `http://127.0.0.1:3083` | **浏览器地址必须与 `APP_ORIGIN` 完全一致**，否则返回 `Host not allowed` |
| `CODE_EXECUTOR` | `docker` 或 `openai` | 见 START.md 的判断方法 |
| `RESPONSES_STATE_MODE` | `stateful`（官方）/ `stateless`（多数网关） | |
| `MAX_SANDBOXES` | `4` | 同时运行的 Python 沙箱上限；满了会回收最久未用的空闲沙箱 |
| `SANDBOX_IDLE_MINUTES` | `20` | 沙箱空闲多久后回收 |
| `MODEL_IMAGE` | `wan2.7-image` | Image Generator 插件的生图模型，走同一个 `OPENAI_BASE_URL` / `OPENAI_API_KEY` 的 `/images/generations`；留空则 Image Generator 不可用。Diagrams 插件不用它（浏览器内 Mermaid 本地绘制，零成本） |
| `IMAGE_SIZE` | `1024x1024` | 默认（方形）生图尺寸；横版/竖版请求 `1280x720` / `720x1280`，网关返回 400 时自动退回此尺寸 |
| `EXECUTION_TIMEOUT_MS` | `120000` | 单次 Python 执行和连接模型的上限，最大 300000 |
| `REPLY_IDLE_TIMEOUT_MS` | `300000` | 模型连续这么久没有任何输出才停止整条回复；Python / 插件运行期间不计时（它们有自己的上限） |
| `REPLY_TIMEOUT_MS` | `1800000` | 整条回复的绝对上限（30 分钟） |
| `MAX_TOOL_ROUNDS` / `MAX_TOOL_CALLS` | `5` / `8` | 插件模式和固定模式下，每条回答最多的工具轮数和调用次数 |
| `TOOL_BUDGET_MODE` | `adaptive` | `adaptive`：本地 Docker 代码解释器按任务复杂度自动分配预算（T0–T4，2–12 轮）；`fixed`：始终用 `MAX_TOOL_*` |
| `ADAPTIVE_MAX_ROUNDS` / `ADAPTIVE_MAX_CALLS` | `12` / `24` | 自适应模式的总上限（含出错后的修复额度） |
| `TOOL_OUTPUT_MODEL_TOKENS` | `6400` | Python 输出回传给模型时约保留的 token 数（保留开头和结尾）；“显示过程”仍显示完整输出 |
| `SANDBOX_MEMORY_MB` / `SANDBOX_DATA_MB` / `SANDBOX_CPUS` | `1024` / `256` / `1` | 每个沙盒容器的内存、`/mnt/data` 大小和 CPU；tmpfs 计入内存 |
| `MAX_UPLOAD_MB` / `MAX_SESSION_MB` | `20` / `100` | 单个文件 / 每个浏览器会话的上传总量 |
| `FILE_TTL_HOURS` / `SESSION_TTL_HOURS` | `24` / `720` | 文件和浏览器会话的保留时长（会话 30 天，对应 2023-08-03 “保持登录更久”） |
| `SUGGESTED_REPLIES` | `on` | 回复后的建议追问；`off` 可关闭（每条回复会多一次 GPT-3.5 映射模型调用） |
| `PROMPT_CACHE_KEY` | `on` | 每个对话发送 `prompt_cache_key`，提高提示缓存命中；网关不认时自动去掉并在日志提示 |
| `PROMPT_CACHE_RETENTION` | 空 | 设为 `24h` 可在支持的模型上延长缓存时间；不支持的网关会自动回退 |
| `EPHEMERAL_RETENTION_DAYS` | `30` | 关闭 Chat history 后新建会话的保留天数 |
| `EPHEMERAL_IDLE_HOURS` | `6` | 关闭 Chat history 的会话闲置多少小时后不能继续（2023 年为 6 小时） |
| `GPT4_CAP` | 空（关闭） | 可选：模拟 2023 年 GPT-4 限额，如 `50/3h`；超出后提示 “usage cap” 并可一键切到 GPT-3.5。用户在 Optional features 打开 “Unlimited GPT-4 messages” 后不受此限 |
| `DATA_DIR` | `./data` | 数据库与文件的存放目录 |

设置文件权限：

```bash
chmod 600 .env
```

### 3.3 准备代码解释器沙箱（`CODE_EXECUTOR=docker`）

```bash
./scripts/setup-sandbox.sh
```

- **macOS**：安装 Colima 和 Docker CLI，创建专用虚拟机 `july2023-revival`（`--mount none`，看不到宿主文件），并构建镜像 `july2023-python:1`。它不会修改你的默认 Docker context。
- **Linux**：用现有的 Docker Engine 构建镜像，然后在 `.env` 设置 `DOCKER_CONTEXT=default`。运行 Node 服务的用户需要能执行 `docker`（通常加入 `docker` 组）。**`docker` 组等同于 root 权限**，在共享服务器上建议使用 rootless Docker，或用专用账户运行。

验证沙箱隔离（可选，约 10 秒，不产生模型费用）：

```bash
RUN_DOCKER_TESTS=1 node --env-file-if-exists=.env --import tsx --test tests/docker.test.ts
```

这个测试会在真实容器里检查：文件读写、变量跨轮保留、作图、异常、**网络被阻断**、**看不到宿主目录和 Key**、不同会话互相隔离、空闲过期、超时和取消时销毁容器。

### 3.4 启动与验收

```bash
npm start
```

浏览器打开 `APP_ORIGIN`，用 Demo 账号或自己注册的本地账号进入。按 [START.md 第 6 节](START.md#6-第一次使用) 完成一次模拟 Plus 升级，然后试用代码解释器。

想自动做一次真实端到端验收（会调用模型，**产生少量费用**），在服务运行时另开一个终端：

```bash
npm run smoke:docker     # Docker 执行器：上传、图表、文件下载、变量续用、traceback、越权 404、重置
npm run smoke:live       # 托管执行器：只直接调用提供方 API
```

### 3.5 开机常驻

#### macOS：launchd

**1）代码解释器虚拟机随登录启动**（仅 Docker 执行器需要）。新建 `~/Library/LaunchAgents/local.revival.colima.plist`：

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>local.revival.colima</string>
  <key>ProgramArguments</key>
  <array>
    <string>/opt/homebrew/bin/colima</string>
    <string>start</string><string>--profile</string><string>july2023-revival</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
  <key>RunAtLoad</key><true/>
  <key>StandardOutPath</key><string>/tmp/revival-colima.log</string>
  <key>StandardErrorPath</key><string>/tmp/revival-colima.log</string>
</dict>
</plist>
```

**2）应用服务**。新建 `~/Library/LaunchAgents/local.revival.app.plist`，把两处 `你的用户名` 改成实际路径：

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>local.revival.app</string>
  <key>WorkingDirectory</key><string>/Users/你的用户名/apps/chatgpt-aug2023-revival</string>
  <key>ProgramArguments</key>
  <array>
    <string>/opt/homebrew/bin/node</string>
    <string>--env-file-if-exists=.env</string>
    <string>--import</string><string>tsx</string>
    <string>server/index.ts</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>NODE_ENV</key><string>production</string>
    <!-- 服务端调用 docker CLI，PATH 必须包含 Homebrew 目录 -->
    <key>PATH</key><string>/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>/Users/你的用户名/apps/chatgpt-aug2023-revival/data/server.log</string>
  <key>StandardErrorPath</key><string>/Users/你的用户名/apps/chatgpt-aug2023-revival/data/server.log</string>
</dict>
</plist>
```

> Intel Mac 的 Homebrew 在 `/usr/local/bin`，请相应替换 `node`、`colima` 的路径和 PATH。用 `which node` 确认。

加载、重启和卸载：

```bash
launchctl load -w ~/Library/LaunchAgents/local.revival.colima.plist
launchctl load -w ~/Library/LaunchAgents/local.revival.app.plist
launchctl kickstart -k gui/$(id -u)/local.revival.app     # 重启应用（升级后用）
launchctl unload -w ~/Library/LaunchAgents/local.revival.app.plist   # 停止并取消开机启动
tail -f data/server.log
```

#### Linux：systemd

`/etc/systemd/system/revival.service`（假设项目在 `/opt/revival`，以专用用户 `revival` 运行）：

```ini
[Unit]
Description=ChatGPT August 2023 Revival
After=network-online.target docker.service
Wants=network-online.target

[Service]
User=revival
Group=revival
WorkingDirectory=/opt/revival
Environment=NODE_ENV=production
ExecStart=/usr/bin/node --env-file-if-exists=.env --import tsx server/index.ts
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full

[Install]
WantedBy=multi-user.target
```

```bash
sudo useradd --system --home /opt/revival --shell /usr/sbin/nologin revival
sudo usermod -aG docker revival          # 仅 Docker 执行器需要（见 3.3 的权限提醒）
sudo chown -R revival:revival /opt/revival
sudo systemctl daemon-reload
sudo systemctl enable --now revival
journalctl -u revival -f
```

### 3.6 局域网直连（不经代理，HTTP）

仅适合可信的家庭或办公网络：

```ini
HOST=0.0.0.0
APP_ORIGIN=http://192.168.1.20:3083     # 本机局域网 IP
ACCESS_TOKEN=<openssl rand -hex 24 的输出>   # 非回环地址时必填，至少 24 个字符
COOKIE_SECURE=false
```

访问者先输入这个访问密码，再登录各自的本地账号。数据按浏览器 Cookie 和账号隔离。HTTP 是明文传输，跨网络请使用第 4 节的 HTTPS 方案。

---

## 4. 方式 B：服务器 + HTTPS 反向代理

应用继续只监听 `127.0.0.1`，由反向代理对外提供 HTTPS。

`.env`：

```ini
HOST=127.0.0.1
PORT=3083
APP_ORIGIN=https://chat.example.com
COOKIE_SECURE=true
ACCESS_TOKEN=<openssl rand -hex 24 的输出>     # 公网强烈建议设置
```

反向代理必须满足三点：
- **保留原始 Host 头**：服务会校验 Host / Origin 必须等于 `APP_ORIGIN`。
- **关闭响应缓冲**：回答通过 SSE 流式传输，缓冲会导致界面卡住、最后才一次性出现。
- **读取超时长于 `EXECUTION_TIMEOUT_MS`**。

### Caddy（自动申请证书）

```caddyfile
chat.example.com {
  request_body {
    max_size 25MB
  }
  reverse_proxy 127.0.0.1:3083 {
    flush_interval -1
    transport http {
      read_timeout 330s
    }
  }
}
```

### Nginx

```nginx
server {
  listen 443 ssl http2;
  server_name chat.example.com;
  ssl_certificate     /etc/letsencrypt/live/chat.example.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/chat.example.com/privkey.pem;

  client_max_body_size 25m;          # 不小于 MAX_UPLOAD_MB

  location / {
    proxy_pass http://127.0.0.1:3083;
    proxy_http_version 1.1;
    proxy_set_header Host $host;     # 必须保留
    proxy_set_header Connection "";
    proxy_buffering off;             # SSE 流式输出必须关闭缓冲
    proxy_cache off;
    proxy_read_timeout 330s;
  }
}
```

注意：
- 服务不信任 `X-Forwarded-*` 头，因此限流按代理的来源地址统一计算（每分钟 180 次 API 请求、20 次发消息）。多人共用时这是共享额度。
- 本项目是单进程设计（会话锁、沙箱管理都在进程内），**不要**横向扩展成多个实例共享同一个 `data/`。

---

## 5. 方式 C：Docker Compose（托管执行器）

前提：提供方支持 Responses API 加 Files / Containers API（例如官方 OpenAI）。本地 Docker 执行器在这个方式中**不可用**：应用容器没有 Docker socket，这是有意的安全设计。

```bash
cp .env.example .env
# 在 .env 中至少设置：
#   OPENAI_API_KEY=...
#   ACCESS_TOKEN=$(openssl rand -hex 24)   ← compose 文件强制要求
#   APP_ORIGIN=http://127.0.0.1:3083       ← 或你的 HTTPS 域名
docker compose up --build -d
docker compose logs -f revival
docker compose down            # 停止（数据保留在卷 revival-data 中）
docker compose down -v         # 停止并删除全部数据
```

Compose 的默认设置：
- 端口只发布到 `127.0.0.1:3083`；
- 容器以非 root 运行，根文件系统只读，`/tmp` 为受限内存盘；
- 去掉全部 capabilities，限制 512 MB / 1 CPU / 64 进程；
- 只挂载一个数据卷 `/app/data`。

对外访问时，请在宿主机上按第 4 节配置反向代理。

> 本仓库没有在本机实测 Compose（本机没有 compose 插件）。如遇问题，先用 `docker compose config` 检查变量替换结果。

---

## 6. 升级

```bash
cd ~/apps
tar -xzf chatgpt-aug2023-revival-新日期.tar.gz -C /tmp
# 停止服务（Ctrl+C / launchctl unload / systemctl stop）
rsync -a --exclude data --exclude .env --exclude node_modules /tmp/chatgpt-aug2023-revival/ ./chatgpt-aug2023-revival/
cd chatgpt-aug2023-revival
npm ci --ignore-scripts --no-fund
npm run build
npm test
# 启动服务
```

- 数据库结构在启动时自动迁移（`CREATE TABLE IF NOT EXISTS` 加补列）。
- 如果新版本修改了 `sandbox/` 目录，需要重建沙箱镜像，并清掉旧容器（它们在下一条消息时会自动用新镜像重建）：

```bash
docker --context colima-july2023-revival build -t july2023-python:2 sandbox
docker --context colima-july2023-revival rm -f $(docker --context colima-july2023-revival ps -aq --filter label=revival.sandbox=v1)
```

---

## 7. 备份与迁移

所有状态都在两处：`data/`（SQLite 数据库加上传和生成的文件）和 `.env`。

```bash
# 推荐：停止服务后打包
tar -czf revival-backup-$(date +%F).tgz data .env
# 或在线备份数据库（需要 sqlite3）
sqlite3 data/revival.sqlite ".backup 'revival-$(date +%F).sqlite'"
```

迁移到新机器：按第 3 节安装，把 `data/` 和 `.env` 放回项目目录，并按新机器修改 `APP_ORIGIN`、`DOCKER_CONTEXT` 等。

- 已过期的文件和会话会被每分钟一次的清理任务删除，这是正常现象。
- 用户清除浏览器 Cookie 会失去未登录会话的数据访问权；登录本地账号的会话可以跨浏览器恢复。

---

## 8. 停止与卸载

```bash
# 停止应用：Ctrl+C / launchctl unload -w … / sudo systemctl disable --now revival
colima stop -p july2023-revival                 # 停止代码解释器虚拟机
colima delete -p july2023-revival               # 删除虚拟机（含镜像和全部沙箱）
rm -rf ~/apps/chatgpt-aug2023-revival           # 删除程序和数据（请先备份）
```

---

## 9. 故障排查

| 现象 / 报错 | 原因 | 处理 |
| --- | --- | --- |
| `EADDRINUSE`、启动后打开的还是旧页面 | 3083 被旧进程占用 | `lsof -nP -iTCP:3083 -sTCP:LISTEN` 找到进程，结束后重启；或修改 `PORT` 和 `APP_ORIGIN` |
| `Host not allowed` / `Origin not allowed` | 访问地址与 `APP_ORIGIN` 不一致，或反向代理没有保留 Host | 统一使用 `APP_ORIGIN` 中的地址；Nginx 加 `proxy_set_header Host $host` |
| `Invalid CSRF token. Reload the page.` | 服务重启或 Cookie 变化 | 刷新页面 |
| `Private access password required` | 设置了 `ACCESS_TOKEN` | 在弹窗中输入访问密码（不是 OpenAI 密码） |
| 页面只显示 `{"error":"Request failed. Check the server log."}` | 生产模式下项目路径含点开头目录，静态文件被拒 | 把项目移到普通目录（见 3.1），或用 `npm run dev` |
| `API endpoint not found (HTTP 404)…` | 前端是新版本、服务还是旧进程 | `npm run build` 后重启服务，浏览器强制刷新 |
| `Backend not configured` (503) | `.env` 缺少 `OPENAI_API_KEY` 或未重启 | 填写后重启 |
| `Provider request failed (400)`，日志中有 `RESPONSES_FEATURE_NOT_SUPPORTED` | 网关不支持 `previous_response_id` | `RESPONSES_STATE_MODE=stateless` |
| `Provider request failed (404)` 发生在**上传**时 | 网关没有 Files / Containers 接口 | `CODE_EXECUTOR=docker` 并完成 3.3 |
| `Provider request failed (400/404)` 发生在发消息时 | 模型名错误或该模型不支持 function calling / Responses | 换 `MODEL_*`；代码解释器模型必须支持工具调用 |
| 回复中显示 “Code interpreter is unavailable right now…”，Details 里是 `docker.sock … no such file or directory` 或 `context not found`；输入框上方有灰色提示 | Colima 虚拟机没启动（重启电脑后不会自动启动），或 `DOCKER_CONTEXT` 写错 | `colima start -p july2023-revival`，点提示里的 “Check again” 或 Settings → Backend 确认绿点，再点 Regenerate；不需要重启 `npm start` |
| `Docker is unavailable. Start the july2023-revival Colima VM…` | 虚拟机未运行，或服务的 PATH 里没有 docker | `colima start -p july2023-revival`；launchd / systemd 中设置 PATH |
| `Docker operation failed: … No such image` / `Python kernel did not start` | 沙箱镜像不存在或损坏 | 重新执行 `./scripts/setup-sandbox.sh` 或第 6 节的 build 命令 |
| `All N Python sessions are busy right now` | 所有沙箱都在最近 2.5 分钟内用过 | 稍后重试，或调大 `MAX_SANDBOXES`（注意 VM 内存） |
| 回答里出现 “Code interpreter session expired” | 沙箱空闲过期或被回收 | 正常现象：已自动开启新会话并恢复上传文件，旧变量需要重新计算 |
| `The request took too long…` | 模型连续 `REPLY_IDLE_TIMEOUT_MS` 没有输出，或总时长超过 `REPLY_TIMEOUT_MS`（详情里写明是哪一种） | 拆分任务，或调大这两个值 |
| “Tool call budget reached…” 黄色提示 | 本条回答工具次数用完，模型已转为直接总结 | 正常保护。本地 Docker 代码解释器的预算按任务复杂度自动分配（同一错误连续出现两次或超时也会提前停止）；插件和固定模式需要时调大 `MAX_TOOL_ROUNDS` / `MAX_TOOL_CALLS` |
| `File is too large` / `Session file quota exceeded` | 超过上传限制 | 调整 `MAX_UPLOAD_MB`（≤100）/ `MAX_SESSION_MB`，或删除旧会话 |
| `Unsupported file type` | 只允许 csv、tsv、txt、json、pdf、xlsx、xls、docx、pptx、zip、png、jpg、webp、gif、py、md | 转换格式后再上传 |
| launchd 日志出现 `Operation not permitted` | macOS 隐私保护拒绝访问 Documents / Desktop / Downloads | 把项目移到 `~/apps`，或给 node 授予“完全磁盘访问权限” |
| 回答很久才一次性出现 | 反向代理缓冲了 SSE | 关闭缓冲（`proxy_buffering off` / `flush_interval -1`） |

查看日志：前台运行时直接看终端；launchd 看 `data/server.log`；systemd 用 `journalctl -u revival -f`。服务端只记录错误类别，不记录 Key 或对话内容。

---

## 10. 上线前安全检查清单

- [ ] `.env` 权限为 600，且没有进入任何 Git 仓库或共享盘。
- [ ] 对外访问时设置了 ≥24 字符的随机 `ACCESS_TOKEN`，使用 HTTPS，并设置 `COOKIE_SECURE=true`。
- [ ] 应用只监听 `127.0.0.1`，外部访问全部经过反向代理。
- [ ] Docker 执行器使用专用的 VM 或 rootless Docker；没有把 Docker socket 挂进任何容器。
- [ ] `RUN_DOCKER_TESTS=1 … tests/docker.test.ts` 通过（网络阻断、宿主隔离、无凭据）。
- [ ] 已建立 `data/` 和 `.env` 的定期备份。
- [ ] 告知使用者：这是非官方复刻，登录页的账号和 Plus 付款都是本地模拟，不要输入真实的 OpenAI 账号或银行卡信息。
