#!/usr/bin/env python3
"""Print the recent replies from a Claude Code transcript (JSONL) as JSON.

A reply is an assistant message with a text block (lines sharing a message.id are joined).
Subagent messages (isSidechain) and API error pseudo-messages are skipped.
Output: {"replies": [{"id", "timestamp", "text"}, ...]} oldest first, at most LIMIT of the newest.
Exits with code 3 when the transcript does not exist. Prints {"replies": []} when there is no reply yet.
"""
import json
import sys

LIMIT = 30


def recent_replies(lines, limit=LIMIT):
    replies = []
    for line in lines:
        if '"assistant"' not in line:  # Skip through large transcripts quickly
            continue
        try:
            entry = json.loads(line)
        except ValueError:
            continue
        if entry.get("type") != "assistant" or entry.get("isSidechain") or entry.get("isApiErrorMessage"):
            continue
        message = entry.get("message") or {}
        content = message.get("content")
        if not isinstance(content, list):
            continue
        found = [b.get("text", "") for b in content if isinstance(b, dict) and b.get("type") == "text"]
        found = [t for t in found if t.strip()]
        if not found:
            continue
        if replies and replies[-1]["id"] == message.get("id"):
            replies[-1]["texts"] += found
        else:
            replies.append({"id": message.get("id"), "texts": found})
        replies[-1]["timestamp"] = entry.get("timestamp")
    return [{"id": r["id"], "timestamp": r["timestamp"], "text": "\n\n".join(r["texts"])} for r in replies[-limit:]]


def main():
    try:
        with open(sys.argv[1], encoding="utf-8", errors="replace") as f:
            print(json.dumps({"replies": recent_replies(f)}, ensure_ascii=False))
    except FileNotFoundError:
        print(f"no transcript: {sys.argv[1]}", file=sys.stderr)
        return 3
    return 0


if __name__ == "__main__":
    sys.exit(main())
