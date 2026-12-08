#!/bin/bash
# overview（Cmd+Shift+O の一覧）の上に出す「全体の要約」を Haiku に作らせ、~/.claude/state/overview-digest.json に置く。
# 呼ぶのは mod overview（main.js）。引数: <材料の署名> <グループ ID の JSON 配列> <材料の文章>
# 材料は、タブグループごとに並べた各セッションの要約（Stop フック .claude/hooks/session-summary.sh が作った 3 行）。
# 要約がまだ無いセッションは材料に入らない（タイトルだけ渡すと、Haiku が「進み具合は分からない」の行を足してくる）。
# 置くファイル: {sign, at, groups: [グループ ID], lines: ["全体: …", "次1: …", "G1: …"]}。G の番号は groups の順。
# 仕事の内容が入るので、置き場所はリポジトリの外にする。失敗したらファイルを変えずに 1 で終わる。

sign=$1 groups=$2 material=$3
[ -n "$sign" ] && [ -n "$material" ] || exit 2
# Herdr（GUI アプリ）から呼ばれると、PATH に claude のある ~/.local/bin が無い
PATH="$HOME/.local/bin:/opt/homebrew/bin:$PATH"
command -v jq >/dev/null 2>&1 || exit 1
command -v claude >/dev/null 2>&1 || exit 1
jq -e 'type == "array"' <<<"$groups" >/dev/null 2>&1 || exit 2

dir="$HOME/.claude/state"
mkdir -p "$dir"
out="$dir/overview-digest.json"

system='あなたは、並行して動いている複数のコーディングエージェントの状況を、一覧画面の上に出す短い要約にまとめる。
入力は、グループ（[G1]、[G2] … の見出し）ごとに並んだ会話の一覧。各会話にはタイトルと 3 行の要約がある。「依頼」は人が頼んでいること、「いま」はどこまで進んだか、「次」は人が決めること・やることで、「次: なし」は人の番ではないことを表す。
次の形の行だけを日本語で出力する。
全体: 全部の会話を通して、いま何が進んでいるか（全角 70 文字以内。件数は書かない）
次1: 人が最初にやるとよいこと（全角 45 文字以内。「次2」「次3」も同じ）
G1: そのグループで進んでいることと、人の番があればその内容（全角 60 文字以内。件数は書かない）
決まり:
- 「次」の行は急ぐ順に最大 3 行。どの会話のことかは、タイトルを「」で短く引いて示す。人の番が 1 つも無ければ「次1: なし」の 1 行だけにする
- G の行は、入力にあるグループごとに 1 行ずつ出す。グループの名前は書かない（画面の見出しに出ている）
- 行頭のほかに G1 などの番号を書かない
- 入力に無いことを書かない。固有名詞と識別子は入力の表記のまま使う。比喩や造語を使わず、何が起きているかを普通の言葉で書く
- これらの行以外（前置き・説明・引用符）は出力しない
出力の例（グループが 2 つのとき）:
全体: 決済 API の移行は実装が終わってテスト中。管理画面の文言の直しは確認待ち
次1: 「管理画面の文言」で、直した 3 か所の文言を確認する
次2: 「決済 API の移行」で、本番へ切り替える日を決める
G1: 決済 API の移行は実装が終わり、テストを流している。切り替える日は人が決める
G2: 文言の直しは終わり、人の確認を待っている'

# session-summary.sh と同じ絞り方: 設定・MCP・スキルを読ませず、道具も渡さず、会話ログも残さない
# （--setting-sources "" でフックも読まれない。SESSION_SUMMARY_CHILD は、それでも Stop フックが動いたときの保険）。
# 90 秒で打ち切る（macOS には timeout が無い）
lines=$(cd "$dir" && printf '%s' "$material" | SESSION_SUMMARY_CHILD=1 perl -e 'alarm 90; exec @ARGV' \
  claude -p --model haiku --no-session-persistence --tools "" --setting-sources "" --strict-mcp-config --disable-slash-commands --system-prompt "$system" 2>/dev/null \
  | grep -E '^(全体|次[1-3]|G[0-9]+): ')
grep -q '^全体: ' <<<"$lines" || exit 1

jq -n --arg sign "$sign" --argjson groups "$groups" --arg lines "$lines" \
  '{sign: $sign, at: (now | todate), groups: $groups, lines: ($lines | split("\n") | map(select(length > 0)))}' >"$out.$$" \
  && mv "$out.$$" "$out"
