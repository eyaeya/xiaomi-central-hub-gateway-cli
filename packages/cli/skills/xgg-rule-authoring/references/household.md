# 家庭运维、场景维护与媒体

先运行 `xgg cloud home list` 和 `xgg cloud device list --home-id "$HOME_ID"`。按房间、型号、设备名、在线状态核对精确 DID。不要猜 ID。命令以已安装的 `--help` 为准，缺命令时按安装指南核对 CLI 和 Skill 版本。云端登录见 [云端操作](cloud-workflows.md)。

## 写入流程

设备换房、control、迁移、局部场景执行、场景或规则 create/edit/rename/delete/copy/patch 均先 `--dry-run`。向用户列出家庭、目标设备或规则 ID、变更前后、影响范围、启用状态、跳过项和恢复办法。获得该范围明确授权后，用同一参数、同一文件，去掉 `--dry-run` 并加 `--apply --confirm-plan-id "$PLAN_ID" --snapshots-dir "$SNAPSHOTS_DIR"`。automation enable/disable、scene run、device set/action 和音乐控制会立即执行，不接受计划参数。使用工作区内私有快照目录，妥善保护家庭日志。计划失效需重新预览。状态未知时查原 ID、同名候选和设备实况，禁止自动重发。若授权在核验阶段失效（stage 为 verify），按错误域恢复会话后只读核查，不要重新执行写命令。迁移中网关会话失效时重新登录对应中枢。

## 设备换房、全屋快照、语义控制

```bash
xgg cloud device move --home-id "$HOME_ID" --did "$DID" --room-id "$ROOM_ID" --dry-run
xgg cloud device snapshot --home-id "$HOME_ID" --source device
xgg cloud device snapshot --home-id "$HOME_ID" --device "$LAMP" "$FAN" --properties light,fan --source device
xgg cloud device snapshot --home-id "$HOME_ID" --room-id "$ROOM_ID" --properties ambient,humidity,co2 --source cache
xgg cloud device capabilities --home-id "$HOME_ID" --did "$LAMP"
xgg cloud device control --home-id "$HOME_ID" --did "$LAMP" --role brightness --value 35 --dry-run
```

- 换房仅同家庭，默认房间使用 `default`。先用 `automation diagnose` 核查设备，查两房间的品类动作，提醒语音和房间控制范围会改变。保存原房间，恢复时反向预览并检查读回。
- snapshot 默认设备直读可读非字符串属性。按设备、房间或属性缩小范围。检查 gaps、unmatched、采集起止和各设备 isOnline，查询分批进行。缓存和 auto 需检查 updateTime，不证明当前状态。全屋报告保留读不到的设备。
- capabilities 给出角色、属性、枚举、范围、单位、步长和事件键。只用当前设备返回的角色或精确 SIID.PIID。多路设备必须区分通道。常用角色有 light、brightness、kelvin、fan、speed、ac、temperature（空调目标）、ambient（实际环境温度）、outlet、switch、purifier、curtain（目标位置）、position（当前位置）。使用原生单位，先按 spec 校验，不能把所有灯一律限制在 2700–6500 K。窗帘写目标后 watch 当前位置，核对开合方向与最终到位。
- 普通 `device set` 会核查可读属性。区分协议 result 与 verification.state。matched 表示该属性直读匹配，mismatch、unavailable、not-readable 均不能报完成。延迟动作稍后用 `device get/watch --source device`。红外或 action 只有回执时说“已发送，实际状态未确认”。

## 手动场景和 App 自动化

新建语法见 [App JSON](app-rule-schema.md)，先按 [目标选择](automation-targets.md) 判断适合落在哪一侧。维护既有 App 场景时使用原家庭和 ID。

