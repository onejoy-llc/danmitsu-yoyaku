// 予約王 メンエス：メンエス店向け予約サイトの販売用サーバー（追加インストール不要・Node.js だけで動きます）
//   起動:  node server.js
//     マスター管理画面   http://localhost:8793/master/            店舗の発行・入金確認・停止/再開
//     予約サイト         http://localhost:8793/s/<店舗のURL名>/
//     店舗管理画面       http://localhost:8793/s/<店舗のURL名>/admin/   （IDとパスワードでログイン）
//   データはすべて data/ フォルダに入ります（data/master.json と data/shops/<店舗>/）。
const http = require('http');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const zlib = require('zlib');
const estama = require('./estama');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 8793;
const HOST = process.env.HOST || undefined;           // 公開サーバーでは 127.0.0.1（https の中継だけが入口になる）
const PROXY = process.env.PROXY === '1';              // https の中継（Caddy など）の後ろで動かすときは 1
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');   // 保存先（ふだんは data/）
const SHOPS_DIR = path.join(DATA_DIR, 'shops');
const MASTER_JSON = path.join(DATA_DIR, 'master.json');
const ROOT_IMG = path.join(ROOT, 'img');
const EST_EVERY_MIN = 10;                             // エステ魂の自動取り込みの間隔（分）
const SESSION_HOURS = 12;                             // ログインが続く時間

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.pdf': 'application/pdf' };

function writeAtomic(file, text) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}
const escHtml = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/* ---------- 日付 ---------- */
const pad2 = (n) => String(n).padStart(2, '0');
const isoOf = (d) => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
const today = () => isoOf(new Date());
const dateOf = (s) => { const p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); };
const daysBetween = (a, b) => Math.round((dateOf(b) - dateOf(a)) / 86400000);   // a から b まで何日
function addMonths(s, n) {                            // 月末をまたぐときは月末に合わせる（1/31 + 1か月 = 2/28）
  const d = dateOf(s), day = d.getDate();
  const t = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
  t.setDate(Math.min(day, last));
  return isoOf(t);
}

/* ---------- 入力チェック ---------- */
const isTime = (s) => typeof s === 'string' && /^\d{1,2}:\d{2}$/.test(s);
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const str = (v, max) => String(v == null ? '' : v).slice(0, max);
const toMin = (hm) => { const p = hm.split(':'); return +p[0] * 60 + +p[1]; };
const hm = (m) => Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0');   // 深夜は 25:00 のように24時を超えて書く（出勤表と同じ形）
// 深夜をまたぐ出勤（例 18:00〜26:00）に「1:00」で届いた開始時間は、翌1時（25:00）として扱う
const lateStart = (e, start) => (e && start < toMin(e.from) && start + 1440 < toMin(e.to) ? start + 1440 : start);
const posInt = (v, dflt) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? Math.min(n, 9999) : dflt; };
const cleanBreaks = (list) => (Array.isArray(list) ? list : []).filter((b) => b && isTime(b.from) && isTime(b.to) && toMin(b.to) > toMin(b.from))
  .map((b) => ({ from: b.from, to: b.to })).sort((a, b) => toMin(a.from) - toMin(b.from)).slice(0, 10);

// その時間に予約を入れられるか（予約サイトの js/app.js と同じ決まり）
//   出勤時間内・満員でない・予約済み/休憩と重ならない・前後の予約とインターバルを空ける・コース上限
function bookable(girl, e, start, min) {
  if (!e) return 'この日の出勤が登録されていません';
  if (e.full) return 'この日は満員です';
  if (girl.maxMin && min > girl.maxMin) return girl.name + ' さんは ' + girl.maxMin + '分までのコースです';
  if (start < toMin(e.from) || start + min > toMin(e.to)) return '出勤時間に収まりません';
  const iv = girl.interval || 0, end = start + min;
  const hit = (a, b, list) => list.some(([x, y]) => x < b && y > a);
  const booked = (e.booked || []).map((t) => [toMin(t), toMin(t) + 10]);
  const breaks = (e.breaks || []).map((b) => [toMin(b.from), toMin(b.to)]);
  if (hit(start, end, booked)) return 'ほかの予約と重なっています';
  if (hit(start, end, breaks)) return '休憩の時間と重なっています';
  if (iv && (hit(start - iv, start, booked) || hit(end, Math.min(end + iv, toMin(e.to)), booked))) return '前後の予約との間に ' + iv + '分 のインターバルが必要です';
  return '';
}

/* ---------- マスターのデータ（店舗の一覧・契約・入金） ---------- */
function readMaster() {
  let m;
  try { m = JSON.parse(fs.readFileSync(MASTER_JSON, 'utf8')); } catch (e) { m = {}; }
  m.shops = Array.isArray(m.shops) ? m.shops : [];
  m.settings = Object.assign({ fee: 0, noticeDays: 5, seller: '', bank: '' }, m.settings || {});
  return m;
}
function writeMaster(m) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  writeAtomic(MASTER_JSON, JSON.stringify(m, null, 1));
  try { fs.chmodSync(MASTER_JSON, 0o600); } catch (e) { /* Windows では効かないことがある */ }
}
const isSlug = (s) => typeof s === 'string' && /^[a-z0-9][a-z0-9-]{2,29}$/.test(s);

// パスワードはそのまま保存せず、元に戻せない形（scrypt）で保存する
function hashPass(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { salt, hash: crypto.scryptSync(String(pw), salt, 32).toString('hex') };
}
function checkPass(pw, rec) {
  if (!rec || !rec.salt || !rec.hash) return false;
  const a = crypto.scryptSync(String(pw), rec.salt, 32), b = Buffer.from(rec.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function newPassword() {                              // 読み間違えやすい文字（0 O 1 l I）を除いた10文字
  const abc = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.randomBytes(10), (b) => abc[b % abc.length]).join('');
}

// 契約の状態：suspended（停止中）／expired（期限切れ）／soon（期限間近）／active（利用中）
// 有効期限が空（''）の店舗は「期限なし」：期限切れにも期限間近にもならない（止めるのは停止だけ）
function licenseOf(shop, settings) {
  const left = shop.expiresAt ? daysBetween(today(), shop.expiresAt) : null;  // 期限日当日は 0（まだ使える）
  const state = shop.suspended ? 'suspended' : left === null ? 'active' : left < 0 ? 'expired' : left <= settings.noticeDays ? 'soon' : 'active';
  return { state, expiresAt: shop.expiresAt, daysLeft: left, open: state === 'active' || state === 'soon' };
}

/* ---------- ログイン ---------- */
const sessions = new Map();                           // 合言葉 → { kind, slug, exp }
function newSession(kind, slug) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { kind, slug: slug || '', exp: Date.now() + SESSION_HOURS * 3600000 });
  return token;
}
function cookies(req) {
  const out = {};
  String(req.headers.cookie || '').split(';').forEach((c) => { const i = c.indexOf('='); if (i > 0) out[c.slice(0, i).trim()] = c.slice(i + 1).trim(); });
  return out;
}
function sessionOf(req, name, kind, slug) {
  const token = cookies(req)[name], s = token && sessions.get(token);
  if (!s) return null;
  if (s.exp < Date.now()) { sessions.delete(token); return null; }
  return s.kind === kind && s.slug === (slug || '') ? s : null;
}
function dropSessions(kind, slug) { sessions.forEach((s, t) => { if (s.kind === kind && s.slug === (slug || '')) sessions.delete(t); }); }
function cookie(req, name, value, cookiePath, clear) {
  const secure = PROXY || req.headers['x-forwarded-proto'] === 'https' || req.socket.encrypted ? '; Secure' : '';
  return name + '=' + value + '; Path=' + cookiePath + '; HttpOnly; SameSite=Strict' + secure + (clear ? '; Max-Age=0' : '; Max-Age=' + SESSION_HOURS * 3600);
}
const tries = new Map();                              // ログインの失敗（同じ接続元から10分に10回まで）
function loginBlocked(ip) { return (tries.get(ip) || []).filter((t) => Date.now() - t < 600000).length >= 10; }
function loginFailed(ip) { const l = (tries.get(ip) || []).filter((t) => Date.now() - t < 600000); l.push(Date.now()); tries.set(ip, l); }

