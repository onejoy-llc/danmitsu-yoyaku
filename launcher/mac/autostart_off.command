#!/bin/bash
# 自動起動をやめます（サーバーも止まります）
source "$(dirname "$0")/.common.sh"
launchctl bootout "gui/$(id -u)/$LABEL" >/dev/null 2>&1
rm -f "$PLIST"
pkill -f "$APP/runtime/node-.* $APP/server.js" >/dev/null 2>&1
echo "自動起動をオフにして、サーバーを止めました。"
echo "使うときは start.command を開いてください。"
read -r -p "Enter キーで閉じます"
