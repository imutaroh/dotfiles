---
name: web
description: Web サイトや、書いた HTML / Markdown を、Herdr のアプリ内ブラウザ（web コマンド）でユーザーに見せるスキル。URL を横に開くとき、図・表・比較・設計の説明など端末の文字より 1 枚のページのほうが分かりやすいものを見せるときに使う。「web で開いて」「ブラウザで見せて」「横に出して」「HTML で見せて」「ページにして」「図にして見せて」「このサイト見せて」で使用。claude.ai の Artifact とは別物で、ユーザーが Artifact と言わない限りこちらを使う（公開した Artifact はフックが同じブラウザで自動で開く）。
---

# web

`web <URL か ファイル>` は、Herdr のアプリ内ブラウザ（herdr-browser。本物の Chromium）の列に、そのページを開く。リンクのクリック・スクロール・文字の選択・JavaScript がそのまま動く。

## 開き方

```sh
web https://example.com      # サイト
web .claude/tmp/auth-flow.html   # 手元の HTML（相対パス・~ 可）
web notes.md                 # Markdown は HTML に変換して開く（表・コード・```mermaid の図も描く）
```

- ブラウザは、実行したターミナルの Herdr のタブ専用。別のタブに切り替えると列ごと隠れ、戻ると出る
- ファイルを書き直したら、もう一度 `web <同じファイル>` を実行する。タブは増えず、読み込み直す
- 列の出し入れは `Cmd+Shift+B`。端末から `Cmd+L` で列に入り、`Cmd+H` で端末へ戻る。ブラウザの中は `Cmd+T` / `Cmd+W` / `Cmd+L` / `Cmd+R` / `Cmd+[` `Cmd+]` / `Cmd+1〜9` が Chrome と同じに効き、入力欄の外では `j` `k`（スクロール）・`d` `u`（半画面）・`gg` `G`（先頭・末尾）が効く
- 右クリックのメニューで、リンクのアドレス・選んだ文字・ページのアドレスをコピーできる
- `web: herdr-browser が無い` と出たら、ファイルのパスを伝えて止める
- 状態は `herdr-browser status`（JSON。`shown` が列に出ているか、`tabs` が開いているページ）

## 書き方（手元のページを作るとき）

- 置き場所は、作業中のプロジェクトの `.claude/tmp/`（無ければ作る）。ファイル名は中身が分かる英小文字とハイフン（例 `auth-flow.html`）
- CSS は `<style>` に書く。画像は HTML と同じフォルダに置き、相対パスで参照する。画像を使うページは、ページごとにフォルダを作ってまとめる
- 列は画面の半分ほどの幅。本文は 1 段組みにし、固定の広い幅を指定しない
- HTML に mermaid の図を描くときは、`<pre class="mermaid">` に書き、ページの最後に次の 1 行を置く（Markdown では要らない。`web` が足す）
  `<script type="module">import m from "https://cdn.jsdelivr.net/npm/mermaid@11.17.2/dist/mermaid.esm.min.mjs"; m.initialize({startOnLoad: true});</script>`
- `window.claude.*` など、claude.ai の Artifact でしか動かない機能は動かない

## 中身の決まり

決まりの本体は `simple-artifact` スキルにあるので、ページを書く前に読む。本物のブラウザなので、ツールチップ・トグル・リンクも含めて、決まり 1〜6 をそのまま当てはめる。

見せる前に、`simple-artifact` の `scripts/shot.sh <ページ.html>` で画像にし、Read で開いて崩れを直してから `web` で開く。

## 開いたあと

- 何を開いたか、URL かファイルのパスと一緒に 1〜2 行で伝える。ページの中身を端末に繰り返さない
- ページやタブは閉じない。閉じるのはユーザーが頼んだときだけ
