# 本地 Docker Code Interpreter

## 配置与启动

模型只负责生成工具调用，Python 由本地 Docker 执行。网关只需要 Responses API 的 function calling，不需要 Files 或 Containers API。现有 API Key 仍仅供可信 Node 服务使用。

macOS 安装 / 重启专用虚拟机并构建镜像：

```sh
./scripts/setup-sandbox.sh
```

脚本安装 Homebrew 的 Docker CLI 和 Colima，在 `july2023-revival` profile 中启动 2 CPU / 2 GiB 内存的 Linux 虚拟机。它不修改全局 Docker context，不共享 Mac 目录。若镜像中的 DNS 链接失效，脚本只修复该虚拟机的 `/etc/resolv.conf`。首次启动需要下载 Linux 镜像和 Python 依赖。

服务端 `.env` 配置：

```dotenv
CODE_EXECUTOR=docker
DOCKER_CONTEXT=colima-july2023-revival
DOCKER_SANDBOX_IMAGE=july2023-python:2
MODEL_CODE=deepseek-v4.1-flash-1017
RESPONSES_STATE_MODE=stateless
SANDBOX_IDLE_MINUTES=20
```

保留原有 `OPENAI_BASE_URL`、`OPENAI_API_KEY`、`MODEL_GPT4`、`MODEL_GPT35`，然后重新构建并重启 `npm start`。Settings → Backend 显示 Python runtime。新 Code Interpreter 会话使用当前配置；旧的空会话自动采用新配置，已有历史的旧执行器会话可新建 Code Interpreter 会话来切换；已经过期的会话也可使用 Reset Python session 载入当前配置。

Linux 安装 Docker Engine 后也可使用此执行器，配置可访问的 `DOCKER_CONTEXT`（通常 `default`）。本次不宣称 Linux 或 Windows 实测通过。

## 执行与隔离

- 每个聊天独立容器和 IPython 内存，可信 Node 服务通过 Docker CLI / 容器内部 Unix socket 交换有界 JSON。没有公开 Python 服务端口。
- 执行容器：非 root UID 1000、无网络、只读根文件系统、capabilities 全部移除、no-new-privileges、默认 seccomp、1 CPU、1 GiB 内存（禁止额外 swap）、64 PID、128 文件描述符。CPU 和内存可用 `SANDBOX_CPUS` / `SANDBOX_MEMORY_MB` 调整。
- `/mnt/data` 默认为 256 MiB tmpfs（`SANDBOX_DATA_MB`），`/tmp` 为 64 MiB tmpfs，均带 noexec / nosuid / nodev，都计入容器内存；没有宿主 bind mount、设备、API Key 或 Docker Socket。一次最多保留四个运行会话。
- 上传先存入服务端私有缓存，生成前复制到当前容器，以 UUID 前缀避免重名覆盖；模型收到准确路径。上限为应用配置和本地执行器固定 20 MiB 中的较小值。
- 文本输出截断到 100,000 字符（“显示过程”中显示）；回传给模型时再按约 6,400 token 截断，保留开头和结尾（`TOOL_OUTPUT_MODEL_TOKENS`）；每次执行最多发现 200 个目录项、缓存 30 个变化文件。生成文件仍受应用文件配额限制，仅普通文件可下载，拒绝符号链接和目录穿越。图片只内嵌位图。
- Python 错误作为真实 traceback 返回，模型可基于工具结果修正。生成文件缓存为独立快照，HTML / SVG 不在页面中执行。
- 超时、停止、客户端断开、损坏的 kernel 协议会销毁整个容器。单独终止 Docker CLI 不能停止 Python，所以不以此作为终止保证。若 Docker 守护进程不可达，清理排队重试，错误提示要求恢复 VM 后重置。
- 空闲默认 20 分钟后回收；正常运行时每分钟清理。服务关闭期间不运行 Node 清理。服务重启会销毁上次仍在执行的本地沙箱；Colima 重启会丢失 tmpfs 和变量。保留期限内的原上传可在重置后复制到新容器，Python 变量无法恢复。
- Reset / Regenerate / 编辑 / 删除聊天清理旧容器。退出应用后可执行下述命令停掉专用虚拟机，立即结束该 VM 中全部 Python 会话：

