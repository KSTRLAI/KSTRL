# Kestrel: the complete guide

Everything about Kestrel, the Kestrel CLI and Kestrel Server in one place: what each piece is, how to release it, set it up, run it and fix it.

Branch with the latest work: **`claude/tender-ritchie-xojvu1`**
Repository: **https://github.com/KSTRLAI/KSTRL** (the old name `AmirFoodDelivery/KSTRL` redirects here)

---

## Contents

1. [What everything is](#1-what-everything-is)
2. [Releasing: run the builds](#2-releasing-run-the-builds)
3. [Check a release is live](#3-check-a-release-is-live)
4. [Set up Kestrel Server (the data center)](#4-set-up-kestrel-server-the-data-center)
5. [Connect from anywhere](#5-connect-from-anywhere)
6. [Keys, accounts and plans](#6-keys-accounts-and-plans)
7. [Paid API usage (Stripe)](#7-paid-api-usage-stripe)
8. [Kestrel (the desktop app)](#8-kestrel-code-the-desktop-app)
9. [Kestrel CLI](#9-kestrel-cli)
   - [Kestrel Bot](#kestrel-bot)
10. [The website (Base44)](#10-the-website-base44)
11. [The design (Figma)](#11-the-design-figma)
12. [Optional: code signing](#12-optional-code-signing)
13. [Troubleshooting](#13-troubleshooting)
14. [Working with Claude again](#14-working-with-claude-again)
15. [Reference: files, ports, settings](#15-reference-files-ports-settings)

---

## 1. What everything is

| Piece | What it is | Current version |
|---|---|---|
| **Kestrel** | The desktop AI coding app for Windows and Mac. It runs no models itself. It connects to a Kestrel Server. | 2.10.0 |
| **Kestrel CLI** | Kestrel in the terminal (`kestrel`). Same models, same Kestrel Server. | ships with Kestrel |
| **Kestrel Bot** | A general AI assistant for Windows and Mac. Its agents can use your files, terminal, the web and your screen, with your permission. Same models, same Kestrel Server, its own app. | 1.0.0 |
| **Kestrel Server** (formerly Launch) | The data center: a Windows program that runs the Colossus models on a PC with a GPU. Every Kestrel and Kestrel CLI connects to it, on the same PC, the same network, or anywhere over the internet. | 0.9.10 |
| **Website** | The Base44 site where people read about Kestrel and download it. It doesn't connect to Kestrel Server. | — |

**Models:** Colossus 4.1 (flagship, uses 8× usage), Colossus 4 (6×), Colossus 3 (deep reasoning, 4×) and Colossus 2.2 (fast, 1.6×, under **More models** in the picker). Colossus 2.1 and 2.2 UC were retired in 2.13.0: anything that still asks for them gets Colossus 2.2.

**Effort:** Normal, High, Max, plus a separate **Fast mode** switch. "Flash" and "UltraCode" no longer exist.

**Modes:** Build, Plan (always runs Colossus 2.2 to save usage), Ask.

**Plans:** Free (2,500 credits/day) and Kestrel MAX (50,000 credits/day).

**How a Kestrel finds a Kestrel Server.** No address or key is needed. It tries these in order:
1. The address you typed in Settings, if any.
2. A Kestrel Server on the same PC.
3. A Kestrel Server on the same network (Kestrel Server announces itself).
4. A Kestrel Server it has met before, at that Kestrel Server's internet address.
5. The shared Kestrel server address, if you set up sharing (section 5).

If none answers, the app says **"Couldn't locate server"** and keeps looking every 5 seconds.

---

## 2. Releasing: run the builds

New versions only reach people after the builds run. You need **two** workflows: **Build** and **Build Kestrel Server**.

### Steps

1. Open **https://github.com/KSTRLAI/KSTRL/actions**.
2. In the left list, click **Build**.
3. On the right, click **Run workflow**.
4. Set **"Use workflow from"** to **`claude/tender-ritchie-xojvu1`**.
   - ⚠️ This is the most important step. If you leave it on `main`, it rebuilds the old version.
5. Leave **Publish** ticked and click the green **Run workflow** button.
6. Go back to the left list, click **Build Kestrel Server**, and repeat steps 3–5. You don't have to wait for Build to finish.

Each takes about **8–15 minutes**. A green tick means it worked. A red ✗ means it failed: click it, open the red job, copy the error, and see section 14.

### What each one publishes

- **Build** creates the release **`v2.10.0`** and makes it "latest". It contains:
  - `Kestrel-Setup.exe`: the Windows installer.
  - `Kestrel-Portable.exe`: Windows, no install.
  - `Kestrel-mac-arm64.dmg`: Mac, Apple Silicon.
  - `Kestrel-mac-x64.dmg`: Mac, Intel.
  - `latest.yml` and `latest-mac.yml`: these tell installed apps to update.
  - `kestrel.cjs`, `install.ps1` and `install.sh`: the CLI and its installers.
- **Build Kestrel Server** creates the pre-release **`launch-v0.9.10`** with `Kestrel-Server-Setup.exe` and `Kestrel-Server.exe`.

### "Re-run all jobs" vs "Run workflow"

- **Re-run all jobs** repeats an old run on *that run's* branch. Only use it if the run's title shows `claude/tender-ritchie-xojvu1`.
- Otherwise always use **Run workflow** and pick the branch.

### Releasing a future version

1. Raise the version number:
   - Kestrel: `"version"` in `package.json`.
   - Kestrel Server: `VERSION` in `launch/bootstrap.py` **and** `__version__` in `launch/launch/__init__.py`.
2. Commit and push.
3. Run the workflows as above.

A release can't have the same version as an existing one. If you rebuild the same version, it overwrites that release's files.

---

## 3. Check a release is live

Open these in a browser:

| Check | URL | Should show |
|---|---|---|
| Kestrel version | https://github.com/KSTRLAI/KSTRL/releases/latest/download/latest.yml | `version: 2.10.0` |
| CLI installer (Windows) | https://github.com/KSTRLAI/KSTRL/releases/latest/download/install.ps1 | a script (not "Not Found") |
| CLI installer (Mac/Linux) | https://github.com/KSTRLAI/KSTRL/releases/latest/download/install.sh | a script |
| Kestrel Server | https://github.com/KSTRLAI/KSTRL/releases/tag/launch-v0.9.10 | the release page with `Kestrel-Server-Setup.exe` |

Installed Kestrel checks for updates when it starts and every 4 hours. To update right away, open Kestrel and go to **Settings → Updates → Check for updates**.

---

## 4. Set up Kestrel Server (the data center)

Kestrel Server runs on the PC that does the AI work.

### What the PC needs

- Windows 10 or 11.
- An **NVIDIA GPU** for good speed. It also runs without one, but slowly.
- About 10 GB free disk space or more, depending on the models.

### Install and first run

1. Download **Kestrel-Server-Setup.exe** from the `launch-v…` release.
2. Run it. If Windows shows "Windows protected your PC", click **More info → Run anyway**. Section 12 explains how to remove this warning.
3. Open **Kestrel Server**. The first run sets up Python and PyTorch: about 2.5 GB with an NVIDIA GPU, 250 MB without. Let it finish.
4. Go to **Discover** and download a model. Your downloaded models are listed under **Models**.
5. Go to **Server** and start the server (port **8000** by default).

That's all. Kestrel on the same PC or network now finds it by itself.

### Keep it running

- **With the window closed:** Kestrel Server keeps serving in the background. It shuts itself down after 5 minutes with no window open and no work, unless the server, the tunnel or sharing is on.
- **No window at all**, for an always-on PC: run `Kestrel-Server.exe --background`. To start it automatically, put a shortcut with `--background` in the Windows Startup folder: press Win+R, type `shell:startup`, and put it there.

### Network sharing

**"Share on my network"** is on by default. It lets other PCs on your Wi-Fi or LAN connect.

- Windows Firewall may ask on first start. Click **Allow** for private networks.
- If other PCs can't find it, allow these in Windows Firewall:
  - TCP port **8000**: the server.
  - UDP ports **41234** and **41235**: discovery.

### Updating Kestrel Server

Kestrel Server updates itself (from 0.10.2):

- It checks when it starts and every 6 hours, reading `latest.json` from the **`kestrel-server-latest`** release. Every **Build Kestrel Server** run writes that file last, after the new files are up. If it can't be read, Kestrel Server asks the GitHub API instead.
- With **Settings → Install updates automatically** on (the default), a new version installs when nobody has chatted for 10 minutes. The server stops cleanly, the new version starts, and the server, tunnel and sharing come back by themselves within about a minute. Kestrel reconnects on its own. A copy running with `--background` stays in the background.
- If an update fails, the server starts again on the old version, and that version isn't retried automatically. Use **Update** in Settings to try again.
- You can always download the newest `Kestrel-Server-Setup.exe` and run it over the old install.

Copies on 0.10.1 or older still check only when they start: open Kestrel Server, or restart it, and click **Update** once to get to 0.10.2.

---

## 5. Connect from anywhere

Kestrel Server is a data center: Kestrel apps on **other networks** can use it too, for example a laptop away from home or a friend's PC.

### Turned on by default

**Connect from anywhere** is on by default. Kestrel Server opens a free **Cloudflare quick tunnel**.

1. In Kestrel Server, go to **Server → Connect from anywhere**.
2. It shows the **internet address**, like `https://quiet-river-4821.trycloudflare.com/v1`.
3. Any Kestrel that has connected to this Kestrel Server once (on the same PC or network) **remembers that address** and finds the Kestrel Server again from anywhere.
4. On a device that has never met it: in Kestrel, open **Settings → AI provider → Use your own Kestrel Server** and paste the address.
   - CLI: `KESTREL_URL=https://…/v1 kestrel`. On Windows PowerShell: `$env:KESTREL_URL="https://…/v1"; kestrel`.

⚠️ **Security:** anyone who has the address can use your GPU without a key, within the Free plan's daily limit. To stop that:
- Turn off **Connect from anywhere**, or
- Turn off keyless access in Kestrel Server under **Settings → billing card**.

### The quick-tunnel address changes on every restart

A quick tunnel gets a **new address each time Kestrel Server starts**. Apps that remembered the old address lose it. There are two fixes. Use one or both.

**Fix A: your own Cloudflare tunnel (a permanent address).** Needs a free Cloudflare account and a domain on Cloudflare.

1. In the Cloudflare dashboard, go to **Zero Trust → Networks → Tunnels → Create a tunnel** (type *Cloudflared*).
2. Add a **public hostname**, e.g. `launch.yourdomain.com`, pointing to service `http://localhost:8000`.
3. Copy the **token**: the long string after `--token` in the install command.
4. In Kestrel Server, go to **Server → Connect from anywhere → Address type: My Cloudflare tunnel**.
5. Paste the token and the hostname, then click **Save**.
6. Kestrel address: `https://launch.yourdomain.com/v1`.

**Fix B: share the address for everyone.** Every Kestrel follows the current address automatically, even after it changes, and nobody needs Kestrel Server on their own PC.

1. On GitHub, create a **fine-grained token**:
   - Go to **github.com → Settings → Developer settings → Fine-grained tokens → Generate new token**.
   - Repository access: only **KSTRLAI/KSTRL**.
   - Permissions: **Contents: Read and write**.
2. In Kestrel Server, go to **Server → Kestrel server**: turn it on, paste the token, and click **Save**.
3. Kestrel Server publishes the address as `server.json` on a release called **`kestrel-server`**, and updates it whenever the address changes. Kestrel apps read it from `https://github.com/KSTRLAI/KSTRL/releases/download/kestrel-server/server.json`.

The token stays on the Kestrel Server PC. Never paste it in a chat.

---

## 6. Keys, accounts and plans

- **Signing in is required** in Kestrel and Kestrel Bot (from 2.10.3). The app opens on a Log in / Sign up screen and can't be used until someone signs in. Sign-up asks for a **username** (3 to 20 letters, numbers, dots, dashes or underscores). People who signed up before usernames pick one once, right after signing in. The new-chat greeting uses it ("What should we build today, alex_k?") and changes with every new chat.
- **Test account (for testing, temporary):** the sign-in screen has **Use a test account**. It signs in as `tester` with no details and uses this computer's free access to the server. Log out in Settings to leave it. Remove the button before a public launch (`useTest` in `src/components/Modals.jsx`, `testAccount` in `electron/auth.cjs`).
- **The CLI needs no key.** It identifies itself with an install ID, and a Kestrel Server with keyless access on (the default) gives it the **Free** plan.
- **Accounts:** people sign up or log in inside the app (or with `/login` in the CLI). The account lives on the Kestrel Server, and Kestrel Server 0.9.12 or newer also stores the username.
- **Updates keep chats and sign-ins.** Settings and chats are written to a temporary file and then swapped in, with a backup kept. The app saves chats before an update restarts it. On Mac, sign-in keys no longer use the keychain, which refused them after each update because the Mac builds aren't signed. Only a key the server says is revoked signs someone out.
- **Keys** start with **`sk-kestrel-`**. Older `sk-launch-` keys still work.
- **Revoking a key deletes it.** The app then drops it and carries on without a key.

### Manage everything from the Kestrel Server window

Go to **API Keys**. To use the command line instead, open a terminal on the Kestrel Server PC:

```
launch keys list
launch keys create --plan max --name "Sam's laptop"
launch keys plan <key-or-prefix> max
launch keys revoke <key-or-prefix>
launch keys ban <key-or-prefix>
launch users list
launch users plan someone@example.com max
launch users ban someone@example.com
```

Usage resets daily. Credits per request = (input tokens + 3 × output tokens) ÷ 1000 × model weight × mode weight.

---

## 7. Paid API usage (Stripe)

Developers can buy prepaid usage and create API keys under **Settings → API** in Kestrel. Their keys work with any OpenAI-compatible client at `https://<your-launch>/v1`.

The API tab shows the Kestrel Server's internet address when **Connect from anywhere** is on; otherwise it warns that the address only works on the local network. API keys are billed by the Colossus model named in the request (`colossus-2.1`, `colossus-2.2`, `colossus-3` or `colossus-4`) at the full Build rate.

### Set it up on the Kestrel Server PC

1. Create a **Stripe** account at https://dashboard.stripe.com.
2. Copy your **secret key** (`sk_live_…`, or `sk_test_…` for testing) from **Developers → API keys**.
3. In Kestrel Server, go to **Settings → billing card** and paste the Stripe key.
4. Set the pack: the number of credits and the price. The defaults are 100,000 credits for $5.00.
5. Make sure Kestrel Server is reachable from the internet (section 5), so Stripe's checkout can return to it.

### How it works

1. A user clicks **Buy usage** in Kestrel.
2. Stripe Checkout opens.
3. After they pay, the credits are added to their account.
4. They create a key. It's shown **once**, so they should copy it.
5. When the balance runs out, requests with that key return **402** until they buy more.

Test with `sk_test_…` and Stripe's test card `4242 4242 4242 4242` first.

---

## 8. Kestrel (the desktop app)

### Install

- **Windows:** download `Kestrel-Setup.exe` from https://github.com/KSTRLAI/KSTRL/releases/latest and run it.
- **Mac:** download the `.dmg` (arm64 for Apple Silicon, x64 for Intel) and drag Kestrel into Applications.
  - If macOS says it can't be opened, right-click the app → **Open** → **Open**.
  - If that doesn't work, go to **System Settings → Privacy & Security → Open Anyway**.

### What's where (from 2.12)

- **Sidebar:** the Kestrel menu (Settings, model providers, Get MAX, updates, log out), the bell (finished chats and updates), search, then **New chat**, **Library** (every file Kestrel made or changed), **Plugins**, **More** (agent team, Pilot, IDE window, Settings), **Projects** and **Recents**. A **Getting started** card sits at the bottom until it's done; your name, with the **Update** button when there's a new version, is below it.
- **Top bar:** sidebar toggle, back and forward. Top right of the work area: the IDE window and **Get MAX**, which opens the plans page (Free and MAX; **See all plans** adds pay-as-you-go API).
- **Composer:** *This computer* and *Choose project* above it; **Ask first / Approve for me** decides whether Kestrel asks before running commands.
- **Agent team** (More → Agent team): pixel characters you pick a body, face, colour and moves for; each agent has its own instructions, schedule and access.
- **Pilot** (More → Pilot): Kestrel uses your computer with its own glass cursor. Choose *Ask before each action* or *Work on its own until done*; stop it with the bar's Stop button or Ctrl+Alt+Esc (⌘⌥Esc on a Mac). After each click your own mouse goes back where you left it. On Linux it needs `xdotool`.
- **Settings → Models → Model Providers & Gateways:** Kestrel (built in) and any OpenAI, xAI or Anthropic key you add; *Add*, then the ··· menu to use, reload, replace or remove one.
- **Logo:** `brand/kestrel-logo.svg|png` — the white Kestrel cog on a transparent background (app icons are made from it); `public/kestrel-cog.svg` is the same cog for use inside the apps.

### Using it

- **Home:** the cog logo, a greeting with the username that changes with every new chat, and the composer.
- **Connecting:** automatic and invisible. The app finds the Kestrel Server by itself and shows nothing about it; a message sent before it has connected waits up to about 25 seconds for it.
- **Other AIs:** under **Settings → AI provider**, pick OpenAI, xAI or Anthropic and save an API key. The app loads that provider's models with their own names (for example GPT-5, Grok 4, Claude Opus 5.5) and the model menu in the composer lists them instead of the Colossus models. **Reload** refreshes the list. Switch back to **Kestrel** to use the Colossus models again.
- **Left rail:**
  - The cog starts a new chat.
  - The other buttons are chats, file search, plugins & skills, and settings.
- **Sidebar:**
  - **Recents** shows your chats with their project names.
  - **Projects:** hover a project and click **···** to rename, remove or delete it.
- **Composer:**
  - **+** attaches files or images.
  - The model/effort button opens the model menu.
  - **Shift+Tab** switches Plan mode.
  - **@** attaches files and **/** uses skills.
- **Context:** long chats compact themselves automatically. Type `/compact` to compact now.
- **Plugins:** Canva, GitHub, Notion, Linear, Figma, Vercel, Supabase, Stripe, Sentry, Playwright, Zapier. Find them under **Customize** (the puzzle icon in the rail).
- **IDE:** **Ctrl+E** or the command palette (**Ctrl+Shift+P**) opens the editor window.
- **Settings:** General, AI provider, Models, Plugins, API, Updates.
- **CLI:** under **Settings**, **Install** or **Repair** puts the `kestrel` command on your PC.

---

## 9. Kestrel CLI

### Install

**Windows (PowerShell):**

```powershell
[Net.ServicePointManager]::SecurityProtocol='Tls12'; irm https://github.com/KSTRLAI/KSTRL/releases/latest/download/install.ps1 | iex
```

**Mac / Linux:**

```bash
curl -fsSL https://github.com/KSTRLAI/KSTRL/releases/latest/download/install.sh | sh
```

The installer uses your Node.js (18 or newer) if you have it. Otherwise it downloads a private copy of Node 22 and checks it. When it finishes, **open a new terminal** and run `kestrel` in any project folder.

### Use

| Kestrel | What it does |
|---|---|
| `kestrel` | start in the current folder |
| `kestrel -p "fix the tests"` | one-shot: do it and exit |
| `kestrel -p --yes "…"` | one-shot without asking before edits and commands |
| `/model` | pick the Colossus model |
| `/clear` | start over |
| `/login`, `/logout` | account |
| `/yes` | stop asking before edits and commands for this session |
| `/exit` (or Ctrl+C twice) | quit |
| `@path/to/file` | attach a file to your message |
| `!command` | run a shell command yourself |

Settings are stored in `~/.kestrel/config.json`. To point the CLI at a specific Kestrel Server, set `KESTREL_URL` before running it.

---

## Kestrel Bot

Kestrel Bot is a second app built from the same code as Kestrel. It's a general assistant: chat about anything, and make **agents** that do jobs on your computer.

### Release it

1. Raise `"botVersion"` in `package.json` (Kestrel Bot has its own version, separate from Kestrel's `"version"`).
2. Go to **Actions → Build Bot → Run workflow**, pick the branch, keep **Publish** ticked.
3. It publishes to the pre-release **`kestrel-bot`** and replaces its files each time. Being a pre-release, it never becomes the "latest" release that Kestrel and the CLI installers use.

Downloads:
- Windows: `https://github.com/KSTRLAI/KSTRL/releases/download/kestrel-bot/Kestrel-Bot-Setup.exe`
- Mac: `Kestrel-Bot-mac-arm64.dmg` or `Kestrel-Bot-mac-x64.dmg` on the same release.

Installed copies check that release's `latest.yml` when they start and every 4 hours.

### Using it

- **Chat** (the speech-bubble icon): ask anything. Plain chats can search the web, but can't touch your computer.
- **Agents** (the robot icon): click **+** to make one, give it a name and look, then **Instructions** to say what it's for. Under **Access**, switch on what it may reach:

| Switch | Options | What it allows |
|---|---|---|
| Folder | a folder you choose | where its files and commands work |
| Files | Off · Read · Read and edit | read, search, create and change files in that folder |
| Terminal | Off · Asks each time · Runs without asking | run commands in that folder |
| Web | On · Off | search the web and read pages |
| Screen | Off · Asks each time · Allowed per run | see the screen and use the mouse and keyboard |

- **Runs:** an agent can run when you click **Run**, when Kestrel Bot starts, every hour, every day, or on weekdays at a set time. Kestrel Bot has to be open for scheduled runs.
- Screen control can always be stopped with **Ctrl+Alt+Esc** (Mac: **⌘⌥Esc**).

Kestrel Bot keeps its own settings, chats and login (Windows `%APPDATA%\Kestrel Bot`, Mac `~/Library/Application Support/Kestrel Bot`: the folders keep their names from before the rename). It finds a Kestrel Server the same way Kestrel does.

For development, `npm run dev:bot` runs it from source.

---

## 10. The website (Base44)

- **Prompt:** the full prompt is in **`docs/base44-site-prompt.md`** in the repo. Open it on GitHub, choose **Raw**, copy everything, and paste it into Base44.
- **What it builds:** a download and info site with:
  - realistic Kestrel app windows
  - a CLI section with the install commands
  - the Kestrel Server "data center" section
  - pricing, a download page and a changelog
- **Fill in yourself:** the **Kestrel MAX price**. It's left as a placeholder.
- **Keep it accurate:** if you change the install commands, update the site. The Windows one must include the `[Net.ServicePointManager]::SecurityProtocol='Tls12';` part.

---

## 11. The design (Figma)

- **File:** "Kestrel — App UI": https://www.figma.com/design/dvx0eFxWgmD5KqZMafmKo9
- **Contents:**
  - The home screen.
  - Color variables in the **Kestrel** collection.
  - Reusable components: sidebar recent item, project item, suggestion row and rail button.
- **Logos in the repo:**
  - `public/kestrel-cog.svg`: the cog with no background.
  - `public/logo.png`: the app icon.
  - `public/kestrel.svg`: the pixel kestrel.

---

## 12. Optional: code signing

Without signing, Windows shows **"Windows protected your PC"**. People can click **More info → Run anyway**, but signing removes the warning.

Windows signing uses **Azure Trusted Signing**, a paid service:

1. Set up a Trusted Signing account and certificate profile in Azure.
2. In GitHub, open **KSTRLAI/KSTRL → Settings → Secrets and variables → Actions**.
3. Add these **Variables**:
   - `AZURE_SIGNING_ENDPOINT`
   - `AZURE_SIGNING_ACCOUNT`
   - `AZURE_SIGNING_PROFILE`
   - `AZURE_SIGNING_PUBLISHER`
4. Add these **Secrets**:
   - `AZURE_TENANT_ID`
   - `AZURE_CLIENT_ID`
   - `AZURE_CLIENT_SECRET`
5. Run **Build** again. It signs automatically when these are set.

The Mac builds aren't signed or notarized. That needs an Apple Developer account at $99/year.

---

## 13. Troubleshooting

### Releases and updates

| Problem | Fix |
|---|---|
| I ran the build but the version didn't change | You probably ran it on `main`. Run it again with **Use workflow from: `claude/tender-ritchie-xojvu1`** (section 2). |
| The build has a red ✗ | Click the run, open the red job and copy the last 30 lines of the error. Give them to Claude (section 14). |
| "Tag does not match package.json version" | You pushed a tag that doesn't match the version. Use **Run workflow** instead of tags. |
| The app didn't update | Go to **Settings → Updates → Check for updates**. Check `latest.yml` (section 3). |

### CLI install

| Problem | Fix |
|---|---|
| `irm : The request was aborted: The connection was closed unexpectedly` | Use the full command, including the `[Net.ServicePointManager]::SecurityProtocol='Tls12';` part at the start. |
| `irm : (404) Not Found` | The installer isn't published yet. Run **Build** (section 2). |
| Still failing | Run `curl.exe -sIL https://github.com/KSTRLAI/KSTRL/releases/latest/download/install.ps1`. If it ends in `404`, the build is missing. If it shows a connection error, antivirus, a VPN or a firewall is blocking GitHub. |
| `kestrel` is not recognized | Open a **new** terminal (PATH updates only in new ones). Or reinstall from Kestrel **Settings → CLI → Repair**. |
| "running scripts is disabled on this system" | Run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`, then try again. |

### Finding Kestrel Server

| Problem | Fix |
|---|---|
| "Couldn't locate server" | Open Kestrel Server and start the server. Or paste its internet address in **Settings → AI provider → Use your own Kestrel Server**. |
| Same network but not found | On the Kestrel Server PC, make sure **Share on my network** is on, then allow TCP 8000 and UDP 41234/41235 in Windows Firewall. Some guest or public Wi-Fi blocks devices from seeing each other; use the internet address instead. |
| Worked yesterday, not today (away from home) | The quick-tunnel address changed when Kestrel Server restarted. Use your own Cloudflare tunnel or sharing (section 5). |
| "The tunnel stopped" | Check the Kestrel Server PC's internet. Turn **Connect from anywhere** off and on. With your own tunnel, check the token. |
| "That key was revoked" | Expected: it was deleted on the Kestrel Server. Kestrel keeps working without a key. |

### Kestrel Server uses the CPU instead of the GPU

The **Server** page shows where the loaded model runs (for example `cuda (bfloat16)` or `cpu (float32)`) and, in orange, why.

- **The model is bigger than the card's free memory.** Kestrel Server steps down until it fits: full size → 8-bit weights → 4-bit weights → a shorter context (8K, then 4K). Only if a model doesn't fit even then does it run on the CPU. A 7–8B model runs on the GPU from about 5 GB free; on smaller cards pick a smaller model.
- **The CPU version of PyTorch is installed.** That happens when the first run didn't find the NVIDIA card (no driver yet) or no GPU build ran on its driver. From 0.10.1 Kestrel Server checks again at every start and installs the GPU version (one time, about 2.5 GB), and tries again after each driver update. If it says the driver is too old, update it from nvidia.com/drivers.
- **AMD and Intel graphics** aren't supported: the Kestrel engine needs an NVIDIA GPU (CUDA). Those PCs run on the CPU.
- To force it, **Settings → Reinstall runtime** downloads Python and PyTorch again.

### Kestrel Server itself

| Problem | Fix |
|---|---|
| The Kestrel Server window is blank | Update to the newest Kestrel Server (0.9.8 fixed this). |
| "Port 8000 is already in use" | Another Kestrel Server or AI server is running. Close it, or pick another port in **Server**. |
| Slow answers | No NVIDIA GPU, or the model is too big for the GPU. Use a smaller model. |

### Paid API and SmartScreen

| Problem | Fix |
|---|---|
| "Buy usage" is greyed out | No Stripe key is set on the Kestrel Server (section 7). |
| Paid but no credits | Kestrel Server must be reachable from the internet. Keep the Kestrel Server window open for a minute; it checks the payment. |
| "Windows protected your PC" | Click **More info → Run anyway**, or set up signing (section 12). |

---

## 14. Working with Claude again

### Why Claude couldn't start the builds before

The earlier Claude session was set up for the repository's **old name**, `AmirFoodDelivery/KSTRL`. After the rename to `KSTRLAI/KSTRL`, it couldn't start workflows or create releases. A session's repositories are fixed when it starts.

Don't rename the account back. If someone else later registered the name you left, they would control the address every installed app updates from.

### To let Claude run builds

1. Make sure GitHub is connected at **https://claude.ai/connect-github**, and that the **Claude GitHub App** is installed on the **KSTRLAI** account, with access to KSTRL.
2. Start a **new Claude Code session** and select the repository **`KSTRLAI/KSTRL`**.
3. Paste this to start:

> Continue work on Kestrel. The latest work is on branch `claude/tender-ritchie-xojvu1`. Read `docs/KESTREL-GUIDE.md` first. Then run the GitHub Actions workflows **Build** and **Build Kestrel Server** on that branch with publish on, wait for them, and check the release is live (section 3 of the guide).

If something isn't working, tell Claude:
- what you did,
- the exact error (copy and paste it, or a screenshot),
- which section of this guide you were following.

**Never paste passwords, API keys, Stripe keys or GitHub tokens into the chat.**

---

## 15. Reference: files, ports, settings

### Ports

| Port | Use |
|---|---|
| TCP 8000 | Kestrel Server (OpenAI-compatible API at `/v1`) |
| UDP 41234 | Kestrel Server announces itself on the network |
| UDP 41235 | Kestrel asks "is there a Kestrel Server?" |

### Where things are stored

| What | Where |
|---|---|
| Kestrel settings | Windows `%APPDATA%\KSTRL\kstrl-settings.json`; Mac `~/Library/Application Support/KSTRL/` |
| Kestrel CLI (`kestrel`) | Windows `%LOCALAPPDATA%\Kestrel\`; config `~/.kestrel/config.json` (folder names from before the rename) |
| Kestrel Server program and settings | `%LOCALAPPDATA%\Launch\` (`gui.json`, `server.json` with the current addresses) |
| Kestrel Server accounts, keys, usage | `~/.launch/` (SQLite database), billing settings in `~/.launch/billing.json` |

### Useful environment variables

| Variable | For |
|---|---|
| `KESTREL_URL` | CLI: use this Kestrel Server address |
| `KESTREL_API_KEY` | CLI: use this key |
| `KSTRL_UNSLOTH_URL` | Kestrel: force a server address |
| `KESTREL_BASE` | CLI installers: download from somewhere else (for testing) |

### Repository layout

| Path | What |
|---|---|
| `electron/` | Kestrel's main process (server finding: `locator.cjs`, sign-in: `auth.cjs`, agent: `agent.cjs`) |
| `src/` | Kestrel's interface (React) |
| `cli/kestrel.cjs` | the CLI (one file, no dependencies) |
| `scripts/install.ps1`, `scripts/install.sh` | CLI installers |
| `launch/` | Kestrel Server (Python: server `launch/launch/server.py`, window `launch/webui.py` + `launch/webui/index.html`) |
| `.github/workflows/build-windows.yml` | the **Build** workflow |
| `.github/workflows/build-launch.yml` | the **Build Kestrel Server** workflow |
| `docs/` | this guide, the Base44 prompt, screenshots |

### Tests (for developers)

| Test | Kestrel |
|---|---|
| Kestrel Server | `cd launch && python tests/test_api.py` |
| CLI | `python cli/test/test_commands.py` |
| Kestrel build | `npm install && npx vite build` |
