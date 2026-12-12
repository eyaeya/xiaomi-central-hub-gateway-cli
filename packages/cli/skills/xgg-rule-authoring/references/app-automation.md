# 米家 App 自动化与极客版

## 选定创建目标

先通过现有米家扫码流程授权，再用 `xgg cloud home list` 选择一个家庭。运行：

```sh
xgg automation recommend --home-id <HOME_ID>
xgg automation recommend --home-id <HOME_ID> --target app
xgg cloud gateway discover --home-id <HOME_ID>
xgg cloud gateway discover --lan-cidr <DIRECT_PRIVATE_IPV4_CIDR> --port <MANAGEMENT_PORT>
```

有已验证的极客版时默认推荐极客版，家庭中未发现候选时推荐 App。检测不完整时说明当前证据，询问用户要选哪一侧。用户指定目标后沿用其选择。首次写入前说明家庭、目标侧、触发、动作和启用状态，请用户确认一次。极客版登录遵循 [网关定位](gateway-discovery.md)，App 规则直接用米家授权。多网关时用户选定 DID 和地址。只有用户明确选择局域网探查范围时使用 `discover --lan-cidr <CIDR>`。云端取址或授权不可用时可仅传网段，结果只证明可访问的极客版网页，继续操作前仍需确认目标设备。

## 读取与排障

```sh
xgg cloud automation list --home-id <HOME_ID>
xgg cloud automation view <ID> --home-id <HOME_ID>
xgg cloud scene view <ID> --home-id <HOME_ID>
xgg cloud automation logs --home-id <HOME_ID> --device <DID> --since <ISO_TIMESTAMP>
xgg automation diagnose --home-id <HOME_ID> --name <NAME> --since <ISO_TIMESTAMP>
```

用户只说「米家自动化」，先查两侧定义，再定位到具体 ID。App 详情里的手动场景引用可展开实际动作设备，遇到缺失、循环或不认识的卡片展示相应状态。两侧可能同时控制同一设备，查询结果用来源与 ID 消歧。App 日志覆盖所选设备和时间，App 执行回执、极客版节点和边日志、设备实测各自给出证据。空日志和查询缺口不能证明规则没有执行。

### 解读本地执行卡片

支持本阶段读侧的 CLI 会在 `scene.structure` 中列出触发、条件、主分支和否则分支。解释结果时按以下顺序核对：

1. 看 `triggers` 和 `conditions`。设备触发和条件分开解释，`durationSeconds` 表示状态维持时长。语音识别词、天气阈值、星期和法定节假日筛选各自来自对应卡片。定位、天气及含账号信息的智能感知标识会带 `redacted`，把这些信息留在米家。
2. 看 `actions` 和 `elseActions`。循环成员已经按 `cycleId` 归并，`count: -1` 表示一直循环。看到 `unverified` 时保留服务端读数，解释时说明该值尚未标定。品类动作先确认房间或全屋范围，有 `category-scope-unresolved` 时暂时无法从定义确定所有受影响设备。厂商卡片标为 `vendor`。
3. 看 `references`。自动化开关的 `operation` 是启用或停用目标规则。要立即执行一组动作，检查手动场景引用及其设备展开。
4. 看 `execution.location`。`view` 把它放在 `scene.execution`，`enable` 和 `disable` 把同一结构放在结果顶层。状态已经符合请求时，`changed: false` 也会带回已读取的执行位置。

### 启停与执行位置

- `unmatched` 是推断的尚未匹配。创建为停用，且创建和更新时间相同的云端初值可能显示此状态。
- 服务端在启用和每次保存时重新判定。用户需要重新判定时，可在米家 App 保存，或按授权停用后再启用。再次启用一条已经启用的规则只返回当前读数。
- 存为本地表示规则的存储位置，单个动作仍可能依赖云端。实测含循环头的规则即使包含单独使用时属于云端的品类动作或自动化开关，也存为本地。
- `evidence: "stored-metadata"` 表示规则定义的存储格式证据。判断规则是否触发、动作是否成功及是否可离线执行时，查看运行日志和设备状态读回。

编写规则前检查当前 CLI 的 `cards` 和 `create --help`。循环和品类结构可用于读取存量定义。

## 写米家 App 规则

先读 `xgg cloud automation cards --home-id <HOME_ID> --did <DID>`。米家 App 可以选择的卡片与 MIoT 设备直控能力有各自的目录。用此命令返回的 `cardId`，每笔写入会重查卡片。用 JSON 文件提供 `name`、`trigger`、`actions`，可选 `conditions`、`conditionMode`、`elseActions`、`activeWindow` 和 `timeZone`。

```json
{
  "name": "每日定时示例",
  "trigger": {"type": "daily", "at": "22:00"},
  "actions": [{"did": "<DID>", "cardId": "<ACTION_CARD_ID>"}]
}
```

