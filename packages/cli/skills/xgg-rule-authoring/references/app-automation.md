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

名称可以用中文。示例里的 DID 和卡片 ID 全部换成发现结果。日 0 是星期日。状态卡明确支持持续时间时，可加 `durationSeconds`。需要多个独立触发入口时，把 `trigger` 写成数组，任一个触发后都会检查条件。跨午夜时段在读回时检查实际配置。用户需要手动场景时从 JSON 省略 trigger、条件和时段，改用 `xgg cloud scene create --body ./scene.json --home-id "$HOME_ID"`。要在自动化里调用该场景，动作填写 `{"sceneId":"<MANUAL_ID>"}`，再核对预览展开的实际动作。

```sh
xgg cloud automation create --home-id <HOME_ID> --body ./automation.json --dry-run
xgg cloud automation create --home-id <HOME_ID> --body ./automation.json --apply \
  --confirm-plan-id <REVIEWED_ID> --snapshots-dir ./snapshots
xgg cloud automation view <ID> --home-id <HOME_ID>
```

预览成功后让用户核对范围和动作。引用手动场景时，连同预览的 `referencedScenes` 一起审阅。应用前 CLI 会核对引用场景是否变化，变化时重新预览并确认。应用后检查 `enabled: false` 和 `definitionConfirmed`，配置证据完整并取得启用授权后才运行 `cloud automation enable <ID> --home-id <HOME_ID> --snapshots-dir ./snapshots`。写入结果未知时先读同家庭清单和详情。快照和配置确认均不替代执行日志。改名使用 `cloud device rename --home-id <HOME_ID> --did <DID> --name <NEW_NAME> --snapshots-dir ./snapshots`，确认从设备清单读回新名称。

极客版简易每日定时可以使用 `xgg rule template daily-property --body ./timer.json --base-url <URL> --dry-run`。文件包含 `id`、`name`、`at`、`actions`，每项动作为 `{"did":"<DID>","property":"on","siid":2,"value":false}`。用户确认后以 `--apply --confirm-plan-id <REVIEWED_ID>` 和快照目录保存关闭规则，再按 [极客版验收](operations.md) 校验和启用。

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
