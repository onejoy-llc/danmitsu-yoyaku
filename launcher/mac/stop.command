#!/bin/bash
# 予約サーバーを止めます（自動起動がオンの場合、次にログインしたときにまた起動します）
source "$(dirname "$0")/.common.sh"
launchctl bootout "gui/$(id -u)/$LABEL" >/dev/null 2>&1
pkill -f "$APP/runtime/node-.* $APP/server.js" >/dev/null 2>&1
sleep 1
if alive; then echo "止められませんでした。パソコンを再起動してください。"; else echo "サーバーを止めました。"; fi
