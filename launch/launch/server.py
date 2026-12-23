"""Kestrel Server API server: OpenAI-compatible chat completions + Kestrel account endpoints."""
from __future__ import annotations

import asyncio
import hmac
import json
import re
import threading
import time
import uuid
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, Response, StreamingResponse

from .chat import ChatFormat, ThinkSplit, ToolStream, prompt_opens_thinking
from .engine import SampleParams
from .manager import COLOSSUS, Manager, read_map
from .store import HOME, MODEL_WEIGHT, Store, credits, current_model, next_reset_ms

def public_address() -> dict:
    """This Kestrel Server's internet address (its Cloudflare tunnel), from the server.json the Kestrel Server app keeps.
    Kestrel remembers it, so a laptop that met this Kestrel Server at home still finds it from anywhere."""
    import os
    base = Path(os.environ.get("LOCALAPPDATA", Path.home() / ".local" / "share")) / "Launch"
    try:
        j = json.loads((base / "server.json").read_text())
        u = j.get("public")
        return {"public": u, "name": __import__("socket").gethostname()} if isinstance(u, str) and u.startswith("https://") else {"name": __import__("socket").gethostname()}
    except (OSError, ValueError):
        return {"name": __import__("socket").gethostname()}


UUID_RE = __import__("re").compile(r"^[0-9a-fA-F-]{32,36}$")
BILLING = HOME / "billing.json"  # written by the Kestrel Server window: open access, Stripe key, usage packs


def billing() -> dict:
    try:
        b = json.loads(BILLING.read_text())
    except (OSError, ValueError):
        b = {}
    return {"open_access": b.get("open_access", True), "stripe_secret": (b.get("stripe_secret") or "").strip(),
            "pack_credits": float(b.get("pack_credits") or 100000), "pack_cents": int(b.get("pack_cents") or 500),
            "currency": (b.get("currency") or "usd").lower(), "site_secret": (b.get("site_secret") or "").strip()}


