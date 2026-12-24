# .config

各種アプリケーションの設定ファイル。`setup.sh` が `~/.config/` へシンボリックリンクを張る。セットアップ方法は[トップの README](../README.md) を参照。

## ディレクトリ構成

```
.config/
├── herdr-app/         # Herdr デスクトップアプリ（普段の環境）
├── ghostty/           # ターミナルエミュレータ（以前の環境）
├── nvim/              # エディタ（詳細は nvim/README.md）
├── starship.toml      # シェルプロンプト
├── git/               # グローバル gitignore
├── gh-dash/           # GitHub の PR / Issue ダッシュボード
├── yazi/              # ターミナルのファイラー
├── karabiner/         # キー入力のカスタマイズ
├── mise/              # ランタイムのバージョン管理
└── uv/                # Python パッケージ管理
```

## [Herdr](https://herdr.dev)

エージェント向けのターミナル環境。普段はデスクトップアプリだけを使う。

### Herdr デスクトップアプリ

`herdr-app/` で管理する。Cmd キーは `keys.json` でコマンドに直接割り当てる。Ghostty の Cmd → プレフィックス変換は通らない。

| ファイル | 説明 |
|----------|------|
| `keys.json` / `settings.json` | キー割り当てと設定 |
| `layouts/mine.json` | 付属レイアウト `main` の複製。自作 mod を組み込む。見た目はすりガラス風（背景のグラデーションの上に、半透明で角の丸いカードとしてサイドバー・タブバー・ペイン・パネルを置く。端末の背景は透明）。上のタブバー（`tab-groups`）と下のステータスバー（`status-keys`）は高さ 0 にして見せない（タブの片付けとキーの受け口だけ動かす）。サイドバーは幅 248px で、Agents（`agents-groups`）だけを置く。スペースは 1 つだけ使う前提で、スペースを出す表示・作るボタン・キーは置かない（タブバーの + は `new-menu-tabs`。スペースが無いときは Cmd+T の新しいタブが作る）。Herdr 0.1.18 で確認 |

**`setup.sh` のあと、Cmd+Shift+L でレイアウトを `mine` に切り替える。** 既定の `main` のままだと、`status-keys`、`changes-gh`、`files-img`、`tab-groups`、`agents-groups`、`pane-progress`、`progress-panel`、`chrome-clock`、`toast-quiet` は動かない。

`tab-autoname` は `mine` なら自動で動く。`main` でも動かすには、`main` を表示した状態で次を 1 回だけ実行する（もう一度実行すると止まる）。記録先の `windows.json` は追跡しないので、Mac ごとに必要になる。

```sh
herdr-app do mod.open '{"name":"tab-autoname"}'
```

自作 mod（`mods/` 以下）：

