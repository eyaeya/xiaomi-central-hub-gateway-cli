# 米家 App 自动化

用户选侧与极客版优先策略见 [随包自动化选侧指南](../../skills/xgg-rule-authoring/references/automation-targets.md)。
CLI 的用户输入语法和完整示例见 [随包 App 规则输入参考](../../skills/xgg-rule-authoring/references/app-rule-schema.md)。

HTTPS 与米家授权沿用 [cloud.md](cloud.md)。下面接口均在明确选定的家庭内调用，读写动作使用各自的确认规则。响应 schema 见 `schemas/cloud-app.ts`，脱敏 synthetic 样本见 `fixtures/responses/cloud-app/`，由 `cloud-app.test.ts` 逐项注册。

| POST 路径 | 请求要点 | 响应契约 |
| --- | --- | --- |
| `AppSceneService/GetSimpleSceneList` | `app_version: 20`、`get_type: 2`、家庭和所有者 ID | `AppSceneList` / list |
| `AppSceneService/GetSceneList` | 同上，按 scene ID 合并分类和详情 | `AppSceneDetails` / details |
| `AppSceneService/GetSceneTCAConfigV3` | `app_version: 13`、家庭和设备列表、游标 | `AppTca` / tca |
| `/scene/history` | `did` 列表、`command: history`、秒级 `timestamp`、`limit ≤ 50`、`combine: 1` | `AppHistory` / history |
| `AppSceneService/Edit` | 新建用 `scene_id: "0"` 及停用初值。编辑、改名用已有 ID 和完整定义，原启停状态保留 | `AppSceneAck` / edit |
| `AppSceneService/Delete` | `app_version: 14`、精确 `scene_id`、`home_id`、`owner_uid` | `AppSceneDeleteAck` / delete，最终以两份读回的精确缺失确认 |
| `AppSceneService/SetSceneStatus` | `app_version: 14`、用户家庭、目标 ID、一致的 `enable` 与 `status` | `AppSceneStatusAck` / status |
| `/device/rename` | `did`、`newName`、`is_group: false`、`app_version: 1` | `AppRenameAck` / rename |

`AppSceneService` 的完整前缀是 `/appgateway/miot/appsceneservice/AppSceneService/`。版本用于 App 查询协议。既有 `cloud scene list|run` 的手动场景契约保留。App 规则通过 scene ID 和家庭 ID 关联，无法解释的定义按部分结果展示。引用其他手动场景时，结果展开实际控制设备并报告缺失、循环和展开上限。

### 读取本地执行卡片

`automation diagnose --device <DID>` 用精确 DID 查找已识别的设备参与角色。App 区分触发、条件、直接动作和经手动场景的动作，极客版区分监听、查询和动作。App 通过同家庭设备清单的显式成员关系补充一层设备组命中。品类作用、未知卡片、未读详情和未取得的组成员关系都可能留下覆盖缺口。具体证据看 `configurationCoverage`、规则的 `issues` 和 `deviceMatches`。日志窗沿用所选 DID 的分页范围。 `overlappingDeviceIds` 只对照两侧配置中同一精确动作 DID。

`GetSceneList` 的详情段接受对象或 JSON 字符串。详情输出保留原有 `scene.definition` 投影，并在 `scene.structure` 中分别列出 `triggers`、`conditions`、`actions` 和 `elseActions`。以下载荷契约与 `details-local-cards-synthetic.json` 一起验收。

| 动作 | 读取规则 |
| --- | --- |
| 设备和通知 | `type: 0` 的厂商和 MIoT 动作分别标为 `vendor` 和 `miot`。`type: 1` 保留通知标题、正文和延时。 |
| 手动场景 | `type: 2` 解析同家庭的手动场景，展开设备并检查调用环。 |
| 自动化开关 | `type: 3` 以载荷中的 `scene_id`、`enable` 和 `delay_time` 为准。引用只解析同家庭的自动化，带 `operation`。允许自开关和相互开关。 |
| 品类快捷开关 | `type: 4` 读取 `special_command`、房间、子命令以及直接参数。未标定的命令值保留并标为 `unverified`。受影响设备在定义中无法确定时报告 `category-scope-unresolved`，画像沿用保守覆盖判定。 |
| 循环 | `type: 101` 读取正整数 `cycle_id`、分钟间隔和次数，`-1` 表示一直循环。次数、间隔或头部延时超出标定值时原样读取并标记 `unverified`。在各自分支内按 `cycle_id` 归并成员。循环头 ID 重复、找不到归属和嵌套分别报告问题。 |

