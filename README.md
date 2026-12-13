# xgg · 米家云端直控 × 中枢自动化

> 使用 Codex、Claude 或其他 Agent 工具直接操作米家设备，自主登录中枢，并调用本项目已审计、建模的网关能力编写和验证自动化。

## 核心优势

- **云端与中枢双向联调**：米家扫码授权后直接读写设备，自主取得中枢登录码；从云端设备状态和中枢规则日志两个方向核对效果，设备恢复使用明确的直读来源。
- **为 Agent 原生设计**：默认输出稳定、可解析的 JSON，错误信息提供可执行的下一步提示；npm 包同时携带自包含 Skill，让 Codex、Claude 等 Agent 能直接理解并操作规则图。
- **覆盖高级规则图能力**：建模 25 类可执行节点及 `nop`，支持事件与数据 pin、全局/局部变量、表达式、时间条件、状态保持、循环、计数和设备动作，不局限于普通米家自动化模板。
- **以实时设备能力为准**：读取目标网关当前设备清单与 MIoT spec，投影中文语义、访问权限、值域和动作参数；创建前先验证，避免凭设备名或历史示例猜属性。
- **写入安全优先**：提供写前快照、变更租约、严格 schema 与拓扑校验、`lint --strict` 和默认禁用创建流程，降低误启用、并发覆盖及不可逆配置损坏的风险。
- **结果可回查、可解释**：规则 readback、结构化日志和累积 trace 能把节点、边、设备属性和值标签转译成人与 Agent 都能理解的语义，同时明确扫描边界与证据完整度。
- **保真迁移与运维**：支持规则 export/import/clone、未知节点同 ID 保留、官方格式本地备份及受保护的云备份流程；通过 WebSocket 承载的加密二进制协议直连用户自有网关，无需第三方中转服务。

`xgg` 把米家云端设备控制与小米中枢网关极客版的自动化编程放进同一个命令行工具。云端负责设备发现、属性读写和动作；中枢负责规则图、变量、备份、习惯学习和运行日志。人类可以在终端操作，Agent 可以按步骤创建、触发、观察和恢复。

本仓库包含两个包（命令名为 `xgg`）：

- `@eyaeya/xgg-core`：协议、会话、schema、资源和用例层。
- `@eyaeya/xgg-cli`：命令行入口，安装后提供 `xgg` 命令，并携带 Agent skill 文档。

