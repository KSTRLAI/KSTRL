"""Kestrel-Server.exe — sets up Kestrel Server's private runtime on first run (Python + PyTorch for this PC), then runs it.

Double-click: the Kestrel Server window (gui.py). With arguments: passes them to the launch command line,
e.g.  Kestrel-Server.exe serve Qwen/Qwen2.5-Coder-7B-Instruct --port 8000
"""
from __future__ import annotations

import json
import os
import re
import shutil
import time
import subprocess
import sys
import urllib.request
import zipfile
from pathlib import Path

VERSION = "0.12.4"
PY_VERSION = "3.12.10"
PY_EMBED = f"https://www.python.org/ftp/python/{PY_VERSION}/python-{PY_VERSION}-embed-amd64.zip"
GET_PIP = "https://bootstrap.pypa.io/get-pip.py"
TORCH_INDEX_CPU = "https://download.pytorch.org/whl/cpu"
DEPS = ["safetensors>=0.4", "tokenizers>=0.15", "jinja2>=3.1", "fastapi>=0.110", "uvicorn>=0.29", "numpy", "gguf>=0.10",
        # the fallback engine: models the Kestrel engine can't run go through Hugging Face transformers
        "transformers>=4.57", "accelerate>=1.0", "sentencepiece", "protobuf"]
DEPS_VERSION = 3  # bump when DEPS change so existing runtimes get the new packages

WIN = os.name == "nt"
BASE = Path(os.environ.get("LOCALAPPDATA", Path.home() / ".local" / "share")) / "Launch"
RUNTIME = BASE / "runtime"
APP = BASE / "app"
MARKER = BASE / "runtime.json"


def bundled_src() -> Path:
    """The launch package shipped inside the exe (PyInstaller) or next to this file (dev)."""
    root = Path(getattr(sys, "_MEIPASS", Path(__file__).parent))
    for p in (root / "launch_src" / "launch", root / "launch"):
        if (p / "engine.py").exists():
            return p
    raise SystemExit("The Kestrel Server files are missing from this build.")


def python_exe() -> Path:
    if os.environ.get("LAUNCH_PYTHON"):  # for testing with an existing environment
        return Path(os.environ["LAUNCH_PYTHON"])
    return RUNTIME / "python.exe" if WIN else RUNTIME / "bin" / "python"


LOG = lambda msg, progress=False: print(msg, end="\r" if progress else "\n", flush=True)  # the window replaces this
NO_WINDOW = 0x08000000 if WIN else 0  # CREATE_NO_WINDOW: child processes don't flash a console


def say(msg: str):
    LOG(msg)


def child_env() -> dict:
    return {**os.environ, "PYTHONPATH": str(APP), "PYTHONUNBUFFERED": "1", "PYTHONIOENCODING": "utf-8"}


def stream(cmd: list[str], on_line=None, env=None, started=None) -> int:
    """Run a command, passing each output line to on_line(text, progress). Progress-bar redraws (\\r) have progress=True."""
    on_line = on_line or LOG
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, env=env, creationflags=NO_WINDOW)
    if started:
        started(p)
    buf = b""
    while True:
        chunk = p.stdout.read1(4096) if hasattr(p.stdout, "read1") else p.stdout.read(1)
        if not chunk:
            break
        buf += chunk
        parts = re.split(rb"(\r\n|\r|\n)", buf)
        buf = parts.pop()
        for text, sep in zip(parts[0::2], parts[1::2]):
            t = text.decode("utf-8", "replace").rstrip()
            if t.strip():
                on_line(t, sep == b"\r")
    if buf.strip():
        on_line(buf.decode("utf-8", "replace").rstrip(), False)
    return p.wait()


def launch_cmd(*args: str) -> list[str]:
    return [str(python_exe()), "-m", "launch", *args]


def launch_json(*args: str):
    """Run a launch command that prints JSON and return the parsed result."""
    out = subprocess.run(launch_cmd(*args), capture_output=True, text=True, env=child_env(), creationflags=NO_WINDOW, timeout=120)
    if out.returncode != 0:
        raise RuntimeError((out.stderr or out.stdout).strip().splitlines()[-1] if (out.stderr or out.stdout).strip() else "failed")
    return json.loads(out.stdout.strip().splitlines()[-1])


