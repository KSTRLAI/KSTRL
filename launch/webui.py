"""Kestrel Server's window: a Kestrel-style web UI served from 127.0.0.1 and shown in an app window (Microsoft Edge app mode).

Kestrel-Server.exe starts a private control server on a random local port (only this PC, and every request must carry
a per-run token), opens webui/index.html in a chromeless Edge window, and closes when that window closes.
Everything the old Tk window did goes through /api/*: setup, models, server, chat, keys, accounts and updates.
"""
from __future__ import annotations

import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(getattr(sys, "_MEIPASS", Path(__file__).parent))
B = None  # the bootstrap module
TOKEN = secrets.token_urlsafe(24)
ADMIN = secrets.token_urlsafe(24)  # lets this window load/unload models on the server it started
MODELS_DIR = Path.home() / ".launch" / "models"
MAP_FILE = Path.home() / ".launch" / "map.json"
COLOSSUS = [("colossus-4.1", "Colossus 4.1", "8×"), ("colossus-4", "Colossus 4", "6×"), ("colossus-3", "Colossus 3", "4×"), ("colossus-2.2", "Colossus 2.2", "1.6×")]
ARCHS = {"llama", "mistral", "qwen2", "qwen3", "qwen3_5", "qwen2_moe", "qwen3_moe", "mixtral", "gemma", "gemma2", "gemma3_text", "phi3",
         "granite", "olmo2", "olmo3", "starcoder2", "smollm3", "seed_oss", "arcee"}
PORT = 0
LOCK = threading.Lock()

S = {
    "setup": {"ready": False, "error": None, "log": [], "progress": "", "hw": "", "torch": ""},
    "server": {"running": False, "starting": False, "url": None, "model": None, "log": [], "error": None, "public": False},
    "download": {"busy": False, "repo": None, "line": "", "error": None, "done": None},
    "update": {"available": None, "busy": False, "status": "", "error": None, "checked": False},
    "tunnel": {"on": False, "starting": False, "url": None, "error": None, "status": ""},
    "share": {"busy": False, "url": None, "at": None, "error": None},
}
TUNNEL = None
TUNNEL_STOPPING = False
CLOUDFLARED = {"win": "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe",
               "linux": "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64"}
SERVER_PROC = None
STOPPING = False
BROWSER = None
LAST_BEAT = 0.0
BYE_AT = 0.0
ALIVE = 0            # open /api/alive streams: one per open Kestrel Server window
EVER_ALIVE = False
LAST_DISCONNECT = 0.0


def push(lst: list, line: str, progress=False, cap=400):
    with LOCK:
        if progress and lst and lst[-1].startswith("\r"):
            lst[-1] = "\r" + line
        else:
            lst.append(("\r" if progress else "") + line)
        del lst[:-cap]


def cfg_path() -> Path:
    return B.BASE / "gui.json"


def cfg() -> dict:
    try:
        return json.loads(cfg_path().read_text())
    except (OSError, ValueError):
        return {}


def save_cfg(**kw):
    c = {**cfg(), **kw}
    cfg_path().parent.mkdir(parents=True, exist_ok=True)
    cfg_path().write_text(json.dumps(c))


def bg(fn, *a):
    threading.Thread(target=fn, args=a, daemon=True).start()


# ---------------- setup ----------------
def do_setup(force=False):
    st = S["setup"]
    st.update(ready=False, error=None)
    st["activity"] = time.time()

    def log(msg, progress=False):
        st["activity"] = time.time()
        push(st["log"], msg, progress)
        st["progress"] = msg.strip()[:120] if progress else (st["progress"] if st["progress"] and "%" in st["progress"] and msg.startswith("    ") else msg.strip()[:120])
    B.LOG = log
    try:
        state = B.setup(force=force)
        B.install_app()
    except BaseException as e:  # noqa: BLE001 (setup raises SystemExit on hard failures)
        st["error"] = str(e) or "Setup failed"
        push(st["log"], f"Error: {st['error']}")
        return
    st["hw"] = f"NVIDIA GPU ({state['gpu']})" if state.get("gpu") and state.get("torch") != "cpu" else "CPU"
    st["torch"] = state.get("torch", "")
    st["ready"] = True
    st["progress"] = ""
    if not SERVER_PROC and not S["server"]["starting"]:  # the server runs whenever Kestrel Server is open
        try:
            start_server({k: v for k, v in cfg().items() if k != "model"})
        except Exception as e:  # noqa: BLE001
            S["server"]["error"] = str(e)


def need_ready():
    if not S["setup"]["ready"]:
        raise ApiError("Kestrel Server is still setting up.")


class ApiError(Exception):
    pass


def run_cmd(*args) -> list[str]:
    out: list[str] = []
    B.stream(B.launch_cmd(*args), lambda t, p: out.append(t), env=B.child_env())
    return out


# ---------------- models ----------------
def models():
    need_ready()
    ms = B.launch_json("list", "--json")
    m = read_map()
    eng = S["server"].get("engine") or {}
    for x in ms:
        x["used_by"] = [name for key, name, _ in COLOSSUS if m.get(key) == x["id"]]
        x["status"] = "loaded" if eng.get("loaded") == x["id"] else "loading" if eng.get("loading") == x["id"] else "not loaded"
        x["local"] = x["id"].startswith("local/")
        try:
            x["added"] = (MODELS_DIR / x["id"].replace("/", "--", 1)).stat().st_mtime
        except OSError:
            x["added"] = 0
    return ms


def pull(repo: str, token: str):
    if token:
        save_cfg(hf_token=token)  # remember it, like huggingface-cli login does
    else:
        token = cfg().get("hf_token", "")
    d = S["download"]
    if d["busy"]:
        raise ApiError("A download is already running.")
    if not repo or "/" not in repo:
        raise ApiError("Type a Hugging Face repo id like owner/name.")
    need_ready()
    d.update(busy=True, repo=repo, line="Starting…", error=None, done=None)

    def run():
        last = [""]

        def line(t, prog):
            last[0] = t.strip()
            d["line"] = t.strip()[:160]
        code = B.stream(B.launch_cmd("pull", repo, *(["--token", token] if token else [])), line, env=B.child_env())
        d.update(busy=False, done=repo if code == 0 else None, error=None if code == 0 else (last[0] or "Download failed"))
    bg(run)


