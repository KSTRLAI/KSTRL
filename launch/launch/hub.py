"""Download models from Hugging Face into ~/.launch/models/<owner>--<name>.

Kestrel Server's own downloader (plain HTTPS, no huggingface_hub): it lists the repo's files with the Hub API,
fetches the ones the engine needs with resume and retries, and prints progress lines like
  Downloading 42% · 1.10 / 2.61 GB · model-00001-of-00002.safetensors
"""
from __future__ import annotations

import fnmatch
import json
import os
import re
import shutil
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from .store import HOME

MODELS = HOME / "models"
ENDPOINT = os.environ.get("HF_ENDPOINT", "https://huggingface.co").rstrip("/")
META = ["config.json", "generation_config.json", "tokenizer.json", "tokenizer_config.json", "special_tokens_map.json",
        "tokenizer.model", "chat_template.jinja", "chat_template.json", "vocab.json", "merges.txt", "*.safetensors.index.json",
        "added_tokens.json", "spiece.model", "vocab.txt", "*.tiktoken", "preprocessor_config.json", "processor_config.json",
        "pytorch_model.bin.index.json"]
UA = "Kestrel-Server/1.0"


class HubError(RuntimeError):
    pass


def base_for_adapter(name: str) -> str:
    """Unsloth adapters often name a 4-bit base ("…-bnb-4bit"); the full-precision version has the same name without it."""
    n = (name or "").strip()
    for suf in ("-unsloth-bnb-4bit", "-bnb-4bit", "-bnb-8bit", "-unsloth-4bit", "-4bit", "-8bit"):
        if n.lower().endswith(suf):
            return n[: -len(suf)]
    return n


def local_dir(repo: str) -> Path:
    return MODELS / repo.replace("/", "--")


def _req(url: str, token: str | None, extra: dict | None = None) -> urllib.request.Request:
    h = {"User-Agent": UA, **(extra or {})}
    if token:
        h["Authorization"] = f"Bearer {token}"
    return urllib.request.Request(url, headers=h)


MIRRORS = {"google": "unsloth", "meta-llama": "unsloth", "mistralai": "unsloth"}  # ungated copies of gated models


def _explain(code: int, repo: str, token: str | None) -> str:
    owner, _, name = repo.partition("/")
    if code in (401, 403) and owner in MIRRORS and not token:
        return (f"{repo} is gated: Hugging Face wants you to accept its license first. Easiest: download {MIRRORS[owner]}/{name} instead "
                f"(the same model, no gate). Or accept the license on https://huggingface.co/{repo} , create a Read token at "
                "https://huggingface.co/settings/tokens and paste it in the Hugging Face token box.")
    if code in (401, 403):
        return (f"{repo} is gated or private. Open https://huggingface.co/{repo} , accept the license, then create a Read token at "
                "https://huggingface.co/settings/tokens and paste it in the Hugging Face token box." if not token else
                f"Hugging Face refused the download ({code}). Make sure you accepted the license on https://huggingface.co/{repo} "
                "with the same account as your token, and that the token has Read access.")
    if code == 404:
        return f"Couldn't find {repo} on Hugging Face. Check the spelling (owner/name) — it's case-sensitive."
    if code == 429:
        return "Hugging Face is rate-limiting downloads. Wait a minute and try again (a token raises the limit)."
    return f"Hugging Face returned an error ({code})."


def list_files(repo: str, token: str | None) -> list[dict]:
    url = f"{ENDPOINT}/api/models/{urllib.parse.quote(repo, safe='/')}?blobs=true"
    try:
        with urllib.request.urlopen(_req(url, token), timeout=30) as r:
            info = json.load(r)
    except urllib.error.HTTPError as e:
        raise HubError(_explain(e.code, repo, token)) from None
    except urllib.error.URLError as e:
        raise HubError(f"Couldn't reach Hugging Face ({e.reason}). Check your internet connection.") from None
    return [{"name": s["rfilename"], "size": int(s.get("size") or (s.get("lfs") or {}).get("size") or 0)} for s in info.get("siblings", [])]


def pick(files: list[dict]) -> list[dict]:
    """The files the engine needs: config + tokenizer + weights (safetensors, else PyTorch .bin). Top level only."""
    top = [f for f in files if "/" not in f["name"]]
    keep = [f for f in top if any(fnmatch.fnmatch(f["name"], p) for p in META)]
    st = [f for f in top if f["name"].endswith(".safetensors")]
    if st:
        # some repos ship both a full model and an extra single file (e.g. consolidated.safetensors for Mistral); prefer the HF layout
        hf = [f for f in st if f["name"].startswith("model")]
        weights = hf or st
    else:
        weights = [f for f in top if fnmatch.fnmatch(f["name"], "pytorch_model*.bin")]
    if not weights and any(f["name"] == "adapter_config.json" for f in top):  # a LoRA adapter repo
        st = [f for f in top if f["name"] == "adapter_model.safetensors"]
        weights = [f for f in top if f["name"] == "adapter_config.json"] + (st or [f for f in top if f["name"] == "adapter_model.bin"])
    return keep + weights


