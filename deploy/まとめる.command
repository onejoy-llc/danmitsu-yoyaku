#!/bin/bash
# サーバーへ送るファイル（yoyaku.tar.gz）を作ります。ダブルクリックで実行。
# 中には data フォルダ（店舗・予約のお客様情報・入金・メッセージ・エステ魂のログイン情報）が入ります。
# 自分のサーバー以外には送らないでください。
cd "$(dirname "$0")/.." || exit 1
[ -f data/master.json ] || { echo "data/master.json がありません。先に一度 node server.js で起動してください。"; read -r -p "Enterで閉じます"; exit 1; }
rm -f deploy/yoyaku.tar.gz
COPYFILE_DISABLE=1 tar -czf deploy/yoyaku.tar.gz --exclude='.DS_Store' --exclude='*.tmp' --exclude='data/deleted' --exclude='data/backup' --exclude='manual/build.py' server.js estama.js restore.js index.html admin css js master img manual data
echo "できました： $(pwd)/deploy/yoyaku.tar.gz"
ls -lh deploy/yoyaku.tar.gz | awk '{print "大きさ：", $5}'
read -r -p "Enterで閉じます"
