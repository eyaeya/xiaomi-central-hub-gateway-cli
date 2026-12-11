# 米极桥：米家 App 与极客版虚拟事件联动

米极桥用同一家庭的 MIoT 虚拟事件把两条规则串起来。App 和极客版各自保存规则。用户说「用虚拟设备桥接」「App 触发极客版」或「极客版触发米家 App」时，先确定方向、家庭、网关和传递内容。可以用同一台中枢承载设备作为虚拟事件设备，但要用实时计划确认它同时出现在两侧并支持本方向。两条方向使用不同的信号，接收规则不得原样反发。

## 发现并规划

先完成米家授权，用 `xgg cloud home list` 取得家庭 ID。运行 `xgg cloud gateway discover --home-id "$HOME_ID"` 定位中枢，再用 `xgg cloud gateway login --did "$GATEWAY_DID"`。取址失败时按 [局域网发现与登录](gateway-discovery.md) 核对管理地址，再带明确的 `--base-url` 登录。后续沿用返回的地址和同一 session 文件。用 `xgg cloud automation cards --home-id "$HOME_ID" --did "$VIRTUAL_DID"` 核对 App 的虚拟事件卡，极客版侧可用 `xgg device spec "$VIRTUAL_DID" --base-url "$GATEWAY_URL"`。命令变量须用该家庭本次的真实值。写入前设置 `XGG_AGENT_MODE=1` 和私有的 `XGG_SNAPSHOTS_DIR`，或按命令传 `--snapshots-dir`。保存创建命令返回的规则 ID，用于后续节点、连线、回读和日志。

```sh
xgg automation bridge plan --home-id "$HOME_ID" --gateway-did "$GATEWAY_DID" \
  --device "$VIRTUAL_DID" --base-url "$GATEWAY_URL" \
  --direction app-to-gateway --signal "$APP_TO_GATEWAY_SIGNAL"
xgg automation bridge plan --home-id "$HOME_ID" --gateway-did "$GATEWAY_DID" \
  --device "$VIRTUAL_DID" --base-url "$GATEWAY_URL" \
  --direction gateway-to-app --signal "$GATEWAY_TO_APP_SIGNAL"
```

只规划用户选择的方向。输出里的 `phaseOrder` 是写入与验收顺序。规划本身不下发规则。若缺少卡片、连接失败、定义不完整或信号冲突，先解决明确的阻碍。把计划给出的信号、发送条件、接收动作、两边拟创建的规则和初始停用状态交给用户确认。

## 米家 App → 极客版

1. 用 `gatewayReceiver` 构建关闭的极客版接收规则。创建空规则，再加入事件卡。用计划里的 DID、SIID 和 `exactEventArgument`，按 `PIID=原样信号` 过滤。将事件卡的 `output` 连到业务动作的 `trigger`，或先接测试变量卡的 `input`。

   ```sh
   xgg rule new --name "$GATEWAY_RECEIVER_NAME" --base-url "$GATEWAY_URL"
   xgg rule node add --rule-id "$GATEWAY_RECEIVER_ID" --type deviceInput \
     --device-did "$VIRTUAL_DID" --device-siid "$EVENT_SIID" \
     --device-event virtual-event --event-filter "$EVENT_PIID=$APP_TO_GATEWAY_SIGNAL" \
     --base-url "$GATEWAY_URL"
   ```

2. 把计划的 `appAction` **整个对象**放进 App JSON 的 `actions`。最小联调发送端可用手动场景，JSON 只含 `name` 和 `actions`。业务发送端可用 App 定时或设备卡触发，在同一 JSON 中添加 `trigger`。沿 [App 创建流程](app-automation.md#写米家-app-规则) 执行 `cloud scene create` 或 `cloud automation create` 的预览和确认写入。
3. 两侧读回后，按授权先启用极客版接收端。用 `xgg cloud scene run "$APP_SCENE_ID" --home-id "$HOME_ID"` 手动点发，或启用已获准的 App 自动化发送端。检查极客版接收规则日志和实际动作。

## 极客版 → 米家 App

1. 把计划的 `appTrigger` **整个对象**放进 App 接收规则 JSON 的 `trigger`。用实时 App 卡目录填 `actions`，可以引用已确认的同家庭手动场景。先预览，再按用户确认保存停用。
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

匹配信号应触发，错误信号和停用接收端应无动作。隔离测试可以用极客版局部变量打点。若 App 日志只有待匹配候选或缺口，可让隔离的 App 接收端发出**不同**的回执信号，由另一条极客版过滤路径写测试变量，再核对日志和变量。协议接受、日志候选和运行确认各自表述。使用过的测试规则按原计划停用并读回。若两侧写入只完成一半，给出已保存的两侧规则 ID 和状态，再从读回结果恢复。
