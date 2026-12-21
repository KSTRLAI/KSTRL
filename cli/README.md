# Command Terminal

`cmdr` is Command's coding agent for the command line. Run it in any project folder: it reads and searches
the code, edits files and runs commands (it asks first), and talks to the same Command server as the app.

Install it with one line:

```
# Windows (PowerShell)
[Net.ServicePointManager]::SecurityProtocol='Tls12'; irm https://github.com/KSTRLAI/KSTRL/releases/latest/download/install.ps1 | iex
# macOS / Linux
curl -fsSL https://github.com/KSTRLAI/KSTRL/releases/latest/download/install.sh | sh
```

Or from the app: **Settings → General → Command Terminal → Install cmdr command**. It runs on Command's
own runtime, so Node.js isn't needed. Then open a new terminal:

```
cmdr                 # start a session in this folder
cmdr -p "question"   # answer once and exit (read-only unless --yes)
cmdr --yes           # don't ask before edits and commands
cmdr login | logout
```

In a session: `/model`, `/clear`, `/login`, `/logout`, `/yes`, `/exit`. Ctrl+C stops a reply; press it twice to quit.

Your key is kept in `~/.kestrel/config.json`. `KESTREL_URL` points it at another server (e.g. your own Command Server),
and `KESTREL_API_KEY` supplies a key without logging in.

Tests: `python3 cli/test/test_commands.py` runs every command in a real terminal against a fake server.
