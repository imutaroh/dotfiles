#!/bin/bash
# macOS 本体のおすすめ設定（トラックパッド・キーボード・Finder・Dock・スクリーンショット）を入れる。
# アプリやシェルの設定は入れない（それは setup-basic.sh）。sudo は使わない。
#
# 使い方（ターミナルにこの 1 行）:
#   /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/imutaroh/dotfiles/main/setup-mac.sh)"
# 何も変えずに、変わる所だけを見る:
#   /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/imutaroh/dotfiles/main/setup-mac.sh)" -- --dry-run
#
# 書き換える前の値は ~/.mac-settings-backup/<日時>/restore.sh に残す。それを bash で実行すると元に戻る。
# もう入っている設定は書き換えないので、何度実行しても同じ結果になる。
# macOS の /bin/bash は 3.2 なので、bash 4 以降の書き方を使わない
set -eu

DRY_RUN=0
for arg in "$@"; do
    case "$arg" in
        --dry-run) DRY_RUN=1 ;;
        *) echo "知らないオプションです: $arg" >&2; exit 2 ;;
    esac
done

# 1 行に 1 つの設定: host|domain|key|type|value|説明
#   host: currentHost ならこの Mac だけの設定（defaults -currentHost）。空なら普通の設定
#   type: bool / int / float / string
SETTINGS="
|com.apple.AppleMultitouchTrackpad|Clicking|bool|true|トラックパッド: タップでクリック
|com.apple.driver.AppleBluetoothMultitouch.trackpad|Clicking|bool|true|トラックパッド（外付け）: タップでクリック
currentHost|NSGlobalDomain|com.apple.mouse.tapBehavior|int|1|トラックパッド: タップでクリック（ログイン画面にも効かせる）
|com.apple.AppleMultitouchTrackpad|TrackpadThreeFingerDrag|bool|true|トラックパッド: 3 本指でドラッグ
|com.apple.AppleMultitouchTrackpad|Dragging|int|0|トラックパッド: 3 本指ドラッグと重なるダブルタップのドラッグを切る
|com.apple.driver.AppleBluetoothMultitouch.trackpad|TrackpadThreeFingerDrag|bool|true|トラックパッド（外付け）: 3 本指でドラッグ
|com.apple.driver.AppleBluetoothMultitouch.trackpad|Dragging|int|0|トラックパッド（外付け）: ダブルタップのドラッグを切る
|com.apple.AppleMultitouchTrackpad|TrackpadThreeFingerVertSwipeGesture|int|0|トラックパッド: 3 本指の上下スワイプを切る（3 本指ドラッグと重なるため。4 本指で使える）
|com.apple.AppleMultitouchTrackpad|TrackpadThreeFingerHorizSwipeGesture|int|0|トラックパッド: 3 本指の左右スワイプを切る（同上）
|com.apple.driver.AppleBluetoothMultitouch.trackpad|TrackpadThreeFingerVertSwipeGesture|int|0|トラックパッド（外付け）: 3 本指の上下スワイプを切る
|com.apple.driver.AppleBluetoothMultitouch.trackpad|TrackpadThreeFingerHorizSwipeGesture|int|0|トラックパッド（外付け）: 3 本指の左右スワイプを切る
|NSGlobalDomain|com.apple.trackpad.scaling|float|2|トラックパッド: カーソルの速さを速めに（最速は 3）
|NSGlobalDomain|KeyRepeat|int|2|キーボード: キーリピートを最速に
|NSGlobalDomain|InitialKeyRepeat|int|15|キーボード: リピートが始まるまでを最短に
|NSGlobalDomain|com.apple.keyboard.fnState|bool|true|キーボード: F1、F2 などを標準のファンクションキーとして使う
|com.apple.finder|FXPreferredViewStyle|string|clmv|Finder: カラム表示にする
|NSGlobalDomain|AppleShowAllExtensions|bool|true|Finder: すべての拡張子を表示する
|com.apple.finder|ShowPathbar|bool|true|Finder: パスバーを表示する
|com.apple.finder|NewWindowTarget|string|PfLo|Finder: 新しいウインドウでダウンロードを開く
|com.apple.finder|NewWindowTargetPath|string|file://$HOME/Downloads/|Finder: 新しいウインドウで開く場所
|com.apple.desktopservices|DSDontWriteNetworkStores|bool|true|Finder: ネットワークドライブに .DS_Store を作らない
|com.apple.desktopservices|DSDontWriteUSBStores|bool|true|Finder: USB ドライブに .DS_Store を作らない
|com.apple.dock|show-recents|bool|false|Dock: 最近使ったアプリを表示しない
|com.apple.dock|autohide|bool|true|Dock: 自動的に隠す
|com.apple.dock|autohide-delay|float|0|Dock: 出てくるまでの待ち時間をなくす
|com.apple.dock|autohide-time-modifier|float|0.7|Dock: 出てくるアニメーションの時間
|com.apple.screencapture|location|string|$HOME/Downloads|スクリーンショット: 保存先をダウンロードにする
|com.apple.screencapture|name|string|screenshot|スクリーンショット: ファイル名を screenshot 〜 にする
"

