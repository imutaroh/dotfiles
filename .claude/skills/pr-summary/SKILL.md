---
name: pr-summary
description: GitHub に作業ブランチを push したあと、そのブランチの PR が無ければ Draft PR を作って概要を書き、あれば概要を今の差分に合わせて更新する。Draft PR には、概要を図にした PR アーティファクト（Artifacts タブの HTML）も置く。git push のあとにフック（pr-on-push.sh）が呼ぶ。「PR の概要を書いて」「PR の本文を更新して」「PR を作って」「PR にアーティファクトを付けて」でも使用。
---

# pr-summary

push したブランチの PR の本文を、いむたろがいつも出している形で書く。

`/ship` など PR を作る手順の途中なら、その手順に任せて使わない。既定ブランチ・fork・`git config claude.autoPr false` のリポジトリへの push では、フックが呼ばない。

## 材料を集める

1. 差分: `git log --oneline origin/<既定>..HEAD`、`git diff --stat origin/<既定>...HEAD`、必要な箇所の `git diff`
2. 紐づく Issue: ブランチ名の番号と、コミットの `#番号`。見つかったら本文の 1 行目を `Closes #番号` にする（そのリポジトリの過去の PR が `refs #番号` なら、それに合わせる）
3. 確かめたこと: この会話で実際に走らせたコマンドと、その結果。走らせていない確認は書かない
4. 型: リポジトリの PR テンプレート（`.github/PULL_REQUEST_TEMPLATE.md`・`.github/pull_request_template.md`・`docs/pull_request_template.md`）と、CLAUDE.md の PR の決まり
5. 題名と言語: `gh pr list --author @me --state all --limit 5 --json title` で、そのリポジトリの過去の題名（`feat:` などを付けるか、日本語か英語か）を見て合わせる

## 本文の型

テンプレートがあれば、その見出しをそのまま使って埋める。無ければ次の型にする。

```markdown
Closes #番号

（なぜ変えるかを 1〜2 文。困っていたことと、この PR で何ができるようになるか）

## 何を変えたか

- **変えた所の名前**: 何をどう変えたか。ファイル名や関数名は `コード` で書く

## 確かめたこと

- 走らせたコマンドと結果（終了コード、通った件数）
- 確かめていないことは「未確認」と書く

## 見送ったもの

- 今回やらなかった案と、やらなかった理由（無ければ節ごと消す）

🤖 Generated with [Claude Code](https://claude.com/claude-code)
```

- 変更が小さければ、見出しを使わず箇条書きと「確かめたこと:」の 1 行でよい
- マージ後に人が手でやること、マージで何が起きるか（本番に出る、など）があれば、最後に太字の 1 文か「注意」の節で書く
- 根拠の一覧など長い補足は `<details><summary>中身が分かる見出し</summary>` に入れる

## 書き方

- 題名は「何をどうする」を 1 文で。体言止めにせず、動詞で終える（例: 「休憩モードを足す（作業を測らず、休憩だけを始められる）」）
- 数字は、何を数えたものかを同じ文の中に書く（「11 行減って 6 行増えた」）
- 宣伝の言葉（大幅に、劇的に、シームレスに）と、根拠の無い「改善」は書かない
- 公開リポジトリでは、社名・人名・非公開のリポジトリ名を書かない。書く前に本文を検索して確かめる
- 秘密情報（トークン、鍵、社内の URL）が本文に無いことを確かめる

## 出す

本文は `.claude/tmp/pr-body.md` に書いてから渡す（引数に長い文字列を詰めない）。

- PR が無い: `gh pr create --draft --title "<題名>" --body-file .claude/tmp/pr-body.md`
- PR がある: 今の本文を `gh pr view <番号> --json body -q .body` で読み、それを土台にする。新しいコミットの分を足し、事実と食い違う行だけを直す。人が書いた行は消さない。`gh pr edit <番号> --body-file .claude/tmp/pr-body.md`

## アーティファクトを置く（Draft PR だけ）

PR の画面の Artifacts タブに、概要を図にした HTML を 1 本置く。Draft でない PR と、`gh extension list` に `gh pr-artifact` が無いときは置かない（無いときは「`gh extension install github/gh-pr-artifact` で入る」と 1 行伝える）。CLI の使い方は `gh-pr-artifact` スキルに従う。

1. `simple-artifact` スキルの決まり 1〜4（文章を抑える、中身の形に合わせた図、補足は `<details>`、明るい地だけ）で、`.claude/tmp/pr-summary.html` を 1 ファイルで書く。主役は「何が変わったか」の図（変更前と変更後、データや処理の流れ、触ったファイルの関係など）
2. Artifacts タブの枠の中では次のとおりに動くので、それに合わせる（2026-12-21 に実際の PR で確かめた）
   - 外への通信は止まる。外部の画像・CSS・フォントは出ない。画像とフォントは data URI で埋める
   - `<script>` 要素は動かない。開閉は `<details>`、ほかは CSS だけで作る
   - 枠の幅は見る人のウィンドウで変わる。幅は % と `max-width` で決める
   - 1 本 16 MiB 未満
3. `gh pr-artifact publish <番号> --repo <owner/repo> --name pr-summary --body-file .claude/tmp/pr-summary.html`。同じ名前なら新しい版になり、本数は増えない。短い間に何度も書くと止められるので、1 回の push で 1 回だけ置く

見る人は、GitHub の Feature preview で「Pull request artifacts」を On にしていないとタブが出ない。HTML は最初ソースで表示され、枠の左上のボタンでプレビューに切り替えると図が出る（2026-12-22 に確認）。

## 伝える

PR の URL、作ったか更新したか、アーティファクトを置いたか（置かなかったならその理由）を 1〜2 行で伝える。
