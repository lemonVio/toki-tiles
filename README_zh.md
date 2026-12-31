# toki-tiles

[English](README.md)

**toki-tiles** 从本机 AI 工具的会话记录生成 Token 热力图、用量统计和 PNG 分享卡。程序只读访问来源文件。CLI 和本地看板不需要厂商密钥，不调用厂商接口。桌面版通过本机回环地址与 Node.js 通信。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/dashboard-dark.png">
  <img src="docs/images/dashboard-light.png" alt="模拟数据下的活动热力图与展开的用量统计" width="1040">
</picture>

截图使用模拟数据。

## 界面与操作

- Windows 优先使用 WebView2 独立窗口，首次使用时按显示缩放以 1040 × 420 打开，受工作区大小限制。之后优先恢复上次的窗口位置和尺寸。支持的 WebView2 版本中，标题栏和内容一起换色。高对比度模式使用系统标题栏。不加载个人浏览器扩展。若组件不可用，会尝试 Chromium 应用窗口，最后使用默认浏览器。
- 悬停在模型系列上预览具体模型，单击筛选，再点取消。点击「单日用量峰值」打开当天详情，点击周柱打开那周的峰值日。「+N」显示其余模型的数量，点击可看当天所有模型的用量。
- 点击 Peak Day、Longest Streak 或 Current Streak 高亮对应日期，再点一次或按 Esc 取消。悬停在 Sessions · Active Days 上查看每月活跃天数。
- 分享卡沿用主界面的来源和模型筛选。Classic、Calendar 和 Orbit 保留所选日期范围。Year 按所选年份或范围内有用量的年份生成自然年年鉴，重新统计整年数据，逐年绘制周一开始的网格，年外留空。主界面日期范围不变。可修改标题，分别隐藏统计数字和厂商信息。
- 在 Text 里选 Signature file 可预览并应用透明 PNG 或 SVG。图片签名和输入的名字都可以用 Ink 调色。Solid 在浅色卡上默认用黑色，在深色卡上默认用白色。Gradient 和 Soft fade 默认跟随主题。点击滑杆两端的圆点选色，向右拖会延长起始色的纯色段，向左拖则更早到达结束色。渐变中点默认设在 65%，前 30% 保持起始色，之后先慢后快，再柔和收尾。方向键每次移动渐变中点一个百分点。包括 Custom 在内，每个主题的浅色和深色模式分别保存签名配色。Soft fade 末端保留约 65% 不透明度。Ink 中的 Reset 只恢复当前主题和明暗模式的默认签名配色，并将渐变中点恢复到 65%，保留签名样式和文件。外观页 Reset 不影响签名设置。纯白单色签名在浅色卡上、纯黑单色签名在深色卡上会自动改用文字颜色。
- 点击 Insights 展开图表上方的五项统计和下方的详细分析。收起后仍显示 Insights 左侧的三项自定义统计。
- 统计项悬停约 200 毫秒预览，移开后关闭。点击 Installed Skills 可按名称或来源搜索本机技能。有往年数据时显示年份菜单。日期选中后可以用方向键移动。左右跨周，上下跨天。
- 界面使用英语。外观菜单支持深浅模式和五个预设主题（Celadon / Glacier / Moss / Violet / Sakura）。Custom 会记住背景色与主色，自动为主界面和分享卡生成柔和渐变。点击色板旁的加号，拖动外环选色相，内方块调整饱和度和明度，也可直接输入 HEX。

Installed Skills 按含有 SKILL.md 的技能目录名去重，统计支持的本机目录、Antigravity 插件、config.toml 中启用的 Codex 插件的本机最新数字版本和用户主目录内已登记的 Antigravity 项目技能。已禁用但仍在目录中的技能也可能计入。桌面版筛选工具与年份最多复用 60 秒内的扫描结果，重新加载页面会重新扫描。

日期详情显示当天用量最高的两个会话，筛选模型系列后按该系列用量排序。标题来自工具的本地索引、数据库或日志摘要。部分工具在没有标题时会显示首条用户消息的节选，最后才使用会话编号。分享卡不包含这些标题。

## 数据含义与限制

模型厂商按模型名推断，用所选时间、工具和模型系列内的 Token 量排名。它与工具、转发渠道、计费主体可能不同。未识别的模型单列并保留在分母中。活跃日均仅计算有用量的日期。今日、本周、本月按本地日历计算，独立于图表年份。工具菜单显示全历史用量。

