Build "Command": a web chat app like ChatGPT, for the Command AI. It is the web version of the Command desktop app. Same accounts, same models (Colossus), same plans (Free and MAX), and it talks to the same server, Command Server. A person who signs up here can log in to the Command desktop app with the same email and password, and the other way round.

Build every page below, wire every button, and make it work end to end. Use Base44 backend functions for everything that talks to Command Server, and keep all secrets in backend functions and Base44 secrets, never in the browser.

=====================================================================
1. LOOK AND FEEL (match the Command desktop app)
=====================================================================
- Dark, quiet and minimal. Window background #0e0e0f. The main content sits in one raised, rounded panel (#171718, 16px radius, 1px border rgba(255,255,255,.065)) inset 8px from the right and bottom edges; the sidebar sits directly on the background with no border.
- Raised surfaces inside the panel: #1f1f21. Hover: rgba(255,255,255,.055). Selected row: rgba(255,255,255,.085). Text #ececec, secondary #9a9a9f, tertiary #6e6e73.
- NO BLUE anywhere. Primary buttons are white (#f2f2f3) with near-black text (#0c0c0d), fully rounded (pill) or 10px radius. Switches are white when on. Links are white and underlined.
- Gold is only for MAX: gold text #f3d27a, gold fill gradient #f0cd6e to #d9ae45, gold tint rgba(217,178,79,.14).
- Font: the same system font stack as ChatGPT — font-family: ui-sans-serif, -apple-system, system-ui, "Segoe UI", Helvetica, "Apple Color Emoji", Arial, sans-serif. Code: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace. Don't load any web fonts. Body text 13.5-14px; page titles 26px semibold.
- Logo: a metallic, brushed-chrome Command key symbol (⌘) on a transparent background. Draw it as an inline SVG: four loops joined by two vertical and two horizontal lines, round caps, stroked with a diagonal silver gradient (#ffffff → #e3e5e8 → #9a9ea6 → #7d828a → #c9ccd1 → #f4f5f6 → #8e939b, top-left to bottom-right), a thin dark rim (#2c2f34) just under the stroke and a soft white highlight along the top. Use the transparent mark in the sidebar next to the word "Command", on the sign-in pages and on the new-chat screen. Only the favicon puts it on a plain black rounded square (22% corner radius).
- "Thinking" indicator: the ⌘ symbol turning a quarter turn every second (ease-in-out), with the word "Thinking" next to it in secondary text.
- Motion: soft and quick. Hovers and presses ease over 140ms; new messages fade and rise 6px over 240ms; menus scale in from 97%. Respect "reduce motion".
- Every dropdown, menu and confirmation is your own UI (no browser select boxes, alert or confirm dialogs).
- Works on phones: under 820px wide, the sidebar becomes a slide-over drawer opened from a menu button at the top left.

=====================================================================
2. HOW THE APP TALKS TO COMMAND SERVER
=====================================================================
Command Server is an OpenAI-compatible API plus account endpoints. Its address changes when it restarts, so always look it up:

- SERVER ADDRESS: GET https://github.com/KSTRLAI/KSTRL/releases/download/kestrel-server/server.json
  Response: { "url": "https://<something>/v1", "updated": <unix seconds> }. Only accept a url that starts with https://. Cache it for 5 minutes in the backend. If a request to the server fails to connect or returns 502/503/530, fetch server.json again and retry that request once.
  Below, {API} means that url (it already ends in /v1).

- ERRORS: every error from the server looks like { "error": { "code": "...", "message": "..." } }. Show the message to the user in a calm inline note, never a raw dump.

ACCOUNTS (the same accounts the desktop app uses)
- Sign up: POST {API}/kstrl/auth/signup  body { "name": <username>, "email", "password", "install_id": <a UUID you generate once per account on this site> }
  → { "key": "sk-kestrel-…", "name", "email", "plan": "free" | "max" }
  The server creates the account and its ACCOUNT KEY in the same step. The account key belongs to the account and always follows the account's plan (Free or MAX), so it never changes when the plan changes.
  Errors: email_taken (offer "Log in instead"), weak_password (8+ characters), rate_limited.
  Usernames: 3 to 20 letters, numbers, dots, dashes or underscores, starting with a letter or number. Check this before sending.
- Log in: POST {API}/kstrl/auth/login  body { "email", "password", "install_id" } → same shape. Errors: bad_credentials ("Wrong email or password"), banned.
- Log out: POST {API}/kstrl/auth/logout with header Authorization: Bearer <account key>. Then delete the site session.
- Who am I / usage: GET {API}/kstrl/account (Bearer) → { "name", "email", "plan", "usage": { "used", "limit", "resetsAt" (ms) } }. If the response also has "key", store that as the account's key from now on (the server is handing over a newer key).
- Change username: POST {API}/kstrl/account (Bearer) body { "name": <username> }.
- No password reset exists on the server: on the log-in page, "Forgot password?" opens a small dialog that says to contact support (link to a mailto you can fill in later).

SESSIONS ON THIS SITE (so the account key never sits in the browser)
- Entity Session: { token (random 48 chars), email, username, account_key, install_id, created_at, last_seen }. Only backend functions read or write it (service role).
- After sign-up or log-in, a backend function creates a Session and returns only the token. The browser keeps the token in localStorage and sends it with every backend function call. Every function looks up the Session by token first and rejects the call if there is none.
- Log out deletes the Session (and calls the server's logout).

CHAT
- POST {API}/chat/completions (Bearer account key), OpenAI format, "stream": true.
  body { "model": "colossus-2.1" | "colossus-2.2" | "colossus-3" | "colossus-4", "messages": [...], "stream": true, "stream_options": { "include_usage": true } }
  The reply streams as server-sent events: "data: {…chat.completion.chunk…}" lines, ending with "data: [DONE]". Text is in choices[0].delta.content.
  Proxy the stream through a backend function to the browser so the reply types in as it arrives. If streaming through a function isn't possible, return the whole reply and reveal it quickly word by word.
  Errors: 429 usage_limit ("You've used today's usage. It resets at <time>." plus a gold "Get MAX" button), 402 no_credits, 401 invalid_key (end the session, go to log in).
- Messages you send: a system message first ("You are Command, a helpful AI assistant. Format replies in Markdown; use fenced code blocks with a language tag."), then the project's instructions and the user's custom instructions if any, then the conversation.
- Titles: after the first reply in a new chat, ask colossus-2.1 (non-streaming) for "a short title, 2 to 5 words, Title Case, no quotes" for the first message, and save it.
- Models shown in the model menu: Colossus 2.1 ("Fast, everyday"), Colossus 2.2 ("Stronger reasoning"), Colossus 3 ("Deep reasoning · uses 4× usage"), Colossus 4 ("The flagship · uses 6× usage"). Default: Colossus 3. Remember the user's choice.

API KEYS AND CREDITS (Settings → API)
- GET {API}/kstrl/api (Bearer) → { "credits", "keys": [{ "prefix", "name", "created" (ms), "used" }], "accountKey": { "key", "prefix", "plan" }, "pack": { "credits", "cents", "currency" }, "canBuy", "public" (base URL for developers), "models" }
- Create a normal API key: POST {API}/kstrl/api/keys body { "name" } → { "key": "sk-kestrel-…", …same as above }. Show the new key once with a Copy button; it is never shown again. Normal keys draw from the API credit balance; with no credits they answer 402 no_credits.
- Delete: DELETE {API}/kstrl/api/keys/<prefix>.
- Buy credits: POST {API}/kstrl/api/checkout body { "packs": 1 } → { "url": <Stripe checkout> }. Open it in a new tab; when the user comes back, refresh the balance every 5 seconds for 2 minutes.

PLANS (MAX)
- The server keeps each account's plan. This site sells MAX with Base44's Stripe payments (a monthly subscription; price: {{MAX_PRICE}} per month, fill in).
- When a payment succeeds (and on renewals), a backend function tells the server: POST {API}/kstrl/site/plan with header X-Command-Site-Secret: <secret COMMAND_SITE_SECRET> body { "email", "plan": "max" }. When the subscription ends or is cancelled, send "plan": "free". The account key follows right away (no new key, nothing for the user to do), in the web app and the desktop app.
- COMMAND_SITE_SECRET comes from Command Server → Settings → Website secret (Copy). Store it as a Base44 secret. Never send it to the browser.

=====================================================================
3. DATA (Base44 entities, all read and written through backend functions)
=====================================================================
- Session (above).
- Conversation: { owner_email, title, project_id (optional), model, pinned (bool), created_at, updated_at }.
- Message: { conversation_id, role ("user" | "assistant"), content (markdown), model, created_at, status ("done" | "error" | "stopped") }.
- Project: { owner_email, name, instructions (text), created_at }.
- Prefs: { owner_email, custom_instructions, default_model, theme ("dark" | "system") }.
Every function only ever returns rows whose owner_email is the session's email.

=====================================================================
4. PAGES
=====================================================================
A) LANDING  /  (signed out; signed-in visitors go straight to /chat)
- Top bar: logo + "Command" on the left; on the right "Download", "Pricing" (/plans), "Log in" (text) and "Sign up" (white pill).
- Hero: big headline "What should we build today?", one line under it ("Command writes, fixes and explains code, and answers anything. The same account works in the Command desktop app."), a white "Start chatting" button (/signup) and a secondary "Download for desktop" (/download).
- Below: a realistic, static mock of the chat page (built in HTML, not an image), then three short feature tiles (Colossus models, Projects with their own instructions, API keys for your own apps), then a footer (Privacy, Terms, Download, API docs).

B) SIGN UP  /signup  and  LOG IN  /login
- A centered card (#171718, 16px radius) with the logo, a title ("Create your Command account" / "Welcome back"), and a Log in | Sign up toggle at the top.
- Sign up: Username, Email, Password (show/hide eye). Log in: Email, Password. White full-width button. Inline errors under the button.
- Under the button: "Use the same account in the Command desktop app."

C) CHAT  /chat  (new chat) and  /c/:id  (a conversation)
- SIDEBAR (260px, on the background, no border):
  - Top: logo + "Command" on the left; on the right a search icon (filters chats and projects as you type).
  - Rows with icons: New chat (slightly raised row), Library, Projects. Quiet rows, 32px tall, 9px radius.
  - "Projects" label with a + on hover (new project), then the projects; each opens /projects/:id and has a ··· menu (Rename, Delete).
  - "Recents" label, then chats newest first; each row shows the title, a ··· button on hover with Rename (inline edit), Pin, Delete (confirm in your own dialog), and the same menu on right-click. Pinned chats sit at the top.
  - Bottom: a "Getting started" card until done (3 steps with circles that fill: "Send your first message", "Create a project", "Try another model"; progress bar; "x of 3"), then the account row: avatar circle, username, and a small plan badge (Free, or gold MAX). Clicking it opens a menu: Settings, Plans, Download apps, Log out.
- TOP RIGHT of the panel: a gold "Get MAX" pill (crown icon, gold text on gold tint) when the plan is Free, opening /plans.
- NEW CHAT: the ⌘ logo (54px) and a greeting in the middle, like "What are we shipping, {username}?". Rotate the greeting for every new chat from this list: "What should we build today, {username}?", "What are we shipping, {username}?", "Good morning/afternoon/evening, {username}." (by local time), "What's broken, {username}? Let's fix it.", "Ready when you are, {username}.", "What are we making next, {username}?", "Back at it, {username}?". The message bar sits at the bottom of the panel.
- IN A CONVERSATION the message bar is one rounded pill (fully rounded, #1d1d1f, 1px #2d2d30 border): a "+" on the left, "Send follow-up" as the placeholder, the model name with a small chevron on the right, and a round white send button with a black up arrow. Under the pill, small grey chips: the plan ("Free" or "MAX") on the left.
- MESSAGE BAR (rounded 20px, #1f1f21, 1px border; brighter border and a soft glow on focus): a textarea that grows to 8 lines ("Message Command" / "Do anything" on a new chat), and a row under it: + (attach a text or code file: its contents are added to the message as a fenced block with the file name), the model button ("Colossus 3" in white; opens a menu with the four models, a check on the current one), and a round white send button with an up arrow (disabled when empty). While a reply streams, the send button becomes a stop square.
  Enter sends, Shift+Enter makes a new line.
- CONVERSATION: centered column (max 760px). Your messages are rounded bubbles (#26262a) aligned right. Replies have a small header ("⌘ Command · Colossus 3") and full Markdown: headings, lists, tables, links, inline code, and code blocks with the language on top and a Copy button. Under a reply, on hover: Copy, Regenerate (re-asks the same message, replacing the reply), and for your last message, Edit (edit and re-send). The chat scrolls with the stream unless the user scrolled up; then show a small "↓" button.
- The chat's title is shown faintly centered at the top of the panel.

D) LIBRARY  /library
- "Every piece of code Command wrote for you, newest first." A search box. A list of rows: a file icon, the file name if the code block's first line names one (otherwise "<language> snippet"), the language, the chat it came from, and the date. Clicking opens the chat scrolled to that message; a Copy button copies the code.

E) PROJECT  /projects/:id
- The project name (click to rename), its instructions (a textarea, saved as you type: "Command follows these in every chat in this project"), a "New chat in this project" button, and the list of its chats.

F) PLANS  /plans  (reached from Get MAX)
- "← Back to Command" at the top left. Title "Upgrade your plan".
- Two cards side by side (stack on phones):
  - Free: "Try Command" / "See what it can do." A "Your current plan" outline button (or "Free" if on MAX). Features with small icons: Chat with the Colossus models; Daily usage that resets every night; Projects and custom instructions; Use it in the desktop app too.
  - MAX: a gold "RECOMMENDED" badge (gold text on gold tint). "Maximum capability" / "For people who build all day." A full-width gold "Upgrade to MAX" button (crown icon), or "Your current plan". Features with gold icons: 20× the daily usage of Free; Colossus 4, the flagship, all day; Max effort on every model; Early access to new models; Priority on the Command server; Everything in Free.
  - The MAX card: a thin gold outline (1px, rgba(232,196,110,.55)) and a background that goes from #1c1a16 at the top to a warm #3a2e14 at the bottom, like a premium card. No other card uses gold.
- "See all plans" (dotted underline) under the cards adds a third card, API: "Pay as you go" / "Use the Colossus models from your own code." with a white "Buy API credits" button (to Settings → API) and features: API keys for your own apps and scripts; No daily limit, use what you buy; Every Colossus model through one endpoint.
- Upgrade to MAX starts the Stripe subscription; on success show "You're on MAX" and the gold badge everywhere.

G) SETTINGS  /settings  (left list of sections, content on the right, "← Back to Command" at the top of the list)
- General: username (edit + save, with the username rules), email (read-only), default model (your own dropdown).
- Personalization: custom instructions (textarea: "What should Command know about you and how you like answers?").
- Usage: today's usage as a thin bar ("62% of today's Free usage · resets at 12:00 AM"), the plan with a "Get MAX" or "Manage subscription" button.
- API: your ACCOUNT KEY first ("Made with your account; follows your plan.", the prefix, a Free/MAX badge, a Copy button). Then the API credit balance with a "Buy credits" button (if the server can sell them), then "Create API key" (a name field and a white button; the new key is shown once with Copy), then the list of keys (name, prefix…, made date, credits used, Delete with confirm). Then "Use it": the base URL ("public" from the server) and a curl example:
  curl {public}/chat/completions -H "Authorization: Bearer sk-kestrel-…" -H "Content-Type: application/json" -d '{"model":"colossus-3","messages":[{"role":"user","content":"Hello"}]}'
