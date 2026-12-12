# 米家 App 自动化

这份指南面向只安装了 npm 版 `xgg` 与本 Skill 的 Agent。以下 App 写入能力以 `xgg 3.4.0` 为准。需要填写 JSON 时，打开 [App 规则输入与示例](app-rule-schema.md)。

## 选定创建目标

用户明确指定米家 App 时直接走此流程，复用米家账号授权即可。混合任务先分别确认两侧用途。用户未指定时，先选定家庭，再运行 `xgg automation recommend --home-id "$HOME_ID"`。有已验证极客版时优先推荐极客版，确认未发现候选时推荐 App。中枢不可达、候选不唯一或发现不完整时，说明证据并确认目标。若已知需要同时使用两侧，按 [米极桥](miji-bridge.md) 从同家庭设备清单对照开始。

| 用户意图 | CLI 入口 |
| --- | --- |
| 自动在定时、设备事件、持续状态、语音或天气变化后运行 | `cloud automation create`。支持条件、否则分支、生效窗口及多触发器。 |
| 一键运行、由另一规则调用的一组动作 | `cloud scene create`。已有手动场景用 `cloud scene list/view/run` 查阅或运行。 |
| 查看规则、切换已有 App 规则的启用状态 | 同家庭用 `cloud automation list/view/enable/disable`。编辑已有定义与删除由米家 App 处理。 |
| 了解设备可用卡片 | `cloud automation cards --did "$DID"`。用 `--all` 浏览同家庭目录。 |
| 查两侧定义和近期执行，或采集 App 画像 | `automation diagnose`、`cloud automation logs`、`learn app`。 |

## 写米家 App 规则

### 1. 授权、锁定家庭和标识

```sh
xgg --version
xgg cloud status
xgg cloud home list
```

`cloud status` 的 `authenticated: true` 表示可复用现有米家授权。需要新授权时按 [扫码流程](cloud-workflows.md) 走 `cloud login --wait`，边等边展示返回的二维码，等确认成功再查询家庭。同名家庭或设备用房间、型号和归属进一步核对。Agent 从 `homes[].id` 取得 `HOME_ID`，按字符串保留标识。房间和设备标识分别来自该家庭的 `roomlist[].id` 与设备清单的 `devices[].did`。

```sh
xgg cloud device list --home-id "$HOME_ID"
xgg cloud automation cards --home-id "$HOME_ID" --did "$DID"
xgg cloud automation list --home-id "$HOME_ID"
xgg cloud scene list --home-id "$HOME_ID"
```

按需求执行查询。定时、通知、语音和天气本身可直接用对应 JSON。设备卡从该 DID 的 `triggers`、`conditions` 或 `actions` 精确选取。自动化 ID 取 `automations[].id`，手动场景 ID 从 `cloud scene list` 的 `scenes[].scene_id` 查询。品类动作若限定房间，从选定家庭的房间清单取精确房间 ID。浏览可先用 `cards --all`，落实到输入文件前，对用于写入的每台设备用 `--did` 核对一次。几个动作可以用同一设备的不同卡。

### 2. 用严格 JSON 组装并预览

先复述触发、触发后要检查的条件、主分支和否则分支、时间窗口以及设备影响。把 [输入字段与完整示例](app-rule-schema.md) 改成实际的 `./automation.json`。输入文件使用 `did` 配目标角色的 `cardId`；固件字段与 `view` 结果用于诊断。记录所选家庭、目标侧和规则名。

```sh
xgg cloud automation create --home-id "$HOME_ID" --body ./automation.json --dry-run
```

查看 `planId`、`kind`、`enabled: false` 与 `definition`，其中生效窗口在 `definition.timewindow`。有品类时审阅 `categoryActions` 中的范围和推断设备名单；有启停动作时核对 `automationToggles` 的目标及状态；有循环或手动场景引用时查看 `loopActions` 或 `referencedScenes`。有通知时说明正文和触发条件。有虚拟事件时核对方向及完整信号。

将自然语言预览交给用户，确认家庭、App 目标、触发、条件、各分支的动作、影响范围和停用创建状态。把用户确认的这一份 `planId` 作为 `PLAN_ID`。

### 3. 按确认计划保存，读回后按授权启停

```sh
export XGG_AGENT_MODE=1
xgg cloud automation create --home-id "$HOME_ID" --body ./automation.json --apply \
  --confirm-plan-id "$PLAN_ID" --snapshots-dir "$SNAPSHOTS_DIR"
xgg cloud automation view "$RULE_ID" --home-id "$HOME_ID"
```

先设置私有的 `SNAPSHOTS_DIR`，用用户审阅的同一份输入、家庭和选项提交。`RULE_ID` 取创建结果的 `sceneId`。用 `status: "readback"`、`definitionConfirmed: true`、`enabled: false` 及 `view` 的结构和 `scene.definition.timewindow` 核对保存结果。配置未确认的规则保持停用。应用和启用前复看设备在线状态与目标规则当前状态，尤其是这些读数变化会影响用户选择时。输入、卡片、引用或设备范围变化导致计划失效时，刷新相关查询、重新预览并确认。结果未知或配置未确认时，按同家庭列表和详情核对是否已有同名规则，再决定后续动作。避免盲目重复提交。

