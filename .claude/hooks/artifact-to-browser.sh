#!/bin/bash
# PostToolUse フック（async）。Claude が Artifact を公開したら、そのページを Herdr のアプリ内ブラウザ（herdr-browser）で開く。
# 全画面表示の Claude Code はマウスを自分で受け取るので、画面のリンクを Cmd+クリックしても Herdr に届かない。
# そこで公開した時点で開く。同じ Artifact が既に開いていれば何もしない（herdr-browser add）。
# Claude Code 自身の自動オープン（普段のブラウザ）は settings.json の env の CLAUDE_CODE_ARTIFACT_AUTO_OPEN=0 で止めてある
[ -n "${HC_TERMINAL_ID:-}" ] || exit 0
browser="$HOME/.local/bin/herdr-browser"
[ -x "$browser" ] || exit 0
url="$(jq -r 'select((.tool_name == "Artifact" and .tool_input.action == "publish")
                     or (.tool_name | test("^mcp__claude-artifacts__(publish|edit)")))
              | .tool_response | tostring' \
  | grep -oE 'https://claude\.ai/(code/)?artifact/[A-Za-z0-9_-]+' | head -n 1)"
[ -n "$url" ] || exit 0
"$browser" add "$url" "$HC_TERMINAL_ID" >/dev/null 2>&1 || true
