# ==================================================
# mise（ランタイムバージョン管理）
# ==================================================
(( $+commands[mise] )) && eval "$(mise activate zsh)"

# ==================================================
# Google Cloud SDK（補完）
# ==================================================
if [ -f "$HOME/google-cloud-sdk/completion.zsh.inc" ]; then
  . "$HOME/google-cloud-sdk/completion.zsh.inc"
fi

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
# y: yazi を起動し、終了時にその場所へ cd する（q で cd、Q で cd せず終了）
#   一時ファイルは毎回作って捨てるので trash ではなく rm
y() {
  local tmp cwd
  tmp="$(mktemp -t yazi-cwd.XXXXXX)"
  yazi "$@" --cwd-file="$tmp"
  IFS= read -r -d '' cwd < "$tmp"
  [[ -n $cwd && $cwd != "$PWD" ]] && builtin cd -- "$cwd"
  command rm -f -- "$tmp"
}
alias c='claude'
# cm: 司令塔の会話（.claude/agents/master.md）として Claude を起動する
alias cm='claude --agent master'
# icat: ターミナルに画像を表示（herdr 越しだと自動判定を誤るので kitty protocol を明示）
alias icat='chafa -f kitty'
# codex-hud: Codex の隣ペインに Claude Code 風の複数行ステータス（ctx / 5h / 7d バー）を出す
#   herdr で Codex のペインを prefix+minus で上下分割 → 下で codex-hud
#   パスは ~/.zshrc のリンク先から求める（dotfiles を別の場所に置いても動く）
alias codex-hud="bash ${${(%):-%x}:A:h}/.codex/scripts/codex-hud.sh"
# desk: herdr に開発用の新しい Space（IDE 構成）を一発で組む（実行時のカレントディレクトリ基準）
#   Space 名: ディレクトリ名
#   タブ1「claude」: Claude Code
#   タブ2「nvim」  : nvim
#   引数でディレクトリ指定（省略時はカレントディレクトリ）
desk() {
  local dir="${1:-$PWD}"
  dir=${dir:A}  # cd を使わず絶対パス化（chpwd フックの発火を避ける）
  [[ -d $dir ]] || { echo "desk: ディレクトリがありません: $1" >&2; return 1; }
  if [[ -z $1 && $dir == "$HOME" ]]; then
    echo "desk: ホームディレクトリで実行しています。リポジトリに cd してから実行するか、desk <dir> で指定してください（本当にホームで開くなら desk ~）" >&2
    return 1
  fi
  local out ws t1 p1 p3
  out=$(herdr workspace create --cwd "$dir" --label "${dir:t}" --focus) || {
    echo "desk: herdr の Space 作成に失敗しました（herdr 内で実行していますか？）" >&2
    return 1
  }
  ws=$(echo "$out" | jq -r '.result.workspace.workspace_id // empty')
  t1=$(echo "$out" | jq -r '.result.root_pane.tab_id // empty')
  p1=$(echo "$out" | jq -r '.result.root_pane.pane_id // empty')
  [[ -z $ws || -z $p1 ]] && { echo "desk: herdr の応答を解析できませんでした" >&2; return 1; }
  herdr tab rename "$t1" claude >/dev/null
  herdr pane run "$p1" "claude" >/dev/null
  p3=$(herdr tab create --workspace "$ws" --cwd "$dir" --label nvim --no-focus | jq -r '.result.root_pane.pane_id // empty')
  [[ -n $p3 ]] && herdr pane run "$p3" "nvim" >/dev/null
}

# ==================================================
# Ghostty ヘルパー関数
# ==================================================
## cd ごとにウィンドウタイトルを更新（git リポジトリ名 > cwd ベース名）
## Mission Control 上で Ghostty ウィンドウを見分けやすくする用途
##
## NOTE: 変数名に `path` を使うと zsh の特殊変数（PATH と連動する配列）と衝突して
##       関数全体が極端に遅くなる（数秒〜十数秒）。必ず別名にすること。
autoload -Uz add-zsh-hook
_ghostty_set_title() {
  # stdout が端末でない（コマンド置換 $(cd ...) の中など）場合は何もしない。
  # エスケープ列が置換結果に混入してパス文字列等を壊すのを防ぐ
  [[ -t 1 ]] || return 0
  local repo_dir name
  repo_dir=$(git rev-parse --show-toplevel 2>/dev/null) || repo_dir=$PWD
  # ディレクトリ名に BEL/ESC が含まれると OSC が途中で閉じて残りが端末に解釈されるので除去する
  name=${repo_dir##*/}
  name=${name//[[:cntrl:]]/}
  printf '\e]2;%s\a' "$name"
}
add-zsh-hook chpwd _ghostty_set_title
_ghostty_set_title


# >>> grok installer >>>
export PATH="$HOME/.grok/bin:$PATH"
fpath=(~/.grok/completions/zsh $fpath)
# <<< grok installer <<<

# 補完の初期化。fpath を足す処理より後に置く
autoload -Uz compinit && compinit -C