授权启用后再操作，之后读回：

```sh
xgg cloud automation enable "$RULE_ID" --home-id "$HOME_ID" --snapshots-dir "$SNAPSHOTS_DIR"
xgg cloud automation view "$RULE_ID" --home-id "$HOME_ID"
```

若用户只要停用草案，验收止于停用读回。测试结束或获授权要停用时，用 `cloud automation disable "$RULE_ID" --home-id "$HOME_ID" --snapshots-dir "$SNAPSHOTS_DIR"` 并再次读回。品类启用前重核当前设备范围；会引起物理动作的运行按用户授权范围安排。

手动场景用相同流程，将 `cloud automation create/view` 改成 `cloud scene create/view`，文件只写 `name` 和 `actions`（`timeZone` 可选）。有明确运行授权时，用 `xgg cloud scene run "$SCENE_ID" --home-id "$HOME_ID" --snapshots-dir "$SNAPSHOTS_DIR"`。

## 读取与排障

```sh
xgg cloud automation list --home-id "$HOME_ID"
xgg cloud automation view "$RULE_ID" --home-id "$HOME_ID"
xgg cloud scene view "$SCENE_ID" --home-id "$HOME_ID"
xgg cloud automation logs --home-id "$HOME_ID" --scene-id "$RULE_ID" --since "$TEST_START"
xgg automation diagnose --home-id "$HOME_ID" --name "$RULE_NAME" --since "$TEST_START"
```

`TEST_START` 用 ISO 时间或秒级 Unix 时间。日志可加 `--device "$DID"` 缩小范围。读日志时核对 `records`、`unmatchedCandidates` 和 `gaps`，归属不确定或缺页时如实报告。规则名重合时用来源和精确 ID 区分。

读定义时先看 `scene.structure` 的触发、条件和两个分支，再看 `references`、`issues`。手动场景引用可展开实际动作设备，缺失、循环或未知卡片会留下证据提示。自动化开关只启用或停用目标规则。读到 `unverified` 时保留原值并说明读回边界。定位、天气及带账号信息的智能感知标识可能含 `redacted`。

`view` 的执行位置在 `scene.execution`，启停命令放在结果顶层 `execution`，即使 `changed: false` 也会返回已读取的执行位置。新建停用规则可能为 `unmatched`，即尚未匹配。米家启用、保存时会重新判定；重新判定可在 App 保存，或按授权停用后再启用。规则被存为本地时仍可能有个别动作依赖云端。遇到字段缺失或未知值时写明读回范围。

向用户分别报告配置读回、启停状态与运行证据。用 App 日志和获准的测试输入核对触发与分支，再用 `cloud device get --source device` 之类的可用直读证明设备动作，通知动作可用可归属日志核对，手机投递由实际收件确认。配置通过、`evidence: "stored-metadata"` 与空日志各有其证据边界。

设备改名用 `cloud device rename --home-id "$HOME_ID" --did "$DID" --name "$NEW_NAME" --snapshots-dir "$SNAPSHOTS_DIR"`，应用后核对设备清单。极客版的每日属性模板走 [极客版计划与验收](operations.md)，命令为 `xgg rule template daily-property --body ./timer.json --base-url "$GATEWAY_URL" --dry-run`。

## 无中枢的 App 画像

```sh
xgg learn app plan --home-id <HOME_ID> --study-dir <PRIVATE_PATH> \
  --since <ISO_START> --until <ISO_END> --time-zone Asia/Shanghai
xgg learn app collect --study-dir <PRIVATE_PATH> --plan-id <REVIEWED_ID>
xgg learn app profile --study-dir <PRIVATE_PATH>
```

先让用户核对时间窗和设备范围。可用 `--device`、`--exclude-device`、`--exclude-room` 管理范围。采集重叠边界会去重，达到页数限额后用同一计划继续采集，命令会按设备批次接续未读页。页面饱和和权限错误进缺口。画像只收录能确认落在已审阅设备范围内的配置与动作明细。解读时区分配置意图、规则执行记录与用户澄清。定时规则反复运行不会自行证明人的生活习惯。可用 `--clarifications <FILE>` 输入用户确认的 JSON 数组，每项有秒级 `time`、`statement` 和可选 `sceneId`。目录设为 Git 忽略或置于工作树外。已有极客版画像可通过 `learn profile --app-study-dir <PRIVATE_PATH> --app-gateway-did <DID>` 合并同家庭的 App 补充证据，极客版既有证据门槛保持适用。

## 米极桥

App 与极客版之间需要传事件时，读 [米极桥双向配置与验收](miji-bridge.md)。示例分别使用 App 手动场景发送和极客版虚拟动作发送。