```bash
xgg cloud scene list --home-id "$HOME_ID"
xgg cloud scene view "$SCENE_ID" --home-id "$HOME_ID"
xgg cloud scene settings "$SCENE_ID" --home-id "$HOME_ID"
xgg cloud scene edit "$SCENE_ID" --home-id "$HOME_ID" --body ./scene-patch.json --dry-run
xgg cloud scene rename "$SCENE_ID" --home-id "$HOME_ID" --name "客厅观影" --dry-run
xgg cloud scene copy "$SCENE_ID" --home-id "$HOME_ID" --name "观影副本" --dry-run
xgg cloud scene run-device "$SCENE_ID" --home-id "$HOME_ID" --did "$LAMP" --dry-run
xgg cloud scene delete "$SCENE_ID" --home-id "$HOME_ID" --dry-run
xgg cloud automation patch "$RULE_ID" --home-id "$HOME_ID" --body ./rule-patch.json --dry-run
xgg cloud automation copy "$RULE_ID" --home-id "$HOME_ID" --name "定时副本" --dry-run
```

场景设置示例，替换 roomIds 为家庭清单中的房间 ID。roomIds、aliases 整组替换，传空数组清空。先读取 settings 合并用户要保留的元素。语音别名只填唤醒词后的短语。图标使用米家预设，例如 book、video、music、home、moon、curtain、default。新场景先 create，查回 ID 后 edit 设置。

```json
{"settings":{"wholeHome":false,"roomIds":["12"],"aliases":["看电影","观影模式"],"icon":"video","enablePush":false}}
```

只改第一个定时触发器钟点时，使用 `{"timer":{"index":0,"at":"07:30"}}`，保留星期、节假日筛选、时区及其他触发器。

自动化 patch 示例。省略的顶层区段保留，提供 trigger 会替换全部触发器，多个时传完整数组。conditions、elseActions、activeWindow 也是整段替换。清除否则或时段使用 null。自动化 edit 仍要求完整定义。已有启用状态保留，注意检查 impacts 和 otherwise 影响。复制后核实新 ID 与停用状态。一直循环需单独说明并显式允许。

```json
{"trigger":{"type":"daily","at":"07:30","weekdays":[1,2,3,4,5]},"timeZone":"Asia/Shanghai"}
```

两种 patch 均支持 actions 整段替换或 actionEdits 逐步调整主动作。按 view 的 `scene.definition.scene_action.actions` 原始动作数组从 0 编号，每步使用上一步的新顺序。insert、replace 的 action 使用 create 的单张动作语法。删除第二张用 `{"op":"remove","index":1}`。插入和替换分别用 `{"op":"insert","index":0,"action":{"did":"DID","cardId":"CARD_ID"}}` 与 `{"op":"replace","index":0,"action":{"did":"DID","cardId":"CARD_ID"}}`，填入实时卡片对应的参数。循环组整段重编译。下面例子要求原场景至少两张卡。

```json
{"actionEdits":[{"op":"move","index":1,"to":0},{"op":"delay","index":1,"seconds":5}]}
```

- create 预览检查 duplicates，同名或已识别的等价行为先核对，优先复用。unverified 表示无法比较。确实要同配置副本才 copy。跨侧近似冲突另查 diagnose。
- 删除前核对 referencedBy，逐一说明失效风险，单独确认删除，不能承诺能按原 ID 恢复。读回检查 status、definitionConfirmed、enabled 和 settings。变更不等于执行。
- 仅指定设备执行时用 run-device，只下发可独立读取、可写、无延时的直接属性卡。确认 controls、skipped 和原顺序。不能代替完整场景，不自动退回 scene run。跳过设备组、嵌套、厂商动作、循环成员和通知等。出现不匹配或中断时核查已执行项。出错看 `error.details.completedSteps` 的已完成序号和快照，按 index、stage、snapshot 和 attempted 核对当前项。序号对应 controls，从 0 开始。attempted 只说明已进入写入阶段，不能证明设备执行。不要整段重放。

## 更换损坏设备

先按 [米极桥](miji-bridge.md) 核对同家庭两侧清单和原设备关联，确认替代设备的型号与规格。新设备须在线。双侧迁移需要已验证的网关会话。

```bash
xgg cloud device migrate --home-id "$HOME_ID" --did "$OLD" --to-did "$NEW" --gateway-did "$HUB" --base-url "$BASE_URL" --dry-run
```