# ---------------- server ----------------
def start_server(o: dict):
    global SERVER_PROC, STOPPING
    sv = S["server"]
    if SERVER_PROC or sv["starting"]:
        raise ApiError("The server is already running.")
    need_ready()
    model = str(o.get("model") or "").strip()  # optional: preload this one
    try:
        port, ctx = int(o.get("port") or 8000), int(o.get("ctx") or 16384)
    except ValueError:
        raise ApiError("Port and context must be numbers.") from None
    # On the local network by default, so every Kestrel nearby finds this Kestrel Server by itself (turn off: Allow other devices).
    if not cfg().get("lan_default"):
        save_cfg(public=True, lan_default=True)
        o = {**o, "public": True}
    # And from anywhere: Kestrel Server is the data center Kestrel connects to, at home or away (turn off: Connect from anywhere).
    if not cfg().get("anywhere_default"):
        save_cfg(tunnel_on=True, tunnel_mode=cfg().get("tunnel_mode") or "quick", anywhere_default=True)
    public, auth = o.get("public", True) is not False, o.get("auth", True) is not False
    save_cfg(port=port, ctx=ctx, public=public, auth=auth)
    host = "0.0.0.0" if public else "127.0.0.1"
    for _ in range(40):  # right after an update the previous copy may still be letting go of the port: wait up to 20 s
        if port_free(host, port):
            break
        time.sleep(0.5)
    if not port_free(host, port):
        who = port_owner(port)
        raise ApiError(f"Port {port} is already in use{f' by {who}' if who else ''} — probably an older Kestrel Server or another AI server. "
                       "Close it, or pick another port below and press Save & restart (then use the new address in Kestrel).")
    args = ["serve", *([model] if model else []), "--port", str(port), "--host", host, "--ctx", str(ctx)] + ([] if auth else ["--no-auth"])
    STOPPING = False
    sv.update(starting=True, running=False, url=None, model=None, error=None, public=public, auth=auth, port=port)
    push(sv["log"], f"$ launch {' '.join(args)}")

    def started(p):
        global SERVER_PROC
        SERVER_PROC = p

    def line(t, prog):
        push(sv["log"], t, prog)
        if "Kestrel Server API on" in t:
            sv.update(running=True, starting=False, url=f"http://127.0.0.1:{port}/v1")
            publish_address()
            bg(refresh_engine)
            if cfg().get("tunnel_on"):
                bg(lambda: (time.sleep(0.5), start_tunnel_safe()))
        if t.startswith("Loaded ") or t.startswith("Loading ") or t.startswith("Unloaded ") or t.startswith("Couldn't load "):
            bg(refresh_engine)

    def run():
        global SERVER_PROC
        code = B.stream(B.launch_cmd(*args), line, env={**B.child_env(), "LAUNCH_ADMIN_TOKEN": ADMIN}, started=started)
        SERVER_PROC = None
        err = None if STOPPING or code == 0 else f"The server stopped (exit {code}). See the log below."
        sv.update(running=False, starting=False, url=None, error=err, model=None, engine={})
        publish_address()
        push(sv["log"], "Server stopped." if not err else err)
    bg(run)


def port_free(host: str, port: int) -> bool:
    import socket
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as so:
        if B.WIN:
            so.setsockopt(socket.SOL_SOCKET, getattr(socket, "SO_EXCLUSIVEADDRUSE", 0xFFFB), 1)
        try:
            so.bind((host, port))
            return True
        except OSError:
            return False


def port_owner(port: int) -> str:
    """Name of the program listening on a port (Windows), for a clearer message."""
    if not B.WIN:
        return ""
    try:
        out = subprocess.run(["powershell", "-NoProfile", "-Command",
                              f"(Get-Process -Id (Get-NetTCPConnection -LocalPort {port} -State Listen -ErrorAction Stop | Select-Object -First 1).OwningProcess).ProcessName"],
                             capture_output=True, text=True, timeout=8, creationflags=B.NO_WINDOW)
        name = out.stdout.strip()
        return f"{name}.exe" if name else ""
    except (OSError, subprocess.SubprocessError):
        return ""


# ---------------- access from anywhere (Cloudflare Tunnel) ----------------
def cloudflared() -> Path:
    exe = B.BASE / ("cloudflared.exe" if B.WIN else "cloudflared")
    if os.environ.get("LAUNCH_CLOUDFLARED"):
        return Path(os.environ["LAUNCH_CLOUDFLARED"])
    if exe.exists() and exe.stat().st_size > 1_000_000:
        return exe
    tn = S["tunnel"]
    tn["status"] = "Downloading Cloudflare's tunnel program…"
    req = urllib.request.Request(CLOUDFLARED["win" if B.WIN else "linux"], headers={"User-Agent": "Kestrel-Server"})
    tmp = exe.with_suffix(".part")
    with urllib.request.urlopen(req, timeout=60) as r, open(tmp, "wb") as f:
        total, done = int(r.headers.get("Content-Length") or 0), 0
        while True:
            b = r.read(1 << 18)
            if not b:
                break
            f.write(b)
            done += len(b)
            if total:
                tn["status"] = f"Downloading Cloudflare's tunnel program… {done * 100 // total}%"
    tmp.replace(exe)
    if not B.WIN:
        exe.chmod(0o755)
    return exe


