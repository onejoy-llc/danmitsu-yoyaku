#!/bin/bash
# 予約王 メンエス ― VPS（Ubuntu）への設置
#   使い方：  sudo bash setup.sh 使うドメイン      例： sudo bash setup.sh yoyaku.example.com
#   同じ場所に yoyaku.tar.gz（まとめる.command で作ったもの）を置いてから実行します。
#   もう一度実行すると、プログラムだけ新しいものに入れ替えます（data フォルダ＝店舗・予約・入金・メッセージはそのまま残します）。
#   同じサーバーでほかのサイト（更新王など）が動いていても、そちらの設定は変えません。
set -euo pipefail

DOMAIN="${1:-}"
APP=/opt/yoyaku
USERNAME=yoyaku
PORT=8793
HERE="$(cd "$(dirname "$0")" && pwd)"
PACK="$HERE/yoyaku.tar.gz"

if [ "$(id -u)" != "0" ]; then echo "先頭に sudo を付けて実行してください。"; exit 1; fi
if ! [[ "$DOMAIN" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]]; then echo "ドメインを付けて実行してください。 例： sudo bash setup.sh yoyaku.example.com"; exit 1; fi
if [ ! -f "$PACK" ]; then echo "yoyaku.tar.gz が見つかりません。setup.sh と同じ場所に置いてください。"; exit 1; fi
if ! grep -qi ubuntu /etc/os-release; then echo "Ubuntu 用の手順です。OS を確認してください。"; exit 1; fi

echo "== 1/6 必要なものを入れます =="
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https ufw

echo "== 2/6 Node.js を入れます =="
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  mkdir -p /etc/apt/keyrings
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_24.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
  apt-get update -y
  apt-get install -y nodejs
fi
node -v

echo "== 3/6 https 用の中継（Caddy）を入れます =="
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
  : > /etc/caddy/Caddyfile        # 入れたばかりのときの見本ページは使わない
fi

echo "== 4/6 プログラムを置きます =="
id "$USERNAME" >/dev/null 2>&1 || useradd --system --home "$APP" --shell /usr/sbin/nologin "$USERNAME"
systemctl stop yoyaku 2>/dev/null || true
mkdir -p "$APP"
TMP="$(mktemp -d)"
tar -xzf "$PACK" -C "$TMP"
# プログラムは入れ替える
for d in admin css js master img; do rm -rf "$APP/$d"; cp -R "$TMP/$d" "$APP/$d"; done
cp "$TMP/server.js" "$TMP/estama.js" "$TMP/restore.js" "$TMP/index.html" "$APP/"
# 店舗向けの設定手順書（入っているときだけ入れ替える）
if [ -d "$TMP/manual" ]; then rm -rf "$APP/manual"; cp -R "$TMP/manual" "$APP/manual"; fi
# data は、サーバーにまだ無いときだけ Mac のものを入れる（あるときは触らない）
if [ ! -f "$APP/data/master.json" ]; then
  if [ ! -f "$TMP/data/master.json" ]; then echo "data/master.json が入っていません。まとめる.command で作り直してください。"; rm -rf "$TMP"; exit 1; fi
  mkdir -p "$APP/data"
  cp -R "$TMP/data/." "$APP/data/"
  echo "   Mac のデータ（店舗・予約・入金・メッセージ）を入れました。"
else
  echo "   サーバーのデータはそのまま残しました。"
fi
rm -rf "$TMP"
chown -R "$USERNAME:$USERNAME" "$APP"
chmod 700 "$APP/data"

echo "== 5/6 自動で起動するようにします =="
cat > /etc/systemd/system/yoyaku.service <<UNIT
[Unit]
Description=Yoyakuou Menes
After=network-online.target
Wants=network-online.target

[Service]
User=$USERNAME
WorkingDirectory=$APP
Environment=PORT=$PORT
Environment=HOST=127.0.0.1
Environment=PROXY=1
Environment=TZ=Asia/Tokyo
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=5
TimeoutStopSec=15
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ProtectHome=true

[Install]
WantedBy=multi-user.target
UNIT

# このサイトの分だけ別ファイルに書く（ほかのサイトの設定は書き換えない）
mkdir -p /etc/caddy/sites
cat > /etc/caddy/sites/yoyaku.caddy <<CADDY
$DOMAIN {
	encode gzip
	request_body {
		max_size 10MB
	}
	reverse_proxy 127.0.0.1:$PORT
}
CADDY
grep -q '^import /etc/caddy/sites/\*\.caddy' /etc/caddy/Caddyfile || printf '\nimport /etc/caddy/sites/*.caddy\n' >> /etc/caddy/Caddyfile
if ! caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; then
  echo "https の中継の設定に問題があります。次の表示を確認してください："
  caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile || true
  exit 1
fi

echo "== 6/6 入口を開けて、起動します =="
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null
systemctl daemon-reload
systemctl enable --now yoyaku
systemctl reload caddy 2>/dev/null || systemctl restart caddy
sleep 4
systemctl --no-pager --lines=0 status yoyaku | head -5 || true

echo
echo "設置が終わりました。"
echo "  マスター管理画面   https://$DOMAIN/master/"
echo "  予約サイト         https://$DOMAIN/s/店舗のURL名/"
echo "  店舗管理画面       https://$DOMAIN/s/店舗のURL名/admin/"
echo
echo "うまく開かないときは、次の表示を確認してください："
echo "  sudo journalctl -u yoyaku -n 40 --no-pager"