Codex 按会话合并多份日志，再计算累计增量。只有累计数下降且新总量等于最后一次请求用量时，才认定计数重置。缺少有效日志时尝试用数据库会话总量按每天的轮次数分摊，缺少轮次时归到最后更新时间。这些历史估算在累计用量详情中单列，不参与高峰时段和缓存比例。缓存占输入比例包含记录中的缓存读写，无法据此计算真实命中率。

正常扫描会将 Codex 日志中的实测用量存到数据目录下的 `codex-history.v1.*.json`，默认目录为 `~/.toki-tiles`。按时区和每个来源目录分别保存。旧版多目录合并存档只在原来的目录组合下读取。文件只含会话标识的哈希值、日期、模型和用量，不含标题、正文或路径。删除原日志后，这些统计仍会保留。完整日志优先，日志缩短时保留已记录的日期，日志缺失时先恢复存档，数据库超出存档的部分才计为估算。存档无法恢复小时分布或从未读到的日期。设置环境变量 `TOKI_TILES_CODEX_HISTORY=0` 可关闭读写。退出应用后删除上述存档可清除保留的统计。

工具版本、日志保留期、权限和自定义模型别名都会影响覆盖率。部分读取失败会显示来源提示，空白也可能表示没有可解析的本地记录。Claude 原生记录优先于同一会话的导入副本。用量快照、下载目录和已删除的会话不参与扫描。

默认路径以当前系统用户目录为起点。支持 CODEX_HOME、CLAUDE_CONFIG_DIR、XDG_CONFIG_HOME、XDG_DATA_HOME 和 ANTIGRAVITY_APP_DATA_DIR。偏好和日志缓存默认在 ~/.toki-tiles 下，缓存可能包含会话标题。WebView2 优先使用数据目录下的 webview，初始化失败时尝试项目下的 .toki-webview。分享源码请用 npm pack 或版本控制导出，避免复制本机缓存和浏览器配置。

## 支持统计的本地 AI 工具

