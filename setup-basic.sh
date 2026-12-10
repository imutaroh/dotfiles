#!/bin/bash
# 他人の Mac に、このリポジトリの基本の設定だけを入れる。
#   入れるもの: Homebrew と basic/Brewfile のアプリ、zsh・git・Ghostty・Starship・Neovim の設定
#   入れないもの: Claude Code・Codex・Herdr の設定、私的な設定、認証情報
#
# 使い方（何も入っていない Mac でもこの 1 行で動く）:
#   /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/imutaroh/dotfiles/main/setup-basic.sh)"
# clone 済みなら:  ~/dotfiles/setup-basic.sh
#
# オプション:
#   --dry-run    何も変えずに、やることだけを表示する
#   --skip-brew  Homebrew とアプリの導入を飛ばし、設定のリンクだけを張る
#
# 既にある設定ファイル（シンボリックリンクも）は消さず ~/.dotfiles-backup/<日時>/ へ退避する。
# 何度実行しても同じ結果になる（張り済みのリンクはそのまま）。
# macOS の /bin/bash は 3.2 なので、bash 4 以降の書き方を使わない
set -eu

REPO_URL="${DOTFILES_REPO_URL:-https://github.com/imutaroh/dotfiles.git}"
REPO_BRANCH="${DOTFILES_BRANCH:-main}"
CLONE_DIR="${DOTFILES_DIR:-$HOME/dotfiles}"
BACKUP_DIR="$HOME/.dotfiles-backup/$(date +%Y%m%d-%H%M%S)"

DRY_RUN=0
SKIP_BREW=0
for arg in "$@"; do
    case "$arg" in
        --dry-run) DRY_RUN=1 ;;
        --skip-brew) SKIP_BREW=1 ;;
        *) echo "知らないオプションです: $arg" >&2; exit 2 ;;
    esac
done

say() { echo "==> $*"; }
plan() { echo "[dry-run] $*"; }

# ==================================================
# Homebrew（git もここで入る。何も無い Mac では Command Line Tools ごと入る）
# ==================================================
load_brew() {
    if [ -x /opt/homebrew/bin/brew ]; then
        eval "$(/opt/homebrew/bin/brew shellenv)"
    elif [ -x /usr/local/bin/brew ]; then
        eval "$(/usr/local/bin/brew shellenv)"
    fi
}

ensure_brew() {
    [ "$SKIP_BREW" = 1 ] && return 0
    command -v brew >/dev/null 2>&1 && return 0
    load_brew
    command -v brew >/dev/null 2>&1 && return 0
    if [ "$DRY_RUN" = 1 ]; then
        plan "Homebrew を入れる"
        return 0
    fi
    say "Homebrew を入れます（Mac のパスワードを聞かれます）"
    /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
    load_brew
}

# ==================================================
# リポジトリの中から動いているか。curl で渡されたときは clone してから、clone した側を動かし直す
# ==================================================
SCRIPT_DIR=""
if [ -n "${BASH_SOURCE[0]:-}" ] && [ -f "${BASH_SOURCE[0]}" ]; then
    SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fi
if [ -z "$SCRIPT_DIR" ] || [ ! -f "$SCRIPT_DIR/basic/Brewfile" ]; then
    ensure_brew
    if [ -d "$CLONE_DIR/.git" ]; then
        origin="$(git -C "$CLONE_DIR" remote get-url origin 2>/dev/null || true)"
        case "$origin" in
            "$REPO_URL"|*imutaroh/dotfiles*) say "$CLONE_DIR は clone 済みなので、そのまま使います" ;;
            *)
                echo "$CLONE_DIR は別のリポジトリです（origin: ${origin:-なし}）。消さずに止めます。" >&2
                echo "別の場所に入れるなら DOTFILES_DIR=~/somewhere を付けて実行してください。" >&2
                exit 1 ;;
        esac
    elif [ -e "$CLONE_DIR" ]; then
        echo "$CLONE_DIR が既にあり、git のリポジトリではありません。消さずに止めます。" >&2
        echo "別の場所に入れるなら DOTFILES_DIR=~/somewhere を付けて実行してください。" >&2
        exit 1
    elif [ "$DRY_RUN" = 1 ]; then
        plan "git clone --branch $REPO_BRANCH $REPO_URL $CLONE_DIR"
        plan "$CLONE_DIR/setup-basic.sh を動かす（clone が無いのでここで止めます）"
        exit 0
    else
        say "$REPO_URL を $CLONE_DIR に clone します"
        git clone --branch "$REPO_BRANCH" "$REPO_URL" "$CLONE_DIR"
    fi
    exec /bin/bash "$CLONE_DIR/setup-basic.sh" "$@"