def download(url: str, dest: Path):
    say(f"  downloading {url.split('/')[-1]} …")
    with urllib.request.urlopen(url, timeout=120) as r, open(dest, "wb") as f:
        total = int(r.headers.get("Content-Length") or 0)
        done = 0
        while True:
            b = r.read(1 << 20)
            if not b:
                break
            f.write(b)
            done += len(b)
            if total:
                LOG(f"  {done * 100 // total}% of {total / 1e6:.0f} MB", True)


def nvidia_smi() -> str:
    """nvidia-smi comes with the NVIDIA driver, but isn't always on PATH: look in its usual Windows folders too."""
    import shutil
    found = shutil.which("nvidia-smi")
    if found:
        return found
    if os.name == "nt":
        for d in (os.environ.get("SystemRoot", r"C:\Windows") + r"\System32", os.environ.get("ProgramFiles", r"C:\Program Files") + r"\NVIDIA Corporation\NVSMI"):
            if Path(d, "nvidia-smi.exe").exists():
                return str(Path(d, "nvidia-smi.exe"))
    return "nvidia-smi"


def _smi(field: str) -> str | None:
    try:
        out = subprocess.run([nvidia_smi(), f"--query-gpu={field}", "--format=csv,noheader"], capture_output=True, text=True, timeout=15, creationflags=NO_WINDOW)
        return out.stdout.strip().splitlines()[0].strip() if out.returncode == 0 and out.stdout.strip() else None
    except (OSError, subprocess.SubprocessError, IndexError):
        return None


def has_nvidia() -> str | None:
    return _smi("name")


def driver_version() -> str | None:
    return _smi("driver_version")


def gpu_compute() -> float | None:
    """CUDA compute capability of the first NVIDIA GPU (6.1 = GTX 10xx, 7.5 = RTX 20xx, 8.6 = RTX 30xx …)."""
    try:
        v = _smi("compute_cap")
        return float(v) if v else None
    except ValueError:
        return None


PROGRESS = re.compile(r"^Progress (\d+) of (\d+)$")


def pip(*args: str):
    """pip install with live progress. pip hides its progress bar when it isn't in a terminal, so ask for
    the raw form ("Progress <done> of <total>") and turn it into a percentage."""
    cmd = [str(python_exe()), "-m", "pip", "install", "--no-warn-script-location", "--disable-pip-version-check", "--progress-bar", "raw", *args]
    state = {"file": "", "last": 0.0}

    def line(t, prog):
        t = t.strip()
        m = PROGRESS.match(t)
        if m:
            done, total = int(m.group(1)), int(m.group(2))
            now = time.time()
            if total and (now - state["last"] > 0.3 or done == total):
                state["last"] = now
                LOG(f"    downloading {state['file']} {done * 100 // total}% of {total / 1e6:.0f} MB", True)
            return
        if t.startswith("Downloading "):
            parts = t.split()[1].rsplit("/", 1)[-1].split("-")
            state["file"] = " ".join(parts[:2]) if len(parts) > 1 else parts[0][:40]
        LOG("    " + t, prog)
    code = stream(cmd, line)
    if code != 0:
        raise RuntimeError("pip " + " ".join(args))


def make_python():
    if RUNTIME.exists():
        shutil.rmtree(RUNTIME)
    RUNTIME.mkdir(parents=True)
    if not WIN:  # dev/testing on Linux/macOS: a plain virtual environment
        subprocess.run([sys.executable if not getattr(sys, "frozen", False) else "python3", "-m", "venv", str(RUNTIME)], check=True)
        return
    z = BASE / "python-embed.zip"
    download(PY_EMBED, z)
    with zipfile.ZipFile(z) as f:
        f.extractall(RUNTIME)
    z.unlink()
    pth = next(RUNTIME.glob("python3*._pth"))
    pth.write_text(f"{pth.stem}.zip\n.\nLib\\site-packages\n{APP}\nimport site\n")
    gp = BASE / "get-pip.py"
    download(GET_PIP, gp)
    if stream([str(python_exe()), str(gp), "--no-warn-script-location"], lambda t, prog: LOG("    " + t.strip(), prog)) != 0:
        raise RuntimeError("Couldn't install pip")
    gp.unlink()


def install_app():
    """Copy this exe's version of the Kestrel Server code into the runtime (every run, so updates apply)."""
    dest = APP / "launch"
    if dest.exists():
        shutil.rmtree(dest)
    shutil.copytree(bundled_src(), dest, ignore=shutil.ignore_patterns("__pycache__"))


