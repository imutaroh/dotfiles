#!/bin/bash
# PostToolUse（Bash）。Claude が git push で GitHub に作業ブランチを上げたら、
# pr-summary スキルで PR を作るか概要を更新するよう、Claude に伝える。
# リポジトリとブランチは push の出力から読む（cd 先がフックの cwd と違っても取れる）。
# 既定ブランチへの push、fork への push、git config claude.autoPr false のリポジトリでは何もしない。

input=$(cat)
cmd=$(jq -r '.tool_input.command // empty' <<<"$input")
grep -Eq '(^|[^[:alnum:]_-])git( +-C +[^ ]+)? +push([^[:alnum:]_-]|$)' <<<"$cmd" || exit 0
grep -q -- '--dry-run' <<<"$cmd" && exit 0
cwd=$(jq -r '.cwd // empty' <<<"$input")
[ "$(git -C "${cwd:-.}" config --get claude.autoPr 2>/dev/null)" = "false" ] && exit 0

out=$(jq -r '[.tool_response.stdout, .tool_response.stderr] | map(strings) | join("\n")' <<<"$input")
repo=$(grep -Eo '^To (https://|ssh://)?(git@)?github\.com[:/][^ ]+' <<<"$out" \
  | head -1 | sed -E 's#^To (https://|ssh://)?(git@)?github\.com[:/]##; s#\.git$##; s#/$##')
[ -n "$repo" ] || exit 0

branches=$(grep -E ' -> ' <<<"$out" | grep -Ev '\[(new tag|deleted|rejected|remote rejected)\]|\(.*rejected' \
  | sed -E 's#.* -> ([^ ]+).*#\1#; s#^refs/heads/##' | grep -v '^refs/' | sort -u)
[ -n "$branches" ] || exit 0

meta=$(gh repo view "$repo" --json isFork,defaultBranchRef 2>/dev/null) || exit 0
[ "$(jq -r .isFork <<<"$meta")" = "false" ] || exit 0
default=$(jq -r .defaultBranchRef.name <<<"$meta")

msg=""
while IFS= read -r b; do
  [ "$b" = "$default" ] && continue
  pr=$(gh pr list --repo "$repo" --head "$b" --state open --json number --jq '.[0].number // empty' 2>/dev/null)
  if [ -n "$pr" ]; then
    msg+="git push で ${repo} の ${b} を上げた。open な PR #${pr} がある。pr-summary スキルで、PR の概要を今の差分に合わせて更新する。"$'\n'
  else
    msg+="git push で ${repo} の ${b} を上げた。open な PR は無い。pr-summary スキルで Draft PR を作り、概要を書く。"$'\n'
  fi
done <<<"$branches"
[ -n "$msg" ] || exit 0

jq -n --arg m "${msg}Draft PR のアーティファクトはバックグラウンドのサブエージェントに任せ、完了を待たずに本人の作業に戻る。PR を作る手順（/ship など）の途中なら、その手順に任せてこのスキルは使わない。" \
  '{hookSpecificOutput: {hookEventName: "PostToolUse", additionalContext: $m}}'
