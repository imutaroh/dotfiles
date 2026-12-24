# dotfiles

macOS 用の個人設定ファイル管理リポジトリ。
全体の構成は README.md、各ディレクトリの詳細はその中の README を参照。

## 管理方式

- `setup.sh` でシンボリックリンクを作成して各設定ファイルを適用する
- `.config/` 以下はミラーリング方式（実際の配置場所と同じ構造）で管理
- `~/.claude/` 自体は実ディレクトリで、`CLAUDE.md` / `skills` / `scripts` / `statusline.sh` / `statusline-preview.sh` / `themes` / `hooks/play-sound.sh` / `sounds/*.wav` / `output-styles/15sai.md` が `setup.sh` の張る dotfiles へのシンボリックリンク
- `.claude/agents/` はサブエージェント。`setup.sh` が `~/.claude/agents/` へ 1 ファイルずつリンクする（今は `refuter.md` / `Explore.md` / `dbt-reviewer.md` / `log-reader.md` / `master.md`）。ディレクトリごとにはリンクしない
- `.claude/CLAUDE.md`（ユーザーレベルの指示書）は私的な内容を含むので gitignore 対象。実体は remote の無いローカル Git リポジトリ `~/dotfiles-private` にあり、ここからシンボリックリンクで参照する。編集はリンク先に対して行い、ブランチもそのリポジトリで切る。`setup.sh` はこのリンクを作らず、実体があるときだけ `~/.claude/CLAUDE.md` と `~/.codex/AGENTS.md` を張る
- `settings.json` は symlink 不可（`claude doctor` 等が実ファイルに置き換えるため）。`./sync-settings.sh` で実環境 → dotfiles へ明示的に取り込む。公開用に一部を除いて取り込むので、追跡版は実環境と一致しない（除く項目はスクリプトの先頭に書いてある）。`.claude/settings.json` を直接編集しない
- `.claude/mods/image-view-bytes/` は `~/.claude/settings.json` の `env` にある `CLAUDE_CODE_PLUGIN_DIRS` で読み込む（symlink にしない）。起動中のセッションには効かず、次に起動したセッションから効く。元の `image-view@claude-image-view` は無効にして併用しない
- `settings.json` の `env` の `CLAUDE_CODE_WEB_SEARCH_MODEL` は、Web 検索と結果の要約を動かすモデル。MCP イベントは常時は有効にせず、使うときだけ `.zshrc` の `claude-events` で起動する
- 右パネルの Issues は、fork `imutaroh/herdr-github-panels`（実体は `~/repos/imutaroh/herdr-github-panels`）の mod。`setup.sh` が checkout の `mods/issues` をフォルダごとリンクする（checkout が無ければ張らない）。`mine.json` の `panel-body`、`status-keys` の `PANELS`、`tab-groups` の `PANEL_BUTTONS` が参照する。Projects のパネルは作ったが、見にくいので 2026-11-09 に外した
- エージェントの done / blocked を macOS の通知で出すのは、fork `imutaroh/herdr-mods`（実体は `~/repos/imutaroh/herdr-mods`、`mine` ブランチ）の mod `better-alerts`。`setup.sh` が checkout の `better-alerts/mods/better-alerts` をフォルダごとリンクし、通知用のアプリ（`bin/HerdrAlerts.app`。追跡しない）が無ければビルドする（`swiftc` が要る）。`mine.json` の `floating` が読み込む。見ている時も done を鳴らす設定（`alerts.done_in_view`）は `mine` ブランチの `mod.json` に入れてある
- `~/.local/bin/node` は mise の node の shim へのリンクで、`setup.sh` が張る。Herdr アプリなどの GUI アプリは、対話しないログインシェルの PATH でコマンドを探す。そこには `.zshrc` が足す mise の PATH が無いので、何もしないと Homebrew の node が先に見つかり、それが壊れると node を使う mod（`html-viewer`）が動かない。`~/.local/bin` は `.zprofile` で Homebrew より前にあるので、ここに置いて先に見つけさせる。アプリの再起動は要らない
- アプリ内ブラウザは tanuuuuuuu/dotfiles の `herdr-browser`（Electron の窓を、タブの中のペインに重ねる）。ライセンスが無く再配布できないので、`~/repos/others/tanu-dotfiles` の checkout（`imutaro-pane` ブランチ。もとはレイアウトの列に重ねる作りで、それをペインに変えたもの。キーボードでの出入り（Cmd+L / Cmd+H）・Vimium 風のスクロールキー・ソケットでの受け付け・10 分見ていないタブを眠らせる仕組み・右クリックのメニュー（リンクのアドレスをコピーなど）も足してある。列のままの版は `imutaro-local` ブランチ）の `herdr-browser/install.sh`（`setup.sh` が呼ぶ）が Electron と mod `browser-pane` / `browser-link` を入れ、`setup.sh` が `~/.local/bin/herdr-browser` をリンクする。mod は本体を、install.sh が `mods/browser-pane/bin/` に置くリンクから呼ぶ。使い方は `web <URL かファイル>`（`bin/web`。.md は HTML に変換して開く。中身は `herdr-browser open`）。`b` は、打ったターミナルのペインをブラウザに置き換える（`bin/b`。そのシェルは終わる。引数があればそのページを開く。Claude Code などから呼ばれたときは置き換えず、`web` と同じ動き）。公開した Artifact は `.claude/hooks/artifact-to-browser.sh`（PostToolUse）がここで開くので、Claude Code 自身の自動オープンは env の `CLAUDE_CODE_ARTIFACT_AUTO_OPEN=0` で止めてある。ブラウザのペインは開いたターミナルのタブに右分割で作られ、ほかのペインと同じに分割・入れ替え・ズーム・閉じるが効く。`Cmd+Shift+B`（`status-keys` の `browser` コマンド）で出し入れ、端末から Cmd+L で入り、ブラウザの中では Cmd+H / Cmd+L で左右のペインへ移る（右に無ければ留まる）。端末の URL は Cmd+クリックでここに開く（ペインが無ければ作り、あればタブが増える）。Claude Code の画面（`tui: fullscreen`）ではクリックを Claude Code 自身が受け取り、Herdr の `browser-link` には届かないので、`~/.claude/settings.json` の env に `BROWSER=web` を入れて、Claude Code が開くリンクもここへ向けてある（Claude Code から起動したコマンドにも引き継がれる）
- Codex 側（`.codex/` と `setup-codex-skills.py`）の管理方式は `.claude/rules/codex.md` に分けてある。該当ファイルを触るときに読み込まれる
- `.claude/settings.local.json` はこのリポジトリ固有の設定として使える（gitignore 対象でコミットされない・設定の優先順位は user < project < local）
- `launchd/*.plist` は常駐エージェント定義。`setup.sh` が `__HOME__` を置き換えて `~/Library/LaunchAgents/` へコピーし `launchctl bootstrap` でロードする（symlink ではなくコピー）。実行するファイルが無いジョブは登録しない
- `bin/obsidian-daily-note.sh` は Obsidian の daily ノート（Vault `~/repos/imutaroh/ObsidianImus` の `Private/Journals/YYYY-MM-DD.md`）を、無ければ Vault のテンプレ（`_Meta/Templates/日報.md`）から作る。`launchd/com.imutaro.obsidian-daily-note.plist` が毎日 0:05 とログイン時に呼ぶ（Mac が止まっていた日は復帰時に今日の分だけ作る）。既にあるノートは上書きしない。保存先とテンプレは Vault の `.obsidian/daily-notes.json` に従い、空なら上の既定値を使う。テンプレの `{{date}}` などの変数は展開しない。ログは `~/Library/Logs/obsidian-daily-note.log`
- Git の名前とメールは `~/.gitconfig.local` に置き、追跡しない
- `setup.sh` は既存の実ファイルや実ディレクトリを消さず、`~/.dotfiles-backup/<日時>/` へ退避してからリンクする

