// 予約王 メンエス：バックアップから data フォルダを戻す
//   使い方:  node restore.js <バックアップのファイル> [戻す先の data フォルダ]
//     例:    node restore.js yoyakuou-backup-2026-12-24-0130.jsonl.gz
//   戻す先に master.json がすでにあるときは止まります。上書きするときは最後に --force を付けます。
//   サーバーを止めてから行ってください（VPS では sudo systemctl stop yoyaku）。
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const args = process.argv.slice(2).filter((a) => a !== '--force');
const force = process.argv.includes('--force');
const src = args[0], dest = path.resolve(args[1] || path.join(__dirname, 'data'));
if (!src) { console.log('使い方: node restore.js <バックアップのファイル> [戻す先の data フォルダ] [--force]'); process.exit(1); }
if (fs.existsSync(path.join(dest, 'master.json')) && !force) {
  console.log('戻す先（' + dest + '）にはすでにデータがあります。上書きするときは --force を付けてください。');
  process.exit(1);
}
const lines = zlib.gunzipSync(fs.readFileSync(src)).toString('utf8').split('\n').filter(Boolean);
const head = JSON.parse(lines[0]);
if (head.app !== 'yoyakuou-menes' || head.v !== 1) { console.log('このファイルは予約王 メンエスのバックアップではありません。'); process.exit(1); }
let n = 0;
lines.slice(1).forEach((line) => {
  const o = JSON.parse(line);
  const to = path.resolve(dest, o.p);
  if (to !== dest && !to.startsWith(dest + path.sep)) throw new Error('場所が正しくありません: ' + o.p);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to, Buffer.from(o.d, 'base64'));
  n++;
});
console.log(head.at + ' のバックアップから ' + n + ' ファイルを戻しました（写真' + (head.photos ? 'あり' : 'なし') + '）→ ' + dest);
