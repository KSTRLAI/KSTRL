# KSTRL

**KSTRL** is an AI-native coding environment for Windows. Its agent, **Command**, reads your project, edits files, and runs commands in a built-in terminal. It is powered by the Colossus models.

| Model | Best for |
| --- | --- |
| **Colossus 2.1** | Balanced speed and quality for everyday coding. Plan mode always uses it. |
| **Colossus 2.2** | Stronger coding and reasoning for larger tasks |
| **Colossus 3** (Reasoning) | Deep reasoning for hard, long tasks |
| **Colossus 4** (Flagship) | Maximum capability for the hardest work |
| **Colossus 2.2 UC** | Heavy coding. It isn't in the model picker; it runs when you set the effort to **UltraCode**, which the UI shows as an effort level |

Effort levels: **Flash · Normal · High · Max · UltraCode**.

Modes: **Build** (edits files and runs commands), **Plan** (brainstorm and plan, read-only, on Colossus 2.1) and **Ask** (read-only answers).

## Features added in 1.7

- **Context compactor** — long tasks fit in a small context window (12k tokens by default, Settings → Agents → Context Window). Old tool output is trimmed and earlier work is summarised, so even big jobs run on small local models.
- **Sign up / Log in screen** — create an account or log in right in the app (no website). The account menu and sidebar show your email.

## Features added in 1.5

- **Log in with kstrlsi:** one click if you're already logged in on the website (a `kstrl://` link back into the app). Plan and daily usage come from your server. See `docs/website-login.md` for the website and server contract.
- **Chat history** is saved and restored on restart, and Command remembers the earlier conversation.
- **Tab autocomplete:** grey inline suggestions from Colossus 2.1, accepted with Tab (Settings → Appearance).
- **Source Control panel** (`Ctrl+Shift+G`): changes, diffs, stage/unstage, discard, an AI-written commit message, commit, push and pull.
- **Screenshots in chat:** paste (`Ctrl+V`), drag in, or use + → Image.
- **Project rules:** `.kstrl/rules.md` in a project is followed in every chat (Settings → Agents → Edit Project Rules).
- **Codebase search:** Command's `codebase_search` tool ranks the most relevant code for a description.
- **Web access:** Command can search the web and read pages, asking first by default (Settings → Agents → Web Access).
- **Running agents:** several chats can work at once; the sidebar lists the ones running, with a stop button.
- **Crash log** in the logs folder, plus opt-in crash reports.
- **Mac version:** `KSTRL-mac-arm64.dmg` (Apple Silicon) and `KSTRL-mac-x64.dmg` (Intel). It isn't signed with an Apple Developer ID yet, so open it the first time with right-click → Open, and it doesn't auto-update.
- **Code signing for Windows:** add Azure Trusted Signing settings to the repo (see the top of `.github/workflows/build-windows.yml`) and builds are signed automatically.

## Daily usage

Each request costs credits = (input tokens + 3 × output tokens) / 1000 × model weight × mode weight. Free gets 2,500 credits a day and KSTRL MAX gets 20× that (50,000). When they run out, chat is paused until midnight (local time). Weights live in `electron/models.cjs`:

- Modes: Build 1×, Plan 0.5×, Ask 0.35×
- Models: Colossus 2.1 1×, 2.2 1.6×, UltraCode 2.5×, Colossus 3 4×, Colossus 4 6×

The plan is stored in the local settings file and the renderer can't change it. There is no billing yet, so the Upgrade buttons open the website.

## Features

