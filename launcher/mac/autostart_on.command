#!/bin/bash
# パソコンにログインしたら、予約サーバーが自動で起動するようにします
source "$(dirname "$0")/.common.sh"

# デスクトップ・書類・ダウンロード・iCloud の中だと、macOS の制限で自動起動のサーバーがファイルを読めない
case "$APP" in
  "$HOME/Desktop"*|"$HOME/Documents"*|"$HOME/Downloads"*|"$HOME/Library/Mobile Documents"*)
    echo "このフォルダは「デスクトップ」「書類」「ダウンロード」の中にあるため、自動起動に使えません。"
    echo ""
    echo "フォルダ「$(basename "$APP")」を、ホームフォルダ（家のマーク・$(basename "$HOME")）に移してから、"
    echo "移した先の autostart_on.command をもう一度開いてください。"
    open "$HOME"
    read -r -p "Enter キーで閉じます"; exit 1 ;;
esac

# 手で起動したサーバーが動いていれば止める
pkill -f "$APP/runtime/node-.* $APP/server.js" >/dev/null 2>&1
launchctl bootout "gui/$(id -u)/$LABEL" >/dev/null 2>&1
sleep 1

mkdir -p "$HOME/Library/LaunchAgents"
x() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }   # XML 用にエスケープ
cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array><string>$(x "$NODE")</string><string>$(x "$APP/server.js")</string></array>
  <key>WorkingDirectory</key><string>$(x "$APP")</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$(x "$LOG")</string>
  <key>StandardErrorPath</key><string>$(x "$LOG")</string>
</dict>
</plist>
EOF
launchctl bootstrap "gui/$(id -u)" "$PLIST"

if wait_alive; then
  echo "自動起動をオンにしました。次からはパソコンにログインすると、サーバーが自動で起動します。"
  echo "（止まってしまっても自動で起動し直します）"
  open "http://localhost:$PORT/admin/"
else
  fail_log
fi
echo ""
echo "※ フォルダを移動したり名前を変えたりしたときは、autostart_on.command をもう一度開いてください。"
read -r -p "Enter キーで閉じます"
