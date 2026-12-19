"""launch — command line for the Kestrel Server runner.

  launch pull <hf-repo>              download a model from Hugging Face (GGUF repos: owner/name:Q4_K_M)
  launch import <file.gguf>          import a GGUF file
  launch list                        downloaded models
  launch rm <model>                  delete a downloaded model
  launch run <model> "prompt"        quick test in the terminal
  launch serve [model] [--port 8000] [--host 127.0.0.1] [--ctx 8192] [--no-auth]
  launch keys create [--plan free|max] [--name N] [--email E]
  launch keys list
  launch keys plan <key|prefix|install_id> free|max
  launch keys revoke <key|prefix|install_id>
  launch keys ban <key|prefix|install_id>
  launch users list                  accounts made from Kestrel Code's sign-up screen
  launch users plan <email> free|max
  launch users ban <email>
  (add --json to list commands for machine-readable output)
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time

from . import __version__


def cmd_pull(a):
    from .hub import pull
    print(f"Downloading {a.repo} from Hugging Face…")
    path = pull(a.repo, token=a.token or os.environ.get("HF_TOKEN"))
    print(f"Done: {path}")


def cmd_import(a):
    from pathlib import Path
    from .hub import import_gguf
    print(f"Importing {a.file}…", flush=True)
    print(f"Done: {import_gguf(Path(a.file), a.name)}", flush=True)


def cmd_list(a):
    from .hub import installed
    ms = installed()
    if a.json:
        print(json.dumps([{**m, "path": str(m["path"])} for m in ms]))
        return
    if not ms:
        print("No models yet. Try: launch pull Qwen/Qwen2.5-Coder-1.5B-Instruct")
    for m in ms:
        print(f"{m['id']:60} {m['arch']:8} {m['gb']:>7} GB")


def cmd_rm(a):
    from .hub import remove
    remove(a.model)
    print("Removed.")


def load_engine(a):
    from .engine import Engine
    from .hub import resolve
    path = resolve(a.model)
    t = time.time()
    print(f"Loading {a.model} with the Kestrel engine…", flush=True)
    eng = Engine(path, device=a.device, max_ctx=a.ctx, name=a.model)
    m = eng.model
    print(f"Ready in {time.time() - t:.1f}s on {m.device} ({str(m.dtype).replace('torch.', '')}), {m.cfg.layers} layers, context {m.max_ctx}.", flush=True)
    return eng


def cmd_run(a):
    from .chat import ChatFormat
    from .engine import SampleParams
    eng = load_engine(a)
    ids = eng.encode(ChatFormat(eng.tok_config).render([{"role": "user", "content": a.prompt}]))
    t = time.time()
    n = 0
    for ev in eng.generate(ids, SampleParams(max_tokens=a.max_tokens, temperature=a.temperature)):
        if "text" in ev:
            print(ev["text"], end="", flush=True)
        else:
            n = ev["completion_tokens"]
    print(f"\n\n[{n} tokens, {n / max(1e-6, time.time() - t):.1f} tok/s]")


def cmd_serve(a):
    import os
    import uvicorn
    from .manager import Manager
    from .server import create_app
    from .store import Store
    mgr = Manager(ctx=a.ctx, device=a.device)
    if a.model:
        mgr.get(a.model)
    app = create_app(mgr, Store(), auth=not a.no_auth, admin_token=os.environ.get("LAUNCH_ADMIN_TOKEN"))
    if not a.no_auth:
        print("Kestrel Code connects without a key (identified by its install); other apps need an API key (Authorization: Bearer …).")
    if a.host in ("0.0.0.0", "::"):  # reachable on the network: let Kestrel Code find it by itself
        from . import __version__, beacon
        beacon.start(a.port, __version__)
        print("Announcing on the local network so Kestrel Code finds this server.")
    if not a.model:
        print("Models load on the first request (or from the Kestrel Server window).")
    print(f"Kestrel Server API on http://{a.host}:{a.port}/v1", flush=True)
    uvicorn.run(app, host=a.host, port=a.port, log_level="warning")


def cmd_keys(a):
    from .store import Store
    s = Store()
    if a.action == "create":
        key = s.create(plan=a.plan, name=a.name or "", email=a.email or "")
        print(key)
        print("Save it now — Kestrel Server only stores a hash of manually created keys.", file=sys.stderr)
        return
    if a.action == "list":
        if a.json:
            print(json.dumps([{"prefix": r["prefix"], "plan": r["slot"] or r["plan"],
                               "state": "banned" if r["banned"] else "revoked" if r["revoked"] else "standby" if r["slot"] and r["slot"] != r["u_plan"] else "active",
                               "used": round(r["used"], 1), "name": r["name"] or "", "email": r["email"] or "", "install": bool(r["install_id"]),
                               "account": bool(r["user_id"]), "slot": r["slot"] if "slot" in r.keys() else None, "created": r["created_at"]} for r in s.all()]))
            return
        for r in s.all():
            state = "banned" if r["banned"] else "revoked" if r["revoked"] else "standby" if r["slot"] and r["slot"] != r["u_plan"] else "active"
            who = r["name"] or r["email"] or (f"install {r['install_id'][:8]}" if r["install_id"] else "")
            print(f"{r['prefix']}…  {r['plan']:4}  {state:7}  {r['used']:>8.1f} credits today  {who}")
        return
    row = s.find(a.ref)
    if not row:
        sys.exit(f"No key matches {a.ref}")
    if a.action == "plan":
        s.set(row["hash"], plan=a.value)
    elif a.action == "revoke":  # revoking deletes the key
        s.delete(row["hash"])
    elif a.action == "ban":
        s.set(row["hash"], banned=1)
    print("Done.")


def cmd_users(a):
    from .store import Store
    s = Store()
    if a.action == "list":
        rows = [{"email": u["email"], "name": u["name"], "plan": u["plan"], "banned": bool(u["banned"]), "used": round(u["used"], 1), "created": u["created_at"]} for u in s.users()]
        if a.json:
            print(json.dumps(rows))
            return
        if not rows:
            print("No accounts yet.")
        for u in rows:
            print(f"{u['email']:40} {u['plan']:4} {'banned' if u['banned'] else 'active':7} {u['used']:>8.1f} credits today  {u['name']}")
        return
    u = s.user(a.email)
    if not u:
        sys.exit(f"No account with email {a.email}")
    if a.action == "plan":
        s.set_user(u["id"], plan=a.value)
    elif a.action == "ban":
        s.set_user(u["id"], banned=1)
    print("Done.")


def main(argv=None):
    p = argparse.ArgumentParser(prog="launch", description="Kestrel Server: local AI runner with the Kestrel engine.")
    p.add_argument("--version", action="version", version=f"launch {__version__}")
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("pull", help="download a model from Hugging Face"); s.add_argument("repo"); s.add_argument("--token"); s.set_defaults(fn=cmd_pull)
    s = sub.add_parser("import", help="import a .gguf file"); s.add_argument("file"); s.add_argument("--name"); s.set_defaults(fn=cmd_import)
    s = sub.add_parser("list", help="downloaded models"); s.add_argument("--json", action="store_true"); s.set_defaults(fn=cmd_list)
    s = sub.add_parser("rm", help="delete a model"); s.add_argument("model"); s.set_defaults(fn=cmd_rm)
    for name, fn in (("run", cmd_run), ("serve", cmd_serve)):
        s = sub.add_parser(name)
        s.add_argument("model", nargs="?" if name == "serve" else None)
        if name == "run":
            s.add_argument("prompt")
            s.add_argument("--max-tokens", type=int, default=512)
            s.add_argument("--temperature", type=float, default=0.7)
        else:
            s.add_argument("--host", default="127.0.0.1")
            s.add_argument("--port", type=int, default=8000)
            s.add_argument("--no-auth", action="store_true", help="no API keys (only for use on this PC)")
        s.add_argument("--ctx", type=int, default=16384, help="context length in tokens")
        s.add_argument("--device", help="cuda, mps or cpu (default: best available)")
        s.set_defaults(fn=fn)
    s = sub.add_parser("keys", help="manage API keys")
    ks = s.add_subparsers(dest="action", required=True)
    c = ks.add_parser("create"); c.add_argument("--plan", default="free", choices=["free", "max"]); c.add_argument("--name"); c.add_argument("--email")
    ks.add_parser("list").add_argument("--json", action="store_true")
    c = ks.add_parser("plan"); c.add_argument("ref"); c.add_argument("value", choices=["free", "max"])
    c = ks.add_parser("revoke"); c.add_argument("ref")
    c = ks.add_parser("ban"); c.add_argument("ref")
    s.set_defaults(fn=cmd_keys)
    s = sub.add_parser("users", help="manage accounts")
    us = s.add_subparsers(dest="action", required=True)
    us.add_parser("list").add_argument("--json", action="store_true")
    c = us.add_parser("plan"); c.add_argument("email"); c.add_argument("value", choices=["free", "max"])
    c = us.add_parser("ban"); c.add_argument("email")
    s.set_defaults(fn=cmd_users)
    a = p.parse_args(argv)
    try:
        a.fn(a)
    except (FileNotFoundError, ValueError, RuntimeError) as e:  # noqa: PERF203
        sys.exit(f"Error: {e}")


if __name__ == "__main__":
    main()
