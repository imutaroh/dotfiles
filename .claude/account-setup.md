# Claude のアカウントを入れ直すときのチェックリスト

新しい Mac にしたとき、または `/login` で別のアカウントに切り替えたときに上から順に進める。
コマンドで済む部分は `setup-claude-account.sh` が行い、ここにはブラウザでの認証と、デスクトップアプリの設定の手作業だけを書く。

## 0. 先に済ませること

- [ ] `~/dotfiles/setup.sh` を走らせてある（Claude Code 本体と `~/.claude/` のリンク）
- [ ] `claude` を起動して `/login` し、使うアカウントでログインした
- [ ] 会社や私的な MCP サーバーを使う Mac なら、非公開の一覧 `~/dotfiles-private/claude/mcp-servers.tsv` がある（書式は `setup-claude-account.sh` の先頭）

## 1. コマンドで入れる

```bash
~/dotfiles/setup-claude-account.sh
```

MCP サーバー（ユーザー全体）、マーケットプレイス、プラグインを登録する。既にあるものは飛ばすので、何度走らせてもよい。最後に接続状態が出る。

- [ ] 「失敗」の行が無い
- [ ] `./setup-claude-account.sh --check` が「足りないものはありません」で終わる

## 2. MCP サーバーの OAuth（Claude Code の中）

接続状態で `Needs authentication` と出たサーバーは、Claude Code の中で認証する。

1. `claude` を起動して `/mcp` を開く
2. 認証が要るサーバーを選び、Authenticate を押す
3. ブラウザが開くので、そのサービスにログインして許可する

- [ ] Linear（`linear`）
- [ ] Canva（`canva`）
- [ ] 非公開の一覧で足したサーバー

Linear のように同じ URL を 2 本登録しているサーバーは、1 本ずつ別のワークスペースで許可する。ブラウザで先に目的のワークスペースへ切り替えてから Authenticate を押すと取り違えない。

確認: もう一度 `claude mcp list` を走らせ、全部が `Connected` になっている。

## 3. claude.ai のコネクタ（ブラウザ）

Slack・Notion・Gmail・Google Calendar・Google Drive・Claude Docs などのコネクタは、Claude Code ではなくアカウントに付く。スクリプトでは繋げない。

1. ブラウザで <https://claude.ai/settings/connectors> を開く（右上のアカウントが切り替え先のものか確かめる）
2. 使うコネクタを 1 つずつ Connect し、各サービスの OAuth 画面で許可する
3. 繋ぎ終えたら Claude Code を起動し直す（起動中のセッションには出てこない）

前のアカウントで繋いでいたものは、次のコマンドで一覧できる（Claude Code が一度でも繋いだ claude.ai のコネクタの名前が残っている）。

```bash
jq -r '.claudeAiMcpEverConnected[]?' ~/.claude.json
```

- [ ] 上の一覧にあるコネクタを全部 Connect した
- [ ] Claude Code で `claude mcp list` を走らせ、`claude.ai ...` の行が `Connected` になっている

## 4. Claude in Chrome

ブラウザ操作の `claude-in-chrome` は Claude Code に組み込まれていて、MCP の登録は要らない。Chrome の拡張側を同じアカウントにする。

1. Chrome に拡張「Claude」（Claude in Chrome）を入れる。入っていれば拡張のメニューからログアウトする
2. 拡張に、Claude Code と同じアカウントでログインする
3. Claude Code で `/chrome` を開き、接続されていることを確かめる

- [ ] `/chrome` で接続済みと出る

## 5. Claude デスクトップアプリ

アプリは `setup.sh` が Brewfile の `cask "claude"` で入れる。ここにはアプリの中と macOS の設定だけを書く。
【推測】は公式ドキュメントに書かれていない部分（公式の記述は 2026-12-24 に確認した）。
設定は `Cmd+,`【推測】かメニューバーの Claude から開く【推測】。版によって項目の場所が違うので、見つからないときは「/」の右側を見る。

### 5-1. ログインと更新

1. アプリケーションフォルダの Claude を開き、Claude Code と同じアカウントでログインする
2. メニューバーの Claude > Check for Updates… で最新にする
3. サイドバーの上の Code タブを開く
4. 入力欄の近くで Local（自分の Mac）と `~/dotfiles` を選び、「このリポジトリの CLAUDE.md を 1 行で要約して」と送る

- [ ] Code タブで返事が返る（アップグレードやログインを求められない）

Code タブは `~/.claude/` の `settings.json`・`CLAUDE.md`・フック・スキルと、`~/.claude.json` の MCP サーバーをターミナルと共有するので、入れ直さない。次の点だけ違う。

- Code タブは自前の Claude Code を使う。ターミナルの `claude` とは版が別で、アプリの更新で上がる
- `settings.json` の `viewMode` は Code タブでは使われない。エージェントチームと Code Mode も使えない
- main の編集を止めるフック（`block-main-edit.sh`）はここでも効く。`~/dotfiles` を直すときは worktree で始める

### 5-2. 通知

別のセッションを見ている間に Code のセッションが終わると、アプリが macOS の通知を出す。アプリ側で入れる設定は公式に載っていない。

