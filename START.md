# 启动教程

本文带你从拿到源码包到在浏览器里用上代码解释器。正式部署（常驻运行、局域网或公网访问、Docker Compose、备份升级）见 [DEPLOY.md](DEPLOY.md)。

---

## 0. 准备

| 需要 | 版本 / 说明 |
| --- | --- |
| 操作系统 | macOS 13+（Apple Silicon 或 Intel）或 Linux x86_64 / arm64 |
| Node.js | **24 或更高**（`node -v` 检查）。macOS 可用 `brew install node`，也可到 nodejs.org 下载 |
| 模型 API | 一个 OpenAI Key，或兼容 **Responses API** 的第三方网关的地址和 Key |
| 本地代码解释器（可选） | macOS：Homebrew（脚本会自动装 Colima + Docker CLI）；Linux：Docker Engine |

---

## 1. 解压并校验

```bash
mkdir -p ~/apps && cd ~/apps
shasum -a 256 -c SHA256SUMS.txt          # 应显示 OK（Linux 用 sha256sum -c）
tar -xzf chatgpt-aug2023-revival-*.tar.gz
cd chatgpt-aug2023-revival
```

以下命令都在这个项目目录里执行。

---

## 2. 安装与构建

```bash
./scripts/install.sh
```

脚本会：
1. 检查 Node 版本。
2. 执行 `npm ci` 安装锁定版本的依赖。
3. 如果没有 `.env`，从 `.env.example` 复制一份，并设权限为 600。
4. 执行 `npm run build`。

---

## 3. 填写 `.env`

用任意编辑器打开项目根目录的 `.env`。按你的情况选**一种**写法。

### 情况 A：官方 OpenAI

```ini
OPENAI_API_KEY=<你的 OpenAI Key>
OPENAI_BASE_URL=https://api.openai.com/v1
RESPONSES_STATE_MODE=stateful
MODEL_GPT35=gpt-4.1-mini
MODEL_GPT4=gpt-4.1
MODEL_CODE=gpt-4.1
CODE_EXECUTOR=openai          # 使用 OpenAI 托管的 Python 沙箱
```

### 情况 B：第三方兼容网关 + 本地 Docker 代码解释器

```ini
OPENAI_API_KEY=<你的网关 Key>
OPENAI_BASE_URL=https://<你的网关域名>/v1
RESPONSES_STATE_MODE=stateless   # 网关不支持 previous_response_id 时必须用 stateless
MODEL_GPT35=<网关上的模型名>
MODEL_GPT4=<网关上的模型名>
MODEL_CODE=<支持 function calling 的模型名>
CODE_EXECUTOR=docker             # Python 在本机 Docker 沙箱里执行
DOCKER_CONTEXT=colima-july2023-revival
DOCKER_SANDBOX_IMAGE=july2023-python:2
```

**怎么判断选 A 还是 B**：
- 网关不提供 OpenAI 的 Files / Containers 接口（上传时报 404）时，代码解释器必须用 `CODE_EXECUTOR=docker`。
- 网关报 `RESPONSES_FEATURE_NOT_SUPPORTED` / 不支持 `previous_response_id` 时，用 `RESPONSES_STATE_MODE=stateless`。

### 情况 C：只看界面

`.env` 留空即可。界面完整可用，但发消息会提示后端未配置。

> `.env` 只在服务端读取，Key 不会进入浏览器。不要把 `.env` 发给别人，也不要提交到 Git。

---

## 4. （可选）准备本地代码解释器沙箱

只有 `CODE_EXECUTOR=docker` 需要这一步，首次执行一次即可。

```bash
./scripts/setup-sandbox.sh
```

- **macOS**：自动安装 Colima 和 Docker CLI；启动专用虚拟机 `july2023-revival`（2 CPU / 2 GB / 12 GB，不共享宿主目录）；构建 Python 镜像 `july2023-python:2`。约需 3–8 分钟，取决于网速。
- **Linux**：使用现有的 Docker Engine 构建镜像。之后把 `.env` 里的 `DOCKER_CONTEXT` 改成 `default`（或你实际使用的 context）。

检查是否就绪：

```bash
docker --context colima-july2023-revival images july2023-python
```

能看到 `july2023-python   2` 就说明镜像已就绪。

---

## 5. 启动

