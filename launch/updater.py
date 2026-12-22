"""Kestrel Server updates from GitHub Releases (tags launch-v<version> on KSTRLAI/KSTRL; the tag kept its old name)."""
from __future__ import annotations

import json
import os
import subprocess
import sys
import urllib.request
from pathlib import Path

API = "https://api.github.com/repos/KSTRLAI/KSTRL/releases?per_page=40"
PAGE = "https://github.com/KSTRLAI/KSTRL/releases"
UA = {"User-Agent": "Kestrel-Server-updater", "Accept": "application/vnd.github+json"}


def parse(v: str) -> tuple:
    return tuple(int(x) if x.isdigit() else 0 for x in v.replace("-", ".").split("."))


def newer(a: str, b: str) -> bool:
    return parse(a) > parse(b)


# Every Kestrel Server build writes {version, exe, setup, page} here. It's a plain download (no GitHub API, so no hourly
# limit of 60 requests per network); the API below is only the fallback.
FEED = "https://github.com/KSTRLAI/KSTRL/releases/download/kestrel-server-latest/latest.json"
OURS = "https://github.com/KSTRLAI/KSTRL/releases/download/"


def latest() -> dict | None:
    """The newest Kestrel Server release: {version, url, setup, page} (url = the exe download), or None."""
    try:
        req = urllib.request.Request(FEED, headers={"User-Agent": UA["User-Agent"]})
        with urllib.request.urlopen(req, timeout=15) as r:
            j = json.load(r)
        v = str(j.get("version", ""))
        exe, setup = str(j.get("exe", "")), str(j.get("setup", ""))
        if v and parse(v) > (0,) and exe.startswith(OURS) and (not setup or setup.startswith(OURS)):
            return {"version": v, "url": exe, "setup": setup or None, "page": str(j.get("page") or PAGE), "size": int(j.get("size") or 0)}
    except Exception:  # noqa: BLE001 — no feed yet, or unreachable: ask the API instead
        pass
    return latest_api()


def latest_api() -> dict | None:
    """The newest release found through the GitHub API (limited to 60 requests an hour per network).
    Releases from 0.12 and 0.10 name their files Kestrel-Server*.exe, 0.11 Command-Server*.exe, older ones Launch*.exe."""
    req = urllib.request.Request(API, headers=UA)
    with urllib.request.urlopen(req, timeout=20) as r:
        rels = json.load(r)
    best = None
    for rel in rels:
        tag = rel.get("tag_name", "")
        if not tag.startswith("launch-v") or rel.get("draft"):
            continue
        assets = {a.get("name"): a for a in rel.get("assets", [])}
        exe = assets.get("Kestrel-Server.exe") or assets.get("Command-Server.exe") or assets.get("Launch.exe")
        if not exe:
            continue
        v = tag[len("launch-v"):]
        setup = assets.get("Kestrel-Server-Setup.exe") or assets.get("Command-Server-Setup.exe") or assets.get("Launch-Setup.exe")
        if best is None or newer(v, best["version"]):
            best = {"version": v, "url": exe["browser_download_url"], "page": rel.get("html_url", PAGE), "size": exe.get("size", 0),
                    "setup": setup["browser_download_url"] if setup else None}
    return best


def installed() -> bool:
    """Running from the installer's copy (it leaves an uninstaller next to the exe)."""
    return can_self_update() and any(Path(sys.executable).parent.glob("unins*.exe"))


# The hand-off: a tiny script that waits until this Kestrel Server has fully exited (its window, its server, and the
# exe's own launcher process), then installs the update and opens the new version. Starting the installer while the
# old exe was still running left the file locked, and a silent install with message boxes suppressed then gave up
# without a word: Kestrel Server closed and nothing came back. If the update can't be installed, the script reopens
# the version that was running and leaves a note, so Kestrel Server says what happened.
HANDOFF = r"""@echo off
setlocal
set "P1=%~1"
set "P2=%~2"
set "SRC=%~3"
set "EXE=%~4"
set "MODE=%~5"
set "LOG=%~6"
set /a N=0
:wait
set /a N+=1
if %N% gtr 90 goto go
tasklist /FI "PID eq %P1%" /NH 2>nul | find " %P1% " >nul && goto later
tasklist /FI "PID eq %P2%" /NH 2>nul | find " %P2% " >nul && goto later
goto go
:later
ping -n 2 127.0.0.1 >nul
goto wait
:go
ping -n 2 127.0.0.1 >nul
if /i "%MODE%"=="setup" goto setup
set /a N=0
:swap
move /y "%SRC%" "%EXE%" >nul 2>&1 && goto open
set /a N+=1
if %N% gtr 30 goto failed
ping -n 2 127.0.0.1 >nul
goto swap
:open
start "" "%EXE%"
exit /b 0
:setup
"%SRC%" /SILENT /SUPPRESSMSGBOXES /NORESTART /CLOSEAPPLICATIONS "/LOG=%LOG%"
if errorlevel 1 goto failed
exit /b 0
:failed
echo failed>"%LOG%.failed"
if exist "%EXE%" start "" "%EXE%"
exit /b 1
"""