fi
DOTFILES_DIR="$SCRIPT_DIR"

# ==================================================
# アプリ（basic/Brewfile）
# ==================================================
ensure_brew
if [ "$SKIP_BREW" = 1 ]; then
    say "Homebrew とアプリの導入を飛ばします（--skip-brew）"
elif [ "$DRY_RUN" = 1 ]; then
    plan "brew bundle --file=$DOTFILES_DIR/basic/Brewfile"
else
    say "basic/Brewfile のアプリを入れます"
    # 手で入れ済みのアプリ（Ghostty など）があると brew bundle は失敗で終わる。
    # その 1 件のために設定のリンクまで止めないよう、失敗は警告にして先へ進む
    if ! brew bundle --file="$DOTFILES_DIR/basic/Brewfile"; then
        echo "⚠️  入らなかったアプリがあります（上のログを見てください）。設定のリンクは続けます"
    fi
fi

# ==================================================
# 設定ファイル（シンボリックリンク）
# ==================================================
# 張り済みならそのまま。既にあるファイル・ディレクトリ・別のリンクは BACKUP_DIR へ退避してから張る
link() {
    local src="$1" dest="$2"
    if [ -L "$dest" ] && [ "$(readlink "$dest")" = "$src" ]; then
        echo "そのまま: $dest"
        return 0
    fi
    local saved=""
    if [ -e "$dest" ] || [ -L "$dest" ]; then
        saved="$BACKUP_DIR/${dest#"$HOME"/}"
    fi
    if [ "$DRY_RUN" = 1 ]; then
        [ -n "$saved" ] && plan "退避: $dest → $saved"
        plan "リンク: $dest → $src"
        return 0
    fi
    if [ -n "$saved" ]; then
        mkdir -p "$(dirname "$saved")"
        mv "$dest" "$saved"
        echo "退避しました: $dest → $saved"
    fi
    mkdir -p "$(dirname "$dest")"
    ln -s "$src" "$dest"
    echo "リンク: $dest → $src"
}

# ~/.gitconfig を置き換えると、そこに書いてあった名前とメールが消える。
# 置き換える前に ~/.gitconfig.local へ写しておく（.gitconfig はそこを読む）
carry_git_identity() {
    local old="$HOME/.gitconfig" localcfg="$HOME/.gitconfig.local"
    [ -e "$localcfg" ] && return 0
    [ -f "$old" ] || return 0
    [ -L "$old" ] && [ "$(readlink "$old")" = "$DOTFILES_DIR/.gitconfig" ] && return 0
    local name email
    name="$(git config -f "$old" user.name 2>/dev/null || true)"
    email="$(git config -f "$old" user.email 2>/dev/null || true)"
    [ -n "$name$email" ] || return 0
    if [ "$DRY_RUN" = 1 ]; then
        plan "$old の名前とメールを $localcfg に写す"
        return 0
    fi
    [ -n "$name" ] && git config -f "$localcfg" user.name "$name"
    [ -n "$email" ] && git config -f "$localcfg" user.email "$email"
    echo "$old の名前とメールを $localcfg に写しました"
}

say "設定ファイルをリンクします"
link "$DOTFILES_DIR/basic/.zshrc" "$HOME/.zshrc"
link "$DOTFILES_DIR/basic/.zprofile" "$HOME/.zprofile"
carry_git_identity
link "$DOTFILES_DIR/.gitconfig" "$HOME/.gitconfig"
link "$DOTFILES_DIR/.config/git/ignore" "$HOME/.config/git/ignore"
link "$DOTFILES_DIR/.config/ghostty/config" "$HOME/.config/ghostty/config"
link "$DOTFILES_DIR/.config/starship.toml" "$HOME/.config/starship.toml"
link "$DOTFILES_DIR/.config/nvim" "$HOME/.config/nvim"

# ==================================================
# おわり
# ==================================================
if [ "$DRY_RUN" = 1 ]; then
    say "dry-run なので何も変えていません"
    exit 0
fi
if [ -d "$BACKUP_DIR" ]; then
    say "元の設定は $BACKUP_DIR に退避しました"
fi
if [ ! -f "$HOME/.gitconfig.local" ]; then
    echo "⚠️  Git の名前とメールが未設定です。次の 2 行を自分の名前とメールに変えて実行してください"
    echo "    git config -f ~/.gitconfig.local user.name \"Your Name\""
    echo "    git config -f ~/.gitconfig.local user.email \"you@example.com\""
fi
say "完了。新しいターミナル（Ghostty）を開くと反映されます。Neovim は初回起動でプラグインを入れます"