def start_tunnel():
    global TUNNEL, TUNNEL_STOPPING
    tn, sv, c = S["tunnel"], S["server"], cfg()
    if TUNNEL or tn["starting"]:
        return
    if not sv.get("running"):
        raise ApiError("Start the server first.")
    if sv.get("auth") is False:
        raise ApiError("Turn on Require API keys first — otherwise anyone on the internet could use your models.")
    named = c.get("tunnel_mode") == "named"
    if named and not c.get("tunnel_token"):
        raise ApiError("Paste your Cloudflare tunnel token first.")
    tn.update(starting=True, error=None, url=None, status="Starting the tunnel…")
    TUNNEL_STOPPING = False

    def run():
        global TUNNEL
        try:
            exe = cloudflared()
        except Exception as e:  # noqa: BLE001
            tn.update(starting=False, error=f"Couldn't download Cloudflare's tunnel program: {e}", status="")
            return
        args = [str(exe), "tunnel", "--no-autoupdate"] + (["run", "--token", c["tunnel_token"]] if named else ["--url", f"http://127.0.0.1:{sv['port']}"])
        tn["status"] = "Connecting to Cloudflare…"
        rx = re.compile(r"https://[a-z0-9-]+\.trycloudflare\.com")

        def line(t, prog):
            push(sv["log"], "[tunnel] " + t[:300], prog)
            m = rx.search(t)
            if m and not named:
                tn.update(url=m.group(0) + "/v1", starting=False, on=True, status="")
                publish_address()
            if named and ("Registered tunnel connection" in t or "Connection registered" in t):
                host = (c.get("tunnel_host") or "").strip().removeprefix("https://").strip("/")
                tn.update(url=(f"https://{host}/v1" if host else None), starting=False, on=True, status="" if host else "Connected — enter your hostname to show the address.")
                publish_address()

        def started(p):
            global TUNNEL
            TUNNEL = p
        code = B.stream(args, line, env=B.child_env(), started=started)
        TUNNEL = None
        tn.update(on=False, starting=False, url=None, status="",
                  error=None if TUNNEL_STOPPING else f"The tunnel stopped (exit {code}). See the server log; check your internet connection{' and tunnel token' if named else ''}.")
    bg(run)


def publish_address():
    """server.json in Kestrel Server's folder: Kestrel on this PC reads it to connect (and sign up) without asking for an address."""
    sv, tn = S["server"], S["tunnel"]
    try:
        p = B.BASE / "server.json"
        if sv.get("running"):
            p.write_text(json.dumps({"local": sv.get("url"), "public": tn.get("url"), "port": sv.get("port"), "updated": time.time()}))
        elif p.exists():
            p.unlink()
    except OSError:
        pass
    share_address()


# ---------------- one server for everyone ----------------
# Kestrel reads this server's public address from server.json on the "kestrel-server" release of the
# Kestrel repo, so no one needs Kestrel Server on their own PC. Kestrel Server keeps that file up to date whenever its
# public address changes (a quick tunnel gets a new one every start). Needs a GitHub token that can write
# the repo's contents (releases); it stays in Kestrel Server's settings on this PC.
SHARE_TAG = "kestrel-server"
SHARE_LOCK = threading.Lock()


