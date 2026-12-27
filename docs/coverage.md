# 工具与模型覆盖

工具按会话来源划分，模型按请求里的名称划分。同一条 OpenCode 调用 Kimi 的记录，工具是 OpenCode，模型系列是 Kimi，厂商是 Moonshot AI。切换筛选时应能从两个入口找到这笔用量，总量只算一次。

## 现有读取器

在工具菜单中选择 **Data sources** 可查看所有日期的覆盖区间、Token 总量、日期分配方式和读取异常。与主界面的所选年份、厂商无关。**Recorded days only** 仅影响当前窗口，保留带日期的逐次用量和由它们生成的每日存档，排除按轮次数、最后更新日和会话结束日分配的记录。关闭后恢复完整口径。这个开关不能证明每个请求都是唯一的。

| 来源 | 读取范围 | 需要留意 |
| --- | --- | --- |
| Codex | 当前及归档会话、历史数据库、已保存的每日用量 | 历史数据库补差额属于估算。旧的多目录合并存档只在原目录组合下可读 |
| Claude Code | `~/.claude/projects` + Desktop `.claude/projects` | 本地记录按会话与请求合并。独立桌面沙箱只做了样本测试。 |
| Antigravity | `~/.gemini/{antigravity,antigravity-cli,antigravity-ide}/brain` | 实测桌面和 CLI 的 transcript。相同会话 ID 的镜像保留用量最大的一份。 |
| OpenCode、MiMoCode | 本地 SQLite | 需要可识别的表结构 |
| DSH | 本地 Zstandard 压缩会话 | 只在上一段完整、前缀校验一致且新片段从帧头开始时增量解压。日志改写或截短会重新解析 |
| Grok | 本地 usage.json 和 summary.json | 逐轮记录使用结束时间，缺时间的用量和会话差额按最后更新日估算，不参与小时统计 |
| Gemini CLI | 会话 JSON 或逐行 JSON 中带 tokens 的 Gemini 响应 | 实际 JSON 样本与合成 JSONL 样本已测。只有会话头的文件不能提供用量 |
| Kimi CLI（默认关闭） | `~/.kimi-code/sessions/*/*/agents/*/wire.jsonl`, `~/.kimi/sessions/*/*/wire.jsonl` | 实验性。新版读取 usage.record，排除客户端估算。旧版读取 StatusUpdate。已用模拟样本验证。 |
| ZCode（默认关闭） | `~/.zcode/cli/db/db.sqlite` 中的 `model_usage` | 按请求 id 去重，忽略零用量。不再叠加 turn_usage、rollout 或任务索引。验证了本机零用量库与模拟正用量库 |
| Qwen Code | `~/.qwen/projects/*/chats/*.jsonl` 和 archive 子目录 | 按会话及消息标识去重。对 ~/.qwen/usage_record.jsonl 中 runScoped 为真的记录，按会话、时间段和模型补齐缺口。差额记在运行结束日，Recorded days only 会排除差额。 |
| VS Code Chat | `Code/User/workspaceStorage/*/chatSessions/*.{json,jsonl}` | 按请求时间统计。优先读取 usage，缺失时用 metadata。中间调用可能缺失，未保存用量的回复跳过。 |
| Copilot CLI | `~/.copilot/session-state/*/events.jsonl` | 实验性。只读 session.shutdown.modelMetrics，每个启动时间和模型取最后一份快照。未结束、无汇总或仅有编辑器记录时可能没有数据 |
| CSV / TSV | `imports/csv/*.csv`, `imports/cursor/*.csv` | Data sources → Import CSV。预览后保存，保留旧版 Cursor 导入文件。 |
| Pi | `~/.pi/agent/sessions/*/*.jsonl` | 实验性。读取有用量的 assistant 消息 |
| OpenClaw（默认关闭） | `~/.openclaw/agents/*/agent/openclaw-agent.sqlite` | 实验性。读取 transcript_events 中的 JSON 和 Zstandard 压缩消息。仅在该 agent 没有数据库时读取 sessions/*.jsonl。 |

模型系列的匹配规则、名称和颜色集中在 [families.mjs](../src/core/families.mjs)。自定义代理重命名后的模型可能无法识别。只在本机网页中与模型对话，也不保证存在这些工具的本地用量记录。

## 工具与模型的覆盖范围

优先维护常用客户端。模型系列可以独立扩充，只有实际出现的系列进入图例。无法确定厂商时保留 Other。Cursor 保留手动 CSV 导入，暂不扩展 Cursor、Copilot CLI 和 VS Code Chat 自动采集。

## 历史数据边界

Codex 先按会话去重。缺少原始用量日志时，尽可能使用存档，再按轮次数分配数据库总量的差额。时间优先取轮次开始时间，再取首条用户消息的时间戳，最后尝试用完成时间和耗时推算。缺少可用轮次时才使用最后更新日。不同会话可能继承相同的轮次编号。界面提示涉及的会话数，不据此扣除未经确认的 Token。

如果轮次早于当前会话的创建日，且能在当时已创建的其他会话中找到相同编号和日期，这个轮次就不参与当前会话的日期分配。当天创建的分支仍可能包含无法区分的继承轮次。估算会影响每天的用量、峰值和连续天数。可用 Recorded days only 查看有用量记录的部分。

每日存档出现损坏记录时，读取器跳过该条、提示异常并保留原文件，其他有效记录仍可使用。

CSV 重叠导出按时间、模型、用量元组比较，保留同一文件中的最大重复次数。若两个不同请求在不同文件中所有这些字段都相同，可能被合并。导入记录与自动采集的会话之间没有通用请求 ID，请勿同时导入同一份用量。不会自动读取下载目录。

参考 [ZCode 用量表样例](https://github.com/farion1231/cc-switch/issues/4205)、[Qwen Code 会话结构](https://github.com/QwenLM/qwen-code/blob/main/packages/core/src/services/chatRecordingService.ts)、[Copilot 用量说明](https://docs.github.com/en/copilot/how-tos/copilot-sdk/features/usage-and-billing)、[Copilot CLI 汇总样例](https://github.com/getagentseal/codeburn/issues/676) 和 [OpenClaw 存储说明](https://docs.openclaw.ai/concepts/agent)。

## 2026-12-19 本机验证

Qwen Code 0.30.6 和 Pi 0.73.1 使用隔离目录及本机模拟接口。每次回复包含 120 个输入（含 30 个缓存）及 15 个输出。Qwen 发出两次请求，聊天日志只有一次，补齐后的总量为 270。Pi 发出一次请求，总量为 135。VS Code Chat 用本机日志验证了增量更新及重复扫描。OpenClaw 参照[官方事件读取代码](https://github.com/openclaw/openclaw/blob/main/src/config/sessions/session-accessor.sqlite-transcript-metadata-read.ts)和[压缩格式](https://github.com/openclaw/openclaw/blob/main/src/config/sessions/transcript-payload.ts)，用临时 SQLite 数据库验证。Cursor 用合成表格验证，尚未核对真实账户账单。

## 刷新与缓存

本地界面与 MCP 共用同一套扫描和筛选逻辑。后台线程读取数据，筛选操作可复用当前快照。跨本地日期、时区切换或导入新文件后，旧快照失效。后台更新期间，同一天内的筛选可以先返回上一份完整结果。数据来源面板中的检查时间对应这份快照。

首次读取或读取器升级时，受影响的文件需要重新建索引，耗时取决于日志规模。缓存只加速读取，Codex 每日历史存档单独维护。`--no-cache` 会跳过缓存和历史存档写入，仍可读取已有数据。DSH 帧边界检查遵循 [RFC 8878 §3.1.1](https://www.rfc-editor.org/rfc/rfc8878.html#section-3.1.1)。

## 验收方法

桌面端和 CLI 分开验证。判断能否读取的依据是当前设备上是否留下了包含用量的记录。同一会话在两端打开时，先只查看，不发新消息，核对总数是否保持不变。

- ZCode 先试桌面端，再按需试独立 CLI。当前只读取默认 CLI 数据库的 `model_usage` 表。[官方说明](https://github.com/zai-org/ZCode/blob/main/NOTICE.md)列出了不同环境的数据位置。
- Kimi Code 在本机新建会话，两轮后用 [`/usage`](https://moonshotai.github.io/kimi-code/en/reference/slash-commands.html) 核对。普通 Kimi 聊天应用不在此读取范围内。
- OpenClaw 在 [Gateway 所在机器](https://docs.openclaw.ai/help/faq/where-things-live-on-disk) 上核对。当前支持本地活动数据库和旧式会话，未覆盖远端、冷归档或 PostgreSQL。

1. 用一个临时项目建立新会话，发两次请求，记录客户端提供的请求或会话用量。只需在自己常用的工具中验证。
2. 本地比对日期、模型、输入、缓存、输出与总量。检查缓存是否已经计入输入，以及思考用量是否已经计入输出。
3. 重新打开会话并继续一轮，再扫描两次。验证增量只算一次，切换模型、跨午夜、会话迁移和日志截短后不重计。
4. 如需提供样本，只保留字段名、替代标识、时间和虚构数值。不要发送原始会话、提示词、密钥、完整数据库或用户目录。

新版 Kimi Code 参照[会话目录](https://moonshotai.github.io/kimi-code/en/guides/sessions.html)、[用量事件](https://github.com/MoonshotAI/kimi-code/blob/main/packages/agent-core-v2/src/features/usage/agent/usageOps.ts)和[用量字段](https://github.com/MoonshotAI/kimi-code/blob/main/packages/core/src/llm/usage.ts)。旧版 Kimi 读取器参照 [数据目录](https://moonshotai.github.io/kimi-cli/en/configuration/data-locations.html)、[Wire 记录格式](https://github.com/MoonshotAI/kimi-cli/blob/main/src/kimi_cli/wire/file.py)、[StatusUpdate](https://github.com/MoonshotAI/kimi-cli/blob/main/src/kimi_cli/wire/types.py) 和 [TokenUsage](https://github.com/MoonshotAI/kimi-cli/blob/main/packages/kosong/src/kosong/chat_provider/__init__.py)。Gemini 会话格式可参阅 [ChatRecordingService](https://github.com/google-gemini/gemini-cli/blob/main/packages/core/src/services/chatRecordingService.ts)。

### 用本地模拟接口复查客户端

在项目根目录执行以下命令。依赖只装在测试目录中。脚本为每个客户端建立临时用户目录，结束后清理。两次扫描都会核对输入、缓存、输出和实际收到的请求数。

```sh
npm install --prefix node_modules/.toki-lab --ignore-scripts --no-audit --no-fund @qwen-code/qwen-code@0.30.6 @mariozechner/pi-coding-agent@0.73.1
node scripts/check-cli-usage.mjs
```

## 自定义路径

默认使用当前用户目录和工具支持的环境变量。改过路径时，在 toki-tiles 数据目录（通常是 `~/.toki-tiles`，可通过 `--data-dir` 指定）新建 `sources.json`。只填需要的项，保存后重新打开或等待后台刷新。示例中的目录需要替换为实际目录。

```json
{
  "codex": ["D:/Dev/.codex"],
  "claude-code": ["D:/Dev/.claude/projects"],
  "claude-desktop": "D:/Profiles/Claude",
  "antigravity": ["D:/Dev/antigravity-cli"],
  "dsh": "D:/Dev/.dsh/sessions",
  "opencode": "D:/Data/opencode.db"
}
```

- 前四项追加目录，支持单个路径或路径数组。Codex 指向含 sessions 的目录，Antigravity 指向含 brain 的目录。Claude Code 指向 projects 本身，Claude Desktop 指向含 local-agent-mode-sessions 的应用数据目录。只检测已知的会话沙箱结构和普通项目记录，不读取上传目录、虚拟机镜像或普通聊天数据库。参考 [Claude Code 本地记录](https://code.claude.com/docs/en/how-claude-code-works) 与 [Windows 桌面端路径样例](https://github.com/anthropics/claude-code/issues/84552)。
- 其余项用一个路径替换默认位置。`dsh`、`grok`、`pi` 指向 sessions，`gemini-cli` 指向 tmp，`qwen` 指向 projects，`vscode` 指向 Code/User，`copilot` 指向 session-state，`opencode`、`mimocode` 指向数据库文件。
- 默认暂停 Kimi CLI、OpenClaw 和 ZCode。仅在明确配置 `kimi` 或 `kimi-legacy` 的 sessions 目录、`openclaw` 的 agents 目录或 `zcode` 数据库文件后尝试读取。模型识别独立于这些开关。
- 使用绝对本地路径或 `~/` 开头的路径。不要填写整个用户目录、下载目录或磁盘根目录。路径错误会在 Data sources 中提示。配置只影响用量读取，技能目录独立发现。

## CSV 和 TSV

在 Data sources 中选 Import CSV，检查文件的行数、Token 总量再确认。单文件最多 10 MB，使用 UTF-8 编码。可用逗号、分号或制表符分隔。预览显示文件内总量，重叠文件去重后新增量可能更少。只保存日期、模型与用量，忽略邮箱、金额和其他无关列。

```csv
date,model,input_tokens,output_tokens,cache_read,cache_write
2026-12-17T10:00:00+08:00,kimi-k2.5,120,15,30,0
```

- 标准模板中 input_tokens 不含缓存，后两列可省略。上例合计 165 Token。支持中文列名 日期、模型、输入、输出、缓存读取、缓存写入。
- OpenAI 风格的 prompt_tokens、completion_tokens 和 cached_tokens 中，缓存已计入提示词。同样支持 input_tokens 与 input_cached_tokens 的组合。若有 total_tokens，使用总数核对，拒绝无法对齐的行。Cursor 专用列保留原有归类，通用表格归入 Imported CSV。
- 仅有 YYYY-MM-DD 的行按本地日统计，不推测具体时刻。带时间的记录建议使用含时区的 ISO 时间戳，也支持 10 位秒和 13 位毫秒时间戳。导入文件不生成会话数。