最短路径：`cloud home list` 定家庭，`cloud device list --home-id "$HOME_ID"` 定 DID，逐设备读 `cloud automation cards`。在结果中从 `triggers` 选「当……时」，从 `conditions` 选触发后要检查的状态，从 `actions` 选设备动作。以卡片返回的值格式、范围和步长填参。固定卡省略 `value`，可调属性用 `value`，动作参数按目录顺序填 `inputs`，延迟用 `delaySeconds`。

卡片目录的 `dialect: "vendor"` 表示厂商指令或旧版输入卡。在 `parameterized: false` 的厂商固定值动作和命名事件中，沿用目录返回的 `{did, cardId}`。固定值由服务端目录决定，省略 `value` 和 `inputs`，用另一张目录卡选择不同的固定操作。`parameterized: true` 的卡只能用来识别能力。旧版命名属性、未标定的参数插件与标准多属性卡都可能出现在这一档。

例如「无线开关单击时开启一盏灯」，先分别从开关的 `triggers` 和灯的 `actions` 核对卡片及固定操作，再写：

```json
{
  "name": "单击开启照明",
  "trigger": {"type": "device", "did": "<BUTTON_DID>", "cardId": "<NAMED_EVENT_CARD_ID>"},
  "actions": [{"did": "<LIGHT_DID>", "cardId": "<FIXED_ON_CARD_ID>"}]
}
```

厂商动作应用后，用 `cloud automation view` 核对 `protocol_type`、`id`、`sa_id`、命令和值，并确认规则处于停用。Agent 获准运行实机照明测试时，应先用设备直读记录原状态，核对触发与设备变化，随后停用测试规则，恢复原状态并再次直读。

例如「温度超过 28 度且窗户关闭时开风扇，否则关风扇，只在工作日晚间运行」：

```json
{
  "name": "夜间按温度控制风扇",
  "timeZone": "Asia/Shanghai",
  "trigger": {"type":"device","did":"<SENSOR_DID>","cardId":"<ABOVE_THRESHOLD_TRIGGER>","value":28},
  "conditions": [{"did":"<WINDOW_DID>","cardId":"<WINDOW_CLOSED_CONDITION>"}],
  "conditionMode": "all",
  "actions": [{"did":"<FAN_DID>","cardId":"<TURN_ON_ACTION>"}],
  "elseActions": [{"did":"<FAN_DID>","cardId":"<TURN_OFF_ACTION>"}],
  "activeWindow": {"from":"20:00","to":"23:00","weekdays":[1,2,3,4,5]}
}
```

名称可以用中文。示例里的 DID 和卡片 ID 全部换成发现结果。日 0 是星期日。触发卡或条件卡显示 `sustained: true` 时可加 `durationSeconds`，取 60–86340 秒之间 60 的倍数。省略该字段表示不设置持续时间。需要多个独立触发入口时，把 `trigger` 写成数组，任一个触发后都会检查条件。跨午夜时段在读回时检查实际配置。用户需要手动场景时从 JSON 省略 trigger、条件和时段，改用 `xgg cloud scene create --body ./scene.json --home-id "$HOME_ID"`。要在自动化里调用该场景，动作填写 `{"sceneId":"<MANUAL_ID>"}`，再核对预览展开的实际动作。

例如「温度条件持续 2 分钟后开启同家庭中的排风规则」，先从 `cards` 找支持状态维持的设备触发卡，从 `cloud automation list --home-id "$HOME_ID"` 定位目标自动化，再填写：

```json
{
  "name": "温度持续后开启排风规则",
  "trigger": {"type": "device", "did": "<SENSOR_DID>", "cardId": "<SUSTAINED_TRIGGER_ID>", "value": 28, "durationSeconds": 120},
  "actions": [{"automationId": "<APP_AUTOMATION_ID>", "setEnabled": true}]
}
```

`setEnabled: true` 开启目标并等待该规则自己的触发。要关闭它填 `false`，要立即运行一组动作请选择手动场景引用。核对预览中的 `automationToggles`，特别是目标名称、当前状态、动作后的状态和分支。看到 `disables-enabled-automation` 时，把将关闭的规则纳入本次用户确认。

```sh
xgg cloud automation create --home-id <HOME_ID> --body ./automation.json --dry-run
xgg cloud automation create --home-id <HOME_ID> --body ./automation.json --apply \
  --confirm-plan-id <REVIEWED_ID> --snapshots-dir ./snapshots
xgg cloud automation view <ID> --home-id <HOME_ID>
```

预览成功后让用户核对范围和动作。引用手动场景时，连同预览的 `referencedScenes` 一起审阅。应用前 CLI 会核对引用场景是否变化，变化时重新预览并确认。应用后检查 `enabled: false` 和 `definitionConfirmed`，配置证据完整并取得启用授权后才运行 `cloud automation enable <ID> --home-id <HOME_ID> --snapshots-dir ./snapshots`。写入结果未知时先读同家庭清单和详情。快照和配置确认均不替代执行日志。改名使用 `cloud device rename --home-id <HOME_ID> --did <DID> --name <NEW_NAME> --snapshots-dir ./snapshots`，确认从设备清单读回新名称。

