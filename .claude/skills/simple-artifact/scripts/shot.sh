#!/bin/bash
# Artifact 用の HTML を、公開する前にヘッドレスの Chrome で画像にする。
# （hview のページは、hview スキルにある render.mjs の手順で撮る）
# 使い方: shot.sh <ページ.html> [出力先のフォルダ]
#   PC 幅（1280px）とスマホ幅（400px）で撮る。トグル（details）を全部開いた PC 幅も 1 枚撮る。
#   Artifact はライトだけで作る決まりなので、見る人の設定がダークでも明るく映ることを確かめるために、
#   data-theme="dark" を付けて撮る。暗く映ったら、ページにダーク用の定義が残っている。
# 高さは SHOT_HEIGHT（既定 2400）。ページが長くて切れるときは大きくする。
set -euo pipefail

page="${1:?使い方: shot.sh <ページ.html> [出力先のフォルダ]}"
[ -f "$page" ] || { echo "ファイルが無い: $page" >&2; exit 1; }
src_dir="$(cd "$(dirname "$page")" && pwd)"
out_dir="${2:-$src_dir/shots}"
height="${SHOT_HEIGHT:-2400}"
chrome="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
[ -x "$chrome" ] || { echo "Chrome が見つからない: $chrome（CHROME で場所を渡す）" >&2; exit 1; }
mkdir -p "$out_dir"
out_dir="$(cd "$out_dir" && pwd)"
name="$(basename "${page%.*}")"

# Artifact の HTML は <html> や <body> を書かない断片なので、撮るときだけ外側を足す。
# 画像の相対パスが元の場所から読めるように base を付ける。
shoot() {
  local label="$1" width="$2" theme="$3" open="$4"
  local wrap="$out_dir/.$name-$label.html" frame="$out_dir/.$name-$label-frame.html"
  local png="$out_dir/$name-$label.png" target="$wrap" win="$width"
  {
    printf '<!doctype html><html data-theme="%s"%s><head><meta charset="utf-8">' "$theme" "$open"
    printf '<meta name="viewport" content="width=device-width, initial-scale=1"><base href="file://%s/">' "$src_dir"
    printf '<style>body{margin:0;font:14px system-ui,sans-serif}img{max-width:100%%}</style></head><body>'
    cat "$page"
    if [ -n "$open" ]; then
      printf '<script>document.querySelectorAll("details").forEach(function(d){d.open=true})</script>'
    fi
    printf '</body></html>'
  } > "$wrap"
  # Chrome の窓は 500px より狭くならない。狭い幅は、その幅の iframe に入れて撮る。
  # 画像は 500px 幅になり、左の 400px がページ、右の灰色は余り。
  if [ "$width" -lt 500 ]; then
    printf '<!doctype html><body style="margin:0;background:#999"><iframe src="file://%s" style="display:block;border:0;width:%spx;height:%spx"></iframe>' \
      "$wrap" "$width" "$height" > "$frame"
    target="$frame" win=500
  fi
  "$chrome" --headless=new --hide-scrollbars --force-device-scale-factor=1 --allow-file-access-from-files \
    --window-size="$win,$height" --virtual-time-budget=3000 \
    --screenshot="$png" "file://$target" >/dev/null 2>&1
  trash "$wrap" 2>/dev/null || true
  if [ -f "$frame" ]; then trash "$frame" 2>/dev/null || true; fi
  echo "$png"
}

shoot pc 1280 dark ""
shoot sp 400 dark ""
shoot pc-open 1280 dark ' data-shot="open"'
