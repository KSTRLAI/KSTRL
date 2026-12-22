# Stand-in for Kestrel-Server.exe in the installer test: logs that it started; version 1 updates itself to version 2
# with the updater named in next.txt; otherwise it stays running like a server would.
import os, sys, time, pathlib
V = "@V@"
WORK = pathlib.Path(r"C:\stubwork")
WORK.mkdir(exist_ok=True)
log = WORK / "stub.log"
with open(log, "a") as f:
    f.write(f"v{V} started exe={sys.executable} pid={os.getpid()}\n")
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
time.sleep(600)
