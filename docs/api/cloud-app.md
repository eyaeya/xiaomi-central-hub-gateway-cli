# 米家 App 自动化

HTTPS 与米家授权沿用 [cloud.md](cloud.md)。下面接口均在明确选定的家庭内调用，读写动作使用各自的确认规则。响应 schema 见 `schemas/cloud-app.ts`，脱敏 synthetic 样本见 `fixtures/responses/cloud-app/`，由 `cloud-app.test.ts` 逐项注册。

| POST 路径 | 请求要点 | 响应契约 |
| --- | --- | --- |
| `AppSceneService/GetSimpleSceneList` | `app_version: 20`、`get_type: 2`、家庭和所有者 ID | `AppSceneList` / list |
| `AppSceneService/GetSceneList` | 同上，按 scene ID 合并分类和详情 | `AppSceneDetails` / details |
| `AppSceneService/GetSceneTCAConfigV3` | `app_version: 13`、家庭和设备列表、游标 | `AppTca` / tca |
| `/scene/history` | `did` 列表、`command: history`、秒级 `timestamp`、`limit ≤ 50`、`combine: 1` | `AppHistory` / history |
| `AppSceneService/Edit` | `scene_id: "0"`，已复核动作和条件，`enable: false` | `AppSceneAck` / edit |
| `AppSceneService/SetSceneStatus` | `app_version: 14`、用户家庭、目标 ID、一致的 `enable` 与 `status` | `AppSceneStatusAck` / status |
| `/device/rename` | `did`、`newName`、`is_group: false`、`app_version: 1` | `AppRenameAck` / rename |

`AppSceneService` 的完整前缀是 `/appgateway/miot/appsceneservice/AppSceneService/`。版本用于 App 查询协议。既有 `cloud scene list|run` 的手动场景契约保留。App 规则通过 scene ID 和家庭 ID 关联，无法解释的定义按部分结果展示。引用其他手动场景时，结果展开实际控制设备并报告缺失、循环和展开上限。

历史是按指定设备、时间窗读取的 App 执行证据。已观察到秒级游标包含边界值。响应中的大整数家庭与场景 ID 在转换为 JavaScript 数字之前保留原文。分页重叠按可验证内容指纹去重，同页无法区分的记录、饱和边界、页数截止和请求失败报告缺口。家庭外记录忽略。日志服务自身可能已经舍入场景 ID。同家庭同名且数值投影相同的记录只列为 `unmatchedCandidates`，不会自动算入已确认规则的运行。历史中的事件触发记录可能省略顶层状态，CLI 输出 `unknown` 并保留动作明细。原始状态可用于排障，App 执行状态与设备实际效果需要各自的运行证据。

创建先通过 `cards` 和 MIoT spec 验证卡片。预览的 `planId` 绑定家庭、账号和规范化请求；写入重建请求比对 plan。写入前拍快照，收到或丢失回执都要读回目标。返回 `definitionConfirmed` 表示已核对回读定义，`runtimeVerified` 表示本次验证是否含运行。自动化启停和设备改名分别回读当前状态或新名称。

虚拟发送 `set_then_param` 和接收 `set_if_param` 要匹配实际设备 spec 和 App 卡目录。详细参数、固件能力和运行结论按目标分别验证。

来源：[ZZX App 卡片与编排](https://github.com/ZZX-Cui/zzx-mijia-app-cli/blob/v0.1.1/src/scenes.js)、[App 启停和关闭创建](https://github.com/Feiyudevs/MiHomeHub/blob/bd17e55d346f9cbdf8fc4c82ff972426347b4e35/Services/MijiaClient.cs)、[历史请求](https://github.com/wpmyj/Device_ForRemote/blob/ea3bd58e40dfeae458305f92e6297bf852b032d0/Devices/Gateway/Logic/ReqAndResp/IFTTT/MHGatewaySceneLogDataRequest.m)。
