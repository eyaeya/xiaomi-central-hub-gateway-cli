# ADR 0020：npm 使用 GitHub Actions 短期发布凭据

日期：2026-11-30。原发布工作流在 3.2.3 的 `npm whoami` 返回 `E401`。长期 token 需要轮换，npm 也已公告限制绕过双重验证的 granular access token 直接发布。

`@eyaeya/xgg-core` 和 `@eyaeya/xgg-cli` 分别配置 npm Trusted Publisher。配置只允许 GitHub 仓库 `eyaeya/xiaomi-central-hub-gateway-cli` 的 `publish-npm.yml` 直接发布，工作流使用 `id-token: write` 获取短期凭据。发布前继续验证 tag 在 `main` 的历史中，实际发布使用同一 tag 的两个 tarball，Core 先于 CLI。保留 provenance。

构建和冒烟测试仍用项目最低支持的 Node.js 20.11.1。发布阶段切换到 Node.js 22.22.0 与 npm 11.21.0，满足 npm 对 Trusted Publishing 的运行时要求。日常构建不需要 npm 认证。

改动认证后，可在 `main` 上分发已发布的 tag，启用 `auth_check_only`。

```bash
gh workflow run publish-npm.yml --ref main -f tag=v3.2.3 -f auth_check_only=true
```

该模式验证两个包均能从 npm 获得本次运行的 OIDC 发布凭据。npm dry run 只做认证与发布预检。两个上传步骤由工作流输入显式禁用，`latest` 与已发布内容不变。验证通过后移除旧的 `NPM_TOKEN` 仓库 secret。

[npm Trusted Publishing 文档](https://docs.npmjs.com/trusted-publishers/)
