# 安装、注册和修复 xgg

已有可用的 `xgg` 和本 Skill 时，日常任务直接从 [任务入口](../SKILL.md) 开始。找不到命令时先核对 Node.js 版本、npm 全局前缀和 PATH。已装 CLI 但当前 Agent 找不到 Skill 时，直接用下方注册与核验步骤，跳过重复安装。升级与多副本问题见 [版本与更新](../SKILL.md#cli-版本与更新)。

## 安装（人类与 AI Agent）

调用名是 `xgg-mijia-cli`，选择器标题为 **XGG-Mijia-CLI**，简述为“XGG：米家自动化全功能”。先查 `npx --yes skills list --global --json`。已有旧版 `xgg-rule-authoring` 时优先运行 `xgg update`，使用新版入口复核。若旧进程提示未识别新名称，用新版再执行一次 `xgg update`，再读已注册目录。原路径和软链接可继续使用，已有有效注册时跳过 `skills add`，避免重复安装。

包内路径为兼容旧链接保留原名。新装时注册目录通常以 `xgg-mijia-cli` 结尾，核验以实际返回的 `path` 和 `agents` 为准。

只访问 npm 时，全局包内的 Skill 位于：

```sh
XGG_SKILL_DIR="$(npm root -g)/@eyaeya/xgg-cli/skills/xgg-rule-authoring"
test -r "$XGG_SKILL_DIR/SKILL.md"
```

如果 Agent 当前可以读取本机文件，直接让它从这个 `SKILL.md` 开始，继续读取同目录下的相对引用。本次会话即可按 Skill 工作。需要跨会话自动发现时，按 Agent 的本地 Skill 安装方式注册包含此文件的整个目录，并核对当前 Agent 实际发现的路径。项目内安装用该项目的 `npm root`。

米家 App 自动化读包内的 `references/app-automation.md` 和 `references/app-rule-schema.md`。极客版规则读图模型和节点目录。两侧先核对用户选定的家庭与目标。

xgg 的完整安装包含两部分：

- `@eyaeya/xgg-cli` 提供 `xgg` 命令，并自动安装匹配版本的 `@eyaeya/xgg-core`。
- `xgg-mijia-cli` Skill 告诉 Agent 如何扫码登录、直接操作米家设备，以及安全地设计、校验、写入和验收中枢网关规则。

npm 包虽然携带 Skill 的完整离线副本，但 **`npm install` 不会把它注册到 Agent 的 Skill 调用目录**。因此，即使当前由人类安装，也应默认完成 Skill 安装，方便随后交给 Agent 使用。

要求：

- Node.js 20.11 或更高版本。
- `npm`，以及可访问的 npm registry；使用 `npx` 从已安装的 npm 包注册 Skill。无法使用 skills CLI 时可按后面的手动回退复制随包 Skill。
- 安装完成后优先用米家 App 扫码授权，随后由 Agent 按目标 DID 自主取码登录中枢。网关功能仍要求本机可以访问其局域网地址；自动取码不可用时才需要用户手动提供六位码，Agent 不应提前索取。

### 推荐：完整安装 CLI 与 Skill

在 Bash 中运行以下脚本。先声明本次要验证的使用者。Agent 必须把 `AGENT_NAME` 替换成 `skills list --json` 使用的自身规范化名称（例如 `Codex`、`Claude Code`）；人类已确定后续 Agent 时也应填写其具体名称，尚未确定时才使用注释中的 `*`。`*` 只证明 Skill 已注册给当前 `skills` CLI 识别到的至少一个 Agent；确定实际调用者后，仍须改成其具体名称重跑验证。该变量只用于本机验收，不会发送给网关：

```bash
set -euo pipefail

# Agent 执行：必须替换占位符。
export XGG_AGENT_NAME="AGENT_NAME"
# 人类尚未确定后续 Agent、只做全局预装时，改用：
# export XGG_AGENT_NAME="*"

npm install -g @eyaeya/xgg-cli@latest
XGG_SKILL_DIR="$(npm root -g)/@eyaeya/xgg-cli/skills/xgg-rule-authoring"
test -r "$XGG_SKILL_DIR/SKILL.md"

XGG_VERSION="$(xgg --version)"
printf 'xgg=%s\n' "$XGG_VERSION"
npx --yes skills add \
  "$(npm root -g)/@eyaeya/xgg-cli" \
  --skill xgg-mijia-cli --global --all --yes

xgg --help >/dev/null
npx --yes skills list --global --json | node -e '
let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { raw += chunk; });
process.stdin.on("end", () => {
  const expectedAgent = process.env.XGG_AGENT_NAME;
  const skills = JSON.parse(raw);
  const skill = skills.find((item) => item.name === "xgg-mijia-cli");
  const invalidTarget = !expectedAgent || expectedAgent === "AGENT_NAME";
  const missingForTarget =
    !skill ||
    !Array.isArray(skill.agents) ||
    skill.agents.length === 0 ||
    (expectedAgent !== "*" && !skill.agents.includes(expectedAgent));
  if (invalidTarget || missingForTarget) {
    console.error(`xgg-mijia-cli is not verified for ${expectedAgent || "an explicit Agent"}`);
    process.exit(1);
  }
  console.log(
    JSON.stringify({ ok: true, verifiedFor: expectedAgent, name: skill.name, agents: skill.agents }),
  );
});
'
```

`npx --yes` 跳过 npx 自身的安装确认；`--global --all` 会把仓库中的 Skill 非交互地安装给所有受支持的 Agent。Skill 源是同一个已安装的 npm 包，版本随本机 CLI。

Agent 只有在以下条件全部成立后才能报告安装成功：

1. `xgg --version` 输出有效版本，且 `xgg --help` 以 0 退出。
2. 最后一条验证命令输出 `{"ok":true,"verifiedFor":...}`。Skill 缺失、目标仍是占位符、没有关联任何 Agent，或当前 Agent 不在 `agents` 中时，该命令必须非零退出。
3. Agent 模式下 `verifiedFor` 与自身规范化名称一致，且 `agents` 确实包含它；人类使用 `*` 预装时，输出只能作为临时检查，实际 Agent 接手前必须按其具体名称再验一次。失败时应修复安装或明确报告阻塞，不能继续假设 Agent 已加载 Skill。
4. 从当前 Agent 实际发现的目录打开 `SKILL.md` 和 `references/`。用 `diff -qr "$XGG_SKILL_DIR" "$AGENT_SKILL_DIR"` 对比随包副本与该目录（两个变量都指向完整的 `xgg-mijia-cli` 目录）。若当前会话未刷新，手动重新读取入口和任务参考，并检查新会话发现路径。

如果只想安装给特定 Agent，可把 `--all` 换成 `--agent <agent-id>`；例如 `codex` 或 `claude-code`。默认推荐 `--all`，避免安装者与之后实际调用 xgg 的 Agent 不一致。

### 从 GitHub 源码运行

```bash
set -euo pipefail

# Agent 执行：必须替换占位符。
export XGG_AGENT_NAME="AGENT_NAME"
# 人类尚未确定后续 Agent、只做全局预装时，改用：
# export XGG_AGENT_NAME="*"

git clone https://github.com/eyaeya/xiaomi-central-hub-gateway-cli.git xgg
cd xgg
corepack enable pnpm
pnpm install
pnpm build
npx --yes skills add . --global --all
node packages/cli/dist/cli.js --version
node packages/cli/dist/cli.js --help >/dev/null
npx --yes skills list --global --json | node -e '
let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => { raw += chunk; });
process.stdin.on("end", () => {
  const expectedAgent = process.env.XGG_AGENT_NAME;
  const skills = JSON.parse(raw);
  const skill = skills.find((item) => item.name === "xgg-mijia-cli");
  const invalidTarget = !expectedAgent || expectedAgent === "AGENT_NAME";
  const missingForTarget =
    !skill ||
    !Array.isArray(skill.agents) ||
    skill.agents.length === 0 ||
    (expectedAgent !== "*" && !skill.agents.includes(expectedAgent));
  if (invalidTarget || missingForTarget) {
    console.error(`xgg-mijia-cli is not verified for ${expectedAgent || "an explicit Agent"}`);
    process.exit(1);
  }
  console.log(
    JSON.stringify({ ok: true, verifiedFor: expectedAgent, name: skill.name, agents: skill.agents }),
  );
});
'
```

源码流程也必须设置 `XGG_AGENT_NAME`，并对本地 Skill 执行同一条失败即终止的验收。尚未发布到 npm 的 PR/main 变更必须使用当前 checkout 的 `node packages/cli/dist/cli.js`，并通过 `skills add .` 安装同一 checkout 的完整 Skill；重新安装全局 npm 包不会提前获得未发布代码。

### 无法使用 skills CLI 时的手动回退

`@eyaeya/xgg-cli` 包内携带完整 Skill。确认当前 Agent 的发现目录后，必须复制整个目录，不能只复制 `SKILL.md`：

```bash
set -euo pipefail
CLI_SKILL="$(npm root -g)/@eyaeya/xgg-cli/skills/xgg-rule-authoring"

# 通用 Agent 目录；Claude Code 可改成：
# AGENT_SKILL_DIR="$HOME/.claude/skills/xgg-mijia-cli"
AGENT_SKILL_DIR="$HOME/.agents/skills/xgg-mijia-cli"

test -f "$CLI_SKILL/SKILL.md"
if [ -e "$AGENT_SKILL_DIR" ] || [ -L "$AGENT_SKILL_DIR" ]; then
  echo "Refusing to overlay existing Skill directory: $AGENT_SKILL_DIR" >&2
  echo "Use skills CLI to update it, or back it up/remove it only with explicit user approval." >&2
  exit 1
fi

mkdir -p "$AGENT_SKILL_DIR"
cp -R "$CLI_SKILL/." "$AGENT_SKILL_DIR/"
test -f "$AGENT_SKILL_DIR/SKILL.md"
diff -qr "$CLI_SKILL" "$AGENT_SKILL_DIR"
```

上面的手动命令只示范通用 `~/.agents/skills/` 与 Claude Code 的 `~/.claude/skills/`。其他 Agent 必须先确认其官方 Skill 发现目录，再把 `AGENT_SKILL_DIR` 设为那个**精确的 `xgg-mijia-cli` 目录**并递归比较；不要猜路径，也不要把新文件覆盖到已有目录中。

## 快速开始

安装验收只需本地命令。用户希望连接家庭时先用 `xgg cloud status`，按 [云端登录流程](cloud-workflows.md) 复用授权或展示二维码，再用 `xgg cloud home list` 选定家庭。后续从 [任务入口](../SKILL.md) 选相应流程。写入前按 [操作保护](operations.md#登录与写前保护) 准备快照。