省略网关参数仅检查 App。核对 targets、enabled、blockers、groups 和 excluded。只自动处理能证明兼容的直接引用，含不兼容卡、原本就有两个设备、跨型号、设备组或房间品类的场景要另查。可加 `--only "$ID1" "$ID2"` 限定已审核的场景与规则。不会替用户重新配对硬件。逐项保存和读回，非跨服务原子事务。中断先读错误 JSON 的 `error.details.inspect`（失败目标 ID）、source、snapshot、completed 和 remaining。App 复查 `xgg cloud automation view "$ID" --home-id "$HOME_ID"` 或 `xgg cloud scene view "$ID" --home-id "$HOME_ID"`，极客版用 `xgg rule view "$ID" --base-url "$BASE_URL"`。回退前核对快照及最近修改，仅对已确认成功的 ID 交换两个 DID 重新预览。反向示例为 `xgg cloud device migrate --home-id "$HOME_ID" --did "$NEW" --to-did "$OLD" --only "$ID" --dry-run`，极客版保留相同网关参数。旧设备已离线、不可用或另有改动时停止，保留备份并请用户决定。

## 历史、能源、环境

```bash
xgg cloud device capabilities --home-id "$HOME_ID" --did "$SENSOR"
xgg cloud device history --home-id "$HOME_ID" --did "$SENSOR" --type prop --key 7.1001 --since "$START" --until "$END"
xgg cloud device history --home-id "$HOME_ID" --did "$BUTTON" --type event --key 2.1 --since "$START" --until "$END"
xgg cloud analyze --home-id "$HOME_ID" --body ./series.json --since "$START" --until "$END"
```

时间用带时区 ISO 或 Unix 秒。设备键来自当前 capabilities，先用 SIID.PIID 或 SIID.EIID 短窗试查，示例只适用于对应设备。事件空值数组也可能代表一次按键。部分旧插座/空调伴侣的功率键为 load_power。分析文件用实际 DID、已验证的键和单位。

```json
[{"did":"SENSOR_DID","type":"prop","key":"7.1001","unit":"°C"},{"did":"PLUG_DID","type":"stat_day_v3","key":"load_power","unit":"W"}]
```

可选 type 为 prop、event、stat_hour_v3、stat_day_v3。默认 sample 计算样本极值和算术均值。功率 W 不能直接相加作 kWh。只有确认单位、倍率、统计含义后才加 scale 和 measure。interval 汇总区间用量，counter 用末值减初值，单位限 Wh、kWh、m3。检查 count、首末时间、gaps、复位和数据源重叠，不能把缺页当零。历史记录表示观测，自动化日志表示运行，生活习惯另向用户求证。

## 小爱音乐

```bash
xgg cloud speaker music status --home-id "$HOME_ID" --did "$SPEAKER"
xgg cloud speaker music queue --home-id "$HOME_ID" --did "$SPEAKER"
xgg cloud speaker music volume --home-id "$HOME_ID" --did "$SPEAKER" --value 25 --snapshots-dir "$SNAPSHOTS_DIR"
```

| 音乐命令 | 用途 |
| --- | --- |
| `xgg cloud speaker music play`、`xgg cloud speaker music pause`、`xgg cloud speaker music stop` | 继续、暂停、停止 |
| `xgg cloud speaker music next`、`xgg cloud speaker music previous` | 下一曲、上一曲 |
| `xgg cloud speaker music seek`、`xgg cloud speaker music index`、`xgg cloud speaker music url` | 跳进度、队列选曲、播放链接 |

播放中先检查 nowPlaying（当前曲目、歌手、专辑、毫秒进度）和 queue（真实队列顺序与索引），再看 player 原始状态。tracks 是元数据表，顺序可能与队列不同。index 切歌后重新查询当前曲目的 ID，不用旧的索引猜测，0 号位置也可能失败。不要自动连发上下曲来补救。

**播放 URL 可能替换整条队列，无法保证恢复。** 有在播内容时，先向用户说明风险并取得确认。设备可能持续返回 status=1 却没有曲目和进度；只有回执时请用户确认是否听到，不能直接声称播放成功。

