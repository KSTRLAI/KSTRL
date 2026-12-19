Update the Kestrel website. It is a place to read about and download Kestrel. Nobody signs in or chats here. Keep the clean, quiet, editorial direction we already have (in the spirit of cursor.com: lots of space, big calm headlines, product shown in realistic app windows). This update has three goals: (1) make the fake Kestrel app windows look like the real apps, (2) add everything that is new, and (3) explain Kestrel Server as the data center that every Kestrel connects to from anywhere.

=====================================================================
1. THE PRODUCTS (use these names and facts exactly)
=====================================================================
- Kestrel Code: the desktop AI coding app for Windows and Mac.
- Kestrel CLI: Kestrel in the terminal. Same models, same account.
- Kestrel Server: the Kestrel data center. Kestrel Server runs the Colossus models on a computer with a GPU. Every Kestrel Code and Kestrel CLI, anywhere in the world, connects to a Kestrel Server. Kestrel itself runs no models.
- Models: Colossus 2.1 (fast, everyday coding), Colossus 2.2 (stronger coding and reasoning), Colossus 2.2 UC (heavy multi-file work, used by UltraCode effort), Colossus 3 (the flagship, uses 4x usage).
- Effort: Normal, High, Max, UltraCode. Plus a separate "Fast mode" toggle (there is no "Flash" effort any more; remove it everywhere).
- Modes: Build, Plan, Ask.
- Plans: Free (2,500 credits a day) and Kestrel MAX (50,000 a day, 20x Free).
- API: developers can buy prepaid usage and create API keys. Keys look like sk-kestrel-… (never "sk-launch").
- Plugins: Canva, GitHub, Notion, Linear, Figma, Vercel, Supabase, Stripe, Sentry, Playwright, Zapier. (Gmail is gone; do not show it.)
- Agents are removed for now. Do not mention or show Agents anywhere.

=====================================================================
2. VISUAL SYSTEM FOR THE SITE
=====================================================================
- Page background #0a0a0a, raised surfaces #121212 and #181818, hairline borders #2a2a2a, text #f5f5f5, secondary text #a3a3a3, tertiary #737373. Kestrel blue #1d50d4 (lighter blue #4a80ff for highlights on dark).
- No glassmorphism, no blur, no gradients on cards, no neon glows. Flat surfaces, 1px borders, 10-14px radii.
- Fonts: Inter (or Geist) for text, JetBrains Mono (or Geist Mono) for code, commands and terminal.
- Primary buttons: solid Kestrel blue with a very subtle film-grain texture (a tiny noise overlay at around 6% opacity) and white text. Secondary buttons: transparent with a #2a2a2a border.
- Lots of vertical space between sections (120-160px on desktop). Max content width around 1200px. Sections are full-width with a centered column.
- Works on phones: 16px side padding, windows scale down, no sideways scrolling.

=====================================================================
3. MAKE THE FAKE KESTREL WINDOWS LOOK REAL
=====================================================================
Every product shot on the site is built in HTML/CSS (not a screenshot), so it stays sharp and can animate. Replace the current mockups with these. All of them share one window frame:

WINDOW FRAME
- Rounded 12px corners, background #141414, 1px border #2a2a2a, a soft large drop shadow (0 30px 80px rgba(0,0,0,.55)).
- Title bar 36px tall, background #121212, bottom border #2a2a2a. On the Mac version: three small dots (red, yellow, green, 11px) at the left. On the Windows version: minimize, maximize and close glyphs at the right in #737373. Window title centered in #737373, 12px.
- Put the window on a slightly lighter "desk" panel (#111 with a very faint blue radial light behind the window) so it pops off the page.
- Use realistic, small type inside windows (12-13px), real file names and real-looking code. No lorem ipsum, no giant text inside the app.

A) KESTREL CODE: HOME/CHAT WINDOW (the hero shot)
- Left sidebar, 240px, background #121212:
  - Top: a small Kestrel logo and "Kestrel Code".
  - "New chat" button.
  - "Projects" heading with 3 projects (for example "kestrel-web", "api-server", "mobile-app"). Hovering a project shows a "···" button that opens a small menu: Rename, Remove.
  - Under each project, 2-3 recent chats with short smart titles ("Fix login redirect", "Add dark mode toggle").
  - Bottom: a round default silhouette avatar, the user's name, and a settings gear.