def _fetch(repo: str, f: dict, dest: Path, token: str | None, report):
    url = f"{ENDPOINT}/{urllib.parse.quote(repo, safe='/')}/resolve/main/{urllib.parse.quote(f['name'])}"
    part = dest.with_name(dest.name + ".part")
    for attempt in range(5):
        have = part.stat().st_size if part.exists() else 0
        try:
            req = _req(url, token, {"Range": f"bytes={have}-"} if have else None)
            with urllib.request.urlopen(req, timeout=60) as r:
                if have and r.status != 206:  # server ignored the range: start over
                    have = 0
                with open(part, "ab" if have else "wb") as out:
                    while True:
                        chunk = r.read(1 << 20)
                        if not chunk:
                            break
                        out.write(chunk)
                        report(len(chunk))
            if f["size"] and part.stat().st_size != f["size"]:
                raise OSError(f"incomplete ({part.stat().st_size} of {f['size']} bytes)")
            part.replace(dest)
            return
        except urllib.error.HTTPError as e:
            if e.code == 416:  # already complete
                part.replace(dest)
                return
            if e.code in (401, 403, 404):
                raise HubError(_explain(e.code, repo, token)) from None
            err = f"HTTP {e.code}"
        except (urllib.error.URLError, OSError, TimeoutError) as e:
            err = str(getattr(e, "reason", e))
        print(f"  retrying {f['name']} ({err})…", flush=True)
        time.sleep(2 + attempt * 3)
    raise HubError(f"Downloading {f['name']} kept failing ({err}). Check your connection and try again — it resumes where it stopped.")


GGUF_PREF = ["Q4_K_M", "Q4_K_S", "Q5_K_M", "Q4_0", "Q5_K_S", "Q6_K", "Q8_0", "Q3_K_M", "IQ4_XS", "Q3_K_L", "Q2_K", "BF16", "F16"]


def gguf_quants(files: list[dict]) -> dict[str, list[dict]]:
    """GGUF files in a repo grouped by quant type ("Q4_K_M" → [file, or the parts of a split file])."""
    out: dict[str, list[dict]] = {}
    for f in files:
        n = f["name"]
        if not n.lower().endswith(".gguf") or "mmproj" in n.lower():
            continue
        m = re.search(r"[-_.](I?Q\d_[A-Z0-9_]+|Q\d_\d|BF16|F16|F32|TQ\d_\d)(?:-\d{5}-of-\d{5})?\.gguf$", n, re.I)
        q = m.group(1).upper() if m else Path(n).stem
        out.setdefault(q, []).append(f)
    return out


def pull_gguf(repo: str, quant: str | None, files: list[dict], token: str | None) -> Path:
    groups = gguf_quants(files)
    if not groups:
        raise HubError(f"{repo} has no GGUF files.")
    if quant:
        q = next((k for k in groups if k.upper() == quant.upper()), None)
        if not q:
            raise HubError(f"{repo} has no {quant} file. It has: {', '.join(sorted(groups))}.")
    else:
        q = next((p for p in GGUF_PREF if p in groups), sorted(groups)[0])
    parts = sorted(groups[q], key=lambda f: f["name"])
    print(f"Using the {q} version of {repo} ({sum(f['size'] for f in parts) / 1e9:.2f} GB).", flush=True)
    cache = MODELS / ".gguf-download" / repo.replace("/", "--")
    cache.mkdir(parents=True, exist_ok=True)
    total = sum(f["size"] for f in parts) or 1
    state = {"done": 0, "last": 0.0, "file": ""}

    def report(n):
        state["done"] += n
        if time.time() - state["last"] > 0.25:
            state["last"] = time.time()
            print(f"Downloading {min(100, state['done'] * 100 // total)}% · {state['done'] / 1e9:.2f} / {total / 1e9:.2f} GB · {state['file']}", end="\r", flush=True)
    local = []
    for f in parts:
        target = cache / Path(f["name"]).name
        state["file"] = target.name
        if not (target.exists() and target.stat().st_size == f["size"]):
            _fetch(repo, f, target, token, report)
        else:
            state["done"] += f["size"]
        local.append(target)
    print(f"Downloading 100% · {total / 1e9:.2f} / {total / 1e9:.2f} GB · done", flush=True)
    from .gguf_import import convert
    dest = local_dir(f"{repo}-{q}")
    try:
        convert(local[0], dest)
    except Exception:
        shutil.rmtree(dest, ignore_errors=True)
        raise
    shutil.rmtree(cache, ignore_errors=True)  # the converted model replaces the .gguf
    return dest


def import_gguf(path: Path, name: str | None = None) -> Path:
    from .gguf_import import convert
    dest = MODELS / ("local--" + re.sub(r"[^A-Za-z0-9._-]", "-", name or path.stem))
    if dest.exists():
        raise HubError(f"local/{dest.name[7:]} is already imported.")
    try:
        convert(path, dest)
    except Exception:
        shutil.rmtree(dest, ignore_errors=True)
        raise
    return dest


