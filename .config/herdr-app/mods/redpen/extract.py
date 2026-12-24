#!/usr/bin/env python3
"""Print the recent conversation from a Claude Code transcript (JSONL) as JSON.

Output: {"items": [{"role": "user" | "assistant", "id", "timestamp", "text"}, ...]} oldest first:
the newest LIMIT replies and the prompts between them.
A reply is an assistant message with a text block (lines sharing a message.id are joined).
A prompt is what the person typed: tool results, meta lines and lines that start with a tag are skipped,
and the <pasted_content> wrapper is removed.
Subagent messages (isSidechain) and API error pseudo-messages are skipped.
Exits with code 3 when the transcript does not exist. Prints {"items": []} when there is nothing yet.
"""
import json
import re
import sys

LIMIT = 30
PASTED = re.compile(r"</?pasted_content[^>]*>\n?")


def texts_of(content):
    if isinstance(content, str):
        return [content]
    if isinstance(content, list):
        return [b.get("text", "") for b in content if isinstance(b, dict) and b.get("type") == "text"]
    return []


def conversation(lines, limit=LIMIT):
    items = []
    for line in lines:
        if '"assistant"' not in line and '"user"' not in line:  # Skip through large transcripts quickly
            continue
        try:
            entry = json.loads(line)
        except ValueError:
            continue
        kind = entry.get("type")
        if kind not in ("user", "assistant") or entry.get("isSidechain"):
            continue
        message = entry.get("message") or {}
        if kind == "assistant":
            if entry.get("isApiErrorMessage"):
                continue
            found = [t for t in texts_of(message.get("content")) if t.strip()]
            if not found:
                continue
            if items and items[-1]["role"] == "assistant" and items[-1]["id"] == message.get("id"):
                items[-1]["texts"] += found
            else:
                items.append({"role": "assistant", "id": message.get("id"), "texts": found})
            items[-1]["timestamp"] = entry.get("timestamp")
        else:
            if entry.get("isMeta") or entry.get("isCompactSummary"):
                continue
            found = [PASTED.sub("", t).strip() for t in texts_of(message.get("content"))]
            found = [t for t in found if t and not t.startswith(("<", "[Request interrupted"))]
            if found:
                items.append({"role": "user", "id": entry.get("uuid"), "texts": found, "timestamp": entry.get("timestamp")})
    replies = [n for n, item in enumerate(items) if item["role"] == "assistant"]
    start = replies[-limit] if len(replies) > limit else 0
    # Include the prompt that led to the first reply shown
    if start > 0 and items[start - 1]["role"] == "user":
        start -= 1
    return [{"role": i["role"], "id": i["id"], "timestamp": i["timestamp"], "text": "\n\n".join(i["texts"])} for i in items[start:]]


def main():
    try:
        with open(sys.argv[1], encoding="utf-8", errors="replace") as f:
            print(json.dumps({"items": conversation(f)}, ensure_ascii=False))
    except FileNotFoundError:
        print(f"no transcript: {sys.argv[1]}", file=sys.stderr)
        return 3
    return 0


if __name__ == "__main__":
    sys.exit(main())
