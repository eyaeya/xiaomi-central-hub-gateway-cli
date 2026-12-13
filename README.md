# xgg · 让 AI Agent 帮你用米家

把想要的效果告诉 Codex、Claude Code 等 Agent。它可以用 xgg 查设备、编写自动化，还能根据执行日志排查问题。有中枢网关极客版时，能在中枢完成的规则优先用极客版。只有米家 App 也可以用。

## 请让你的 Agent 安装

把下面这段话复制给能在电脑上执行命令的 Agent。

```text
请帮我安装 xgg，项目地址是 https://github.com/eyaeya/xiaomi-central-hub-gateway-cli
用 npm 安装 @eyaeya/xgg-cli，注册随包的 xgg-rule-authoring Skill，
确认你能读到完整 Skill 并运行 xgg。安装好后带我用米家 App 扫码登录，
列出家庭让我选择。修改设备或自动化前，先给我看方案，等我确认。
```

## 装好后，可以这样问

- **写自动化**　“晚上有人进书房就开灯，连续十分钟没人再关。先让我看看方案。”
- **用米极桥**　“这个第三方开关只在米家 App 里看得到。能用它触发极客版的晚安规则吗？”
- **查故障**　“昨晚客厅灯为什么又亮了？帮我一起查 App 和中枢的执行记录。”
- **了解习惯**　“先告诉我能观察到什么。等我同意，观察一天再建议开灯时间。”

<details>
<summary>看一次真实的卧室自动化演示（需求、Agent 操作、网关成品）</summary>

**① 用户给 Agent 的需求 Prompt**

<a href="卧室自动化CodeX%20需求.png"><img src="卧室自动化CodeX%20需求.png" alt="卧室自动化需求 Prompt（点击查看完整原图）" width="720" loading="lazy"></a>

一句话自然语言需求，描述想要的卧室自动化效果，直接交给 Codex。

<table>
  <tr>
    <td align="center"><b>② Codex 的完整处理回显</b></td>
    <td align="center"><b>③ 网关里实际创建出的自动化</b></td>
  </tr>
  <tr>
    <td align="center"><a href="卧室自动化CodeX%20回复.png"><img src="卧室自动化CodeX%20回复.png" alt="Codex 处理过程回显（点击查看完整原图）" height="380" loading="lazy"></a></td>
    <td align="center"><a href="卧室自动化实例.png"><img src="卧室自动化实例.png" alt="中枢网关里实际创建的自动化（点击查看完整原图）" height="380" loading="lazy"></a></td>
  </tr>
  <tr>
    <td align="center">Codex 调用 <code>xgg</code> 查设备、组装规则图、表达式校验、推送保存并读日志验证的全过程。</td>
    <td align="center">中枢网关 App 里被 Agent 实际创建出来的规则图。</td>
  </tr>
</table>

</details>

使用极客版时，电脑需要能访问家中中枢所在的局域网。xgg 是非官方项目，与小米无隶属关系，未获其授权或背书。请仅在本人有权限的家庭和设备上使用。

[更新记录](RELEASE_NOTES.md) · [npm](https://www.npmjs.com/package/@eyaeya/xgg-cli) · [GPL-3.0-or-later](LICENSE) · [第三方许可](THIRD_PARTY_NOTICES.md)

---

## 安装（人类与 AI Agent）

**以下供执行安装的 Agent 使用。** 需要 Node.js 20.11+ 和 npm。先安装 CLI，再从本机读取注册与验收步骤。

```bash
npm install -g @eyaeya/xgg-cli@latest
XGG_SKILL_DIR="$(npm root -g)/@eyaeya/xgg-cli/skills/xgg-rule-authoring"
cat "$XGG_SKILL_DIR/references/installation.md"
```

按[安装指南](skills/xgg-rule-authoring/references/installation.md)注册整个目录，核对当前 Agent 名称、实际发现路径和 CLI 版本。以后从已安装的 [SKILL.md](skills/xgg-rule-authoring/SKILL.md) 进入，命令示例、JSON 和验收步骤都在同目录的 `references/`。

### 检查与升级

日常查询保留自动升级和 Skill 同步。需要核对时用 `xgg update --check`。更新后重新读取本机 Skill 和当前任务参考。

Copyright (C) 2026 不系 (@eyaeya)