## 作業の進め方と確認

- `~/dotfiles` の main の作業ツリーは、複数の Claude が同時に作業場所にしている。`git switch` せず、`origin/main` から `.claude/worktrees/<名前>` に worktree を切って直す。`~/.claude/` のリンク先は main なので、worktree の変更は PR のマージと `~/dotfiles` での `git pull --ff-only` まで実環境に効かない
- main に自分の作業でない未コミットの変更があれば、PR に混ぜずに本人へ確認する
- 変更後の確認（読み取りのみ）。確認コマンドの正本はここだけで、`/verify` やグローバルの CLAUDE.md はここを指す。リポジトリ直下（worktree で作業中ならその worktree）で走らせ、終了コード 0 が合格。着手前にも走らせて基準を取り、自分の変更で増えた NG だけ直す。もとからある NG は直さず報告する
  - `./sync-settings.sh --check`: 実環境の `settings.json` と追跡版の差分
  - `git ls-files -z '*.sh' bin/vid2text | xargs -0 shellcheck -S warning -e SC2034`: シェルスクリプトの警告以上。未使用変数（SC2034）だけ除く
  - `claude plugin validate .claude/skills`: スキルの frontmatter。YAML が壊れていると 1 で終わる
  - `(rc=0; for m in .claude/mods/*/; do claude plugin test "$m" && claude plugin validate "$m" || rc=1; done; exit $rc)`: mod のテストとマニフェスト
  - Codex の点検（`python3 setup-codex-skills.py --check`・`bash .codex/scripts/check-parity.sh --quick`）は、Claude Code だけで運用しているあいだは走らせない。ファイルは残してある
  - 上の確認を `/goal <条件>` の終わりの条件にするとき: judge（条件を満たしたかを毎ターン判定する別のモデル）は会話しか読まず、コマンドもファイルも見ないので、条件は Claude の出力で証明できる形にする（例:「変更後の確認を全部走らせ、各コマンドの終了コード 0 を出力に出す」）
