---
name: daily
description: Obsidian の Daily ノートに、その日やったことを AI が調べて書くスキル。Slack・Notion・Linear・GitHub・Google カレンダー・Claude Code の会話履歴を読み、「AI 追記：今日やったこと」の節として、終わったことと途中のことに分けて書く。今日の分に加えて、直近 7 日で節が無い日も古い順に埋める。本人が書いた部分は書き換えない。外部サービスは読むだけ。「/daily」「日報書いて」「今日やったことをまとめて」「Daily に作業ログを書いて」で使用。
---

# daily

1 日の終わりに呼ばれ、その日やったことを記録から拾って Daily ノートに書く。書くのは AI の節だけで、本人が書いた部分には触らない。外部サービスには何も書き込まない。

## 場所と目印

- Vault と Daily のフォルダは `~/dotfiles/bin/obsidian-daily-note.sh` と同じ決め方にする。Vault は `~/repos/imutaroh/ObsidianImus`、フォルダは Vault の `.obsidian/daily-notes.json` の `folder`（空なら `Private/Journals`）。ファイル名は `YYYY-MM-DD.md`
- AI の節の目印は、行頭が `# AI 追記：今日やったこと` の見出し。見出しの後ろの括弧（時刻）は変わるので、前方一致で探す。目印の文字は変えない（変えると、既にある節を見つけられず二重に書く）
- 日の区切りは日本時間（JST）の 0:00〜24:00

## 手順

### 1. 書く日を決める

`date +%F` で今日を取り、今日と、その前の 7 日を並べる。次のどれかに当たる日が対象。

- 今日（節が既にあれば、調べ直して置き換える）
- Daily のファイルが無い日
- ファイルはあるが目印の見出しが無い日（launchd が作った 0 バイトのファイルも含む）

過去の日で節が既にあるものは対象にしない。対象の日を古い順に並べ、最初に一覧を 1 行で見せてから始める。引数で日付や「今日は書かない」などの指定があれば、それに従う。

### 2. 調べる（読むだけ）

GitHub・Slack・Linear・カレンダー・会話履歴は、数日分をまとめて集めてよい。Notion だけは 1 日ずつ引く（まとめて引くと上限の 50 件で切れる）。どの日の出来事かは 1 件ずつ時刻で決める。

- **その日に起きたことで拾う。** PR の作成・マージ・レビュー、メッセージの投稿、ページの作成のように、時刻がその日のものを拾う。「最終更新がその日以降」で拾ったものは、後日の更新が混ざるので、作成・完了・マージの時刻を見て日を決め直す
- **時刻は JST に直してから日を決める。** GitHub・Linear・Notion・会話履歴の時刻は UTC で返る
- **1 つの出どころが使えなくても止まらない。** 接続が無い・エラーになるものは飛ばし、最後の報告と節の先頭の 1 行に、見られなかった出どころを書く

| 出どころ | 読み方 |
|---|---|
| GitHub | 下のコマンド。自分の PR（作成・マージ）、レビューした PR、作った Issue、その日のイベント |
| Slack | `slack_search_public` に `filters: "from:<@自分のID> on:YYYY-MM-DD"`、`sort: "timestamp"`、`include_context: false`。1 回 20 件までなので cursor で最後まで読む。自分の ID はツールの説明文に出ている。流れが要るスレッドだけ `slack_read_thread` で読む |
| Notion | `notion-search` で 1 日ずつ 2 回引く。1 回目は `filters` に `edited_by_user_ids: ["me"]` と `last_edited_date_range`、`sort: "last_edited"`。2 回目は `created_by_user_ids: ["me"]` と `created_date_range`、`sort: "created"`。範囲は前日〜その日（翌日まで広げると、隣の日の結果で上限が埋まる）、`page_size: 50`、`max_highlight_length: 0`。返った時刻を JST に直してその日のものだけ残す。新しい順なので、50 件ちょうどで切れても失うのは古いほう。そのときは一覧の一番古い時刻より前は見られていないと報告に書く。データベースの行を一括で作った日は、その行で上限が埋まるので、行は「◯◯に N 件」の 1 項目にまとめる |
| Linear | 接続されている Linear のサーバーすべてで `list_issues`。`assignee: "me"` と `creator: "me"` を別々に、`fields` に `createdAt`・`startedAt`・`completedAt` を入れて取り、その時刻で日を決める |
| Google カレンダー | `list_events` に `startTime` / `endTime`（オフセット無しのローカル時刻）と `timeZone: "Asia/Tokyo"`。辞退した予定は載せない |
| Claude Code の会話履歴 | 下のコマンド。本人の発言だけを抜き、どのフォルダで何を頼んだかを見る |

