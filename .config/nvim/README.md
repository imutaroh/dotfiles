# [Neovim](https://neovim.io/)

[AstroNvim](https://astronvim.com/) v5 をベースにした Neovim 設定。キー割り当ては [KEYMAPS.md](KEYMAPS.md) を参照。

## 概要

Vim 初心者がゼロから設定を構築するのは大変なため、オールインワンのディストリビューション（プラグインや設定があらかじめ組み込まれた配布パッケージ）である AstroNvim をベースに、必要な部分だけカスタマイズする方針を採用。IDE 風の機能（ファイルツリー、LSP、Git 連携など）が最初から揃っており、追加設定の学習コストを抑えられる。

### 前提条件

| 項目 | 要件 |
|------|------|
| Neovim | v0.11 以上（dropbar の要件） |
| フォント | Nerd Font 対応フォント（ファイルアイコン等の表示に必要。[Nerd Fonts](https://www.nerdfonts.com/) 参照） |
| Git | プラグイン管理に必要 |
| macism | IME 自動切替に必要（`brew install laishulu/homebrew/macism`） |
| 自作プラグイン | [diffbase.nvim](https://github.com/imutaroh/diffbase.nvim) と [nudge.nvim](https://github.com/imutaroh/nudge.nvim) は GitHub から自動で入る。`~/repos/imutaroh/extensions/` に clone があればそちらを読む |
| Obsidian の vault | 使うなら `lua/plugins/obsidian.lua` の `cond` と `path` を自分の vault に書き換える。vault が無ければ読み込まない |

### プラグイン管理

[lazy.nvim](https://github.com/folke/lazy.nvim) で管理。AstroNvim が内部で採用しており、起動時に自動でブートストラップされる。

### 参考リンク

- [AstroNvim ドキュメント](https://docs.astronvim.com/) - 設定方法の詳細
- [AstroNvim GitHub](https://github.com/AstroNvim/AstroNvim) - ソースコード

## ファイル構成

```
nvim/
├── README.md
├── KEYMAPS.md            # よく使うキー割り当ての一覧
├── init.lua              # エントリーポイント
├── lazy-lock.json        # プラグインバージョンのロックファイル
├── after/ftplugin/       # ファイルタイプ別の設定（markdown.lua）
├── lua/
│   ├── lazy_setup.lua    # lazy.nvim 設定
│   ├── community.lua     # AstroCommunity プラグインパック（Lua / Go 有効化済み）
│   ├── polish.lua        # 最終処理（テンプレート・無効化中）
│   └── plugins/          # カスタムプラグイン設定（下のカタログ参照）
├── .luarc.json           # Lua LSP 設定
├── .neoconf.json         # neoconf 設定
├── .stylua.toml          # StyLua フォーマッタ設定
├── selene.toml           # Selene リンター設定
└── neovim.yml            # Selene 用 vim グローバル定義
```

## プラグインカタログ（lua/plugins/）

各ファイルの詳しい設定意図はファイル先頭のコメントに書いてある。ここは索引。

### Git / GitHub

役割分担: **書きながら見る = gitsigns、ひとりで読む = diffbase（普段の画面のまま差分の基準を切り替える）、GitHub に書く = octo**。
（Claude とペアレビューするときは nvim 外の [Hunk](https://hunk.dev/) を使う）

| ファイル | 役割 | 主なキー |
|----------|------|----------|
| `gitsigns.lua` | バッファ内 hunk 表示・blame（blame は既定 OFF） | `gh`/`gH` hunk 移動、`<leader>gB` blame |
| `diffbase.lua` | 自作プラグイン diffbase.nvim の読み込み。普段の画面のまま差分の基準を切り替える（main / 直前のコミット / 未push / コミットを選ぶ / OFF）。ツリーに +追加 -削除 の行数、コードに GitHub 風の緑・赤の行。コミットを選ぶとその時点に移動し、`<leader>gn` の「元のブランチに戻る」で戻る（Neovim を閉じたときは `git switch -`） | `<leader>gn` 基準を選ぶ、`gh`/`gH` 変更箇所へ移動 |
| `octo.lua` | GitHub PR / Issue の閲覧・コメント・レビュー提出 | `<leader>Ob` 現ブランチPR、`<leader>Op`/`Oi` 一覧、`<leader>Or` レビュー |
| `storyline.lua` | PR の差分を AI が章立てにして読む順序を決める [storyline.nvim](https://github.com/killinsun/storyline.nvim) | `<leader>gs` PR をレビュー、`<leader>gS` base ブランチを選ぶ |

### テーマ / 見た目

| ファイル | 役割 | 主なキー |
|----------|------|----------|
| `colorschemes.lua` | ループ切替用の4テーマ（tokyonight / catppuccin / kanagawa / rose-pine、全て透過背景） | — |
| `theme-cycle.lua` | テーマのループ切替＋透過の強制再適用 | `<leader>ub`、`:CycleTheme` |
| `astroui.lua` | 既定テーマ（tokyonight-storm）等の UI 設定 | — |
| `bufferline.lua` | バッファをタブ風に表示 | — |
| `lualine.lua` | モード表示付きステータスライン | — |
| `dropbar.lua` | パンくずリスト（VSCode breadcrumb 相当） | `<leader>;` ピック |
| `smear-cursor.lua` | カーソル移動アニメーション | — |
| `twilight.lua` | カーソル周辺以外をフェードする集中モード | `<leader>uT` |
| `snacks-image.lua` | snacks.image（画像ファイルと md 内の画像の表示）を切る。消すだけだと AstroNvim の既定で画像ファイルの表示が残るので明示的に無効にする | — |

### 編集 / 移動

| ファイル | 役割 | 主なキー |
|----------|------|----------|
| `flash.lua` | 画面内ジャンプ（f/F/t/T 拡張） | 検索ラベルジャンプ |
| `surround.lua` | 囲み文字の追加・変更・削除 | `ys`/`cs`/`ds` |
| `neo-tree.lua` | ファイルツリー（隠しファイル表示） | — |
| `trouble.lua` | 診断・エラーの一覧表示 | `<leader>xx`/`xX`/`xq`/`xl` |
| `todo-comments.lua` | TODO/FIXME 等のハイライト | `<leader>fT` 一覧 |
| `aerial.lua` | aerial のバージョン固定解除（Neovim 0.12 互換対応） | — |

### LSP / 言語

| ファイル | 役割 |
|----------|------|
| `astrolsp.lua` | LSP 設定（gopls / ts_ls / pyright 等） |
| `mason.lua` | LSP サーバー・ツールの自動インストール |
| `conform.lua` | 保存時の自動フォーマット。prettierd は開いたリポジトリの prettier 設定（`.prettierrc.js` など）を読むので、信頼できないリポジトリを編集するときは注意する |
| `treesitter.lua` | シンタックスハイライト（言語パーサー設定） |
| `neoconf.lua` | neoconf を無効化（LSP の二重起動を防ぎ、リポジトリの設定を LSP に混ぜない） |
| `markdown.lua` | Markdown プレビュー（`<leader>mb` でブラウザ表示。`<leader>mp` は Obsidian で開く） |
| `obsidian.lua` | Obsidian の vault 内で `[[wikilink]]` のジャンプなどを使う（obsidian.nvim） |

### その他

| ファイル | 役割 |
|----------|------|
| `astrocore.lua` | コア設定（折り返し、カーソルライン、autocmd） |
| `im-select.lua` | Insert モードを抜けたら IME を英語に自動切替 |
| `keymaps-ja.lua` | which-key の説明文を日本語化 |
| `nudge.lua` | 自作プラグイン nudge.nvim の読み込み。行・範囲に Claude へのコメントを溜め、同じ Herdr タブの Claude ペインへ `hc send` でまとめて送る（貼り付けたあと Enter まで押される）。`<leader>aa` 追加、`<leader>as` 送信 |

## 基本設定

| カテゴリ | 設定内容 | 理由 |
|----------|----------|------|
| Leader キー | Space | AstroNvim デフォルト。押しやすく、多くのキーマップで使用 |
| カラースキーム | tokyonight-storm（既定）＋ `<leader>ub` で4テーマループ | 気分で切替。全テーマ透過設定済み |
| 背景 | 透明化 | Ghostty のぼかし効果を透過させるため |
| 行の折り返し | 有効（単語境界で折り返し） | 長い行を横スクロールせずに読めるようにするため |
| カーソルライン | アクティブウィンドウのみ表示 | 複数ウィンドウ時にどこにいるか視認しやすくするため |

## カスタマイズ方法

### プラグインを追加する

`lua/plugins/` ディレクトリに新しい Lua ファイルを作成する。

```lua
-- lua/plugins/example.lua
return {
  "作者名/プラグイン名",
  event = "VeryLazy",  -- 遅延読み込み（任意）
  opts = {
    -- プラグインの設定
  },
}
```

### 既存プラグインの設定を変更する

同じプラグイン名で新しいファイルを作成すると、設定がマージされる。

```lua
-- lua/plugins/my-neo-tree.lua
return {
  "nvim-neo-tree/neo-tree.nvim",
  opts = {
    -- 追加・上書きしたい設定のみ記述
  },
}
```

### キーマップを追加する

`astrocore.lua` の `mappings` セクションに追加する。

```lua
-- lua/plugins/astrocore.lua 内
opts = {
  mappings = {
    n = {  -- Normal モード
      ["<Leader>x"] = { "<cmd>SomeCommand<cr>", desc = "説明" },
    },
  },
}
```

### よく使うコマンド

| コマンド | 説明 |
|----------|------|
| `:Lazy` | プラグイン管理画面を開く |
| `:Lazy sync` | プラグインを同期（インストール・更新） |
| `:Lazy clean` | スペックから消えたプラグインの実体を削除 |
| `:Mason` | LSP/ツール管理画面を開く |
| `:checkhealth` | Neovim の健全性チェック |

### 参考資料

- [AstroNvim 設定ガイド](https://docs.astronvim.com/configuration/manage_user_config/) - 公式ドキュメント
- [lazy.nvim プラグイン仕様](https://lazy.folke.io/spec) - プラグイン設定の書き方
