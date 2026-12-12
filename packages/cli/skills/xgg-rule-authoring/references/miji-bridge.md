# 米极桥：米家 App 与极客版虚拟事件联动

先按 [自动化选侧](automation-targets.md) 比较整条需求。极客版可完整实现时直接编排。米极桥常用于**米家 App 可编排、极客版无法直接编排的米家生态设备**，例如部分第三方设备。设备的触发或动作留在米家 App，用同一家庭的 MIoT 虚拟事件与极客版交换信号。用户说「这个设备在极客版找不到」「把第三方设备接进极客版」或「用米极桥联动」时，先做两侧清单对照。

## 第一步：对照 App 与极客版的设备清单

1. 复用米家账号授权，运行 `xgg cloud home list`，选定用户确认的家庭。用 `xgg cloud gateway discover --home-id "$HOME_ID"` 定位，再用 `xgg cloud gateway login --did "$GATEWAY_DID"` 登录**同一家庭**的极客版中枢。保留返回的管理地址和实际使用的 session 文件。知道可信管理地址时可以明确传给登录命令。地址未知先读 [局域网发现与登录](gateway-discovery.md#云端地址不可用时从已知直连网段发现)。
2. 读取两侧当前清单。用默认 JSON，极客版清单加 `--include-ghost`，避免把失去访问权限的条目误认为从未接入。

   ```sh
   xgg cloud device list --home-id "$HOME_ID"
   xgg device list --base-url "$GATEWAY_URL" --include-ghost
   ```

   App 输出的 `devices` 是数组，DID 在每项的 `did`。极客版默认 JSON 的 `devices` 是以 DID 为键的对象，比较时用对象键。若登录指定了 session 文件，第二条加相同的 `--session-file`。读失败、家庭不确定或会话不通时报告证据缺口，不能把失败的那侧当成空清单。
3. 优先按 DID 精确匹配。再用设备名称、型号、房间和分区关系人工识别改名、组合设备及子设备。同名只提示候选，不能作为相同设备的证明。整理用户目标设备的状态：

   | 清单对照 | 决策 |
   | --- | --- |
   | App 有、极客版没有 | 查该设备的 App 卡片。业务所需的触发或动作确实可用时，列为米极桥候选。 |
   | 两边都有，但极客版设备丢失、不可路由或缺必要的事件／动作能力 | 查实时极客版 `device spec` 和访问状态，再查 App 卡片。App 能完成所需动作时可用米极桥。 |
   | 两边都有，极客版原生能力可用 | 默认推荐直接用极客版。用户明确需要 App 功能时再规划桥接。 |
   | 仅极客版可用，或 App 卡片也缺能力 | 说明当前能用的入口和具体缺口。 |

4. 对候选执行 `xgg cloud automation cards --home-id "$HOME_ID" --did "$APP_DEVICE_DID"`。列给用户看实际可选的触发卡或动作卡、缺失的能力、推荐方向及依赖的虚拟事件设备。业务设备 DID 与桥接设备 DID 分开。**第三方设备本身不用支持虚拟事件**，但桥接载体必须同时出现在两侧并支持对应方向。

## 按业务方向接入

- **App → 极客版**：第三方传感器的 App 触发卡检测到事件后，让 App 规则发送虚拟事件。极客版收到后继续自己的条件、变量、延时和设备动作。
- **极客版 → App**：极客版复杂规则发送虚拟事件。App 规则收到后，用第三方设备的 App 动作卡执行。实际可触发、可读取和可执行的范围由各侧设备与卡片决定。

## 发现并规划

复用上一步已匹配的家庭、DID、地址与会话。页面已验证时仍需检查活跃会话。规划遇到退出码 3 时先看失败的授权域，有 App 授权就复用，网关会话不可用时按 [登录流程](gateway-discovery.md) 恢复。知道 DID 与管理地址时可带入原登录命令。使用自定义会话文件时，在以下所有网关命令补上同一个 `--session-file "$SESSION_FILE"`，或在这一轮交互的 shell 设置 `XGG_SESSION_FILE`。

用 `xgg cloud automation cards --home-id "$HOME_ID" --did "$VIRTUAL_DID"` 核对 App 虚拟事件卡，在同一会话用 `xgg device spec "$VIRTUAL_DID" --base-url "$GATEWAY_URL"` 核对极客版。命令变量使用该家庭本次实值。写入时设置 `XGG_AGENT_MODE=1` 与私有 `XGG_SNAPSHOTS_DIR`，保存两侧返回的规则 ID 与网关节点 ID。

```sh
xgg automation bridge plan --home-id "$HOME_ID" --gateway-did "$GATEWAY_DID" \
  --device "$VIRTUAL_DID" --base-url "$GATEWAY_URL" \
  --direction app-to-gateway --signal "$APP_TO_GATEWAY_SIGNAL"
xgg automation bridge plan --home-id "$HOME_ID" --gateway-did "$GATEWAY_DID" \
  --device "$VIRTUAL_DID" --base-url "$GATEWAY_URL" \
  --direction gateway-to-app --signal "$GATEWAY_TO_APP_SIGNAL"
```

只规划用户选择的方向。`phaseOrder` 给出顺序：停用保存接收端、停用保存发送端、两侧读回、获准后先启用接收端、再启动发送端并验证。方向成功时，App → 极客版读 `appAction` 和 `gatewayReceiver`，反向读 `appTrigger` 和 `gatewayAction`。`runtimeVerified: false` 表示还没实机验证。若缺少卡片、连接失败、定义不完整或信号冲突，先定位缺口。

把信号、发送条件、接收动作、两侧规则与初始状态交给用户确认。桥接规划的 `planId` 用于标识规划。实际写入 App 时重新运行 `cloud automation create --dry-run` 或 `cloud scene create --dry-run`，用该次创建返回的 App `planId` 确认。极客版走同家庭的规则图创建和校验流程。

## 米家 App → 极客版

1. 用 `gatewayReceiver` 构建关闭的极客版接收规则。创建空规则，再加入事件卡。用计划里的 DID、SIID 和 `exactEventArgument`，按 `PIID=原样信号` 过滤。将事件卡的 `output` 连到业务动作的 `trigger`，或先接测试变量卡的 `input`。

   ```sh
   xgg rule new --name "$GATEWAY_RECEIVER_NAME" --base-url "$GATEWAY_URL"
   xgg rule node add --rule-id "$GATEWAY_RECEIVER_ID" --type deviceInput \
     --device-did "$VIRTUAL_DID" --device-siid "$EVENT_SIID" \
     --device-event virtual-event --event-filter "$EVENT_PIID=$APP_TO_GATEWAY_SIGNAL" \
     --base-url "$GATEWAY_URL"
   ```

2. 把计划的 `appAction` **整个对象**放进 App JSON 的 `actions`。业务发送端按 [App 输入参考](app-rule-schema.md) 填写 `trigger`，例如 App 专属门磁开门事件。联调时可用获准的手动场景发送，JSON 只含 `name` 和 `actions`。沿 [App 创建流程](app-automation.md#写米家-app-规则) 执行 `cloud scene create` 或 `cloud automation create` 的预览和确认写入。
3. 两侧读回后，按授权先启用极客版接收端。用 `xgg cloud scene run "$APP_SCENE_ID" --home-id "$HOME_ID"` 手动点发，自动化发送端在获准启用后，用该规则自己的触发条件做验证。检查极客版接收规则日志和实际动作。

## 极客版 → 米家 App

1. 把计划的 `appTrigger` **整个对象**放进 App 接收规则 JSON 的 `trigger`。用实时 App 卡目录填 `actions`，例如只有 App 可编排的照明设备动作，也可引用已确认的同家庭手动场景。先预览，再按用户确认保存停用。
2. 创建关闭的极客版发送规则，用 `gatewayAction` 的 DID、SIID、动作短名和整个 `params` 对象构建动作卡。用现有规则的合法事件输出接到发送卡的 `trigger`。隔离验收可用 `onLoad` 加虚拟发送动作，启用即会发信号，只有获准时才启用。

   ```sh
   xgg rule new --name "$GATEWAY_SENDER_NAME" --base-url "$GATEWAY_URL"
   xgg rule node add --rule-id "$GATEWAY_SENDER_ID" --type deviceOutput \
     --device-did "$VIRTUAL_DID" --device-siid "$ACTION_SIID" \
     --device-action emit-virtual-event --params "$GATEWAY_ACTION_PARAMS_JSON" \
     --base-url "$GATEWAY_URL"
   ```

3. 两侧读回后，按授权先启用 App 接收规则，再触发极客版发送规则。检查发送侧日志、App 执行记录和接收动作的实际结果。

## 两侧验证与停用

极客版写入使用私有快照，接好连线后执行 `rule validate --rule-id "$RULE_ID" --spec-aware`、`rule lint --rule-id "$RULE_ID" --strict` 和 `rule view "$RULE_ID"`。App 写入也使用私有快照，应用后看 `enabled: false` 和 `definitionConfirmed`，通过详情读回再启用。

```sh
xgg rule logs "$GATEWAY_RULE_ID" --since "$TEST_START" --json --base-url "$GATEWAY_URL"
xgg cloud automation logs --home-id "$HOME_ID" --scene-id "$APP_RULE_ID" \
  --device "$VIRTUAL_DID" --since "$TEST_START"
```

在安全的受控测试中检查匹配信号、错误信号和停用接收端。区分发送端确实执行、接收端确实触发以及最终动作的读回。隔离测试可以用极客版局部变量打点。若 App 日志只有待匹配候选或缺口，可让隔离的 App 接收端发出**不同**的回执信号，由另一条极客版过滤路径写测试变量，再核对日志和变量。协议接受、日志候选和运行确认各自表述。使用过的测试规则按原计划停用并读回。若两侧写入只完成一半，给出已保存的两侧规则 ID 和状态，再从读回结果恢复。
