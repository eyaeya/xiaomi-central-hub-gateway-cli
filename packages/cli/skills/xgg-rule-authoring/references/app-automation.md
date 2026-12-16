# 米家 App 自动化

局部改规则、手动场景维护、行为查重、复制、单设备执行及迁移见 [家庭运维](household.md)。自动化 patch 保留未指定区段，edit 替换完整定义。


这份指南面向只安装了 npm 版 `xgg` 与本 Skill 的 Agent。先检查 `xgg cloud automation --help`。新建语法从 `xgg 3.4.0` 起适用。编辑、改名、删除和按设备角色排障使用 `xgg 3.5.0` 或更高版本。需要填写 JSON 时，打开 [App 规则输入与示例](app-rule-schema.md)。

## 选定创建目标

已明确要用米家 App 时，复用米家账号授权，选定家庭后走本页。用户未指定侧时先看 [自动化选侧](automation-targets.md)。极客版能完整承载时优先选极客版，需要跨侧设备能力再走米极桥。

## xgg 的 App 自动化能力

下表按本 Skill 对应 CLI 的命令组织。卡片可用性以同家庭实时目录为准，米家 App 里的其他编排项可按需在 App 中处理。

| 任务 | CLI 与能力边界 |
| --- | --- |
| 发现家庭、房间和设备能力 | `cloud home list`、`cloud device list`、`cloud automation cards --did`。家庭目录用 `cards --all`，结果标注每台设备的 `catalogueSource`。区分触发、状态和动作，以及可写和只读卡。 |
| 读取 App 自动化和场景 | `cloud automation list/view`、`cloud scene list/view`。读回可包含触发、条件、否则分支、时段、循环、品类、引用、启用状态和执行位置。定位、智能感知和未建模卡片的已存定义用于排查，相应新增编排走 App。 |
| 新建自动化 | `cloud automation create`。支持单触发或多触发、定时、设备事件与持续状态、小爱语音和天气，配条件、否则分支、生效时段及筛选。 |
| 编排动作 | 支持设备卡（含已标定的厂商固定值卡）、手动场景引用、目标自动化启停、灯具与窗帘品类、通知、虚拟事件及循环。字段和组合限制见[输入参考](app-rule-schema.md)。 |
| 管理已存在的规则 | App 自动化可按 ID 查询、启停、编辑、改名和删除。已有规则的写入先确认原 ID，并查写入后读回。自动化的运行验收依赖其真实触发。 |
| 一键运行或调用另一组动作 | 手动场景用 `cloud scene create/view/run`。新建用确认计划，运行用已确认的场景 ID。 |
| 查看执行、查两侧冲突 | `cloud automation logs` 和 `automation diagnose`。按同家庭、规则 ID 和时间窗口核对来源与证据覆盖。 |
| 采集 App 画像 | `learn app plan/collect/profile` 从 App 配置、历史和用户澄清提取证据。有无网关都可独立使用。 |
| 与极客版配合 | `automation bridge plan` 生成单方向校验计划。两侧继续走各自的创建和确认流程。 |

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

查看 `planId`、`kind`、`enabled: false` 与 `definition`，其中生效窗口在 `definition.timewindow`。有品类时审阅 `categoryActions` 中的范围和推断设备名单；有启停动作时核对 `automationToggles` 的目标及状态；有循环或手动场景引用时查看 `loopActions` 或 `referencedScenes`。有通知时说明正文和触发条件。语音按 `voiceGuidance` 核对真人触发方式。有虚拟事件时核对方向及完整信号。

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

若用户只要停用草案，验收止于停用读回。测试结束或获授权要停用时，用 `xgg cloud automation disable "$RULE_ID" --home-id "$HOME_ID" --snapshots-dir "$SNAPSHOTS_DIR"` 并再次读回。品类启用前重核当前设备范围；会引起物理动作的运行按用户授权范围安排。

手动场景使用 `cloud scene create/view` 和相同的预览确认流程。文件只写 `name` 和 `actions`（`timeZone` 可选）。先预览并确认动作及作用设备，得到用户确认后再用同一文件、家庭和预览返回的 `planId` 提交。用返回的场景 ID 读回。

```bash
xgg cloud scene create --home-id "$HOME_ID" --body ./scene.json --dry-run
xgg cloud scene create --home-id "$HOME_ID" --body ./scene.json \
  --apply --confirm-plan-id "$PLAN_ID" --snapshots-dir "$SNAPSHOTS_DIR"
xgg cloud scene view "$SCENE_ID" --home-id "$HOME_ID"
```

读回场景及影响后，有运行授权才用 `xgg cloud scene run "$SCENE_ID" --home-id "$HOME_ID" --snapshots-dir "$SNAPSHOTS_DIR"`。启停流程用于自动化。

### 管理已有自动化