/* ---------- HTTP の部品 ---------- */
function send(res, code, body, type, headers) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  res.writeHead(code, Object.assign({ 'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }, headers || {}));
  res.end(buf);
}
function body(req, limit) {
  return new Promise((ok, ng) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > limit) { ng(new Error('データが大きすぎます')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { ok(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { ng(new Error('JSONが読めません')); } });
    req.on('error', ng);
  });
}
// 接続元。中継の後ろでは、中継が付けた X-Forwarded-For の最後の値を使う
const ipOf = (req) => (PROXY && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim()) || req.socket.remoteAddress;
// このパソコンから開いているか。中継の後ろでは全部が 127.0.0.1 に見えるので、いつも「いいえ」にする
const isLocal = (req) => !PROXY && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
const recent = new Map();         // 連続投稿よけ（同じ接続元から1分に5件まで）
function tooMany(ip) {
  const now = Date.now(), list = (recent.get(ip) || []).filter((t) => now - t < 60000);
  list.push(now); recent.set(ip, list);
  return list.length > 5;
}
function sendFile(res, abs) {
  const type = MIME[path.extname(abs).toLowerCase()];
  if (!type) return send(res, 404, 'Not found', 'text/plain');
  fs.readFile(abs, (err, buf) => err ? send(res, 404, 'Not found', 'text/plain') : send(res, 200, buf, type));
}
const safeName = (s) => /^[\w.-]+$/.test(s) && !s.startsWith('.');

// 店名を HTML に書き込んで返す（JavaScript を読まない検索エンジンや、表示直後のちらつき対策）
function htmlFor(file, shop) {
  const full = shop.brand + (shop.kana ? '-' + shop.kana + '-' : ' ') + shop.branch;
  const sub = [shop.kana, shop.branch].filter(Boolean).join('　');
  const rules = file === 'index.html' ? [
    [/(<title>)[^<]*(<\/title>)/, full + '｜ご予約'],
    [/(<meta name="description" content=")[^"]*(")/, full + 'のご予約ページ。出勤セラピストと空き時間を確認して、そのままご予約いただけます。'],
    [/(<span class="bar__brand" id="barBrand">)[^<]*(<\/span>)/, shop.brand],
    [/(<span class="bar__sub" id="barSub">)[^<]*(<\/span>)/, sub],
    [/(<img id="heroImg" alt=")[^"]*(")/, full],
    [/(<p class="foot__name" id="footName">)[^<]*(<\/p>)/, full]
  ] : [
    [/(<title>)[^<]*(<\/title>)/, shop.brand + ' 管理画面'],
    [/(<b id="topBrand">)[^<]*(<\/b>)/, shop.brand]
  ];
  let html = fs.readFileSync(path.join(ROOT, file), 'utf8');
  rules.forEach(([re, val]) => { html = html.replace(re, (m, a, b) => a + escHtml(val) + b); });
  return html;
}
function closedPage() {
  return '<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">' +
    '<title>ただいまご利用いただけません</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#faf8f3;color:#211d17;font-family:-apple-system,BlinkMacSystemFont,"Hiragino Sans","Noto Sans JP","Yu Gothic",Meiryo,sans-serif}' +
    'main{padding:32px 24px;max-width:420px;text-align:center}h1{font-size:19px;font-weight:600;letter-spacing:.08em;margin:0 0 14px;font-family:"Hiragino Mincho ProN","Yu Mincho",serif}p{margin:0;font-size:14px;line-height:1.9;color:#5d564b}</style></head>' +
    '<body><main><h1>ただいまご利用いただけません</h1><p>このページは現在、公開を停止しています。<br>ご予約・お問い合わせは、店舗へ直接ご連絡ください。</p></main></body></html>';
}

/* ---------- 店舗ごとの処理（予約・出勤・エステ魂） ---------- */
const cores = new Map();
function coreOf(slug) {
  if (!cores.has(slug)) cores.set(slug, makeCore(slug));
  return cores.get(slug);
}
function emptyData(name) {
  return { shop: { name, brand: name, kana: '', branch: '', en: '', access: [], hours: '', freeHours: '', freeFrom: '10:00', freeTo: '24:00',
    tel: '', pay: [], lead: '', recruit: '', hero: '', freeNote: 'フリーの場合は予定が空いているか確認して、のちほど連絡させていただきます。', asOf: '',
    rooms: [], shiftOrder: 'time', notice: '', noticeCast: '', badges: [], tierOn: false, tierGold: 999, tierRed: 999, tierBlue: 999 },
  girls: [], days: {}, courses: [] };
}

function makeCore(slug) {
  const DIR = path.join(SHOPS_DIR, slug);
  const DATA_JSON = path.join(DIR, 'data.json');
  const RES_JSON = path.join(DIR, 'reservations.json');
  const EST_JSON = path.join(DIR, 'estama.json');      // エステ魂のログイン情報（サーバーの中だけに保存）
  const IMG_DIR = path.join(DIR, 'img');
  const log = (...a) => console.log('[' + slug + ']', ...a);
  fs.mkdirSync(IMG_DIR, { recursive: true });

  function readData() { return JSON.parse(fs.readFileSync(DATA_JSON, 'utf8')); }
  function readRes() { try { return JSON.parse(fs.readFileSync(RES_JSON, 'utf8')); } catch (e) { return []; } }
  function writeRes(list) { fs.mkdirSync(DIR, { recursive: true }); writeAtomic(RES_JSON, JSON.stringify(list, null, 1)); }
  // ネット予約件数のバッジ（金・赤・青）：直近30日に予約サイトで受け付けて確定した件数で決める（取消・手動予約は数えない）
  function applyTiers(d) {
    const s = d.shop, on = !!s.tierOn;
    const now = new Date(), from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 30);
    const iso = (x) => x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
    const lo = iso(from), hi = iso(now), count = {};
    if (on) readRes().forEach((r) => {   // 予約サイトで受け付けた日（createdAt）が直近30日のもの
      const at = iso(new Date(r.createdAt));
      if (r.status === 'confirmed' && r.source !== 'manual' && r.girl_id && at >= lo && at <= hi) count[r.girl_id] = (count[r.girl_id] || 0) + 1;
    });
    d.girls.forEach((g) => {
      const n = count[g.id] || 0;
      const t = !on ? 0 : n >= (s.tierGold || Infinity) ? 3 : n >= (s.tierRed || Infinity) ? 2 : n >= (s.tierBlue || Infinity) ? 1 : 0;
      if (t) g.tier = t; else delete g.tier;
    });
  }
  function writeData(d) {
    applyTiers(d);
    const now = new Date();
    d.shop.asOf = isoOf(now) + ' ' + pad2(now.getHours()) + ':' + pad2(now.getMinutes());
    fs.mkdirSync(IMG_DIR, { recursive: true });
    writeAtomic(DATA_JSON, JSON.stringify(d, null, 1));
  }

  function cleanData(d) {
    if (!d || typeof d !== 'object' || !d.shop || !Array.isArray(d.girls) || !Array.isArray(d.courses) || !d.days) throw new Error('データの形が正しくありません');
    const s = d.shop, old = readData().shop;
    const shop = {
      name: str(s.name, 60), brand: str(s.brand, 30), kana: str(s.kana, 30), branch: str(s.branch, 30), en: str(s.en, 80),
      access: (s.access || []).map((a) => str(a, 60)).filter(Boolean).slice(0, 8),
      hours: str(s.hours, 30), freeHours: str(s.freeHours, 30),
      freeFrom: isTime(s.freeFrom) ? s.freeFrom : old.freeFrom, freeTo: isTime(s.freeTo) ? s.freeTo : old.freeTo,
      tel: str(s.tel, 15).replace(/\D/g, ''), pay: (s.pay || []).map((a) => str(a, 30)).filter(Boolean).slice(0, 8),
      lead: str(s.lead, 400), recruit: str(s.recruit, 80), hero: /^img\/[\w.-]+$/.test(s.hero) ? s.hero : old.hero,
      freeNote: str(s.freeNote, 200), asOf: old.asOf,
      // ルーム：会社側で決めた番号・記号（1、2、3 や A、B、C）。お客様には表示しない
      rooms: [...new Set((Array.isArray(s.rooms) ? s.rooms : []).map((r) => str(r, 10).trim()).filter(Boolean))].slice(0, 30),
      shiftOrder: s.shiftOrder === 'list' ? 'list' : 'time',   // 出勤表の並び：出勤時間順 / セラピスト一覧の順
      notice: str(s.notice, 1500),                              // 予約案内の定型文（お客様向け）
      noticeCast: str(s.noticeCast, 1500),                      // 予約案内の定型文（セラピスト向け）
      // お店で決めるバッジ（例：人気No.1・本日オススメ）。色は 金・赤・青
      badges: (Array.isArray(s.badges) ? s.badges : []).map((b) => ({ name: str(b && b.name, 12).trim(), color: ['gold', 'red', 'blue'].includes(b && b.color) ? b.color : 'gold' }))
        .filter((b, i, a) => b.name && a.findIndex((x) => x.name === b.name) === i).slice(0, 10),
      // ネット予約件数のバッジ（直近30日の確定件数がこの数以上で表示）
      tierOn: !!s.tierOn, tierGold: posInt(s.tierGold, 999), tierRed: posInt(s.tierRed, 999), tierBlue: posInt(s.tierBlue, 999)
    };
    const badgeNames = shop.badges.map((b) => b.name);
    const ids = {};
    const girls = d.girls.map((g) => {
      const id = Number(g.id);
      if (!Number.isInteger(id) || id <= 0 || ids[id]) throw new Error('セラピストのIDが正しくありません');
      ids[id] = 1;
      if (!str(g.name, 20).trim()) throw new Error('セラピストの名前が空です');
      const rec = { id, name: str(g.name, 20).trim(), age: Math.max(0, Math.min(99, Number(g.age) || 0)), new: !!g.new,
        img: /^img\/[\w.-]+$/.test(g.img) ? g.img : '' };
      if (rec.new && isDate(g.newUntil)) rec.newUntil = g.newUntil;              // NEW を出す最終日（空ならずっと）
      const mx = posInt(g.maxMin, 0); if (mx) rec.maxMin = mx;                   // 受けられるコースの上限（分）
      const iv = Math.min(120, Math.round(posInt(g.interval, 0) / 5) * 5); if (iv) rec.interval = iv;   // 予約と予約の間（5分きざみ）
      const bs = (Array.isArray(g.badges) ? g.badges : []).filter((b) => badgeNames.includes(b)); if (bs.length) rec.badges = [...new Set(bs)];
      if (Number.isInteger(Number(g.estama)) && Number(g.estama) > 0) rec.estama = Number(g.estama);   // エステ魂のセラピスト番号
      return rec;
    });
    const days = {};
    Object.keys(d.days).sort().forEach((date) => {
      if (!isDate(date) || !Array.isArray(d.days[date])) return;
      const seen = {};
      const list = d.days[date].filter((e) => ids[e.id] && !seen[e.id] && (seen[e.id] = 1) && isTime(e.from) && isTime(e.to) && toMin(e.to) > toMin(e.from))
        .map((e) => {
          const rec = { id: Number(e.id), from: e.from, to: e.to, full: !!e.full, booked: (e.booked || []).filter(isTime).sort((a, b) => toMin(a) - toMin(b)) };
          const br = cleanBreaks(e.breaks); if (br.length) rec.breaks = br;   // 休憩・中抜け
          return rec;
        })
        .sort((a, b) => toMin(a.from) - toMin(b.from));
      if (list.length) days[date] = list;
    });
    const cids = {};
    const courses = d.courses.map((c) => {
      const id = Number(c.id);
      if (!Number.isInteger(id) || id <= 0 || cids[id]) throw new Error('コースのIDが正しくありません');
      cids[id] = 1;
      const min = Number(c.min), price = Number(c.price);
      if (!str(c.name, 30).trim() || !(min > 0) || !(price >= 0)) throw new Error('コースの名前・時間・料金を確認してください');
      return { id, name: str(c.name, 30).trim(), min: Math.round(min), price: Math.round(price), desc: str(c.desc, 300) };
    });
    return { shop, girls, days, courses };
  }

  /* ---------- 予約と空き枠の連動 ---------- */
  function shiftOf(d, girlId, date) { return (d.days[date] || []).find((e) => e.id === girlId); }
  function block(d, r) {            // 確定 → その時間帯を × にする
    r.blocked = [];
    const e = r.girl_id ? shiftOf(d, r.girl_id, r.date) : null;
    if (!e) return false;
    for (let m = toMin(r.time); m < toMin(r.time) + r.min; m += 10) {
      const t = hm(m);
      if (!e.booked.includes(t)) { e.booked.push(t); r.blocked.push(t); }
    }
    e.booked.sort((a, b) => toMin(a) - toMin(b));
    return r.blocked.length > 0;
  }
  function unblock(d, r) {          // 取消・削除 → × を戻す
    const e = r.girl_id ? shiftOf(d, r.girl_id, r.date) : null;
    const had = (r.blocked || []).length > 0;
    if (e && had) e.booked = e.booked.filter((t) => !r.blocked.includes(t));
    r.blocked = [];
    return !!e && had;
  }

  /* エステ魂から出勤を取り込む（読むだけ） */
  const est = { running: false, session: null, mail: '' };
  function readEst() { try { return JSON.parse(fs.readFileSync(EST_JSON, 'utf8')); } catch (e) { return {}; } }
  function writeEst(o) {
    fs.mkdirSync(DIR, { recursive: true });
    writeAtomic(EST_JSON, JSON.stringify(o, null, 1));
    try { fs.chmodSync(EST_JSON, 0o600); } catch (e) { /* Windows では効かないことがある */ }
  }
  function estStatus() {
    const c = readEst();
    return { mail: c.mail || '', hasPassword: !!c.password, auto: c.auto !== false, every: EST_EVERY_MIN, running: est.running, last: c.last || null };
  }
  const norm = (s) => String(s).replace(/新人|[♡♥❤☆★♪\s\u3000\uFE0F]/g, '');

  async function syncEstama(reason) {
    if (est.running) throw new Error('いま取り込み中です。少しお待ちください。');
    const conf = readEst();
    if (!conf.mail || !conf.password) throw new Error('エステ魂のメールアドレスとパスワードを登録してください');
    est.running = true;
    const at = new Date().toISOString();
    let last;
    try {
      const r = await estama.fetchSchedule(conf.mail, conf.password, { session: est.mail === conf.mail ? est.session : null });
      est.session = r.session; est.mail = conf.mail;
      const d = readData(), added = [];

      // セラピストの対応づけ：エステ魂の番号 → 同じ名前 → 新しく追加
      for (const c of r.casts) {
        let g = d.girls.find((x) => x.estama === c.castId);
        if (!g) { g = d.girls.find((x) => !x.estama && norm(x.name) === norm(c.name)); if (g) g.estama = c.castId; }
        if (!g) {
          const shop = /shop_data\/0*(\d+)\//.exec(c.img);
          g = { id: Math.max(0, ...d.girls.map((x) => x.id)) + 1, name: c.name.replace(/新人/g, '').trim().slice(0, 20) || 'セラピスト',
            age: shop ? await estama.fetchAge(shop[1], c.castId) : 0, new: /新人/.test(c.name), img: '', estama: c.castId };
          d.girls.push(g); added.push(g.name);
        }
        if (!g.img && c.img) {
          try {
            const im = await estama.fetchImage(c.img.replace('/250x250/', '/357x556/'));
            const name = 'estama_' + c.castId + '_' + Date.now().toString(36) + '.' + im.ext;
            fs.writeFileSync(path.join(IMG_DIR, name), im.buf);
            g.img = 'img/' + name;
          } catch (e) { log('写真を取得できませんでした:', g.name, e.message); }
        }
      }

      // 出勤：エステ魂とつながっているセラピストは、エステ魂の内容で置き換える（手で入れた他の人の出勤はそのまま）
      const idOf = {}; d.girls.forEach((g) => { if (g.estama) idOf[g.estama] = g.id; });
      const linked = (id) => { const g = d.girls.find((x) => x.id === id); return !!(g && g.estama); };
      let shifts = 0;
      Object.keys(r.days).forEach((date) => {
        const keep = (d.days[date] || []).filter((e) => !linked(e.id));
        const prev = {}; (d.days[date] || []).forEach((e) => { prev[e.id] = e; });
        const got = r.days[date].map((x) => {
          const e = { id: idOf[x.castId], from: x.from, to: x.to, full: x.full, booked: x.booked.slice() };
          if (prev[e.id] && prev[e.id].breaks) e.breaks = prev[e.id].breaks;   // 管理画面で入れた休憩は残す
          return e;
        }).filter((e) => e.id && !keep.some((k) => k.id === e.id));
        shifts += got.length;
        const list = keep.concat(got).sort((a, b) => toMin(a.from) - toMin(b.from));
        if (list.length) d.days[date] = list; else delete d.days[date];
      });

      // このサイトで確定した予約の × を、取り込んだ出勤にもう一度反映する
      const res = readRes();
      let resChanged = false;
      res.forEach((x) => { if (x.status === 'confirmed' && r.days[x.date]) { block(d, x); resChanged = true; } });
      writeData(d);
      if (resChanged) writeRes(res);
      last = { at, ok: true, reason, days: Object.keys(r.days).length, shifts, added };
      log('エステ魂から出勤を取り込みました:', shifts + '件', added.length ? '（追加: ' + added.join('、') + '）' : '');
      return last;
    } catch (e) {
      est.session = null;
      last = { at, ok: false, reason, error: e.message || '取り込みに失敗しました' };
      log('エステ魂の取り込みに失敗しました:', last.error);
      throw e;
    } finally {
      est.running = false;
      const now = readEst(); now.last = last; writeEst(now);   // 取り込み中に設定が変わっても上書きしない
    }
  }
  function autoSync() {
    const c = readEst();
    if (c.auto !== false && c.mail && c.password && !est.running) syncEstama('自動').catch(() => {});
  }

  // お客様からの予約（だれでも送れる）
  async function reserve(req, res) {
    const p = '/api/reserve', m = 'POST';
    if (p === '/api/reserve' && m === 'POST') {
      if (tooMany(ipOf(req))) return send(res, 429, { error: '短時間に連続して送信されています。少し時間をおいてお試しください。' });
      const b = await body(req, 20000), d = readData();
      const girlId = Number(b.girl_id) || 0;
      const girl = girlId ? d.girls.find((g) => g.id === girlId) : { id: 0, name: 'フリー', age: 0 };
      const course = d.courses.find((c) => c.id === Number(b.course_id));
      const tel = str(b.tel, 15), name = str(b.name, 30).trim();
      if (!girl || !course || !isDate(b.date) || !isTime(b.time)) return send(res, 400, { error: '予約内容を確認できませんでした。もう一度お試しください。' });
      if (!/^0\d{9,10}$/.test(tel)) return send(res, 400, { error: '電話番号をハイフンなしで入力して下さい' });
      if (!name) return send(res, 400, { error: 'お名前は入力必須です' });
      const start = lateStart(girlId ? shiftOf(d, girlId, b.date) : null, toMin(b.time));
      if (girlId && bookable(girl, shiftOf(d, girlId, b.date), start, course.min)) {
        return send(res, 409, { error: '申し訳ございません。選択された時間はすでに埋まっています。別の時間をお選びください。' });
      }
      const list = readRes();
      const r = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), createdAt: new Date().toISOString(), status: 'new',
        girl_id: girlId, girl: girl.name, age: girl.age || 0, date: b.date, time: hm(start), course_id: course.id, course: course.name,
        min: course.min, price: course.price, tel, name, biko: str(b.biko, 1000), blocked: [], source: 'web' };
      list.push(r); writeRes(list);
      log('予約を受け付けました:', r.date, r.time, r.girl, r.course);
      return send(res, 200, { ok: true, id: r.id });
    }
    send(res, 404, { error: 'not found' });
  }

  // 店舗管理画面の操作（ログイン済みのときだけ呼ばれる）
  async function admin(req, res, p, m) {
    if (p === '/api/data' && m === 'GET') return send(res, 200, readData());
    if (p === '/api/data' && m === 'PUT') {
      const d = cleanData(await body(req, 2e6)); writeData(d);
      return send(res, 200, readData());
    }
    if (p === '/api/photo' && m === 'POST') {
      const b = await body(req, 8e6);
      const mt = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(b.data || '');
      if (!mt) return send(res, 400, { error: '画像は JPEG / PNG / WebP を選んでください' });
      const kind = b.kind === 'shop' ? 'shopimg' : 'girlimg_' + (Number(b.id) || 0);
      const name = kind + '_' + Date.now().toString(36) + '.' + (mt[1] === 'jpeg' ? 'jpg' : mt[1]);
      fs.writeFileSync(path.join(IMG_DIR, name), Buffer.from(mt[2], 'base64'));
      return send(res, 200, { img: 'img/' + name });
    }
    if (p === '/api/reservations' && m === 'GET') return send(res, 200, readRes());

    // 手動予約（電話で受けた予約など）：確定の状態で入れて、その時間を × にする
    if (p === '/api/reservations' && m === 'POST') {
      const b = await body(req, 20000), d = readData();
      const girlId = Number(b.girl_id) || 0;
      const girl = girlId ? d.girls.find((g) => g.id === girlId) : { id: 0, name: 'フリー', age: 0 };
      const course = d.courses.find((c) => c.id === Number(b.course_id));
      const tel = str(b.tel, 15).replace(/\D/g, ''), room = str(b.room, 10).trim();
      if (!girl || !course || !isDate(b.date) || !isTime(b.time)) return send(res, 400, { error: 'セラピスト・日付・時間・コースを選んでください' });
      if (tel && !/^0\d{9,10}$/.test(tel)) return send(res, 400, { error: '電話番号をハイフンなしで入力してください' });
      if (room && !(d.shop.rooms || []).includes(room)) return send(res, 400, { error: 'そのルームは登録されていません' });
      const start = lateStart(girlId ? shiftOf(d, girlId, b.date) : null, toMin(b.time));
      if (girlId && !b.force) {
        const why = bookable(girl, shiftOf(d, girlId, b.date), start, course.min);
        if (why) return send(res, 409, { error: why, canForce: true });
      }
      const list = readRes();
      const r = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), createdAt: new Date().toISOString(), status: 'confirmed',
        girl_id: girlId, girl: girl.name, age: girl.age || 0, date: b.date, time: hm(start), course_id: course.id, course: course.name,
        min: course.min, price: course.price, tel, name: str(b.name, 30).trim() || '電話予約', biko: str(b.biko, 1000), blocked: [], source: 'manual', room };
      const changed = block(d, r);
      list.push(r); writeRes(list);
      if (changed) writeData(d);
      return send(res, 200, { ok: true, reservations: list });
    }

    // エステ魂の連携設定（パスワードは画面に返さない）
    if (p === '/api/estama' && m === 'GET') return send(res, 200, estStatus());
    if (p === '/api/estama' && m === 'PUT') {
      const b = await body(req, 5000), c = readEst();
      const mail = str(b.mail, 200).trim();
      if (!mail) return send(res, 400, { error: 'メールアドレスを入力してください' });
      if (mail !== c.mail) { est.session = null; c.last = null; }
      c.mail = mail;
      if (typeof b.password === 'string' && b.password) { c.password = str(b.password, 200); est.session = null; }
      if (!c.password) return send(res, 400, { error: 'パスワードを入力してください' });
      c.auto = b.auto !== false;
      writeEst(c);
      return send(res, 200, estStatus());
    }
    if (p === '/api/estama' && m === 'DELETE') {
      try { fs.unlinkSync(EST_JSON); } catch (e) { /* もともと無い */ }
      est.session = null;
      return send(res, 200, estStatus());
    }
    if (p === '/api/estama/sync' && m === 'POST') {
      try { await syncEstama('手動'); } catch (e) { return send(res, 400, Object.assign(estStatus(), { error: e.message })); }
      return send(res, 200, Object.assign(estStatus(), { data: readData() }));
    }

    const one = /^\/api\/reservations\/([a-z0-9]+)$/.exec(p);
    if (one && (m === 'PATCH' || m === 'DELETE')) {
      const list = readRes(), i = list.findIndex((r) => r.id === one[1]);
      if (i < 0) return send(res, 404, { error: '予約が見つかりません' });
      const r = list[i], d = readData();
      let changed = false, note = '';
      if (m === 'DELETE') { changed = unblock(d, r); list.splice(i, 1); }
      else {
        const b = await body(req, 2000);
        if (b.room !== undefined) {                      // ルームの割り当て
          const room = str(b.room, 10).trim();
          if (room && !(d.shop.rooms || []).includes(room)) return send(res, 400, { error: 'そのルームは登録されていません' });
          r.room = room;
          if (room) {
            const span = (x) => { let a = toMin(x.time); if (a < 6 * 60) a += 24 * 60; return [a, a + x.min]; };   // 深夜0〜6時は前日の続き
            const [a1, a2] = span(r);
            const hit = list.find((x) => x !== r && x.status !== 'cancelled' && x.room === room && x.date === r.date && (() => { const [b1, b2] = span(x); return a1 < b2 && b1 < a2; })());
            if (hit) note = 'ルーム ' + room + ' は ' + hit.time + '〜 の ' + hit.name + ' 様の予約と時間が重なっています。';
          }
        }
        if (b.status !== undefined) {
          if (!['new', 'confirmed', 'cancelled'].includes(b.status)) return send(res, 400, { error: '状態が正しくありません' });
          if (r.status === 'confirmed' && b.status !== 'confirmed') changed = unblock(d, r);
          if (r.status !== 'confirmed' && b.status === 'confirmed') {
            changed = block(d, r);
            if (r.girl_id && !shiftOf(d, r.girl_id, r.date)) note = 'この日の出勤が登録されていないため、空き枠は変更していません。';
          }
          r.status = b.status;
          changed = true;   // バッジ（ネット予約件数）を数え直す
        }
      }
      writeRes(list);   // 件数を数える前に予約の状態を保存
      if (changed) writeData(d);
      writeRes(list);
      return send(res, 200, { ok: true, note, reservations: list });
    }
    send(res, 404, { error: 'not found' });
  }

  return { DIR, IMG_DIR, DATA_JSON, readData, writeData, readRes, writeRes, reserve, admin, autoSync };
}

/* ---------- 自動バックアップ ---------- */
// 1日1回、data/ の中身（店舗・契約・入金・予約・メッセージ・掲載内容）を data/backup/ に1ファイルで控える。
// 写真は毎日の控えには入れない（容量が大きいため）。マスター管理画面の「ダウンロード」は写真も入った完全な控え。
// 形式：gzip した行ごとの JSON。1行目が見出し、2行目から { p: 場所, d: 中身(base64) }。戻すときは restore.js。
const BACKUP_DIR = path.join(DATA_DIR, 'backup');
const BACKUP_KEEP = Math.max(1, Number(process.env.BACKUP_KEEP) || 30);   // 残す日数
const isImg = (f) => /\.(jpe?g|png|webp)$/i.test(f);
function dataFiles(withImg) {
  const out = [];
  const walk = (dir, rel) => {
    let list; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    list.forEach((e) => {
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.name.startsWith('.') || e.name.endsWith('.tmp')) return;
      if (e.isDirectory()) { if (!rel && (e.name === 'backup' || e.name === 'deleted')) return; walk(path.join(dir, e.name), r); }
      else if (e.isFile() && (withImg || !isImg(e.name))) out.push(r);
    });
  };
  walk(DATA_DIR, '');
  return out.sort();
}
// 控えを out（書き込み先）へ流す。大きな写真があってもメモリにためない
async function writeBackup(out, withImg) {
  const gz = zlib.createGzip({ level: 6 });
  const done = new Promise((ok, ng) => { out.on('finish', ok); out.on('close', ok); out.on('error', ng); gz.on('error', ng); });
  gz.pipe(out);
  const put = (o) => new Promise((ok) => { if (gz.write(JSON.stringify(o) + '\n')) ok(); else gz.once('drain', ok); });
  const files = dataFiles(withImg);
  await put({ v: 1, app: 'yoyakuou-menes', at: new Date().toISOString(), photos: !!withImg, files: files.length });
  for (const f of files) {
    let buf; try { buf = fs.readFileSync(path.join(DATA_DIR, f)); } catch (e) { continue; }   // 途中で消えたファイルは飛ばす
    await put({ p: f, d: buf.toString('base64') });
  }
  gz.end();
  await done;
  return files.length;
}
function listBackups() {
  let names; try { names = fs.readdirSync(BACKUP_DIR); } catch (e) { return []; }
  return names.filter((n) => /^backup-\d{4}-\d{2}-\d{2}\.jsonl\.gz$/.test(n)).sort().reverse().map((n) => {
    const st = fs.statSync(path.join(BACKUP_DIR, n));
    return { name: n, date: n.slice(7, 17), size: st.size, at: st.mtime.toISOString() };
  });
}
let backupBusy = false;
async function runBackup() {                           // 今日の分を作る（同じ日にもう一度作ると上書き）
  if (backupBusy) throw new Error('いまバックアップ中です。少しお待ちください。');
  backupBusy = true;
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    try { fs.chmodSync(BACKUP_DIR, 0o700); } catch (e) { /* Windows では効かないことがある */ }
    const file = path.join(BACKUP_DIR, 'backup-' + today() + '.jsonl.gz'), tmp = file + '.tmp';
    const n = await writeBackup(fs.createWriteStream(tmp, { mode: 0o600 }), false);
    fs.renameSync(tmp, file);
    listBackups().slice(BACKUP_KEEP).forEach((b) => { try { fs.unlinkSync(path.join(BACKUP_DIR, b.name)); } catch (e) { /* 消せなくても続ける */ } });
    console.log('バックアップを作りました:', path.basename(file), n + 'ファイル');
    return listBackups();
  } finally { backupBusy = false; }
}
function autoBackup() {                                // 今日の分がまだ無ければ作る
  if (process.env.BACKUP === '0' || !fs.existsSync(MASTER_JSON)) return;
  if (listBackups().some((b) => b.date === today())) return;
  runBackup().catch((e) => console.log('バックアップに失敗しました:', e.message));
}