Slack の非公開チャンネルと DM は読まない（`slack_search_public_and_private` は本人の同意が要る）。本人が「非公開も見て」と言ったときだけ使う。

GitHub（`D` は対象の日）:

```bash
D=2026-01-15; R="${D}T00:00:00+09:00..${D}T23:59:59+09:00"
gh search prs --author @me --created "$R" --limit 100 --json repository,number,title,url,state,isDraft,closedAt
gh search prs --author @me --merged-at "$R" --limit 100 --json repository,number,title,url,closedAt
gh search prs --reviewed-by @me --updated ">=$D" --limit 100 --json repository,number,title,url,author,state
gh search issues --author @me --created "$R" --limit 100 --json repository,number,title,url,state
# その日のイベント（push・レビュー・コメント・マージ）。時刻は UTC。新しい順に 300 件までしか返らない
gh api "/users/$(gh api user --jq .login)/events?per_page=100" --paginate \
  --jq '.[] | [.created_at, .type, .repo.name, (.payload.action // ""), (.payload.pull_request.number // .payload.issue.number // ""), (.payload.review.state // "")] | @tsv'
```

レビューした PR は検索では日が決まらないので、イベント（`PullRequestReviewEvent`）の時刻で日を決める。

Claude Code の会話履歴（`D` の日の本人の発言を、時刻・フォルダ・冒頭 160 字で出す）:

```bash
D=2026-01-15
find ~/.claude/projects -name '*.jsonl' -not -path '*/subagents/*' -newermt "$D 00:00:00" -print0 |
  xargs -0 jq -r --arg day "$D" '
    select(.type == "user" and (.isSidechain | not) and (.isMeta | not) and .timestamp != null)
    | (.timestamp | sub("\\.[0-9]+Z$"; "Z") | fromdateiso8601 + 32400) as $jst
    | select(($jst | strftime("%Y-%m-%d")) == $day)
    | (.message.content | if type == "string" then . else (map(select(.type == "text").text) | join(" ")) end) as $t
    | select($t != "" and ($t | startswith("<") | not))
    | [($jst | strftime("%H:%M")), .cwd, ($t | gsub("\\s+"; " ") | .[0:160])] | @tsv' 2>/dev/null | sort
```

今動いているこの会話と、サブエージェントの会話は作業ログに入れない。会話履歴は「何に取り組んだか」を知る手がかりで、結果（マージした・返事が来た）は GitHub や Slack の記録で確かめる。

### 3. まとめる

- **案件ごとに 1 項目にまとめる。** 同じ案件の PR・Slack・会話は 1 つにし、出来事を時刻順に並べるだけにしない。雑談・挨拶・リアクションだけの投稿は載せない
- **状態は、その日の終わりの時点で決める。** 翌日にマージした PR は、その日の節では「途中」。後日どうなったかは書かない（その日の節に出る）
- **記録にあることだけを書く。** Daily の ✅ や本人のメモは、項目の呼び名を合わせるためだけに使い、やったことの根拠にしない。確かめられないことは書かない
- **会話履歴にしか無いことは、そう書く。** Claude に頼んだだけで、PR・投稿・ページなどの記録が見つからない項目は、行の末尾に「（会話の記録のみ）」を付ける。「終わった」に入れてよいのは、会話の中で本人が終わったと言っているものだけで、それ以外は「途中」に入れる
- **自分のリポジトリへの直接の push は `git log` で確かめる。** PR を通さない変更（dotfiles など）は、手元の clone で `git log origin/main --since --until` を見て、その日のコミットの件名から書く。会話の依頼文だけで「足した」「消した」と書かない
- **呼び名は本人の言葉に合わせる。** Daily の「今日やること」に同じ案件があれば、その書き方を使う
- **数字と相手を具体的に書く。**「PR 2 本を Approve」「◯◯さんに確認依頼 → 返事待ち」のように、何を何件、誰に、まで書く
- **一括の操作は 1 項目にまとめる。** 同じ時間帯に大量に作られた・完了になったもの（Issue の移行や取り込み）は、1 件ずつ並べず「◯◯に Issue を 40 件作成」のように件数で書く。取り込みで付いた「完了」は、その日の仕事として数えない
- 1 項目は、やったこと 1〜3 行とリンク 1〜3 本。リンクは裸の URL で 1 行に 1 本

