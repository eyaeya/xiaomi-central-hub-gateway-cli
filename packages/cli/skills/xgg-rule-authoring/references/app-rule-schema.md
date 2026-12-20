# App 规则输入与示例

适用于 xgg 3.4.0。先按 [App 创建流程](app-automation.md#写米家-app-规则) 选定家庭，再用本页写入 `--body` 指向的 JSON 文件。示例中尖括号内的 DID、卡片 ID、规则 ID 和房间 ID 均替换为同家庭本轮查询的实际字符串。布尔值和数字保持原生 JSON 类型。文件使用严格 JSON，字段大小写与下文一致。

## 顶层字段

| 字段 | 自动化输入 |
| --- | --- |
| `name` | 必需。1–100 长度的规则名。在选定家庭使用新名称。 |
| `trigger` | 必需。一张触发卡或含 1–64 张的数组。数组中任一个触发后检查条件。 |
| `conditions` | 可选。至多 64 张设备状态卡，用触发瞬间的状态及配置的持续时间判定。 |
| `conditionMode` | 可选。条件非空时使用 `all` 或 `any`。默认 `all`。 |
| `actions` | 必需。主分支 1–64 项。 |
| `elseActions` | 可选。条件非空时可有 1–64 项，用于触发后条件判定不满足的分支。 |
| `activeWindow` | 可选。限制整条规则的生效时段，见下文。 |
| `timeZone` | 可选。IANA 时区，例如 `Asia/Shanghai`，也是默认值。 |

手动场景输入使用 `name`、`actions` 与可选的 `timeZone`。可使用设备动作、手动场景引用、自动化启停和品类动作。通知和循环由自动化承载。

## 触发、条件与时段

| 需求 | 写法 |
| --- | --- |
| 每日定时 | `{"type":"daily","at":"22:00"}`。可加 `"weekdays":[1,5]` 或 `"holidayFilter":"cn_workday"`，二选一。 |
| 设备事件或阈值 | `{"type":"device","did":"<DID>","cardId":"<TRIGGER_CARD_ID>"}`。需要值时由当前目录提供类型和范围。 |
| 状态维持触发 | 设备触发项在目录中有 `sustained: true` 时，增加 `"durationSeconds":120`。 |
| 小爱语音 | `{"type":"voice","phrase":"验证本地排程"}`。非空，长度上限 64。选常见词，运行验收用真人说出短语。 |
| 日出或日落 | `{"type":"weather","weather":{"event":"sunset","weekdays":[2,4]}}`。事件为 `sunrise` 或 `sunset`；可选星期或节假日，二选一。 |
| 天气阈值 | `{"type":"weather","weather":{"event":"temperature","direction":"rises-to","threshold":28}}`。方向为 `rises-to` 或 `falls-to`，事件为温度 `temperature`（摄氏）、湿度 `humidity`（0–100）或 `aqi`（米家显示为室外 PM2.5 浓度，非负整数）。 |
| 设备状态条件 | `{"did":"<DID>","cardId":"<CONDITION_CARD_ID>"}` 放进 `conditions`。用当前条件卡需要的 `value`，范围条件卡 `operator: "in"` 用 `[下限,上限]`。支持维持的卡可加 `durationSeconds`。 |

`durationSeconds` 取 60–86340 之间的整分钟秒数。省略即未配置持续时间。天气所需位置由 CLI 从已选家庭读取。家庭位置不可用时，请用户在米家 App 完善后重新预览。此处无需回传坐标，输入 JSON 也不接收位置字段。日出、日落已有实测运行记录，三种天气阈值仍待验证。新规则的验收方法见[核验天气触发器](app-automation.md#核验天气触发器)。

星期 0 为周日，1–6 为周一到周六。`cn_workday` 和 `cn_freeday` 分别为米家的法定工作日和法定节假日筛选。先确认用户所说的工作日是固定周一至周五还是法定工作日。

`activeWindow` 可用以下组合：

- 自定义时段用不同的 `from` 和 `to`，格式 `HH:MM`。例如 `{"from":"22:00","to":"06:00","holidayFilter":"cn_workday"}`。跨午夜时读回核对具体时段。
- 自定义或全天窗口可加 `weekdays` 或 `holidayFilter`，二选一。省略起止时间即全天。
- `{"preset":"daytime"}` 或 `{"preset":"night"}` 各自独立使用。

## 动作形态

| 需求 | 写法 |
| --- | --- |
| 执行设备卡 | `{"did":"<DID>","cardId":"<ACTION_CARD_ID>"}`。可调属性用 `value`，动作参数用 `inputs`。 |
| 调用手动场景 | `{"sceneId":"<APP_MANUAL_SCENE_ID>"}`。同家庭用 `cloud scene list/view` 查。 |
| 开启或停用另一条 App 自动化 | `{"automationId":"<APP_AUTOMATION_ID>","setEnabled":false}`。目标当前状态与动作后的状态见预览。 |
| 灯具或窗帘品类动作 | `{"category":{"commandType":"light-close","roomId":"<ROOM_ID>"}}`。省略 `roomId` 时作用范围是全屋。 |
| 发送手机通知 | `{"notify":{"text":"提醒正文"}}`。正文非空，长度不超过 256，标题为「智能通知」。 |
| 循环 | `{"loop":{"intervalMinutes":1,"count":3},"actions":[{"did":"<DID>","cardId":"<ACTION_CARD_ID>"}]}`。主分支可放入多个循环。 |

单项设备、手动场景引用、自动化启停、品类和通知可加 `"delaySeconds":5`，取 0–86400 的整数。循环成员各自可设延时。手动场景引用会调用场景，自动化启停仅改变目标规则的启用状态。

### 从卡片字段决定值

- `parameterized: true` 是只读卡。固定值卡省略 `value` 和 `inputs`，所选卡已有自己的值。厂商固定动作和命名事件沿用这条规则。
- 可调属性按 `range: [min,max,step]` 填 `value`。阈值触发或条件还要核对目录的 `operator`。单个数字、布尔或字面量按实际卡片类型填写。
- 设备动作的 `inputs` 按目录顺序填写，跳过已有 `fixed` 的参数。零个可填参数时省略 `inputs`。同一设备的厂商卡和 MIoT 卡也各自有独立 ID。
- 小爱音箱播报卡（厂商 `action_tts` 与 MIoT `play-text`）传 `inputs: ["播报内容"]`（去空白非空，上限 500 字符）；MIoT `execute-text-directive` 传 `inputs: ["指令内容", false]`（第二个布尔参数控制静默执行）。厂商 `custom_directives` 第二参数未标定，仍为只读。
- 虚拟接收触发卡的 `value` 是完整事件文本；虚拟发送动作的 `inputs` 是完整文本的单元素数组。联动按 [米极桥](miji-bridge.md) 核对双方卡片和信号。

### 品类与循环边界

`light-open` 可带 `subCommands`，色温项为 `{"commandType":"light-color","value":4500}`（正整百 K），亮度项为 `{"commandType":"light-brightness","value":50}`（0–100 整数）。每种最多一项。`curtain-position` 直接在 `category` 里填 `value`（0–100 整数）。`light-close`、`curtain-open`、`curtain-close` 无附加参数。

用 `categoryActions` 交付推断设备清单与在线状态。空清单只表示当前推断没有匹配项。给品类灯具指定色温前，用 `xgg cloud device spec --home-id "$HOME_ID" --did "$DID"` 逐台查可写色温、范围和步长。2700–6500 K 是常见范围。发现未知或超界时说明涉及的设备，等用户确认共同可用的值或改用已确认的单设备动作。品类预览通过只证明输入可编码。

循环间隔取 1–1439 整分钟，次数为 1–20 或 `-1`。每组含 1–16 个设备动作，展开整个主分支最多 256 项。循环只放入自动化的主分支。持续循环要先确认停止计划，预览和应用都加 `--allow-unbounded-loop`。结束时按授权停用规则，并从运行证据确认停止；删除由米家 App 处理。

## 完整示例

### 法定工作日 22:00 发提醒

```json
{
  "name": "工作日晚提醒",
  "trigger": {"type": "daily", "at": "22:00", "holidayFilter": "cn_workday"},
  "actions": [{"notify": {"text": "请检查门窗"}}]
}
```

### 温度维持两分钟后按窗户状态分支

从在线传感器选带数值范围和 `sustained: true` 的升温触发卡。用窗户的闭合条件卡和风扇的固定开关动作卡。这里的窗口是固定周一至周五。

```json
{
  "name": "晚间按温度和窗户状态控制风扇",
  "timeZone": "Asia/Shanghai",
  "trigger": {"type": "device", "did": "<SENSOR_DID>", "cardId": "<SUSTAINED_TRIGGER_ID>", "value": 28, "durationSeconds": 120},
  "conditions": [{"did": "<WINDOW_DID>", "cardId": "<WINDOW_CLOSED_CONDITION_ID>"}],
  "conditionMode": "all",
  "actions": [{"did": "<FAN_DID>", "cardId": "<FAN_ON_ACTION_ID>"}],
  "elseActions": [{"did": "<FAN_DID>", "cardId": "<FAN_OFF_ACTION_ID>"}],
  "activeWindow": {"from": "20:00", "to": "23:00", "weekdays": [1, 2, 3, 4, 5]}
}
```

### 小爱在夜间调用同家庭手动场景

```json
{
  "name": "语音开启晚间场景",
  "trigger": {"type": "voice", "phrase": "开启晚间场景"},
  "actions": [{"sceneId": "<APP_MANUAL_SCENE_ID>"}],
  "activeWindow": {"preset": "night"}
}
```

### 周二或周四日落时停用另一条规则

```json
{
  "name": "日落停用指定规则",
  "trigger": {"type": "weather", "weather": {"event": "sunset", "weekdays": [2, 4]}},
  "actions": [{"automationId": "<APP_AUTOMATION_ID>", "setEnabled": false}]
}
```

### 定时循环发送三次虚拟事件

```json
{
  "name": "循环发送测试信号",
  "trigger": {"type": "daily", "at": "07:00"},
  "actions": [
    {
      "loop": {"intervalMinutes": 1, "count": 3},
      "actions": [{"did": "<VIRTUAL_DID>", "cardId": "<VIRTUAL_SEND_CARD_ID>", "inputs": ["<SIGNAL>"], "delaySeconds": 5}]
    }
  ]
}
```

### 一键关闭指定房间的照明

用 `cloud scene create`。房间 ID 来自选定家庭。预览后让用户核对推断设备名单和房间范围。

```json
{
  "name": "关闭指定房间照明",
  "actions": [{"category": {"commandType": "light-close", "roomId": "<ROOM_ID>"}}]
}
```
