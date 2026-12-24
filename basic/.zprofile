# 基本セットだけを入れた Mac の ~/.zprofile（setup-basic.sh がリンクする）。
# 作者の ~/.zprofile（リポジトリ直下の .zprofile）から、Claude Code・Herdr・私的なツールの部分を除いたもの

# ==================================================
# Homebrew（Apple Silicon / Intel Mac 両対応）
# ==================================================
if [[ -f /opt/homebrew/bin/brew ]]; then
  eval "$(/opt/homebrew/bin/brew shellenv)"
elif [[ -f /usr/local/bin/brew ]]; then
  eval "$(/usr/local/bin/brew shellenv)"
fi

# ==================================================
# PATH 設定
# ==================================================
export PATH="$HOME/.local/bin:$PATH"

# 自分だけの設定は ~/.zprofile.local に書く
[[ -r ~/.zprofile.local ]] && source ~/.zprofile.local