# PyTorch builds to try, newest first. Each is checked on the GPU before it's kept: recent CUDA 12.8 builds
# dropped older cards (GTX 9xx/10xx), so those fall through to a CUDA 12.6 / 11.8 build that still has them.
TORCH_GPU = [("torch", "cu128"), ("torch", "cu126"), ("torch==2.7.1", "cu126"), ("torch==2.7.1", "cu118")]
CUDA_CHECK = ("import torch,sys\n"
              "assert torch.cuda.is_available(), 'CUDA not available'\n"
              "x=torch.randn(64,64,device='cuda',dtype=torch.float16)\n"
              "v=(x@x).float().sum().item(); torch.cuda.synchronize(); print('cuda-ok', torch.__version__)")


def cuda_works() -> bool:
    try:
        out = subprocess.run([str(python_exe()), "-c", CUDA_CHECK], capture_output=True, text=True, timeout=180,
                             env=child_env(), creationflags=NO_WINDOW)
    except (OSError, subprocess.SubprocessError):
        return False
    if "cuda-ok" in out.stdout:
        return True
    say("    the GPU test failed: " + ((out.stderr or out.stdout).strip().splitlines() or ["?"])[-1][:200])
    return False


def install_torch(gpu: str | None, reinstall: bool = False, skip: str | None = None) -> str:
    """Install the first PyTorch build that actually runs on this PC. Returns its label (cu128 … or cpu)."""
    cc = gpu_compute() if gpu else None
    cands = TORCH_GPU if gpu else []
    if cc is not None and cc >= 10.0:  # RTX 50xx (Blackwell) and newer: only CUDA 12.8+ builds have kernels for them
        say(f"  Your GPU is compute capability {cc} (RTX 50-series or newer) — using the CUDA 12.8+ PyTorch builds.")
        cands = [("torch", "cu130"), ("torch", "cu129"), ("torch", "cu128")]
    elif cc is not None and cc < 7.0:  # GTX 9xx/10xx: the newest CUDA 12.8 builds don't include these cards
        say(f"  Your GPU is compute capability {cc} — skipping PyTorch builds that no longer support it.")
        cands = [c for c in cands if c[1] != "cu128"]
    if skip:  # the build that's installed now and just failed the GPU test
        cands = [c for c in cands if not (c[0] == "torch" and c[1] == skip)]
    for pkg, tag in cands:
        try:
            say(f"  installing PyTorch {pkg.replace('torch', '').lstrip('=') or 'latest'} for CUDA ({tag}) …")
            pip(pkg, "--index-url", f"https://download.pytorch.org/whl/{tag}", *(["--force-reinstall", "--no-deps"] if reinstall else []))
            if reinstall:
                pip(pkg, "--index-url", f"https://download.pytorch.org/whl/{tag}")  # make sure its dependencies are there too
        except RuntimeError:
            say("  that didn't install, trying the next option…")
            continue
        say("  testing it on your GPU …")
        if cuda_works():
            say("  GPU works.")
            return tag
        say("  this build doesn't run on your GPU, trying an older one…")
        reinstall = True
    if gpu:
        say("  No PyTorch GPU build runs on this card — using the CPU version (slower, but it works).")
    pip("torch", "--index-url", TORCH_INDEX_CPU, *(["--force-reinstall"] if gpu else []))
    return "cpu"