| 工具 | 本地数据路径 | 说明 |
| :--- | :--- | :--- |
| Antigravity | `~/.gemini/{antigravity,antigravity-cli,antigravity-ide}/brain` | 实测桌面和 CLI 的 transcript。相同会话 ID 的镜像保留用量最大的一份。 |
| **OpenAI Codex**（Desktop & CLI） | `~/.codex*` | 自动识别多账号目录，合并 sessions 和 archived_sessions，读取版本号最高的 state_N.sqlite 补充历史 |
| **Grok**（Desktop & CLI） | `~/.grok/sessions/*/*/usage.json` | 直接读取每轮精确消耗与 `summary.json` 标题 |
| **DSH**（DeepSeek Harness 桌面端 & CLI） | `~/.dsh/sessions/*/*/session*.jsonl.zstd` | Node 24 内置 `zlib` 解压多帧 Zstd 日志；同一目录存在多版本文件时仅取最高版本 |
| Claude Code | `~/.claude/projects` + Desktop `.claude/projects` | 本地记录按会话与请求合并。独立桌面沙箱只做了样本测试。 |
| **MiMoCode / OpenCode** | `~/.local/share/{mimocode,opencode}/*.db` | Node 24 内置 `node:sqlite` 只读解析，自动剔除已归类回 Claude Code 的会话 |
| **Gemini CLI** | `~/.gemini/tmp/*/chats/session-*.json[l]` | 读取携带用量的 Gemini 响应，跳过只有会话头的文件 |
| Kimi CLI（默认关闭） | `~/.kimi-code/sessions/*/*/agents/*/wire.jsonl`, `~/.kimi/sessions/*/*/wire.jsonl` | 实验性。新版读取 usage.record，排除客户端估算。旧版读取 StatusUpdate。已用模拟样本验证。 |
| **ZCode**（默认关闭） | `~/.zcode/cli/db/db.sqlite` | 只读 model_usage，按请求 ID 去重，不累加轮次汇总 |
| **Qwen Code** | `~/.qwen/projects/*/chats/` | 按消息统计，使用 ~/.qwen/usage_record.jsonl 中的运行汇总补差额 |
| VS Code Chat | `Code/User/workspaceStorage/*/chatSessions/*.{json,jsonl}` | 按请求时间统计。优先读取 usage，缺失时用 metadata。中间调用可能缺失，未保存用量的回复跳过。 |
| **Copilot CLI** | `~/.copilot/session-state/*/events.jsonl` | 实验性，按会话结束日统计 modelMetrics |
| CSV / TSV | `imports/csv/*.csv`, `imports/cursor/*.csv` | Data sources → Import CSV。预览后保存，保留旧版 Cursor 导入文件。 |
| **Pi** | `~/.pi/agent/sessions/*/*.jsonl` | 实验性，读取助手消息中的用量 |
| OpenClaw（默认关闭） | `~/.openclaw/agents/*/agent/openclaw-agent.sqlite` | 实验性。读取 transcript_events 中的 JSON 和 Zstandard 压缩消息。仅在该 agent 没有数据库时读取 sessions/*.jsonl。 |

从 **All Tools → Data sources** 查看所有日期的覆盖区间、读取异常和日期分配方式。**Recorded days only** 可临时排除按轮次数、最后更新日或会话结束日分配的记录。详见[兼容性与验证说明](docs/coverage.md)。

工具表示从哪个应用读取，模型系列按日志中实际记录的模型名分类。例如在 OpenCode 中调用 Kimi，可以按 OpenCode 或 Kimi 筛选，总量只计算一次。未识别的别名和缺失的模型标识会归入 Other。具体规则见[模型列表](src/core/families.mjs)。窗口可见且没有正在操作的菜单或气泡时，约每分钟根据文件信息和缓存刷新一次。

## 快速使用

环境要求：**Node.js >= 24.0.0**（原生内置 `node:sqlite` 与 Zstd 解压，零运行时依赖）。

在源码目录运行以下命令。只使用命令行统计时可以跳过安装和构建。

```bash
npm ci
npm run build
node bin/toki-tiles.mjs ui
```

Windows 用户可先运行 `npm run build:windows` 构建独立窗口，需要 .NET SDK、.NET Framework 4.8 和 WebView2 Runtime。用 `ui --browser` 在浏览器中查看。按 Ctrl+C 停止本地服务。

如果拿到已构建的 `.tgz` 发布包，可以在空目录运行 `npm install --offline --ignore-scripts ./toki-tiles-0.1.0.tgz`，然后运行 `npx --offline toki-tiles ui`。

### 终端统计

```bash
# 直接在终端输出 52 周彩色热力图与汇总
node bin/toki-tiles.mjs

# 仅在终端输出精简汇总
node bin/toki-tiles.mjs --summary

# 输出完整 JSON 统计数据
node bin/toki-tiles.mjs --json
```

### 常用参数

- `ui`（别名 `open` / `web` / `gui`）：启动本地 `127.0.0.1` 服务并弹出独立图形窗口
- `mcp`：以 stdio MCP App 服务器模式运行（兼容 Antigravity 2.0 插件）
- `--summary`：终端仅打印文字汇总，不绘制热力图网格
- `--json`：输出 JSON 数据后退出
- `--port=<N>`：指定 `127.0.0.1` 监听端口
- `--browser`：强制用普通浏览器标签页打开，跳过独立窗口
- `--no-open`：仅打印本地地址，不自动弹出窗口
- `--source=<id>`：筛选来源工具（`all`、`antigravity`、`codex`、`grok`、`dsh`、`claude-code`、`mimocode`、`opencode`、`kimi`、`gemini-cli`、`zcode`、`qwen`、`copilot`、`vscode`、`csv`、`cursor`、`pi`、`openclaw`）
- `--range=<rolling52w|YYYY>` / `--year=<YYYY>`：选择近 52 周或指定年份
- `--no-cache`：不写入增量缓存文件

## 作为 Antigravity 2.0 原生插件运行（可选）

可将本仓库软链或复制到 `~/.gemini/config/plugins/toki-tiles`，在 Antigravity 内调用 `open_tiles` 工具直接嵌入查看。

## 开发与测试

```bash
npm ci             # 安装开发打包依赖 (esbuild, @modelcontextprotocol/ext-apps)
npm run build      # 将 ui/src/* 打包为单文件 dist/app.html
npm run build:icon # 重新生成多尺寸 assets/icon.ico
npm run build:windows # Windows 上用 .NET SDK 和 NuGet 生成 dist/windows
npm test           # 运行单元测试与引擎测试 (test/unit.test.mjs, test/engine.test.mjs)
npm run test:package # 打包并离线安装，验证命令行和空数据看板
```

欢迎通过 PR 新增更多本地 AI 工具适配器，详见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 开源协议

项目源码采用 [MIT](LICENSE) 协议。前端构建会生成 `dist/THIRD_PARTY_NOTICES.txt`。分发构建产物时请保留该文件，以及 Windows 独立窗口随附的 WebView2 许可和通知。