- **Agents home**: a chat-first start screen with projects, chat history, Getting Started, and a centered composer. **IDE ↗** (`Ctrl+E`) opens the editor in its own window, with Open project, Clone repo and Connect via SSH on its start screen.
- **Model picker**: Colossus 4, 3 and 2.2, with number-key shortcuts. **Effort** (including UltraCode) and **More models** (Colossus 2.1 and Auto) are submenus. The button shows the model and the effort, e.g. "Colossus 4 High".
- **Automations**: saved prompts that Command runs on demand, at startup, hourly, daily or on weekdays while KSTRL is open.
- **Settings** (`Ctrl+,`) is a full page with search. Tabs: General, Appearance, Plan & Usage, Agents, Models, Keyboard Shortcuts and About.
- **Command Agent panel** (`Ctrl+I`). Use **Build** mode to read, write and edit files and run commands, **Plan** to brainstorm a plan first, or **Ask** for read-only answers. Command streams its thought process and shows every tool call as a card.
- **Change review.** Every file Command touches gets a +/- diffstat and a side-by-side diff. You can **Revert all** for any run.
- **Command approval.** Command asks before it runs a terminal command. You can turn on auto-run in Settings.
- **Inline edit** (`Ctrl+K`). Select some code, describe the change, then Accept or Reject it.
- **Add to chat** (`Ctrl+L`). Sends the current selection or file to Command. You can also type `@` to attach files, or drag them in from the Explorer.
- **Monaco editor** with the KSTRL dark theme, tabs, a minimap, sticky scroll and bracket colorization.
- **Integrated terminal** (`Ctrl+``). It runs a real PowerShell through ConPTY, and you can open several terminals.
- **Explorer** (create, rename, delete, reveal), **Find in Files** (`Ctrl+Shift+F`), **Quick Open** (`Ctrl+P`) and a **Command Palette** (`Ctrl+Shift+P`).
- **Sandboxed workspace.** Every path the agent touches stays inside the open folder, and links that point outside it are blocked.

## Setup

1. Install and launch KSTRL.
2. **Sign up** on the screen that opens (or **Log In** from the account menu). Creating an account on your KSTRL server (e.g. Command Server at `http://127.0.0.1:8000`) sets up your API key automatically.
3. Or connect a model server yourself in Settings (`Ctrl+,`) → **Model Server**:
   - **OpenAI-compatible**: any endpoint such as Command Server, Unsloth, vLLM, LM Studio, Ollama or OpenRouter. Enter its URL (plus a key if it needs one) and click **Test connection**.
   - **Grok**: paste an xAI API key from console.x.ai.
4. Choose which model powers each Colossus model.
5. Start a chat on the Agents home screen, or open the **IDE** (`Ctrl+E`).

KSTRL talks to the server's OpenAI-compatible API (`/v1/models`, `/v1/chat/completions`) with streaming and tool calling. It also understands `<think>` reasoning blocks and `reasoning_content`, and shows both as Command's thought process.

You can also use the Anthropic API instead: Settings → Model Server → **Anthropic**.

## Develop

```bash
npm install
npm run dev        # Vite + Electron with hot reload
```

## Build the Windows app

On Windows:

```bash
npm run dist:win   # → release/KSTRL-Setup.exe (installer) + release/KSTRL-Portable.exe
```

You can also run the **Build Windows** GitHub Action from the Actions tab, or push a `v*` tag. It builds both `.exe` files on `windows-latest` and attaches them to the run, or to the GitHub Release when you push a tag.

To regenerate the app icon from `build/logo.png`, run `npm run icons`.

## Releasing updates

Installed copies of KSTRL update themselves from this repo's GitHub Releases. They check at launch and every 4 hours, download in the background, and show **Restart to update**.

1. Bump `version` in `package.json` (for example `1.0.1`), commit and push.
2. Go to **Actions → Build Windows → Run workflow**, leave **publish** checked, and run it. You can also push a matching `v1.0.1` tag instead.
3. The action builds the installer on Windows and publishes release `v1.0.1`. Users get the update automatically.

Only the installed version (`KSTRL-Setup.exe`) can auto-update. The portable `.exe` can't replace itself.

## Project layout

```
electron/   main process: window, IPC, settings, workspace sandbox, terminal (node-pty), Command agent loop
src/        renderer (React): editor, explorer, search, terminal, agent panel, palette, settings
build/      icons + logo used for packaging
```

The installer always has the same name, so this link always downloads the newest version (handy for the website):
https://github.com/KSTRLAI/KSTRL/releases/latest/download/KSTRL-Setup.exe