```sh
colima stop --profile july2023-revival
# 下次使用：
./scripts/setup-sandbox.sh
npm start
```

Docker 控制权限只在可信应用进程。此模式让 Node 在主机上运行；现有应用 Compose 配置仍用于 `CODE_EXECUTOR=openai`，没有为了本地执行器给应用容器添加 Docker Socket。不要把此实现改成无隔离宿主 Python fallback。

## 验证命令

```sh
RUN_DOCKER_TESTS=1 node --import tsx --test tests/docker.test.ts
```

该测试实际运行容器内 Python，检查 CSV 运算、多轮变量、PNG / CSV 字节、异常、网络阻断、凭据与宿主目录缺失、拥有者校验、会话隔离、空闲回收、取消与独立执行超时。它不调用付费模型；真实网关选择 Python 工具另见测试报告。

隔离参数参考 [Docker run 官方文档](https://docs.docker.com/engine/containers/run/)，虚拟机安装参考 [Colima 安装文档](https://www.colima.run/docs/installation/)。容器隔离依赖 Docker 与 Linux 内核；此说明不把容器称为绝对安全边界。

## 镜像内容（`july2023-python:2`）

- Python 包全部固定版本，见 `sandbox/requirements.txt`：pandas、numpy、matplotlib、seaborn、SciPy、statsmodels、scikit-learn、SymPy、NetworkX、Pillow、openpyxl、XlsxWriter、xlrd、pyxlsb、odfpy、pypdf、pdfplumber、python-docx、python-pptx、ReportLab、BeautifulSoup、tabulate、charset-normalizer。
- 中日韩字体：`fonts-noto-cjk`（只保留 Sans）。`sandbox/matplotlibrc` 让英文用 DejaVu Sans、中日韩文字逐字回退到 Noto Sans CJK；字体缓存在构建时生成。
- 容器启动时预先载入 numpy / pandas / matplotlib（不在用户命名空间里定义任何变量），并设置 pandas 显示宽度、过滤 FutureWarning / DeprecationWarning。`LOKY_MAX_CPU_COUNT=1` 防止 scikit-learn 开过多进程。
- 镜像标签 `revival.libraries` 列出可用库，服务端读取后写进提示词；没有该标签的旧镜像（`:1`）沿用原来的库列表。
- 实测（2026-12-03，Colima 2 CPU / 2 GiB）：镜像 1.11 GB；在 1 GiB 限制下导入全部核心包 1.6–1.8 s，峰值内存约 310 MB。

自检（网络关闭、只读、与正式沙盒相同的限制）：

```sh
npm run smoke:sandbox            # 默认检查 july2023-python:2
npm run smoke:sandbox -- july2023-python:2
```

## 自适应工具预算

`TOOL_BUDGET_MODE=adaptive`（默认）时，本地 Docker 代码解释器按每条消息的复杂度选择预算，规则见 `server/complexity.ts`，设计见 `docs/sandbox-adaptive-budget-plan.md`：

| 档位 | 典型请求 | 轮数 / 调用 / 总时长 |
|---|---|---|
| T0 | 解释、闲聊 | 2 / 3 / 4 分钟 |
| T1 | 简单计算、单文件查看 | 3 / 4 / 4 分钟 |
| T2 | 一个文件一张图 | 5 / 8 / 6 分钟 |
| T3 | 多文件、多图、统计建模 | 8 / 14 / 10 分钟 |
| T4 | 完整报告、多个导出文件、ML 流程 | 12 / 24 / 15 分钟 |

- 运行出错时每条回复最多额外给 2 轮修复（上一条以报错结束时再加 1）；同一错误连续两次立即停止工具，直接总结。
- 系统指令里的预算说明不含数字，不影响提示缓存；具体额度写在用户消息后的一条说明和每个工具结果的 `_tool_budget` 字段里。
- 服务器日志：`[budget] chat xxxxxxxx · T3 (2 files, statistics, chart) → 8 rounds / 14 calls / 10 min`。设置 → 后端显示最近一条回复的档位；设置 → 可选功能可在当前浏览器关闭（回到固定 5 / 8）。