触发源摘要区分标准设备、旧版设备、智能感知、定时、手动、语音、天气和定位。语音保留识别词，定时和天气保留节假日筛选。天气摘要的 `weekdays` 取自 `extra_json.wday`，0 为周日。定位隐藏整个 `extra_json`，天气的 `extra_json` 只保留偏移量、星期和筛选。两者带 `redacted` 标记。智能感知设备标识含账号 UID，投影会省略标识并标记脱敏。

`scene.execution` 存在时标注 `evidence: "stored-metadata"`。服务端 `type: 1` 是 `local`，`executorDid` 来自 `local_dev`。`type: 0` 是 `cloud`，其中停用且创建时间等于更新时间时显示推断状态 `unmatched`。旧响应缺少可识别的 `type` 时省略该段。实际触发、动作效果与各动作的离线可用性需要运行证据。

`cloud automation enable` 和 `disable` 在结果顶层返回同形的 `execution`。状态变更时使用写后读回，状态已符合时使用写前读取并返回 `changed: false`，读回无法确认状态时继续返回 `NOT_CONFIRMED`。服务端在启用和保存时重新判定。需要重新判定时，可以在米家 App 保存，或停用后再启用。存为本地表示规则的存储位置。已观测到含循环头的规则即使同时含品类或自动化开关动作也存为本地，单个动作仍可能依赖云端。

`tca-vendor-cards-synthetic.json` 记录 `GetSceneTCAConfigV3` 中的厂商固定值、命名事件和只读参数卡。协议 1 的动作及输入信封由 `AppTcaVendorAction` 和 `AppTcaVendorInput` 验证。

### 设备卡片目录

每个动作、触发和条件条目带有 `dialect: "miot" | "vendor"` 与 `parameterized`。后者为 `true` 时是只读卡，写入将拒绝。厂商动作只有目录明确给出标量或 `null`，且没有插件、动态属性或不透明附加参数时才可写；例外是已验证的厂商音箱播报卡（`plug_id: "action_tts"`）：`command: "tts"` 且目录 `value: null` 编码为 `value: [text]`，`command: "tts" | "act_player_tts"` 且目录 `value` 为非空占位串时编码为 `value: text` 并保留 `plug_id: "action_tts"`。命名事件只允许目录声明的 `value_type: 5` 和空串值。命名属性的值域未标定，保留为只读。

沿用 `{did, cardId}`，写厂商固定值卡时使用目录值；写厂商音箱播报卡时传入 `inputs: ["播报内容"]`（去空白非空，上限 500 字符）。动作编码保留 `protocol_type: 1` 和 `id = sa_id`，命令去掉设备型号前缀。命名事件写入同一协议的 `key`、`sc_id` 和原始空串。未建模的标准参数卡以及未标定第二参数的厂商 `custom_directives` 卡继续标为只读。已有 MIoT 规格校验通过的虚拟事件、文字动作（`play-text` 支持 `plug_id: "SceneTTS" | "action_tts"`、`execute-text-directive` 支持 `plug_id: "action_custom_directives" | "act_custom_directives"`，均兼容空 `in: []` 或占位模板）及值域卡继续沿用原有编译和校验。

创建继续从同家庭、同设备的目录计算 `cardId`。写前快照的 `request.cardEvidence` 保存所用卡的目录原项。快照保留原始字段类型，预览只展示编译后的定义。写后核对厂商动作的协议、编号、命令和取值。

### App 执行历史

按指定设备、时间窗读取历史。秒级游标包含边界值，分页重叠按内容指纹去重。同页无法区分的记录、饱和边界、页数截止和请求失败会报告缺口。若整页校验失败，返回 `page-failed` 并保留续查游标。忽略家庭外记录。

解析时保留 `homeId` 和 `userSceneId` 的大整数字面量。日志服务可能已舍入场景 ID，当前清单也无法排除历史上已删除的同名规则。按规则筛选时，超出安全整数范围的历史 ID 即使文本与现有规则相等，也只列为 `unmatchedCandidates`。事件触发记录可能省略顶层状态，CLI 输出 `unknown` 并保留动作明细。App 执行状态与设备实际效果需要各自的运行证据。

