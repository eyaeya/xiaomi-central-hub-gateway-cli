# 云端扫码授权与 Agent 工作流

实现：`packages/core/src/cloud/auth.ts`；CLI：`packages/cli/src/commands/cloud-login.ts`。
本次审查改进已有认证流程，没有新增云端 HTTP 接口。HTTP JSON 仍经过
`accountSchema`、`CredentialSchema`、`pendingSchema` 校验；fake HTTP/store 单测覆盖
扫码开始、回调、刷新、域名限制、到期与等待，不把实际登录凭据保存到 fixtures。
二维码依赖决策见 [ADR 0015](../adr/0015-agent-cloud-qr-login.md)。

## 扫码等待与兼容入口

支持读取命令实时输出时，运行 `xgg cloud login --wait`。已有有效授权时直接返回
`authenticated:true`。需要扫码时，CLI 先发起小米的 `lp` 长轮询，再输出一行
`status:"waiting"` 和 `qrMarkdown`、`qrImagePath`、`expiresAt`。展示图片并在同一命令
仍运行时用米家 App 扫码和确认。同一 `--auth-file` 只运行一个等待命令。
`--wait` 使用逐行 JSON，默认等待至二维码过期，最多 120 秒。它可与 `--restart`
一起使用，不能与 `--complete` 或 `--pretty` 同用。认证成功另输出一行
`authenticated:true`。缩短了 `--wait-ms` 且二维码仍有效时，最后一行是 `pending`，
可立即用返回的 `nextCommand.argv` 继续同一码。

只支持单条 JSON 的调用保持两步模式。

```bash
xgg cloud login
# 启动返回的继续命令，在它仍运行时展示二维码并扫码确认。
xgg cloud login --complete --wait-ms 60000
```

开始命令在需要扫码时返回 `status:"pending"`。`nextCommand.argv` 保留绝对认证文件路径
以及指定的 timeout、等待时间和 pretty 选项，`nextAction` 是等价的 POSIX 命令。默认继续
命令请求 60 秒。手动裸 `--complete` 仍默认 20 秒，允许 1–60000 毫秒。等待结束仍为
`pending` 时立即继续，二维码与 PNG 路径保持一致。二维码到期报 `AUTH_REQUIRED`
（`reason:"qr-expired"`），需要重新开始。网络和取消仍按原错误契约返回。

开始后只展示二维码、未同时运行长轮询，可能在小米确认页触发 `70036`。浏览器入口
`loginUrl` 和兼容字段 `qrUrl` 都含短期登录上下文，只在当前授权会话使用。机器首次
请求仍使用 JSON 模式，转给浏览器的参数去除 `_json`，让无会话浏览器进入网页登录页。升级前生成的未过期链接仍复用原 ticket，
需要更新该链接时可用 `--restart`。

重复 `cloud login` 默认复用尚未到期的二维码，避免用户扫描旧图时 CLI 已换成新的 lp。
`cloud login --restart` 显式替换 pending；若本地凭据 JSON/结构损坏，也允许清理坏文件
重新扫码。正常有效授权仍复用；切换账户应先显式 logout。读取权限或 I/O 错误不会被
当作坏凭据自动删除。日常设备命令始终不会修改坏凭据来触发隐式登录。

## 私有工件与云端取码

默认凭据兼容 `~/.config/mijia-api/auth.json`。待扫码上下文保存为相邻 `.pending`，
二维码目录为 `<auth-file>.qr/`，图片名为 `login-<pending-identity-hash>.png`：
同一个 pending 复用相同路径，新 pending 使用新路径，避免聊天图片缓存显示旧二维码。
文件名只含不可逆摘要，不含原始授权 URL。PNG 是本地生成，
不访问第三方二维码网站。目录权限 0700、原子写入的 PNG 和凭据权限 0600；不同
auth-file 使用不同二维码目录。完成授权或 logout 仅清理本 CLI 的 `login-<24位hex>.png`
及旧版 `login.png`，再尝试移除空目录；展示 pending 时保留当前图并清理其他已知旧图。
其他文件与子目录不会被删除，不递归清理。

云端授权和网关会话是两个状态。网关认证错误优先执行 `cloud login`，再对已确定的
实际承载中枢的设备 DID（独立中枢、路由器、屏幕、音箱或智能存储等）执行 `cloud gateway login --did <DID>`。后者在内存中
取得并使用六位码，参见 [cloud-gateway.md](cloud-gateway.md)。只有不支持云端取码、
无法明确目标或用户选择手动路径时才询问缺失的完整管理 URL（或 IP 与端口）及当前六位码；网络不通先排查连接。云端授权可以刷新，但不保证永久有效。

## 验证边界

新增单测用 fake HTTP/内存 store 验证 pending 复用、显式恢复、等待与过期，CLI 单测
用 fake 文件操作验证实际 PNG 编码、权限、原子改名、账号隔离、清理及 JSON 输出。
新的真实扫码确认与图像展示应由当次集成验收记录证明，不能用这些单测代替。