def clean_env() -> dict:
    """This app's environment without PyInstaller's run-time state, so the new exe starts as a fresh app instead of
    trying to reuse this one's unpacked files (which are deleted as this copy exits)."""
    env = {k: v for k, v in os.environ.items() if not k.startswith("_PYI_") and k not in ("_MEIPASS2", "_MEIPASS")}
    env["PYINSTALLER_RESET_ENVIRONMENT"] = "1"
    return env


def handoff(mode: str, src: Path, work: Path, log: Path):
    """Run the update after this process exits. mode "setup": src is the new installer (it reopens Kestrel Server);
    mode "exe": src is the new exe, moved over this one and started."""
    script = work / "kestrel-server-update.cmd"
    with open(script, "w", encoding="ascii", newline="\r\n") as f:  # a batch file wants Windows line endings
        f.write(HANDOFF)
    for p in (log, log.with_name(log.name + ".failed")):
        p.unlink(missing_ok=True)
    exe = Path(sys.executable)
    # cmd /s /c "<line>": the outer quotes are stripped as a pair, so the quoted paths inside survive.
    line = f'cmd.exe /d /s /c ""{script}" {os.getpid()} {os.getppid()} "{src}" "{exe}" {mode} "{log}""'
    flags = 0x08000000 | 0x00000200  # CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP
    try:  # also outside any job this app is in, so closing it can't end the update
        subprocess.Popen(line, close_fds=True, env=clean_env(), creationflags=flags | 0x01000000)
    except OSError:
        subprocess.Popen(line, close_fds=True, env=clean_env(), creationflags=flags)


def run_setup(setup: Path, work: Path | None = None):
    """Update an installed copy: once this copy has exited, the new installer runs silently and reopens it."""
    work = work or setup.parent
    handoff("setup", setup, work, work / "update-setup.log")


def can_self_update() -> bool:
    return os.name == "nt" and bool(getattr(sys, "frozen", False))


def download(url: str, dest: Path, progress=None):
    req = urllib.request.Request(url, headers={"User-Agent": UA["User-Agent"]})
    tmp = dest.with_suffix(".part")
    with urllib.request.urlopen(req, timeout=60) as r, open(tmp, "wb") as f:
        total = int(r.headers.get("Content-Length") or 0)
        done = 0
        while True:
            b = r.read(1 << 18)
            if not b:
                break
            f.write(b)
            done += len(b)
            if progress and total:
                progress(done * 100 // total)
    if total and done != total:
        tmp.unlink(missing_ok=True)
        raise RuntimeError("The download was incomplete. Try again.")
    tmp.replace(dest)


def apply(new_exe: Path, work: Path | None = None):
    """Update the standalone exe: once this copy has exited, the new exe replaces it and starts."""
    work = work or new_exe.parent
    handoff("exe", new_exe, work, work / "update-exe.log")


def last_failed(work: Path) -> str | None:
    """A note from the hand-off if the last update couldn't be installed (read once)."""
    for log in (work / "update-setup.log", work / "update-exe.log"):
        flag = log.with_name(log.name + ".failed")
        if flag.exists():
            flag.unlink(missing_ok=True)
            return str(log) if log.exists() else ""
    return None


def cleanup():
    """Remove the previous version left behind by an update."""
    if not can_self_update():
        return
    exe = Path(sys.executable)
    for p in exe.parent.glob(exe.stem + ".old*.exe"):
        try:
            p.unlink()
        except OSError:
            pass
    try:
        (exe.with_name(exe.stem + ".new.exe")).unlink(missing_ok=True)
    except OSError:
        pass
