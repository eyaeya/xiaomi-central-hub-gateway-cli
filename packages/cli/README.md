# @eyaeya/xgg-cli

米家云端设备控制与小米中枢网关极客版命令行工具。安装后提供 `xgg`：直接读写米家设备，自主取码登录中枢，读取设备/规则/变量，编辑自动化规则图、管理变量与备份、学习家庭习惯，并读取规则运行日志与 trace。

## v3.6.2 · Windows 写锁修复与 App 音箱播报

修复 Windows 上云端写操作获取目录锁时的 `EPERM fchmod` 问题（#237 / #238），并补齐其余目录 `fsync` 平台容错。App 自动化现已支持已验证的厂商音箱播报卡（`action_tts`）与 MIoT `play-text` / `execute-text-directive` 卡片；未标定的厂商 `custom_directives` 仍保持只读（#236）。

## v3.6.1 · 自动升级诊断

`xgg update --check` 只查询。即使查到新版，普通查询仍可能处于自动检查冷却期。查看 `automaticCheck.nextEligibleAt` 了解最早可检查时间，查看 `lastResult` 区分上次已是最新和实际完成升级。要立即升级 npm 全局安装，请运行 `xgg update`。

## v3.6.0 · 全屋状态、自动化维护与实时单帧

新增设备换房、全屋快照、属性写后核验、App 规则局部编辑、手动场景维护和跨侧设备迁移。可查设备历史、家庭能耗、小爱音乐队列与摄像头事件。兼容的 CS2 摄像头可通过米家授权与本机 FFmpeg 获取实时单帧。

在 Agent 里选择 **XGG-Mijia-CLI**（XGG：米家自动化全功能），调用名为 `xgg-mijia-cli`。已有注册优先执行 `xgg update` 并核对实际路径，旧目录可以原地更新。

## 从本机 Skill 使用 xgg

请让 Agent 安装 CLI 并注册随包的完整 `xgg-mijia-cli`。全局安装后从 `$(npm root -g)/@eyaeya/xgg-cli/skills/xgg-rule-authoring/SKILL.md` 进入。安装核验、云端设备、极客版规则、App 自动化、米极桥和习惯学习的命令示例都在本地 `references/` 中。

## v3.5.1 米家 App 自动化写入确认

改名和删除分别绑定用户确认的操作。改名检查触发与动作是否完整，编辑会核对已移除的节假日限制。房间归属冲突时暂停相关品类写入。仅 JSON 键序变化时计划 ID 保持稳定。

在同一家庭按精确规则 ID 预览、确认并编辑、改名或删除 App 自动化。跨侧诊断按设备区分触发、条件、查询和动作，能显示经由手动场景或 App 设备组的关联。房间归属支持米家续页。