先按同家庭 `list` 和精确 ID `view` 确定对象，核对当前启用状态、触发和作用范围。用户确认后执行对应的 `enable` 或 `disable`，再 `view`。编辑、改名、删除分别使用自己的预览计划。

```sh
xgg cloud automation edit "$RULE_ID" --home-id "$HOME_ID" --body ./edited-rule.json --dry-run
xgg cloud automation rename "$RULE_ID" --home-id "$HOME_ID" --name "$NEW_NAME" --dry-run
xgg cloud automation delete "$RULE_ID" --home-id "$HOME_ID" --dry-run
```

- `edit` 的文件是 [完整自动化 JSON](app-rule-schema.md)，用于替换原定义。核对预览的 `before`、`definition`、影响范围和启用状态。规则 ID 保持相同。编辑已启用规则时，新定义仍处于启用状态，按线上变更向用户确认。
- `rename` 只传新名称，复核原定义、启用状态和新名称。用它保留旧卡片、规则分支和定时定义。
- `delete` 按精确 ID 永久删除。核对启用状态和 `referencedBy`，说明这是能够解析出的引用。用户确认删除后再提交，快照用于核对原定义，删除后重新创建会取得新的 ID。

从 3.5.1 起，改名前要能读到非空触发和主动作。如果详情缺失，先按原 ID 重查。限定房间的品类动作遇到归属冲突时，核对 `cloud home list` 与该家庭的设备清单，待归属明确后重新预览。保留用户指定房间，禁止扩大为全屋。升级后旧计划若失效，重新预览并请用户确认。

取得该操作专属的 `planId` 后，在**同一条命令**上把 `--dry-run` 换成 `--apply --confirm-plan-id "$PLAN_ID" --snapshots-dir "$SNAPSHOTS_DIR"`。编辑和改名完成时核对 `status: "readback"` 及原 ID。实际改动还要核对 `definitionConfirmed: true`，再按 `view` 检查定义或名称。将工作日改为每天时，逐个检查定时或日出日落触发的 `extra_json.filter` 及 `timewindow.filter`，确认应移除的限制已清空。遇到 `NOT_CONFIRMED` 时先读回，禁止自动重发。删除用 `deleted: true` 和成功列表查询中的精确 ID 缺失验收。若回执未确认，先查原 ID 与家庭清单，再决定后续操作。

## 读取与排障

```sh
xgg cloud automation list --home-id "$HOME_ID"
xgg cloud automation view "$RULE_ID" --home-id "$HOME_ID"
xgg cloud scene view "$SCENE_ID" --home-id "$HOME_ID"
xgg cloud automation logs --home-id "$HOME_ID" --scene-id "$RULE_ID" --since "$TEST_START"
xgg automation diagnose --home-id "$HOME_ID" --name "$RULE_NAME" --since "$TEST_START"
```

`TEST_START` 用 ISO 时间或秒级 Unix 时间。App 日志可加 `--until "$TEST_END"`、`--device "$DID"` 或 `--max-pages <页数>`。分开读 `records`、`unmatchedCandidates`、`gaps` 和可能出现的 `continuations`。覆盖不完整时先缩小到相关设备和已知发生时段，再按需要调整页数。缺口与未匹配记录要在结论中保留。

按 `--scene-id` 查日志时，即使 `records` 为空，也要检查 `unmatchedCandidates`。米家可能把舍入后的规则 ID 作为字符串返回，运行线索可能只在候选中。用 `automation diagnose` 时同样检查 `app.history.unmatchedCandidates`。结合时刻、名称和动作核对，向用户说明归属待确认，避免把空列表解释为未执行。

`diagnose` 用 `--rule-id "$RULE_ID"` 按精确 ID 找，或用 `--name "$RULE_NAME"` 查名称。查某台设备时，先用所选家庭的 `cloud device list` 和极客版 `device list` 核对 DID，再运行 `xgg automation diagnose --home-id "$HOME_ID" --device "$DID"`。要指定已核实中枢，传 `--gateway-did`，并复用实际管理地址及自定义会话文件。

先看 `app.available`、`gateway.available` 和查询覆盖，再看 `rows[].deviceMatches`。App 会说明设备是触发、条件还是动作目标，以及是直接命中、经手动场景、经同家庭设备组，还是两者都有。极客版区分监听、主动查询和动作。只有双方定义写的是同一精确动作 DID，才列入 `overlappingDeviceIds`。设备组命中证明配置关联，运行用日志或设备直读验收。

检查 `app.configurationCoverage.issueCounts`、`groupMembership` 和网关 `inspected/candidates`。品类、未知卡片、未读详情可能限制覆盖。结果为空且覆盖不足时，按名称或 ID 复查目标定义。排查换设备时，先把相关规则及手动场景列给用户，再逐条核对替代设备的规格和 App 卡片。`--since` 加入运行证据。按设备过滤时，App 历史查询仍以所选 DID 为范围。