/* ---------- マスター管理（店舗の発行・入金確認・停止/再開） ---------- */
const MASTER_ENV = process.env.MASTER_PASSWORD || '';   // 設定すると、これがマスターのパスワードになる（画面からの初期設定は不要）
function masterHasPass(m) { return !!MASTER_ENV || !!m.pass; }
function masterCheck(m, pw) { return MASTER_ENV ? String(pw) === MASTER_ENV : checkPass(pw, m.pass); }
/* ---------- メッセージ（店舗 ⇔ 販売元のお問い合わせ） ---------- */
const msgFile = (slug) => path.join(SHOPS_DIR, slug, 'messages.json');
function readMsgs(slug) { try { const l = JSON.parse(fs.readFileSync(msgFile(slug), 'utf8')); return Array.isArray(l) ? l : []; } catch (e) { return []; } }
function writeMsgs(slug, list) { fs.mkdirSync(path.join(SHOPS_DIR, slug), { recursive: true }); writeAtomic(msgFile(slug), JSON.stringify(list.slice(-1000), null, 1)); }
function addMsg(slug, from, text) {                   // from: 'shop'（店舗から）／'master'（販売元から）
  const t = String(text == null ? '' : text).replace(/\r\n?/g, '\n').trim();
  if (!t) throw new Error('メッセージを入力してください');
  if (t.length > 2000) throw new Error('メッセージは2000文字以内で入力してください');
  const list = readMsgs(slug);
  list.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), at: new Date().toISOString(), from, text: t, read: false });
  writeMsgs(slug, list);
  return list;
}
function markRead(slug, from) {                       // from が送ったものを、相手が読んだことにする
  const list = readMsgs(slug);
  if (!list.some((x) => x.from === from && !x.read)) return list;
  list.forEach((x) => { if (x.from === from) x.read = true; });
  writeMsgs(slug, list);
  return list;
}
const unreadFrom = (list, from) => list.filter((x) => x.from === from && !x.read).length;