GitHub 仓库：[eyaeya/xiaomi-central-hub-gateway-cli](https://github.com/eyaeya/xiaomi-central-hub-gateway-cli)。npm 包：[`@eyaeya/xgg-cli`](https://www.npmjs.com/package/@eyaeya/xgg-cli)、[`@eyaeya/xgg-core`](https://www.npmjs.com/package/@eyaeya/xgg-core)。

## v3.5.1 米家 App 自动化写入确认

改名和删除分别绑定用户确认的操作。改名检查触发与动作是否完整，编辑会核对已移除的节假日限制。房间归属冲突时暂停相关品类写入。仅 JSON 键序变化时计划 ID 保持稳定。

在同一家庭按精确规则 ID 预览、确认并编辑、改名或删除 App 自动化。跨侧诊断按设备区分触发、条件、查询和动作，能显示经由手动场景或 App 设备组的关联。房间归属支持米家续页。

Agent 从 [App 自动化操作指南](https://github.com/eyaeya/xiaomi-central-hub-gateway-cli/blob/v3.5.1/skills/xgg-rule-authoring/references/app-automation.md) 查看流程与 JSON。未指定侧且极客版可以实现完整需求时，优先使用极客版。完整 Skill 已随 npm 包分发。

## v3.3.2：用米极桥把 App 生态设备接入极客版

先对照 App 与极客版的设备清单，再检查差异设备的 App 卡片。对部分只能在 App 编排的第三方米家设备，可用[米极桥](skills/xgg-rule-authoring/references/miji-bridge.md)把 App 触发接入极客版，或由极客版触发该设备的 App 动作。

## v3.3.1：Agent 操作指南

Skill 入口现在直达[米极桥双向配置、App 与极客版虚拟事件联动](skills/xgg-rule-authoring/references/miji-bridge.md)。同时补充 App 自动化的选卡、JSON、预览和写入示例，以及纯局域网发现中枢和后续登录的步骤。

## v3.3.0：米家 App 自动化、独立画像与极客版联动

- 查询 App 自动化、手动场景详情、执行日志和设备卡片。通过审核预览创建默认停用的规则，写入时重新校验引用和卡片。
- 支持 App 历史独立画像、跨 App 与极客版的目标推荐和排障，以及基于字符串虚拟事件的双向联动规划。
- 新增极客版每日属性模板、米家设备改名和无云端授权的直连局域网发现。命令与验收流程随 `xgg-rule-authoring` Skill 一起安装。

## v3.2.3：修复米家扫码与规则列表

`xgg cloud login --wait` 先发起长轮询再输出二维码，修复扫码确认页的 `70036`。未登录的小米账号浏览器会进入网页登录页。规则列表现在可以读取带 `ax`、`ay` 的画布设置，导出、写前快照和写回时也会保留扩展字段。CLI、Core 与完整 Skill 同步为 3.2.3。

## v3.2.2：精确识别 Skill 安装目录

修复额外目录发现的误报：无关应用配置目录不可访问时，不再推断其中存在更新失败的 Skill。常见 Agent 路径、显式自定义路径和已确认的 Skill 目录仍保留权限错误报告。CLI、Core 与完整 Skill 同步为 3.2.2，保留下面的自动更新能力。

## v3.2.1：Agent Skill 随 CLI 自动更新

已安装的 Agent Skill 现在随 CLI 一起更新，完整复制包内 `SKILL.md` 与 references，无需 GitHub。自动升级交接在当前查询前完成同步；即使版本检查尚在冷却期或网络离线，符合条件的前台查询也会从包内修复旧 Skill。`xgg update` 在 CLI 已是最新时同样修复，`--check` 保持只读。

共享软链接保持不变；定制副本先完整备份再安装新版，提示备份路径且不自动合并定制。未知来源、无发布标记、较新版本或不安全目录保留并报告。同步失败不会中断原查询，但会明确提示，不能视为全部更新完成。收到更新提示后，Agent 应重新读取新版 `SKILL.md` 与任务所需 references；已读入对话的旧文本不会自动替换。

## v3.2.0：灯光动态公式

`xgg light formula` 内置色温与亮度两种计算，输出极客版表达式和指定日期的全天预览。它参考 [MIoT Geek 网页工具](https://lzj.ac.cn/tools/iot/miot-geek) 独立实现数学模型，并修复正午除零、极区非有限值和图表取整不一致。计算完全离线，不需米家或网关授权，不写设备/规则，也不触发自动更新。

从 v3.2.0 起，安装匹配版本的 CLI 与 Skill 后即可运行：

```bash
xgg light formula temperature \
  --latitude 23.129 --min 3200 --max 5400 --date 2026-10-15 --pretty
xgg light formula brightness \
  --latitude 23.129 --min 10 --max 100 --expression-only
xgg light formula brightness \
  --latitude 23.129 --min 10 --max 80 --speed 0.5 --offset-minutes 30
```

亮度使用一个 `brightness` 模式：默认 `--speed 1`，0.5 更缓、2 更陡，允许 0.1–20；速度是斜率倍率，不是刷新间隔或持续时长。时间偏移 `--offset-minutes` 和昼夜反相 `--invert` 也在该模式中按需设置；色温不接受这些控制。

默认 JSON 适合 Agent；`--expression-only` 输出单行公式，`--pretty` 输出人读结果。纬度与上下限必须明确提供，例子不代表某个家庭。亮度单位为百分比、色温为 K，应用前仍要查目标 spec 的单位、可写权限、值域、步进和枚举。模型沿用近似日期与固定正午，不是天文日出日落；亮度时间偏移可能在午夜跳变，极区延伸也不保证恒定输出。Skill 会在动态灯光配置时推荐、询问缺失参数，并沿用已有授权范围接入 number 变量、`varSetNumber --expr` 与周期规则；单独算公式不会启用灯光。完整参数和边界见 [灯光公式指南](skills/xgg-rule-authoring/references/lighting-formulas.md)。

## v3.1.0：命令行升级与前台自动更新

`xgg update --check` 单独检查版本，`xgg update` 检查并升级受支持的 npm 全局安装。合适的前台只读命令通过命令行解析后，CLI 在业务查询前自动检查：成功检查后间隔至少 24 小时，失败后至少 1 小时再试；发现并安装新版本时立即切换，由新 CLI 执行本次查询且仅执行一次，不重启已有网关 daemon。

更新默认先访问 npm 官方源，不可用时回退 npmmirror；可以指定其他可信 HTTPS registry。镜像可能延迟或不可达，结果会标明来源与降级状态，离线不能算“已是最新”。源码、项目局部安装、npx 缓存与 pnpm 链接安装不自动覆盖。完整行为和退出方式见下文[检查与升级](#检查与升级)，本次变更见 [RELEASE_NOTES.md](RELEASE_NOTES.md)。

## 米家 App 自动化与极客版

使用 `xgg automation recommend --home-id <HOME_ID>` 定位可用目标。用 `xgg cloud automation list|view|logs` 查看 App 定义和执行，用 `xgg cloud scene view` 查看引用的手动场景，再用 `xgg automation diagnose` 核对两侧可能控制同一设备的规则。新 App 创建和极客版每日定时模板先预览，确认后保存为关闭规则。

`xgg learn app` 可按家庭和设备范围用 App 历史生成无中枢画像。`xgg automation bridge plan` 根据实时卡片和中枢设备证据规划单向虚拟事件联动。命令、确认、数据范围和联动验收见 [App 自动化参考](skills/xgg-rule-authoring/references/app-automation.md)。

## 云端直控、中枢定位与联调

原生 TypeScript `xgg cloud` 基于 [Do1e/mijia-api](https://github.com/Do1e/mijia-api) 的云端协议整合，**无需 Python 或 uv，也无需先登录网关即可操作云端设备**。

| 新能力 | 对用户和 Agent 的价值 |
| --- | --- |
| 云端直接读写设备 | 查询家庭、房间、设备、属性、动作、场景、耗材和统计，使用小爱音箱；先读 spec 校验能力，再执行命令。 |
| 在对话中展示二维码 | 登录返回本地 PNG、Markdown、过期时间与下一步提示；Agent 展示二维码，用户用米家 App 扫码确认即可。 |
| 自主获取中枢六位码 | 云端授权可用后，Agent 按目标 DID 获取地址和登录码，在内存中登录；候选涵盖独立中枢、路由器、屏幕、音箱与智能存储，具体设备须支持相关接口。 |
| 两个方向验证自动化 | 中枢规则执行后从云端观察设备；云端改变设备后从中枢读取规则日志和变量。 |
| 安全恢复和证据留存 | 可读属性先保存原值，写入后回读，测试后恢复；写入状态未知时不自动重发。 |

v3.0.1 修正中枢候选遗漏，将五类 11 款设备纳入查找指引；沿用 v3.0.0 的未知 IP 地址发现、自动取码与手动回退，以及 v2.2.0 的云端直控和双向联调。习惯学习、规则 trace、保真导入导出、设备替换和写入保护继续保留。完整变更见 [RELEASE_NOTES.md](RELEASE_NOTES.md)。本次覆盖主要云端业务路径，尚未提供上游 MCP 服务和批量物理写入等接口，不宣称与 mijia-api 全功能等价。

### 不知道中枢 IP，也可以从米家清单开始

先扫码或复用云端授权，再列出目标家庭的设备。候选需要覆盖以下五类、11 款产品，不能在调用地址发现与取码流程前，仅凭类别或设备昵称排除音箱、屏幕或智能存储。候选不唯一时先向用户确认目标，不能自动选清单第一台。

| 候选类别 | 本次纳入的型号 |
| --- | --- |
| 独立中枢 | 小米中枢网关。 |
| 路由器 | BE10000 Pro、BE7200 Pro、BE6500 Pro、BE3600 Pro 套装主路由、BE3600 Pro 网线版主路由。 |
| 屏幕 | Xiaomi 智能家庭屏 11、小米智能中控屏 Max。 |
| 音箱 | Xiaomi Sound 2 Max、Xiaomi Sound 2 Pro。 |
| 智能存储 | 小米智能存储：中枢能力与协议网关不同，该候选仅有中枢、无网关能力。 |

这是候选覆盖清单，不是 11 款全部通过实机认证的兼容表。逐款官方依据、待核实项与识别流程见 [中枢定位指南](skills/xgg-rule-authoring/references/gateway-discovery.md)。蓝牙/Mesh 网关、中枢能力、极客版及两个云端 RPC 是不同层次；有中枢不保证目标固件支持极客接口，没有无线网关也不能作为排除中枢的理由。现有流程按明确 DID 调用地址发现与取码，不设置产品类别白名单；完整型号和当前角色仍需核对。

```bash
xgg cloud home list
xgg cloud device list --home-id <HOME_ID>
# 确定目标 DID 后，不提供 --base-url，由云端发现地址并取码。
xgg cloud gateway login --did <GATEWAY_DID>
# 按返回的 nextCommand.argv 检查状态，或显式使用返回的 baseUrl。
xgg status --base-url <RETURNED_BASE_URL>
```

云端发现要求本次调用既不传 `--base-url`，也没有遗留的 `XGG_BASE_URL` 覆盖目标；已知且确认有效的地址仍可显式传入。登录成功不代表获得远程网络通路，本机仍须能访问返回的局域网地址。使用自定义 session 文件时，状态及后续操作必须继续携带同一 `--session-file`。

纯网络故障先检查地址、端口、是否同网及路由，不立即索取或更换登录码。无法确定目标时先确认候选设备。只有云端地址发现/取码不支持，或确实缺少地址、认证信息时，才说明具体缺口，引导用户打开米家 App 对应设备的中枢/极客版页面，并只补充所缺信息；需要手动认证时使用当前地址与新的六位码：

```bash
xgg login --base-url <USER_PROVIDED_URL> --code <FRESH_CODE>
xgg status --base-url <USER_PROVIDED_URL>
```

完整候选识别、无已知地址登录与回退流程见 [中枢定位指南](skills/xgg-rule-authoring/references/gateway-discovery.md)。

### Agent 友好的扫码流程

```bash
xgg cloud login --wait
# 已有授权时直接返回 authenticated=true。
# 收到 waiting 后，保持本命令运行，展示 qrMarkdown 并用米家 App 扫码确认。
# 授权完成后另行运行：xgg cloud status
```

`--wait` 逐行输出 JSON。只支持在命令结束后读取结果时，用 `xgg cloud login` 取得二维码，先异步启动返回的 `nextCommand.argv`，再展示二维码并扫码。等待结束仍为 `pending` 时立即续接同一码；过期后重新生成。二维码和登录链接属于临时授权材料，应保留在当前授权会话。

默认复用与上游兼容的 `~/.config/mijia-api/auth.json`，也支持 `--auth-file` / `XGG_CLOUD_AUTH_FILE`。一次扫码后，已有授权可以复用、刷新；撤销、过期或账号验证仍可能要求重新扫码。云端授权与网关会话彼此独立，`cloud status` 和 `status` 分别检查；`cloud logout` 删除共用授权文件后，上游工具也需要重新授权。

### 云端直控，不再为了读属性先创建规则

```bash
xgg cloud device list
xgg cloud device spec --did <DID>
xgg cloud device get --did <DID> --property light.on --source device
xgg cloud device get --did <DID> --properties light.on,light.brightness --source device
xgg cloud device set --did <DID> --property light.on --value true \
  --snapshots-dir ./snapshots/
xgg cloud device get --did <DID> --property light.on --source device
```

用 `--did` 精确选择设备，或使用唯一 `--name`，并可用 `--home-id` 限定家庭。不带属性选择参数的 `device get` 会读取全部可读属性，`--properties` 接受逗号分隔列表；`cloud spec --type <URN>` 可免登录读取公共规范。属性名称、枚举、取值范围和动作参数来自 MIoT spec；`--value` 是 JSON，`--inputs` 是 JSON 数组。真实设备、固件和账号权限决定哪些功能可用。`speaker run` 默认静默，`--no-quiet` 才允许语音回复；`speaker play` 用于明确的文本播报。

### 查询来源决定了能证明什么

设备恢复后，云端缓存仍可能短暂返回恢复前的值。本次实测发现了这种差异，因此读取接口显式提供 `--source auto|device|cache`：

| 来源 | 用途与边界 |
| --- | --- |
| `auto` | `device get` 的默认策略，保留兼容行为；返回值可能来自缓存，不能用于确认设备刚刚恢复。 |
| `device` | 请求设备 RPC 读取，不静默降级到缓存；验证操作效果、保存恢复原值及恢复验收时使用。 |
| `cache` | 明确读取云端缓存，适合查看最后上报值；即使带 `updateTime` 也不是即时状态确认。 |

`watch` 默认选择 `device`，写操作前的原值读取固定使用 `device`。输出包含 `sourcePolicy` 供 Agent 核对；设备报告值仍不能替代现场物理观察。测试恢复必须显式回读，例如：

```bash
xgg cloud device get --did <DID> --property light.on --source device
```

### 云端与中枢，双向核对结果

```bash
xgg cloud gateway login --did <GATEWAY_OR_ROUTER_DID>
# 从成功结果取回 baseUrl；也可按 nextCommand.argv 执行生成的 status 命令。
xgg rule view <RULE_ID> --base-url <RETURNED_BASE_URL>
xgg cloud device watch --did <DEVICE_DID> --property <PROPERTY> --source device
# 在另一个终端执行测试，然后按测试开始时间查询日志。
xgg rule logs <RULE_ID> --since <ISO_TIMESTAMP> --json --base-url <RETURNED_BASE_URL>
```

登录成功返回 `baseUrl`、可直接按参数数组执行的 `nextCommand.argv` 和 `nextAction`。它不会为后续命令隐式选择默认网关：本地 `status`、`rule`、`device`、`variable`、`learn` 等仍须传返回的 `--base-url`，或在当前会话明确设置 `XGG_BASE_URL`。使用自定义 session 文件时也要继续传同一 `--session-file`，或设置 `XGG_SESSION_FILE`；返回的下一步命令会保留其绝对路径。Agent 应保留生成的参数，只按实际安装方式调整命令入口。

- **中枢 → 云端：** 编辑规则后先 `rule validate --spec-aware` 和 `rule lint --strict`，用户授权后再启用已审查的测试入口；用云端 `get --source device` 回读或 `watch` 观察目标设备，结合网关日志判断动作是否经过预期分支。
- **云端 → 中枢：** 记录设备原值和测试开始时间，经云端施加状态，再读网关日志和变量确认触发过程。完成后先停测试入口，再恢复原值并以 `--source device` 回读，保留观察规则供核对。

`watch` 默认每 3 秒采样、60 秒截止，是属性轮询，不是云端事件推送；短暂变化可能落在采样间隔内。可以用 `--duration-ms` / `--max-events` 限定测试，`--follow` 显式持续观察。`cloud gateway login` 优先复用已有 daemon，必要时才取码，验证码不会进入输出或快照。设备必须支持相关云端 RPC；电脑仍须能访问中枢局域网地址，独立 hub 离线也不能用来推断路由器内的中枢状态。自动取码不支持时保留手动登录。

Agent 写操作使用 `XGG_AGENT_MODE=1` 和私有 `XGG_SNAPSHOTS_DIR`。可读属性原值未确认时不发送写入；动作、场景、语音指令及只写属性的记录仅供审计，不能当作可撤销备份。API ACK、`accepted`、网关日志与设备回读分别是不同证据，不能直接等同于肉眼看到设备动作。接口与验证边界见 [cloud API](docs/api/cloud.md)、[自动取码](docs/api/cloud-gateway.md)，许可见 [第三方通知](THIRD_PARTY_NOTICES.md)。

### 实机验收与边界

v3.0.0 轮次的中枢定位验证清除了地址、会话和登录码的环境覆盖，使用新 session，仅传目标 DID、云端授权文件和 session 文件。CLI 从云端发现地址后自主取码，返回 `reused:false`，随后同目标 `status.live=true`。该证据来自一台路由器集成中枢，不能外推为全部候选型号兼容。

v3.0.1 补齐候选目录和指引，沿用同一条不限制类别的双 RPC 路径；未将下述单台中枢证据扩展为 11 款全量实测。下面保留 v2.2.0 云端集成轮次的设备与联调验收记录：

受测家庭共 37 台设备，30 台在线、7 台离线。该轮筛选 17 台可逆写入候选：1 台因设备直读保护未通过而没有写入；实际写入 16 台，最终 16 台均通过原值恢复回读。其中 **14 台的测试变化已回读确认**；另 2 台（摄像头亮度、窗帘唤醒设置）只有写入 ACK，测试变化未得到确认，不能计作动作成功。

此前 v2.2.0 构建验证了两个方向：中枢输出驱动灯变化，云端 `watch` 记录 `false → true → false`；云端改变灯后，中枢观察变量变为 `1`，恢复后变为 `0`。两条测试规则均已停用并保留。这些是设备报告与规则链证据，未宣称肉眼观察了每台设备。

v2.2.0 轮次已验证已有云端授权复用，以及**独立新授权扫码确认 → 云端设备查询 → 新独立 session 自动取码登录中枢 → 规则列表读取**的完整链路，全程无需用户手抄六位码。扫码时改用唯一图片路径后成功；这一对比支持旧图缓存解释，未取得界面缓存内部证据。未操作全部场景、音箱指令或不可恢复动作。详见 [云端审查与实测记录](docs/superpowers/reviews/2026-10-13-cloud-review-results.md)。

## 实机效果

下面是一次完整的真机演示：把一句中文需求交给 Agent（这里用 CodeX），它自己调用 `xgg` 查设备、连规则图、校验并写入网关，最终在中枢网关里生成可运行的自动化。三张图依「需求 → Agent 处理 → 网关成品」顺序排列，均为缩略图，**点击可在 GitHub 文件查看页中打开完整原图**。

**① 用户给 Agent 的需求 Prompt**

<a href="卧室自动化CodeX%20需求.png"><img src="卧室自动化CodeX%20需求.png" alt="卧室自动化需求 Prompt（点击查看完整原图）" width="720" loading="lazy"></a>

一句话自然语言需求，描述想要的卧室自动化效果，直接交给 CodeX。

<table>
  <tr>
    <td align="center"><b>② CodeX 的完整处理回显</b></td>
    <td align="center"><b>③ 网关里实际创建出的自动化</b></td>
  </tr>
  <tr>
    <td align="center"><a href="卧室自动化CodeX%20回复.png"><img src="卧室自动化CodeX%20回复.png" alt="CodeX 处理过程回显（点击查看完整原图）" height="380" loading="lazy"></a></td>
    <td align="center"><a href="卧室自动化实例.png"><img src="卧室自动化实例.png" alt="中枢网关里实际创建的自动化（点击查看完整原图）" height="380" loading="lazy"></a></td>
  </tr>
  <tr>
    <td align="center">CodeX 调用 <code>xgg</code> 查设备、组装规则图、表达式校验、推送保存并读日志验证的全过程。</td>
    <td align="center">中枢网关 App 里被 Agent 实际创建出来的规则图。</td>
  </tr>
</table>

## 免责声明

本项目是**非官方**工具，与小米（Xiaomi）**无任何隶属关系，未获其授权或背书**。「小米」「米家」「中枢网关极客版」「Xiaomi」等名称为其各自所有者的商标，本项目仅作描述性使用，不使用任何官方 logo。`xgg` 通过 WebSocket 承载的加密二进制协议与**用户自有**的网关设备通信，也通过经用户授权的米家云端 API 操作账号下设备，仅供个人合法使用，风险自负。

> Unofficial project, not affiliated with or endorsed by Xiaomi. All trademarks belong to their respective owners.

## 使用场景

`xgg` 把网关的设备读取、规则图编辑、变量管理和运行日志都暴露成稳定、可解析的命令，因此特别适合交给 LLM Agent 按步骤操作。它让 Codex、Claude 等 Agent 不只是「帮你敲命令」，而是从需求出发，自己查设备、连规则图、校验、启用、读日志验证。下面四类用法覆盖先观察再设计、从无到有、从坏到好、从有到更好的完整生命周期；不同能力的验证边界见后文「验证证据分级」。

### 新家庭先学习习惯，再设计第一条自动化（推荐）

当项目目录里还没有有效的家庭画像时，正在执行本 README 的 Agent 应先向用户提供一次**可选**的习惯学习流程；用户不接受时继续正常设计，不得把观察作为使用 CLI 的强制前置条件。完整契约见 [`references/habit-learning.md`](skills/xgg-rule-authoring/references/habit-learning.md)。

用户同意后，Agent 先确认观察时长（建议从 24 小时开始，可延长至一周）、敏感设备排除范围和私有落盘目录，再读取当前设备清单与每台候选设备的 live spec。一次学习 session 默认只创建**一张统一观察图**：不能按来源数量、房间、优先级、A/B 区或 16 路估算预先拆成多张规则；图中禁止设备动作和属性写入，只采用户同意且具备当前 push/notify 条件的信号。

Agent 应先运行只读规划器：

```bash
xgg learn plan --include-context --pretty
```

它会实时读取设备清单和 spec，输出逐设备、逐信号的纳入/排除理由，以及唯一 `graph` 的候选 source。首次结果可用来向用户展示房间 ID 和设备 ID；取得排除选择后，使用 `--exclude-room <room-id...>`、`--exclude-device <did...>` 重新规划。`plan` 始终只读；审阅计划后才进入 `start（disabled）→ start --enable --plan-id <reviewed-plan-id> → capture → status → finish →（如需澄清：clarify → 再次 finish）→ profile` 生命周期。

创建阶段先把图保持 disabled，并显式冻结本次分析参数；输出中的 `planId` 必须由 Agent 审阅并原样带入启用命令，启用前 CLI 会重新读取 inventory/spec 并拒绝已经漂移的计划：

```bash
xgg learn start --study-dir .xgg-private/habit-learning/home \
  --include-context \
  --baseline-quiet-ms 2000 \
  --baseline-hard-cap-ms 60000 \
  --debounce-ms 5000
xgg learn start --study-dir .xgg-private/habit-learning/home \
  --enable --plan-id <reviewed-plan-id>
```

正在执行本 README 的 Agent 不应凭记忆拼接生命周期参数；先读取各子命令 `--help`，并把 `start` 使用的 `--study-dir` 私有目录写进项目 handoff；study ID 以该目录中的 lifecycle state 为准。各命令的稳定职责如下：

- `xgg learn start`：保存计划、覆盖、inventory/spec、分析参数和一张无物理输出的完整规则图，先创建为 disabled；只有用户明确授权、提供审阅过的 `--plan-id`，并通过在线重规划、lint 与 readback 后才能启用。
- `xgg learn capture`：执行一次可恢复的增量抓取；需要覆盖 24 小时至一周时使用其 `--follow` 模式持续写入私有 journal、checkpoint 和 gap，不用 `rule logs --follow` 代替。若确认线上语义图已漂移，它会先持久化 gap，再立即 fail-safe 停用并 readback 该规则，然后转入可恢复的 `finishing`，不能让未知图继续无人值守运行。
- `xgg learn status`：每个新 Agent session 或进程异常后首先运行，报告 durable phase、capture 完整性、规则预期状态和待确认问题；它本身不修改网关。
- `xgg learn finish`：在规则仍启用时先完成并 fsync 最后一批 capture，再停用并 readback；有未解释区域时进入等待澄清状态，不冒充画像已完成。
- `xgg learn clarify`：把用户查阅米家 App 后给出的区域语义或其他修正按生效时间追加，不覆写 journal 或旧修正；随后重新运行 `finish` 完成画像。
- `xgg learn profile`：读取匿名画像并默认核对当前 live graph 与 inventory/spec，返回 `current`、`stale`、`expired`、`invalidated` 或 `insufficient` 等 freshness 判定；`--local-only` 仅供离线检查且不会授权规则复用。只有明确标为可复用于规则设计的画像才能作为后续阈值或时段证据。

用户隔天或换一个 Agent session 回来时，从私有 `handoff.md` 取回准确的 study 目录，然后先执行本地状态检查；需要核对 live graph 时去掉 `--local-only` 并提供当前网关连接参数：

```bash
xgg learn status --study-dir <private-study-dir> --local-only
```

根据 status 的 durable phase 恢复；若前一命令输出了 `next`，优先使用其中的精确命令。需要续采时运行 `xgg learn capture --study-dir <private-study-dir> --follow`；到达观察终点后运行 `xgg learn finish --study-dir <private-study-dir>`。若返回分组区域问题，先向用户逐项询问，再按 `xgg learn clarify --help` 的当前参数契约追加回答、重新运行 `finish`，最后用 `xgg learn profile --study-dir <private-study-dir>` 读取 freshness 和可复用性。不要仅因 24 小时或计划结束时间已到就跳过最终 capture，也不要在 profile 成功落盘前删除观察规则或 raw data。

单图只说明采集源位于同一规则，不等于“全屋完整”。Agent 必须分别报告**设备覆盖、房间覆盖和信号覆盖**的分母、纳入、排除、实际出现、baseline-only、ambiguous 与 missing；离线设备、无 spec/push、用户排除的空间或从未出现的预期来源都要单列，不能用一个总百分比掩盖缺口。

分区人在传感器不能只采整体有人/无人。统一图应保留整体 occupancy、全部区域 occupancy、所有具备 notify 的整体及分区照度、区域进入/离开事件及其可解析参数，并在存在时纳入 `people-num`。`A-1`、`B-2`、`Zone-1` 等原始区域代号先原样保存；`people-num` 只是传感器的瞬时估计，二者都不能被 Agent 擅自解释为实际位置、家庭人数或人员身份。

启用后的 baseline 不能固定取前 5 秒，也不能把首次拉取全部算作 baseline。Agent 要记录 enable 边界和预期 preload 来源，使用有记录的 quiet period 与 hard cap 等待基线，并把未到达或无法区分的来源标成 missing / ambiguous。长期证据的主路径是增量 logs → 私有 `journal.ndjson`；`rule trace` 只用于针对性诊断，不能代替长期 journal。

分析时按 source transaction 把同一次来源触发产生的 source、连线、聚合器和 counter 日志折叠成一次 observation；支持链和 counter 只证明图执行，不额外计作生活行为。状态区间不得跨越日志 gap、规则停用或语义图漂移；gap 后第一条状态只能重新锚定。学习开始时冻结 IANA 时区，后续换 Agent/主机也沿用它；零参数按钮等一次性事件按来源与本地日期保留日桶、首末时间和证据引用，不能只剩一个全周期总次数。已确认的区域语义以带 `asOf` 的 append-only correction 保存；只有 correction 对应观察时段已经生效时，才可在连续证据段内用冻结的抖动容忍参数形成候选拓扑路径。当前 App 标签不能默认回投到过去。

`people-num` 与多房间同时 occupancy 都禁止用于推断家庭人数。每次 session 还要分开保存 `semanticDigest` 与 `layoutDigest`：前者用于判断采集语义是否漂移，后者只审计画布位置、尺寸等展示变化。上述增量日志、checkpoint、gap、digest 和修正均持续写入 `<agent-project>/.xgg-private/habit-learning/<session-id>/`，并证明目录未进入 Git；原始 DID、名称和匿名 `deviceKey` 的对应关系只写入权限为 `0600` 的 `device-map.private.json`，供本地 Agent 向用户提问，不能进入公开画像。用户回来后固定按“核对语义摘要与启用状态 → 最终拉取并落盘 → 停用并 readback → 请用户在米家 App 确认区域代号 → 追加修正 → 生成画像”的顺序收尾；后续 Agent 仍须检查 observed range、coverage、gaps、`expiresAt` 与 freshness，不能把过期、失效或证据不足的画像当成家庭永久事实。

### 用 LLM Agent 设计并创建自动化（主用法）

这是最主要的用法：把一句自然语言需求交给 Agent，剩下的交给它。

> 「天黑回家自动开玄关灯，半夜起夜把灯调到 10% 亮度。」

Agent 会先 `xgg device list --pretty` / `xgg device spec <did> --pretty` 看清你有哪些设备、它们的稳定品类 token、中文品类和具体能力，再按上文「创建自动化的标准流程」`rule new → node add → edge add → layout → validate → lint --strict` 把规则图建好。用户要求运行时才继续 enable，并在真实触发后查 logs；否则 readback 确认 `enable=false`。你只描述想要的效果，不必关心节点、边、表达式这些细节。

### 诊断与修复既有自动化

自动化「不工作」往往不是没创建，而是触发条件、时间段或动作目标写错了一处。与其在网页画布上反复猜，不如让 Agent 读真实运行日志定位：

```bash
xgg rule logs <rule-id> --tail 50
xgg rule trace <rule-id> --node <node-id> --pretty
xgg rule view <rule-id> --pretty
```

`rule view --pretty` 的节点表会以稳定顺序展示有界的 `inputs`、`props` 与输出拓扑摘要：字符串保留 JSON 引号，number/boolean/null 保留原生类型，数组与对象保持明确结构，嵌套的标量数组也会保留前若干实际值；过长内容会用带省略数量的标记说明。表格使用固定列宽并按终端显示宽度换行或截断，中文、组合字符和 emoji 不会按 JavaScript 字符数误切；用于后续命令的 `nodeId` 与精确节点 `type` 始终无损多行显示，不加省略号。它适合人工或 Agent 快速审查，但不是可重放格式；需要完整字段、未知扩展字段或机器处理时，使用不带 `--pretty` 的默认无损 JSON。

Agent 可以把已解析的日志项与规则图 readback、可控触发结果结合起来，区分**已触发但动作没执行**、**条件没满足走了另一分支**等情况。定位之后，Agent 直接修改规则图，重新 `validate`、`lint --strict` 并按需要 `enable`，再结合 readback 与新的可观测结果确认修复——整个排障过程有据可查，而不是反复试错。

> `xgg rule logs` 输出的是从有界网关日志拉取中**成功解析的日志项**，再按 rule id / 时间 / level 过滤并应用 `--tail`。它不暴露未解析行、游标是否回绕或扫描是否完整，还受 `--max-blocks`、网关保留窗口和 tail 上限影响。因此空结果不能单独证明「从未触发」；它适合与规则图 readback 和可控触发证据结合排障，也不必和网页日志面板逐行对应。

`xgg rule trace` 会把当前规则图中的 node/edge watchpoint 与已解析日志组合成按步累积的状态帧，遇到“规则启用”会重置状态。可用 `--node` / `--edge` / `--watch` 聚焦分支或循环，用 `--since` / `--until` / `--start-step` / `--end-step` / `--max-steps` 有界选择，也可用 `--next-from` 找下一个 watchpoint 变化。这里有两层独立边界：`--max-blocks <N>` 控制从网关源 `getLog` 扫描多少个保留日志块（默认 8）；`--max-steps <N>` 只裁剪扫描、投影后返回的最新 N 帧，不能扩大源扫描。若 JSON 的 `completeness.fetch.boundedByMaxBlocks` 为 `true`，或 `completeness.fetch.stopReason` 为 `max-blocks`，可增大 `--max-blocks <N>` 扫描更宽的保留日志；但增大它仍不能越过网关保留窗口，也不能证明执行完整。默认稳定 JSON 会明确返回分页停止原因、未解析行**计数**、扫描/选择边界、节点语义投影丢弃和历史日志相对当前图的拓扑漂移；兼容既有机器消费者，语义漂移 reason code 仍为 `bundle-semantic-drift`。为避免泄露同一全局日志流中其他规则的内容，不返回未解析原文。分页按旧块到新块、块内原序重建，合法重复行不会被全局去重。节点 info 按当前 xgg 已建模节点逐类型转译；`deviceGet` 按唯一 URN 复用公共 MIoT spec 与语义目录缓存，只为 notify 属性投影 value label，优先级为 `multiLanguage → normalization → raw`，bool 标签也来自同一共享 projector。spec / projector 失败和逐目录 fallback 会写入 semantic metadata，未知值继续显示 raw，且元数据只含 URN、不含 DID。`--pretty` 输出紧凑时间线。它始终是客户端派生的当前图投影，不是新网关 RPC、设备实时真值或完整执行证明。

### 盘点现有设备与自动化，一起头脑风暴

用久了，家里有哪些设备、配过哪些自动化，自己往往也记不全。可以让 Agent 先盘点，再在此基础上提想法：

```bash
xgg device list --pretty
xgg rule list --pretty
xgg rule view <rule-id> --pretty
```

`device list/get/spec --pretty` 都同时显示从 spec URN 得到的稳定 `deviceType` token 和公共 MIoT `device-template` 的 `zh_cn` 品类；目录失败只回退 token，不会误用 `modelName` 或 spec 产品描述。列表对整份清单只加载一次目录。Agent 据此能更准确地一起头脑风暴：哪些设备还没被用起来、哪些场景值得自动化、现有规则有没有可以合并或补强的地方。聊定有价值的新点子后，直接接上「主用法」的标准流程落地——盘点、构思、实现连成一条线，不用你在设备列表和画布之间来回抄标识。

> 提示：CLI 写入不会自动同步到已打开的网关网页。Agent 完成改动后，请在网页 **F5 刷新**再查看（见「重要限制」）。

## 安装（人类与 AI Agent）

只访问 npm 时，全局包内的 Skill 位于：

```sh
XGG_SKILL_DIR="$(npm root -g)/@eyaeya/xgg-cli/skills/xgg-rule-authoring"
test -r "$XGG_SKILL_DIR/SKILL.md"
```

如果 Agent 当前可以读取本机文件，直接让它从这个 `SKILL.md` 开始，继续读取同目录下的相对引用。本次会话即可按 Skill 工作。需要跨会话自动发现时，按 Agent 的本地 Skill 安装方式注册整个 `xgg-rule-authoring` 目录，并核对当前 Agent 实际发现的路径。项目内安装用该项目的 `npm root`。

米家 App 自动化读包内的 `references/app-automation.md` 和 `references/app-rule-schema.md`。极客版规则读图模型和节点目录。两侧先核对用户选定的家庭与目标。


> **给正在执行本 README 的 Agent：** 安装 xgg 必须同时完成 CLI 与 Skill。不要在 `npm install` 成功后停止，也不要在 Skill 尚未进入 Agent 的全局发现目录时宣称安装完成。无论命令由人类还是 Agent 执行，都使用下面同一套推荐流程。

xgg 的完整安装包含两部分：

- `@eyaeya/xgg-cli` 提供 `xgg` 命令，并自动安装匹配版本的 `@eyaeya/xgg-core`。
- `xgg-rule-authoring` Skill 告诉 Agent 如何扫码登录、直接操作米家设备，以及安全地设计、校验、写入和验收中枢网关规则。

npm 包虽然携带 Skill 的完整离线副本，但 **`npm install` 不会把它注册到 Agent 的 Skill 调用目录**。因此，即使当前由人类安装，也应默认完成 Skill 安装，方便随后交给 Agent 使用。

要求：

- Node.js 20.11 或更高版本。
- `npm`，以及可访问的 npm registry；使用 `npx` 从已安装的 npm 包注册 Skill。无法使用 skills CLI 时可按后面的手动回退复制随包 Skill。
- 安装完成后优先用米家 App 扫码授权，随后由 Agent 按目标 DID 自主取码登录中枢。网关功能仍要求本机可以访问其局域网地址；自动取码不可用时才需要用户手动提供六位码，Agent 不应提前索取。

### 推荐：完整安装 CLI 与 Skill

先声明本次要验证的使用者。Agent 必须把 `AGENT_NAME` 替换成 `skills list --json` 使用的自身规范化名称（例如 `Codex`、`Claude Code`）；人类已确定后续 Agent 时也应填写其具体名称，尚未确定时才使用注释中的 `*`。`*` 只证明 Skill 已注册给当前 `skills` CLI 识别到的至少一个 Agent；确定实际调用者后，仍须改成其具体名称重跑验证。该变量只用于本机验收，不会发送给网关：

```bash
set -euo pipefail

# Agent 执行：必须替换占位符。
export XGG_AGENT_NAME="AGENT_NAME"
# 人类尚未确定后续 Agent、只做全局预装时，改用：
# export XGG_AGENT_NAME="*"

npm install -g @eyaeya/xgg-cli@latest

XGG_VERSION="$(xgg --version)"
printf 'xgg=%s\n' "$XGG_VERSION"
npx --yes skills add \
  "$(npm root -g)/@eyaeya/xgg-cli" \
  --skill xgg-rule-authoring --global --all --yes

xgg --help >/dev/null
npx --yes skills list --global --json | node -e '
let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { raw += chunk; });
process.stdin.on("end", () => {
  const expectedAgent = process.env.XGG_AGENT_NAME;
  const skills = JSON.parse(raw);
  const skill = skills.find((item) => item.name === "xgg-rule-authoring");
  const invalidTarget = !expectedAgent || expectedAgent === "AGENT_NAME";
  const missingForTarget =
    !skill ||
    !Array.isArray(skill.agents) ||
    skill.agents.length === 0 ||
    (expectedAgent !== "*" && !skill.agents.includes(expectedAgent));
  if (invalidTarget || missingForTarget) {
    console.error(`xgg-rule-authoring is not verified for ${expectedAgent || "an explicit Agent"}`);
    process.exit(1);
  }
  console.log(
    JSON.stringify({ ok: true, verifiedFor: expectedAgent, name: skill.name, agents: skill.agents }),
  );
});
'
```

`npx --yes` 跳过 npx 自身的安装确认；`--global --all` 会把仓库中的 Skill 非交互地安装给所有受支持的 Agent。Skill 源是同一个已安装的 npm 包，版本随本机 CLI。

Agent 只有在以下条件全部成立后才能报告安装成功：

1. `xgg --version` 输出有效版本，且 `xgg --help` 以 0 退出。
2. 最后一条验证命令输出 `{"ok":true,"verifiedFor":...}`。Skill 缺失、目标仍是占位符、没有关联任何 Agent，或当前 Agent 不在 `agents` 中时，该命令必须非零退出。
3. Agent 模式下 `verifiedFor` 与自身规范化名称一致，且 `agents` 确实包含它；人类使用 `*` 预装时，输出只能作为临时检查，实际 Agent 接手前必须按其具体名称再验一次。失败时应修复安装或明确报告阻塞，不能继续假设 Agent 已加载 Skill。

如果只想安装给特定 Agent，可把 `--all` 换成 `--skill xgg-rule-authoring --agent <agent-id> --yes`；例如 `codex` 或 `claude-code`。默认推荐 `--all`，避免安装者与之后实际调用 xgg 的 Agent 不一致。

### 检查与升级

```bash
xgg update --check                         # 仅检查，不安装
xgg update                                 # 检查并升级当前 npm 全局安装
xgg update --registry https://registry.npmmirror.com
```

`update` 不需要米家授权或网关登录，默认输出 JSON。官方源 `https://registry.npmjs.org` 失败时会尝试 `https://registry.npmmirror.com`；元数据和暂存安装都使用选定的来源，安装固定到已检查的版本，不因镜像落后而降级。`--registry <https-url>` 或 `XGG_UPDATE_REGISTRY` 可指定可信 registry，命令行选项优先。这是网络回退机制，不保证所有大陆网络均可用，也不保证镜像与官方源实时同步；从镜像得到的“无更新”只代表该来源当前可见的版本。

```bash
# 当前 shell 的更新检查使用指定来源；不改 npm 的全局 registry 配置。
export XGG_UPDATE_REGISTRY=https://registry.npmmirror.com

# 仅当用户明确要求时关闭自动升级和 Skill 自动修复。日常查询保留默认设置。
export XGG_AUTO_UPDATE=0
```

自动更新在有限前台只读命令通过命令行解析后、业务查询执行前进行，成功检查后 24 小时内不重复，失败后 1 小时内不重复。它不会在登录/扫码、退出登录、写操作、原始 `api`、持续观察、`--help`、`--version`、CI 或 daemon 内触发，也不会常驻后台轮询。发现并安装新版本后立即切换，由新 CLI 接手同一组参数；旧 CLI 不执行该业务动作，新 CLI 也不再次触发自动更新，因此本次查询只执行一次。状态提示只写 stderr，业务 stdout 与退出码来自实际执行查询的 CLI；离线等更新失败时继续由当前 CLI 执行原查询。

升级只支持已确认的 npm 全局安装，先暂存并验证完整的新安装，再替换当前 CLI；失败时保留或恢复原版本。源码 checkout、项目局部依赖、npx 缓存、pnpm 链接及无法确认的安装方式会跳过自动升级，显式更新提供手动处理指引。权限不足时不会使用 `sudo`，也不会偷偷改装到另一 npm prefix。已运行的网关 daemon 保持原会话，Agent 代码随下一次正常登录启动更新；不要为了升级主动 logout/relogin。

v3.2.1 起，已有发布标记的 Agent Skill 副本从已安装包离线同步，无需另行 `skills add`。更新器只查找已有安装：全局 Agent skills 目录、支持的配置目录与当前项目内识别出的副本；不扫描整块磁盘，也不新增 Agent 注册。自定义位置可设置 `XGG_SKILL_DIRS`，值为完整的 `xgg-rule-authoring` 目录，多个位置以系统路径分隔符分隔（Unix 为 `:`，Windows 为 `;`）。

同步前校验包内完整树，先暂存和备份，再替换并回读。软链接保留，指向同一目录的别名只更新一次；本地定制保存在返回的 `skills.backups` 路径，不合入新版官方内容。未知来源、无标记、较新版本或不安全的目录保持原样，结果列入 `skills.issues`，部分失败后可修复权限或路径再重试。不要把 CLI 已更新解释为所有副本均已同步；也不要在未核对备份前删除它。

符合条件的查询在 registry 冷却期内或离线时也会修复本地 Skill，`XGG_AUTO_UPDATE=0` 和 CI 关闭自动修复。`xgg update --check` 只检查、不修复；显式 `xgg update` 会在已是最新时修复。3.2.0 自动升级到新版会通过新 CLI 交接在同次查询前同步；旧版显式 `xgg update` 没有交接，首次升级后再运行符合条件的查询或新版 `xgg update`。收到更新提示后，Agent 应重新读取提示路径的入口及相关 references，当前对话中已加载的旧文本不会自行更新。

以下命令用于首次注册、未被发现的安装或显式重装；不是自动更新的前置步骤。重装前仍需保留本地定制。无法使用 skills CLI 时见[手动回退](#无法使用-skills-cli-时的手动回退)。

```bash
npx --yes skills add \
  "$(npm root -g)/@eyaeya/xgg-cli" \
  --skill xgg-rule-authoring --global --all --yes
```

只有在 Node.js 程序里直接复用协议、schema 或 usecase 层时，才需要单独安装 Core SDK：

```bash
npm install @eyaeya/xgg-core
```

### 从 GitHub 源码运行

```bash
set -euo pipefail

# Agent 执行：必须替换占位符。
export XGG_AGENT_NAME="AGENT_NAME"
# 人类尚未确定后续 Agent、只做全局预装时，改用：
# export XGG_AGENT_NAME="*"

git clone https://github.com/eyaeya/xiaomi-central-hub-gateway-cli.git xgg
cd xgg
corepack enable pnpm
pnpm install
pnpm build
npx --yes skills add . --global --all
node packages/cli/dist/cli.js --version
node packages/cli/dist/cli.js --help >/dev/null
npx --yes skills list --global --json | node -e '
let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { raw += chunk; });
process.stdin.on("end", () => {
  const expectedAgent = process.env.XGG_AGENT_NAME;
  const skills = JSON.parse(raw);
  const skill = skills.find((item) => item.name === "xgg-rule-authoring");
  const invalidTarget = !expectedAgent || expectedAgent === "AGENT_NAME";
  const missingForTarget =
    !skill ||
    !Array.isArray(skill.agents) ||
    skill.agents.length === 0 ||
    (expectedAgent !== "*" && !skill.agents.includes(expectedAgent));
  if (invalidTarget || missingForTarget) {
    console.error(`xgg-rule-authoring is not verified for ${expectedAgent || "an explicit Agent"}`);
    process.exit(1);
  }
  console.log(
    JSON.stringify({ ok: true, verifiedFor: expectedAgent, name: skill.name, agents: skill.agents }),
  );
});
'
```

源码流程也必须设置 `XGG_AGENT_NAME`，并对本地 Skill 执行同一条失败即终止的验收。尚未发布到 npm 的 PR/main 变更必须使用当前 checkout 的 `node packages/cli/dist/cli.js`，并通过 `skills add .` 安装同一 checkout 的完整 Skill；重新安装全局 npm 包不会提前获得未发布代码。

### 无法使用 skills CLI 时的手动回退

`@eyaeya/xgg-cli` 包内携带完整 Skill。确认当前 Agent 的发现目录后，必须复制整个目录，不能只复制 `SKILL.md`：

```bash
CLI_SKILL="$(npm root -g)/@eyaeya/xgg-cli/skills/xgg-rule-authoring"

# 通用 Agent 目录；Claude Code 可改成：
# AGENT_SKILL_DIR="$HOME/.claude/skills/xgg-rule-authoring"
AGENT_SKILL_DIR="$HOME/.agents/skills/xgg-rule-authoring"

test -f "$CLI_SKILL/SKILL.md"
if [ -e "$AGENT_SKILL_DIR" ]; then
  echo "Refusing to overlay existing Skill directory: $AGENT_SKILL_DIR" >&2
  echo "Use skills CLI to update it, or back it up/remove it only with explicit user approval." >&2
  exit 1
fi

mkdir -p "$AGENT_SKILL_DIR"
cp -R "$CLI_SKILL/." "$AGENT_SKILL_DIR/"
test -f "$AGENT_SKILL_DIR/SKILL.md"
diff -qr "$CLI_SKILL" "$AGENT_SKILL_DIR"
```

上面的手动命令只示范通用 `~/.agents/skills/` 与 Claude Code 的 `~/.claude/skills/`。其他 Agent 必须先确认其官方 Skill 发现目录，再把 `AGENT_SKILL_DIR` 设为那个**精确的 `xgg-rule-authoring` 目录**并递归比较；不要猜路径，也不要把新文件覆盖到已有目录中。

Skill 采用渐进披露：`SKILL.md` 是入口，`references/` 分别给出图执行模型、25+nop 完整参数表、MIoT 设备语义、复杂配方、云端登录与双向联调及实机操作/验收。仓库维护者修改其中任一文件后，运行 `node scripts/sync-xgg-skill.mjs --write` 重算完整树 marker 并刷新 package mirror；校验用 `--check`。同步实际安装副本时必须显式传 `--installed-target <.../xgg-rule-authoring>`。

### Agent 登录与写操作准备

Agent 执行写操作时建议开启专用快照目录：

```bash
export XGG_AGENT_MODE=1
export XGG_SNAPSHOTS_DIR="$PWD/snapshots"
```

`XGG_AGENT_MODE=1` 会拒绝无快照写入，避免 Agent 修改规则图、变量或备份配置后没有可回滚证据。写前 rollback artifact 会完整保存规则节点与边、各 scope 的变量配置和值；所有 backup 写命令还会记录 backup list 与 config，download/load/delete 会额外记录目标引用。任一必需读取失败时 mutation 会 fail closed，不会留下可误认的快照或继续写入。建议把快照目录建在当前项目目录下（上面的 `$PWD/snapshots`），让快照随项目留存、便于回溯。

`xgg dump` 只用于 best-effort 资源索引，不是 rollback artifact；若任一资源读取失败，它会输出 `partial:true`、`ok:false` 并返回非零状态。

云端变更使用独立的私有操作快照，不依赖网关 dump。可读属性的写前原值固定从设备 RPC 读取，读取失败则不写入；动作、场景、语音和只写属性仅记录审计，不能当作可撤销备份。真实快照必须留在私有目录并排除提交。

装好之后，Agent 优先运行 `xgg cloud login --wait`，保持轮询运行并展示二维码，引导用户用**米家 App 扫码确认**。两步模式先异步运行返回的 `nextCommand.argv`，再展示二维码。从设备清单确定实际中枢 DID 后，使用 `xgg cloud gateway login --did <DID>` 自主登录；只有目标不支持该路径或用户选择手动登录时，才索取对应中枢页面的地址与六位码。

## 快速开始

```bash
xgg cloud login --wait
# 若需新授权，在等待命令仍运行时用米家 App 扫码确认。
xgg cloud device list
xgg cloud gateway login --did <GATEWAY_DID>
# 将成功结果中的 baseUrl 原样填入，仅为当前 shell 明确选择目标。
export XGG_BASE_URL="<RETURNED_BASE_URL>"
# 若登录时指定自定义 session-file，同时设置 XGG_SESSION_FILE 为同一绝对路径。
xgg status
xgg device list --pretty
xgg rule list --pretty
xgg variable list --pretty
```

已有云端授权无需重复扫码。登录输出的 `nextCommand.argv` 已带地址及必要的 session 文件，可优先执行它检查状态。网关登录成功后，CLI 启动 per-host daemon 复用会话，空闲窗口按最后一次网关调用延长。退出码 3 要先区分认证域：云端授权失效需重新扫码，网关会话失效优先通过已有云端授权自主取码；只有该路径不可用时才手动 `xgg login --code <CODE> --base-url <URL>`。不要在物理写入结果未知后重新登录并自动重放写入。

## 创建自动化的标准流程

自动化规则在网关中是一张有向图：节点是卡片，边是卡片输出到输入的连线。官方画布包含 25 种可执行卡片，另有 1 种无连接器、无运行时可达性语义的 `nop` 富文本备注节点。推荐流程：

```bash
xgg device list --pretty
xgg device spec <did> --pretty

xgg rule new --name "<自动化名称>"
xgg rule node add --rule-id <rule-id> --type deviceInput \
  --device-did <button-did> --device-event click --id nClick
xgg rule node add --rule-id <rule-id> --type deviceOutput \
  --device-did <target-did> --device-property <property> --value <value> --id nAction
xgg rule node add --rule-id <rule-id> --type nop \
  --text "按钮单击后执行目标动作" --background '#FFD966' --id nNote
xgg rule edge add --rule-id <rule-id> --from nClick:output --to nAction:trigger
xgg rule layout <rule-id> [--keep-sizes]
xgg rule validate --rule-id <rule-id> --spec-aware
xgg rule lint --rule-id <rule-id> --strict
```

要点：

- 先跑 `xgg device spec <did> --pretty`，按输出中的用途选择能力：事件与 notify 属性用于 `deviceInput` / `deviceInputSetVar`，read 属性用于 `deviceGet` / `deviceGetSetVar`，write 属性与 action 用于 `deviceOutput`；typed 创建会在写图前硬检对应的 `notify` / `read` / `write` access，不要凭设备名猜字段。两类 push source 还要求设备 `pushAvailable=true`；只有明确在目标网关做运行时探针时才加 `--allow-no-push`。该 flag 只放行本次 typed node-add 的设备级 push gate，不持久化、不绕过任何 property access，也不证明目标固件会发出事件；随后在线 `validate --spec-aware` 仍会把 no-push 记为 error，strict lint 仍给同一 source 的 no-push warning/exit 1。常规规则不得有 error；每条 advisory warning 都必须逐项审计、解释并明确接受，否则视为阻断。只有用户明确授权的隔离临时探针，才可把目标 source 的 spec-aware no-push error 作为唯一允许的 error，并仍逐项审计所有 warning、要求下游仅安全软件 marker、取证后立即 disable/delete。含 access mismatch 或 no-push source 的 strict export 会在生成重放脚本前拒绝；permissive export 对 no-push source 会明确 warning 并补回 transient `--allow-no-push`，不会把它伪装成持久能力。no-push property 仅在有 read 时可由可靠触发驱动 `deviceGet` / `deviceGetSetVar` 降级；event payload/次数/顺序不能被 query 重建，没有等价可靠 source 时应判定无法可靠实现。
- CLI 与 Core SDK 的 typed `rule node add` 显式 `--id` 只能使用非空 ASCII 字母数字 `[A-Za-z0-9]+`；省略时会生成满足该约束的 ID。旧图中的其他 ID 不会被静默改名，`rule validate` / `rule lint` 会逐节点列出告警及受影响的 edge 引用；`rule export` 会显式加入 `--allow-legacy-id`，旧 JSON export 也会在 render/import 时仅对 modeled typed 节点补齐该 replay intent。含 `:` 的旧 ID 由导出脚本使用 `--from-node-id/--from-pin/--to-node-id/--to-pin` 分离传递，避免 `NID:pin` 歧义。所有兼容 intent 都会拒绝新建、raw 与已兼容 ID；未来/opaque 卡片仍走保留完整 tuple 的 raw `--cfg` 路径。
- `deviceInput` 的 `--device-property` 属性模式和 `--device-event` 事件模式二选一，不能混用。事件参数比较只用 `--event-filter` / `--event-filter-include` / `--event-filter-between`；`--op`、`--threshold`、`--threshold2`、`--property-value`、`--property-include`、`--force-out-of-range` 只属于属性模式，event 模式传入时会在读取 session/spec、快照或写网关前拒绝。
- `deviceOutput --value '$scope.id'` 表示变量引用；字符串字面值若以 `$` 开头，需要把第一个 `$` 写两次，例如 `--value '$$hello'` 实际写入 `$hello`。`rule export` 会自动添加这一层转义。数值 property-write literal 严格解析完整十进制/scientific token：float/double 必须有限，整数必须是精确 safe integer，并服从非空 value-list 与有效 value-range/step。当前 xgg 的 typed variable-ref 契约只支持不含 `value-list` 字段的 string 目标，或不含该字段且带有效 value-range 的 number 目标；boolean 与任何存在 `value-list` 字段的目标（包括空数组 `[]`）都是 literal-only，下发 typed `$var` 会被拒绝。boolean 动态状态应先把 number 0/1 分支，再分别连到 literal `false` / `true` 的两个 `deviceOutput`。
- 在线 `rule validate` 及默认图写路径会按精确 `scope + id` 读取变量清单，并按引用位置核对实际 `number|string` 类型；`--no-var-check` 只为明确 raw probe 保留，会跳过需要在线清单的变量存在性和类型检查，但合法 scope 仍是本地图不变量，也不会关闭其他 schema、spec 或 enable gate。
- 连线完成后跑 `xgg rule layout <rule-id>`：它先按卡片的真实类型、内容、pin 数量和 normal/simplified 状态修复已建模执行卡的宽高，再以 32px 横向连线路径按数据流排布。`nop` 的自由尺寸/位置和 unknown/opaque 卡片尺寸会保留；只有明确要沿用历史宽高时才加 `--keep-sizes`。
- 启用前跑 `xgg rule validate --rule-id <rule-id> --spec-aware` 和 `xgg rule lint --rule-id <rule-id> --strict`。常规业务规则必须让两者 errors=0；每条 warning 都要按路径逐项审计、解释并明确接受，未解释或未接受的 warning 视为阻断。合法可解释的 advisory warning 包括已证明可终止的 self-loop、兼容旧节点 ID，以及同 ID 无损保留的 opaque/future 卡片；它们不能被批量忽略。上述获授权 no-push 临时探针仍要运行并记录两者，只允许目标 source 的 spec-aware no-push error；strict lint 的同源 no-push warning/exit 1 也必须显式接受。`deviceOutput` 必须使用 spec-aware 校验，才能核对当前 property-write 或 `action.in` 契约。只有用户授权运行时才执行 `xgg rule enable <rule-id>`，触发后用 `xgg rule logs` 验收；否则用 `rule view` 确认保持 `enable=false`。
- 对专门构造、完整下游均为纯软件 marker 的 Agent 探针，可用 `onLoad` 配合 `rule disable` + `rule enable` 重放，不需要人类物理按按钮；既有规则可能从 onLoad 驱动物理动作或业务变量，先审查完整下游并取得授权再重放。
- `nop` 只给网页画布添加备注，不参与连线或执行。纯文本用 `--text`；要保留标题、粗体、列表、对齐等格式，用 `--delta '<Quill ops JSON>'`（也接受 `{"ops":[...]}`），`rule export` / `rule import` 会无损往返 Delta、背景色、尺寸和位置，`rule layout` 不会搬动它。
- 严格 lint 与 enable 会按目标 pin 的必需输入语义检查动作可达性，并把状态“可用 / 可能为 true / 可能为 false”分开。独立事件源包括 `onLoad`、`alarmClock`、`timeRange`、`deviceInput`、`deviceInputSetVar`、`varChange`；`timeRange` 同时提供时间窗状态，并在进入窗口时发出事件（没有观察到等价的窗口结束事件）。`condition.condition` 未连线时按 `false` 处理，因此 trigger 可走 `unmet`，但 `met` 不可达。`register` 初值与 `setFalse` 提供 false，只有可达的 `setTrue` 再增加 true；`eventSequence` 的每个事件输入都必须可达；`logicAnd` / `logicOr` / `logicNot` 按布尔语义传播真假状态，`signalOr` 则任一路事件即可。`loop.stop` 与 `onlyNTimes.zero` 是控制输入，不能单独证明下游动作可执行。
- 同一节点的反馈边是网关和画布接受的合法结构；lint 会保留 warning，提醒确认反馈能终止。不要因为出现 self-loop 就删掉 `loop.output → loop.stop` 这类有限反馈。

### 精细编辑、完整比较与展示状态

不必为改一个字段而手工构造整图 JSON。先 `rule view` 读取当前图，再做目标化变更：

```bash
xgg rule node update --rule-id <rule-id> --node-id <node-id> --patch '{"cfg":{"name":"新名称"}}'
xgg rule edge remove --rule-id <rule-id> --from <node:pin> --to <node:pin>
xgg rule node remove --rule-id <rule-id> --node-id <node-id> --cascade-edges
xgg rule rename <rule-id> --name "新规则名"
xgg rule set-tags <rule-id> --tags "照明,夜间"       # --tags "" 清空
xgg rule delete <rule-id>
```

目标化 node/edge/layout/set 写入默认保留 live `enable`，所以对已启用规则的多步修改可能立即生效，不能把最后的 `rule enable` 当成唯一生效边界。先用 `rule view` 记录状态；会改变执行路径时，取得授权后先 disable 并 readback，或离线构造/校验后用一次原子 `rule set`。完成 validate/lint 后只按原状态和用户意图恢复。

节点 shortcut 还能保留官方画布状态并表达完整 typed 比较：

```bash
# 设备属性的整数集合；事件参数的集合与 between 范围
xgg rule node add --rule-id <rule-id> --type deviceGet \
  --device-did <did> --device-property mode --property-include 1,2,3
xgg rule node add --rule-id <rule-id> --type deviceInput \
  --device-did <did> --device-event <event> \
  --event-filter-include 2=1,2,3 --event-filter-between 3=18.5,26.5

# string 属性值不用数值 threshold；preload 与 simplified 都可显式往返
xgg rule node add --rule-id <rule-id> --type deviceInput \
  --device-did <did> --device-property mode --op eq --property-value open \
  --preload --simplified true
```

`deviceInput` / `deviceGet` 的数值属性，以及 number 型 `varChange` / `varGet`，使用 `--op between` 时必须同时显式传 `--threshold <lower>` 与 `--threshold2 <upper>`。省略任一边界都会在 session、spec、快照和写图之前被拒绝；不会再把省略的下界静默解释为 `0`。显式 `--threshold 0` 合法，非-between 标量比较仍保留历史默认 `0`。

`--preload` / `--no-preload` 适用于 `deviceInput`、`deviceInputSetVar` 的属性模式和 `varChange`，默认是官方新卡片行为 `false`；它只控制启用时是否先查询/评估一次，不会制造缺失的 `notify`/`read` 能力，也不会改变后续 push 路径。`deviceGet` 由输入事件主动查询，不支持 `preload`。旧图若在 `deviceGet.props` 中带该字段，普通导出会警告，`--strict-roundtrip` 会拒绝，避免重放时静默丢字段。`--simplified true|false` 选择执行卡的极简态/编辑态；省略 `--pos` 时，XGG 会分别按网关编辑器的对应公式计算宽高，不会把编辑态最大样本套给极简态。极简态中的动态文字宽度按同一排版公式和确定性的 MI Lan Pro 字宽估算生成，网页在相关编辑/切换时会用本机字体再次测量。导出会保留受支持节点上的显式状态与位置。动作调用的 `--params` 依据 MIoT action input format 保留 number / boolean / string 原生类型，也支持动态变量：

```bash
xgg rule node add --rule-id <rule-id> --type deviceOutput \
  --device-did <did> --device-action <action> \
  --params '{"level":4,"enabled":true,"label":"hello","volume":{"$var":"global.targetVolume"}}'
```

`--params` 的 key 必须与 `action.in` 引用的 property short-name 一一对应，不能缺失、额外或重复；`action.in` 不能重复 PIID，不同 PIID 的 short-name 也必须唯一。当前 xgg canonical action wire 按数组索引绑定参数，因此持久化 `props.ins[i].piid` 必须严格等于 `action.in[i]`。原生 JSON 类型完全由 MIoT format 决定；只有数值 format 才应用数值 value-list/value-range/step，即使异常或厂商扩展 spec 给 bool/string 附带 numeric value-list，也不能把它们持久化成 number。非有限边界、`min > max` 或 `step <= 0` 的 range 会拒绝，number 变量还必须有同一份有效 min/max/step。action 的变量参数与 property-write 一样不支持 boolean 或任何存在 `value-list` 字段的目标（包括空数组）；网关保存 shape 能容纳旧 `dtype:"boolean"` ref，不等于执行器行为已有证据。整数动作入参只接受 JavaScript 安全整数，避免 `int64` / `uint64` 在 JSON number 中静默舍入；超出范围时命令会拒绝，不能声称已无损覆盖 64 位整数全集。

数值 property 比较确需越过有效 spec 的 range/step 时，`deviceInput` / `deviceGet` 可显式用 `--force-out-of-range`；它不绕过无效 range metadata（非有限、min>max、step<=0）、value-list、finite/safe-integer、operator 或 operand shape 校验，不能当作通用关闭校验。

### 导出、导入与未来节点

`rule export --format shell` 与 `rule import` 渲染出的脚本都必须先落盘审阅。JSON 路径用必填的 `--from-file`：

```bash
export SNAPSHOTS_DIR="$PWD/snapshots"
export SOURCE_BASE_URL="http://<source-gateway>:8086"
export TARGET_BASE_URL="http://<target-gateway>:8086"
xgg rule export <rule-id> --format json --strict-roundtrip \
  --base-url "$SOURCE_BASE_URL" > rule-export.json
xgg rule import --from-file rule-export.json --base-url "$TARGET_BASE_URL" > replay.sh
xgg rule import --from-file rule-export.json --target-id <new-rule-id> \
  --base-url "$TARGET_BASE_URL" > clone.sh
# 审阅最终 enable 行为后再执行 bash replay.sh / bash clone.sh
```

执行前检查两份脚本各自唯一的 `BASE_URL=` 行就是实际目标，且不含 `192.168.x.x` / `<...>` 占位符。冻结其他 writer 后，按 `rule-export.json.externalVariables[]` 的 `id/expectedType` 对目标逐个执行 `variable get-config --scope global --expect-type ... --base-url "$TARGET_BASE_URL"`；全部通过后，same-ID 目标若当前启用，才可记录图/状态并在获授权后 disable + readback，再执行会重复 global preflight 的脚本。因 local prepare 早于 graph staging，失败后先诊断，不自动恢复 enable；完整无 `eval` 循环见随 CLI 发布的 Skill `operations.md`。

生成脚本把 `XGG` 严格当作**一个可执行文件路径**（默认 `xgg`），不能写成 `XGG="node ..."` 或 `XGG="pnpm exec ..."` 这样的多词命令。需要重放尚未发布到 npm 的当前源码时，先 `pnpm build`，再把 Node 与构建入口作为两个独立参数传入；两条路径即使含空格也不会被拆词：

```bash
XGG_NODE_ENTRY="/absolute/path/to/xgg/packages/cli/dist/cli.js" \
  NODE_BIN="/absolute/path/to/node" bash replay.sh
```

脚本用 Bash argv array 直接执行，不使用 `eval` 或未加引号的 word splitting。`NODE_BIN` 可省略并默认使用 PATH 上的 `node`，`XGG_NODE_ENTRY` 应指向绝对的构建后入口。上述 import 显式把目标 URL 嵌入脚本。若省略 `--base-url`，import 会先读取渲染进程的 `XGG_BASE_URL`；一旦有值就硬编码，执行时 `BASE_URL` 不能覆盖。只有渲染时二者都没有才保留运行时 fallback，且脚本不会从登录 session 推断目标；因此不要依赖隐式分支，始终显式传目标 URL。

脚本先对所有**可发现的 modeled** `global` 外部依赖执行只读 `variable get-config --expect-type`，确认存在且类型为导出记录的 `number|string`；不比较全局变量的值或显示名，也绝不创建或修改它们。所有 global assertion 通过后，才只读预检已捕获的规则内变量；若导出包含规则内变量，same-ID 重放会在 staging 前用兼容性保护准备这些变量，随后第一笔 **target-graph write** 用 `rule set --allow-cfg-overwrite` 原子写入空图和 `enable=false`（`--target-name` 也在这里生效）。clone 保留 `--expect-absent`，先成功创建禁用空壳，再准备 `R<target-id>` 变量。此后所有 node/edge 都在禁用状态下重建；源规则启用时只在完整组装后执行末尾 `rule enable`，源规则禁用时保持禁用。旧 JSON 若确实没有可发现的 global 依赖仍可重放；任何可发现的 global 引用若缺少 command+top-level typed declaration，或 declaration 没有可信 `expectedType`，则在渲染前 fail closed，需用当前版本重新导出。opaque `--cfg` payload 不会被解析，生成的 preflight 不能证明其中潜藏的 local/global 引用；same-ID 保真重放必须独立审阅 payload 并在启用前另行证明这些依赖。same-ID 重放会替换目标图，而且整段脚本是逐命令事务，不是 replay-wide lease：执行期间禁止网页画布、其他 xgg 进程或 API 客户端并发修改目标。预检失败没有写入；same-ID local prepare 若在 staging 前中断，旧图可能仍保持原状（包括 enabled），但可能只创建了部分 local。clone staging 或任一 target-graph staging 后失败才会留下禁用 partial graph。失败后应同时 readback 图/enable 与变量，并用逐写快照检查或恢复。

对当前 spec 有效、已建模的节点，完整 typed `include` / `between`、`preload`、`simplified`、`nop`、设备写入参数与规则内变量可在 `--strict-roundtrip` 下往返。strict export 会先核对持久化 property-write 的属性存在性/写权限、原生 literal/数值域和变量 metadata，并核对 `deviceOutput.props.ins` 与 `action.in` 的逐索引对应、PIID/short-name 唯一性及同类输入契约；它还会读取源网关可发现的 modeled local/global 变量实际类型，按每个引用路径拒绝类型不匹配或缺失的 global 依赖，避免重放在 staging 后才失败。任何 typed replay 无法复现的设备写入或其他语义损失 warning 都会拒绝导出。permissive export 会保留明确 warning，并用索引语义、唯一占位 key 及无原型参数字典避免乱序、重复 key 或 `__proto__` 造成静默丢值。未来新增但当前 CLI 尚未建模的节点会导出成 opaque `--cfg` 结构，允许同 ID 无损重放并给出信息性 warning；CLI 无法安全发现或改写其中的 local/global 引用，因此带 opaque 节点的导出会拒绝 `--target-id` 克隆，而 same-ID 重放也不能把 strict export 或生成的 preflight 当成 opaque 内部依赖证明。

### 分区设备与能力感知替换

已验证型号 `xiaomi.sensor_occupy.p1` 可把 siid 4…35 映射为 A-1…B-16 分区标签；其他型号返回空列表（不是通用分区发现）：

```bash
xgg device partitions <did> --pretty
```

替换规则里的设备卡时，先只读解释兼容性，再显式应用：

```bash
xgg rule device replacements --rule-id <rule-id> --node-id <node-id> --pretty
xgg rule device replacements --rule-id <rule-id> --node-id <node-id> \
  --target-did <did> --target-siid <siid> --target-piid <piid> --pretty
xgg rule device replace --rule-id <rule-id> --node-id <node-id> \
  --target-did <did> --target-siid <siid> --target-piid <piid> --pretty
xgg rule device replace --rule-id <rule-id> --node-id <node-id> \
  --target-did <did> --target-siid <siid> --target-piid <piid> \
  --apply --confirm-target-did <did> \
  --snapshots-dir "$PWD/snapshots"
```

替换支持五类设备卡（`deviceInput` / `deviceGet` / `deviceOutput` / `deviceInputSetVar` / `deviceGetSetVar`），会比较 URN 前五段、dtype、value-range、value-list、事件参数与动作入参。属性卡用 `--target-piid`，事件卡改用 `--target-eiid`，动作卡改用 `--target-aiid`，三者互斥；使用 selector 必须同时给 `--target-did`。目标存在多个兼容 mapping 时必须按 discovery 结果消歧。`replace` 默认 dry-run，只有完全相同的 selector 计划确认后才加 `--apply`；写路径在同一 mutation lease 内强制快照、fresh spec/graph 复核、严格校验和写后 readback。网关没有 CAS，应用期间不要同时编辑网页画布。

默认 replacement discovery 会排除 ghost device。若显式用 `--target-did` 聚焦 ghost 做诊断，候选会返回 `eligible:false` 及原因，但不会生成 `planId`，因此不可应用。`--apply` 还会在快照后重新读取设备清单；即使目标在 dry-run 时可用、应用前变成 ghost，也会在 `setGraph` 前硬拒绝。

### 验证证据分级

- **离线确定性检查：** CLI `--help`、schema、unit/integration test 与 `rule validate --body/--stdin` 共同证明当前 xgg 的命令形状、序列化与静态约束。
- **安全实机探针：** 已验证未接状态的 `condition` 走 `unmet`、同节点 `loop.output → loop.stop` 有限反馈、`timeRange` 在窗口进入时发出事件并提供独立状态；这些探针只写临时规则/变量，不驱动物理设备。
- **目标网关验收：** 真实 property/event/action、分区型号、设备替换、物理触发和恢复操作依赖具体设备与固件，必须在用户网关上重新跑 `spec → validate --spec-aware → lint → trigger/log/readback`，不能从离线测试推断“全部实机验证”。

### 离线校验候选规则

`rule validate --body` 和 `--stdin` 默认是确定性的纯本地检查：不会读取 session、连接 daemon/网关，也不会访问公网 MIoT spec 服务。适合 CI、预提交检查和尚未登录网关时验证卡片 schema、字段与表达式：

```bash
xgg rule validate --body candidate.json
jq '.' candidate.json | xgg rule validate --stdin
```

需要额外核对设备 property/event 参数与 dtype、各 property 卡所需的 `notify` / `read` / `write` access，以及 `deviceOutput` 的 property-write 或 `action.in` / `props.ins` 输入契约时，显式加 `--spec-aware`；设备卡图的主验收流程必须使用它。property-write 检查覆盖属性存在性、write access、literal 原生类型/统一数值域、变量实际类型与有效 range metadata，以及 boolean/value-list-backed output ref 的 literal-only 边界；action 检查另覆盖 missing/extra/duplicate PIID、逐索引顺序、重复 short-name 和同一 literal/变量契约。`--rule-id` 模式还会读取一次当前设备清单，对 property/event push source 报路径化 `pushAvailable` 诊断；离线 `--body` / `--stdin` 既没有设备实例清单，也没有网关变量清单，不能证明 push 可用或变量实际类型正确。显式 spec-aware validation 中 registry 404 是 warning，超时、5xx 或无效 spec 是独立 error，并保留同次运行发现的本地问题：

```bash
xgg rule validate --body candidate.json --spec-aware
xgg rule validate --rule-id <rule-id> --spec-aware
```

`--rule-id` 模式本身会从已登录 daemon 读取网关规则与可用变量。上述“是否访问 registry 由 `--spec-aware` 决定”只针对 `rule validate`；`rule enable` 对 persisted `deviceOutput` variable ref 另做聚焦、fail-closed 的 spec 证明，只查询实际含 output ref 的 URN，不查询无关旧节点，且 404、网络失败或无效 spec 都会在 enable 写入前停止。`--allow-no-push` waiver 不写入图，因此在线 spec-aware validation 仍会把 no-push 报为 error；这是有意保留的事实诊断，不代表之前的单次 probe flag 被扩大成持久能力声明。它也解释了为什么隔离探针必须把该项明确记录为唯一预期例外，而不能宣称 validate clean。

## 常用命令

```bash
xgg cloud login [--complete] [--wait-ms <MS>] [--restart]
xgg cloud status
xgg cloud device list
xgg cloud device spec --did <DID>
xgg cloud spec --type <URN>
xgg cloud device get --did <DID> [--properties <SERVICE.PROPERTY,...>] --source device
xgg cloud device watch --did <DID> --property <PROPERTY> [--duration-ms <MS>] --source device
xgg cloud device set --did <DID> --property <PROPERTY> --value <JSON>
xgg cloud device action --did <DID> --action <ACTION> --inputs '[]'
xgg cloud home list
xgg cloud scene list
xgg cloud scene run <SCENE_ID> --home-id <HOME_ID>
xgg cloud consumable list
xgg cloud statistics --did <DID> --key <KEY> --data-type <TYPE> --start <EPOCH_SECONDS> --end <EPOCH_SECONDS>
xgg cloud speaker run --did <DID> --text <INSTRUCTION> [--no-quiet]
xgg cloud speaker play --did <DID> --text <TEXT>
xgg cloud gateway login --did <GATEWAY_DID>

xgg login --code <6位登录码> --base-url http://<gateway-ip>:8086
xgg logout
xgg status
xgg dump

xgg device list [--pretty] [--include-ghost]
xgg device get <did> [--pretty]
xgg device spec <did> [--pretty]
xgg device partitions <did> [--pretty]

xgg rule list [--pretty]
xgg rule view <rule-id> [--pretty]
xgg rule new --name "<name>" [--id <id>]
xgg rule node add --rule-id <rule-id> --type <type> ...
xgg rule node update --rule-id <rule-id> --node-id <node-id> --patch '<JSON>'
xgg rule node remove --rule-id <rule-id> --node-id <node-id> [--cascade-edges]
xgg rule edge add --rule-id <rule-id> --from <node:pin> --to <node:pin>
xgg rule edge remove --rule-id <rule-id> --from <node:pin> --to <node:pin>
xgg rule layout <rule-id> [--keep-sizes]
xgg rule validate (--rule-id <rule-id> | --body <file> | --stdin) [--spec-aware]
xgg rule lint --rule-id <rule-id> [--strict]
xgg rule enable <rule-id>
xgg rule disable <rule-id>
xgg rule rename <rule-id> --name "<name>"
xgg rule set-tags <rule-id> --tags "<tag1,tag2>"
xgg rule delete <rule-id>
xgg rule logs <rule-id> [--tail 50] [--level error] [--follow]
xgg rule trace <rule-id> [--node <id>] [--edge <src.pin->dst.pin>] [--since <ts>] [--max-steps 100] [--pretty]
xgg rule export <rule-id> --format shell [--target-id <new-rule-id>]
xgg rule export <rule-id> --format json > rule-export.json
xgg rule import --from-file rule-export.json [--target-id <new-rule-id>]
xgg rule device replacements --rule-id <rule-id> --node-id <node-id>
xgg rule device replace --rule-id <rule-id> --node-id <node-id> --target-did <did> [--apply --confirm-target-did <did>]

xgg variable list [--pretty]
xgg variable get <scope> [--pretty]
xgg variable get-config --scope global --id <id> [--expect-type number|string] [--pretty]
xgg variable create --scope global --id <id> --type number --value <value> --name "<name>"
xgg variable get-value --scope global --id <id>
xgg variable set-value --scope global --id <id> --value <value>
xgg variable set-config --scope global --id <id> --name "<new-name>"
xgg variable watch --pretty
xgg variable watch --follow [--max-events <N>]

xgg backup list --from fds [--pretty]
xgg backup local-export --output ./gateway-rules.bak
xgg backup local-import --input ./gateway-rules.bak --dry-run
xgg backup local-import --input ./gateway-rules.bak --confirm-replace-all --snapshots-dir <dir>
xgg backup progress --from fds --progress-id <id>
xgg backup cloud-export --from fds --did <did> --ts <ts> --file-name <name> --output ./history.bak --snapshots-dir <dir>
xgg backup generate --from fds --did <did> --ts <ts> --file-name <name>
xgg backup load --from fds --did <did> --ts <ts> --file-name <name> --snapshots-dir <dir>
xgg backup delete --from fds --did <did> --ts <ts> --file-name <name> --snapshots-dir <dir>
xgg backup config get --from fds
xgg backup create --from fds --file-name <name> [--snapshots-dir <dir>] [--wait]
xgg backup download --from fds --did <did> --ts <ts> --file-name <name> [--snapshots-dir <dir>] [--wait]
xgg backup config set --from fds --auto-backup <true|false> [--auto-backup-limit <N>] [--snapshots-dir <dir>]

xgg api <method> [--kind read] [--params '<json>']
xgg api <method> --kind write --snapshots-dir <dir> [--params '<json>']
```

默认 stdout 输出 JSON，适合 Agent 解析；需要人读表格时加 `--pretty`。例外：`xgg rule logs` 默认输出人类表格，需要 JSON 时显式加 `--json`；`xgg cloud device watch` 始终逐行输出 NDJSON 观察事件。

`xgg device spec <did> --pretty` 是设备卡片的能力选择入口；它与 `device list/get --pretty` 都显示 spec URN 的稳定 `deviceType` token 和 `device-template` 的中文 `deviceTypeDescription`，目录失败会明示并只回退 token。spec 输出按规则用途分成三组：事件与 notify 属性对应 `deviceInput` / `deviceInputSetVar`，read 属性对应 `deviceGet` / `deviceGetSetVar`，write 属性与 action 对应 `deviceOutput`；每组内部仍按标准与 proprietary/vendor 分组，`device-information` 元数据不会混入可自动化能力。property 显示 selector short-name、完整 URN、原始 format、UI 投影 dtype、value-list/range，action input 与 event argument 会按 PIID 解析成 property 详情；`action.out` 仅标作 MIoT 元数据，不能绑定到 `deviceOutput`，也不是规则图输出 pin。其他中文语义采用当前 xgg 的 best-effort 优先级：值标签为 `multiLanguage → normalization → raw`，service/property/event 名称为 `multiLanguage → template → raw`，action 名称为 `multiLanguage → raw → template`，action input 属性名为 `multiLanguage → raw`；目录请求失败会在 `Catalog status` 明示并回退。跨 service 重复 short-name 不会合并，创建卡片时按对应 service 的 `siid` 加 `--device-siid` 消歧；长行按 120 个终端显示列完整换行，中文、组合字符、emoji 和长 URN 不会被误切或截断。三条 device 命令省略 `--pretty` 时原有紧凑 JSON shape 保持不变，也不会发起语义目录请求。

## 2026-10-03 兼容性复查

当前实机的登录、设备/规则读取、6 条规则的 spec-aware 校验与严格导出、临时软件变量规则的正反分支均已核对。v2.1.1 修复了写入断连后的崩溃/结果不明处理、MIoT 能力漂移后的旧画像复用，空星期集合导出后误变成每天，以及 macOS 并发会话锁竞争的问题。完整固件版本无法确认；测试范围、DNS 限制和历史规则告警见 [兼容性审查记录](docs/compatibility-2026-10-03.md)。

## 重要限制

- 网关规则、变量、设备与备份操作使用 WebSocket 承载的加密二进制协议 RPC，登录码可由云端获取或用户手动提供；`xgg cloud` 使用独立的 HTTPS 云端接口。这不是对所有固件、服务或未来版本接口存在性的概括。
- 已打开的网关网页不会自动看到 CLI 写入的规则、变量或 scope。CLI 写入后请刷新网页，再判断 UI 是否同步。
- `xgg device list` 与默认 replacement discovery 都排除 ghost device。显式聚焦 ghost 的替换 dry-run 仅返回 `eligible:false` 诊断结果且没有 `planId`；不要把网页标为“设备已丢失”的设备作为规则目标。
- 变量类型只有 `number` 和 `string`。规则引用会按使用点核对实际类型：`varChange` / `varGet` 使用卡片 `varType`，`varSetNumber` 的 target 与所有变量 operand 必须是 number，`varSetString` 的 target 必须是 string；当前 xgg 对 `varSetString` operand 保守允许 number/string。设备 capture/output 则按 MIoT 投影 dtype 校验。开关状态建议用数字 `1/0` 或字符串表示。
- 变量命令的 `--value` 按变量类型处理：`number` 使用数值转换；`string` 原样保存收到的 argv 文本。`--value Seed` 保存 `Seed`，而 `--value '"Seed"'` 会把双引号也作为数据保存；不要为字符串额外添加 JSON 引号。
- `variable get-config` 读取单个变量的配置；加 `--expect-type number|string` 时成为纯读的存在性/类型断言，missing 或 mismatch 以 `ConfigError` 非零退出，不比较值/显示名，也不做任何写入。`set-config` 只更新显示名，不改类型或当前值，并按其他写命令一样执行 snapshot guard。
- 变量 scope 默认用 `global`。规则本地变量使用当前规则的 `R<rule-id>`；变量写命令会确认其中的 rule id 确实存在，规则节点也只接受与自身 `--rule-id` 匹配的本地 scope。合法本地 scope 不需要 `--allow-unknown-scope`；跨规则、不存在或自定义 scope 会告警并在严格校验中失败。如果 rule id 含连字符，本地变量 scope 无法按该约定合法创建，建议改用 `global` 或使用纯字母数字 rule id。
- `rule export` 会用当前表达式解析器回读生成的 `varSetNumber` / `varSetString --expr`；若源图的结构化 elements 无法用 DSL 无损表示（例如变量后紧跟会被吞入变量 ID 的字母或数字常量），导出会以 `ConfigError` 拒绝。请先在源表达式中加入显式分隔符，或改用 `rule view` 的整图 JSON 往返。
- `rule export/import --target-id` 克隆时只把源规则的 `R<source-id>` 迁移为 `R<target-id>`。脚本先只读断言全部可发现的 modeled `global` 依赖存在且类型匹配，再预检完整的已捕获本地变量计划；含 opaque 节点时会因无法证明或改写内部引用而拒绝 clone。随后以 `expect-absent` 创建空目标规则，确认目标 ID 未被占用后才准备规则内变量。已有目标（包括预检期间新出现的目标）会在任何变量/规则写入前失败，绝不覆盖。兼容的已有本地变量会保留，类型/值/显示名冲突也会在首次写前失败。`global` 不会被创建或改写；预检与后续命令之间仍存在并发漂移窗口。
- 当前网关本地接口没有直接查询任意设备属性的通用 typed 命令。`cloud device get --source device` / `cloud device watch` 可以请求设备直读，但并非所有设备都支持该 RPC；`auto` / `cache` 和 `updateTime` 不能证明即时状态。需要验证网关自身的观测路径时，仍用 `deviceInputSetVar`（变化推送）或 `deviceGetSetVar`（由规则事件触发读取）写入变量，再用 `variable watch --follow` 观察。
- `backup local-import` 同时接受完整 version-2 `.bak` 与官方旧版 rules-only 数组；旧版没有变量，解码后规范化为 `variables: {}`。`--confirm-replace-all` 会先删除当前全部规则和变量，再仅重建备份包含的内容，因此导入旧版文件不会保留或重建任何变量。固定先跑 `--dry-run` 并核对 `createVariables` 等计数；应用路径必须有 rollback snapshot，且不应在未授权的家庭网关上做恢复试验。
- 从历史云备份取得可移植文件时优先用 `backup cloud-export`：它会在同一 mutation lease 内自动 download、确认进度并 generate，再于 lease 释放后原子发布官方 envelope 的 `.bak`，stdout 不包含完整规则/变量。低层 `backup generate` 只适合明确知道同一备份已在网关缓存中的高级流程。
- `backup load` 实现完整恢复前置：在同一 mutation lease 内先 download、确认缓存进度，再调用 load 并等待可确认的恢复终态；不需要手工预下载。下载 ACK/进度含糊时绝不进入 load；load 若只返回 `{}` 等无进度 ACK，仍按 `NOT_CONFIRMED` 封锁，不能把固定等待数秒当成完成证据。
- `xgg api` 是低层逃生口，不建议把它作为常规自动化编辑路径。read 是普通/未知方法的默认 intent；当前已知写接口必须显式传 `--kind write`，并进入与 typed 写命令相同的 Agent guard、完整写前 rollback snapshot 与 `NOT_CONFIRMED` 超时分类。未知的新接口仍可显式选择 read 或 write，JSON 输出会回显最终 `kind`。

## GitHub 与 npm 内容边界

GitHub 源码发布根目录是本目录。本仓库与 npm 包只依赖这里发布的源码、构建产物和自包含文档；使用 CLI 或 Skill 不需要任何仓外参考文件或专有代码。

npm 只发布 `@eyaeya/xgg-core` 与 `@eyaeya/xgg-cli` 两个包。`@eyaeya/xgg-cli` 依赖并自动安装 `@eyaeya/xgg-core`，用户只需要全局安装 CLI 包。两个包的 `package.json` 使用 `files` allow-list：除 npm 必带的 `package.json` 外，core tarball 只包含 `dist`、`LICENSE`、`README.md` 和 `THIRD_PARTY_NOTICES.md`；cli tarball 额外包含整个 `skills/xgg-rule-authoring/`（正文与 references），不会包含 fixtures、开发计划、探测记录、快照或本地逆向材料。

## 开发与发布检查

```bash
corepack enable pnpm
pnpm install
pnpm check
pnpm build
pnpm pack:release
tar -tzf release-artifacts/eyaeya-xgg-cli-*.tgz
```

发布前至少确认：

- `pnpm check` 通过。
- `pnpm pack:release` 能生成 `@eyaeya/xgg-core` 和 `@eyaeya/xgg-cli` tarball。
- 临时安装生成的 CLI tarball 后，`xgg --version` 和 `xgg --help` 正常。
- `tar -tzf` 确认除 npm 必带的 `package.json` 外，core tarball 只含 `dist/LICENSE/README.md/THIRD_PARTY_NOTICES.md`，cli tarball 只额外含 `skills/xgg-rule-authoring/` 正文与 references（不含源码、fixtures、本地材料）。
- 公开树中没有真实 IP、6 位登录码、设备 DID、家庭名或本地快照。

发布命令：

```bash
npm publish release-artifacts/eyaeya-xgg-core-*.tgz --access public
npm publish release-artifacts/eyaeya-xgg-cli-*.tgz --access public
```

必须先发布 `@eyaeya/xgg-core`，再发布 `@eyaeya/xgg-cli`，因为 CLI 包依赖 core 包。

## Agent 权威参考

供 AI Agent 操作本 CLI 的完整权威指南见 [skills/xgg-rule-authoring/SKILL.md](skills/xgg-rule-authoring/SKILL.md)。中枢候选定位、未知地址和手动回退读取 [`references/gateway-discovery.md`](skills/xgg-rule-authoring/references/gateway-discovery.md)；云端登录、设备直控与两种联调路径读取 [`references/cloud-workflows.md`](skills/xgg-rule-authoring/references/cloud-workflows.md)。首次设计/改写规则必须按入口继续读取 `references/graph-model.md` 与 `references/node-catalog.md`；涉及设备、复杂时序或实机写入时再读取对应的 `device-semantics.md`、`recipes.md`、`operations.md`；新家庭观察、区域语义回访和画像复用则读取 [`references/habit-learning.md`](skills/xgg-rule-authoring/references/habit-learning.md)。这套材料覆盖 25 种执行卡片 + `nop`、event/state 图模型、完整 flags/defaults/enums、MIoT label→wire value、复杂 reset/stop 模式和证据分层，并明确禁止使用未经当前 xgg 校验的历史、第三方节点 JSON。

## License

GNU 通用公共许可证 v3 或更新版本（GPL-3.0-or-later），见 [LICENSE](LICENSE)。云端协议来源与保留的第三方许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

Copyright (C) 2026 不系 (@eyaeya)
