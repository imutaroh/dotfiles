#!/bin/bash
# Stop フック: 会話の要約（依頼・いま・次の 3 行）を Haiku に作らせ、~/.claude/state/session-summary/<セッション ID>.json に置く。
# Herdr の mod overview（Cmd+Shift+O）がこのファイルを読んで出す。
# settings.json には async: true で登録する（要約に数秒かかるので、返答の終わりを待たせない）。
# 標準出力には何も出さない。失敗しても Claude Code を止めない（常に exit 0）。

# 自分が起動した claude からの呼び出しでは何もしない（要約の要約を作り続けないため）
[ -z "${SESSION_SUMMARY_CHILD:-}" ] || exit 0
# claude -p などの対話でない実行（エージェントが別に起こした会話）では作らない
[ "${CLAUDE_CODE_ENTRYPOINT:-cli}" = cli ] || exit 0
command -v jq >/dev/null 2>&1 || exit 0
command -v claude >/dev/null 2>&1 || exit 0

input=$(cat)
# サブエージェントの終了では作らない
[ -z "$(jq -r '.agent_id // empty' <<<"$input" 2>/dev/null)" ] || exit 0
sid=$(jq -r '.session_id // empty' <<<"$input" 2>/dev/null)
transcript=$(jq -r '.transcript_path // empty' <<<"$input" 2>/dev/null)
[ -n "$sid" ] && [ -f "$transcript" ] || exit 0

dir="$HOME/.claude/state/session-summary"
mkdir -p "$dir"
out="$dir/$sid.json"

# 会話ログの末尾から、人の発言・Claude の返答・タイトルだけを取り出す（ログは内部形式で、更新で変わることがある）
recent=$(tail -n 800 "$transcript" | jq -c -R 'fromjson? | select(.type == "user" or .type == "assistant" or .type == "ai-title")' 2>/dev/null)
texts='def text: .message.content | if type == "string" then . else (map(select(.type == "text").text) | join(" ")) end;'
title=$(jq -r 'select(.type == "ai-title") | .aiTitle // empty' <<<"$recent" | tail -n 1)
# 人の発言。ツールの結果や、システムが差し込んだ文（< で始まる）は除く
prompts=$(jq -r "$texts"' select(.type == "user" and (.isMeta | not) and (.isSidechain | not)) | text | gsub("<pasted_content[^>]*>.*?</pasted_content>"; " "; "s") | gsub("\\s+"; " ") | ltrimstr(" ") | select(length > 0 and (startswith("<") | not)) | .[0:300]' <<<"$recent" | tail -n 6)
reply=$(jq -r "$texts"' select(.type == "assistant" and (.isSidechain | not)) | text | select(length > 0) | gsub("\\s+"; " ") | .[0:800]' <<<"$recent" | tail -n 1)
[ -n "$prompts" ] || exit 0
last_prompt=$(tail -n 1 <<<"$prompts")
previous=$(jq -r '.lines // [] | .[]' "$out" 2>/dev/null)

save() {
  jq -n --arg title "$title" --arg last "$last_prompt" --arg lines "$1" \
    '{title: $title, lastPrompt: $last, lines: ($lines | split("\n") | map(select(length > 0))), at: (now | todate)}' >"$out.tmp" && mv "$out.tmp" "$out"
}
# 先に、タイトルと最後の依頼だけ更新する（要約は前のまま）
save "$previous"

system='あなたは、コーディングエージェントとの会話を、サイドバーに出す 3 行に要約する。入力は、会話のタイトル、人の最近の発言、エージェントの最後の返答、前回の要約。次の 3 行だけを日本語で出力する。各行は全角 45 文字以内。
依頼: 人がこの会話で頼んでいること（会話全体の主題）
いま: どこまで進んだか（最後の返答で分かったこと・終わったこと）
次: 人が決めること・やること。無ければ「なし」
固有名詞と識別子は入力の表記のまま使う。比喩や造語を使わず、何をしたかを普通の言葉で書く。主題が変わっていなければ「依頼:」の行は前回のまま出す。3 行以外（前置き・説明・引用符）は出力しない。'

material=$(printf '[タイトル]\n%s\n\n[人の最近の発言（古い順）]\n%s\n\n[エージェントの最後の返答]\n%s\n\n[前回の要約]\n%s\n' "$title" "$prompts" "$reply" "$previous")

# 設定・MCP・スキルを読ませず、道具も渡さず、会話ログも残さない（--setting-sources "" でフックも読まれない）。
# 何も絞らないと、MCP の道具の説明などで 1 回 20 万トークンを超えた（2026-12-09 実測。絞ると約 600 + 材料の分）。
# 90 秒で打ち切る（macOS には timeout が無い）
summary=$(cd "$dir" && printf '%s' "$material" | SESSION_SUMMARY_CHILD=1 perl -e 'alarm 90; exec @ARGV' \
  claude -p --model haiku --no-session-persistence --tools "" --setting-sources "" --strict-mcp-config --disable-slash-commands --system-prompt "$system" 2>/dev/null \
  | grep -E '^(依頼|いま|次): ' | head -n 3)
[ "$(grep -c . <<<"$summary")" -eq 3 ] && save "$summary"

# 14 日より古い要約を消す
find "$dir" -name '*.json' -mtime +14 -delete 2>/dev/null
exit 0
