# 2023-07-12 Code Interpreter Prompt 接入

用户提供了本机 `awesome-chatgpt-code-interpreter-experiments-master/README.md`。本次仅摘取其中 “Accessing Code Interpreter System Prompt → full system prompt” 的第 82–94 行；没有把其他实验、jailbreak 步骤或整份 README 当作系统指令加载。

来源：[SkalskiP/awesome-chatgpt-code-interpreter-experiments](https://github.com/SkalskiP/awesome-chatgpt-code-interpreter-experiments)。记录中的日期为 2023-07-12，知识截止日期为 2021-09。它是用户提供的社区截取记录；本项目没有独立认证它是完整、通用于所有会话的官方系统提示词。

## 原文与运行配置

- `prompts/sources/code-interpreter-2023-07-12.quote.md`：源 README 的 blockquote 片段，保留原始 Markdown 转义。
- `prompts/code-interpreter-2023-07-12.txt`：供实际请求读取的 Prompt。只去除 blockquote 标记，并还原四种 LaTeX 括号的 Markdown 反斜杠转义；原有措辞、日期、Python 说明均保留。
- `prompts/manifest.json`：源 README 和两个摘录版本的 SHA-256、行号、来源与认证边界。启动时验证实际 Prompt 的哈希，避免静默漂移。
- `server/prompts.ts`：模式注册与运行时组装。Code Interpreter 每次 Responses 请求（含多轮续接）都以该历史文本开头，再附加单独标明的兼容说明；普通聊天和 Plugins 继续使用应用原有指令，不加载 Python 专用历史 Prompt。

Settings → Backend 的 Active prompt 展示当前模式实际使用的配置名称及来源性质。旧服务进程不会自动重新加载 Node 模块；更新后需要重启服务。前端在遇到尚未重启的旧 bootstrap 响应时会显示重启提示，而不会误报历史配置已启用。

## 兼容说明的范围

兼容层位于原文之后，标题明确注明不是历史原文。托管模式解释 `python` 对应现代 `code_interpreter` 工具；本地模式解释对应注册的 `python` 函数、Docker 资源隔离、自动图表预览及工具真实返回。`/mnt/data` 只属于所选沙箱，文件和变量可能过期。托管模式停止 HTTP 不等于终止远端计算；本地模式使用主机 watchdog 销毁容器。

原文的 2023 日期与 2021 知识截止保留为历史元数据；兼容层提供实际请求时间，避免把历史日期说成今天、把现代模型说成当年的权重。原文禁止外部请求的指令保留，但不把提示词本身当成提供商网络隔离已实测的证明。

指令在每轮重新传入 `instructions`，不依赖 `previous_response_id` 自动继承。依据：[OpenAI Responses API 的 instructions 参数说明](https://developers.openai.com/api/reference/python/resources/responses/methods/create)。

## 数学格式

新增对 `\(...\)` 行内公式和 `\[...\]` 块公式的渲染。解析时保护围栏代码、缩进代码、行内代码、HTML 和链接目标；不会改写 Python 字符串。公式使用内部节点传给 KaTeX，不转换成美元分隔符，因此不会把相邻的 `$20` 意外拼成公式。原有美元公式仍兼容旧消息。

## 验证

`tests/prompts.test.ts` 校验原文、哈希、适用模式与兼容层分离；`tests/protocol.test.ts` 检查实际发送到合成上游的首轮和续轮 `instructions` 都带有完整摘录；`tests/math.test.ts` 验证公式、金额及代码/链接保护。

这能证明应用实际接入和渲染逻辑，没有证明现代模型会完全复现 2023 年的回答。最新真实模型与 Docker Python 验收已完成，见测试报告的本地 Docker 章节。应用 Compose 的托管模式启动仍未验收。

本次最终结果：构建通过，完整 Node 测试 8 项通过，Playwright 本次专项断言 5 项通过；没有发起真实提供商调用。源码包已按当前提交重新生成。