以上均须加家庭、音箱 DID 和快照参数。查看 player.status，常见 1 播放、2 暂停、0 或 3 空闲/停止，机型有差异。核实切歌用前后 play_song_detail.audio_id、曲名和位置变化，进度用 position 与 duration（毫秒），队列看 track_list 和 tracks。字段缺失就报告证据不足。

经授权后可将 volume 换成 seek（毫秒）、index（当前返回队列从 0 编号）或 url（用户认可的公开 HTTPS 音频地址，勿传带凭证链接）。play、pause、stop、next、previous 不传 value。写命令立即执行。先查 status、音量和来源，再查对应字段，回执不代表扬声器确已播放。部分机型只返回队列窗口，缺失时不能推断为空。失败不自动补发。播报与语音指令仍用 speaker play/run。

## 摄像头事件和单帧

```bash
xgg cloud camera events --home-id "$HOME_ID" --did "$CAMERA" --since "$START" --until "$END" --max-pages 5
xgg cloud camera image --home-id "$HOME_ID" --did "$CAMERA" --since "$START" --until "$END" --event "$EVENT_ID" --out "$PRIVATE_DIR/event.jpg"
xgg cloud camera frame --stream "$LOCAL_ALIAS" --out "$PRIVATE_DIR/current.jpg"
```

- 先查用户指定设备、时段，默认仅返回日志。events 每行有 time、timeMs、type 和 labels。时间转换为家庭时区。按 timeline 的组查看首次与末次观测，startMarkerMs 是组开始标记。eventEndMs 为 null 时只能说“首次看到…，最后一次看到…，实际结束时间未知”。同一录像组可出现多种事件，也可有多条同类观测。不要按组数报人数或报警次数。保留未知类型，不把较大声响判断为警笛。哭声、警笛等仅在设备有明确分类时报告。检查 gaps，必要时分窗续查。
- 用户要看图才取单帧。image 使用 events 中 hasImage 为真的 id，保持同设备、同窗口和足够页数，标明事件时间。当前画面用下方的直接取帧命令，历史图不能当现况。只写私有新文件，用本地读图能力分析，不外传、不打开视频或对讲。


### 直接读取摄像头当前画面

用户要求“看一下现在”时，先确认指定家庭、房间和唯一摄像头，确认有权查看当前画面。优先用下面的命令。只在用户已经配置其他本机来源并确认映射时才用上面的 --stream 形式。两种形式互斥。

```bash
xgg cloud camera frame --home-id "$HOME_ID" --did "$CAMERA" --out "$PRIVATE_DIR/current.jpg"
```

- 直接模式复用米家授权，通过小米返回的中继服务短暂连接，关闭音频，仅取一张关键帧。当前支持实测的 CS2 设备。无需安装 Go 或配置常驻 go2rtc。依赖 PATH 中的 FFmpeg，先运行 `ffmpeg -version` 检查。缺少时说明用途，按用户环境安装可信发行版，随后重试。不要下载来历不明的摄像头程序或向外部服务提交凭证。
- 选择私有目录中的新文件名，成功结果 `source: live-camera`。receivedAt 是本机接收时间（毫秒）。看图核对镜头与可见时钟，仅描述当前视野可见的内容。一张图未见人不能推断整个房间无人。默认只回答用户的问题，临时图用后清理，除非用户希望保留。不要上传到第三方识图服务。
- 失败看 error.details.stage。join 超时可在排除 App 同时观看后重新建立一次会话。登录失败单独核对米家授权。机型不支持、网络受限或解码失败时报告具体原因；事件图只能回答对应历史时刻的问题。

## 临时任务

“40 分钟后提醒”“两小时后关灯”等一次性安排，优先使用用户 Agent 自带 Cron 或一次性调度。确认时区、绝对到期时间、设备和授权范围，记录任务 ID，执行一次后自动失效或移除。到点重新查家庭、DID 和状态，按既有授权核验写入，结果未知不重放。提醒只发提醒。调度器不可用时如实说明，不能声称已安排。不要为临时任务创建米家或极客版规则，也不启动 XGG 常驻服务。