function shopView(shop, settings) {
  const msgs = readMsgs(shop.slug), lastMsg = msgs[msgs.length - 1];
  const v = Object.assign({}, shop, { hasPassword: !!shop.pass, license: licenseOf(shop, settings),
    msg: { count: msgs.length, unread: unreadFrom(msgs, 'shop'), last: lastMsg ? { at: lastMsg.at, from: lastMsg.from, text: lastMsg.text.slice(0, 80) } : null } });
  delete v.pass;
  return v;
}
function masterState(m) {
  return { shops: m.shops.map((x) => shopView(x, m.settings)), settings: m.settings, today: today(), envPassword: !!MASTER_ENV };
}
function shopFields(b, shop, m) {                      // 発行・編集で共通の項目
  if (b.name !== undefined) { const n = str(b.name, 60).trim(); if (!n) throw new Error('店舗名を入力してください'); shop.name = n; }
  if (b.loginId !== undefined) {
    const id = str(b.loginId, 40).trim();
    if (!/^[A-Za-z0-9._@-]{3,40}$/.test(id)) throw new Error('ログインIDは半角英数字 3〜40文字で入力してください');
    if (m.shops.some((x) => x !== shop && x.loginId === id)) throw new Error('そのログインIDは別の店舗で使われています');
    shop.loginId = id;
  }
  if (b.fee !== undefined) { const f = Math.round(Number(b.fee)); if (!(f >= 0)) throw new Error('月額を数字で入力してください'); shop.fee = f; }
  if (b.expiresAt !== undefined) {                     // 空（''）は「期限なし」
    if (b.expiresAt !== '' && !isDate(b.expiresAt)) throw new Error('有効期限を選ぶか、「有効期限なし」にしてください');
    shop.expiresAt = b.expiresAt;
  }
  ['contact', 'tel', 'mail'].forEach((k) => { if (b[k] !== undefined) shop[k] = str(b[k], 80).trim(); });
  if (b.memo !== undefined) shop.memo = str(b.memo, 1000);
  if (b.suspended !== undefined) {
    shop.suspended = !!b.suspended;
    shop.suspendedAt = shop.suspended ? new Date().toISOString() : '';
  }
}