`/scene/history` 的 `msg[].target` 为字符串时原样保留（包括空串），缺失时省略。自动化开关动作还可能返回 JSON 数字。服务端已将这类目标舍入到双精度，CLI 仅用 `msg[].roundedTarget` 保留近似数值供排障，省略 `target`。禁止把该数值当作场景 ID 或设备 DID。规则归属仍按同家庭的 `userSceneId` 判断，App 画像只用字符串 `target` 匹配范围内设备。合成样本见 `history-synthetic.json`。

请求使用 `combine: 1`，一次运行的动作合并为一行，`time` 记录运行结束时刻。有限循环取最后一轮结束时间，一直循环的规则要到停用后才出现。查询运行起点时需要另查触发或接收日志。

多设备请求可能成功返回空首页，掩盖同批其他设备的历史。查询先按 DID 字符串去重、升序排列，每批最多 20 台。仅当多设备批次的首个响应为 `history: []` 时，从同一游标逐台查询并独立翻页。单台空页正常结束，不能据此定位原因。

范围内有 N 台设备、每批或单台页数上限为 P 时，一次查询最多调用 `/scene/history` 共 `ceil(N/20) + N × P` 次（不计认证刷新重试）。续查接受排序后的原批次或回退后的单台游标，设备范围不能重叠。旧游标若与排序后的分批不符会返回 `CONFIG`，需按原范围和时窗重新查询。

实测中枢 44 条历史的 `userSceneId` 均为已舍入的字符串，与规则精确 ID 不同。按 `--scene-id` 筛选时，符合投影和名称匹配条件的记录仅出现在 `unmatchedCandidates`，`automation diagnose` 则在 `app.history.unmatchedCandidates` 中列出。`records` 为空不能据此判定规则未执行，候选也不能计为已确认执行。

### 创建与读回

创建先通过 `cards` 和 MIoT spec 验证卡片。预览的 `planId` 绑定家庭、账号、规范化请求和引用的手动场景链。预览展示已解析的手动场景定义。写入前重查引用内容，定义变化或引用有缺失、循环时要求重新预览。写入前拍快照，收到或丢失回执都要读回目标。返回 `definitionConfirmed` 表示已核对回读定义，`runtimeVerified` 表示本次验证是否含运行。自动化启停和设备改名分别回读当前状态或新名称。

设备触发项和条件项的可选 `durationSeconds` 使用同一限制，卡片必须提供 `sustained: true`，时长为 60–86340 秒且按 60 秒递增。不指定时，写入同层 `duration: 0` 表示未设置持续时间。

App 动作 `{ "automationId": "<AUTOMATION_ID>", "setEnabled": false, "delaySeconds": 5 }` 关闭指定的同家庭自动化。新信封是 `type: 3`、`id: 0`、`from: 0`，载荷包含 `scene_id`、`enable` 和 `delay_time`，名称取自目标。主分支和否则分支共用此编码。阶段 2 的读回样例见 `details-sustained-toggle-synthetic.json`。

预览的 `automationToggles` 列出目标 ID、名称、当前状态、期望状态、分支和延时。关闭已启用规则时输出 `impact: "disables-enabled-automation"`。计划绑定目标 ID 和名称。写前重查同家庭分类和名称，目标内部定义与当前启停状态可以变化。已有的自开关和相互开关无需展开。创建后，开关动作只核对目标 ID、期望状态和延时，允许服务端改写动作标题及信封其他字段。执行位置由服务端决定，创建请求沿用 `type: 0` 的初始值。

### 原地管理已有 App 自动化

`cloud automation edit|rename|delete <scene-id>` 均先预览，再以同一家庭、同一精确 ID 和确认的计划 ID 提交。
编辑从严格输入构建全新的规则定义，应用到原 ID。改名复用完整的原始详情，仅更新名称及必要请求字段，并核对创建时间、启用状态和原有动作定义。执行位置继续由服务端判定。删除计划包含可解析的引用，确认要求同家庭的场景清单和详情读回均没有该 ID。