| mod | 説明 |
|-----|------|
| `redpen` | Cmd+U で、Claude との会話をチャットアプリの形（Claude の返答は左、自分の発言とコメントは右の吹き出し）でポップアップに出し、返答のいくつもの段落にコメントを付けてまとめて送り返す。下の入力欄は、いつも選んでいる段落へのコメントを書く欄で、打った内容はその段落の下に吹き出しで残る。送る文は、段落ごとの引用の下にコメントを並べる。操作はキーボードだけでできる（`j` `k` で段落、Enter か `i` で書く、入力中の Cmd+Enter で書き終えて一覧に戻る、一覧での Cmd+Enter で送信、`q` か Esc で閉じる）。送っていないコメントは会話ごとの下書きとして残る |
| `tab-autoname` | Claude Code が端末タイトルに書く要約をタブ名に写す。手で付けた名前は上書きせず、空にすると自動に戻る |
| `tab-groups` | 付属 `tabs` の複製。Chrome のタブグループのようにタブをまとめて畳む。チップのクリックで畳み、右クリックで名前と色を変える。Cmd+O で表示中のタブを移す。畳むと `Cmd+数字` と `tab.next` から外れる。タブは固定幅で、名前の下の線がペインの数だけ区切られ、各ペインの状態の色になる |
| `agents-groups` | 付属 `agents` の複製。サイドバーをツリーで出す。いちばん上はタブバーの最初のタブ（master。全タブの親）で、王冠のアイコン（`crown.svg`）を付ける（master のペインは並べない）。その下にタブグループ → タブ → ペインの順に線でつないで並べる。ペインの行は、エージェントならセッション名、ブラウザは地球のアイコン（`globe.svg`）、ほかは中のプログラム（Neovim、zsh · フォルダ名）。Cmd+] / [ はこのツリーの順に全部のペインを移る（`agents-groups.next` / `.prev`）。グループの行のクリックはタブバーのチップと同じく畳む。行の右クリックで別のグループへ移す |
| `pane-progress` | 付属 `pane` の複製。ペインの見出しに、エージェントのセッションのタイトルと、Claude Code のタスクの流れ（完了数、今の作業、残りの作業）を 1 行で出す。タスクが無いときは今の動作を出す |
| `progress-panel` | 今は `mine` に置いていない（2026-12-24 にサイドバーを Agents だけにした）。置けば、サイドバーに、フォーカス中のペインの Claude Code セッションの要約（依頼・いま・次の 3 行）と、最後に送った文を出す。要約は Stop フック（`.claude/hooks/session-summary.sh`）が返答の終わるたびに Haiku に作らせる（数秒遅れる）。タスクがあればその下に並べる |
| `overview` | Cmd+Shift+O で、全タブの Claude Code セッションの要約をタブグループ別に見るポップアップ。左の列に全体の要約（何が進んでいるか）とグループの一覧（名前・件数・そのグループの要約 1 行）、右の列に左で選んでいるグループのセッションを出す。要約のあるセッションはカード（Next・Now・Ask）、まだ無いセッションは 1 行。Next が自分の番のセッションに印を付け、件数を見出しに出す。`h` `l` でグループを、`j` `k` でセッションを移り、Enter でそのタブへ行く。カードの要約は `progress-panel` と同じ Stop フックのもの。全体とグループの要約は、画面を開いたときにカードの要約が前回から変わっていれば `digest.sh` が Haiku に作らせる（10 秒ほど。`~/.claude/state/overview-digest.json` に置く）。`claude` と `jq` が要る |
| `usage-panel` | 今は `mine` に置いていない（2026-12-24 にサイドバーを Agents だけにした）。置けば、サイドバーの下に、Claude の使用量を 5 時間の枠と週の枠で出す。使った割合の棒、リセットまでの残り時間、このペースでリセットを迎えたときの割合の見込み。リセット前に上限へ届くペースなら「あと何時間で上限」を赤で出す。値は `.claude/statusline.sh` が `~/.claude/state/usage.json` に書き出したもの |
| `chrome-clock` | 今は `mine` に置いていない（2026-12-24 にサイドバーを Agents だけにした）。付属 `workspace-chrome` の複製（いちばん上の行だけ。付属の下の行（Settings と Add machine）は `mine` では外した。Settings は Cmd+, で開く）。サイドバーのロゴと名前の横に、いまの時刻を秒まで出す（24 時間表記）。秒の境目に合わせて 1 秒ごとに描き直す。幅が足りないときは時刻の右側が切れる |
| `status-keys` | 付属 `workspace-status` の複製。右パネルの Files / Changes / Issues を Cmd+Shift+E / G / I で開閉する。パネルはターミナルの右に並べて出す（幅は mine.json の weight で、main 3 対 panel 2） |
| `changes-gh` | 付属 `changes` の複製。差分を GitHub の配色にして長い行を折り返す。2026-12-08 から `mine` は下の `better-changes` を使うので、今は読み込まれない |
| `files-img` | 付属 `files` の複製。画像ファイルを画像として表示する |
| `new-menu-tabs` | 付属 `new-menu` の複製。タブバーの + で開くメニューから New space・New worktree・Open worktree の行を外し、新しいタブ（ターミナルかエージェント）だけを作る。スペースを作らせないため |
| `toast-quiet` | 付属 `toast` の複製。エージェントの完了・入力待ちの通知は Herdr の中に出さない（better-alerts の macOS の通知と二重になり、アプリ内ブラウザも隠れるため）。エラーなどほかの通知は付属と同じに出す |

ほかの人の mod（このリポジトリには入れず、`setup.sh` が手元の checkout から入れる）：

| mod | 出どころ | 説明 |
|-----|----------|------|
| `better-changes`、`better-icons` | fork `imutaroh/herdr-mods`（上流は munza/herdr-mods、Apache-2.0） | 右パネルの Changes。変更ファイルを選ぶと中央のタブに差分が出て、⋮ のメニューで左右に並べられる。stage とコミットもできる（push はしない）。`better-icons` はファイルの種類ごとのアイコン。リンクではアイコンが出ないのでコピーで入れる |
| `auto-title` | `~/repos/others/herdr-auto-title`（kryptamine/herdr-auto-title、MIT） | Cmd+Alt+T。タブ名を自動で付ける常駐プログラム（LLM を使わない）を入れるポップアップ。外すときは `~/Library/Application Support/herdr-auto-title/bin/herdr-auto-title desktop uninstall` |
| `shortcuts` | `~/repos/others/tanu-dotfiles`（tanuuuuuuu/dotfiles、ライセンス無し） | Cmd+/。キー割り当てを日本語の説明つきで一覧にし、文字で絞り込む。キーは keys.json から読む。説明は checkout の `sheet.js` に書く（書き忘れた動作は一覧の最後に「説明なし」で出る） |

`redpen` は会話ログの場所を端末のラベルから読む。ラベルは SessionStart フック（`.claude/scripts/hc-label-claude-session.sh`）が入れる。`setup.sh` は `~/.claude/settings.json` が既にあるとコピーしないので、そのときはこのフックを手で登録する。`jq` と `python3` も要る。

`.zprofile` は、Herdr の端末に漏れた Claude Code と旧 herdr の環境変数を消す。Claude Code の中から Herdr を起動すると変数が全端末に漏れ、その端末で動かす Claude Code が会話ログを保存しなくなるため。

## [Ghostty](https://ghostty.org/)

以前の環境で使っていたターミナルエミュレータ。`config` に設定を残している。

| カテゴリ | 設定内容 |
|----------|----------|
| テーマ | GitHub Dark（文字色だけコントラストを上げている） |
| フォント | Moralerspace Argon（14pt、行間 +2px） |
| 背景 | 不透明度 0.9、ぼかし 30 |
| ウィンドウ | パディング 16px、タイトルバー透明 |
| キーバインド | 左 Option は Alt として使う |

## [Neovim](https://neovim.io/)

[AstroNvim](https://astronvim.com/) をベースにカスタマイズしている。詳細は [nvim/README.md](nvim/README.md)、キー割り当ては [nvim/KEYMAPS.md](nvim/KEYMAPS.md) を参照。

## [Starship](https://starship.rs/)

シェルプロンプト。既定の設定をそのまま使っている。

## Git

`git/ignore` はグローバル gitignore で、Git が `~/.config/git/ignore` から自動で読む。機密情報（`.env`、`*.pem`、`*.key`、`credentials.json`、`service-account*.json`）の誤コミットを防ぎ、OS やエディタの生成ファイルを除外する。

## [gh-dash](https://github.com/dlvhdr/gh-dash)

GitHub の PR と Issue を一覧する TUI。`gh` の拡張機能で、Brewfile では管理できないので `setup.sh` が入れる。`gh dash` で起動する。

## [yazi](https://yazi-rs.github.io/)

ターミナルのファイラー。`y` で起動し、終了時にその場所へ `cd` する（`.zshrc` で定義）。

## [Karabiner-Elements](https://karabiner-elements.pqrs.org/)

キー入力のカスタマイズ。Bluetooth キーボードの接続中は内蔵キーボードを無効にする。`karabiner.json` には Cmd 単体で英数とかなを切り替えるルールも入れている。Claude デスクトップアプリのキーは、アプリのショートカット設定（Cmd+/）で変える。Karabiner で画面の場所を推測して移動させる方法は、ずれて誤動作したのでやめた。Cmd+H は macOS の「隠す」と重なり、アプリ側でも割り当てられない。

## [mise](https://mise.jdx.dev/)

グローバルに入れるランタイムのバージョンを管理する。Python 3.13 と Node.js の LTS。プロジェクト単位の Python は uv で管理する。

## [uv](https://docs.astral.sh/uv/)

Python のパッケージマネージャ。`python-preference = "only-managed"` で、システムの Python を使わず uv が管理する Python だけを使う。グローバルに入れる CLI ツールは `uv/uv-tools.txt` に書く。