async function masterApi(req, res, p, m) {
  const ip = ipOf(req);
  const mst = readMaster();
  const authed = !!sessionOf(req, 'ms', 'master');

  if (p === '/api/state' && m === 'GET') return send(res, 200, { setup: !masterHasPass(mst), authed, canSetup: isLocal(req) });

  // 最初の1回だけ：マスターのパスワードを決める（サーバーを動かしているパソコンからのみ）
  if (p === '/api/setup' && m === 'POST') {
    if (masterHasPass(mst)) return send(res, 400, { error: 'すでに設定済みです' });
    if (!isLocal(req)) return send(res, 403, { error: '最初の設定は、サーバーを動かしているパソコンで行ってください（公開サーバーでは MASTER_PASSWORD で決めます）' });
    const b = await body(req, 2000);
    if (String(b.password || '').length < 8) return send(res, 400, { error: 'パスワードは8文字以上にしてください' });
    mst.pass = hashPass(b.password); writeMaster(mst);
    return send(res, 200, { ok: true }, null, { 'Set-Cookie': cookie(req, 'ms', newSession('master'), '/master') });
  }
  if (p === '/api/login' && m === 'POST') {
    if (loginBlocked(ip)) return send(res, 429, { error: 'ログインの失敗が続いています。10分ほど待ってからお試しください。' });
    const b = await body(req, 2000);
    if (!masterHasPass(mst) || !masterCheck(mst, b.password || '')) { loginFailed(ip); return send(res, 401, { error: 'パスワードが違います' }); }
    return send(res, 200, { ok: true }, null, { 'Set-Cookie': cookie(req, 'ms', newSession('master'), '/master') });
  }
  if (p === '/api/logout' && m === 'POST') {
    sessions.delete(cookies(req).ms);
    return send(res, 200, { ok: true }, null, { 'Set-Cookie': cookie(req, 'ms', '', '/master', true) });
  }
  if (!authed) return send(res, 401, { error: 'ログインしてください' });

  if (p === '/api/shops' && m === 'GET') return send(res, 200, masterState(mst));

  // 店舗の発行：予約サイトと店舗管理画面（ログインID・初期パスワード）を作る
  if (p === '/api/shops' && m === 'POST') {
    const b = await body(req, 5000);
    const slug = str(b.slug, 30).trim().toLowerCase();
    if (!isSlug(slug)) return send(res, 400, { error: 'URL名は半角の英小文字・数字・ハイフンで 3〜30文字にしてください（例：danmitsu-kagoshima）' });
    if (mst.shops.some((x) => x.slug === slug) || fs.existsSync(path.join(SHOPS_DIR, slug))) return send(res, 400, { error: 'そのURL名はすでに使われています' });
    const shop = { slug, name: '', loginId: slug, pass: null, createdAt: new Date().toISOString(), fee: mst.settings.fee, expiresAt: addMonths(today(), 1),
      suspended: false, suspendedAt: '', contact: '', tel: '', mail: '', memo: '', payments: [] };
    shopFields(Object.assign({ loginId: slug }, b, { suspended: false }), shop, mst);
    if (!shop.name) return send(res, 400, { error: '店舗名を入力してください' });
    const pw = newPassword();
    shop.pass = hashPass(pw);
    fs.mkdirSync(path.join(SHOPS_DIR, slug, 'img'), { recursive: true });
    writeAtomic(path.join(SHOPS_DIR, slug, 'data.json'), JSON.stringify(emptyData(shop.name), null, 1));
    mst.shops.push(shop); writeMaster(mst);
    console.log('店舗を発行しました:', slug, shop.name);
    return send(res, 200, Object.assign(masterState(mst), { issued: { slug, loginId: shop.loginId, password: pw } }));
  }
  // バックアップ：一覧・今すぐ作る・ダウンロード（写真も入った完全な控え）
  if (p === '/api/backups' && m === 'GET') return send(res, 200, { backups: listBackups(), keep: BACKUP_KEEP });
  if (p === '/api/backups' && m === 'POST') return send(res, 200, { backups: await runBackup(), keep: BACKUP_KEEP });
  if (p === '/api/backups/download' && m === 'GET') {
    const now = new Date(), name = 'yoyakuou-backup-' + today() + '-' + pad2(now.getHours()) + pad2(now.getMinutes()) + '.jsonl.gz';
    res.writeHead(200, { 'Content-Type': 'application/gzip', 'Content-Disposition': 'attachment; filename="' + name + '"', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    await writeBackup(res, true).catch(() => res.destroy());
    return;
  }
  if (p === '/api/settings' && m === 'PUT') {
    const b = await body(req, 5000), st = mst.settings;
    const fee = Math.round(Number(b.fee)), nd = Math.round(Number(b.noticeDays));
    if (!(fee >= 0)) return send(res, 400, { error: '月額を数字で入力してください' });
    if (!(nd >= 1 && nd <= 30)) return send(res, 400, { error: 'お知らせを出す日数は 1〜30 で入力してください' });
    st.fee = fee; st.noticeDays = nd; st.seller = str(b.seller, 80).trim(); st.bank = str(b.bank, 600);
    writeMaster(mst);
    return send(res, 200, masterState(mst));
  }
  if (p === '/api/password' && m === 'POST') {
    if (MASTER_ENV) return send(res, 400, { error: 'パスワードはサーバーの設定（MASTER_PASSWORD）で決められています' });
    const b = await body(req, 2000);
    if (!masterCheck(mst, b.current || '')) return send(res, 400, { error: '今のパスワードが違います' });
    if (String(b.password || '').length < 8) return send(res, 400, { error: '新しいパスワードは8文字以上にしてください' });
    mst.pass = hashPass(b.password); writeMaster(mst);
    return send(res, 200, { ok: true });
  }

  const one = /^\/api\/shops\/([a-z0-9-]+)(\/password|\/messages|\/payments(?:\/([a-z0-9]+))?)?$/.exec(p);
  const shop = one && mst.shops.find((x) => x.slug === one[1]);
  if (!shop) return send(res, 404, { error: '店舗が見つかりません' });
  const sub = one[2] || '';

  if (!sub && m === 'PATCH') {                         // 編集・停止・再開
    shopFields(await body(req, 5000), shop, mst);
    writeMaster(mst);
    return send(res, 200, masterState(mst));
  }
  if (!sub && m === 'DELETE') {                        // 削除：データは data/deleted/ に退避する（完全には消さない）
    const from = path.join(SHOPS_DIR, shop.slug), to = path.join(DATA_DIR, 'deleted', shop.slug + '-' + Date.now().toString(36));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (fs.existsSync(from)) fs.renameSync(from, to);
    fs.writeFileSync(path.join(fs.existsSync(to) ? to : path.dirname(to), 'contract-' + shop.slug + '.json'), JSON.stringify(shopView(shop, mst.settings), null, 1));
    mst.shops = mst.shops.filter((x) => x !== shop); writeMaster(mst);
    cores.delete(shop.slug); dropSessions('shop', shop.slug);
    return send(res, 200, masterState(mst));
  }
  if (sub === '/messages' && m === 'GET') {            // 開いたら、店舗からのメッセージを既読にする
    return send(res, 200, Object.assign(masterState(mst), { messages: markRead(shop.slug, 'shop') }));
  }
  if (sub === '/messages' && m === 'POST') {           // 販売元から店舗へ返信
    const list = addMsg(shop.slug, 'master', (await body(req, 20000)).text);
    return send(res, 200, Object.assign(masterState(mst), { messages: list }));
  }
  if (sub === '/password' && m === 'POST') {           // パスワードの再発行（古いパスワードとログイン中の画面は使えなくなる）
    const pw = newPassword();
    shop.pass = hashPass(pw); writeMaster(mst); dropSessions('shop', shop.slug);
    return send(res, 200, Object.assign(masterState(mst), { issued: { slug: shop.slug, loginId: shop.loginId, password: pw } }));
  }
  if (sub === '/payments' && m === 'POST') {           // 入金の記録：有効期限を延ばす
    const b = await body(req, 5000);
    const amount = Math.round(Number(b.amount)), months = Math.round(Number(b.months));
    if (!isDate(b.date)) return send(res, 400, { error: '入金日を選んでください' });
    if (!(amount >= 0)) return send(res, 400, { error: '金額を数字で入力してください' });
    if (!(months >= 0 && months <= 36)) return send(res, 400, { error: '延長する月数は 0〜36 で入力してください' });
    const base = shop.expiresAt >= today() ? shop.expiresAt : today();   // 期限切れのあとの入金は、今日から数える
    const next = !shop.expiresAt ? '' : isDate(b.newExpiry) ? b.newExpiry : addMonths(base, months);   // 期限なしの店舗は、入金しても期限なしのまま
    const pay = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), at: new Date().toISOString(), date: b.date, amount, months,
      method: ['振込', '現金', 'その他'].includes(b.method) ? b.method : '振込', memo: str(b.memo, 300), prevExpiry: shop.expiresAt, newExpiry: next };
    shop.payments.push(pay); shop.expiresAt = next;
    if (b.resume && shop.suspended) { shop.suspended = false; shop.suspendedAt = ''; }
    writeMaster(mst);
    return send(res, 200, masterState(mst));
  }
  if (one[3] && m === 'DELETE') {                      // 入金の取り消し：最後の入金なら有効期限も元に戻す
    const i = shop.payments.findIndex((x) => x.id === one[3]);
    if (i < 0) return send(res, 404, { error: '入金の記録が見つかりません' });
    const pay = shop.payments[i], isLast = i === shop.payments.length - 1;
    let note = '';
    if (isLast && shop.expiresAt === pay.newExpiry) shop.expiresAt = pay.prevExpiry;
    else note = '有効期限は変更していません。必要なら店舗の編集で直してください。';
    shop.payments.splice(i, 1); writeMaster(mst);
    return send(res, 200, Object.assign(masterState(mst), { note }));
  }
  send(res, 404, { error: 'not found' });
}

