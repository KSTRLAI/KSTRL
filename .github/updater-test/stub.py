# Stand-in for Kestrel-Server.exe in the updater test: logs that it started, and as version 1 updates itself to
# version 2 with the updater named in next.txt (the current one, or the one from the last release).
import os, sys, time, pathlib
V = "@V@"
WORK = pathlib.Path(r"C:\stubwork")
log = WORK / "stub.log"
with open(log, "a") as f:
    f.write(f"v{V} started exe={sys.executable} pid={os.getpid()} meipass_ok={os.path.isdir(getattr(sys, '_MEIPASS', ''))}\n")
nxt = WORK / "next.txt"
if V == "1" and nxt.exists():
    which, setup = nxt.read_text().strip().split("|")
    nxt.unlink()
    if which == "old":
        import updater_old as u
        u.run_setup(pathlib.Path(setup))
    else:
        import updater as u
        u.run_setup(pathlib.Path(setup), WORK)
    with open(log, "a") as f:
        f.write(f"v1 handed off ({which}), closing\n")
    time.sleep(0.8)
    os._exit(0)
