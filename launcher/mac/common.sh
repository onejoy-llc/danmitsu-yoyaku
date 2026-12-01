#!/bin/bash
# 起動用スクリプトの共通部分（直接は実行しません）
APP="$(cd "$(dirname "$0")" && pwd)"
PORT=8793
LABEL="jp.onejoy.danmitsu-yoyaku"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
case "$(uname -m)" in
  arm64) NODE="$APP/runtime/node-arm64" ;;
  *)     NODE="$APP/runtime/node-x64" ;;
esac
mkdir -p "$APP/data"
LOG="$APP/data/server.log"

alive() { curl -s --max-time 2 "http://localhost:$PORT/api/ping" >/dev/null 2>&1; }
wait_alive() {
  for _ in $(seq 1 30); do alive && return 0; sleep 0.5; done
  return 1
}
fail_log() {
  echo ""
  echo "サーバーを起動できませんでした。最後の記録："
  echo "----------------------------------------"
  tail -n 20 "$LOG" 2>/dev/null
  echo "----------------------------------------"
}
autostart_on() { [ -f "$PLIST" ]; }