```bash
npm start
```

看到下面两行即启动成功：

```text
July 2023 Revival: http://127.0.0.1:3083
Backend: configured (not yet verified)
```

浏览器打开 **http://127.0.0.1:3083**。

> 如果之前打开过旧版本页面，按 `Cmd + Shift + R`（Windows / Linux 为 `Ctrl + Shift + R`）强制刷新一次。

停止：在运行 `npm start` 的终端按 `Ctrl + C`。

---

## 6. 第一次使用

### 6.1 登录

登录页三选一：
- **Continue with Demo Account (Free Plan)**：一键进入共享的本地 Demo 账号。
- **Sign up**：注册自己的本地账号。
- **Log in**：登录已有的本地账号。

这些都是本机账号，**不要输入真实的 OpenAI 账号密码**。新账号和全新的 Demo 账号都是 **Free**，此时只能使用 GPT-3.5，GPT-4 按钮带锁。

### 6.2 升级到 Plus（模拟付款，一次即可）

GPT-4、Code Interpreter 和 Plugins 需要 Plus。升级是纯本地模拟，不会联系任何支付服务：

1. 点击顶部带锁的 **GPT-4**，再点 **Upgrade to ChatGPT Plus**（也可以在侧栏底部点 **Upgrade to Plus**）。
2. 在 “Your plan” 弹窗点 **Upgrade plan**。
3. 进入标有 **SIMULATED TEST MODE** 的结账页。卡号已预填合成测试卡 `4242 4242 4242 4242`，其余字段也已填好，直接点 **Subscribe**。**不要填写真实银行卡。**
4. 看到 “Welcome to ChatGPT Plus!” 后点 **Start using ChatGPT Plus**。

升级只影响当前这个本地账号，之后登录会一直保持 Plus。也可以在账户菜单 **My plan** 中降级回 Free。

### 6.3 使用代码解释器

1. 顶部选 **GPT-4**，鼠标悬停后在菜单里选 **Code Interpreter**（升级后默认就是它）。
2. 点击输入框左侧的文件图标上传 CSV / Excel / PDF 等文件，也可以直接拖进页面或粘贴。
3. 输入例如：“分析这个文件，画出每月趋势图并导出汇总 CSV”，回车。
4. 观察：
   - 生成时头像随步骤变化，胶囊显示 Working… → Finished working；点 **Show work** 查看代码和输出。
   - 图表直接显示在回答里，文件链接可以下载。
   - 侧栏标题会逐字出现。

---

## 7. 开发模式

修改代码后自动生效，无需每次 build：

```bash
npm run dev
```

开发模式和 `npm start` 都使用 3083 端口，不能同时运行。

---

## 8. 常用命令

| 命令 | 作用 |
| --- | --- |
| `npm start` | 生产模式启动（先 `npm run build`） |
| `npm run dev` | 开发模式（Vite 热更新） |
| `npm run build` | 类型检查 + 前端构建到 `dist/` |
| `npm test` | 运行测试（合成上游，不产生费用） |
| `npm run smoke:docker` | 对正在运行的服务做真实端到端验收（会调用模型，**产生费用**） |
| `npm run package` | 生成干净的源码包到 `release/` |
| `lsof -nP -iTCP:3083 -sTCP:LISTEN` | 查看 3083 端口被哪个进程占用 |
| `colima start -p july2023-revival` / `colima stop -p july2023-revival` | 启动 / 停止代码解释器虚拟机（macOS） |

---

## 9. 遇到问题

最常见的几种：

| 现象 | 处理 |
| --- | --- |
| `EADDRINUSE` / 端口被占用 | `lsof -tiTCP:3083 -sTCP:LISTEN \| xargs kill`，或在 `.env` 改 `PORT` 和 `APP_ORIGIN` |
| 页面显示 `Host not allowed` | 浏览器地址必须与 `APP_ORIGIN` 完全一致（`127.0.0.1` 和 `localhost` 不能混用） |
| 代码解释器报 Docker 不可用 | `colima start -p july2023-revival`，再确认镜像存在（见第 4 步） |
| 发消息报 `Provider request failed (400/404)` | 检查模型名；网关不支持 `previous_response_id` 时改用 `stateless` |

更多见 [DEPLOY.md 的故障排查](DEPLOY.md#9-故障排查)。