### 4. 書く

節の形（見出しの絵文字と順番は固定。当てはまるものが無い小見出しは省く）:

```markdown
---

# AI 追記：今日やったこと（17:40 時点）

Claude が記録（GitHub・Slack・Notion・Linear・カレンダー・Claude Code の会話）から拾ったもの。

## ✅ 終わった

- 検索 API のタイムアウトを直す
  - 原因だった再試行の設定を直してマージ、依頼者に報告
  - https://github.com/example/repo/pull/123

## ⚠️ 途中・返事待ち

- 夜間バッチの件数が少ない件
  - 実データで確認（当日 120 行、普段は 400〜500 行）
  - 担当者に確認依頼 → 返事待ち
  - https://example.slack.com/archives/C000000/p0000000000000000

## 🗓 カレンダーの予定

- 10:00〜11:00 週次の定例
- 12:00〜13:00 ランチ
```

- 見出しの括弧は、今日の分なら `（HH:MM 時点）`、過去の日を埋めるときは `（M/D HH:MM に後から記入）`
- 説明の 1 行には、実際に読めた出どころを並べる。エラーや未接続で読めなかったものは「◯◯は読めず」、読めたが 0 件だったものは「◯◯はこの日の記録なし」と書き分ける
- 何も見つからなかった日も節は書く。説明の 1 行の下に「記録なし。」とだけ書く（節が無いと、次に呼ばれたときにまた調べ直す）
- 「カレンダーの予定」は時刻と名前だけ。出たかどうかは記録から分からないので、出たとは書かない。成果のあった会議は、上の項目にも書く

書き方は 2 通りだけ。1 日ずつ、書く直前にファイルを読み直す（本人が編集中のことがある）。

1. **節が無い日**: ファイルの末尾に、空行・`---`・空行・節を足す。ファイルが無ければ `DAILY_DATE=<日> ~/dotfiles/bin/obsidian-daily-note.sh` で先に作る（Vault のテンプレから作られる）。0 バイトのファイルには `---` を付けず、節だけを書く
2. **節がある日（今日の書き直し）**: 目印の見出しから、次の `# ` の見出しの手前（無ければファイルの末尾）までを置き換える。その外は 1 文字も変えない

書く前のファイルを一時フォルダに写しておき、書いた後に `diff` で、節の外が変わっていないことを確かめる（足した `---` と節だけが差に出る）。違っていたら写しから戻して、本人に伝える。

### 5. 報告する

日ごとに 1 行の表（日付・終わった件数・途中の件数・主な項目）で返す。読めなかった出どころ、Slack の非公開チャンネルと DM は見ていないこと、対象にしなかった日（節が既にある日）も書く。

## しないこと

- 外部サービスに書き込まない。使うのは検索・一覧・取得のツールだけで、send・create・update・save・delete の付くツールと `gh` の書き込み（コメント・マージ・編集）は呼ばない
- 本人が書いた部分を直さない。誤字や ✅ の付け忘れに気づいても、報告に書くだけにする
- 過去の日の、既にある AI の節を書き換えない。直したいと言われた日だけ直す
- 認証コード・メールアドレス・トークン・パスワードを Daily に写さない（Slack の投稿や会話履歴に混ざっていることがある）
- Daily の中身を、Vault の外（このリポジトリ・PR・Slack）に写さない
- Vault で `git add` / `git commit` をしない