def _gh(method, url, token, data=None, ctype="application/json"):
    body = data if isinstance(data, (bytes, type(None))) else json.dumps(data).encode()
    req = urllib.request.Request(url, data=body, method=method, headers={
        "Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "Kestrel-Server", **({"Content-Type": ctype} if body is not None else {})})
    with urllib.request.urlopen(req, timeout=30) as r:
        raw = r.read()
        return json.loads(raw) if raw else None


def share_address(force=False):
    c, tn, sh = cfg(), S["tunnel"], S["share"]
    url = tn.get("url")
    if not c.get("share_on") or not c.get("gh_token") or not url or not url.startswith("https://"):
        return
    if sh.get("url") == url and not force and not sh.get("error"):
        return

    def run():
        if not SHARE_LOCK.acquire(blocking=False):
            return
        try:
            sh.update(busy=True, error=None)
            repo = (c.get("share_repo") or "KSTRLAI/KSTRL").strip().strip("/")
            api, tok = f"https://api.github.com/repos/{repo}", c["gh_token"]
            try:
                rel = _gh("GET", f"{api}/releases/tags/{SHARE_TAG}", tok)
            except urllib.error.HTTPError as e:
                if e.code != 404:
                    raise
                rel = _gh("POST", f"{api}/releases", tok, {
                    "tag_name": SHARE_TAG, "name": "Kestrel server", "prerelease": True, "make_latest": "false",
                    "body": "The address of the Kestrel server. Kestrel Server updates server.json here by itself; Kestrel reads it to connect. Not an app release."})
            for a in rel.get("assets", []):
                if a.get("name") == "server.json":
                    _gh("DELETE", f"{api}/releases/assets/{a['id']}", tok)
            data = json.dumps({"url": url, "updated": int(time.time()), "launch": B.VERSION}).encode()
            _gh("POST", f"https://uploads.github.com/repos/{repo}/releases/{rel['id']}/assets?name=server.json", tok, data)
            sh.update(url=url, at=time.time(), error=None)
            push(S["server"]["log"], f"[share] Kestrel now connects to {url}")
        except urllib.error.HTTPError as e:
            msg = {401: "GitHub rejected the token. Paste a new one.",
                   403: "The token can't write to the repo. Give it Contents: Read and write.",
                   404: "Repo not found, or the token has no access to it."}.get(e.code, f"GitHub error {e.code}.")
            sh.update(error=msg)
        except OSError as e:
            sh.update(error=f"Couldn't reach GitHub: {e}")
        except Exception as e:  # never let a bad answer from GitHub take the server down
            sh.update(error=f"Sharing failed: {e}")
        finally:
            sh.update(busy=False)
            SHARE_LOCK.release()
    bg(run)


def start_tunnel_safe():
    try:
        start_tunnel()
    except ApiError as e:
        S["tunnel"]["error"] = str(e)


def stop_tunnel():
    global TUNNEL_STOPPING
    if TUNNEL:
        TUNNEL_STOPPING = True
        TUNNEL.terminate()
    S["tunnel"].update(on=False, starting=False, url=None, status="")
    publish_address()


def stop_server(wait=False):
    global STOPPING
    tunnel, proc = TUNNEL, SERVER_PROC
    stop_tunnel()
    if proc:
        STOPPING = True
        proc.terminate()
    if wait:  # until the port and the tunnel are really free (an update starts the new copy right after)
        for p in (proc, tunnel):
            if not p:
                continue
            try:
                p.wait(timeout=10)
            except Exception:  # noqa: BLE001
                try:
                    p.kill()
                    p.wait(timeout=5)
                except Exception:  # noqa: BLE001
                    pass


def admin(path: str, body: dict | None = None, timeout=900):
    sv = S["server"]
    if not sv.get("running"):
        raise ApiError("The server isn't running. Start it on the Server page.")
    req = urllib.request.Request(f"http://127.0.0.1:{sv['port']}/launch/{path}", data=None if body is None else json.dumps(body).encode(),
                                 headers={"x-launch-admin": ADMIN, "content-type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        try:
            msg = json.loads(e.read())["error"]["message"]
        except Exception:  # noqa: BLE001
            msg = str(e)
        raise ApiError(msg) from None


def refresh_engine():
    try:
        st = admin("status", timeout=5)
        S["server"]["engine"] = st
        S["server"]["model"] = st.get("loaded")
    except Exception:  # noqa: BLE001
        pass


def read_map() -> dict:
    try:
        m = {k: v for k, v in json.loads(MAP_FILE.read_text()).items() if isinstance(v, str) and v}
    except (OSError, ValueError):
        return {}
    if not m.get("colossus-4.1") and m.get("colossus-4"):  # as the server does: 4.1 runs 4's model until given its own
        m["colossus-4.1"] = m["colossus-4"]
    return m


def set_map(key: str, model: str):
    if key not in [c[0] for c in COLOSSUS] + ["default"]:
        raise ApiError("Unknown model slot")
    m = read_map()
    if model:
        m[key] = model
    else:
        m.pop(key, None)
    MAP_FILE.parent.mkdir(parents=True, exist_ok=True)
    MAP_FILE.write_text(json.dumps(m, indent=2))


def discover(q: str):
    ep = os.environ.get("HF_ENDPOINT", "https://huggingface.co").rstrip("/")
    params = urllib.parse.urlencode({"search": q, "filter": "text-generation", "sort": "downloads", "direction": "-1", "limit": "40", "full": "false"})
    req = urllib.request.Request(f"{ep}/api/models?{params}", headers={"User-Agent": "Kestrel-Server/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            rows = json.load(r)
    except urllib.error.URLError as e:
        raise ApiError(f"Couldn't reach Hugging Face ({getattr(e, 'reason', e)}).") from None
    out = []
    for m in rows:
        tags = set(m.get("tags") or [])
        mid = m.get("id") or m.get("modelId") or ""
        low = mid.lower()
        lora = bool(tags & {"peft", "lora"}) or "lora" in mid.lower()
        # Only flag what the engine really can't read. bitsandbytes 4/8-bit (Unsloth's -bnb-4bit uploads) works; a repo with
        # safetensors weights works even if it also carries GGUF/ONNX extras. When unsure, allow it — the download checks the real files.
        has_st = bool(tags & {"safetensors", "pytorch"})
        gguf = "gguf" in tags or low.endswith("-gguf")
        only_other = bool(tags & {"mlx", "onnx", "exl2"}) and not has_st and not gguf
        other_quant = bool(tags & {"awq", "gptq", "fp8", "exl2", "compressed-tensors"}) or any(x in low for x in ("-awq", "gptq", "-fp8", "exl2", "-mlx"))
        quant = only_other or other_quant
        arch = next((t for t in tags if t in ARCHS), None)
        if lora and not arch:
            arch = "LoRA adapter"
        if not arch and has_st and not quant:
            arch = None  # unknown architecture tag: let the user try; the engine says clearly if it can't run it
        if gguf and not arch:
            arch = next((t for t in tags if t in ARCHS or t.rstrip("_text") in ARCHS), None)
        out.append({"id": mid, "gguf": gguf, "downloads": m.get("downloads", 0), "likes": m.get("likes", 0), "gated": bool(m.get("gated")),
                    "supported": (not quant or lora), "unknown": arch is None and not quant, "arch": arch, "quant": quant and not lora})
    return out


def import_gguf_bg(src: Path):
    d = S["download"]
    if d["busy"]:
        raise ApiError("A download or import is already running.")
    d.update(busy=True, repo=src.name, line="Starting…", error=None, done=None)

    def run():
        last = [""]

        def line(t, prog):
            last[0] = t.strip()
            d["line"] = t.strip()[:160]
        code = B.stream(B.launch_cmd("import", str(src)), line, env=B.child_env())
        d.update(busy=False, done=f"local/{src.stem}" if code == 0 else None, error=None if code == 0 else (last[0] or "Import failed"))
    bg(run)


def pick_folder() -> str | None:
    """A .gguf file, or any file inside a model folder (config.json / adapter_config.json / .safetensors)."""
    if B.WIN:
        ps = ("Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.OpenFileDialog; "
              "$f.Title = 'Pick a .gguf file, or the config.json inside a model folder'; "
              "$f.Filter = 'Models (*.gguf;config.json;adapter_config.json;*.safetensors)|*.gguf;config.json;adapter_config.json;*.safetensors|All files (*.*)|*.*'; "
              "if ($f.ShowDialog() -eq 'OK') { $f.FileName }")
        out = subprocess.run(["powershell", "-NoProfile", "-STA", "-Command", ps], capture_output=True, text=True, creationflags=B.NO_WINDOW)
        return out.stdout.strip() or None
    out = subprocess.run(["zenity", "--file-selection", "--directory"], capture_output=True, text=True) if shutil.which("zenity") else None
    return (out.stdout.strip() or None) if out else None


def add_folder(path: str | None = None) -> str:
    need_ready()
    src = Path(path) if path else (Path(p) if (p := pick_folder()) else None)
    if not src:
        raise ApiError("cancelled")
    if src.is_dir() and not (src / "config.json").exists() and not (src / "adapter_config.json").exists():
        gg = sorted(src.glob("*.gguf"))
        if gg:
            src = gg[0]
    if src.is_file() and src.suffix.lower() == ".gguf":  # import (convert) it in the background, with progress
        import_gguf_bg(src)
        return "local/" + src.stem + " (importing…)"
    if src.is_file():
        src = src.parent
    adapter = (src / "adapter_config.json").exists() and not (src / "config.json").exists()
    base = None
    if adapter:  # a LoRA fine-tune (e.g. Unsloth model.save_pretrained): needs its base model too
        if not any(src.glob("adapter_model.*")):
            raise ApiError("That adapter folder has no adapter_model.safetensors.")
        try:
            acfg = json.loads((src / "adapter_config.json").read_text())
        except ValueError:
            raise ApiError("adapter_config.json in that folder isn't valid.") from None
        if acfg.get("use_dora"):
            raise ApiError("DoRA adapters aren't supported yet — save the merged model (Unsloth: save_pretrained_merged) and add that.")
        raw = acfg.get("base_model_name_or_path") or ""
        base = raw
        for suf in ("-unsloth-bnb-4bit", "-bnb-4bit", "-bnb-8bit", "-unsloth-4bit", "-4bit", "-8bit"):
            if base.lower().endswith(suf):
                base = base[: -len(suf)]
                break
        if not base or (base.count("/") != 1 and not Path(base).exists()):
            raise ApiError(f"This adapter's base model is '{raw or 'not set'}'. Set base_model_name_or_path in adapter_config.json to the "
                           "Hugging Face id you trained on (e.g. unsloth/Qwen2.5-Coder-7B-Instruct), then add it again.")
    else:
        if not (src / "config.json").exists() or not (any(src.glob("*.safetensors")) or any(src.glob("pytorch_model*.bin"))):
            raise ApiError("That folder needs a config.json and .safetensors (or pytorch_model.bin) weights — a Hugging Face model folder. "
                           "LoRA adapter folders (adapter_config.json) work too.")
        try:
            q = json.loads((src / "config.json").read_text()).get("quantization_config") or {}
        except ValueError:
            q = {}
        if q and q.get("quant_method", "bitsandbytes") != "bitsandbytes":
            raise ApiError(f"That model is quantized with {q.get('quant_method')}, which Kestrel Server can't read. Save it at 16-bit, or as "
                           "bitsandbytes 4-bit (Unsloth's merged_4bit), and add that.")
        if not (src / "tokenizer.json").exists():
            raise ApiError("That folder has no tokenizer.json — save the tokenizer with the model (tokenizer.save_pretrained).")
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    name = "local--" + "".join(ch if ch.isalnum() or ch in "-_." else "-" for ch in src.name)
    dest = MODELS_DIR / name
    if dest.exists():
        raise ApiError(f"local/{src.name} is already added.")
    if B.WIN:  # a junction: no copy, no admin rights needed
        r = subprocess.run(["cmd", "/c", "mklink", "/J", str(dest), str(src)], capture_output=True, text=True, creationflags=B.NO_WINDOW)
        if r.returncode != 0:
            shutil.copytree(src, dest)
    else:
        os.symlink(src, dest)
    if base and base.count("/") == 1 and not (MODELS_DIR / base.replace("/", "--") / "config.json").exists() and not S["download"]["busy"]:
        pull(base, "")  # fetch the base model the adapter was trained on
    return name.replace("--", "/", 1)


# ---------------- chat (proxied to the local server) ----------------
def chat_key(fresh=False):
    if not S["server"].get("auth", True):
        return None
    k = cfg().get("chat_key")
    if k and not fresh:
        return k
    out = run_cmd("keys", "create", "--plan", "max", "--name", "Kestrel Server app")
    k = next((t.strip() for t in out if t.strip().startswith(("sk-kestrel-", "sk-launch-"))), None)
    if k:
        save_cfg(chat_key=k)
    return k


# ---------------- keys / accounts ----------------
def keys():
    need_ready()
    return B.launch_json("keys", "list", "--json")


def users():
    need_ready()
    return B.launch_json("users", "list", "--json")


# ---------------- updates ----------------
def check_update(manual=False):
    import updater
    u = S["update"]
    try:
        updater.cleanup()
        failed = updater.last_failed(B.BASE)
        if failed is not None:  # the hand-off couldn't install the last update and reopened this version
            u["error"] = "The last update couldn't be installed, so Kestrel Server reopened the version you had." + (f" Details: {failed}" if failed else "")
            u["after_fail"] = True
            ui_log("the last update couldn't be installed")
        rel = updater.latest()
    except Exception as e:  # noqa: BLE001
        u.update(error=f"Couldn't check for updates: {e}", checked=True)
        return
    u.update(error=u.get("error") if failed is not None else None, checked=True,
             available=rel if rel and updater.newer(rel["version"], B.VERSION) else None)
    u["self"] = updater.can_self_update()
    if failed is not None and u.get("available"):  # don't retry it automatically over and over; the button still can
        u["failed_version"] = u["available"]["version"]


UPDATE_EVERY = 6 * 60 * 60
IDLE_FOR = 10 * 60  # no chat requests for this long counts as idle


def server_idle() -> bool:
    """True when an update can restart Kestrel Server without cutting anyone off."""
    if S["download"].get("busy") or S["server"].get("starting") or not S["setup"].get("ready"):
        return False
    if not S["server"].get("running"):
        return True
    refresh_engine()
    e = S["server"].get("engine") or {}
    return not e.get("busy") and time.time() - float(e.get("last_request") or 0) > IDLE_FOR


def update_loop():
    """Check now and every 6 hours. With automatic updates on (the default), install as soon as the server is idle."""
    import updater
    last = 0.0
    while True:
        if time.time() - last > UPDATE_EVERY:
            check_update()
            last = time.time()
        u = S["update"]
        if u.get("available") and not u.get("busy") and cfg().get("auto_update", True) is not False and updater.can_self_update() \
                and u.get("failed_version") != u["available"]["version"] and server_idle():
            ui_log(f"Installing Kestrel Server {u['available']['version']} automatically (the server is idle)")
            try:
                apply_update(auto=True)
            except Exception as e:  # noqa: BLE001
                u["error"] = f"The automatic update didn't work: {e}"
        time.sleep(60)


def apply_update(auto=False):
    import updater
    u = S["update"]
    rel = u.get("available")
    if not rel:
        raise ApiError("No update available.")
    if not updater.can_self_update():
        if not auto:
            open_external(rel["page"])
        return
    if u["busy"]:
        return
    u.update(busy=True, status="Downloading…", error=None, after_fail=False)

    def run():
        try:
            # A copy running with no window comes back the same way after the update.
            if HEADLESS:
                (B.BASE / "relaunch-background").write_text("1")
            stop_server(wait=True)
            exe = Path(sys.executable)
            if updater.installed() and rel.get("setup"):  # installed with Kestrel-Server-Setup: run the new installer silently
                setup = B.BASE / "Kestrel-Server-Setup-update.exe"
                updater.download(rel["setup"], setup, lambda pct: u.__setitem__("status", f"Downloading… {pct}%"))
                u["status"] = "Installing the update… Kestrel Server reopens by itself."
                ui_log(f"update {rel['version']}: installer downloaded, handing off and closing")
                updater.run_setup(setup, B.BASE)
            else:  # the standalone Kestrel-Server.exe: swap the file
                new = exe.with_name(exe.stem + ".new.exe")
                updater.download(rel["url"], new, lambda pct: u.__setitem__("status", f"Downloading… {pct}%"))
                u["status"] = "Restarting… Kestrel Server reopens by itself."
                ui_log(f"update {rel['version']}: new exe downloaded, handing off and closing")
                updater.apply(new, B.BASE)
        except Exception as e:  # noqa: BLE001
            u.update(busy=False, error=f"The update didn't work: {e}", status="", failed_version=rel["version"])
            (B.BASE / "relaunch-background").unlink(missing_ok=True)
            # Bring the server back: an update that didn't work must not leave Kestrel with nothing to connect to.
            if not SERVER_PROC and S["setup"].get("ready"):
                try:
                    start_server({k: v for k, v in cfg().items() if k != "model"})
                except Exception as e2:  # noqa: BLE001
                    S["server"]["error"] = str(e2)
            return
        time.sleep(0.8)
        shutdown()
    bg(run)


# ---------------- misc ----------------
def open_external(target: str):
    if target.startswith(("http://", "https://")):
        import webbrowser
        webbrowser.open(target)
        return
    p = Path(target)
    p.mkdir(parents=True, exist_ok=True)
    if B.WIN:
        os.startfile(str(p))  # noqa: S606
    else:
        subprocess.Popen(["xdg-open", str(p)])


def billing_path() -> Path:
    return Path.home() / ".launch" / "billing.json"


def billing_cfg() -> dict:
    try:
        return json.loads(billing_path().read_text())
    except (OSError, ValueError):
        return {}


def save_billing(**kw):
    b = {**billing_cfg(), **kw}
    billing_path().parent.mkdir(parents=True, exist_ok=True)
    billing_path().write_text(json.dumps(b))


def state():
    with LOCK:
        s = json.loads(json.dumps(S, default=str))
    s["setup"]["log"] = s["setup"]["log"][-80:]
    s["server"]["log"] = s["server"]["log"][-200:]
    s["version"] = B.VERSION
    s["setup"]["idle"] = int(time.time() - S["setup"].get("activity", time.time()))
    s["cfg"] = {k: v for k, v in cfg().items() if k not in ("chat_key", "hf_token", "tunnel_token", "gh_token")}
    s["cfg"]["has_gh_token"] = bool(cfg().get("gh_token"))
    b = billing_cfg()
    if not b.get("site_secret"):  # the Kestrel website's secret for setting plans: made once, shown in Settings
        import secrets as _secrets
        save_billing(site_secret="cws_" + _secrets.token_urlsafe(32))
        b = billing_cfg()
    s["billing"] = {"open_access": b.get("open_access", True) is not False, "has_stripe": bool(b.get("stripe_secret")), "site_secret": b.get("site_secret", ""),
                    "pack_credits": int(b.get("pack_credits") or 100000), "pack_cents": int(b.get("pack_cents") or 500), "currency": b.get("currency") or "usd"}
    s["cfg"]["has_tunnel_token"] = bool(cfg().get("tunnel_token"))
    s["cfg"]["has_hf_token"] = bool(cfg().get("hf_token"))
    s["paths"] = {"base": str(B.BASE), "models": str(Path.home() / ".launch" / "models")}
    return s


def ui_log(msg: str):
    try:
        with open(B.BASE / "ui.log", "a", encoding="utf-8") as f:
            f.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')} {msg}\n")
    except OSError:
        pass


def shutdown():
    stop_server(wait=True)
    try:
        if BROWSER and BROWSER.poll() is None:
            BROWSER.terminate()
    except OSError:
        pass
    os._exit(0)


# ---------------- HTTP ----------------
class Handler(BaseHTTPRequestHandler):
    server_version = "Kestrel-Server"

    def log_message(self, *a):
        pass

    def _ok_host(self):
        return self.headers.get("Host", "") in (f"127.0.0.1:{PORT}", f"localhost:{PORT}")

    def _send(self, code, body=b"", ctype="application/json"):
        if isinstance(body, (dict, list)):
            body = json.dumps(body).encode()
        elif isinstance(body, str):
            body = body.encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if not self._ok_host():
            return self._send(403, {"error": "forbidden"})
        path, _, query = self.path.partition("?")
        if path == "/api/alive":  # held open while the window exists (EventSource can't send headers, so the token is in the URL)
            if f"t={TOKEN}" not in query:
                return self._send(403, {"error": "forbidden"})
            return self.alive()
        if path in ("/", "/index.html"):
            if f"t={TOKEN}" not in query:
                return self._send(403, "Open Kestrel Server from Kestrel-Server.exe.", "text/plain")
            html = (ROOT / "webui" / "index.html").read_text(encoding="utf-8").replace("__TOKEN__", TOKEN)
            return self._send(200, html, "text/html; charset=utf-8")
        if path == "/icon.png":
            return self._send(200, (ROOT / "assets" / "icon.png").read_bytes(), "image/png")
        if path == "/mark.png":  # the transparent logo, for logos inside the window
            return self._send(200, (ROOT / "assets" / "mark.png").read_bytes(), "image/png")
        if path.startswith("/api/"):
            return self.api("GET", path if not path.startswith("/api/discover") else "/api/discover", {})
        self._send(404, {"error": "not found"})

    def do_POST(self):
        if not self._ok_host():
            return self._send(403, {"error": "forbidden"})
        n = int(self.headers.get("Content-Length") or 0)
        try:
            body = json.loads(self.rfile.read(n) or b"{}") if n else {}
        except ValueError:
            body = {}
        if self.path == "/api/bye":  # sent by the page as it closes (sendBeacon can't add headers)
            global BYE_AT
            if body.get("t") == TOKEN:
                BYE_AT = time.time()
            return self._send(204)
        self.api("POST", self.path, body)

    def alive(self):
        global ALIVE, EVER_ALIVE, LAST_DISCONNECT
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        with LOCK:
            ALIVE += 1
            EVER_ALIVE = True
        try:
            while True:
                self.wfile.write(b": ping\n\n")  # a closed window makes this fail within a couple of pings
                self.wfile.flush()
                time.sleep(2)
        except OSError:
            pass  # the window closed (or reloaded — it reconnects within seconds)
        finally:
            with LOCK:
                ALIVE -= 1
                LAST_DISCONNECT = time.time()
            self.close_connection = True

    def api(self, method, path, body):
        global LAST_BEAT, BYE_AT
        if self.headers.get("X-Launch-Token") != TOKEN:
            return self._send(403, {"error": "forbidden"})
        try:
            if path == "/api/state":
                LAST_BEAT, BYE_AT = time.time(), 0
                return self._send(200, state())
            if path == "/api/models":
                return self._send(200, models())
            if path == "/api/keys":
                return self._send(200, keys())
            if path == "/api/map" and method == "GET":
                return self._send(200, {"map": read_map(), "slots": [{"id": a, "name": b, "weight": c} for a, b, c in COLOSSUS]})
            if path.startswith("/api/discover"):
                q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query).get("q", [""])[0]
                return self._send(200, discover(q))
            if path == "/api/users":
                return self._send(200, users())
            if method != "POST":
                return self._send(404, {"error": "not found"})
            if path == "/api/pull":
                pull(str(body.get("repo", "")).strip(), str(body.get("token", "")).strip())
            elif path == "/api/models/delete":
                need_ready()
                if S["server"]["model"] == body.get("id") and SERVER_PROC:
                    raise ApiError("Stop the server before deleting the model it's using.")
                run_cmd("rm", str(body.get("id", "")))
            elif path == "/api/server/start":
                start_server(body)
            elif path == "/api/billing":
                kw = {}
                if "open_access" in body:
                    kw["open_access"] = bool(body["open_access"])
                if body.get("stripe_secret") is not None:
                    sk = str(body["stripe_secret"]).strip()
                    if sk and not sk.startswith(("sk_live_", "sk_test_", "rk_live_", "rk_test_")):
                        raise ApiError("That doesn't look like a Stripe secret key (sk_live_… or sk_test_…).")
                    kw["stripe_secret"] = sk
                if body.get("new_site_secret"):
                    import secrets as _secrets
                    kw["site_secret"] = "cws_" + _secrets.token_urlsafe(32)
                if body.get("pack_credits"):
                    kw["pack_credits"] = max(1000, min(100_000_000, int(body["pack_credits"])))
                if body.get("pack_cents"):
                    kw["pack_cents"] = max(50, min(1_000_000, int(body["pack_cents"])))
                save_billing(**kw)
            elif path == "/api/tunnel":
                kw = {k: body[k] for k in ("tunnel_mode", "tunnel_host") if k in body}
                if body.get("tunnel_token"):
                    kw["tunnel_token"] = str(body["tunnel_token"]).strip()
                if "on" in body:
                    kw["tunnel_on"] = bool(body["on"])
                save_cfg(**kw)
                if body.get("on") is False or body.get("restart"):
                    stop_tunnel()
                if body.get("on") or body.get("restart"):
                    if body.get("restart"):
                        time.sleep(0.5)
                    start_tunnel()
            elif path == "/api/share":
                kw = {}
                if "on" in body:
                    kw["share_on"] = bool(body["on"])
                if body.get("gh_token"):
                    kw["gh_token"] = str(body["gh_token"]).strip()
                if body.get("share_repo"):
                    kw["share_repo"] = str(body["share_repo"]).strip()
                save_cfg(**kw)
                if not cfg().get("share_on"):
                    S["share"].update(error=None)
                share_address(force=True)
            elif path == "/api/server/stop":
                stop_server()
            elif path == "/api/server/restart":
                stop_server()
                for _ in range(50):
                    if not SERVER_PROC and not S["server"]["starting"]:
                        break
                    time.sleep(0.2)
                start_server({**{k: v for k, v in cfg().items() if k != "model"}, **{k: v for k, v in body.items() if k != "model"}})
            elif path == "/api/model/load":
                try:
                    return self._send(200, admin("load", {"model": str(body.get("id", ""))}))
                finally:
                    refresh_engine()
            elif path == "/api/model/unload":
                try:
                    return self._send(200, admin("unload", {}))
                finally:
                    refresh_engine()
            elif path == "/api/map":
                set_map(str(body.get("key", "")), str(body.get("model", "")))
            elif path == "/api/addfolder":
                return self._send(200, {"id": add_folder(body.get("path"))})
            elif path == "/api/keys/create":
                need_ready()
                name, plan = str(body.get("name", "")).strip(), "max" if body.get("plan") == "max" else "free"
                out = run_cmd("keys", "create", "--plan", plan, *(["--name", name] if name else []))
                key = next((t.strip() for t in out if t.strip().startswith(("sk-kestrel-", "sk-launch-"))), None)
                if not key:
                    raise ApiError(" ".join(out) or "Couldn't create a key")
                return self._send(200, {"key": key})
            elif path == "/api/keys/action":
                need_ready()
                action = body.get("action")
                if action not in ("plan", "revoke"):
                    raise ApiError("Unknown action")
                run_cmd("keys", action, str(body.get("ref", "")), *([body["value"]] if action == "plan" and body.get("value") in ("free", "max") else []))
            elif path == "/api/users/action":
                need_ready()
                action = body.get("action")
                if action not in ("plan", "ban"):
                    raise ApiError("Unknown action")
                run_cmd("users", action, str(body.get("email", "")), *([body["value"]] if action == "plan" and body.get("value") in ("free", "max") else []))
            elif path == "/api/chat":
                return self.chat(body)
            elif path == "/api/update/check":
                check_update(True)
            elif path == "/api/update/apply":
                apply_update()
            elif path == "/api/update/auto":
                save_cfg(auto_update=bool(body.get("on")))
            elif path == "/api/reinstall":
                if SERVER_PROC:
                    raise ApiError("Stop the server first.")
                bg(do_setup, True)
            elif path == "/api/open":
                what = body.get("what")
                open_external({"base": str(B.BASE), "models": str(Path.home() / ".launch" / "models")}.get(what)
                              or (what if str(what).startswith("https://") else str(B.BASE)))
            elif path == "/api/copy":
                pass
            else:
                return self._send(404, {"error": "not found"})
            return self._send(200, {"ok": True})
        except ApiError as e:
            return self._send(400, {"error": str(e)})
        except Exception as e:  # noqa: BLE001
            return self._send(500, {"error": str(e)})

    def chat(self, body, retry=True):
        url = S["server"]["url"]
        if not url:
            raise ApiError("Start the server first (Server page).")
        key = chat_key()
        payload = json.dumps({"model": body.get("model") or S["server"].get("model") or "", "messages": body.get("messages", []), "stream": True,
                              "stream_options": {"include_usage": True}, "max_tokens": int(body.get("max_tokens") or 2048)}).encode()
        req = urllib.request.Request(url + "/chat/completions", data=payload,
                                     headers={"content-type": "application/json", **({"authorization": f"Bearer {key}"} if key else {})})
        try:
            up = urllib.request.urlopen(req, timeout=600)
        except urllib.error.HTTPError as e:
            if e.code == 401 and retry:
                chat_key(fresh=True)
                return self.chat(body, retry=False)
            try:
                msg = json.loads(e.read())["error"]["message"]
            except Exception:  # noqa: BLE001
                msg = str(e)
            raise ApiError(msg) from None
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            for raw in up:
                self.wfile.write(raw)
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass  # the user pressed Stop: closing the upstream cancels generation
        finally:
            up.close()
        self.close_connection = True


# ---------------- window ----------------
def find_browser() -> str | None:
    cands = []
    if B.WIN:
        for env in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"):
            base = os.environ.get(env)
            if base:
                cands += [Path(base) / "Microsoft/Edge/Application/msedge.exe", Path(base) / "Google/Chrome/Application/chrome.exe"]
    else:
        cands += [Path(p) for p in (shutil.which("microsoft-edge") or "", shutil.which("google-chrome") or "",
                                    shutil.which("chromium") or "", "/opt/pw-browsers/chromium") if p]
    for c in cands:
        if c.is_file():
            return str(c)
    return None


# Kestrel-Server.exe --background (or LAUNCH_NO_WINDOW=1): no window; Kestrel Server keeps running until it's stopped.
HEADLESS = bool(os.environ.get("LAUNCH_NO_WINDOW")) or any(a in ("--background", "--no-window", "--headless") for a in sys.argv[1:])


def open_window(url: str):
    global BROWSER
    exe = find_browser()
    if HEADLESS:
        print(url, flush=True)
        return
    if not exe:
        import webbrowser
        webbrowser.open(url)
        return
    prof = B.BASE / "ui-profile"
    prof.mkdir(parents=True, exist_ok=True)
    BROWSER = subprocess.Popen([exe, f"--app={url}", f"--user-data-dir={prof}", "--no-first-run", "--no-default-browser-check",
                                "--window-size=1240,800", "--disable-features=Translate,msEdgeSidebarV2,CalculateNativeWinOcclusion",
                                "--disable-extensions", "--disable-background-timer-throttling", "--disable-renderer-backgrounding",
                                "--disable-backgrounding-occluded-windows"],
                               creationflags=B.NO_WINDOW)


def main(bootstrap_module):
    global B, PORT
    B = bootstrap_module
    srv = ThreadingHTTPServer(("127.0.0.1", int(os.environ.get("LAUNCH_UI_PORT", 0))), Handler)
    srv.daemon_threads = True
    PORT = srv.server_address[1]
    bg(srv.serve_forever)
    bg(do_setup)
    bg(update_loop)

    def watch_engine():
        while True:
            time.sleep(3)
            if S["server"].get("running"):
                refresh_engine()
    bg(watch_engine)
    url = f"http://127.0.0.1:{PORT}/?t={TOKEN}"
    ui_log(f"Kestrel Server {B.VERSION} started on port {PORT}")
    open_window(url)
    started = time.time()
    # Stay alive while the Kestrel Server window is open. The window holds an /api/alive stream, but Edge puts idle windows to
    # sleep (efficiency mode / sleeping tabs, often after 5 minutes), which can drop that stream while the window is still
    # there — so a dropped stream alone never closes Kestrel Server. Kestrel Server closes when the window says goodbye (pagehide) and
    # doesn't come back, or when the window's browser process has ended.
    reason = ""
    tracked = BROWSER is not None
    while True:
        time.sleep(1)
        now = time.time()
        if ALIVE > 0:
            continue
        browser_open = BROWSER is not None and BROWSER.poll() is None
        if tracked and BROWSER is not None and BROWSER.poll() is not None and now - started < 15:
            tracked = False  # Edge handed the window to another Edge process: we can't watch it, so rely on goodbye/timeouts
        if EVER_ALIVE and BYE_AT and BYE_AT >= LAST_DISCONNECT - 5 and now - LAST_DISCONNECT > 4:
            reason = "window closed"
            break
        if tracked and not browser_open and now - LAST_DISCONNECT > 10:
            reason = "window closed (browser ended)"
            break
        quiet = now - max(LAST_DISCONNECT, LAST_BEAT, started)
        if not tracked and quiet > 6 * 3600 and not S["server"].get("running"):
            reason = "no window for 6 hours"
            break
        # No window ever connected (started remotely, with --background, or no display): keep serving as long as
        # there's something to serve; only a plain start with nothing running gives up after 5 minutes.
        busy = S["server"].get("running") or S["server"].get("starting") or S["tunnel"].get("on") or cfg().get("tunnel_on") or cfg().get("share_on")
        if not EVER_ALIVE and not browser_open and not HEADLESS and not busy and now - started > 300:
            reason = "the window never connected"
            break
    ui_log(f"closing: {reason}")
    shutdown()