读定义时先看 `scene.structure` 的触发、条件和两个分支，再看 `references`、`issues`。手动场景引用可展开实际动作设备，缺失、循环或未知卡片会留下证据提示。自动化开关只启用或停用目标规则。读到 `unverified` 时保留原值并说明读回边界。定位、天气及带账号信息的智能感知标识可能含 `redacted`。

`view` 的执行位置在 `scene.execution`，启停命令放在结果顶层 `execution`，即使 `changed: false` 也会返回已读取的执行位置。新建停用规则可能为 `unmatched`，即尚未匹配。米家启用、保存时会重新判定；重新判定可在 App 保存，或按授权停用后再启用。规则被存为本地时仍可能有个别动作依赖云端。遇到字段缺失或未知值时写明读回范围。

向用户分别报告配置读回、启停状态与运行证据。用 App 日志和获准的测试输入核对触发与分支，再用 `cloud device get --source device` 之类的可用直读证明设备动作，通知动作可用可归属日志核对，手机投递由实际收件确认。配置通过、`evidence: "stored-metadata"` 与空日志各有其证据边界。

设备改名用 `xgg cloud device rename --home-id "$HOME_ID" --did "$DID" --name "$NEW_NAME" --snapshots-dir "$SNAPSHOTS_DIR"`，应用后核对设备清单。极客版的每日属性模板走 [极客版计划与验收](operations.md)，命令为 `xgg rule template daily-property --body ./timer.json --base-url "$GATEWAY_URL" --dry-run`。模板 JSON 包含 `id`、`name`、`at` 与 `actions`。每项动作填写 `did`、`property`、`value` 和可选的 `siid`，例如 `{"did":"<DID>","property":"on","siid":2,"value":false}`。按该网关实时规格选择属性和值。

### 核验天气触发器

- 日出、日落已在真实时刻触发。零偏移样本中，中枢本地执行的日出、日落各 2 次，云端执行的日落 1 次。读取规则定义的存储格式时，`value_json` 中的 cron 仅占位。
- 同一日落条件在云端和中枢的触发时刻可能相差约两分钟。一次实测云端早 2 分 04 秒。App 的 `offset` 单位为秒，当前写入固定为 0。仅在中枢本地日落样本中验证过正偏移 196 秒。
- `create` 返回的 `runtimeVerified: false` 说明这次创建只核对了配置。要确认新规则实际运行，获授权启用后，在对应时段用 `xgg cloud automation logs` 查执行记录，或读回设备状态。
- 温度、湿度、空气质量三种阈值触发器尚缺运行证据。启用后按上述方法核验，尤其要区分同一规则中的多个触发源。节假日筛选下的日出也待验证。

## App 画像

```sh
xgg learn app plan --home-id "$HOME_ID" --study-dir "$APP_STUDY_DIR" \
  --since "$STUDY_START" --until "$STUDY_END" --time-zone Asia/Shanghai
xgg learn app collect --study-dir "$APP_STUDY_DIR" --plan-id "$APP_STUDY_PLAN_ID"
xgg learn app profile --study-dir "$APP_STUDY_DIR"
```

先设置私有的 `APP_STUDY_DIR` 和用户要审阅的历史时间窗（ISO 或秒级 Unix 时间）。在 `plan` 返回的 `plan` 中核对家庭、时间窗和设备范围，用户确认后取其中的 `plan.planId` 作为 `APP_STUDY_PLAN_ID`，再运行 `collect`。看 `collect` 的 `added`、`gaps` 和 `scannedThrough`，最后读 `profile.coverage`、`profile.gaps` 与 `profile.observedExecutions`。可用 `--device`、`--exclude-device`、`--exclude-room` 管理范围。采集重叠边界会去重，达到页数限额后用同一计划继续采集，命令会按设备批次接续未读页。页面饱和和权限错误进缺口。画像只收录能确认落在已审阅设备范围内的配置与动作明细。解读时区分配置意图、规则执行记录与用户澄清。定时规则反复运行不会自行证明人的生活习惯。可用 `--clarifications <FILE>` 输入用户确认的 JSON 数组，每项有秒级 `time`、`statement` 和可选 `sceneId`。目录设为 Git 忽略或置于工作树外。已有极客版画像可按 [极客版画像流程](habit-learning.md) 合并同家庭证据。在网关画像的完整 `learn profile` 命令中添加 `--app-study-dir "$APP_STUDY_DIR" --app-gateway-did "$GATEWAY_DID"`，并保留网关侧工作目录、会话及原有证据门槛。

## 米极桥

App 与极客版之间需要传事件时，读 [米极桥双向配置与验收](miji-bridge.md)。示例分别使用 App 手动场景发送和极客版虚拟动作发送。