def stripe(method: str, path: str, secret: str, form: dict | None = None) -> dict:
    import urllib.parse
    import urllib.request
    data = urllib.parse.urlencode(form).encode() if form else None
    req = urllib.request.Request("https://api.stripe.com/v1/" + path, data=data, method=method,
                                 headers={"Authorization": f"Bearer {secret}", "Content-Type": "application/x-www-form-urlencoded"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:  # type: ignore[attr-defined]
        try:
            msg = json.loads(e.read()).get("error", {}).get("message")
        except Exception:  # noqa: BLE001
            msg = None
        raise RuntimeError(msg or f"Stripe error {e.code}") from None


def request_route(api_key: bool, headers, body: dict) -> dict:
    """Which model a chat request asks for and how it's billed.

    Kestrel names the Colossus model and the mode in X-KSTRL-Model / X-KSTRL-Mode. API keys are for other apps:
    they're billed by the Colossus model named in the body at the full rate, and those headers are ignored, so a
    client can't name a cheaper model or mode in a header than the one it runs."""
    asked = current_model(body.get("model")) if isinstance(body.get("model"), str) else None
    hdr_model = None if api_key else current_model(headers.get("x-kstrl-model"))
    colossus = hdr_model if hdr_model in MODEL_WEIGHT else asked if asked in MODEL_WEIGHT else None
    return {"asked": asked, "hdr_model": hdr_model, "colossus": colossus, "mode": None if api_key else headers.get("x-kstrl-mode")}


def err(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse({"error": {"code": code, "message": message}}, status_code=status)


def create_app(manager: Manager, store: Store, auth: bool = True, admin_token: str | None = None) -> FastAPI:
    app = FastAPI(title="Kestrel Server", docs_url=None, redoc_url=None)
    crash_log = HOME / "crash.log"

    def client_ip(req: Request) -> str:
        host = req.client.host if req.client else "?"
        # Through a Cloudflare tunnel every request arrives from this PC; the real address is in CF-Connecting-IP.
        if host in ("127.0.0.1", "::1") and req.headers.get("cf-connecting-ip"):
            return req.headers["cf-connecting-ip"][:64]
        return host

    def require_key(req: Request, allow_install: bool = True):
        if not auth:
            return None, None
        h = req.headers.get("authorization", "")
        key = h[7:].strip() if h.lower().startswith("bearer ") else ""
        if key:
            row = store.lookup(key)
            if not row:
                return None, err(401, "invalid_key", "This API key was revoked or doesn't exist.")
            return row, None
        # Kestrel without a key: it's identified by its install id and gets the Free plan.
        install = req.headers.get("x-kestrel-install", "")
        if allow_install and UUID_RE.match(install) and billing()["open_access"]:
            ip = client_ip(req)
            row = store.install(install, ip, allow_new=store.installs_since(86400, ip) < 20)
            if row:
                return row, None
            return None, err(403, "blocked", "This install can't use this server right now.")
        return None, err(401, "invalid_key", "Invalid API key")

    def require_account(req: Request):
        """The signed-in Kestrel account behind an app key (not an install, not an API key)."""
        row, e = require_key(req, allow_install=False)
        if e:
            return None, e
        if row is None or not row.get("user_id") or row.get("kind") == "api":
            return None, err(403, "account_required", "Log in to a Kestrel account to use the API.")
        return row, None

    def credit_paid(user_id: int | None = None, session: str | None = None):
        """Credit any finished Stripe payments (checked with Stripe, credited exactly once)."""
        b = billing()
        if not b["stripe_secret"]:
            return
        rows = [r for r in store.pending_purchases(user_id) if not session or r["session"] == session]
        for r in rows:
            try:
                s = stripe("GET", f"checkout/sessions/{r['session']}", b["stripe_secret"])
            except Exception:  # noqa: BLE001
                continue
            if s.get("payment_status") == "paid":
                store.mark_paid(r["session"])

    @app.get("/health")
    def health():
        from . import __version__
        return {"ok": True, "launch": __version__, "model": manager.model_id, "context_length": manager.ctx, **public_address()}

    @app.get("/v1/models")
    def models(req: Request):
        _, e = require_key(req)
        if e:
            return e
        now = int(time.time())
        ids = manager.installed()
        mapped = [k for k in COLOSSUS if read_map().get(k) in ids]
        return {"object": "list", "data": [{"id": i, "object": "model", "owned_by": "launch", "created": now, "context_length": manager.ctx} for i in ids + mapped]}

    # ---- the Kestrel Server window controls loading (localhost + a per-run admin token only) ----
    def admin_ok(req: Request) -> bool:
        return bool(admin_token) and client_ip(req) in ("127.0.0.1", "::1") and req.headers.get("x-launch-admin") == admin_token

    @app.get("/launch/status")
    def lstatus(req: Request):
        if not admin_ok(req):
            return err(403, "forbidden", "forbidden")
        return manager.status()

    @app.post("/launch/load")
    async def lload(req: Request):
        if not admin_ok(req):
            return err(403, "forbidden", "forbidden")
        body = await req.json()
        mid = str(body.get("model", ""))
        if mid not in manager.installed():
            return err(404, "not_found", f"{mid} isn't downloaded")
        try:
            await asyncio.to_thread(manager.get, mid)
        except Exception as ex:  # noqa: BLE001
            return err(500, "load_failed", str(ex))
        return manager.status()

    @app.post("/launch/unload")
    async def lunload(req: Request):
        if not admin_ok(req):
            return err(403, "forbidden", "forbidden")
        await asyncio.to_thread(manager.unload)
        return manager.status()

    # ---- Kestrel: automatic keys ----
    @app.post("/v1/kstrl/register")
    async def register(req: Request):
        try:
            body = await req.json()
        except Exception:
            return err(400, "bad_request", "Send JSON")
        install = str(body.get("install_id", ""))
        if not UUID_RE.match(install):
            return err(400, "bad_request", "install_id must be a UUID")
        row = store.by_install(install)
        if row and row["banned"]:
            return err(403, "banned", "This install is blocked")
        if row and row["secret"]:
            return {"key": row["secret"], "plan": row["plan"]}
        ip = client_ip(req)
        if store.created_since(86400, ip) >= 3 or store.created_since(3600) >= 200:
            return err(429, "rate_limited", "Too many sign-ups, try later")
        key = store.create(plan="free", install_id=install, ip=ip)
        return {"key": key, "plan": "free"}

    # ---- Kestrel: sign up / log in from the app's own screen ----
    EMAIL_RE = __import__("re").compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$")
    attempts: dict[str, list[float]] = {}

    def too_many(ip: str, limit: int = 10, window: float = 600) -> bool:
        recent = [t for t in attempts.get(ip, []) if time.time() - t < window]
        recent.append(time.time())
        attempts[ip] = recent
        return len(recent) > limit

    def session(user, ip, install):
        # The account key: created with the account (on sign-up, or the first sign-in after this server update) and hooked
        # to it, so its plan is always the account's plan.
        return {"key": store.account_key(user["id"], ip), "name": user["name"], "email": user["email"], "plan": user["plan"]}

    async def read_auth(req: Request):
        try:
            body = await req.json()
        except Exception:
            return None, err(400, "bad_request", "Send JSON")
        email = str(body.get("email", "")).strip()[:254]
        password = str(body.get("password", ""))
        install = str(body.get("install_id", ""))
        if not EMAIL_RE.match(email):
            return None, err(400, "bad_email", "Enter a valid email address")
        if not password:
            return None, err(400, "bad_password", "Enter your password")
        return {"email": email, "password": password, "name": str(body.get("name", "")).strip()[:80],
                "install": install if UUID_RE.match(install) else None}, None

    @app.post("/v1/kstrl/auth/signup")
    async def signup(req: Request):
        b, e = await read_auth(req)
        if e:
            return e
        ip = client_ip(req)
        if too_many(ip) or store.users_since(86400, ip) >= 5:
            return err(429, "rate_limited", "Too many attempts. Try again later.")
        if len(b["password"]) < 8 or len(b["password"]) > 200:
            return err(400, "weak_password", "Use a password with at least 8 characters")
        if store.user(b["email"]):
            return err(409, "email_taken", "An account with this email already exists. Log in instead.")
        uid = store.add_user(b["email"], b["password"], b["name"] or b["email"].split("@")[0], ip)
        return session(store.db.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone(), ip, b["install"])

    @app.post("/v1/kstrl/auth/login")
    async def login(req: Request):
        b, e = await read_auth(req)
        if e:
            return e
        ip = client_ip(req)
        if too_many(ip):
            return err(429, "rate_limited", "Too many attempts. Try again in a few minutes.")
        u = store.user(b["email"])
        ok = Store.check_pw(b["password"], u["pw"]) if u else Store.check_pw(b["password"], Store.hash_pw("x"))  # same work either way
        if not u or not ok:
            return err(401, "bad_credentials", "Wrong email or password")
        if u["banned"]:
            return err(403, "banned", "This account is blocked")
        return session(u, ip, b["install"])

    @app.post("/v1/kstrl/auth/logout")
    def logout(req: Request):
        row, e = require_key(req)
        if row is not None and row.get("user_id") and not row.get("slot") and row.get("kind") != "api":  # old per-device keys; plan keys are shared
            store.delete(row["hash"])
        return Response(status_code=204)

    @app.get("/v1/kstrl/account")
    def account(req: Request):
        row, e = require_key(req)
        if e:
            return e
        if row is None:
            return {"name": "", "email": "", "plan": "max", "usage": {"used": 0, "limit": 50000, "resetsAt": next_reset_ms()}}
        if row.get("kind") == "api":
            return {"name": row["name"] or "", "email": row["email"] or "", "plan": "api", "credits": round(store.api_credits(row["user_id"]), 1)}
        out = {"name": row["name"] or "", "email": row["email"] or "", "plan": row["plan"],
               "usage": {"used": round(store.used(row["usage_id"]), 1), "limit": store.limit(row), "resetsAt": next_reset_ms()}}
        if row.get("user_id") and row.get("slot") != "account":  # an older key (a Free/MAX pair key or a per-device one): hand over the account key
            out["key"] = store.account_key(row["user_id"], client_ip(req))
        return out

    # Kestrel sets the account's username here.
    @app.post("/v1/kstrl/account")
    async def account_update(req: Request):
        row, e = require_key(req)
        if e:
            return e
        if row is None or not row.get("user_id") or row.get("kind") == "api":
            return err(403, "no_account", "Log in to an account first")
        try:
            body = await req.json()
        except Exception:
            body = {}
        name = str((body or {}).get("name", "")).strip()
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{2,19}", name):
            return err(400, "bad_username", "Use 3 to 20 letters, numbers, dots, dashes or underscores")
        with store.lock:
            store.db.execute("UPDATE users SET name=? WHERE id=?", (name, row["user_id"]))
            store.db.commit()
        return {"ok": True, "name": name}

    # ---- the Kestrel website: it sells MAX, so it may set an account's plan (with the site secret from the window) ----
    @app.post("/v1/kstrl/site/plan")
    async def site_plan(req: Request):
        secret = billing()["site_secret"]
        given = req.headers.get("x-command-site-secret", "")
        if not secret or not hmac.compare_digest(secret, given):
            return err(403, "forbidden", "Wrong or missing site secret")
        try:
            body = await req.json()
        except Exception:
            body = {}
        email, plan = str(body.get("email", "")).strip(), str(body.get("plan", ""))
        if plan not in ("free", "max"):
            return err(400, "bad_plan", "plan must be free or max")
        u = store.user(email)
        if not u:
            return err(404, "no_account", "No account with that email")
        with store.lock:
            store.db.execute("UPDATE users SET plan=? WHERE id=?", (plan, u["id"]))
            store.db.commit()
        return {"ok": True, "email": u["email"], "plan": plan}

    # ---- the API: an account's own keys, paid for in advance ----
    def api_view(row):
        b = billing()
        credit_paid(row["user_id"])
        keys = [{"prefix": k["prefix"], "name": k["name"], "created": int(k["created_at"] * 1000), "used": round(k["used"], 1)} for k in store.api_keys(row["user_id"])]
        pub = public_address().get("public")
        ak = store.account_key(row["user_id"])
        plan = store.db.execute("SELECT plan FROM users WHERE id=?", (row["user_id"],)).fetchone()["plan"] or "free"
        return {"credits": round(store.api_credits(row["user_id"]), 1), "keys": keys, "accountKey": {"key": ak, "prefix": ak[:18], "plan": plan},
                "pack": {"credits": b["pack_credits"], "cents": b["pack_cents"], "currency": b["currency"]}, "canBuy": bool(b["stripe_secret"]),
                "public": (pub.rstrip("/") + ("" if pub.rstrip("/").endswith("/v1") else "/v1")) if pub else None, "models": list(MODEL_WEIGHT)}

    @app.get("/v1/kstrl/api")
    def api_get(req: Request):
        row, e = require_account(req)
        return e or api_view(row)

    @app.post("/v1/kstrl/api/keys")
    async def api_create(req: Request):
        row, e = require_account(req)
        if e:
            return e
        # A normal API key: created right away; requests with it draw API credits (and get 402 until there are some).
        try:
            body = await req.json()
        except Exception:
            body = {}
        if len(store.api_keys(row["user_id"])) >= 20:
            return err(400, "too_many", "You can have up to 20 API keys. Delete one first.")
        name = str(body.get("name", "")).strip()[:60] or "API key"
        key = store.create_api_key(row["user_id"], name, client_ip(req))
        return {"key": key, **api_view(row)}

    @app.delete("/v1/kstrl/api/keys/{prefix}")
    def api_delete(prefix: str, req: Request):
        row, e = require_account(req)
        if e:
            return e
        if not store.delete_api_key(row["user_id"], prefix):
            return err(404, "not_found", "No such key")
        return api_view(row)

    @app.post("/v1/kstrl/api/checkout")
    async def api_checkout(req: Request):
        row, e = require_account(req)
        if e:
            return e
        b = billing()
        if not b["stripe_secret"]:
            return err(503, "billing_off", "Buying API usage isn't set up on this server yet.")
        try:
            body = await req.json()
        except Exception:
            body = {}
        packs = max(1, min(50, int(body.get("packs") or 1)))
        proto = req.headers.get("x-forwarded-proto") or req.url.scheme
        base = f"{proto}://{req.headers.get('host') or req.url.netloc}"
        try:
            s = await asyncio.to_thread(stripe, "POST", "checkout/sessions", b["stripe_secret"], {
                "mode": "payment",
                "success_url": base + "/billing/done?session_id={CHECKOUT_SESSION_ID}",
                "cancel_url": base + "/billing/done?cancelled=1",
                "client_reference_id": str(row["user_id"]),
                **({"customer_email": row["email"]} if row.get("email") else {}),
                "line_items[0][quantity]": str(packs),
                "line_items[0][price_data][currency]": b["currency"],
                "line_items[0][price_data][unit_amount]": str(b["pack_cents"]),
                "line_items[0][price_data][product_data][name]": f"Kestrel API usage ({int(b['pack_credits']):,} credits)",
            })
        except Exception as ex:  # noqa: BLE001
            return err(502, "stripe_error", f"Couldn't start the payment: {ex}")
        store.add_purchase(s["id"], row["user_id"], b["pack_credits"] * packs, b["pack_cents"] * packs)
        return {"url": s["url"]}

    @app.get("/billing/done")
    async def billing_done(req: Request):
        sid = req.query_params.get("session_id", "")
        ok = False
        if sid:
            await asyncio.to_thread(credit_paid, None, sid)
            r = store.db.execute("SELECT paid FROM purchases WHERE session=?", (sid,)).fetchone()
            ok = bool(r and r["paid"])
        title = "Payment received" if ok else "Payment not finished" if req.query_params.get("cancelled") else "Checking your payment…"
        note = "Your API usage is ready. Go back to Kestrel." if ok else "Nothing was charged. You can try again from Kestrel." if req.query_params.get("cancelled") else "It can take a moment — reopen Settings → API in Kestrel."
        return Response(f"<!doctype html><meta charset=utf-8><title>Kestrel</title><body style='font-family:system-ui;background:#141414;color:#eee;display:grid;place-items:center;height:100vh;margin:0'><div style='text-align:center'><h2>{title}</h2><p style='color:#999'>{note}</p></div>",
                        media_type="text/html")

    crash_count: dict[str, list[float]] = {}

    @app.post("/v1/kstrl/crash")
    async def crash(req: Request):
        try:
            body = await req.json()
        except Exception:
            return Response(status_code=204)
        who = client_ip(req)
        recent = [t for t in crash_count.get(who, []) if time.time() - t < 3600]
        if len(recent) < 20:
            recent.append(time.time())
            crash_count[who] = recent
            entry = json.dumps({k: str(body.get(k, ""))[:4000] for k in ("version", "platform", "arch", "source", "message", "stack")})
            with open(crash_log, "a", encoding="utf-8") as f:
                f.write(f"{time.strftime('%Y-%m-%dT%H:%M:%S')} {entry[:16000]}\n")
        return Response(status_code=204)

    # ---- chat completions ----
    @app.post("/v1/chat/completions")
    async def chat(req: Request):
        manager.last_request = time.time()  # for the window's "update when idle"
        row, e = require_key(req)
        if e:
            return e
        if row is not None and row.get("standby"):
            return err(403, "plan_key_changed", f"This account is on the {'MAX' if row['plan'] == 'max' else 'Free'} plan now, so this key is "
                       "paused. Kestrel switches to the right key by itself — send your message again.")
        if row is not None and row.get("kind") == "api":
            if store.api_credits(row["user_id"]) <= 0:
                return err(402, "no_credits", "This account's API balance is used up. Buy more usage in Kestrel → Settings → API.")
        elif row is not None and store.used(row["usage_id"]) >= store.limit(row):
            return err(429, "usage_limit", "Daily usage limit reached")
        try:
            body = await req.json()
        except Exception:
            return err(400, "bad_request", "Send JSON")
        route = request_route(row is not None and row.get("kind") == "api", req.headers, body)
        mid = manager.resolve(route["asked"], route["hdr_model"])
        if not mid:
            return err(503, "no_model", "No model is downloaded on this Kestrel Server yet. Open Kestrel Server and download one.")
        try:
            engine = await asyncio.to_thread(manager.get, mid)
        except Exception as ex:  # noqa: BLE001
            return err(500, "load_failed", f"Couldn't load {mid}: {ex}")
        fmt = manager.fmt
        # Replies name the Colossus model that was asked for, not the local model behind it.
        model_name = route["colossus"] or mid
        messages = body.get("messages") or []
        tools = body.get("tools") or None
        if tools and body.get("tool_choice") == "none":
            tools = None
        try:
            prompt = fmt.render(messages, tools)
        except Exception as ex:
            return err(400, "template_error", f"Could not format the conversation: {ex}")
        ids = engine.encode(prompt)
        if len(ids) >= engine.model.max_ctx:
            return err(400, "context_length_exceeded", f"The conversation is {len(ids)} tokens but the model is loaded with a {engine.model.max_ctx}-token context. Start a new chat, or raise Context on Kestrel Server's Server page (Save & restart).")
        stop = body.get("stop") or []
        params = SampleParams(
            max_tokens=int(body.get("max_tokens") or body.get("max_completion_tokens") or 4096),
            temperature=float(body.get("temperature", 0.7)),
            top_p=float(body.get("top_p", 0.95)),
            top_k=int(body.get("top_k", 50)),
            stop=[stop] if isinstance(stop, str) else list(stop),
        )
        mode, kmodel = route["mode"], route["colossus"]
        stream = bool(body.get("stream"))
        include_usage = bool((body.get("stream_options") or {}).get("include_usage"))
        cid = "chatcmpl-" + uuid.uuid4().hex[:24]
        created = int(time.time())
        cancel = threading.Event()
        q: asyncio.Queue = asyncio.Queue()
        loop = asyncio.get_running_loop()

        def worker():
            try:
                for ev in engine.generate(ids, params, cancel):
                    loop.call_soon_threadsafe(q.put_nowait, ev)
            except Exception as ex:  # noqa: BLE001
                loop.call_soon_threadsafe(q.put_nowait, {"error": str(ex)})
            loop.call_soon_threadsafe(q.put_nowait, None)

        threading.Thread(target=worker, daemon=True).start()
        ts = ToolStream(bool(tools))
        # The model's reasoning goes out as reasoning_content (as other OpenAI-compatible servers do), never as the answer,
        # so apps can fold it away. Tool calls are read from the answer only.
        think = ThinkSplit(prompt_opens_thinking(prompt))

        def bill(ev):
            if row is not None:
                c = credits(ev["prompt_tokens"], ev["completion_tokens"], kmodel, mode)
                store.add_usage(row["usage_id"], c)
                if row.get("kind") == "api":
                    store.add_api_credits(row["user_id"], -c)

        def chunk(delta, finish=None):
            return "data: " + json.dumps({"id": cid, "object": "chat.completion.chunk", "created": created, "model": model_name,
                                          "choices": [{"index": 0, "delta": delta, "finish_reason": finish}]}) + "\n\n"

        if stream:
            async def gen():
                finished = False
                yield chunk({"role": "assistant", "content": ""})
                try:
                    while True:
                        if await req.is_disconnected():
                            cancel.set()
                        ev = await q.get()
                        if ev is None:
                            finished = True
                            break
                        if "error" in ev:
                            yield "data: " + json.dumps({"error": {"code": "engine_error", "message": ev["error"]}}) + "\n\n"
                            break
                        if "text" in ev:
                            r, t = think.feed(ev["text"])
                            if r:
                                yield chunk({"reasoning_content": r})
                            shown = ts.feed(t) if t else ""
                            if shown:
                                yield chunk({"content": shown})
                            continue
                        bill(ev)  # count usage first, even if the client has gone away
                        finished = True
                        r, t = think.finish()
                        if r:
                            yield chunk({"reasoning_content": r})
                        rest = (ts.feed(t) if t else "") + ts.finish()
                        if rest:
                            yield chunk({"content": rest})
                        for i, c in enumerate(ts.calls):
                            yield chunk({"tool_calls": [{"index": i, **c}]})
                        yield chunk({}, "tool_calls" if ts.calls else ("length" if ev["finish"] == "length" else "stop"))
                        if include_usage:
                            yield "data: " + json.dumps({"id": cid, "object": "chat.completion.chunk", "created": created, "model": model_name, "choices": [],
                                                         "usage": {"prompt_tokens": ev["prompt_tokens"], "completion_tokens": ev["completion_tokens"],
                                                                   "total_tokens": ev["prompt_tokens"] + ev["completion_tokens"]}}) + "\n\n"
                    yield "data: [DONE]\n\n"
                finally:
                    cancel.set()
                    # the client left early: finish draining in the background so the tokens are still counted
                    async def drain():
                        while True:
                            ev = await q.get()
                            if ev is None:
                                return
                            if ev.get("done"):
                                bill(ev)
                    if not finished:
                        asyncio.ensure_future(drain())
            return StreamingResponse(gen(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"})

        text = reasoning = ""
        final = None
        while True:
            ev = await q.get()
            if ev is None:
                break
            if "error" in ev:
                return err(500, "engine_error", ev["error"])
            if "text" in ev:
                r, t = think.feed(ev["text"])
                reasoning += r
                text += ts.feed(t) if t else ""
            else:
                final = ev
        r, t = think.finish()
        reasoning += r
        text += (ts.feed(t) if t else "") + ts.finish()
        bill(final)
        msg = {"role": "assistant", "content": text or (None if ts.calls else "")}
        if reasoning:
            msg["reasoning_content"] = reasoning
        if ts.calls:
            msg["tool_calls"] = ts.calls
        return {"id": cid, "object": "chat.completion", "created": created, "model": model_name,
                "choices": [{"index": 0, "message": msg, "finish_reason": "tool_calls" if ts.calls else ("length" if final["finish"] == "length" else "stop")}],
                "usage": {"prompt_tokens": final["prompt_tokens"], "completion_tokens": final["completion_tokens"],
                          "total_tokens": final["prompt_tokens"] + final["completion_tokens"]}}

    return app