/* ---------- 店舗ごとの入口（/s/<URL名>/…） ---------- */
async function shopApi(req, res, shop, mst, p, m) {
  const ip = ipOf(req), slug = shop.slug, base = '/s/' + slug + '/';
  const lic = licenseOf(shop, mst.settings), core = coreOf(slug);

  if (p === '/api/ping') return lic.open ? send(res, 200, { ok: true }) : send(res, 503, { ok: false });
  if (p === '/api/reserve' && m === 'POST') {
    if (!lic.open) return send(res, 503, { error: 'ただいまご予約を受け付けておりません。店舗へ直接ご連絡ください。' });
    return core.reserve(req, res);
  }
  const authed = !!sessionOf(req, 'ss', 'shop', slug);
  if (p === '/api/session' && m === 'GET') return send(res, 200, { authed, shop: shop.name });
  if (p === '/api/login' && m === 'POST') {
    if (loginBlocked(ip)) return send(res, 429, { error: 'ログインの失敗が続いています。10分ほど待ってからお試しください。' });
    const b = await body(req, 2000);
    if (str(b.loginId, 40).trim() !== shop.loginId || !checkPass(b.password || '', shop.pass)) { loginFailed(ip); return send(res, 401, { error: 'ログインIDまたはパスワードが違います' }); }
    return send(res, 200, { ok: true }, null, { 'Set-Cookie': cookie(req, 'ss', newSession('shop', slug), base) });
  }
  if (p === '/api/logout' && m === 'POST') {
    sessions.delete(cookies(req).ss);
    return send(res, 200, { ok: true }, null, { 'Set-Cookie': cookie(req, 'ss', '', base, true) });
  }
  if (!authed) return send(res, 401, { error: 'ログインしてください' });

  // 契約の状態（期限のお知らせ・停止中の案内に使う）
  if (p === '/api/license' && m === 'GET') {
    return send(res, 200, Object.assign({ noticeDays: mst.settings.noticeDays, fee: shop.fee, seller: mst.settings.seller, bank: mst.settings.bank, loginId: shop.loginId }, lic));
  }
  if (p === '/api/password' && m === 'POST') {         // 店舗が自分でパスワードを変える
    const b = await body(req, 2000);
    if (!checkPass(b.current || '', shop.pass)) return send(res, 400, { error: '今のパスワードが違います' });
    if (String(b.password || '').length < 8) return send(res, 400, { error: '新しいパスワードは8文字以上にしてください' });
    shop.pass = hashPass(b.password); writeMaster(mst);
    return send(res, 200, { ok: true });
  }
  // 販売元へのお問い合わせ（契約が切れていても使える）
  if (p === '/api/messages' && m === 'GET') { const l = readMsgs(slug); return send(res, 200, { messages: l, unread: unreadFrom(l, 'master') }); }
  if (p === '/api/messages' && m === 'POST') {
    if (tooMany('msg:' + slug)) return send(res, 429, { error: '短時間に連続して送信されています。少し時間をおいてお試しください。' });
    return send(res, 200, { messages: addMsg(slug, 'shop', (await body(req, 20000)).text), unread: 0 });
  }
  if (p === '/api/messages/read' && m === 'POST') return send(res, 200, { messages: markRead(slug, 'master'), unread: 0 });
  return core.admin(req, res, p, m);
}