Agent 从 [App 自动化操作指南](https://github.com/eyaeya/xiaomi-central-hub-gateway-cli/blob/v3.5.1/skills/xgg-rule-authoring/references/app-automation.md) 查看流程与 JSON。未指定侧且极客版可以实现完整需求时，优先使用极客版。完整 Skill 已随 npm 包分发。

## v3.3.2：用米极桥把 App 生态设备接入极客版

先对照 App 与极客版的设备清单，再检查差异设备的 App 卡片。对部分只能在 App 编排的第三方米家设备，可用[米极桥](https://github.com/eyaeya/xiaomi-central-hub-gateway-cli/blob/v3.3.2/skills/xgg-rule-authoring/references/miji-bridge.md)把 App 触发接入极客版，或由极客版触发该设备的 App 动作。

## v3.3.1：Agent 操作指南

Skill 入口现在直达[米极桥双向配置、App 与极客版虚拟事件联动](https://github.com/eyaeya/xiaomi-central-hub-gateway-cli/blob/v3.3.1/skills/xgg-rule-authoring/references/miji-bridge.md)。同时补充 App 自动化的选卡、JSON、预览和写入示例，以及纯局域网发现中枢和后续登录的步骤。

## v3.3.0：米家 App 自动化、独立画像与极客版联动

- 查询 App 自动化、手动场景详情、执行日志和设备卡片。通过审核预览创建默认停用的规则，写入时重新校验引用和卡片。
- 支持 App 历史独立画像、跨 App 与极客版的目标推荐和排障，以及基于字符串虚拟事件的双向联动规划。
- 新增极客版每日属性模板、米家设备改名和无云端授权的直连局域网发现。命令与验收流程见 [3.3.0 App 自动化指南](https://github.com/eyaeya/xiaomi-central-hub-gateway-cli/blob/v3.3.0/skills/xgg-rule-authoring/references/app-automation.md)，同一份 Skill 随 CLI 打包。

## v3.2.3：修复米家扫码与规则列表

`xgg cloud login --wait` 先发起长轮询再输出二维码，修复扫码确认页的 `70036`。未登录的小米账号浏览器会进入网页登录页。规则列表现在可以读取带 `ax`、`ay` 的画布设置，导出、写前快照和写回时也会保留扩展字段。CLI、Core 与完整 Skill 同步为 3.2.3。

## v3.2.2：精确识别 Skill 安装目录

修复额外目录发现的误报：无关应用配置目录不可访问时，不再推断其中存在更新失败的 Skill。常见 Agent 路径、显式自定义路径和已确认的 Skill 目录仍保留权限错误报告。CLI、Core 与完整 Skill 同步为 3.2.2，保留下面的自动更新能力。

## v3.2.1：Agent Skill 随 CLI 自动更新

已安装的 Agent Skill 现在随 CLI 一起更新，完整复制包内 `SKILL.md` 与 references，无需 GitHub。自动升级交接在当前查询前完成同步；即使版本检查尚在冷却期或网络离线，符合条件的前台查询也会从包内修复旧 Skill。`xgg update` 在 CLI 已是最新时同样修复，`--check` 保持只读。

共享软链接保持不变；定制副本先完整备份再安装新版，提示备份路径且不自动合并定制。未知来源、无发布标记、较新版本或不安全目录保留并报告。同步失败不会中断原查询，但会明确提示，不能视为全部更新完成。收到更新提示后，Agent 应重新读取新版 `SKILL.md` 与任务所需 references；已读入对话的旧文本不会自动替换。

## v3.2.0：离线灯光公式

新增 `xgg light formula <temperature|brightness>`，根据明确的纬度与上下限生成极客版表达式；可选日期预览与公式使用相同的整数取整。计算无需登录、不访问网络、不改规则或设备，也不触发自动更新。安装 v3.2.0 或更高版本及匹配 Skill 后运行：

```bash
xgg light formula temperature \
  --latitude 23.129 --min 3200 --max 5400 --date 2026-10-15 --pretty
xgg light formula brightness \
  --latitude 23.129 --min 10 --max 100 --expression-only
xgg light formula brightness \
  --latitude 23.129 --min 10 --max 80 --speed 0.5 --offset-minutes 30
```

亮度只有一个 `brightness` 模式，默认 `--speed 1`，小于 1 更缓、大于 1 更陡，允许 0.1–20。速度是斜率倍率，不是持续时长；`--offset-minutes` 与 `--invert` 也仅用于亮度，默认无偏移且不反相。

默认输出 JSON；`--pretty` 与 `--expression-only` 互斥。纬度和范围不使用家庭默认值，以上仅为示例。亮度输出为百分比、色温为 K，应用前仍需检查目标 MIoT spec、原始值映射及步进。模型来源于 [MIoT Geek 工具](https://lzj.ac.cn/tools/iot/miot-geek) 的数学行为，xgg 独立实现并修正正午除零与非有限值；近似日期、固定正午、偏移后的午夜跳变和极区延伸仍有模型限制，不能当作天文或灯具实测结论。Agent 在动态灯光配置时可推荐此能力，只补问缺失参数；接入变量、周期规则和设备输出继续遵循既有授权及验收流程。完整说明随包提供于 `skills/xgg-rule-authoring/references/lighting-formulas.md`。

## v3.1.0：前台自动更新与网络回退

`xgg update --check` 仅检查版本，`xgg update` 检查并升级已确认的 npm 全局安装。升级不依赖米家授权或网关登录，先暂存和验证新安装，再替换当前版本；源码、局部依赖、npx 缓存与 pnpm 链接不自动覆盖，不使用 sudo。

```bash
xgg update --check
xgg update
xgg update --registry https://registry.npmmirror.com
```

默认先使用 npm 官方源，失败后回退 npmmirror，检查与暂存安装均支持回退；`--registry <https-url>` / `XGG_UPDATE_REGISTRY` 可选择可信来源，命令行选项优先。镜像可能延迟或不可达，结果标记来源与降级状态，不能把离线当成最新，也不保证所有大陆网络均可用。升级固定已检查的版本，不因镜像落后而降级。

有限前台只读命令通过命令行解析后、业务查询前会自动检查：成功检查后间隔至少 24 小时，失败后至少 1 小时。日常查询请直接运行 `xgg`，Agent 应继承用户环境。仅按用户明确要求设置 `XGG_AUTO_UPDATE=0`，它会同时关闭自动升级和 Skill 自动修复。写操作、登录/扫码、logout、原始 api、持续 watch/follow、help/version、CI 与后台 daemon 不触发。升级后立即切换新 CLI 执行本次查询，旧 CLI 不先执行业务动作，新进程跳过重复更新，因此查询只执行一次。提示只写 stderr，业务 stdout 与退出码来自实际执行查询的 CLI；离线等更新失败继续原查询。已有 daemon 保持会话，Agent 代码在下次正常登录时更新。

v3.2.1 起自动同步已识别的安装副本，首次安装仍需完成下面的 Agent 注册流程。3.2.0 自动升级到新版时，同次查询会同步 Skill；旧版显式 `xgg update` 首次升级没有交接进程，须在后续符合条件的查询或再次 `xgg update` 同步。自定义安装路径用 `XGG_SKILL_DIRS`（系统路径分隔符分隔的完整 Skill 目录）。完整发现范围与备份恢复见[升级说明](https://github.com/eyaeya/xiaomi-central-hub-gateway-cli/blob/v3.2.2/README.md#检查与升级)。

## 云端直控与中枢联调

原生 TypeScript `xgg cloud`，无需 Python、uv 或运行中的网关 daemon。米家扫码授权后，可以发现家庭/房间/设备、读取和设置属性、执行动作，访问场景、耗材、统计和小爱音箱；需要中枢时，再通过云端自主取得六位码并复用本地会话。v3.0.1 补齐五类 11 款中枢候选的查找指引，沿用 v3.0.0 的未知 IP 定位与手动回退，以及 v2.2.0 的云端能力；规则、习惯学习、导入导出、设备替换及写入保护继续保留。

- **对话扫码：** `cloud login --wait` 发起长轮询后输出 `qrMarkdown` 和有效期，保持命令运行时用米家 App 扫码确认。两步模式先异步启动返回的 `nextCommand.argv`，再展示二维码。已有授权可直接复用。
- **明确读取来源：** `device get` 默认 `--source auto`，可能返回缓存。测试变化和恢复验收使用 `--source device` 请求设备 RPC；`cache` 只读最后上报缓存。不是所有设备都支持直读，失败时不能降级缓存后宣称恢复成功。
- **双向联调：** 中枢规则执行后从云端回读/观察设备；云端改变设备后从中枢日志/变量核对触发链。`watch` 默认设备直读、每 3 秒采样、60 秒截止，是有界轮询而非推送。
- **写前与恢复：** CLI 可读属性写前固定从设备读取原值，未确认就阻止写入；测试后先停测试入口，再恢复原值并回读。动作、场景和语音记录仅供审计，不能当作可撤销备份；状态未知的写入不自动重发。

```bash
xgg cloud device list
xgg cloud device spec --did <DID>
xgg cloud device get --did <DID> --properties light.on,light.brightness --source device
xgg cloud device watch --did <DID> --property light.on --source device
```

云端 spec 校验访问权限、类型、范围和动作参数。API ACK、缓存、设备报告和中枢日志是不同证据，不能等同于肉眼确认物理效果。完整更新与验收边界见 [v3.2.3 发布说明](https://github.com/eyaeya/xiaomi-central-hub-gateway-cli/releases/tag/v3.2.3)；尚未提供上游 MCP 服务或批量物理写入等全部能力。

## 安装（CLI + Agent Skill）

> **给正在执行本 README 的 Agent：** 不要只安装 npm 包。完整安装同时包含提供 `xgg` 命令的 CLI，以及让 Agent 知道如何安全调用它的 `xgg-mijia-cli` Skill；两者验证通过后才能报告安装成功。人类与 Agent 使用相同流程。

要求 Node.js 20.11 或更高版本，以及可访问的 npm registry；使用 `npx` 从已安装的 npm 包注册 Skill。先声明验收对象：Agent 必须把 `AGENT_NAME` 替换成 `skills list --json` 使用的自身规范化名称（例如 `Codex`、`Claude Code`）；人类已确定后续 Agent 时也填写其具体名称，尚未确定时才使用 `*`。`*` 只证明 Skill 已注册给当前 `skills` CLI 识别到的至少一个 Agent；实际 Agent 接手前仍须按其具体名称重跑验证。随后执行无交互全局安装：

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
  --skill xgg-mijia-cli --global --all --yes

xgg --help >/dev/null
npx --yes skills list --global --json | node -e '
let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { raw += chunk; });
process.stdin.on("end", () => {
  const expectedAgent = process.env.XGG_AGENT_NAME;
  const skills = JSON.parse(raw);
  const skill = skills.find((item) => item.name === "xgg-mijia-cli");
  const invalidTarget = !expectedAgent || expectedAgent === "AGENT_NAME";
  const missingForTarget =
    !skill ||
    !Array.isArray(skill.agents) ||
    skill.agents.length === 0 ||
    (expectedAgent !== "*" && !skill.agents.includes(expectedAgent));
  if (invalidTarget || missingForTarget) {
    console.error(`xgg-mijia-cli is not verified for ${expectedAgent || "an explicit Agent"}`);
    process.exit(1);
  }
  console.log(
    JSON.stringify({ ok: true, verifiedFor: expectedAgent, name: skill.name, agents: skill.agents }),
  );
});
'
```

`@eyaeya/xgg-cli` 会自动安装匹配版本的 `@eyaeya/xgg-core`，不需要单独安装 Core。npm 包也携带完整 Skill，但 `npm install` 只会把它放进包目录，不会注册到 Agent 的 Skill 调用目录；上面的 `skills add` 会从已安装的 npm 包读取并注册给受支持的 Agent。

最后的验证会在 Skill 缺失、目标仍是占位符、没有关联任何 Agent，或指定 Agent 不在 `agents` 中时非零退出；只有通过时才输出 `{"ok":true,"verifiedFor":...}`。缺失时不能继续假设 Skill 已加载。如果只安装给特定 Agent，可把 `--all` 换成 `--agent <agent-id>`。

GitHub 仓库：[eyaeya/xiaomi-central-hub-gateway-cli](https://github.com/eyaeya/xiaomi-central-hub-gateway-cli)。

## 快速使用

```bash
xgg cloud login --wait
# 若需新授权，保持等待命令运行，展示 qrMarkdown 并用米家 App 扫码。
xgg cloud device list
# 确定实际中枢 DID；不知道 IP 时不传 --base-url，也不要保留旧 XGG_BASE_URL。
xgg cloud gateway login --did <GATEWAY_DID>
# 将登录返回的 baseUrl 原样填入；也可先按 nextCommand.argv 执行生成的 status。
export XGG_BASE_URL="<RETURNED_BASE_URL>"
# 若登录指定自定义 session-file，同时设置 XGG_SESSION_FILE 为同一绝对路径。
xgg status
xgg device list --pretty
xgg device get <did> --pretty
xgg rule list --pretty
xgg variable list --pretty
```

云端授权默认兼容 `~/.config/mijia-api/auth.json`，可以复用或刷新已有授权；等待结束为 `pending` 时立即执行返回的续接命令，过期后重新开始。二维码、登录链接和凭据必须保持私有。

`cloud gateway login` 返回 `baseUrl`、`nextCommand.argv` 与 `nextAction`，不打印六位码。登录不会隐式选择默认网关，后续本地命令仍须传同一 `--base-url` / `--session-file`，或使用对应的 `XGG_BASE_URL` / `XGG_SESSION_FILE`。电脑仍须可达中枢局域网地址。

中枢候选覆盖五类 11 款：独立小米中枢网关；路由器 BE10000 Pro、BE7200 Pro、BE6500 Pro、BE3600 Pro 套装主路由及网线版主路由；家庭屏 11、中控屏 Max；Sound 2 Max、Sound 2 Pro；小米智能存储。智能存储仅有中枢、无网关能力，仍不能据此排除。该清单不是全型号实机兼容认证，目标型号、固件、极客接口与两个云端 RPC 仍须验证。候选不唯一时先确认实际目标。未指定地址时由云端发现。纯网络故障先检查地址、端口、是否同网及路由，不立即换码。云端地址发现/取码不支持或确需补地址/认证信息时，说明具体缺口并引导用户从对应米家设备页补充；需要手动认证时，使用当前地址与新六位码运行 `xgg login --base-url <USER_PROVIDED_URL> --code <FRESH_CODE>`。逐款依据与完整流程见随包 [中枢定位指南](skills/xgg-rule-authoring/references/gateway-discovery.md)。

退出码 3 先区分认证域：云端授权失效走扫码；网关会话失效优先用已有云端授权自动取码。只有设备不支持取码或用户选择手动方式时，才从米家 App 对应中枢页面取得六位码，运行 `xgg login --code <CODE> --base-url <URL>`。不要在设备写入结果未知后自动重放写入。

## 新家庭先学习习惯

为新家庭创建第一条自动化前，Agent 应优先用一张无物理输出的观察图收集 24 小时至一周证据，而不是从设备名称猜作息。标准生命周期是 `plan → start（disabled）→ start --enable --plan-id <reviewed-plan-id> → capture → status → finish →（如需澄清：clarify → 再次 finish）→ profile`：

```bash
xgg learn plan --include-context --pretty
xgg learn start --study-dir .xgg-private/habit-learning/home --include-context
# 审阅上一步输出的唯一 planId，并取得用户明确授权后才可启用：
xgg learn start --study-dir .xgg-private/habit-learning/home \
  --enable --plan-id <reviewed-plan-id>
xgg learn capture --study-dir .xgg-private/habit-learning/home --follow
```

后续 Agent 或新 session 必须先从私有 `handoff.md` 找回准确目录，再运行 `xgg learn status --study-dir <private-study-dir>`；观察结束时运行 `xgg learn finish --study-dir <private-study-dir>`。`finish` 会先完成最终采集并落盘，再停用规则并 readback。`capture` 或 `capture --follow` 若确认线上语义图已漂移，会先持久化 gap，再立即 fail-safe 停用并 readback 该规则，然后转入可恢复的 `finishing`。若返回 `A-1`、`Zone-1` 等不透明区域问题，按 `xgg learn clarify --help` 让用户查阅米家 App 后追加确认，再重新 `finish`；最后用 `xgg learn profile --study-dir <private-study-dir>` 检查画像的完整性和 freshness。

规划器默认保留一张统一观察图，并覆盖已知分区人在传感器的整体状态、全部区域状态、可通知照度、区域事件参数和可用的 `people-num`。`people-num`、多房间同时活动或事件次数都不得用于推断家庭人数或人员身份。原始 DID、设备名、日志、私有映射和登录码只能保存在已排除 Git 的 study 目录；CLI 会把目录设为 `0700`、数据文件设为 `0600`。完整的恢复、覆盖、缺口、区域澄清和画像复用契约位于随包 Skill 的 `skills/xgg-rule-authoring/references/habit-learning.md`，执行上述流程前必须读取。

## AI Agent

只访问 npm 时，全局包内的 Skill 位于：

```sh
XGG_SKILL_DIR="$(npm root -g)/@eyaeya/xgg-cli/skills/xgg-rule-authoring"
test -r "$XGG_SKILL_DIR/SKILL.md"
```

如果 Agent 当前可以读取本机文件，直接让它从这个 `SKILL.md` 开始，继续读取同目录下的相对引用。本次会话即可按 Skill 工作。需要跨会话自动发现时，按 Agent 的本地 Skill 安装方式注册包含此文件的整个目录，并核对当前 Agent 实际发现的路径。项目内安装用该项目的 `npm root`。

米家 App 自动化读包内的 `references/app-automation.md` 和 `references/app-rule-schema.md`。极客版规则读图模型和节点目录。两侧先核对用户选定的家庭与目标。


Agent 使用时建议设置快照目录：

```bash
export XGG_AGENT_MODE=1
export XGG_SNAPSHOTS_DIR="$PWD/snapshots"
```

完整 Agent 操作说明随 CLI 包一起发布，路径为：

```bash
$(npm root -g)/@eyaeya/xgg-cli/skills/xgg-rule-authoring/SKILL.md
```

同一份文档也可在 GitHub 仓库中的 `skills/xgg-rule-authoring/SKILL.md` 查看。Skill 是一个完整目录，不是单文件提示词。中枢识别、未知地址与回退先读 `references/gateway-discovery.md`；云端登录、直控、恢复及双向联调再读 `references/cloud-workflows.md`。陌生 Agent 首次编写极客版规则必须从入口继续读取 `references/graph-model.md` 与 `references/node-catalog.md`；涉及设备、复杂时序或真实网关操作时，再读取 `device-semantics.md`、`recipes.md`、`operations.md`。尚未发布到 npm 的源码变更要用当前 checkout 的 `node packages/cli/dist/cli.js`，并通过 `npx --yes skills add . --global --all` 安装同一 checkout 的完整 Skill；重装全局包不会获得未发布变更。

## 常用流程

```bash
xgg device spec <did> --pretty
xgg rule new --name "<自动化名称>"
xgg rule node add --rule-id <rule-id> --type <type> ...
xgg rule edge add --rule-id <rule-id> --from <node:pin> --to <node:pin>
xgg rule layout <rule-id>
xgg rule validate --rule-id <rule-id> --spec-aware
xgg rule lint --rule-id <rule-id> --strict
```

typed 节点显式 `--id` 只允许 `[A-Za-z0-9]+`，省略时自动生成兼容 ID。旧图 ID 保持可读且会由 validate/lint 列出节点与受影响 edge；export/import 仅为 modeled typed 旧节点补 replay intent，并用分离 endpoint flags 无歧义传递含 `:` 的旧 ID。该 intent 会拒绝 raw/opaque、缺 ID 与已兼容 ID，但 CLI 无法验证 provenance；Agent 只能用它重放既有 typed 节点，不能据此新建 legacy ID。

只有用户授权运行时才继续 `xgg rule enable <rule-id>`，触发后用 `rule logs` 验收；否则用 `rule view` 确认保持 `enable=false`。

`device list/get/spec --pretty` 都显示 spec URN 的稳定 `deviceType` token 和公共 `device-template` 的中文 `deviceTypeDescription`；目录失败会明示并只回退 token，不会误用 `modelName` 或 spec 产品描述，列表对整份清单只加载一次目录。`device spec --pretty` 再按自动化用途分组：事件与 notify 属性对应 `deviceInput` / `deviceInputSetVar`，read 属性对应 `deviceGet` / `deviceGetSetVar`，write 属性与 action 对应 `deviceOutput`；每组内部再分标准与 proprietary/vendor，且排除 `device-information` 元数据。property 会完整显示 selector/URN、raw format、UI 投影 dtype、value-list/range，action input 与 event argument 的 PIID 会解析成 property selector/name/type/domain；`action.out` 只显示为不可绑定的 MIoT 元数据，不代表规则图输出 pin。其他中文语义使用当前 xgg 的 best-effort 优先级：值标签 `multiLanguage → normalization → raw`，service/property/event 名称 `multiLanguage → template → raw`，action 名称 `multiLanguage → raw → template`，action input 属性名 `multiLanguage → raw`；目录失败会在 `Catalog status` 明示并回退。跨 service 重复 short-name 会全部保留；按对应 `siid` 传 `--device-siid` 消歧。长行按 120 个终端显示列完整换行，中文、组合字符、emoji 和长 URN 不会误切或截断。三条 device 命令省略 `--pretty` 时原有紧凑 JSON shape 不变且不请求语义目录，供脚本解析。

复杂分支、条件或循环可用 `xgg rule trace <rule-id>` 查看按步累积的当前图 node/edge 状态；`--node` / `--edge` / `--watch` 可筛 watchpoint，`--since` / `--until` / `--start-step` / `--end-step` / `--max-steps` 可限定范围，`--next-from` 可导航到下一次变化，`--pretty` 输出紧凑时间线。`--max-blocks <N>` 控制从网关源 `getLog` 扫描多少个保留日志块（默认 8）；`--max-steps <N>` 只裁剪扫描、投影后返回的最新 N 帧，不能扩大源扫描。若 JSON 的 `completeness.fetch.boundedByMaxBlocks` 为 `true`，或 `completeness.fetch.stopReason` 为 `max-blocks`，可增大 `--max-blocks <N>` 扫描更宽的保留日志；但增大它仍不能越过网关保留窗口，也不能证明执行完整。默认 JSON 含日志分页停止原因、未解析行计数、扫描/选择边界、节点语义投影丢弃与相对当前图的拓扑漂移；兼容既有机器消费者，语义漂移 reason code 仍为 `bundle-semantic-drift`。输出不回显可能属于其他规则的未解析原文。分页按旧块到新块、块内原序重建且保留合法重复行。节点 info 按当前 xgg 已建模节点逐类型转译；`deviceGet` 按唯一 URN 复用公共 MIoT spec 与语义目录缓存，只为 notify 属性投影 value label，按 `multiLanguage → normalization → raw` 取值，bool 标签也由共享 projector 生成。spec / projector 失败和逐目录 fallback 会写入 semantic metadata，未知值仍显示 raw，并且只公开 URN、不含 DID。trace 是客户端从有界保留日志和当前规则图派生的投影，不是新网关 RPC、设备实时真值或完整执行证明。

`xgg rule view <rule-id> --pretty` 用稳定、有界的 JSON 型摘要展示每个节点的 `inputs`、`props` 与输出拓扑，便于快速审查；字符串带 JSON 引号，number/boolean/null 保持原生类型，数组/对象结构明确，嵌套标量数组保留前若干实际值，省略时会标出数量。表格使用固定列宽并按终端显示宽度换行或截断，中文、组合字符和 emoji 不会按 JavaScript 字符数误切；用于后续命令的 `nodeId` 与精确节点 `type` 始终无损多行显示，不加省略号。机器处理、编辑重放、读取未知或被摘要省略的字段时，必须改用不带 `--pretty` 的默认无损 JSON。

目标化编辑和规则生命周期不需要整图重写：

```bash
xgg rule node update --rule-id <rule-id> --node-id <node-id> --patch '<JSON>'
xgg rule edge remove --rule-id <rule-id> --from <node:pin> --to <node:pin>
xgg rule node remove --rule-id <rule-id> --node-id <node-id> --cascade-edges
xgg rule rename <rule-id> --name "<name>"
xgg rule set-tags <rule-id> --tags "tag1,tag2"
xgg rule delete <rule-id>
```

这些 node/edge/layout/set 写入默认保留 live `enable`；已启用规则的多步修改可能立即生效。先记录状态，会改变执行路径时在授权下 disable/readback，或离线构造后单次原子 `rule set`；验证后只按原状态和用户意图恢复。

CLI 建模 25 种可执行卡片，另支持无连接器的 `nop` 画布备注。typed property 卡会按用途硬检 `notify`（`deviceInput*`）、`read`（`deviceGet*`）或 `write`（property `deviceOutput`）；push source 默认还要求设备 `pushAvailable=true`。`--allow-no-push` 仅允许本次 typed node-add 作为目标网关运行时探针继续，不持久化、不绕过 property access、不证明会发出事件；在线 `validate --spec-aware` 仍把 no-push 记为 error，strict lint 仍给同一 source 的 no-push warning/exit 1。常规规则不得有 error；每条 advisory warning 都必须逐项审计、解释并明确接受，否则视为阻断。只有用户明确授权的隔离临时探针，才可把目标 source 的 spec-aware no-push error 作为唯一允许的 error，并仍逐项审计所有 warning、要求下游仅安全软件 marker、取证后立即 disable/delete。no-push property 仅在有 read 时可由可靠触发驱动 `deviceGet` / `deviceGetSetVar` 降级；event payload/次数/顺序不能被 query 重建，没有等价可靠 source 时应判定无法可靠实现。strict export 会拒绝 access mismatch 与 no-push source；permissive export 对后者明确 warning 并补回 transient flag。设备比较支持 string `--property-value`、整数 `--property-include`，以及事件参数的 repeatable `--event-filter` / `--event-filter-include` / `--event-filter-between`；`--preload|--no-preload` 只适用于 property-mode `deviceInput` / `deviceInputSetVar` 与 `varChange`，`deviceGet` 不支持，且 preload 不会制造缺失的 notify/read 能力。旧 `deviceGet.props.preload` 会让 permissive export 警告、strict export 拒绝。受支持节点上的 preload 与 `--simplified true|false` 会被导出/导入保留。动作 `--params` 的 key 必须与 `action.in` property short-name 一一对应，值保留 MIoT 原生 number / boolean / string，并用 `{"param":{"$var":"global.id"}}` 引用动态变量。

数值 `deviceInput` / `deviceGet` 与 number 型 `varChange` / `varGet` 使用 `--op between` 时，`--threshold <lower>` 和 `--threshold2 <upper>` 必须同时显式给出；省略任一边界会在 session、spec、快照与写图之前失败。显式下界 `0` 合法，非-between 标量比较继续保留历史默认 `0`。

`action.in` 不得重复 PIID，distinct PIID 的 short-name 必须唯一；持久化 `props.ins[i].piid` 必须等于 `action.in[i]`。原生 JSON 类型由 MIoT format 决定，只有数值 format 才应用数值 value-list/value-range/step；bool/string 即使带 numeric value-list 也仍持久化为 boolean/string。无效 range 会拒绝；number 变量必须携带当前 spec 的有效 min/max/step。permissive export 会明确警告不可无损 replay 的旧图，并用索引语义、唯一占位 key 与无原型字典避免乱序、重复名或 `__proto__` 静默丢值；strict export 直接拒绝。


直接 `rule export --format shell` 与从 JSON import 渲染的脚本都要先落盘审阅；JSON import 必须用 `--from-file`：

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

生成脚本把 `XGG` 严格当作一个可执行文件路径（默认 `xgg`），不能放入 `node ...` / `pnpm exec ...` 多词命令。需要重放当前源码时先 `pnpm build`，再安全地把 Node 与入口作为两个 argv 元素传入：

```bash
XGG_NODE_ENTRY="/absolute/path/to/xgg/packages/cli/dist/cli.js" \
  NODE_BIN="/absolute/path/to/node" bash replay.sh
```

脚本使用 Bash argv array，不使用 `eval` 或未加引号的拆词；含空格路径保持为单个参数。`NODE_BIN` 可省略并默认使用 PATH 上的 `node`。上述 import 显式把目标 URL 嵌入脚本。若省略 `--base-url`，import 会先读取渲染进程的 `XGG_BASE_URL`；一旦有值就硬编码，执行时 `BASE_URL` 不能覆盖。只有渲染时二者都没有才保留运行时 fallback，且脚本不会从登录 session 推断目标；因此不要依赖隐式分支，始终显式传目标 URL。

脚本先用只读 `variable get-config --expect-type` 断言全部**可发现的 modeled** `global` 外部依赖存在且类型匹配；不比较其值/显示名，也不创建或修改 global。通过后才预检已捕获的本地变量；若导出包含本地变量，same-ID 重放会在 staging 前用兼容性保护准备这些变量，随后第一笔 target-graph write 用 `rule set --allow-cfg-overwrite` 原子写入空图和 `enable=false`（`--target-name` 同时生效）。clone 保留 `--expect-absent`，先建禁用空壳，再准备目标规则变量。旧 JSON 真正无可发现的 global 依赖继续兼容；可发现 global 引用缺少匹配 typed declaration，或 declaration 没有可信 `expectedType` 时，在渲染前 fail closed，需重新导出。node/edge 全程在禁用状态下重建；源规则启用时只在完整组装后执行末尾 `rule enable`，源规则禁用时保持禁用。脚本是逐命令事务，不是 replay-wide lease：执行期间禁止网页、其他 xgg 或 API writer 并发修改目标。预检失败没有写入；same-ID local prepare 若在 staging 前中断，旧图可能仍保持原状（包括 enabled），但可能只创建了部分 local。clone staging 或任一 target-graph staging 后失败才会留下禁用 partial graph。失败后应同时 readback 图/enable 与变量，并用逐写快照恢复。未知未来节点会以 opaque `--cfg` 仅支持同 ID 重放；CLI 不解析其中潜藏的 local/global 引用，所以生成的 preflight 不是完整依赖证明，启用前必须独立审阅并另行证明；含 opaque 节点的 export 不允许 `--target-id` 克隆。

设备扩展与官方格式本地备份：

```bash
xgg device partitions <did> --pretty
xgg rule device replacements --rule-id <rule-id> --node-id <node-id> --pretty
xgg rule device replace --rule-id <rule-id> --node-id <node-id> --target-did <did>
xgg backup local-export --output ./gateway-rules.bak
xgg backup local-import --input ./gateway-rules.bak --dry-run
xgg backup list --from fds --pretty
xgg backup create --from fds --file-name <name> --wait
xgg backup progress --from fds --progress-id <id>
xgg backup cloud-export --from fds --did <did> --ts <ts> --file-name <name> --output ./history.bak --snapshots-dir "$PWD/snapshots"
xgg backup download --from fds --did <did> --ts <ts> --file-name <name> --snapshots-dir "$PWD/snapshots"
xgg backup generate --from fds --did <did> --ts <ts> --file-name <name>
xgg backup load --from fds --did <did> --ts <ts> --file-name <name> --snapshots-dir "$PWD/snapshots"
xgg backup delete --from fds --did <did> --ts <ts> --file-name <name> --snapshots-dir "$PWD/snapshots"
xgg backup config get --from fds
xgg backup config set --from fds --auto-backup <true|false> --auto-backup-limit <N> --snapshots-dir "$PWD/snapshots"
```

Replacement discovery 默认排除 ghost device。显式用 `--target-did` 聚焦 ghost 时，只返回 `eligible:false` 的诊断候选，不生成可应用的 `planId`；`--apply` 会在快照后 fresh 读取设备清单，并在 `setGraph` 前拒绝已经或新近变成 ghost 的目标。

`device partitions` 当前只对已验证型号 `xiaomi.sensor_occupy.p1` 映射 siid 4…35 为 A-1…B-16；其他型号返回空列表，不是通用分区发现。设备替换默认 dry-run；写入必须再加 `--apply --confirm-target-did <did>` 和快照目录。本地 import 是 replace-all，固定先 dry-run；真正恢复必须 `--confirm-replace-all` 并强制 rollback snapshot。

`backup local-import` 接受完整 version-2 `.bak` 和官方旧版 rules-only 数组。旧版数组不含变量；确认执行仍会删除当前全部规则与变量，再只重建旧备份中的规则，所以不会保留当前变量。先在 dry-run 里核对 `createVariables` 等完整计数。

历史云备份导出优先使用 `backup cloud-export`；它自动完成 download、终态进度确认、generate 与官方 `.bak` 原子发布，默认拒绝覆盖已有文件。低层 `backup generate` 仍保留给已经明确完成缓存下载的高级流程。

低层 `generate` 前必须先对相同 `{did,ts,file-name}` 执行 `backup download`；`load` 会在同一 mutation lease 内自动 download、确认缓存终态，再恢复并确认 load 进度。下载状态不确定时不会进入 load；load 返回无可轮询句柄的 ACK 时仍以 `NOT_CONFIRMED` 封锁。`load`、`delete` 和 `backup config set` 都是写操作，需要用户明确授权与 rollback snapshot；完整参数以各子命令 `--help` 为准。

本地候选图可直接用 `xgg rule validate --body candidate.json` 或管道到 `--stdin`。这两种模式默认不读取 session、不连接 daemon/网关，也不访问公网；只有显式添加 `--spec-aware` 才会查询公网 MIoT spec registry，并核对 property 卡的 notify/read/write access、property/event dtype、property-write 的原生 literal/统一数值域/变量 metadata、output ref 的 literal-only 边界，以及 action input 的 missing/extra/duplicate PIID、逐索引顺序、重复 short-name 和同类 literal/变量契约。设备卡图的主验收必须使用 `xgg rule validate --rule-id <rule-id> --spec-aware`；`--rule-id` 会读取已登录网关的规则、带实际 `number|string` 类型的变量清单和一次设备清单，从而追加变量类型与 live `pushAvailable` 诊断。常规业务规则必须让 spec-aware/strict lint errors=0；每条 warning 都要逐项审计、解释并明确接受，未解释或未接受的 warning 视为阻断。合法可解释的 advisory warning 包括已证明可终止的 self-loop、兼容旧节点 ID，以及同 ID 无损保留的 opaque/future 卡片，不能批量忽略。获授权的 no-push 隔离临时探针仍要运行并记录两者，只能容许目标 source 的 spec-aware no-push error；strict lint 的同源 no-push warning/exit 1 也须显式接受。离线 body/stdin 没有变量或设备实例证据，不能证明引用类型或 push 可用。

`deviceOutput --value '$scope.id'` 表示变量引用。若字符串字面值本身以 `$` 开头，把第一个 `$` 写两次：例如 `--value '$$hello'` 实际写入 `$hello`；`rule export` 会自动添加这一层转义。数值 property-write literal 会按 MIoT format 严格解析完整十进制/scientific token：float/double 必须有限，整数必须是精确 safe integer，并检查非空 value-list 与有效 value-range/step。当前 xgg 的 typed variable-ref 契约只支持不含 `value-list` 字段的 string 目标，或不含该字段且带有效 value-range 的 number 目标；boolean 与任何存在 `value-list` 字段的目标（包括空数组）都是 literal-only。默认 `rule enable` 会只对实际存在的 persisted output ref 做聚焦、fail-closed 的 spec 证明；404、网络失败或无效 spec 都会在 enable 写入前停止，但不会把无关旧设备节点纳入完整 spec-aware gate。

`variable create/set-value --value` 按变量类型处理：`number` 使用数值转换；`string` 原样保存收到的 argv 文本。`--value Seed` 保存 `Seed`，而 `--value '"Seed"'` 会把双引号也作为数据保存；不要为字符串额外添加 JSON 引号。

`variable get-config --scope <scope> --id <id>` 读取单个变量配置；加 `--expect-type number|string` 时只读断言存在性/类型，missing 或 mismatch 以 `ConfigError` 非零退出，不比较值或显示名。`variable set-config --scope <scope> --id <id> --name <name>` 只更新显示名，不改类型或当前值，并按其他写命令一样执行 snapshot guard。

规则变量 scope 只有两类是编辑器可见的：`global`，以及当前规则的 `R<rule-id>`。变量写命令会用在线规则清单识别现存的 `R<id>`，`rule node add` 则只把与自身 `--rule-id` 精确匹配的 `R<id>` 视为本地 scope；正常本地变量流程不需要 `--allow-unknown-scope`。在线规则写入与 validate 按每个可发现的引用点核对清单中的实际 `number|string` 类型；`varSetString` 目标必须是 string，其拼接 operand 按当前 xgg 契约可引用 number 或 string。跨规则、不存在、自定义 scope 或类型不匹配都会在写入/校验时失败。strict export 也会在任何 staging 前读取源网关可发现的 modeled local/global 变量并拒绝同类不匹配或缺失 global；opaque `--cfg` 不在该证明范围内。permissive export 则输出路径化 warning。`--no-var-check` 只跳过在线存在性/实际类型清单，不放宽合法 scope、schema、spec-aware 或 enable 的 canonical-output gate。

克隆规则时，CLI 只把 `R<source-id>` 规则内变量迁移到 `R<target-id>`，先只读断言全部可发现的 modeled `global` 依赖存在且类型匹配，再预检完整的已捕获本地变量计划；随后以 `expect-absent` 创建空目标规则，确认目标 ID 未被占用后才准备本地变量、节点和边。含 opaque 节点时会直接拒绝 clone，因为无法证明或改写其内部变量引用。只有源规则启用时才在脚本末尾追加 enable。已有目标（包括预检期间新出现的目标）会在任何变量/规则写入前停止，且永不覆盖。已有目标本地变量只有在类型、当前值和显示名完全兼容时才保留；真实创建仍会重新检查变量竞态。网关没有 replay-wide/cross-variable transaction，预检后并发变量漂移仍可能让脚本中途停止，可用每次写前生成的 snapshot 恢复。`global` 变量不会被创建或改写。

默认 stdout 输出 JSON，适合脚本和 Agent 解析；加 `--pretty` 输出人读表格。`rule trace` 也遵循此约定。例外：`rule logs` 默认输出人读表格，需要 JSON 时显式加 `--json`；`cloud device watch` 始终输出逐行 NDJSON 观察事件。

Skill 正文包含可 grep 的 `xgg-skill-content-build` 标记。摘要覆盖按相对 POSIX 路径排序的整个 Skill 文件树；每项按“路径、字节长度、原始字节”入 hash，只有 `SKILL.md` 的 marker 行及其换行不参与计算。测试会拒绝正文或任一 reference 变化但摘要未更新的陈旧标记，并保证仓库与 npm 包内的整个 Skill 目录字节一致。安装或升级后仍应递归比较包内与已安装目录；marker 相同只能快速识别内容版本，不能替代完整目录校验。

复制安装后，用递归 diff 校验 `SKILL.md` 与 `references/` 都一致：

```bash
CLI_SKILL="$(npm root -g)/@eyaeya/xgg-cli/skills/xgg-rule-authoring"
# AGENT_SKILL_DIR 取 skills list --global --json 返回的实际注册目录
diff -qr "$CLI_SKILL" "$AGENT_SKILL_DIR"
```

## 注意

CLI 写入后，已打开的网关网页需要手动刷新才能看到新规则或变量。npm 包内的 CLI、core 与 Skill 是自包含的，不依赖仓外参考文件、开发计划或本地探测材料。

验证证据要分层理解：当前 xgg 的 help/schema/validator/projector/unit/integration test 证明命令、canonical wire、pin、序列化和静态分析，但不证明固件 executor；既有安全实机探针只证明当时目标固件上的对应观察。具体 property/event/action、时序/reset、内部状态持久性、分区型号、设备替换和恢复仍必须在目标网关按 spec、lint、日志与 readback 单独验收。
