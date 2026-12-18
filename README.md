# xgg · 让 AI Agent 帮你用米家

> “半夜起床只开一盏微亮的夜灯。回床十分钟后，关灯、合上窗帘。”

把这样的需求交给 Codex / 小豆 / 豆包 / 千问 / WorkBuddy / 小龙虾 / Hermes 等 Agent。它能用 xgg 查看你家的设备，设计自动化，经你确认后写进**中枢网关极客版**或**米家 App**，再查日志核对执行情况。

## 请让你的 Agent 安装

把下面这段话复制给能在电脑上执行命令的 Agent。

```text
请帮我安装 xgg，项目地址是 https://github.com/eyaeya/xiaomi-central-hub-gateway-cli
用 npm 安装 @eyaeya/xgg-cli，注册随包的 xgg-mijia-cli Skill，
确认你能读到完整 Skill 并运行 xgg。安装好后带我用米家 App 扫码登录，
列出家庭让我选择。修改设备或自动化前，先给我看方案，等我确认。
```

## xgg 能做什么

**查询和控制米家设备** · “家里还有哪些灯亮着？帮我关掉客厅的灯，留着书房的。”

Agent 能按房间查看设备、读取当前状态，按设备支持的功能调节灯光、控制家电。还可以查用电趋势、控制小爱音乐，或把坏传感器关联的规则迁移到新设备。

**查看摄像头事件和当前画面** · “刚才门口有动静吗？帮我看一眼现在的情况。”

Agent 能查事件时间线和对应图片。兼容的摄像头还可按需取一张实时画面，需本机安装 FFmpeg。

**编写米家 App 自动化** · “每天日落时打开阳台灯，晚上十一点关掉。”

没有中枢也能用。Agent 能在 App 里创建自动化和手动场景，组合定时、天气、设备事件、小爱语音和推送通知，也能编辑、改名、启停或删除已有自动化。

**编排中枢网关极客版自动化** · “书房连续十分钟没人就关灯。开会模式下，别自动关。”

Agent 能找到家中的中枢，把传感器分区、持续时间和模式变量连成规则图，自动排版、校验并写入。已有规则也能备份、复制和修改。

**按生活习惯创建和调整自动化** · “看看我家夜里开灯的规律，帮我把夜灯调得更合适。”

经你同意，Agent 会分析米家 App 的自动化执行历史，或通过中枢持续观察传感器和灯光变化。它会和你核实哪些规律符合你的作息，再根据你确认的方案自动创建规则，或调整现有规则的时段、亮度和色温。

**用米极桥联动两边的设备** · “这个无线开关只有 App 能用，也能触发中枢里的‘晚安’吗？”

Agent 会对比同一家庭的两份设备清单，核对设备和中枢是否支持联动。通过虚拟事件，App 能把按键操作传给中枢，中枢也能借助 App 控制极客版无法直接操作的第三方设备。[查看米极桥的两种接法](skills/xgg-rule-authoring/references/miji-bridge.md)

**排查自动化故障** · “昨晚客厅灯刚关又亮了，是哪条规则开的？”

Agent 能对照 App 和中枢的运行日志，追踪规则调用的手动场景，查找重复控制同一设备的规则和执行失败的步骤。

你可以指定用米家 App 或极客版。两边都能实现时，Agent 默认优先推荐极客版，写入前会请你确认。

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

日常查询会自动检查更新并同步 Skill。用 `xgg update --check` 查看新版和下次可检查时间。想立即升级时，让 Agent 运行 `xgg update`，再重新读取本机 Skill。

Copyright (C) 2026 不系 (@eyaeya)