def pull(repo: str, token: str | None = None) -> Path:
    repo = repo.strip().strip("/")
    if repo.startswith("https://huggingface.co/"):
        repo = repo[len("https://huggingface.co/"):].split("/tree/")[0].strip("/")
    quant = None
    if ":" in repo:  # owner/name:Q4_K_M picks a GGUF file
        repo, quant = repo.split(":", 1)
    if repo.count("/") != 1:
        raise HubError("Use the repo id, like Qwen/Qwen2.5-Coder-7B-Instruct (GGUF: owner/name:Q4_K_M).")
    print(f"Looking up {repo} on Hugging Face…", flush=True)
    files = list_files(repo, token)
    names = [f["name"] for f in files]
    has_weights = any(n.endswith((".safetensors", ".bin")) and "/" not in n for n in names)
    if quant or (not has_weights and any(n.lower().endswith(".gguf") for n in names)):
        return pull_gguf(repo, quant, files, token)
    want = pick(files)
    adapter = "adapter_config.json" in [f["name"] for f in want] and "config.json" not in [f["name"] for f in want]
    if adapter:
        pass
    elif "config.json" not in [f["name"] for f in want]:
        raise HubError(f"{repo} has no config.json, so it isn't a Transformers model Kestrel Server can run.")
    if not any(f["name"].endswith((".safetensors", ".bin")) for f in want):
        raise HubError(f"{repo} has no model weights Kestrel Server can read (.safetensors or .bin).")
    dest = local_dir(repo)
    dest.mkdir(parents=True, exist_ok=True)
    total = sum(f["size"] for f in want) or 1
    done = sum(f["size"] for f in want if (dest / f["name"]).exists() and (dest / f["name"]).stat().st_size == f["size"])
    done += sum((dest / (f["name"] + ".part")).stat().st_size for f in want if (dest / (f["name"] + ".part")).exists())
    state = {"done": done, "last": 0.0, "file": ""}

    def report(n):
        state["done"] += n
        now = time.time()
        if now - state["last"] > 0.25:
            state["last"] = now
            pct = min(100, state["done"] * 100 // total)
            print(f"Downloading {pct}% · {state['done'] / 1e9:.2f} / {total / 1e9:.2f} GB · {state['file']}", end="\r", flush=True)

    for f in sorted(want, key=lambda x: x["size"]):
        target = dest / f["name"]
        if target.exists() and (not f["size"] or target.stat().st_size == f["size"]):
            continue
        state["file"] = f["name"]
        _fetch(repo, f, target, token, report)
    print(f"Downloading 100% · {total / 1e9:.2f} / {total / 1e9:.2f} GB · done", flush=True)
    if adapter:
        pull_adapter_base(dest, token)
        return dest
    cfg = json.loads((dest / "config.json").read_text())
    qm = (cfg.get("quantization_config") or {}).get("quant_method")
    if qm and qm != "bitsandbytes":
        print(f"Warning: this checkpoint is quantized with {qm}, which the Kestrel engine can't read. Use the full-precision or -bnb-4bit version.", flush=True)
    return dest


def pull_adapter_base(dest: Path, token: str | None = None):
    """A LoRA adapter needs its base model: download it too (the full-precision version of an Unsloth 4-bit base)."""
    raw = json.loads((dest / "adapter_config.json").read_text()).get("base_model_name_or_path") or ""
    base = base_for_adapter(raw)
    if not base or base.count("/") != 1 or Path(base).is_absolute():
        print(f"This adapter's base model is '{raw}'. Set base_model_name_or_path in adapter_config.json to a Hugging Face id and download it.", flush=True)
        return
    if (local_dir(base) / "config.json").exists():
        print(f"Base model {base} is already downloaded.", flush=True)
        return
    print(f"This is a LoRA adapter — downloading its base model {base}…", flush=True)
    pull(base, token)


def installed() -> list[dict]:
    out = []
    if MODELS.exists():
        for d in sorted(MODELS.iterdir()):
            size = sum(f.stat().st_size for f in d.iterdir() if f.suffix in (".safetensors", ".bin")) if d.is_dir() else 0
            if (d / "config.json").exists():
                try:
                    cfg = json.loads((d / "config.json").read_text())
                except ValueError:
                    cfg = {}
                out.append({"id": d.name.replace("--", "/", 1), "path": d, "arch": cfg.get("model_type", "?"), "gb": round(size / 1e9, 2)})
            elif (d / "adapter_config.json").exists():
                try:
                    base = json.loads((d / "adapter_config.json").read_text()).get("base_model_name_or_path") or "?"
                except ValueError:
                    base = "?"
                out.append({"id": d.name.replace("--", "/", 1), "path": d, "arch": f"LoRA on {base_for_adapter(base)}", "gb": round(size / 1e9, 2), "adapter": True})
    return out


def resolve(name: str) -> Path:
    """A repo id (owner/name), a folder name under ~/.launch/models, or a path."""
    p = Path(name).expanduser()
    if p.exists():
        return p
    d = local_dir(name)
    if d.exists():
        return d
    raise FileNotFoundError(f"Model '{name}' isn't downloaded. Run: launch pull {name}")


def remove(name: str):
    shutil.rmtree(resolve(name))