1. 初回に macOS が通知の許可を聞いてきたら許可する【推測: 聞かれる時期】
2. システム設定 > 通知 > アプリケーションの一覧の Claude を開き、「通知を許可」を入れ、表示のしかたを選ぶ
3. 音が二重になるなら、同じ画面で Claude の通知音を切る【推測】。完了音は `settings.json` の Stop フック（`play-sound.sh`）が既に鳴らしている
4. プロジェクトの通知は別扱い。既定では、Claude の投稿・エラー・入力待ちで届く。変えるときはサイドバーのプロジェクトのメニュー > Notifications

- [ ] Code で短い作業を頼んですぐ別のセッションに移り、終わったときに通知が出る

### 5-3. 内蔵ブラウザ

Code タブの Browser ペイン（`Cmd+Shift+B`）。普段のブラウザとは別のプロファイルなので、ログインは引き継がない。

1. 設定 > Code / Claude Code で「Let Claude use the built-in browser」が入っているか見る
2. チャットの外部リンクを初めて押すと、内蔵と普段のブラウザのどちらで開くか聞かれるので選ぶ。後から変えるときは Browser ペインの ⋯ メニュー（無ければその中の More settings）> Open links in built-in browser。`Cmd`+クリックなら、いつでも普段のブラウザで開く
3. ログインを残したいなら、⋯ メニューの Keep cookies を選ぶ
4. Claude が新しいサイトを使う前に許可を求めたら、まず Allow once か Allow for this session にする。Always allow は保存される（設定で取り消せる）

自分のログインが要るサイトは、内蔵ではなく 4 の Claude in Chrome を使わせる。

- [ ] 「内蔵ブラウザで https://example.com を開いて見出しを教えて」と頼み、ペインに表示されて答えが返る

### 5-4. computer use

Claude が Mac のアプリを画面越しに操作する機能。macOS 14 以降が要る。裏のウィンドウで動かすには 15 以降が要る。Team / Enterprise は、先にオーナーが claude.ai の Organization settings > Capabilities で有効にする。

1. 設定 > Capabilities（無ければ This computer > System）の Computer use で「Enable computer use」を入れる
2. 同じ場所の「Open System Settings」を押し、次の 2 つを Claude に許可する
   - アクセシビリティ（クリックと入力）
   - 画面収録（画面を見る）
3. 許可が反映されないときは、アプリを終了して開き直す【推測】
4. 「Denied apps」に、触らせたくないアプリを足す。候補: パスワード管理、銀行、会社の機密を扱うアプリ【推測: 候補は一般論】
5. 「How Claude uses the apps you allow」（macOS 15 以降）は「Full control」にしない。画面全体を渡す設定なので、要るときだけ変える

アプリごとに初回の確認が出る。できることはアプリの種類で決まっていて、変えられない。ブラウザは見るだけ、ターミナルとエディタはクリックとスクロールまで、他の多くは全部。

- [ ] 「計算機を開いて 12×34 を計算して」と頼み、許可すると 408 と返る

### 5-5. 好みで決めるもの

- [ ] ショートカット: `Cmd+/` で Keyboard shortcuts のページを開いて変える（v18.35363.2 以降）。Karabiner の Cmd+L / Cmd+H のルールに合わせ、「次のページ領域にフォーカス」を Cmd+L、「前のページ領域にフォーカス」を Cmd+Shift+H にし、「ターミナルの切り替え」は標準の Cmd+J のままにする（理由は [.config/README.md](../.config/README.md) の Karabiner-Elements）
- [ ] スリープ: 予定タスクは、アプリが開いていて Mac が起きている間しか動かない。使うなら設定 > Desktop app（または This computer > System）の Keep computer awake を入れる。ふたを閉じるとスリープする
- [ ] スマホから続ける: 設定 > Code / Claude Code の「Use Remote Control from your phone and other devices」で選ぶ。使わないなら Off
- [ ] Quick Entry: Option の 2 度押しで呼び出す。使うなら設定 > Desktop app（または This computer > System）で確かめる。アクセシビリティの許可が要る

### 参考（公式）

- [デスクトップアプリの使い方](https://code.claude.com/docs/en/desktop) / [始め方](https://code.claude.com/docs/en/desktop-quickstart) / [予定タスク](https://code.claude.com/docs/en/desktop-scheduled-tasks) / [更新履歴](https://claude.com/docs/cowork/changelog)
- [computer use](https://support.claude.com/en/articles/14128542-let-claude-use-your-computer-in-cowork) / [Team・Enterprise での有効化](https://support.claude.com/en/articles/18483812-set-up-computer-use-for-team-and-enterprise-plans)
- [Quick Entry](https://support.claude.com/en/articles/12626668-use-quick-entry-with-claude-desktop-on-mac) / [プロジェクトの通知](https://code.claude.com/docs/en/claude-projects#see-what-needs-you-in-overview) / [macOS の通知設定](https://support.apple.com/guide/mac-help/change-notifications-settings-on-mac-mchl205da693/mac)

## 6. スクリプトの対象外にしているもの

- 有効にしていないプラグイン（`settings.json` の `enabledPlugins` で `false` のもの）は入れない
- `image-view-bytes` などの自作 mod は `settings.json` の `env` で読み込むので、ここでは何もしない
- easel などの組み込みプラグインは Claude Code に入っていて、入れ直しは要らない
