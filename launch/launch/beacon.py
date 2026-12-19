"""Lets Kestrel Code find this Kestrel Server on the local network without an address.

Kestrel Server broadcasts a small UDP message every few seconds on port 41234, and answers "who's there?" probes on port 41235
straight away. The message only says where the API is: {"kestrel": "launch", "v": "<version>", "port": 8000, "name": "<PC>"}.
Kestrel Code turns the sender's address and the port into http://<address>:<port>/v1.
"""
from __future__ import annotations

import json
import socket
import threading
import time

ANNOUNCE_PORT = 41234
PROBE_PORT = 41235


def start(port: int, version: str) -> None:
    msg = json.dumps({"kestrel": "launch", "v": version, "port": port, "name": socket.gethostname()[:64]}).encode()

    def announce():
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        while True:
            for target in ("255.255.255.255", "127.0.0.1"):
                try:
                    s.sendto(msg, (target, ANNOUNCE_PORT))
                except OSError:
                    pass
            time.sleep(3)

    def answer():
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            s.bind(("", PROBE_PORT))
        except OSError:
            return  # another Kestrel Server on this PC already answers
        while True:
            try:
                data, addr = s.recvfrom(512)
                if data.strip() == b"kestrel?":
                    s.sendto(msg, addr)
            except OSError:
                time.sleep(1)

    threading.Thread(target=announce, daemon=True, name="launch-announce").start()
    threading.Thread(target=answer, daemon=True, name="launch-answer").start()