- `.claude/hooks/block-main-edit.sh` が、git リポジトリの main / master の作業ツリーでの Edit / Write を止める（gitignore されたパスと、`git config --local claude.allowMainEdit true` を入れたリポジトリは通す。Obsidian Vault に設定済み）。`~/.claude/skills` などのリンク先は main なので、そこを直すときも worktree で直す
- 予定タスクの見直し: 長く回しているセッションでは、区切りで `/tasks` を開く。そのセッションの予定と `/loop` が出る。繰り返しはセッションが動いているあいだ最大 30 日残る。止めたはずのものや、期限の切れたものが残っていたら消す
- PR は `/ship`（コミット → push → PR → `/code-review` → watch）か `/steward`（開いてある PR の watch だけ）で出してよい。このリポジトリは公開なので、`/ship` は未コミットの変更をコミットしない。worktree（`.claude/worktrees/<名前>`）のブランチで先にコミットしてから `/ship` する。`/ship` の前に上の確認を通す。watch の間はセッションを開いたまま前面に置き、ブランチを切り替えない（Esc・`/clear`・ブランチ切り替えで終わる。止めるときは `/ship stop`）。auto-merge は有効にしない。マージは本人がやる
- いつ `/verify`・refuter・`/ship` を使うかの例は [.claude/README.md](.claude/README.md) の「いつ何を使うか（使用例）」

## 作業ルール

- シンボリックリンクで管理されるファイルは直接編集しない
- 差分のレビューは REVIEW.md に沿う。Claude Code 2.1.333 以降、ローカルの `/code-review`（`/ship` から呼ぶものも含む）はデフォルトブランチのルートにある REVIEW.md を自動で読む。2.1.334 以降は、変更したファイルより上のフォルダにある REVIEW.md にも従う。ブランチ側で REVIEW.md 自体を変えたときだけ、変えた版を先に読み込ませる
- ディレクトリ構造を変更した場合は CLAUDE.md と README.md の整合性を確認・更新する
- コミット前に機密情報（APIキー、トークン等）が含まれていないか確認する
- 私的ファイル（`.claude/CLAUDE.md` / `.claude/skills/agile-data-modeling/` / `.claude/skills/ap/` / `iphone/keep.txt`）はどれも Git の追跡から除外していて、このリポジトリの履歴には無い。`~/dotfiles-private` へのシンボリックリンクなので、`git clean -x` で消えたら張り直す。実体はリンク先のリポジトリで追跡している
- `settings.json` の deny（`rm`・`rmdir`・`git push --force`・`git reset --hard`・`git clean` など）はわざと止めてある。同じ結果になる別のコマンドで回り道しない。消すときは許可してある `trash` を使う
- 作業に必要な権限やファイル（リポジトリの外、`~/dotfiles-private` の実体など）が足りないときは、止まって本人にそう言う
- 長いタスクで止まったり遠回りしているときは、途中で自分に課した制約（例：『結果をビット一致に保つ』『このファイルは触らない』）を一覧にし、本人が決めたものと自分で足したものに分けて見直す。自分で足したものを外すときは本人に確認する
- 認証情報やトークンを含むファイル（`~/.gitconfig.local`、各種の credentials、会社の管理設定）は読まない。中身も出力しない
- CLAUDE.md・スキル・ルールに行を足すときは、消しても困らない既存の行がないかも探して、足す行と並べて出す（足すだけの提案はしない）

## スキル管理ルール

- スキルは必ずディレクトリ形式で作成する。Claude 本文正本は `.claude/skills/skill-name/SKILL.md`、Codex 互換入口は `.codex/skills/skill-name/SKILL.md` に置き、本文を複製せず正本を実行時参照する
- `.skill` 単一ファイル形式は使わない
- 既存の `.skill` ファイルをディレクトリ形式に移行した場合は、古い `.skill` ファイルを即削除する

## リポジトリ配置

- ローカルリポジトリは `~/repos/<owner>/` で管理（オーナー別に整理）
  - 個人リポジトリ: `~/repos/imutaroh/`（GitHub アカウントは imutaroh の 1 つ。Imutaakihiro は旧名）
  - 会社・組織のリポジトリ: `~/repos/<組織名>/`（プロジェクト名で分けることもある）
  - 他人のリポジトリを参照用にクローンするときは `~/repos/others/`
- dotfiles のみ例外として `~/dotfiles/` に配置
