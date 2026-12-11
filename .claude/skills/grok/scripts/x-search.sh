#!/bin/bash
# Grok Build の CLI（grok）に、X（旧 Twitter）の調べものを 1 回だけ頼み、答えの本文と費用を出す。
# grok は既定で ~/.claude/CLAUDE.md・rules・skills・MCP・hooks まで読み込んで xAI に送るので、
# Claude 互換と Cursor 互換の読み込みを環境変数で切り、空のフォルダで動かす。
set -euo pipefail

usage() {
    cat >&2 <<'EOF'
使い方: x-search.sh [--effort low|medium|high] [--timeout 秒] <調べたいこと>
  --effort   grok の考える深さ。既定は grok の設定のまま
  --timeout  打ち切るまでの秒数。既定 300
EOF
    exit 2
}

effort="" limit=300
while [ $# -gt 0 ]; do
    case "$1" in
        --effort) [ $# -ge 2 ] || usage; effort="$2"; shift 2 ;;
        --timeout) [ $# -ge 2 ] || usage; limit="$2"; shift 2 ;;
        -h|--help) usage ;;
        --) shift; break ;;
        -*) echo "知らない引数です: $1" >&2; usage ;;
        *) break ;;
    esac
done
[ $# -gt 0 ] || usage
[[ "$limit" =~ ^[0-9]+$ ]] || { echo "--timeout は秒数（整数）にしてください: $limit" >&2; exit 2; }
case "$effort" in ""|low|medium|high) ;; *) echo "--effort は low / medium / high のどれかにしてください: $effort" >&2; exit 2 ;; esac
query="$*"

grok_bin=$(command -v grok 2>/dev/null || echo "$HOME/.grok/bin/grok")
[ -x "$grok_bin" ] || { echo "grok がありません。curl -fsSL https://x.ai/cli/install.sh | bash で入れてください" >&2; exit 1; }
command -v jq >/dev/null 2>&1 || { echo "jq がありません" >&2; exit 1; }

prompt="X Search を使って、次のことを X（旧 Twitter）で調べてください。
- 取り上げる投稿には、投稿の URL・投稿者の @ID・投稿日時（日本時間）を付ける
- 見つからなかったことは「見つからなかった」と書き、推測で埋めない
- 答えは日本語で、最初に結論を 1〜2 行で書く

調べること: $query"

work="${TMPDIR:-/tmp}/grok-x-search"
mkdir -p "$work"
err="$work/stderr.txt"

args=(-p "$prompt" --output-format json --max-turns 8 --no-memory --no-subagents
      --disallowed-tools "run_terminal_cmd,search_replace,task")
[ -n "$effort" ] && args+=(--reasoning-effort "$effort")

set +e
out=$(cd "$work" && env \
    GROK_CLAUDE_AGENTS_ENABLED=0 GROK_CLAUDE_RULES_ENABLED=0 GROK_CLAUDE_SKILLS_ENABLED=0 \
    GROK_CLAUDE_MCPS_ENABLED=0 GROK_CLAUDE_HOOKS_ENABLED=0 \
    GROK_CURSOR_AGENTS_ENABLED=0 GROK_CURSOR_RULES_ENABLED=0 GROK_CURSOR_SKILLS_ENABLED=0 \
    GROK_CURSOR_MCPS_ENABLED=0 GROK_CURSOR_HOOKS_ENABLED=0 \
    perl -e 'alarm shift; exec @ARGV' "$limit" "$grok_bin" "${args[@]}" 2>"$err")
rc=$?
set -e

if [ "$rc" -eq 142 ]; then
    echo "grok が ${limit} 秒で終わらなかったので打ち切りました" >&2
    exit 1
fi
if [ "$rc" -ne 0 ] || ! printf '%s' "$out" | jq -e '.result' >/dev/null 2>&1; then
    echo "grok が失敗しました（終了コード $rc）。未ログインなら本人に grok login を頼んでください" >&2
    grep -v "isn't enforced" "$err" | tail -n 20 >&2 || true
    exit 1
fi

printf '%s\n' "$out" | jq -r '.result'
printf '%s\n' "$out" | jq -r '"\n(grok: \(.duration_ms / 1000 | floor) 秒・\(.total_cost_usd // 0) USD 相当・\(.usage.total_tokens // 0) トークン・session \(.sessionId))"'
