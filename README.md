# xgg · 让 AI Agent 帮你用米家

> “半夜起床只开一盏微亮的夜灯。回床十分钟后，关灯、合上窗帘。”

把这样的需求交给 Codex、Claude Code 等 Agent。它能用 xgg 查看你家的设备，设计自动化，经你确认后写进**中枢网关极客版**或**米家 App**，再查日志核对执行情况。

## 请让你的 Agent 安装

把下面这段话复制给能在电脑上执行命令的 Agent。

```text
请帮我安装 xgg，项目地址是 https://github.com/eyaeya/xiaomi-central-hub-gateway-cli
用 npm 安装 @eyaeya/xgg-cli，注册随包的 xgg-mijia-cli Skill，
确认你能读到完整 Skill 并运行 xgg。安装好后带我用米家 App 扫码登录，
列出家庭让我选择。修改设备或自动化前，先给我看方案，等我确认。
```

## xgg 能做什么

**米极桥 · 让只支持米家 App 的第三方设备参与极客版自动化**

比如，无线开关只能在 App 里配置，你想用它触发中枢里的“晚安”规则。Agent 会先对比同一家庭的两份设备清单，再核对开关卡片和中枢虚拟事件能力。支持时，App 可以把按键事件传给中枢。反过来，中枢也能发信号，让 App 控制它独有的设备。[查看米极桥的两种接法](skills/xgg-rule-authoring/references/miji-bridge.md)

| 你想做的事 | Agent 可以怎样帮忙 |
| --- | --- |
| **用极客版编排复杂规则** | 把时间、人在分区、持续时长、计数和变量连成规则图，自动排版、校验。还能备份、克隆规则，换设备时检查兼容性。 |
| **直接管理米家 App 自动化** | 没有中枢也能用。按设备事件、日出日落或小爱语音触发，组合条件、循环、通知和手动场景。支持新建、编辑、改名、启停和删除。 |
| **查清是谁动了设备** | “昨晚谁把客厅灯打开了？” 同时查 App 和中枢，追到手动场景里的具体动作，对照两侧日志看哪条规则运行过、哪一步失败了。 |
| **找中枢、查设备** | 扫码后查找中枢和局域网地址，读取设备当前状态、耗材和历史统计。按设备支持的范围调灯光、控制设备或让音箱播报。 |
| **按生活习惯调整自动化** | 经你同意后，分析 App 执行历史或用中枢持续观察。把观察到的规律交给你确认，再建议合适的时段、亮度和色温。 |

两边都能完成时，默认优先选极客版。你也可以直接指定用哪一边。

## 实机演示 · 一句话生成卧室自动化

用户告诉 Codex 哪个分区是床、过道和出入口。

<a href="卧室自动化CodeX%20需求.png"><img src="卧室自动化CodeX%20需求.png" alt="用户向 Codex 说明卧室三个传感器分区的用途" width="760"></a>

Codex 把需求拆成六个分支，写入中枢并确认规则已启用。比如，同样是经过过道，傍晚会开落地灯和夜灯，午夜后只开低亮度夜灯。**点击图片查看原图。**

<table>
  <tr>
    <th>Codex 编排与校验过程</th>
    <th>极客版中实际生成的规则图</th>
  </tr>
  <tr>
    <td align="center"><a href="卧室自动化CodeX%20回复.png"><img src="卧室自动化CodeX%20回复.png" alt="Codex 创建六个分支，校验并读回启用状态" height="440"></a></td>
    <td align="center"><a href="卧室自动化实例.png"><img src="卧室自动化实例.png" alt="中枢网关极客版中的卧室日常总控规则图" height="440"></a></td>
  </tr>
</table>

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

选择器中查找 **XGG-Mijia-CLI**（XGG：米家自动化全功能）。已安装旧版时，先更新并核验现有注册。首次安装按[安装指南](skills/xgg-rule-authoring/references/installation.md)注册整个目录，核对当前 Agent 名称、实际发现路径和 CLI 版本。以后从已安装的 [SKILL.md](skills/xgg-rule-authoring/SKILL.md) 进入，命令示例、JSON 和验收步骤都在同目录的 `references/`。

### 检查与升级

日常查询保留自动升级和 Skill 同步。需要核对时用 `xgg update --check`。更新后重新读取本机 Skill 和当前任务参考。

Copyright (C) 2026 不系 (@eyaeya)
