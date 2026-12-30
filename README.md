<div align="center">

<img src="resources/icon.png" width="104" alt="Switchboard icon">

# Switchboard

### Direct many coding agents from one screen

Run several Claude Code, Codex and Gemini CLI sessions and hand them work.<br>
The agents keep working, and only the questions that need you land in one place.

<a href="https://github.com/choco5958/switchboard/releases/latest"><img alt="release" src="https://img.shields.io/github/v/release/choco5958/switchboard?style=flat-square&color=6366f1"></a>
<a href="https://github.com/choco5958/switchboard/actions/workflows/test.yml"><img alt="tests" src="https://img.shields.io/github/actions/workflow/status/choco5958/switchboard/test.yml?branch=main&style=flat-square&label=tests"></a>
<img alt="macOS | Windows | Linux" src="https://img.shields.io/badge/macOS%20%7C%20Windows%20%7C%20Linux-0f1424?style=flat-square&logo=tauri&logoColor=ffc131">
<a href="LICENSE"><img alt="MIT" src="https://img.shields.io/github/license/choco5958/switchboard?style=flat-square&color=22c55e"></a>

**[Download](https://github.com/choco5958/switchboard/releases/latest)** &nbsp;|&nbsp; [Install](#install) &nbsp;|&nbsp; [Features](#features) &nbsp;|&nbsp; [Security](#data-and-security)

[한국어](README.ko.md) | **English** | [日本語](README.ja.md) | [简体中文](README.zh-CN.md)

<br>

<a href="https://cdn.jsdelivr.net/gh/choco5958/switchboard@main/docs/intro-en.mp4"><img src="docs/intro-en-preview.gif" width="760" alt="Switchboard intro video (58s)"></a><br>
<sub><a href="https://cdn.jsdelivr.net/gh/choco5958/switchboard@main/docs/intro-en.mp4">▶ Click to watch the full video with sound (58s)</a></sub>

</div>

<br>

## Who it is for

- With agents in many terminals, you lose track of **who is waiting on what**.
- While an agent sits on one question, **nothing moves**.
- Step away, and **one permission prompt** can stall work for hours.

In Switchboard, a session posts its question to a decision queue and keeps working. You answer with a key press, and the answer goes back to that session as a prompt. While you are away, questions and permission asks reach your phone and Telegram.

## Features

<table>
<tr>
<td width="50%"><img src="docs/decision-en.jpg" alt="Decision queue"></td>
<td width="50%"><img src="docs/task-en.jpg" alt="Task stages and progress graph"></td>
</tr>
<tr>
<td width="50%" valign="top">
<h3>🗳️ Decide with one key</h3>
Sessions post options, a recommendation and the reason for it. Press an option right on the home screen, or pick with <code>a</code>, <code>b</code> under the session and send with <code>Enter</code>. You can also hold a question or answer with a note. You can take an answer back within 5 seconds of sending it. If the app is force-quit in that time, the answer goes through on the next launch.
</td>
<td width="50%" valign="top">
<h3>📊 Stages and a live progress graph</h3>
Requirements, design, work and done stages, with progress per node. See how far each subagent has got, as it happens.
</td>
</tr>
<tr>
<td width="50%"><img src="docs/picker-en.jpg" alt="Agent picker"></td>
<td width="50%"><img src="docs/palette-en.jpg" alt="Find"></td>
</tr>
<tr>
<td width="50%" valign="top">
<h3>🧩 Bring the agents you use</h3>
Press <code>+</code> beside a project in the sidebar and pick an installed CLI. Each CLI's own config files are left alone, and the last agent you picked becomes the default.
</td>
<td width="50%" valign="top">
<h3>⌘K to anything</h3>
Jump to any session, task or decision question. Gather projects into groups and fold them away.
</td>
</tr>
</table>

<table>
<tr><td width="26%">🤝 <b>Sessions working together</b></td><td>Ask another session and get its answer back. Hand work to another agent and a terminal of that agent opens for it. Collect answers from several sessions into one turn, and take back work you handed off.</td></tr>
<tr><td width="26%">📱 <b>While you are away</b></td><td>Answer decisions and your agents' permission asks from your phone or Telegram, on any network.</td></tr>
<tr><td width="26%">⏰ <b>Scheduled prompts</b></td><td>Send a prompt to a session daily, on weekdays, at an interval or once.</td></tr>
<tr><td width="26%">🔍 <b>Fix what you see</b></td><td>Click an element in the in-app browser to leave a comment with its location, a screenshot and console errors. Sessions click through local pages to check their work.</td></tr>
<tr><td width="26%">🖥️ <b>Terminals that keep going</b></td><td>On macOS and Linux, agents in the terminals keep working when you quit or update the app, and come back as they were when you reopen it.</td></tr>
<tr><td width="26%">👥 <b>Several accounts</b></td><td>Add several accounts to Claude Code, Codex, Gemini, Qwen and Copilot. When one account hits its limit, the same conversation reopens on the next one.</td></tr>
<tr><td width="26%">🔒 <b>Safe by default</b></td><td>Only signed updates install. Only the app and phones paired over HTTPS can allow permission asks, and sessions cannot pose as you.</td></tr>
<tr><td width="26%">🎨 <b>Your look</b></td><td>14 themes and 4 languages. Claude usage sits at the bottom of the sidebar, context use and Codex usage in the account panel above it.</td></tr>
</table>

<details>
<summary><b>More on the features</b></summary>

#### Decisions and tasks
- **Decision queue**: a session posts a question with `ask_decision` and goes on working without waiting. The same question is never posted twice.
- **Questions asked in plain text**: Claude Code sometimes asks in its answer instead of posting a question. Turn on `Post questions asked in plain text too` in Settings > Agent CLIs and the app finds such a question and posts it as a decision question. Each time an answer that may ask something ends, a small model (Haiku) is called once on the session's own account. Only sentences that are really in the answer are posted, and they close by themselves when you reply in the terminal. It can miss a question. Off by default.
- **Pick a session, watch, answer**: each project in the sidebar lists its sessions. Pick one and its terminal opens in the middle; when it asks something, the answer area sits under the terminal. Each row shows `Question`, `Permission`, `Stalled`, `At limit`, `Dropped` or `Working`.
- **Home**: decisions and permission asks gather here to answer on the spot, with the sessions stalled mid-reply for over 5 minutes, at a usage limit or dropped, the ones working, and what finished today. Stalled sessions and lifted limits also come as notifications. A decision or permission notification leaves the notification center once you answer it anywhere: the phone, Telegram or the terminal.
- **New question window**: when a question comes in while you look at another session, a small window in the bottom right answers it or opens its session. After answering, `Next` goes to the next question.
- **Reopen a dropped session**: a Claude Code session that dropped because its terminal closed or the computer restarted opens again from `Resume in a terminal` on the session or task view. A new terminal continues the conversation with `claude --resume`, and the answers kept for it go in once it connects.
- **Past sessions**: find earlier conversations of Claude Code, Codex, Gemini CLI, Qwen Code, Copilot CLI, OpenCode, Cursor CLI and Crush on this computer by title, text, folder or branch, and resume one in a terminal with that CLI's own resume command. Older conversations that Codex has compressed (`.jsonl.zst`) are found too.

#### Sessions working together
- A session finds others with `list_sessions` and sends a request with `send_to_session`. If the receiver ends its turn without replying, its last answer comes back as the result.
- `delegate` hands work to another agent: the app opens a new terminal of that agent in the same project and types the work in, and the result goes back to the session that handed it off. It needs the app open.
- Answers to a question sent to several sessions are collected into one turn. After 15 minutes, the ones that arrived go first.
- If the receiver drops or its turn is interrupted, the sender is told.
- `cancel_request` takes back a request. Requests passed between sessions from one starting request are capped at 8 in total.
- A decision can be handed to another session to answer. Answers for a session at its usage limit are held until the limit resets.

#### While you are away
- When the app is closed, the screen is locked or there has been no input for 5 minutes, decisions and permission asks go to Telegram and your phone. At your desk, the terminal asks as usual. On macOS a locked screen counts at once; on Windows and Linux you count as away after 5 minutes without input.
- When you deny a permission ask you can add a reason, and the session gets it and looks for another way. In Telegram, reply to the permission ask with the reason.
- Each scheduled prompt names the agent it goes to; if that agent has no session, the app opens its terminal. Runs with nothing to report send no notification.

#### Fix what you see
- Register a dev server, start it and open it in the in-app browser. Local addresses a CLI opens in an app terminal open there too.
- An address a server prints for listening on every address of this computer, such as `http://0.0.0.0:8000` or `http://[::]:8000`, opens as `localhost` in the in-app browser. This holds for an address pressed in a terminal, one a session opens and one typed in the address field.
- Sessions read, click and type in local pages with the `browser_*` tools. By default they reach only this computer's addresses; allow private network addresses in Settings > Permissions and access.
- Sessions choose a select's option by its name and set date, time, color and slider fields. A reading of the page shows each field's value, a select's choice and options, and whether a checkbox is checked. The value of a password field is never read.
- When a session's click makes the page ask for a file, no file dialog opens. The session is told, and asks you to choose the file.
- A page's `alert`, `confirm` and `prompt` open as dialogs. While a session clicks or types, no dialog opens and the session is told what the page asked. A `confirm` gets Cancel, and OK when the session repeats the action with `dialog` set to `accept`.
- The page takes the full width; open comments and dev servers on the right with `Comments` and `Dev servers` in the toolbar. Turning on comment mode or leaving a comment opens the comments by itself.

#### Terminals
- `+` beside a project in the sidebar opens an installed agent or a plain shell there. The terminal shows up as a session under that project.
- Your Mac does not sleep while an agent is working.
- Drag a file from Finder or Explorer onto a terminal to type its path.
- Text copied from a document or a web page may carry invisible line separators (U+2028, U+2029). Such text pastes into a terminal as it is. A session's browser tools read a page that holds them, and sessions of other CLIs post decision questions and messages that hold them.
- Hold ⌘ (Ctrl on Windows and Linux) and click a web address in a terminal to open it. An address on this computer opens in the in-app browser, any other in your own browser. Korean, Japanese or Chinese words written right after an address are not read as part of it. An address with brackets in it (`…/wiki/Rust_(programming_language)`) is read up to its closing bracket.
- To close the terminals when the app quits, turn on `Close terminals when the app quits` in Settings > Agent CLIs. On Windows the terminals close with the app.
- When turned on in Settings > Permissions and access, the app answers yes ahead of time to the folder trust question of Codex, Copilot and Cursor for a folder they open for the first time. It is off by default and skips folders with agent config of their own (.codex, .cursor, .mcp.json and so on).
- Type `/switchboard` in Claude Code to see that session's flow and decisions in a side pane.

#### Display
- Click a project in the sidebar to fold it, and gather projects with `+ Group`. Click with ⌥ (Alt) held, or pick `Collapse all projects` in its ⋯ menu, to fold or unfold every project at once. Unfolding opens closed groups too. Delete a group with `Delete group` in its ⋯ menu or the Delete key; its projects stay in the list. Removing a project from the list keeps its files and history; under `Removed from the list`, `Show again` brings it back and `Remove` takes it out for good. A removed project comes back when a new session opens in its folder.
- 한국어, English, 日本語, 简体中文; it follows the OS language at first.
- 14 themes: Classic navy dark and light, Adventure journal, Phosphor terminal, Pixel dots, Subway map, Circuit board, Modern terminal, Blue DOS window, Dracula, Nord, Solarized Dark and Light, GitHub Light.
- **Changed code**: `Changed code` on the task view shows the files that changed in the folder since the task was registered, before and after side by side. Changes left uncommitted from before are not in it, and what was committed on the way still is. Press a line to send the session a request about it. A node with a worktree shows what changed since it left the main branch. The files as they were at the start are kept apart in `~/.claude-ide/changes`, your repository's commits, branches and staging are not touched, and what goes unused for 30 days is deleted. It works in git repositories only, and edits by other sessions in the folder or by you show up too.
- With Orca installed, each node can get a worktree, and a Linear issue can start a task. Before you remove a worktree, the app shows what would be lost: uncommitted changes, unpushed commits, commits on no branch, git-ignored files found only there (such as an `.env`), and the programs running in it.

</details>

## Supported agents

Claude Code connects through a mod; other CLIs connect through a server (MCP) and hooks the app attaches to that run only. Every agent uses the same tools, so task reports, decision questions, asking other sessions, handing off work and the browser tools work whatever the agent. Answers and messages are typed into the app terminal.

| Agent | Connection | Last answer sent back | Permission asks while away | Resume past sessions | Usage |
| --- | --- | :---: | :---: | :---: | :---: |
| Claude Code | mod | ✅ | ✅ | ✅ | ✅ |
| Codex | server, hooks | ✅ turn on in Settings | ✅ turn on in Settings | ✅ | ✅ |
| Gemini CLI | extension (turn on in Settings) | ✅ | | ✅ | |
| Qwen Code | server, hooks | ✅ | ✅ | ✅ | |
| Copilot CLI | server, plugin | ✅ 1.0.105 and later | ✅ 1.0.105 and later | ✅ | |
| OpenCode | server, plugin | ✅ 2 and later | ✅ 2 and later | ✅ 2 and later | |
| Crush | server, hooks | ✅ | ✅ | ✅ opened in the app | |
| Cursor CLI | server, plugin | | | ✅ by name | |
| Goose, Amp | server | | | | |
| Grok, Kimi | terminal only | | | | |

- **Last answer sent back**: when a turn ends, its last answer goes back on its own to another session's question, delegated work or a scheduled prompt. Without it, the agent has to answer with `send_to_session` itself, and a scheduled prompt gets no result. With it, the session shows as working while a tool runs, and stall detection and keeping the computer awake work too. Waiting decision questions are added to the prompt in Claude Code, Codex, Gemini and Qwen.
- **Handing off work**: when a session calls `delegate`, the app opens a new terminal of that agent in the same project and types the work in. You can watch that terminal and step in; the result goes back to the session that handed it off. The sidebar row of the session that took it says which project handed it over.
- Hooks attach on macOS, Linux and Windows. On Windows each CLI's command is written for the shell that CLI runs its hooks in. Codex, Gemini CLI, Qwen Code, Copilot CLI, OpenCode and Crush are checked with the real CLI and a test model in CI on all three systems.
- The `/switchboard` panel and subagent reports work with Claude Code only.
- Turn on the Codex relay in Settings > Permissions and access. Opening a Codex terminal then records Switchboard's five hooks (the permission ask and the turn) as trusted in your Codex config, and while you are away Codex's asks to change files or use MCP tools go to the app and your phone. Commands that would run outside the sandbox are still asked in the terminal only.
- While a Codex session is open, the account panel also shows Codex usage (5 hours, week), and a Codex session at its limit gets answers and messages after the reset. A seat with a spend limit instead of the 5-hour and weekly ones (a workspace member's) shows how much of that limit is used, and is held the same way once it is reached.
- **Several accounts**: adding an account for a CLI in Settings > Accounts makes a login folder of its own and opens a terminal to sign in. Press a row to pick the account new sessions use; renaming, signing in again and removing are on the same screen. While the picked account is at its limit, new sessions open on the next one, and all accounts share the conversation history. For Claude Code, the folders trusted and the MCP servers added on the default account carry over to the other accounts, so moving to another account does not ask the folder trust question again. For Claude Code and Codex, the plugins installed on the default account are used on the other accounts as well. When a session hits its limit, the app ends the CLI, reopens the same conversation on the next account in a new terminal and asks it to carry on. Sessions in terminals that outlive the app (a quit, an update) are still moved once it is open again. Claude Code and Codex are caught by their usage reports, Gemini and Qwen by the limit text on screen. Copilot's limit is not caught, so Copilot does not move by itself. An account signed in as a login you already added is marked `Same login as …` on its row in Settings, and the two rows are treated as accounts with one limit (Claude Code and Gemini).
- Qwen Code and OpenCode 2 relay their asks with no setting: Qwen through a hook in a defaults file made for that run, OpenCode through a plugin added to that run. Your own settings files stay as they are. OpenCode's ask for a command does not hold the whole script, so commands are asked in its terminal only. Qwen's default Auto mode and OpenCode's default rules ask little, so few asks come up.
- Copilot CLI 1.0.105 and later relays its asks with no setting too: a hook of a plugin in the app's folder (`--plugin-dir`) sends file changes and commands to the app and your phone. A command that asks to leave Copilot's sandbox cannot be allowed by a hook, so it is asked in the terminal only.
- OpenCode 2 terminals run on a private server (`--standalone`), so each one has its own connection even when OpenCode is open outside the app.
- Cursor CLI gets the server from a plugin in the app's folder (`--plugin-dir`). Cursor asks in its terminal before each Switchboard tool runs; add the tool to its allowlist there and later runs stop asking. Checked on macOS.
- Grok 1.0.77 has no `--plugin-dir` flag, though its docs name one, and `GROK_CONFIG` does not take MCP servers, so only a terminal opens.
- Crush gets the server with `-D`, a data folder the app keeps for each project. The history of Crush runs opened in the app stays in that folder and does not show in `crush` started outside the app. Hooks in the same file send the commands and file changes Crush asks about while you are away to the app and your phone. What Crush runs without asking (read tools, commands such as `ls` and `git status`) is not sent.
- Gemini CLI 0.67 and later no longer read the settings file the app hands each run: turn on the Gemini extension in Settings > Permissions and access to connect. The app then links its Switchboard extension with `gemini extensions link`. In Gemini started outside the app it does nothing. A Gemini hook cannot allow a tool, so permission asks are not relayed.

Add any other CLI in Settings > Agent CLIs with its command and how it connects. Only installed CLIs show in the `+` menu.

## Quick start

1. Get the installer from [Releases](https://github.com/choco5958/switchboard/releases/latest). [Install](#install) below has the steps for each system.
2. Pick a project folder with `+ Project` in the sidebar, then open Claude Code or another agent with `+` beside the project.
3. Hand it work as usual. When a session asks something, its row in the sidebar shows `Question` and the question gathers on the home screen. Press an option or answer with a key.

| Key | Action |
| --- | --- |
| `a`, `b`, `1`, `2` | Pick an option |
| `Enter` | Send |
| `H` twice | Hold (a key held down counts as one press) |
| `M` | Add a note (`Cmd+Enter` sends, `Esc` leaves) |
| `Cmd+K` (`Ctrl+K` on Windows and Linux) | Find |
| `Cmd+,` (`Ctrl+,` on Windows and Linux) | Settings |
| `?` or `Cmd+/` | Shortcut list |

## Install

Requires Claude Code 2.1.309 or later, and on macOS 13.5 or later. Node comes inside the app, so there is nothing else to install. The app is not yet code-signed by Apple or Microsoft, so a warning appears the first time you open it.

<details open>
<summary><b>macOS</b></summary>

1. Get `Switchboard-<version>-mac-arm64.dmg` for Apple Silicon (M1 and later) or `-mac-x64.dmg` for Intel. Apple menu > About This Mac shows which chip you have.
2. Open the dmg and drag Switchboard into Applications.
3. Open Switchboard. When macOS says it cannot verify the app is free of malware, click Done.
4. In System Settings > Privacy & Security, click Open Anyway next to Switchboard, enter your password and click Open. Before macOS 14, right-click the app > Open also works.

Instead of step 4 you can run `xattr -dr com.apple.quarantine /Applications/Switchboard.app` in a terminal. If the keychain asks after an update, click Always Allow.

</details>

<details>
<summary><b>Windows</b></summary>

1. Get `Switchboard-<version>-win-x64.exe`, or `-win-arm64.exe` for an ARM device.
2. Run it, and in "Windows protected your PC" click More info > Run anyway.
3. Choose a folder, click Install and open Switchboard from the Start menu.

</details>

<details>
<summary><b>Linux</b></summary>

- AppImage: get `Switchboard-<version>-linux-x86_64.AppImage` (`-linux-arm64.AppImage` for ARM), `chmod +x` it and run it. If FUSE errors appear, install `libfuse2` (`libfuse2t64` on Ubuntu 24.04).
- deb: get `-linux-amd64.deb` or `-linux-arm64.deb` and install with `sudo apt install ./Switchboard-*.deb`. Only the AppImage updates itself.

</details>

**Updates**: the app checks for new versions, downloads them and installs when you quit. Settings > Updates shows your version and checks right away. An update never closes the app by itself, and an update with a missing or wrong signature is not installed. On macOS and Linux the app terminals keep running through an update. From macOS 0.3.4 or earlier, download and install once by hand. Linux x64 versions 0.3.13 to 0.3.17 do not start on Ubuntu 24.04 or 22.04; if you have one of them, download and install the new version once by hand. Before macOS 13.5 the app no longer updates.

<details>
<summary><b>Connecting Claude Code from other terminals</b></summary>

Claude Code terminals the app opens load the mod themselves. To connect sessions you open in other terminals, install the mod from the Claude Code prompt:

```
/plugin install ide-bridge --marketplace choco5958/switchboard
```

Answer `y` to `Add marketplace?` and pick the user scope. Sessions opened after that connect, and the mod starts the background server (the bridge) if it is not running. Open the app once first so the mod knows how to start it (`~/.claude-ide/start-bridge.json`).

</details>

<details>
<summary><b>Running from source</b></summary>

Requires Node.js 24 or later and pnpm.

```sh
git clone https://github.com/choco5958/switchboard.git
cd switchboard
pnpm install
pnpm run setup  # writes ~/.claude-ide/start-bridge.json and ~/.local/bin/switchboard
pnpm dev
```

Run `pnpm run setup` again if you move the repo folder. `pnpm dist` builds the installers.

</details>

## While you are away

### Phone access

Answer decisions, allow or deny permission asks, follow tasks and message sessions from your phone's browser, with no app to install.

1. Install [Tailscale](https://tailscale.com) on the computer and the phone and sign in.
2. In Settings > Phone access, turn on `Turn on phone access` and `Turn on Tailscale HTTPS`.
3. Choose the Tailscale HTTPS address, click `Show a QR code` and scan it with the phone's camera.
4. Add it to the home screen: Safari's Share button > Add to Home Screen on iPhone, Chrome's menu (⋮) > Add to Home screen on Android. The first time the iPhone home screen app opens, show a new QR code in the desktop app and type the 8-character code shown next to it.

Turn on `Get notifications on this phone` in the home screen app to be notified of new questions and permission asks while you are away.

<details>
<summary><b>Without Tailscale on the phone, or on the same Wi-Fi only</b></summary>

- **Tailscale Funnel**: turn on `Accept connections from other Wi-Fi and mobile data` under `Turn on Tailscale HTTPS` to open the same HTTPS address to the internet, so the phone works from any network without Tailscale. Allow Funnel for this computer once in the Tailscale admin page (Settings shows the link). Anyone with the address can open the page, but the content is encrypted with a key per phone, so only paired phones can read and answer.
- **Same Wi-Fi (HTTP address)**: choose `This computer's name` (`name.local`) or an IP to skip Tailscale. Over this connection you can only answer decisions with an option, deny, or answer in the terminal. Allowing permission asks, messaging sessions, notes on answers and reasons for a deny need a phone paired over Tailscale HTTPS, because whoever controls the network can swap a page sent over HTTP. A Tailscale IP (`100.x.y.z`) is HTTP too and has the same limits.
- Each phone pairs on its own; `Disconnect` in Settings removes it. Phones paired with 0.3.5 or earlier must pair again with a QR code for the Tailscale HTTPS address to allow permission asks.

</details>

### Connecting Telegram

1. Send `/newbot` to `@BotFather` in Telegram to make a bot.
2. Paste the token into Settings > Answer on Telegram and click Connect bot.
3. Click Get a link code and open the link on your phone within 10 minutes, then tap Start. Only that chat is connected.

Allowing on Telegram takes a second tap, and requests with masked secrets cannot be allowed there. A button tap that arrives late, after a lost connection, still counts as your answer. An answer after a long quiet spell is handled once, not again and again.

### Scheduled prompts

In Settings > Scheduled prompts, set a name, project, agent, prompt and schedule. Intervals are 5 minutes or longer. A run is skipped while the previous one is still going, and runs missed while the app was off can run once at start. After 5 failed runs in a row, the schedule turns itself off and tells you. While that project's session is at its usage limit, the app does not open another terminal on the same login: the run waits up to 30 minutes for the reset. With an account that is not at its limit, it opens on that account.

## From the shell

| Command | What it does |
| --- | --- |
| `switchboard sessions` | List sessions (● connected) |
| `switchboard send <session or project> <task or -> [--wait] [--timeout 30m] [--info] [--json]` | Hand a session work and print a number like `m7`. `--wait` waits for the result, `--info` sends a note that needs no reply. `-` reads standard input. |
| `switchboard status m7` | Status and result of the work |
| `switchboard decisions`, `switchboard answer Q12 a [note]` | See and answer pending decisions |
| `switchboard waits`, `switchboard fire w3 [text]` | See and fire waits sessions opened |

```sh
# Wake the session waiting on the test results
pnpm test; switchboard fire w3 "tests done: exit code $?"
```

Exit codes: 0 done, 1 failed, 2 usage error, 3 the session waits on a decision, 4 timed out (the session keeps working), 5 bridge down or no such session. The command lives in `~/.local/bin` on macOS and Linux and `%USERPROFILE%\.claude-ide\bin` on Windows.

Text sent with this command reaches the session marked as input from a shell, never as your instructions. `switchboard answer` does not run inside an agent session.

<details>
<summary><b>Tools sessions use</b></summary>

| Tool | What it does |
| --- | --- |
| `ask_decision` | Posts a question to the decision queue and returns at once. |
| `set_task` | Creates a task or updates its stage, current step and test results. |
| `plan_nodes`, `update_node` | Splits a task into nodes on the progress graph and updates their state. |
| `node_worktree` | Makes an Orca worktree for a node, inside the session's folder only. |
| `open_in_ide` | Opens a page or dev server in the in-app browser; a new command needs your OK in the app. |
| `list_sessions`, `send_to_session` | Sees other sessions and sends them requests or information. |
| `delegate` | Opens a terminal of another agent in the same project and hands it the work. |
| `cancel_request` | Cancels a request the session made. |
| `await_event`, `close_wait` | Opens and closes a wait for outside work such as a build or deploy. |
| `routine_no_update`, `routine_report_failure` | Records that a scheduled run had nothing to report or failed. |
| `browser_snapshot`, `browser_click`, `browser_type`, `browser_navigate`, `browser_console`, `browser_screenshot` | Reads and works local pages in the in-app browser. |
| `check_answers` | For other CLIs: a session outside the app takes answers it has not received yet. |

</details>

## Data and security

- **Everything stays on this computer** (`~/.claude-ide/`, readable only by you). A port reachable from outside exists only while phone access is on.
- **Only signed updates install.** Every release signs its update metadata, and the app checks it with a pinned public key.
- **Only you allow permission asks.** Allowing needs the app's key (encrypted in the OS keychain), and each allow is signed with it. A session with a shell cannot allow its own request by calling the bridge or editing the database. The app sends its key only to a bridge or terminal host that has proved it holds the key.
- **Sessions cannot pose as you.** Text from shell commands is marked with its source and fenced, and acting for a session needs the token it got at registration.
- **Phones**: requests and replies are encrypted with a key per phone (ChaCha20-Poly1305) and cannot be replayed. Only phones paired over Tailscale HTTPS can allow permission asks.
- **Remote approval** shows the command itself and settings such as sandbox off. Requests that cannot be shown in full and commands to run outside the sandbox are asked in the terminal only.
- **What leaves the computer**: with Telegram connected, questions and permission asks pass through Telegram's servers; phone notifications pass through push servers. Values that look like tokens, passwords typed on a command line, Korean resident registration numbers, card numbers and Korean mobile numbers (all but the last four digits) are masked, and notification content is encrypted so push servers cannot read it. Your account email is masked on screen and sent nowhere.

<details>
<summary><b>More on security</b></summary>

- The socket and database are 0600 and the folder 0700. On Windows the bridge listens on 127.0.0.1 only and answers only requests with a token made at each start.
- Permission answers, away status, Telegram settings, scheduled prompts, setting changes and session control are the app's alone. A bridge the mod started first has no key, so the app restarts it once when it opens.
- Read without the app's key, the screen state masks secrets in permission asks and leaves out terminal keys and session tokens.
- Answers are typed only into terminals the app opened for that agent, and wait while the CLI shows a confirmation menu; the screen is checked again right before Enter.
- Sessions' browser tools open only this computer's addresses by default. The scripts behind the browser tools and comments run in a world apart from the page.
- A dev server command a session adds with `open_in_ide` is shown with its folder for your OK the first time and whenever it changes. Commands with hidden characters are refused.
- Phone access is closed until you turn it on. Then it accepts only this computer, the private network and Tailscale, and checks the `X-Forwarded-Proto: https` Tailscale serve adds and this computer's HTTPS name. Turning phone access off or stopping the bridge turns Tailscale HTTPS off too. Addresses with many failed requests are blocked for a while.
- Commands with hidden or text-reordering characters show markers like `[U+202E]` and cannot be allowed from a phone or Telegram.
- `NODE_OPTIONS` and `--inspect` are blocked in the app executable.
- When you give an agent a shell, consider blocking `~/.claude-ide` with the Claude Code sandbox.
- Work logs are deleted after 7 days.

</details>

## Architecture and development

```mermaid
flowchart LR
  cc["Claude Code"] -- "mod" --> bridge
  cli["Codex, Gemini, ..."] -- "MCP" --> bridge
  cmd["switchboard command"] --> bridge
  phone["Phone, Telegram"] <--> bridge
  bridge[("Bridge<br/>local socket + SQLite")] <--> app["Switchboard app"]
  app <--> host["Terminal host"]
```

<details>
<summary><b>Folders and development commands</b></summary>

| Folder | Role |
| --- | --- |
| `bridge/` | Local relay server on `~/.claude-ide/bridge.sock` with SQLite. Scheduled runs, Telegram and phone access run here too. |
| `mod/` | The Claude Code mod `ide-bridge`: registers tools, delivers answers into sessions, draws the `/switchboard` pane. |
| `mcp/` | MCP server (stdio) for other coding CLIs. |
| `scripts/` | Setup, the `switchboard` command and the release signing script. |
| `src/` | The app's screens (React), its Node side and the terminal host. The Electron shell for development is here too. |
| `src-tauri/` | The released app's shell (Tauri, Rust): the window, the in-app browser and OS features. |

```sh
pnpm test        # bridge, mod, scripts (node:test) and UI logic (vitest)
pnpm typecheck
pnpm build && pnpm start
claude plugin test mod
```

Tests clear real account variables and run in a temporary home folder. Check the UI against a bridge kept apart from your real data:

```sh
CLAUDE_IDE_SOCKET=/tmp/sb/b.sock CLAUDE_IDE_DB=/tmp/sb/ide.db node bridge/server.ts &
CLAUDE_IDE_SOCKET=/tmp/sb/b.sock CLAUDE_IDE_CAPTURE=/tmp/sb/shot.png pnpm exec electron .
```

With `CLAUDE_IDE_CAPTURE` the app saves the screen as a PNG without a window and quits. [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) explains how to add a theme.

</details>

## License

[MIT](LICENSE)