- Data: Export all chats (downloads JSON), Delete all chats (confirm).
- Account: Log out.

H) DOWNLOAD  /download
- Command for Windows: https://github.com/KSTRLAI/KSTRL/releases/latest/download/Command-Setup.exe
- Command for Mac: Apple Silicon https://github.com/KSTRLAI/KSTRL/releases/latest/download/Command-mac-arm64.dmg and Intel https://github.com/KSTRLAI/KSTRL/releases/latest/download/Command-mac-x64.dmg
- Command Bot (assistant with agents): https://github.com/KSTRLAI/KSTRL/releases/download/kestrel-bot/Command-Bot-Setup.exe
- Command Server (run your own): https://github.com/KSTRLAI/KSTRL/releases (the newest "Command Server" release, file Command-Server-Setup.exe)
- Command CLI: Windows PowerShell  irm https://github.com/KSTRLAI/KSTRL/releases/latest/download/install.ps1 | iex ; Mac/Linux  curl -fsSL https://github.com/KSTRLAI/KSTRL/releases/latest/download/install.sh | sh ; then type cmdr.
- Each as a card with an icon, one sentence and a white download button. Note: "Log in with the same account."

I) API DOCS  /docs/api — base URL (from the server), authentication (Bearer key), the chat completions request and a streaming example in curl, JavaScript and Python, the model names and their usage weights (2.1: 1×, 2.2: 1.6×, 3: 4×, 4: 6×), and the error codes above.

J) PRIVACY  /privacy, TERMS  /terms (simple, readable placeholder pages), and a 404 page with the ⌘ logo and "Back to Command".

=====================================================================
5. STATES THAT MUST WORK
=====================================================================
- The server can't be reached: a thin bar at the top of the panel, "Reconnecting to Command…", retrying every 5 seconds (looking up server.json again); the message bar keeps the typed text and sends when back.
- Usage limit reached: the reply area shows the limit note with the reset time and a gold "Get MAX" button.
- Signed out by the server (401 invalid_key): end the session and go to /login with "Please log in again."
- Empty states: no chats ("Your chats show up here."), no projects, empty library, no API keys.
- Loading: skeleton rows in the sidebar; the spinning ⌘ while a reply starts.

=====================================================================
6. DONE WHEN
=====================================================================
- I can sign up here, chat with all four Colossus models with streaming replies, rename, pin and delete chats, use projects with their instructions, find code in the Library, change my username, copy my account key, create and delete API keys, and log out.
- The same email and password log in to the Command desktop app, and my plan is the same in both.
- Buying MAX makes my account MAX in the web app and the desktop app without any new key.
- No blue anywhere; gold only for MAX; every dropdown and dialog is custom; it works on a phone.
