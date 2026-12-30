<div align="center">

<img src="resources/icon.png" width="104" alt="Switchboard 图标">

# Switchboard

### 在一个画面里运行多个编码代理

把 Claude Code、Codex、Gemini CLI 等并排打开，把工作交给它们。<br>
代理一直在工作，只有需要你回答的事情才会来到画面上。

<a href="https://github.com/choco5958/switchboard/releases/latest"><img alt="release" src="https://img.shields.io/github/v/release/choco5958/switchboard?style=flat-square&color=2457c9"></a>
<a href="https://github.com/choco5958/switchboard/actions/workflows/test.yml"><img alt="tests" src="https://img.shields.io/github/actions/workflow/status/choco5958/switchboard/test.yml?branch=main&style=flat-square&label=tests"></a>
<img alt="macOS | Windows | Linux" src="https://img.shields.io/badge/macOS%20%7C%20Windows%20%7C%20Linux-16171a?style=flat-square">
<a href="LICENSE"><img alt="MIT" src="https://img.shields.io/github/license/choco5958/switchboard?style=flat-square&color=12703f"></a>

**[下载](https://github.com/choco5958/switchboard/releases/latest)** &nbsp;|&nbsp; [开始使用](#开始使用) &nbsp;|&nbsp; [能做什么](#能做什么) &nbsp;|&nbsp; [数据与安全](#数据与安全)

[한국어](README.ko.md) | [English](README.md) | [日本語](README.ja.md) | **简体中文**

<br>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/home-dark-zh.webp">
  <img src="docs/home-light-zh.webp" width="820" alt="主页。上方是填写新工作的输入框，下面是要回答的问题和权限确认，左侧是会话列表">
</picture>

</div>

<br>

## 适合谁

- 在多个终端里运行代理时，很容易搞不清**哪一个在等你**。
- 代理卡在一个问题上时，在你发现之前**什么都不会推进**。
- 离开座位后，**一个权限确认**就能让工作停上几个小时。

Switchboard 的名字来自电话交换台，工作方式也一样。每个会话都有一盏灯，需要你时就会亮起。按一下回答，会话就接着工作。

## 开始使用

1. **安装应用。** 从 [Releases](https://github.com/choco5958/switchboard/releases/latest) 下载适合你电脑的文件。macOS、Windows 和 Linux 的步骤见[下方](#安装)。
2. **选择文件夹，写下要做的事，按 `开始`。** 如果这台电脑上还没有代理，应用会告诉你怎么安装。
3. **去做别的事。** 会话有事要问时，左上角的 `要回答` 会亮起。按一下，看问题，选答案。

<div align="center">
<br>
<img src="docs/demo-zh.gif" width="820" alt="写下工作并开始，会话提出问题，按一下回答，做完后打开更改的代码">
<br>
<sub>这是真实的应用画面，内容为示例。</sub>
<br><br>
</div>

应用是免费的。代理使用你原有的账号运行，例如 Claude 或 ChatGPT 的套餐，Switchboard 不另外收费。

## 能做什么

<table>
<tr>
<td width="50%"><img src="docs/answer-zh.webp" alt="会话的终端下方有一个问题，推荐的答案带有标记"></td>
<td width="50%"><img src="docs/phone-zh.webp" alt="手机画面：要回答的问题和会话列表"></td>
</tr>
<tr>
<td width="50%" valign="top">
<h3>按一下就能回答</h3>
<p>问题会带着选项、代理推荐的答案和理由一起出现。点选项，或用 <code>a</code>、<code>b</code> 和 <code>Enter</code> 回答。可以补充说明，也可以稍后回答，发出的回答在 5 秒内可以撤回。</p>
</td>
<td width="50%" valign="top">
<h3>用手机回答</h3>
<p>扫描二维码即可在手机上打开页面，安装到主屏幕后像应用一样使用。可以回答问题、允许或拒绝命令、开始新会话，还能查看终端并直接输入。Telegram、Discord 和 Slack 也可以用来回答。</p>
</td>
</tr>
<tr>
<td width="50%"><img src="docs/changes-zh.webp" alt="更改的代码：左侧是文件列表，右侧并排显示更改前后的内容"></td>
<td width="50%"><img src="docs/task-zh.webp" alt="一件工作分成五步，其中两步已完成"></td>
</tr>
<tr>
<td width="50%" valign="top">
<h3>查看更改的代码</h3>
<p>会话改过的每个文件，更改前后并排显示。点击某一行，就能当场要求修改。</p>
</td>
<td width="50%" valign="top">
<h3>查看做到哪一步</h3>
<p>要做哪些事、做完了哪些，用列表或图来看。负责这些事的子代理也会一起显示。</p>
</td>
</tr>
</table>

<table>
<tr><td width="30%"><b>持续直到通过</b></td><td>指定一条命令，例如 <code>pnpm test</code>。会话每次做完，应用就运行这条命令，失败时把输出交还给会话，直到通过，或者用完你允许的 3、5 或 10 次。</td></tr>
<tr><td><b>上限解除后继续</b></td><td>因用量上限而中断的会话，会在上限解除后自动继续。如果另外添加了账号，则不必等待，直接换到那个账号。</td></tr>
<tr><td><b>单独的工作文件夹</b></td><td>同一个项目里有多个会话时，可以给每个会话单独的文件夹，避免互相覆盖文件。做完后用 <code>合并到原文件夹</code> 带回来。</td></tr>
<tr><td><b>重启后接着做</b></td><td>应用或电脑关闭时开着的会话会列在主页上。按 <code>全部重新打开</code>，就会打开同样的对话，正在工作的会话会接着做。</td></tr>
<tr><td><b>会话之间协作</b></td><td>会话可以向另一个会话提问并得到回答，也可以把工作交给别的代理。</td></tr>
<tr><td><b>定时</b></td><td>每天、工作日、每隔几分钟或只有一次，在你定好的时间让会话去做事。</td></tr>
<tr><td><b>应用里的浏览器</b></td><td>在正在制作的页面上点击要改的地方，写下怎么改。会话会收到位置、截图和页面错误。会话也能自己打开本地页面，点击检查自己的成果。</td></tr>
<tr><td><b>多个账号</b></td><td>Claude Code、Codex、Gemini、Qwen 和 Copilot 都可以添加多个账号。</td></tr>
<tr><td><b>不中断的终端</b></td><td>在 macOS 和 Linux 上，退出或更新应用时代理仍在工作，再次打开时画面原样恢复。</td></tr>
<tr><td><b>默认就安全</b></td><td>只有人能允许命令，会话无法冒充你，只安装带签名的更新。</td></tr>
<tr><td><b>自选外观</b></td><td>明暗跟随系统，另有 12 种主题和 4 种语言。</td></tr>
</table>

<details>
<summary><b>逐项详细说明</b></summary>

#### 问题与任务
- **问题**：会话用 `ask_decision` 提出问题，等待期间继续做能做的事。同一个问题不会提出两次。选好的回答会在 5 秒后发出，这段时间内可以撤回。如果应用在这期间被强制关闭，会在下次打开时发出。
- **用文字提出的问题**：Claude Code 有时不用 `ask_decision`，而是在回复的文字里提问。在 设置 > 代理 中打开 `也找出用文字提出的问题` 后，应用会找出这样的问题，放进要回答的内容里。每当可能含有问题的回复结束时，会用该会话的账号调用一次小模型（Haiku）。只列出回复中确实存在的句子，直接在终端中回答后会自动关闭。可能会有遗漏。默认关闭。
- **侧栏**：每个项目下按行列出会话，灯旁边写着 `要回答`、`工作中`、`做完`、`已停` 或 `已结束`。选中一行，该会话的终端就会打开；它提问时，问题出现在终端下方。按 `Cmd+J` 会前往下一个等待回答的会话。
- **主页**：最上面是填写新工作的输入框。下面依次是要回答的内容、要查看的会话（超过 5 分钟没有动静、达到用量上限或已断开）、刚做完的会话、工作中的会话、稍后回答的问题，以及今天完成的任务。
- **通知**：问题、权限确认、停下的会话和做完的会话都会通知你。无论在手机、聊天软件还是终端中回答，对应的通知都会从通知中心消失。
- **新问题窗口**：查看其他会话时来了问题，右下角的小窗口可以直接回答，或打开那个会话。
- **接着打开**：因终端关闭或电脑重启而断开的 Claude Code 会话，用 `接着打开` 重新打开。会打开新终端，用 `claude --resume` 继续对话，为它保存的回答在会话连接后送入。
- **过去的会话**：在 `记录` 中，按标题、内容、文件夹或分支查找这台电脑上过去的 Claude Code、Codex、Gemini CLI、Qwen Code、Copilot CLI、OpenCode、Cursor CLI 和 Crush 对话，并用该 CLI 自己的命令接着打开。Codex 压缩过的旧对话（`.jsonl.zst`）也能找到。

#### 自动继续
- **直到通过**：在会话菜单里点 `持续直到通过`，可以从项目里已有的命令中选择。如果改了之后仍以同样的方式失败，即使还有次数也会停下。命令在会话的文件夹里运行，只保存在应用中，退出应用时一起结束。
- **上限解除后**：默认开启，在 设置 > 代理 中更改。离解除还有一天以上时，由你逐个会话决定。
- **重新打开时**：最多记住最近 14 天的 20 个会话。Claude Code 会逐个重新打开对话，其他 CLI 则继续该文件夹中最近的对话。

#### 单独的工作文件夹
- 选中的文件夹里已经有别的会话在工作时，填写新工作的输入框会出现 `在单独的工作文件夹中开始`。它是在 `~/.claude-ide/worktrees` 下用自己的分支（`switchboard/…`）创建的 git 工作树，所以只适用于 git 仓库。被 git 忽略的 `.env` 文件会一起复制。要带上其他文件，用与 `.gitignore` 相同的写法写进 `.worktreeinclude` 文件。
- 尚未提交的更改不会进入新文件夹，开始之前会告诉你有多少个。
- 关闭这样的会话时，可以连同文件夹一起删除。应用会先显示删除后会丢失什么。留下的文件夹集中在 设置 > 单独的工作文件夹。

#### 会话之间协作
- 会话用 `list_sessions` 查找其他会话，用 `send_to_session` 发送请求。接收方没有单独回复就结束本轮时，最后的回答会作为结果返回。
- 用 `delegate` 把工作交给其他代理：应用会在同一项目中新开一个该代理的终端并输入工作，结果返回给委派的会话。需要应用处于打开状态。
- 发给多个会话的问题，回答会汇总后放进一轮。超过 15 分钟则先交付已到的回答。
- 接收方断开或本轮被中断时，会通知发送方。
- 用 `cancel_request` 收回委派的请求。从一个请求开始、会话之间互相委派的请求合计最多 8 次。
- 在问题菜单里点 `让其他会话代为回答`，可以把问题转交出去。发给已达用量上限的会话的回答会保留到重置后再交付。

#### 不在电脑前时
- 应用关闭、屏幕锁定或 5 分钟以上没有输入时，问题、权限确认和做完的工作会发到聊天软件和手机。在电脑前时，仍像以前一样由终端询问。macOS 上锁屏会立即生效；Windows 和 Linux 上 5 分钟没有输入才算不在。
- 拒绝权限确认时可以写上理由，理由会发给会话，会话据此另找办法。在聊天软件中，回复权限确认消息可以写上理由，回复做完的消息则成为给该会话的下一条指示。
- 每个定时都可以选择接收的代理；该代理没有会话时，应用会打开它的终端。没有需要通知的运行不会发通知。

#### 浏览器
- 点击侧栏底部的 `浏览器`，会显示正在这台电脑上运行的页面。保存开发服务器后，一个按钮就能启动它并打开页面。应用终端里 CLI 打开的本地地址也会在这里打开。
- 服务器表示在所有地址上监听时给出的 `http://0.0.0.0:8000`、`http://[::]:8000` 这类地址，会换成 `localhost` 打开。在终端里点击的地址、会话打开的地址、在地址栏输入的地址都一样。
- 会话用 `browser_*` 工具读取、点击和输入本地页面。默认只处理本机地址，在 设置 > 权限与访问 中允许后也能处理私有网络地址。
- 会话按名称选择下拉框的选项，并为日期、时间、颜色和滑块字段设置值。读取页面的结果里会带上输入框的值、下拉框已选的选项和可选的选项，以及是否勾选。不读取密码框的值。
- 会话的点击让页面请求文件时，不会弹出文件选择窗口。会话会得知这一点，并请你来选择文件。
- 页面的 `alert`、`confirm`、`prompt` 会以对话框显示。会话点击或输入期间不弹出对话框，而是把页面询问的内容告诉会话。`confirm` 按取消回答，会话把 `dialog` 设为 `accept` 重做时按确定回答。
- 页面占满整个宽度，评论和开发服务器通过工具栏的 `评论`、`开发服务器` 在右侧打开。开启 `添加评论` 时，评论栏会自动打开。

#### 终端
- 点击项目旁的 `+`，会在该文件夹中开始新会话。代理菜单里的 `只打开终端，不用代理` 会打开普通 Shell。打开的终端显示在侧栏的该项目下。
- 代理工作期间 Mac 不会睡眠。
- 从访达或资源管理器把文件拖到终端上，会输入该文件的路径。
- 从文档或网页复制的文字里即使混有看不见的行分隔符（U+2028、U+2029），也会原样粘贴到终端。会话的浏览器工具能读取含有这些字符的页面，其他 CLI 的会话也能提交含有这些字符的问题和消息。
- 按住 ⌘（Windows 和 Linux 为 Ctrl）点击终端里的网址即可打开。本机地址在应用里的浏览器中打开，其他地址在你常用的浏览器中打开。紧跟在网址后面的中文、日文、韩文不会被当作网址的一部分。带括号的网址（`…/wiki/Rust_(programming_language)`）会读到右括号为止。
- 如果希望退出应用时关闭终端，在 设置 > 代理 中开启 `退出应用时关闭终端`。在 Windows 上终端会随应用一起关闭。
- 代理首次打开某个文件夹时，应用会代替 CLI 自己的确认来询问 `信任此文件夹并开始吗？`。在 设置 > 权限与访问 中开启 `预先信任首次打开的文件夹` 后，会为 Codex、Copilot 和 Cursor 预先回答“是”。默认关闭，自带代理配置（.codex、.cursor、.mcp.json 等）的文件夹会跳过。
- 在 Claude Code 中输入 `/switchboard`，可以在侧边窗格查看该会话的工作和问题。

#### 界面
- 点击侧栏的项目即可折叠，用列表 ⋯ 菜单中的 `新建分组` 归类。按住 ⌥（Alt）点击，或在 ⋯ 菜单中选择 `收起所有项目`，可一次收起或展开所有项目。展开时也会打开已收起的分组。用 ⋯ 菜单中的 `删除分组` 或 Delete 键删除分组，里面的项目仍留在列表中。从列表中移除项目后，文件和记录仍然保留，可在 `已从列表移除的项目` 中用 `重新显示` 恢复，或用 `删除` 删去。删除的项目在该文件夹中打开新会话后会再次出现。
- 한국어、English、日本語、简体中文。初次使用时跟随系统语言。
- 14 种主题：深色、浅色、冒险日志、荧光终端、像素点阵、地铁线路图、电路板、现代终端、蓝色 DOS 窗口、Dracula、Nord、Solarized 深色与浅色、GitHub 浅色。初次使用时跟随系统的明暗。
- **更改的代码**：会话的 `更改的代码` 从会话开始时算起，任务的 `更改的代码` 从任务登记时算起，并排显示该文件夹中文件更改前后的内容。在那之前就未提交的更改不包括在内，中途提交的更改仍会显示。有单独工作文件夹的待办会显示从主分支分出后的更改。开始时的文件单独保存在 `~/.claude-ide/changes`，不会改动仓库的提交、分支和暂存区，30 天未使用即删除。仅适用于 git 仓库，同一文件夹中其他会话或你自己的修改也会显示。
- Claude 用量在侧栏最下方。点击后会显示上限解除的时间、上下文使用率、其他账号和 Codex 用量。
- 安装了 Orca 时，可以为每个待办创建工作树，并从 Linear 议题开始任务。清理工作树之前会显示将要丢失的内容：未提交的更改、未推送的提交、不在任何分支上的提交、仅存在于该处且被 git 忽略的文件（如 `.env`），以及正在该文件夹中运行的程序。

</details>

## 支持的代理

Claude Code 通过 mod 连接，其他 CLI 通过应用只为该次运行附加的连接服务器（MCP）和钩子连接。所有代理使用相同的工具，所以提问、进度、会话之间提问、委派工作和浏览器工具都与代理无关。回答和消息会输入到应用终端中。

| 代理 | 连接 | 回合结束时返回回答 | 离开时转发权限确认 | 继续过去的会话 | 用量 |
| --- | --- | :---: | :---: | :---: | :---: |
| Claude Code | mod | ✅ | ✅ | ✅ | ✅ |
| Codex | 连接服务器、钩子 | ✅ 在设置中开启 | ✅ 在设置中开启 | ✅ | ✅ |
| Gemini CLI | 扩展（在设置中开启） | ✅ | | ✅ | |
| Qwen Code | 连接服务器、钩子 | ✅ | ✅ | ✅ | |
| Copilot CLI | 连接服务器、插件 | ✅ 1.0.105 及以上 | ✅ 1.0.105 及以上 | ✅ | |
| OpenCode | 连接服务器、插件 | ✅ 2 及以上 | ✅ 2 及以上 | ✅ 2 及以上 | |
| Crush | 连接服务器、钩子 | ✅ | ✅ | ✅ 在应用中打开的 | |
| Cursor CLI | 连接服务器、插件 | | | ✅ 仅名称 | |
| Goose、Amp | 连接服务器 | | | | |
| Grok、Kimi | 仅终端 | | | | |

- **回合结束时返回回答**：对其他会话的问题、委派的工作和定时的工作，回合结束时会自动返回最后的回答。没有标记的 CLI 需要代理自己用 `send_to_session` 回答，定时的工作也收不到结果。有标记的 CLI 在使用工具时显示为工作中，停顿检测和防止休眠也可用。仍在等待回答的问题会在 Claude Code、Codex、Gemini 和 Qwen 中加到提示里。
- **委派工作**：会话调用 `delegate` 时，应用会在同一项目中新开一个该代理的终端并输入工作。你可以看着那个终端随时介入，结果会返回给委派的会话。侧栏中接手会话的那一行会显示是哪个项目委派的。
- 钩子在 macOS、Linux 和 Windows 上附加。在 Windows 上，每个 CLI 的命令都按该 CLI 运行钩子所用的 shell 编写。Codex、Gemini CLI、Qwen Code、Copilot CLI、OpenCode 和 Crush 在三个系统的 CI 中用真实的 CLI 和测试模型确认。
- `/switchboard` 面板和子代理报告只支持 Claude Code。
- Codex 需要在 设置 > 权限与访问 中开启 `也在应用中回答 Codex 的权限确认`。开启后，打开 Codex 终端时会把 Switchboard 的五个钩子（权限确认和跟踪回合）记录为 Codex 配置中受信任的钩子，离开时 Codex 关于修改文件和使用 MCP 工具的许可请求会发到应用和手机。要在沙箱外运行的命令仍只在终端中确认。
- 打开 Codex 会话时，账号面板也会显示 Codex 用量（5 小时、每周），达到上限的 Codex 会话会在重置后再收到回答和消息。没有 5 小时和每周额度、只有支出上限的席位（工作区成员）会显示该上限的使用率，达到上限后同样等到重置。
- **多个账号**：在 设置 > 账号 中为每个 CLI 添加账号，会为它建立单独的登录文件夹并打开登录终端。点击一行即可选择新会话使用的账号，重命名、重新登录和移除也在同一界面完成。所选账号达到上限期间，新会话在下一个账号上打开，所有账号共用对话记录。对于 Claude Code，在默认账号中信任的文件夹和添加的连接服务器（MCP）也会带到其他账号，切换账号后不会再次询问是否信任文件夹。对于 Claude Code 和 Codex，在默认账号中安装的插件，其他账号也照样使用。会话达到上限时，应用会结束 CLI，在新终端中用下一个账号重新打开同一对话，并请它继续之前的工作。关闭并重新打开应用（包括更新）之后，仍在运行的终端中的会话也会照样切换到下一个账号。Claude Code 和 Codex 通过用量报告发现上限，Gemini 和 Qwen 通过屏幕上的上限提示发现。Copilot 的上限无法发现，所以不会自动切换。用已添加过的登录再次登录的账号，会在设置的该行标出 `相同的登录`，两行按共用同一上限的账号处理（Claude Code 和 Gemini）。
- Qwen Code 和 OpenCode 2 无需设置即可转发权限确认：Qwen 通过只为该次运行生成的默认设置文件中的钩子，OpenCode 通过只为该次运行添加的插件。不会修改你自己的设置文件。OpenCode 的命令确认不包含要运行的完整脚本，因此命令只在终端中确认。Qwen 默认的 Auto 模式和 OpenCode 默认的规则很少询问，所以转发的确认也很少。
- Copilot CLI 1.0.105 及以上也无需设置即可转发权限确认：放在应用文件夹中的插件（`--plugin-dir`）的钩子把文件修改和命令执行的确认发送到应用和手机。要离开 Copilot 沙箱的命令无法由钩子允许，因此只在终端中确认。
- OpenCode 2 终端每次运行都使用自己的服务器（`--standalone`），即使在应用外也开着 OpenCode，每个终端也会单独连接。
- Cursor CLI 通过放在应用文件夹中的插件（`--plugin-dir`）连接服务器。Cursor 每次调用 Switchboard 工具前都会在终端中询问是否运行；在那里把工具加入允许列表（Allowlist）后，之后的运行不再询问。已在 macOS 上确认。
- Grok 1.0.77 没有文档中提到的 `--plugin-dir` 参数，`GROK_CONFIG` 也不接受连接服务器设置，因此只打开终端。
- Crush 通过 `-D` 使用应用为每个项目保留的数据文件夹来连接服务器。在应用中打开的 Crush 的对话记录保存在该文件夹中，在应用外启动的 `crush` 看不到这些记录。同一文件中的钩子会在你离开时把 Crush 要确认的命令和文件修改发到应用和手机。Crush 无需确认就会运行的内容（读取工具、`ls`、`git status` 等命令）不会发送。
- Gemini CLI 0.67 起不再读取应用每次运行时传入的配置文件，需在 设置 > 权限与访问 中开启 `为 Gemini 添加扩展` 才能连接。开启后，应用会用 `gemini extensions link` 连接其 Switchboard 扩展。在应用外启动的 Gemini 中它什么也不做。Gemini 的钩子无法允许工具，因此不转发权限确认。

列表之外的 CLI 可以在 设置 > 代理 的 `添加列表中没有的代理` 中填写命令和连接方式来添加。代理菜单显示这台电脑上已安装的代理，最下面的 `安装或添加其他代理` 可以查看其余的。

## 快捷键

| 按键 | 作用 |
| --- | --- |
| `Cmd+N` | 新会话 |
| `Cmd+J` | 下一个等待回答的会话 |
| `Cmd+1` 到 `Cmd+9` | 侧栏中该位置的会话 |
| `Cmd+K` | 查找会话、问题、项目和画面 |
| `a`、`b` 或 `1`、`2` | 选择答案 |
| `Enter` | 发送 |
| 按两次 `H` | 稍后回答 |
| `M` | 补充说明（`Cmd+Enter` 发送，`Esc` 退出） |
| `F2` | 重命名选中的会话 |
| `Cmd+,` | 设置 |
| `?` 或 `Cmd+/` | 所有快捷键 |

在 Windows 和 Linux 上用 `Ctrl` 代替 `Cmd`。回答用的按键在点一下问题之后生效，也可以在 设置 > 快捷键 中改为在窗口任何地方都能用。

## 安装

可在 macOS 13.5 或更高版本、Windows 和 Linux 上使用，并且需要至少一个代理。Claude Code 需要 2.1.309 或更高版本。应用内置 Node，无需另外安装。应用尚未获得 Apple 和 Microsoft 的代码签名，首次打开时会出现一次警告。

<details open>
<summary><b>macOS</b></summary>

1. Apple Silicon（M1 及以后）下载 `Switchboard-<版本>-mac-arm64.dmg`，Intel 下载 `-mac-x64.dmg`。芯片类型可在 苹果菜单 > 关于本机 中查看。
2. 打开 dmg，把 Switchboard 拖到"应用程序"文件夹。
3. 打开 Switchboard。出现无法验证是否含有恶意软件的提示时，点"完成"。
4. 在 系统设置 > 隐私与安全性 中，点击 Switchboard 项的"仍要打开"，输入密码后点"打开"。macOS 14 之前也可以右键点击应用 > 打开。

也可以不做第 4 步，改在终端运行 `xattr -dr com.apple.quarantine /Applications/Switchboard.app`。更新后询问钥匙串使用时，点"始终允许"。

</details>

<details>
<summary><b>Windows</b></summary>

1. 下载 `Switchboard-<版本>-win-x64.exe`；ARM 设备请下载 `-win-arm64.exe`。
2. 运行后，在"Windows 已保护你的电脑"窗口点 更多信息 > 仍要运行。
3. 选择安装文件夹并点安装，然后从开始菜单打开 Switchboard。

</details>

<details>
<summary><b>Linux</b></summary>

- AppImage: 下载 `Switchboard-<版本>-linux-x86_64.AppImage`（ARM 为 `-linux-arm64.AppImage`），用 `chmod +x` 赋予执行权限后运行。出现 FUSE 错误时安装 `libfuse2`（Ubuntu 24.04 为 `libfuse2t64`）。
- deb: 下载 `-linux-amd64.deb` 或 `-linux-arm64.deb`，用 `sudo apt install ./Switchboard-*.deb` 安装。只有 AppImage 会自动更新。

</details>

**更新**：应用会检查并下载新版本，在退出应用时安装。在 设置 > 更新 中可以查看当前版本并立即检查。应用不会因为更新而自行关闭，没有签名或签名不符的更新不会安装。在 macOS 和 Linux 上，更新期间应用终端也会继续运行。从 macOS 0.3.4 或更早版本升级时，需要手动安装一次。Linux x64 的 0.3.13 到 0.3.17 在 Ubuntu 24.04 和 22.04 上无法启动；如果正在使用这些版本，请手动下载并安装一次新版本。低于 macOS 13.5 的系统将不再收到更新。

<details>
<summary><b>连接在其他终端中打开的 Claude Code</b></summary>

应用打开的 Claude Code 终端会自动加载 mod。要连接在其他终端中打开的会话，在 Claude Code 输入框中安装 mod:

```
/plugin install ide-bridge --marketplace choco5958/switchboard
```

在 `Add marketplace?` 处按 `y`，范围选择 user。之后新打开的会话会连接，后台服务（桥接）未运行时由 mod 启动。请先打开一次应用，让 mod 知道如何启动它（`~/.claude-ide/start-bridge.json`）。

</details>

<details>
<summary><b>从源码运行</b></summary>

需要 Node.js 24 或更高版本和 pnpm。

```sh
git clone https://github.com/choco5958/switchboard.git
cd switchboard
pnpm install
pnpm run setup  # 生成 ~/.claude-ide/start-bridge.json 和 ~/.local/bin/switchboard
pnpm dev
```

移动仓库文件夹后，重新运行 `pnpm run setup`。安装包用 `pnpm dist` 生成。

</details>

## 不在电脑前时

### 手机连接

用手机回答问题、允许或拒绝权限确认，并给会话安排下一件事。还可以开始新会话、阅读更改的代码、停止正在工作的会话、查看终端并直接输入。可以安装到主屏幕，像应用一样打开。

1. 在电脑和手机上安装 [Tailscale](https://tailscale.com)，用同一个账号登录。Tailscale 会建立只有你自己的设备能互通的网络。
2. 在 设置 > 手机连接 中打开 `开启手机连接`，选择 `任何地方`，再打开 `开放手机要访问的地址`。
3. 点 `显示二维码`，用手机相机扫描。
4. 添加到主屏幕。iPhone 为 Safari 的分享按钮 > 添加到主屏幕，Android 为 Chrome 菜单（⋮）> 添加到主屏幕。首次打开 iPhone 主屏幕应用时，在电脑应用中重新显示二维码，输入旁边的 8 位代码。

点画面上方的 `接收通知`，不在电脑前时会通知你问题、权限确认和做完的工作。在 iPhone 上只有主屏幕应用才能使用。

**在终端中输入**：终端随时可以查看，但输入需要单独允许。在电脑的 设置 > 手机连接 中点击那部手机的 `允许终端输入`，然后在 10 分钟内用手机打开终端，登记面容或指纹。每次开启输入都会确认面容或指纹，5 分钟不使用或开启满 30 分钟后会再次锁定。终端和新会话需要电脑上的 Switchboard 应用处于打开状态。

<details>
<summary><b>手机不装 Tailscale 使用、只在同一 Wi-Fi 使用</b></summary>

- **Tailscale Funnel**：开启 `开放手机要访问的地址` 下方的 `接受来自其他 Wi-Fi 和移动网络的连接`，同一个 HTTPS 地址会对互联网开放，手机不装 Tailscale 也能在任何网络使用。首次需要在 Tailscale 管理页面允许这台电脑的 Funnel（设置中会显示链接）。知道地址的人可以打开页面，但内容用每部手机不同的密钥加密，只有已连接的手机能查看和回答。
- **同一 Wi-Fi（HTTP 地址）**：选择 `在同一 Wi-Fi 下`，即可不用 Tailscale。但这种连接只能用选项回答、拒绝、在终端中回答。允许权限、给会话发消息、补充说明和拒绝理由，只有通过 Tailscale HTTPS 连接的手机才能做。因为通过 HTTP 传输的页面可能被控制该网络的人替换。Tailscale IP（`100.x.y.z`）也是 HTTP，受同样限制。
- 每部手机分别连接，用设置中的 `断开连接` 断开。在 0.3.5 及更早版本连接的手机，要允许权限需要用 Tailscale HTTPS 地址的二维码重新连接。

</details>

### 连接聊天软件（Telegram、Discord、Slack）

在 设置 > 用聊天软件回答 中选择一个，按画面上的步骤创建并连接自己的机器人。连接多个时会全部发送，在其中一个回答后，其他的也会变为已回答。

- **Telegram**：向 `@BotFather` 发送 `/newbot` 创建机器人，粘贴收到的令牌。点 `获取连接码`，10 分钟内在手机上打开链接并点开始。
- **Discord**：在 Discord 开发者页面创建应用，粘贴 Bot 菜单中的令牌。把机器人加入自己的服务器，然后用私信把画面上的代码发给它。
- **Slack**：点 `创建 Slack 应用`，会打开已填好所需设置的页面。安装应用，粘贴机器人令牌（`xoxb-`）和应用令牌（`xapp-`），再把画面上的代码发给 Slack 中的 Switchboard 应用。

只会连接发送代码的那个聊天。这台电脑直接连接聊天软件，因此不需要开放端口。

在聊天软件上允许需要再点一次，隐藏了秘密值的请求不能在聊天软件上允许。连接断开又恢复后迟到的按钮点击，仍然按你的回答处理。长时间没有使用后再回答，也不会重复处理同一个回答。

### 定时

点击侧栏底部的 `定时`，再点 `新建定时`，设定名称、项目、代理、要做的事和时间。间隔至少 5 分钟。上一次运行未结束时跳过本次，关闭期间错过的运行可以选择在启动时运行一次。进入会话的运行连续失败 5 次时，会关闭该定时并通知你。该项目的会话达到用量上限期间，不会用同一登录再打开新终端，而是最多等待 30 分钟直到重置。有未达上限的账号时，在那个账号上打开。

## 在 Shell 中使用

| 命令 | 作用 |
| --- | --- |
| `switchboard sessions` | 会话列表（● 已连接） |
| `switchboard send <会话或项目> <工作或 -> [--wait] [--timeout 30m] [--info] [--json]` | 把工作交给会话，并输出类似 `m7` 的编号。`--wait` 等待结果，`--info` 作为无需回复的通知发送。`-` 读取标准输入。 |
| `switchboard status m7` | 交付工作的状态和结果 |
| `switchboard decisions`、`switchboard answer Q12 a [补充说明]` | 查看等待回答的问题并回答 |
| `switchboard waits`、`switchboard fire w3 [内容]` | 查看并唤醒会话开启的等待 |

```sh
# 测试结束后，唤醒等待该结果的会话
pnpm test; switchboard fire w3 "测试结束: 退出码 $?"
```

退出码：0 完成，1 失败，2 命令行错误，3 会话在等待你的回答，4 超时（会话继续工作），5 桥接未运行或没有该会话。命令在 macOS 和 Linux 上位于 `~/.local/bin`，在 Windows 上位于 `%USERPROFILE%\.claude-ide\bin`。

用这个命令发送的内容会以"来自 Shell 的输入"标注后进入会话，不会被当作你的指示。`switchboard answer` 在代理会话内不会执行。

<details>
<summary><b>会话使用的工具</b></summary>

| 工具 | 作用 |
| --- | --- |
| `ask_decision` | 向人提出问题并立即返回，会话继续工作。 |
| `set_task` | 创建任务，或更新阶段、当前待办和测试结果。 |
| `plan_nodes`、`update_node` | 把任务分成待办，并说明每个待办的进展。 |
| `node_worktree` | 为待办创建 Orca 工作树，只在会话文件夹内工作。 |
| `open_in_ide` | 在内置浏览器中打开页面或开发服务器；新命令需要在应用中确认。 |
| `list_sessions`、`send_to_session` | 查看其他会话，发送请求或信息。 |
| `delegate` | 在同一项目中打开其他代理的终端并把工作交给它。 |
| `cancel_request` | 取消自己委派的请求。 |
| `await_event`、`close_wait` | 开启和关闭等待构建、部署等外部工作的等待。 |
| `routine_no_update`、`routine_report_failure` | 记录定时运行没有需要通知的内容或运行失败。 |
| `browser_snapshot`、`browser_click`、`browser_type`、`browser_navigate`、`browser_console`、`browser_screenshot` | 读取并操作内置浏览器中的本地页面。 |
| `check_answers` | 供其他编码 CLI 使用。在应用外运行的会话取回尚未收到的回答。 |

</details>

## 数据与安全

- **所有数据只保存在这台电脑上**（`~/.claude-ide/`，仅本人可读）。只有开启手机连接时才会有可从外部访问的端口。
- **只安装带签名的更新。** 每次发布都会给更新信息签名，应用用固定的公钥验证。
- **只有人能允许权限。** 允许需要应用的密钥（用系统钥匙串加密），每次允许都用该密钥签名。有 Shell 权限的会话直接请求桥接或修改数据库，也无法允许自己的请求。应用只把密钥发给已证明持有该密钥的桥接和终端主机。
- **会话无法冒充你。** 来自 Shell 命令的内容会标明来源并放在边界内，必须有会话注册时获得的令牌才能处理该会话的回答和请求。
- **手机**：每部手机用不同的密钥加密全部请求和响应（ChaCha20-Poly1305），同一请求不能重放。只有通过 Tailscale HTTPS 连接的手机可以允许权限。在终端中输入，只限在电脑上允许过、并确认了面容或指纹的手机。
- **远程批准**会显示命令原文以及关闭沙箱等设置。无法完整显示的请求和要在沙箱外运行的命令，只在终端询问。
- **会离开电脑的内容**：连接聊天软件后，问题和权限确认的内容会经过聊天软件服务器；手机通知会经过推送服务器。两者都会隐藏看起来像令牌的值、写在命令行里的密码、韩国居民登记号、银行卡号和韩国手机号（保留后四位），通知内容经过加密，推送服务器无法读取。账号邮箱在界面上隐藏，不会发送到任何地方。

<details>
<summary><b>安全详情</b></summary>

- 套接字和数据库为 0600，文件夹为 0700。在 Windows 上，桥接只在 127.0.0.1 上开放端口，只回应带有每次启动生成的令牌的请求。
- 权限确认回答、离开状态、聊天软件设置、定时、设置变更和会话控制只能由应用执行。mod 先启动的桥接没有密钥，应用启动时会重新启动一次。
- 不带应用密钥读取的界面状态会隐藏权限请求中的秘密值，并去掉终端键和会话令牌。
- 只向应用为该代理打开的终端输入回答，CLI 显示确认菜单时会等待，按 Enter 之前也会再检查一次。
- 会话的浏览器工具默认只打开本机地址。浏览器工具和界面评论的脚本在与页面隔离的环境中运行。
- 会话用 `open_in_ide` 添加的开发服务器命令，在首次运行（以及每次变化）时由应用显示原文和文件夹并请求确认。含有隐藏字符的命令会被拒绝。
- 手机连接在开启前不会开放。开启后只接受来自本机、私有网络和 Tailscale 的连接，并检查 Tailscale serve 添加的 `X-Forwarded-Proto: https` 和这台电脑的 HTTPS 名称。关闭手机连接或桥接停止时，Tailscale HTTPS 也会关闭。失败请求较多的地址会被暂时封锁。
- 含有隐藏字符或改变文字顺序字符的命令会显示为 `[U+202E]` 这样的标记，不能在手机和聊天软件上允许。
- 应用可执行文件禁用了 `NODE_OPTIONS` 和 `--inspect`。
- 给代理 Shell 权限时，建议用 Claude Code 沙箱阻止访问 `~/.claude-ide`。
- 工作日志 7 天后删除。

</details>

## 架构与开发

```mermaid
flowchart LR
  cc["Claude Code"] -- "mod" --> bridge
  cli["Codex、Gemini 等"] -- "MCP" --> bridge
  cmd["switchboard 命令"] --> bridge
  phone["手机、聊天软件"] <--> bridge
  bridge[("桥接<br/>本地套接字 + SQLite")] <--> app["Switchboard 应用"]
  app <--> host["终端主机"]
```

<details>
<summary><b>目录结构与开发命令</b></summary>

| 目录 | 作用 |
| --- | --- |
| `bridge/` | 本地中继服务器，使用 `~/.claude-ide/bridge.sock` 和 SQLite。定时运行、聊天软件和手机连接也在这里运行。 |
| `mod/` | Claude Code mod `ide-bridge`。注册工具，把回答送进会话，绘制 `/switchboard` 窗格。 |
| `mcp/` | 供其他编码 CLI 使用的 MCP 服务器（stdio）。 |
| `scripts/` | 安装脚本、`switchboard` 命令和发布签名脚本。 |
| `src/` | 应用界面（React）、Node 端逻辑和终端主机。开发用的 Electron 外壳也在这里。 |
| `src-tauri/` | 发布版应用的外壳（Tauri、Rust）：窗口、内置浏览器和系统功能。 |

```sh
pnpm test        # 桥接、mod、脚本 (node:test) 和界面逻辑 (vitest)
pnpm typecheck
pnpm build && pnpm start
claude plugin test mod
```

测试会清除真实账号的环境变量，并在临时主目录中运行。界面检查使用与真实数据隔离的桥接:

```sh
CLAUDE_IDE_SOCKET=/tmp/sb/b.sock CLAUDE_IDE_DB=/tmp/sb/ide.db node bridge/server.ts &
CLAUDE_IDE_SOCKET=/tmp/sb/b.sock CLAUDE_IDE_CAPTURE=/tmp/sb/shot.png pnpm exec electron .
```

设置 `CLAUDE_IDE_CAPTURE` 后，应用不显示窗口，把界面保存为 PNG 后退出。添加主题的方法见 [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md)。

</details>

## 许可证

[MIT](LICENSE)