- Main area: a conversation.
  - The user message in a #1b1b1b bubble, right-aligned: "The checkout page crashes when the cart is empty. Fix it and add a test."
  - Kestrel's reply, not in a bubble, left aligned, with step lines that use a small hexagon icon:
    ⬢ Read  src/pages/Checkout.tsx · 142 lines · 0.3s
    ⬢ Search  "cart.items" · 6 matches · 0.4s
    ⬢ Edit  src/pages/Checkout.tsx · +8 −2 · 0.2s
    ⬢ Run  npm test · 24 passed · 3.1s
    Step names in #f5f5f5 medium weight, details in #737373 mono.
  - Then a short paragraph in normal text and a small diff card: file name header, two red lines and three green lines, mono 12px, red #3a1515 background with #ff8080 text, green #0f2a18 background with #6fdc8c text.
- Composer at the bottom (smaller and lower than a typical chat box): one rounded box, #181818, 1px #2a2a2a border, placeholder "Ask Kestrel to build, fix or explain…". Inside the bottom edge of the box, small controls on one line:
  - Mode pill: "Build ▾"
  - Model pill: "Colossus 2.2 ▾"
  - Effort pill: "Normal ▾"
  - A "Fast" toggle (lightning icon)
  - A tiny context meter (a thin circle that is 12% filled, tooltip "12% of context used")
  - A round send button in Kestrel blue on the far right.
- Animate it gently: the step lines appear one by one (about 400ms apart), the diff slides in, then everything holds. Loop slowly, or play once when scrolled into view.

B) KESTREL CODE: MODEL MENU (small floating detail shot)
- A compact dropdown card, 260px wide, #181818, 1px border, 10px radius. It lists the four Colossus models (name in #f5f5f5, one-line description in #737373, a check mark next to Colossus 2.2). A divider, then "Effort": Normal / High / Max / UltraCode as small segmented chips, and a "Fast mode" switch.

C) KESTREL CODE: SETTINGS → API (detail shot)
- A settings window with a left nav: General, Models, Plugins, API (selected), Updates.
- API page: "Balance: 120,000 credits" with a blue "Buy usage" button; a "Create key" button; a list of keys showing name, a masked key "sk-kestrel-Xa91…", created date, usage, and a trash icon. Under it, a small mono code block:
  curl https://your-launch/v1/chat/completions -H "Authorization: Bearer sk-kestrel-…"
- A one-line note: "API keys need prepaid usage. Kestrel Code itself needs no key."

D) KESTREL CODE: "COULDN'T LOCATE SERVER" STATE (small shot)
- The home screen with a small spinner and the line: "Couldn't locate server. Still looking — open Kestrel Server on this PC or your network, or connect to one anywhere in Settings → Models." This shows that Kestrel needs no key, only a Kestrel Server.

