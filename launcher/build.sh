#!/bin/bash
# Mac 用・Windows 用の配布 ZIP を作る（Node.js 公式バイナリを同梱）
#   使い方: launcher/build.sh   → dist/danmitsu-yoyaku-mac.zip, dist/danmitsu-yoyaku-windows.zip
set -euo pipefail
NODE_VERSION="${NODE_VERSION:-v22.23.5}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CACHE="${CACHE:-$ROOT/.cache/node}"
DIST="$ROOT/dist"
NAME=danmitsu-yoyaku
mkdir -p "$CACHE" "$DIST"

get() {   # ダウンロードしてチェックサムを確かめる
  local f="$1"
  [ -f "$CACHE/$f" ] || curl -fsSL -o "$CACHE/$f" "https://nodejs.org/dist/$NODE_VERSION/$f"
  [ -f "$CACHE/SHASUMS256-$NODE_VERSION.txt" ] || curl -fsSL -o "$CACHE/SHASUMS256-$NODE_VERSION.txt" "https://nodejs.org/dist/$NODE_VERSION/SHASUMS256.txt"
  (cd "$CACHE" && grep " $f\$" "SHASUMS256-$NODE_VERSION.txt" | sha256sum -c --quiet -)
}
WIN="node-$NODE_VERSION-win-x64.zip"; ARM="node-$NODE_VERSION-darwin-arm64.tar.gz"; X64="node-$NODE_VERSION-darwin-x64.tar.gz"
get "$WIN"; get "$ARM"; get "$X64"

app() {   # アプリ本体（git に入っているもの。launcher は除く）
  local to="$1"; mkdir -p "$to"
  git -C "$ROOT" archive HEAD | tar -x -C "$to"
  rm -rf "$to/launcher" "$to/.gitignore"
}
crlf() { sed -i 's/\r\{0,1\}$/\r/' "$@"; }

TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT

# ---- Mac ----
M="$TMP/mac/$NAME"; app "$M"; mkdir -p "$M/runtime"
tar -xzf "$CACHE/$ARM" -C "$TMP" "node-$NODE_VERSION-darwin-arm64/bin/node" "node-$NODE_VERSION-darwin-arm64/LICENSE"
tar -xzf "$CACHE/$X64" -C "$TMP" "node-$NODE_VERSION-darwin-x64/bin/node"
cp "$TMP/node-$NODE_VERSION-darwin-arm64/bin/node" "$M/runtime/node-arm64"
cp "$TMP/node-$NODE_VERSION-darwin-x64/bin/node" "$M/runtime/node-x64"
cp "$TMP/node-$NODE_VERSION-darwin-arm64/LICENSE" "$M/runtime/NODE_LICENSE.txt"
cp "$ROOT/launcher/mac/common.sh" "$M/.common.sh"
cp "$ROOT/launcher/mac/"*.command "$ROOT/launcher/mac/README.txt" "$M/"
chmod 755 "$M"/*.command "$M/.common.sh" "$M/runtime/node-arm64" "$M/runtime/node-x64"
rm -f "$DIST/$NAME-mac.zip"; (cd "$TMP/mac" && zip -qry -X "$DIST/$NAME-mac.zip" "$NAME")

# ---- Windows ----
W="$TMP/win/$NAME"; app "$W"; mkdir -p "$W/runtime"
unzip -qj "$CACHE/$WIN" "node-$NODE_VERSION-win-x64/node.exe" "node-$NODE_VERSION-win-x64/LICENSE" -d "$TMP/w"
cp "$TMP/w/node.exe" "$W/runtime/node.exe"; cp "$TMP/w/LICENSE" "$W/runtime/NODE_LICENSE.txt"
cp "$ROOT/launcher/windows/"*.bat "$ROOT/launcher/windows/README.txt" "$W/"
cp "$ROOT/launcher/windows/run-hidden.vbs" "$W/runtime/"
printf '\xEF\xBB\xBF' > "$W/runtime/tools.ps1"; cat "$ROOT/launcher/windows/tools.ps1" >> "$W/runtime/tools.ps1"   # PowerShell 5 用に BOM 付き
printf '\xEF\xBB\xBF' > "$W/README.tmp"; cat "$W/README.txt" >> "$W/README.tmp"; mv "$W/README.tmp" "$W/README.txt"   # メモ帳用に BOM 付き
crlf "$W"/*.bat "$W/README.txt" "$W/runtime/run-hidden.vbs" "$W/runtime/tools.ps1"
rm -f "$DIST/$NAME-windows.zip"; (cd "$TMP/win" && zip -qr -X "$DIST/$NAME-windows.zip" "$NAME")

ls -la "$DIST"