function shopFile(req, res, shop, mst, rest) {
  const lic = licenseOf(shop, mst.settings), core = coreOf(shop.slug);
  const parts = rest.split('/');
  if (rest === '') rest = 'index.html';
  if (rest === 'admin/') rest = 'admin/index.html';
  if (rest === 'admin') { res.writeHead(302, { Location: '/s/' + shop.slug + '/admin/' }); return res.end(); }

  // 店舗管理画面（契約が切れていても開ける：お知らせを見てもらうため）
  if (parts[0] === 'admin') {
    if (rest === 'admin/index.html') return send(res, 200, htmlFor(path.join('admin', 'index.html'), core.readData().shop), MIME['.html']);
    if (parts.length === 2 && safeName(parts[1])) return sendFile(res, path.join(ROOT, 'admin', parts[1]));
    return send(res, 404, 'Not found', 'text/plain');
  }
  // 写真は停止中でも管理画面で使うので、いつでも返す（店舗の写真 → 共通の写真の順に探す）
  if (parts[0] === 'img' && parts.length === 2 && safeName(parts[1])) {
    const own = path.join(core.IMG_DIR, parts[1]);
    return sendFile(res, fs.existsSync(own) ? own : path.join(ROOT_IMG, parts[1]));
  }
  // 掲載データ（管理画面のデモ表示用の読み込みにも使われる）
  if (rest === 'js/data.js') {
    if (!lic.open && !sessionOf(req, 'ss', 'shop', shop.slug)) return send(res, 404, 'Not found', 'text/plain');
    return send(res, 200, 'window.DATA = ' + JSON.stringify(core.readData()) + ";\nwindow.RESERVE_ENDPOINT = '';\n", MIME['.js']);
  }
  // 予約サイト：期限切れ・停止中は表示しない
  if (!lic.open) return send(res, rest === 'index.html' ? 503 : 404, rest === 'index.html' ? closedPage() : 'Not found', rest === 'index.html' ? MIME['.html'] : 'text/plain');
  if (rest === 'index.html') return send(res, 200, htmlFor('index.html', core.readData().shop), MIME['.html']);
  if ((parts[0] === 'css' || parts[0] === 'js') && parts.length === 2 && safeName(parts[1])) return sendFile(res, path.join(ROOT, parts[0], parts[1]));
  send(res, 404, 'Not found', 'text/plain');
}

