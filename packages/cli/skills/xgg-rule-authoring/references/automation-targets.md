# 米家自动化选侧

这一步决定新规则编排在哪一侧。查询、排障和已有规则的操作，按规则或设备的实际来源走相应入口。

## 选侧顺序

| 情况 | Agent 决策 |
| --- | --- |
| 用户指定 App 或极客版 | 按指定侧查能力。该侧遇到缺口时提出可行替代，由用户决定是否换侧。 |
| 用户未指定，极客版可承载整条规则 | 优先使用极客版。查实际设备、触发和动作能力后，进入 [极客版规则图流程](../SKILL.md#极客版编排目标)。 |
| 极客版仅缺一段设备触发或动作，另一段需要网关能力 | 核对 App 的对应设备卡和两侧桥接载体，考虑 [米极桥](miji-bridge.md)。按信号方向分工，把网关可承载的编排留在极客版。 |
| 已确认家庭没有极客版，或需要 App 独有能力且整条规则可在 App 实现 | 用 [App 自动化流程](app-automation.md) 检查同家庭实时卡片和写入能力。仅需单侧时使用单侧规则。 |
| 极客版归属、连接或能力尚未核实 | 查清缺失证据。无法核实且 App 可实现时，向用户说明取舍并让用户确认。 |

App 规则可以由服务端判定为本地执行，`scene.execution.location` 是已保存的执行位置元数据。选侧仍按用户指定及两侧实际可编排能力，离线可用性需要独立实机证据。

## 无明确目标时如何读取 `recommend`

复用选定家庭的米家账号授权。此命令用于推荐，接下来仍要核对设备和规则条件。

```sh
xgg automation recommend --home-id "$HOME_ID"
```

- `recommendedTarget: "gateway"` 表示进入极客版核验。云端取址和页面探测有结果时也可能给出这项推荐。执行网关查询前用 [定位与登录](gateway-discovery.md) 核对同家庭的 DID、管理地址、可用会话，再看 `device list --include-ghost`、`device spec` 和目标设备的事件、属性与动作。设备出现在清单里只是第一步。
- `recommendedTarget: "app"` 来自 `state: "not-found"`，表示本次发现没有找到网关候选。用户知道有中枢时按实际型号、地址或现有会话复核。推荐 App 后仍要查实时卡片。
- `recommendedTarget: null` 表示证据不足。看 `state`、`limited` 和 `candidates`。例如 `unverified` 表示有候选但没验证，`multiple` 表示有多个已验证候选。先核对实际位置、可达性及用户选中的中枢。
- `selectedTarget` 只是 `--target app|gateway` 传入的用户选择，可能与推荐不同。线上写入遵循用户选择。看到 `requiresConfirmation: true` 时，把家庭、选侧理由、规则行为与启用状态交给用户确认。

已有**同家庭已核对**的 DID、管理地址和会话时可精确复核：

```sh
xgg automation recommend --home-id "$HOME_ID" --gateway-did "$GATEWAY_DID" \
  --base-url "$GATEWAY_URL" --session-file "$SESSION_FILE"
```

仅在使用自定义会话文件时传 `--session-file`。结果里的 `liveGateway` 表示本次已按目标 DID 核实在线会话和设备归属。会话不可用时依 [网关登录流程](gateway-discovery.md) 建立或恢复。最终用实际规则所需的设备能力决定是否选择这边。

## 已有规则与跨侧排障

用户给出 App 规则或手动场景时就地查询。给出极客版规则时用同一网关的 `rule view` 或 `rule logs`。用户不清楚两侧来源时，先做 [同家庭排障](app-automation.md#读取与排障)，按来源、名称及精确 ID 消歧，再确认要操作的对象。