写前在 App 家庭锁内核对最新读回、版本与计划。原始定义使用当前授权材料生成带密钥的确认摘要，快照保存脱敏的旧定义和请求摘要。原始规则中的位置和其他私密字段保留在内存中的回传对象。App 的外部编辑不参与 CLI 本地锁，应用结果用同一精确 ID 确认。对于不确定回执，先执行只读核对。历史或其他业务规则的 App 原始字段无需传给 Agent。

编辑和改名拒绝无法无损回传的数值。原有的保留元数据经写后核对，执行方、更新时间和其他明确由服务端分配的字段允许运行时变化。启停在提交前核实概要与完整定义，提交后核实两份证据。房间品类预览会拒绝不完整的房间归属，品类写后比较包含动作延时。

3.5.1 起，Core 在预览及提交时分别复制改名或删除参数，提交前用最新规则、操作和目标重新计算计划摘要。改名要求触发与主动作列表均有有效条目。摘要对对象键、编码后的 JSON 定义及反向引用清单统一排序，保留触发和动作数组的原始顺序。编辑读回同时核对已移除的法定日筛选，残留筛选返回 `NOT_CONFIRMED`，按原 ID 核查。

### 品类动作创建

动作输入为 `{category: {commandType, roomId?, value?, subCommands?}, delaySeconds?}`，可放在主分支或否则分支。`roomId` 使用家庭列表中的房间 ID 字符串，写入时转为安全整数。省略它表示全屋。`type: 4` 动作使用 `from: 4`、`special_command` 和固定的空 `filter_dids`。

| `commandType` | 参数 |
| --- | --- |
| `light-open` | 可选 `subCommands`。每项为 `{commandType, value}`。色温 `light-color` 按正整百 K，亮度 `light-brightness` 为 0–100 整数百分比。最多各一项，编码时先色温后亮度。 |
| `light-close`、`curtain-open`、`curtain-close` | 省略 `value` 和 `subCommands`。 |
| `curtain-position` | 必传 `value`，取 0–100 整数百分比。 |

`categoryActions` 预览列出命令、分支、房间或全屋，以及标为 `inferred` 的 `affectedDevices`。设备清单来自同家庭的 MIoT 类型和房间归属，每台设备附在线读数。计划 ID 绑定该候选清单的设备身份、名称和房间，写前重新读取并核对，快照保留核对结果。在线变化会刷新读数。空清单表示当前推断没有匹配记录。启用前按当前房间与设备清单重核影响范围。

品类定义读回核对 `command_type`、`room_id`、`filter_dids` 和参数字段。展示标签可由服务端改写。两种参数载体见 `details-category-write-synthetic.json`。

常见灯具的工作色温约为 2700–6500 K。单设备控制按当前 MIoT 规格的可写属性、范围和步长校验。
品类动作的 schema 只验证正整百 K，因而预览可以通过 2600 K 或 6600 K。使用品类动作前，逐台核对
`categoryActions[].affectedDevices` 对应的色温能力。某个设备的规格未提供范围或写权限时，记录证据缺口。

### 循环动作创建

App 自动化主分支接受 `{loop: {intervalMinutes, count}, actions: [{did, cardId, delaySeconds?}]}`。
`intervalMinutes` 是 1–1439 的整数，有限次数是 1–20。持续循环用 `count: -1`，预览和应用都要带
`--allow-unbounded-loop`。经过计划确认的写入会在私有快照记录 `unboundedLoopConfirmed: true`。
循环内只接受现有设备动作，每个循环含 1–16 个成员。循环头与成员展开后沿用详情投影的 256 项上限。

写入使用 `type: 101` 循环头，后接成员动作。成员载荷多一个 `cycle_id`，可各自设置延时。
`order` 从 1 起在主分支连续编号。`source_cycle_id` 取编排时的基准毫秒时间加循环编号，
每个头的编号严格递增。此生成时间独立于计划 ID。

预览的 `loopActions` 列出间隔、次数、成员数、设备与延时。写后按 `cycle_id` 归并成员再比对，
核对循环次数、间隔和成员定义。后置成员与服务端生成的时间戳不会造成误判。合成读回见
`details-loop-write-synthetic.json`。持续循环需要明确停止方式，并通过运行日志或接收端确认停止。

