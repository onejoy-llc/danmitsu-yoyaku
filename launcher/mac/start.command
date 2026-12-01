#!/bin/bash
# 予約サーバーを起動して、管理画面を開きます
source "$(dirname "$0")/.common.sh"
cd "$APP" || exit 1

if alive; then
  echo "サーバーはすでに動いています。"
else
  echo "サーバーを起動しています…"
  if autostart_on; then
    launchctl kickstart -k "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || launchctl bootstrap "gui/$(id -u)" "$PLIST" 2>/dev/null
  else
    nohup "$NODE" "$APP/server.js" >> "$LOG" 2>&1 &
    disown
  fi
  if ! wait_alive; then fail_log; read -r -p "Enter キーで閉じます"; exit 1; fi
fi
open "http://localhost:$PORT/admin/"
echo ""
echo "管理画面を開きました。  予約サイト: http://localhost:$PORT/"
echo "このウィンドウは閉じてかまいません（サーバーは動き続けます）。"