# 手で設定するもの（好みが分かれる、またはコマンドで確実に変えられないもの）
MANUAL="トラックパッドのスクロールの速さ: システム設定 > アクセシビリティ > ポインタコントロール > トラックパッドオプション
Caps Lock を Control などに割り当てる: システム設定 > キーボード > キーボードショートカット > 修飾キー
コンピュータ名: システム設定 > 一般 > 共有 > ローカルホスト名
ログイン画面の画像・壁紙・スクリーンセーバー: システム設定 > ユーザとグループ / 壁紙 / スクリーンセーバ
ディスプレイをオフにするまでの時間: システム設定 > ロック画面
Apple Watch でロックを解除: システム設定 > Touch ID とパスワード
Dock から要らないアプリを外す: アイコンを右クリック > オプション > Dock から削除
Finder のサイドバー: Finder > 設定 > サイドバー
メニューバーに音量・Bluetooth・バッテリーを出す: システム設定 > コントロールセンター（macOS の版で設定の名前が変わるので、コマンドでは変えない）"

# defaults の型の名前（read-type が返すもの）と、write に渡す型の名前
write_flag() {
    case "$1" in
        bool|boolean) echo "-bool" ;;
        int|integer) echo "-int" ;;
        float) echo "-float" ;;
        *) echo "-string" ;;
    esac
}

# bool は defaults read が 1 / 0 を返すので、比べる前にそろえる
normalize() {
    case "$1|$2" in
        bool*\|true) echo 1 ;;
        bool*\|false) echo 0 ;;
        *) echo "$2" ;;
    esac
}

BACKUP_DIR="$HOME/.mac-settings-backup/$(date +%Y%m%d-%H%M%S)"
RESTORE="$BACKUP_DIR/restore.sh"
changed=0

add_restore() {
    if [ ! -f "$RESTORE" ]; then
        mkdir -p "$BACKUP_DIR"
        printf '#!/bin/bash\n# setup-mac.sh が書き換える前の値に戻す\n' > "$RESTORE"
    fi
    echo "$*" >> "$RESTORE"
}

while IFS='|' read -r host domain key type value label; do
    [ -n "$domain" ] || continue
    hostflag=""
    [ "$host" = currentHost ] && hostflag="-currentHost"
    # $hostflag は空か -currentHost の 1 語なので、わざと引用符で囲まない
    # shellcheck disable=SC2086
    if cur_type="$(defaults $hostflag read-type "$domain" "$key" 2>/dev/null)"; then
        cur_type="${cur_type#Type is }"
        # shellcheck disable=SC2086
        cur="$(defaults $hostflag read "$domain" "$key")"
        if [ "$(normalize "$cur_type" "$cur")" = "$(normalize "$type" "$value")" ]; then
            echo "そのまま: $label"
            continue
        fi
        if [ "$cur_type" = boolean ]; then
            [ "$cur" = 1 ] && cur=true || cur=false
        fi
        undo="$(printf 'defaults %s write %q %q %s %q' "$hostflag" "$domain" "$key" "$(write_flag "$cur_type")" "$cur")"
        shown="$cur"
    else
        undo="$(printf 'defaults %s delete %q %q' "$hostflag" "$domain" "$key")"
        shown="（未設定）"
    fi
    changed=$((changed + 1))
    if [ "$DRY_RUN" = 1 ]; then
        echo "[dry-run] 変える: ${label}（${shown} → ${value}）"
        continue
    fi
    add_restore "$undo"
    # shellcheck disable=SC2086
    defaults $hostflag write "$domain" "$key" "$(write_flag "$type")" "$value"
    echo "変えました: $label"
done <<EOF
$SETTINGS
EOF

if [ "$DRY_RUN" = 1 ]; then
    echo "==> dry-run なので何も変えていません（変わる設定: ${changed} 件）"
    exit 0
fi

if [ "$changed" -gt 0 ]; then
    # Dock・Finder・スクリーンショットの設定を反映する（開いている Finder のウインドウは閉じる）
    for app in Dock Finder SystemUIServer; do
        killall "$app" >/dev/null 2>&1 || true
    done
    echo "==> ${changed} 件を変えました。元に戻すときは: bash ${RESTORE}"
    echo "==> キーボードとトラックパッドの一部は、ログアウトし直すと効きます"
else
    echo "==> 変える設定はありませんでした"
fi

echo ""
echo "次の設定は、好みに合わせて手で変えてください:"
echo "$MANUAL" | sed 's/^/  - /'