画像按设备批次保存分页游标，重叠重试按指纹去重。房间条件在计划阶段换算为设备清单，续采使用经确认并冻结的设备清单。仅保存可归入已确认设备范围的场景配置和动作明细，其他配置只计覆盖数量。重新采集旧画像时，在研究锁内原子替换未限定范围的旧执行记录，保留用户澄清和已按范围采集的记录。每日属性模板在编译前按 MIoT 规格校验原 JSON 值。

桥接信号在完整 App 定义中查重。通知、自动化开关、品类和循环头不占用信号，循环成员里的标准设备动作仍逐项检查。定义缺失或动作类型未知时停止生成计划。虚拟发送 `set_then_param` 和接收 `set_if_param` 要匹配实际设备 spec 和 App 卡目录。详细参数、固件能力和运行结论按目标分别验证。

来源：[ZZX App 卡片与编排](https://github.com/ZZX-Cui/zzx-mijia-app-cli/blob/v0.1.1/src/scenes.js)、[App 启停和关闭创建](https://github.com/Feiyudevs/MiHomeHub/blob/bd17e55d346f9cbdf8fc4c82ff972426347b4e35/Services/MijiaClient.cs)、[历史请求](https://github.com/wpmyj/Device_ForRemote/blob/ea3bd58e40dfeae458305f92e6297bf852b032d0/Devices/Gateway/Logic/ReqAndResp/IFTTT/MHGatewaySceneLogDataRequest.m)。

### 通知、日历与语音天气触发

- 自动化动作 `{"notify":{"text":"提醒内容"},"delaySeconds":5}` 编码为类型 1，标题固定为「智能通知」。正文 1–256 字符。主分支和否则分支支持通知，循环成员限于设备动作。
- `activeWindow.preset` 支持 `daytime` 和 `night`，单独使用。`holidayFilter` 支持 `cn_workday` 和 `cn_freeday`，可用于全天或自定义时段，与星期互斥。定时触发也可选一种重复筛选，星期编号为 0–6。
- 语音触发输入 `{"type":"voice","phrase":"验证本地排程"}`。短语限 64 字符，用常见词，并用真人语音验证。
- 天气触发用 `{"type":"weather","weather":{"event":"sunset","weekdays":[2,4]}}`，或 `{"type":"weather","weather":{"event":"temperature","direction":"rises-to","threshold":28}}`。`sunrise` 和 `sunset` 的星期和节假日互斥。阈值支持摄氏温度、相对湿度和 `aqi`，其中 App 将 `aqi` 描述为室外 PM2.5 浓度。
- 天气用独立的家庭位置读取，写入使用 App 拼法 `longtitude`。公开家庭、计划预览、快照和错误保持脱敏。读取规则定义的存储格式时，日出、日落的 cron 仅占位，不参与计划 ID 或语义校验。
- 2026-12-14 至 12-15，零偏移的日出、日落在中枢本地各触发 2 次，较标准天文时刻晚约 80 秒。云端日落触发 1 次，较当天中枢早 2 分 04 秒。另两次中枢日落实测表明 `offset: 196` 会延后 196 秒。写入固定为 0，负偏移、其他非零值、日出或云端偏移及节假日筛选下的日出均待核验。
- `create` 的 `runtimeVerified: false` 仅说明本次写入未验证运行。温度、湿度、空气质量三种阈值触发器仍缺运行证据。启用后用 `cloud automation logs` 或设备状态核验具体规则。
- 天气创建和编辑的计划绑定带密钥的位置摘要，换地址或坐标会要求重新确认。写后单独核对实际位置和触发配置。Core 调用方通过 `AppAutomationClient` 的 `mutationKey` 选项提供当前米家认证密钥，CLI 自动传入。公开结果没有位置或单独的私有摘要。

`cloud automation cards --all --home-id <HOME_ID>` 浏览家庭内设备的卡片。分页使用 `query_type: 2` 和空 DID 列表，报告每台设备的 `catalogueSource`，缺失设备回退逐台查询。指定 `--did` 及写入前重新验证仍使用 `query_type: 1`。全家庭查询最多 25 页，检测重复游标。

手动场景设置、原地管理、局部执行、自动化 patch 与复制、行为查重及替换设备见[家庭运维](household.md)。
