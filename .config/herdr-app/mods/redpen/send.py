#!/usr/bin/env python3
"""Types the redpen message into a Claude terminal as the person, then presses Enter.

hc send holds a message while the person has unsent text in Claude's input (up to 60 s after
their last key there). Sending from redpen is the person's own action, so this types through
hc attach, the way the person's own keys arrive, and nothing is held.

Usage: send.py <terminal> <text>. Exit 9: Claude is waiting on a prompt, nothing was typed.
"""
import fcntl
import json
import os
import pty
import select
import struct
import subprocess
import sys
import termios
import time

DETACH = b"\x1c"  # ctrl+\\


def main():
    terminal, text = sys.argv[1], sys.argv[2]
    got = subprocess.run(["hc", "get", terminal, "--json"], capture_output=True, text=True)
    if got.returncode != 0:
        sys.exit(got.stderr.strip() or f"Terminal {terminal} not found.")
    info = json.loads(got.stdout)
    # Enter would answer a permission prompt or a question, so leave a blocked Claude alone (as hc send does).
    if (info.get("status") or {}).get("state") == "blocked":
        print("blocked", file=sys.stderr)
        sys.exit(9)

    # Attach at the terminal's own size, so the pane on screen is not resized.
    leader, follower = pty.openpty()
    fcntl.ioctl(follower, termios.TIOCSWINSZ, struct.pack("HHHH", info["rows"], info["cols"], 0, 0))
    attach = subprocess.Popen(
        ["hc", "attach", terminal],
        stdin=follower, stdout=follower, stderr=follower,
        start_new_session=True,
        preexec_fn=lambda: fcntl.ioctl(0, termios.TIOCSCTTY, 0),
    )
    os.close(follower)

    def drain(seconds):
        """Reads what attach prints (the screen) for a while, so it never blocks on a full pty."""
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            ready, _, _ = select.select([leader], [], [], 0.02)
            if ready:
                try:
                    os.read(leader, 65536)
                except OSError:
                    return

    try:
        drain(0.5)  # attach is ready once it has drawn the screen
        data = b"\x1b[200~" + text.encode() + b"\x1b[201~"  # bracketed paste: line breaks stay in the text
        for i in range(0, len(data), 4096):
            os.write(leader, data[i:i + 4096])
            drain(0.005)
        drain(0.3)  # let Claude take the paste before Enter
        os.write(leader, b"\r")
        drain(0.2)
        os.write(leader, DETACH)
        drain(0.2)
    finally:
        attach.kill()


if __name__ == "__main__":
    main()