/* ---------- これまでの1店舗用データを、最初の店舗として引き継ぐ ---------- */
function migrate() {
  if (fs.existsSync(MASTER_JSON)) return;
  const mst = readMaster();
  const legacy = path.join(ROOT, 'js', 'data.js');
  const hadShop = fs.existsSync(path.join(DATA_DIR, 'reservations.json')) || fs.existsSync(path.join(DATA_DIR, 'estama.json'));
  if (hadShop && fs.existsSync(legacy)) {
    try {
      const box = { window: {} };
      vm.runInNewContext(fs.readFileSync(legacy, 'utf8'), box, { timeout: 1000 });
      const d = box.window.DATA;
      let slug = String(d.shop.en || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
      if (!isSlug(slug)) slug = 'shop1';
      const dir = path.join(SHOPS_DIR, slug);
      fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
      writeAtomic(path.join(dir, 'data.json'), JSON.stringify(d, null, 1));
      ['reservations.json', 'estama.json'].forEach((f) => { const src = path.join(DATA_DIR, f); if (fs.existsSync(src)) fs.copyFileSync(src, path.join(dir, f)); });
      mst.shops.push({ slug, name: d.shop.name || slug, loginId: slug, pass: null, createdAt: new Date().toISOString(), fee: 0, expiresAt: addMonths(today(), 1),
        suspended: false, suspendedAt: '', contact: '', tel: d.shop.tel || '', mail: '', memo: 'これまでの1店舗用データから引き継ぎ', payments: [] });
      console.log('これまでのデータを店舗「' + slug + '」として引き継ぎました（パスワードはマスター管理画面で発行してください）');
    } catch (e) { console.log('これまでのデータを引き継げませんでした:', e.message); }
  }
  writeMaster(mst);
}

/* ---------- サーバー ---------- */
function route(req, res) {
  const url = new URL(req.url, 'http://localhost');
  let p;
  try { p = decodeURIComponent(url.pathname); } catch (e) { return send(res, 400, 'Bad request', 'text/plain'); }
  const m = req.method, get = m === 'GET' || m === 'HEAD';
  const fail = (e) => { if (!res.headersSent) send(res, 400, { error: e.message || 'エラーが発生しました' }); };

  // マスター管理画面
  if (p === '/master') { res.writeHead(302, { Location: '/master/' }); return res.end(); }
  if (p.startsWith('/master/')) {
    const rest = p.slice(8);
    if (rest.startsWith('api/')) return masterApi(req, res, '/' + rest, m).catch(fail);
    if (!get) return send(res, 405, 'Method not allowed', 'text/plain');
    const f = rest === '' ? 'index.html' : rest;
    return safeName(f) ? sendFile(res, path.join(ROOT, 'master', f)) : send(res, 404, 'Not found', 'text/plain');
  }
  // 店舗向けの設定手順書（/manual/ で画面、/manual/manual.pdf で PDF）
  if (p === '/manual') { res.writeHead(302, { Location: '/manual/' }); return res.end(); }
  if (p.startsWith('/manual/')) {
    if (!get) return send(res, 405, 'Method not allowed', 'text/plain');
    const rest = p.slice(8), dir = path.join(ROOT, 'manual');
    if (rest === '' || rest === 'index.html') return sendFile(res, path.join(dir, '店舗向け設定手順書.html'));
    if (rest === 'manual.pdf') return sendFile(res, path.join(dir, '店舗向け設定手順書.pdf'));
    const im = /^img\/([\w.-]+)$/.exec(rest);
    return im && safeName(im[1]) ? sendFile(res, path.join(dir, 'img', im[1])) : send(res, 404, 'Not found', 'text/plain');
  }
  // 店舗（予約サイト・店舗管理画面）
  const sm = /^\/s\/([a-z0-9-]+)(\/.*)?$/.exec(p);
  if (sm) {
    const mst = readMaster(), shop = mst.shops.find((x) => x.slug === sm[1]);
    if (!shop) return send(res, 404, 'Not found', 'text/plain');
    if (sm[2] === undefined) { res.writeHead(302, { Location: '/s/' + shop.slug + '/' }); return res.end(); }
    const rest = sm[2].slice(1);
    if (rest.startsWith('api/')) return shopApi(req, res, shop, mst, '/' + rest, m).catch(fail);
    if (!get) return send(res, 405, 'Method not allowed', 'text/plain');
    try { return shopFile(req, res, shop, mst, rest); } catch (e) { return send(res, 500, 'Error', 'text/plain'); }
  }
  if (p === '/api/ping') return send(res, 200, { ok: true });   // 起動用のファイル（start.command など）が、動いているかの確認に使う
  // これまでの入口（/admin/）はマスター管理画面へ
  if (p === '/admin' || p === '/admin/' || (p === '/' && isLocal(req))) { res.writeHead(302, { Location: '/master/' }); return res.end(); }
  send(res, 404, '<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>ページが見つかりません</title><p style="font-family:sans-serif;padding:40px;text-align:center;color:#5d564b">ページが見つかりません。</p>', MIME['.html']);
}

migrate();
http.createServer(route).listen(PORT, HOST, () => {
  console.log('マスター管理画面   http://localhost:' + PORT + '/master/');
  readMaster().shops.forEach((x) => console.log('店舗「' + x.name + '」   http://localhost:' + PORT + '/s/' + x.slug + '/   （管理画面は末尾に admin/）'));
  const auto = () => { const mst = readMaster(); mst.shops.forEach((x) => { if (licenseOf(x, mst.settings).open) coreOf(x.slug).autoSync(); }); };
  setTimeout(autoBackup, 20000);                            // バックアップ：起動して少ししたら確認
  setInterval(autoBackup, 30 * 60 * 1000);                  // その後は30分ごとに「今日の分があるか」を見る（日付が変わったら作る）
  setTimeout(auto, 5000);                                   // 起動して少ししたら1回
  setInterval(auto, EST_EVERY_MIN * 60 * 1000);             // その後は10分ごと（契約が有効な店舗だけ）
});