E) KESTREL CLI WINDOW (terminal)
- A terminal window with a black (#0a0a0a) body and JetBrains Mono 13px.
- At the top, a large blocky pixel-style "KESTREL" title in shades of blue (#4a80ff, #1d50d4, #162e6e), with a small pixel-art kestrel bird mascot to its left. Under it, in gray: "Kestrel CLI 2.9.2 · Colossus 2.2 · ~/projects/kestrel-web".
- Then a short session:
  ⬢ Read  src/api/auth.ts · 88 lines · 0.2s
  ⬢ Edit  src/api/auth.ts · +5 −1 · 0.1s
  ⬢ Run  npm test · 31 passed · 2.4s
  followed by two lines of reply text with a **bold** word and an inline `code` span rendered in light blue.
- At the bottom, the input box drawn with thin box lines:
  ┌──────────────────────────────────────────────┐
  │ → Add a follow-up                            │
  └──────────────────────────────────────────────┘
    Colossus 2.2 · 4% context
    / for commands · @ for files · ! shell
  The arrow is Kestrel blue; the hint lines are gray.
- Type the follow-up in letter by letter as an animation, with a blinking block cursor.

F) LAUNCH WINDOW: THE DATA CENTER (new, important)
- Same window frame, titled "Launch". Same flat dark style as Kestrel Code (Kestrel Server now looks like Kestrel).
- Left nav: Home, Models, Keys & accounts, Server, Settings.
- Home shows a "data center" dashboard:
  - A status pill: green dot, "Server on :8000 · public".
  - Cards: "GPU: RTX 4090 · 62% · 14.1 / 24 GB", "Loaded model: Colossus 2.2", "Requests today: 3,482", "Tokens per second: 118".
  - "Connected Kestrels": a list of 5 rows, each with a small device icon, a name and where it connects from:
    "Sam's MacBook · Kestrel Code 2.9.2 · internet"
    "studio-pc · Kestrel Code 2.9.2 · this network"
    "Ava's laptop · Kestrel CLI · internet"
    "build-server · Kestrel CLI · this network"
    "Office PC · Kestrel Code 2.9.1 · internet"
    with a tiny live activity bar on the right of each.
  - A "Connect from anywhere" card: an ON toggle, the text "Kestrel on any network connects here through a secure Cloudflare Tunnel. No router setup.", and the internet address in mono "https://quiet-river-4821.trycloudflare.com/v1" with a Copy button.
- Animate the request counter ticking up and the activity bars pulsing slightly.

=====================================================================
4. PAGE STRUCTURE
=====================================================================
NAV (sticky, 64px, #0a0a0a with a 1px bottom border on scroll): Kestrel logo + "Kestrel" on the left. Links: Product, CLI, Kestrel Server, Pricing, Download, Changelog. On the right: a blue "Download" button.

HERO
- Headline: "The AI coding app that runs on your own data center."
- Subhead: "Kestrel Code and Kestrel CLI connect to Kestrel Server, the server that runs the Colossus models on your GPU. Work from anywhere. No API key needed."
- Buttons: "Download for Windows" (detect the OS; on Mac show "Download for Mac"), and a secondary "Install the CLI".
- Under the buttons, small gray text: "Windows 10+ · macOS 12+ · Free plan included".
- Below: the Kestrel Code window (3A), large, with the model menu (3B) floating slightly over its lower right corner.

LOGO STRIP (optional): "Built with" plus the plugin logos in monochrome gray: Canva, GitHub, Notion, Linear, Figma, Vercel, Supabase, Stripe, Sentry, Playwright, Zapier.

FEATURE SECTIONS (alternate text left / window right, then the reverse). Each has a small blue eyebrow label, a headline, 2-3 lines of copy and its window:
1. "Agent" — "Reads, edits, runs and tests. You watch every step." Window: 3A zoomed on the step lines.
2. "Models" — "Four Colossus models, four levels of effort, and Fast mode when you just need it quick." Window: 3B.
3. "Context" — "Long sessions stay sharp. Kestrel compacts older context by itself, or type /compact." Show the context meter growing then dropping after a "Context compacted" line.
4. "Projects" — "Every repo in one sidebar. Rename or remove with one click." Window: the sidebar with the ··· menu open.
5. "Plugins" — "Connect GitHub, Vercel, Figma, Notion, Linear and more." A grid of plugin cards with logos and on/off switches.
6. "Updates" — "Kestrel updates itself." Show the full-page grainy blue update screen: the Kestrel logo in the center, "Updating Kestrel Code…" and a thin progress bar.

CLI SECTION (id "cli")
- Eyebrow "Kestrel CLI". Headline "Kestrel in your terminal."
- Copy: "Same models, same account. Edit files, run commands and attach files with @. No install needed beyond one line."
- The CLI window (3E).
- Install commands in a tabbed code box (Windows / macOS & Linux), each with a Copy button that copies the exact text:
  Windows (PowerShell):
  [Net.ServicePointManager]::SecurityProtocol='Tls12'; irm https://github.com/KSTRLAI/KSTRL/releases/latest/download/install.ps1 | iex
  macOS & Linux:
  curl -fsSL https://github.com/KSTRLAI/KSTRL/releases/latest/download/install.sh | sh
  Then: "Run kestrel in any folder."
- A small command table: /model (switch model), /clear (new conversation), /login, /logout, /yes (auto-approve), /exit, @file (attach a file), !cmd (run a shell command).

LAUNCH SECTION (id "launch"). This is the big new story; give it extra room.
- Eyebrow "Launch". Headline: "Your data center. Every Kestrel connects to it."
- Copy: "Kestrel Server runs the Colossus models on a computer with a GPU. Every Kestrel Code and Kestrel CLI connects to it, on the same desk, across the office, or across the world. One Kestrel Server can serve a whole team."
- The Kestrel Server window (3F).
- A simple diagram below it: one Kestrel Server box in the center (with a GPU chip icon), with lines to Kestrel Code and Kestrel CLI devices around it. Some are labelled "this PC", some "your network" and some "anywhere (internet)". Animate small dots travelling along the lines toward Kestrel Server and back.
- Three short columns:
  1. "Found by itself": "On the same PC or network, Kestrel finds Kestrel Server automatically. No address, no key."
  2. "Connect from anywhere": "Kestrel Server opens a secure Cloudflare Tunnel by default. Kestrel remembers it and reconnects from any network. Or paste the address into Settings → Models."
  3. "You stay in control": "Turn public access off at any time, set plans and limits, and revoke a key to delete it instantly."
- Download Kestrel Server button (Windows) linking to https://github.com/KSTRLAI/KSTRL/releases (the latest Kestrel Server release, tagged launch-v…). Small text: "Runs on a PC with an NVIDIA GPU. Can run in the background with no window."

PRICING
- Three cards:
  - Free: $0, 2,500 credits a day, all models, Kestrel Code + CLI.
  - Kestrel MAX: 50,000 credits a day (20x Free), priority. (Price: leave a placeholder I can fill in.)
  - API: "Pay as you go". Prepaid usage, sk-kestrel- keys, OpenAI-compatible endpoint. Button "Read the API docs".
- A note under it: "Colossus 3 uses 4x usage. Plan mode runs Colossus 2.1 to save usage."

DOWNLOAD PAGE (/download)
- Headline "Download Kestrel".
- Three large cards:
  1. Kestrel Code for Windows: https://github.com/KSTRLAI/KSTRL/releases/latest/download/Kestrel-Code-Setup.exe
  2. Kestrel Code for Mac, two buttons: Apple Silicon https://github.com/KSTRLAI/KSTRL/releases/latest/download/Kestrel-Code-mac-arm64.dmg and Intel https://github.com/KSTRLAI/KSTRL/releases/latest/download/Kestrel-Code-mac-x64.dmg
  3. Kestrel CLI: the two install commands with Copy buttons (same as the CLI section).
- A fourth wide card: "Kestrel Server, the data center" with its own download button and one line of explanation.
- Under it: "All downloads come from our GitHub releases." Link to https://github.com/KSTRLAI/KSTRL/releases.

CHANGELOG (/changelog). Add these entries at the top, newest first:
- Kestrel Code 2.9.2 + Kestrel Server 0.9.10: Kestrel Server is now a data center you can reach from anywhere (Cloudflare Tunnel on by default); Kestrel remembers Kestrel Servers it has met and reconnects from any network; "Connect to a Kestrel Server anywhere" in Settings; API keys now start with sk-kestrel-.
- Kestrel Code 2.9.1: new CLI look (input box, Markdown replies, @file, !shell); one-line installers for Windows and macOS/Linux.
- Kestrel Code 2.9.0 + Kestrel Server 0.9.9: no API key needed, just a Kestrel Server; "Couldn't locate server" keeps looking until one appears; Kestrel Server finds and serves every Kestrel on your network; revoked keys are deleted; new Settings → API tab with prepaid usage; Flash effort replaced by Fast mode; Agents removed for now.
- Kestrel Code 2.8: Kestrel CLI with the pixel kestrel mascot.
- Kestrel Code 2.7 + Kestrel Server 0.9.8: Kestrel Server redesigned to look like Kestrel.
- Kestrel Code 2.6: smaller model menu, lower composer, About renamed Updates.
- Kestrel Code 2.5: grainy update screen, thinking animation, smart chat names.
- Kestrel Code 2.4: automatic context compaction and /compact.

FOOTER: the Kestrel logo, the columns Product (Kestrel Code, CLI, Kestrel Server, Pricing), Resources (Download, Changelog, GitHub), Company (About, Contact). Plus "© 2026 Kestrel". Dark, small, gray.

=====================================================================
5. RULES
=====================================================================
- The site has no login, no chat and no connection to Kestrel Server. It only explains and links to downloads.
- Every Copy button copies the exact command shown, with no extra spaces or line breaks, and shows "Copied" for 1.5 seconds.
- Do not show Agents, Gmail or a "Flash" effort anywhere. Keys are always "sk-kestrel-…".
- Keep all fake windows in HTML/CSS so they are sharp on every screen. Respect prefers-reduced-motion (show the final state with no animation).
- Accessibility: real headings in order, alt text on images, visible focus rings in Kestrel blue, at least 4.5:1 contrast for body text.
