# dotfiles

macOS の開発環境の設定一式。Claude Code と Codex を中心に、Herdr と Neovim までをまとめて管理している。

## 見どころ

- **Herdr の自作 mod**: Claude の返答に赤を入れて送り返す `redpen` など 7 本（[一覧](.config/README.md#herdr-デスクトップアプリ)）
- **Claude Code と Codex の同等化**: 指示書・権限・フック・スキルを揃え、1 コマンドで点検できる（[.codex](.codex/README.md)）
- **自作 Neovim プラグイン**: [diffbase.nvim](https://github.com/imutaroh/diffbase.nvim)（編集画面を PR 差分にする）と [nudge.nvim](https://github.com/imutaroh/nudge.nvim)（コードへのコメントを AI エージェントに送る）

## 構成

| 場所 | 中身 |
|------|------|
| [.claude/](.claude/README.md) | Claude Code の設定とスキル |
| [.codex/](.codex/README.md) | Codex CLI の設定 |
| [.config/](.config/README.md) | Herdr・Neovim などのアプリ設定 |
| [Brewfile](Brewfile) | 入れるアプリの一覧 |
| [setup.sh](setup.sh) | パッケージの導入とリンクの作成 |
| [setup-basic.sh](setup-basic.sh) | 他人の Mac に基本の設定だけを入れる（中身は [basic/](basic/)） |
| [setup-mac.sh](setup-mac.sh) | 他人の Mac に macOS 本体のおすすめ設定だけを入れる（元に戻せる） |
| [setup-claude-account.sh](setup-claude-account.sh) | Claude Code の MCP サーバーとプラグインの登録（手作業は [.claude/account-setup.md](.claude/account-setup.md)） |
| [REVIEW.md](REVIEW.md) | このリポジトリの差分を見るときの確認 |
| [macos.sh](macos.sh) | macOS のシステム設定（手動で実行） |

## セットアップ

```bash
git clone https://github.com/imutaroh/dotfiles.git ~/dotfiles
~/dotfiles/setup.sh
~/dotfiles/setup-claude-account.sh   # Claude Code にログインしてから
```

Claude のアカウントを切り替えたときも `setup-claude-account.sh` を走らせ、[.claude/account-setup.md](.claude/account-setup.md) の手作業（OAuth・コネクタ・デスクトップアプリ）を進める。

### macOS 本体の設定だけを入れる

トラックパッド・キーボード・Finder・Dock・スクリーンショットの設定だけを入れる。アプリもシェルの設定も入れず、sudo も使わない。

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/imutaroh/dotfiles/main/setup-mac.sh)"
```

書き換える前の値は `~/.mac-settings-backup/<日時>/restore.sh` に残り、`bash` で実行すると元に戻る。最後に `-- --dry-run` を付けると、何も変えずに変わる設定だけを表示する。コマンドで変えない設定（スクロールの速さ・Caps Lock・コンピュータ名など）は、最後に一覧で出す。

### 基本の設定だけを入れる

zsh・git・Ghostty・Starship・Neovim の設定と、それが使うアプリ（[basic/Brewfile](basic/Brewfile)）だけを入れる。Claude Code・Codex・Herdr の設定と私的な設定は入れない。何も入っていない Mac でも、次の 1 行で Homebrew の導入から clone まで進む。

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/imutaroh/dotfiles/main/setup-basic.sh)"
```

既にある設定は `~/.dotfiles-backup/<日時>/` へ退避し、`~/.gitconfig` の名前とメールは `~/.gitconfig.local` に写す。何度実行しても同じ結果になる。`--dry-run` を付けると、何も変えずにやることだけを表示する。

> [!WARNING]
> 作者の環境が前提で、多くのアプリを入れて既存の設定を置き換える。実行する前に `setup.sh` を読むこと。置き換えた設定は `~/.dotfiles-backup/` に退避する。Git の名前とメールは `~/.gitconfig.local` に書く。

## ライセンス

[MIT](LICENSE)。ただし、次の外部由来のファイルは対象外で、それぞれの条件に従う。

| 場所 | 由来 | ライセンス |
|------|------|------------|
| `.claude/mods/image-view-bytes/` | [claude-image-view](https://github.com/jarrodwatts/claude-image-view)。改変あり | [MIT](LICENSES/claude-image-view-MIT.txt) |
| `.config/herdr-app/mods/changes-gh/`、`files-img/`、`status-keys/`、`tab-groups/`、`agents-groups/`、`pane-progress/`、`.config/herdr-app/layouts/mine.json` | [Herdr](https://herdr.dev) 付属の mod とレイアウトを複製して改変 | [Apache-2.0](LICENSES/Herdr-Apache-2.0.txt) |
| `.claude/mods/herdr-look/hooks/make-colors.js`、`make-colors.d.ts` | Claude Code 付属の plugin-authoring スキルから、[公式の手順](https://code.claude.com/docs/en/plugins/mods/interface)どおりにコピー。改変なし | ファイルに記載なし |