def setup(force: bool = False):
    state = json.loads(MARKER.read_text()) if MARKER.exists() else {}
    if not force and state.get("ok") and python_exe().exists() and state.get("deps", 1) < DEPS_VERSION:
        say("Installing new Kestrel Server components (one time)…")
        try:
            pip(*DEPS)
            state["deps"] = DEPS_VERSION
            MARKER.write_text(json.dumps(state))
        except RuntimeError as e:
            say(f"Couldn't install the new components right now ({e}); GGUF import and running every model need them. Kestrel Server tries again next start.")
    if not force and state.get("ok") and python_exe().exists():
        # Runtimes from before 0.5 weren't GPU-tested: check once and repair if this card isn't supported.
        if state.get("gpu") and state.get("torch") != "cpu" and not state.get("cuda_ok"):
            say("Checking that PyTorch runs on your GPU …")
            try:
                if not cuda_works():
                    say("Your GPU needs a different PyTorch build — downloading it (one time).")
                    state["torch"] = install_torch(state["gpu"], reinstall=True, skip=state.get("torch"))
                state["cuda_ok"] = True
                MARKER.write_text(json.dumps(state))
            except Exception as e:  # noqa: BLE001 — keep the current runtime; the engine falls back to the CPU
                say(f"Couldn't repair the GPU runtime right now ({e}). Kestrel Server will use the CPU until it can; it tries again next start.")
        # A CPU runtime on a PC that has (or now has) an NVIDIA GPU: the card wasn't seen at first setup (no driver yet,
        # nvidia-smi not found) or no GPU build ran on its driver then. Try the GPU build again, once per driver version.
        if state.get("torch") == "cpu":
            gpu = has_nvidia()
            drv = driver_version() if gpu else None
            if gpu and state.get("gpu_tried") != f"{gpu}|{drv}":
                say(f"NVIDIA GPU found: {gpu} (driver {drv or '?'}). Kestrel Server is on the CPU version of PyTorch — getting the GPU version (one time, about 2.5 GB).")
                try:
                    state["torch"] = install_torch(gpu, reinstall=True)
                    state["gpu"], state["cuda_ok"] = gpu, state["torch"] != "cpu"
                    if state["torch"] == "cpu":
                        say("Your GPU driver may be too old for PyTorch. Update it from nvidia.com/drivers, then restart Kestrel Server — it tries again after a driver update.")
                except Exception as e:  # noqa: BLE001 — keep the working CPU runtime
                    say(f"Couldn't switch to the GPU right now ({e}). Kestrel Server keeps using the CPU and tries again next start.")
                    MARKER.write_text(json.dumps(state))
                    return state
                state["gpu_tried"] = f"{gpu}|{drv}"
                MARKER.write_text(json.dumps(state))
        return state
    BASE.mkdir(parents=True, exist_ok=True)
    gpu = has_nvidia()
    say("\nSetting up Kestrel Server (first run only). This downloads Python and PyTorch — about "
        + ("2.5 GB for your NVIDIA GPU" if gpu else "250 MB") + ".\n")
    if gpu:
        say(f"  NVIDIA GPU found: {gpu}")
    if not os.environ.get("LAUNCH_PYTHON"):
        make_python()
    try:
        used = install_torch(gpu)
    except RuntimeError:
        raise RuntimeError("Couldn't install PyTorch. Check your internet connection and run Kestrel Server again.") from None
    pip(*DEPS)
    state = {"ok": True, "version": VERSION, "torch": used, "gpu": gpu, "cuda_ok": True, "deps": DEPS_VERSION,
             **({"gpu_tried": f"{gpu}|{driver_version()}"} if gpu else {})}
    MARKER.write_text(json.dumps(state))
    say("\nSetup done.\n")
    return state


def run_launch(args: list[str]) -> int:
    """Command-line mode: run launch and print its output to the console Kestrel-Server.exe was started from."""
    return stream(launch_cmd(*args), lambda t, prog: print(t, end="\r" if prog else "\n", flush=True), env=child_env())


def attach_console():
    """Kestrel-Server.exe is a window app; when it's run from a terminal with arguments, print to that terminal."""
    if WIN and (sys.stdout is None or not sys.stdout.isatty()):
        import ctypes
        if ctypes.windll.kernel32.AttachConsole(-1):
            sys.stdout = sys.stderr = open("CONOUT$", "w", encoding="utf-8", buffering=1)
    if sys.stdout is None:  # no terminal at all
        sys.stdout = sys.stderr = open(os.devnull, "w")


def main():
    # Kestrel-Server.exe --background: the full app (server, keys, tunnel, sharing) with no window — for remote or always-on PCs.
    # The same after an update restarted a copy that ran with no window (it leaves a flag file for this).
    flag = BASE / "relaunch-background"
    relaunched = flag.exists()
    if relaunched:
        flag.unlink(missing_ok=True)
    if relaunched or (len(sys.argv) > 1 and sys.argv[1] in ("--background", "--no-window", "--headless")):
        os.environ["LAUNCH_NO_WINDOW"] = "1"
        import webui
        webui.main(sys.modules[__name__])
        return
    if len(sys.argv) > 1:
        attach_console()
        if sys.argv[1] in ("--version", "-V"):
            print(f"Kestrel Server {VERSION}")
            return
        try:
            setup()
            install_app()
            sys.exit(run_launch(sys.argv[1:]))
        except KeyboardInterrupt:
            pass
        except Exception as e:  # noqa: BLE001
            print(f"Something went wrong: {e}")
            sys.exit(1)
        return
    if os.environ.get("LAUNCH_CLASSIC"):  # the old Tk window, kept as a fallback
        import gui
        gui.main(sys.modules[__name__])
        return
    import webui
    webui.main(sys.modules[__name__])


if __name__ == "__main__":
    main()