极客版简易每日定时可以使用 `xgg rule template daily-property --body ./timer.json --base-url <URL> --dry-run`。文件包含 `id`、`name`、`at`、`actions`，每项动作为 `{"did":"<DID>","property":"on","siid":2,"value":false}`。用户确认后以 `--apply --confirm-plan-id <REVIEWED_ID>` 和快照目录保存关闭规则，再按 [极客版验收](operations.md) 校验和启用。

### 灯具与窗帘品类动作

把 `category` 放在 `actions` 或 `elseActions`。例如关闭一个房间的照明：

```json
{"category": {"commandType": "light-close", "roomId": "<ROOM_ID>"}}
```

从 `xgg cloud home list` 核对家庭和房间。省略 `roomId` 表示全屋。`light-open` 可带 `subCommands`，例如 `[{"commandType":"light-color","value":4500},{"commandType":"light-brightness","value":50}]`。色温按正整百 K，亮度为 0–100 的整数百分比。`curtain-position` 填直接参数 `value`，范围同为 0–100。`light-close`、`curtain-open` 和 `curtain-close` 省略两种参数。

必须从 `--dry-run` 取出 `categoryActions` 给用户核对。逐项显示房间或全屋、命令、设备名单与在线状态，说明 `evidence: "inferred"` 表示按设备类型和房间归属推断。空名单只反映当前目录推断。套用旧计划时若范围已变，重新预览并确认。实际启用前再次核对当前房间与可能受影响的设备，尤其是全屋动作。

### 核对灯具的色温范围

2700–6500 K 是常见范围。用 `xgg cloud device spec --home-id "$HOME_ID" --did "$DID"` 查看每盏灯的可写色温属性、`valueRange` 和步长。单设备选择符合该台规格的值。品类开灯先查看预览的推断设备名单，再逐台查规格；所有目标都支持时，选落在共同范围及步长内的正整百 K。遇到越界、缺少可写色温或规格范围未知，向用户指出哪台设备及具体限制，取得新的温度选择或使用已确认的单设备动作。说明用户原先要求的色温和最终确认的值。

品类预览通过表示输入可编码。2600 K 或 6600 K 可以通过正整百 K 的输入校验，设备是否能调到对应色温要结合实时规格和实际读回。

### 编写 App 循环

循环只放在 App 自动化的主分支。用 `cards` 查成员设备动作后，可以按下面的形态编写：

```json
{
  "name": "循环发送测试信号",
  "trigger": {"type": "daily", "at": "07:00"},
  "actions": [
    {
      "loop": {"intervalMinutes": 1, "count": 3},
      "actions": [{"did": "<DID>", "cardId": "<ACTION_CARD_ID>", "inputs": ["<SIGNAL>"], "delaySeconds": 5}]
    }
  ]
}
```

间隔为 1–1439 整分钟，有限次数为 1–20。成员只用设备动作，每组最多 16 张，延时逐成员设置。一条规则可放多个循环。预览时核对 `loopActions` 的次数、间隔、成员设备、卡片和延时。应用后先核对停用及 `definitionConfirmed`，再用 `cloud automation view` 检查归并到各 `cycleId` 下的动作。

持续循环用 `count: -1`。先让用户确认持续产生的动作和停止计划，再给预览与应用各加 `--allow-unbounded-loop`。按授权用停用或删除收尾，并通过日志或接收端确认动作已经停止。读取到的本地执行位置表示规则的存储判定。

### 通知、日历、语音和天气

- 添加 `{"notify":{"text":"通知正文"},"delaySeconds":5}` 可让规则发送手机通知。写前确认通知文本、触发条件和启用状态。自动化主分支及否则分支可用。
- 定时触发的 `weekdays` 和 `holidayFilter` 二选一。法定工作日为 `cn_workday`，法定节假日为 `cn_freeday`。全天或自定义时段可配节假日。生效时段的白天 `daytime`、夜间 `night` 预设单独使用。
- 小爱语音用 `{"type":"voice","phrase":"验证本地排程"}`。使用常见词，运行验证用真人讲话。
- 日落示例为 `{"type":"weather","weather":{"event":"sunset","weekdays":[2,4]}}`。温度示例为 `{"type":"weather","weather":{"event":"temperature","direction":"rises-to","threshold":28}}`。天气位置由 CLI 从已选家庭读取，无须用户提供。日出日落先报配置读回，有真实时刻的日志或接收状态才报告运行已经验证。
- 用 `xgg cloud automation cards --home-id "$HOME_ID" --all` 浏览家庭目录。计划写入时继续使用单设备 `--did` 核对具体卡片。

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
