# 基本セットだけを入れた Mac の ~/.zshrc（setup-basic.sh がリンクする）。
# 作者の ~/.zshrc（リポジトリ直下の .zshrc）から、Claude Code・Codex・Herdr・私的なツールの部分を除いたもの。
# 直下の .zshrc の共通部分を変えたら、ここにも写す

# ==================================================
# mise（ランタイムバージョン管理。入っているときだけ）
# ==================================================
(( $+commands[mise] )) && eval "$(mise activate zsh)"

# ==================================================
# プラグイン
# ==================================================
if (( $+commands[brew] )); then
  _brew_prefix="$(brew --prefix)"
  # zsh-autosuggestions: コマンド入力時に履歴から補完候補を表示
  # fzf: ファジーファインダー（Ctrl+R で履歴検索・Ctrl+T でファイル検索）
  for _plugin in \
    share/zsh-autosuggestions/zsh-autosuggestions.zsh \
    opt/fzf/shell/completion.zsh \
    opt/fzf/shell/key-bindings.zsh; do
    [[ -r "$_brew_prefix/$_plugin" ]] && source "$_brew_prefix/$_plugin"
  done
  unset _brew_prefix _plugin
fi

# ==================================================
# プロンプト（Starship）
# ==================================================
(( $+commands[starship] )) && eval "$(starship init zsh)"

# ==================================================
# direnv（ディレクトリごとの環境変数管理）
# NOTE: 他のシェル拡張（starship 等）の後に置くこと
#       https://direnv.net/docs/hook.html
# ==================================================
(( $+commands[direnv] )) && eval "$(direnv hook zsh)"

# ==================================================
# zoxide（cd の代替・frecency でディレクトリ移動）
# ==================================================
(( $+commands[zoxide] )) && eval "$(zoxide init zsh)"

# ==================================================
# 履歴設定
# ==================================================
HISTFILE=~/.zsh_history
HISTSIZE=100000
SAVEHIST=100000
setopt share_history          # ターミナル間で履歴を共有
setopt hist_ignore_all_dups   # 重複したコマンドを記録しない
setopt hist_reduce_blanks     # 余分な空白を除いて記録
setopt correct                # タイプミスを自動修正

# ==================================================
# 環境変数
# ==================================================
export EDITOR='nvim'
export VISUAL='nvim'

# ==================================================
# エイリアス
# ==================================================
alias vim='nvim'
alias v='nvim'
alias g='git'
alias gb='git branch'
alias gs='git switch'

# ==================================================
# Ghostty: cd ごとにウィンドウタイトルを更新（git リポジトリ名 > cwd ベース名）
# ==================================================
## NOTE: 変数名に `path` を使うと zsh の特殊変数（PATH と連動する配列）と衝突して
##       関数全体が極端に遅くなる。必ず別名にすること。
autoload -Uz add-zsh-hook
_ghostty_set_title() {
  # stdout が端末でない（コマンド置換 $(cd ...) の中など）場合は何もしない
  [[ -t 1 ]] || return 0
  local repo_dir name
  repo_dir=$(git rev-parse --show-toplevel 2>/dev/null) || repo_dir=$PWD
  # ディレクトリ名に BEL/ESC が含まれると OSC が途中で閉じるので除去する
  name=${repo_dir##*/}
  name=${name//[[:cntrl:]]/}
  printf '\e]2;%s\a' "$name"
}
add-zsh-hook chpwd _ghostty_set_title
_ghostty_set_title

# ==================================================
# 自分だけの設定は ~/.zshrc.local に書く（このファイルはリポジトリの中なので直接は書き換えない）
# fpath を足すことがあるので compinit より前に読む
# ==================================================
[[ -r ~/.zshrc.local ]] && source ~/.zshrc.local

# 補完の初期化。fpath を足す処理より後に置く
autoload -Uz compinit && compinit -C
