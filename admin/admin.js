(function () {
  'use strict';

  var WD = ['日', '月', '火', '水', '木', '金', '土'];
  var ST = { new: '新規', confirmed: '確定', cancelled: 'キャンセル' };
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  var yen = function (n) { return Number(n).toLocaleString('ja-JP'); };
  var toMin = function (hm) { var p = hm.split(':'); return +p[0] * 60 + +p[1]; };
  var hm = function (m) { return Math.floor(m / 60) % 24 + ':' + pad(m % 60); };
  var hm2 = function (s) { var p = s.split(':'); return pad(+p[0] % 24) + ':' + p[1]; };      // input[type=time] 用（26:00 は 02:00 で出す）
  var raw = function (m) { return Math.floor(m / 60) + ':' + pad(m % 60); };            // 保存用：深夜は 25:00 のように書く
  var raw2 = function (m) { return pad(Math.floor(m / 60)) + ':' + pad(m % 60); };
  var late = function (m) { return (m >= 1440 ? '翌' : '') + hm(m); };                  // 表示用：翌1:00
  var lateS = function (s) { return late(toMin(s)); };
  // 出勤の開始・終了（入力欄の値）→ 分。終了が開始より前なら翌日（深夜）として扱う。だめなら理由の文字
  var span = function (from, to) {
    var a = toMin(from) % 1440, b = toMin(to) % 1440;
    if (a === b) return '開始と終了が同じ時間です';
    if (b < a) { b += 1440; if (b > 36 * 60) return '終了は 翌12:00 までで入れてください'; }
    return [a, b];
  };
  var iso = function (d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  var parse = function (s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); };
  var jp = function (s) { var d = parse(s); return (d.getMonth() + 1) + '月' + d.getDate() + '日（' + WD[d.getDay()] + '）'; };

  // 予約案内の定型文（店舗情報で変えられる）。{ } の部分は予約の内容に置き換わる
  var DEFAULT_NOTICE = '{お名前} 様\n\nご予約ありがとうございます。{店名}です。\n下記の内容でご予約を承りました。\n\n日時：{日付} {時間}〜{終了}\nセラピスト：{セラピスト}\nコース：{コース}（{料金}円）\n\nご来店の際はお電話（{電話}）にてご連絡ください。\nご来店をお待ちしております。';
  var DEFAULT_NOTICE_CAST = '【ご予約】{日付} {時間}〜{終了}\nコース：{コース}（{料金}円）\nお客様：{お名前} 様\nルーム：{ルーム}\n備考：{備考}\n\nよろしくお願いします。';
  var NOTICE_KEYS = ['お名前', '店名', '日付', '時間', '終了', 'セラピスト', 'コース', '料金', 'ルーム', '電話', 'お客様電話', '備考'];
  var COLORS = { gold: '金', red: '赤', blue: '青' };
  var addDays = function (n) { var t = new Date(); t.setDate(t.getDate() + n); return iso(t); };

  var today = iso(new Date());
  var DATA = null, RES = [], EST = null;
  var ui = { tab: 'res', filter: 'new', date: today };

  /* ---------- 通信 ---------- */
  // GitHub Pages などサーバーのない場所では、ブラウザの中だけで動くデモ表示にする
  var DEMO = false, demoData = null, DEMO_KEY = 'danmitsu.demoRes';
  var clone = function (o) { return JSON.parse(JSON.stringify(o)); };
  function demoRes(list) {
    if (list) { try { localStorage.setItem(DEMO_KEY, JSON.stringify(list)); } catch (e) {} return list; }
    try { return JSON.parse(localStorage.getItem(DEMO_KEY) || '[]'); } catch (e) { return []; }
  }
  // デモ用の見本予約（名前・電話番号は架空）
  function sampleRes() {
    var now = new Date(), today = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
    var who = [['山田', '09000000001', ''], ['佐藤', '09000000002', '初めてです'], ['鈴木', '09000000003', ''], ['田中', '09000000004', '少し遅れるかもしれません']];
    var st = ['new', 'new', 'confirmed', 'cancelled'], out = [], c = demoData.courses;
    Object.keys(demoData.days).sort().filter(function (d) { return d >= today; }).forEach(function (d) {
      demoData.days[d].forEach(function (e) {
        if (out.length >= who.length) return;
        var g = demoData.girls.filter(function (x) { return x.id === e.id; })[0], co = c[out.length % c.length];
        var t = toMin(e.from) + 60;
        if (!g || t + co.min > toMin(e.to)) return;
        var i = out.length, created = new Date(now.getTime() - (i + 1) * 47 * 60000);
        out.push({ id: 'demo' + i, createdAt: created.toISOString(), status: st[i], girl_id: g.id, girl: g.name, age: g.age || 0, date: d, time: hm(t),
          course_id: co.id, course: co.name, min: co.min, price: co.price, tel: who[i][1], name: who[i][0] + '（見本）', biko: who[i][2], blocked: [] });
      });
    });
    return out;
  }
  function demoApi(method, url, body) {
    return new Promise(function (ok) {
      if (url === '/api/data') {
        if (method === 'PUT') {
          demoData = clone(body);
          Object.keys(demoData.days).forEach(function (k) {
            demoData.days[k].sort(function (x, y) { return toMin(x.from) - toMin(y.from); });
            if (!demoData.days[k].length) delete demoData.days[k];
          });
        }
        return ok(clone(demoData));
      }
      if (url === '/api/photo') throw new Error('デモ表示では写真を差し替えできません');
      var list = demoRes();
      if (url === '/api/reservations' && method === 'POST') {
        var co = demoData.courses.filter(function (c) { return c.id === Number(body.course_id); })[0];
        var gg = demoData.girls.filter(function (x) { return x.id === Number(body.girl_id); })[0] || { id: 0, name: 'フリー', age: 0 };
        if (!co || !body.date || !body.time) throw new Error('セラピスト・日付・時間・コースを選んでください');
        list.push({ id: 'm' + Date.now().toString(36), createdAt: new Date().toISOString(), status: 'confirmed', girl_id: gg.id, girl: gg.name, age: gg.age || 0,
          date: body.date, time: body.time, course_id: co.id, course: co.name, min: co.min, price: co.price, tel: body.tel || '', name: body.name || '電話予約',
          biko: body.biko || '', blocked: [], source: 'manual', room: body.room || '' });
        return ok({ ok: true, reservations: demoRes(list) });
      }
      if (url === '/api/reservations') return ok(list);
      var id = url.split('/').pop(), r = list.filter(function (x) { return x.id === id; })[0];
      if (!r) throw new Error('予約が見つかりません');
      var e = r.girl_id ? (demoData.days[r.date] || []).filter(function (x) { return x.id === r.girl_id; })[0] : null;
      var release = function () { if (e) e.booked = e.booked.filter(function (t) { return (r.blocked || []).indexOf(t) < 0; }); r.blocked = []; };
      if (method === 'DELETE') { release(); list = list.filter(function (x) { return x !== r; }); }
      else if (body.room !== undefined) { r.room = body.room; }
      else {
        if (r.status === 'confirmed' && body.status !== 'confirmed') release();
        if (r.status !== 'confirmed' && body.status === 'confirmed' && e) {
          r.blocked = [];
          for (var m = toMin(r.time); m < toMin(r.time) + r.min; m += 10) if (e.booked.indexOf(raw(m)) < 0) { e.booked.push(raw(m)); r.blocked.push(raw(m)); }
        }
        r.status = body.status;
      }
      ok({ ok: true, note: '', reservations: demoRes(list) });
    });
  }

  function api(method, url, body) {
    if (DEMO) return demoApi(method, url, body);
    return fetch('..' + url, { method: method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.status === 401 && url !== '/api/login') { showLogin(); throw new Error('ログインの有効時間が切れました。もう一度ログインしてください。'); }
        if (!r.ok) throw new Error(j.error || '通信に失敗しました（' + r.status + '）');
        return j;
      }); });
  }
  var toastTimer;
  function toast(msg, bad) {
    var t = $('toast'); t.textContent = msg; t.className = 'toast is-on' + (bad ? ' is-bad' : '');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.className = 'toast'; }, bad ? 5000 : 2200);
  }
  function fail(e) { toast(e.message || 'エラーが発生しました', true); }

  function save(msg) {
    return api('PUT', '/api/data', DATA).then(function (d) { DATA = d; toast(msg || '保存しました'); render(); showBrand(); })
      .catch(function (e) { fail(e); return api('GET', '/api/data').then(function (d) { DATA = d; render(); }); });
  }
  function loadRes(quiet) {
    return api('GET', '/api/reservations').then(function (r) {
      var before = RES.length; RES = r; badge();
      if (ui.tab === 'res' && (!quiet || r.length !== before)) render();
      if (quiet && r.length > before) toast('新しい予約が届きました');
    });
  }
  function badge() {
    var n = RES.filter(function (r) { return r.status === 'new'; }).length;
    $('badge').hidden = !n; $('badge').textContent = n;
  }
  function girl(id) { return DATA.girls.filter(function (g) { return g.id === id; })[0]; }
  var ageTxt = function (g) { return g.age ? g.age + '歳' : ''; };
  // 店名（屋号-よみ-店舗名）。予約サイトの js/app.js と同じ作り方
  function fullName(s) { return s.brand + (s.kana ? '-' + s.kana + '-' : ' ') + s.branch; }
  function showBrand() { $('topBrand').textContent = DATA.shop.brand; document.title = DATA.shop.brand + ' 管理画面'; }

  /* ---------- 画面 ---------- */
  function render() {
    var v = { res: viewRes, shift: viewShift, girl: viewGirl, course: viewCourse, shop: viewShop, est: viewEst }[ui.tab];
    $('view').innerHTML = v();
    [].forEach.call(document.querySelectorAll('#tabs button'), function (b) { b.setAttribute('aria-current', b.dataset.tab === ui.tab); });
  }

  function viewRes() {
    var counts = { new: 0, confirmed: 0, cancelled: 0 };
    RES.forEach(function (r) { counts[r.status]++; });
    var list = RES.filter(function (r) { return ui.filter === 'all' || r.status === ui.filter; })
      .sort(function (a, b) { return ui.filter === 'new' ? (a.createdAt < b.createdAt ? 1 : -1) : ((a.date + hm2(a.time)) < (b.date + hm2(b.time)) ? -1 : 1); });
    var h = '<div class="h"><h1>予約</h1><button type="button" class="btn btn--s" data-act="res-add">手動で予約を入れる</button></div>' +
      '<p class="lead" style="margin-top:-10px">30秒ごとに自動で更新。電話で受けた予約などは「手動で予約を入れる」から登録できます。</p>' +
      (DEMO || (EST && EST.hasPassword) ? '<p class="lead">予約を確定すると、この予約サイトではその時間が × になります。エステ魂には自動で反映されないので、エステ魂の出勤表は手で × にしてください。</p>' : '') +
      '<div class="seg">' +
      [['new', '新規 ' + counts.new], ['confirmed', '確定 ' + counts.confirmed], ['cancelled', 'キャンセル ' + counts.cancelled], ['all', 'すべて ' + RES.length]].map(function (f) {
        return '<button type="button" data-act="filter" data-v="' + f[0] + '" aria-pressed="' + (ui.filter === f[0]) + '">' + f[1] + '</button>';
      }).join('') + '</div>';
    if (!list.length) return h + '<p class="empty">' + (ui.filter === 'new' ? '新しい予約はありません。' : '該当する予約はありません。') + '</p>';
    return h + list.map(function (r) {
      var c = new Date(r.createdAt);
      var act = '';
      if (r.status !== 'confirmed') act += '<button type="button" class="btn btn--s" data-act="res-status" data-id="' + r.id + '" data-v="confirmed">確定する</button>';
      if (r.status !== 'cancelled') act += '<button type="button" class="btn btn--line btn--s" data-act="res-status" data-id="' + r.id + '" data-v="cancelled">キャンセルにする</button>';
      if (r.status !== 'new') act += '<button type="button" class="btn btn--line btn--s" data-act="res-status" data-id="' + r.id + '" data-v="new">新規に戻す</button>';
      if (r.status !== 'cancelled') act += '<button type="button" class="btn btn--line btn--s" data-act="res-notice" data-id="' + r.id + '">案内文</button>';
      act += '<button type="button" class="btn btn--danger btn--s" data-act="res-del" data-id="' + r.id + '">削除</button>';
      return '<article class="card rv is-' + r.status + '"><div class="rv__top"><p class="rv__when num">' + jp(r.date) + ' ' + lateS(r.time) + '～' + late(toMin(r.time) + r.min) +
        '<small>' + (r.source === 'manual' ? '手動で登録 ' : '受付 ') + (c.getMonth() + 1) + '/' + c.getDate() + ' ' + c.getHours() + ':' + pad(c.getMinutes()) + '</small></p><span class="st st--' + r.status + '">' + ST[r.status] + '</span></div>' +
        '<dl><dt>セラピスト</dt><dd>' + esc(r.girl) + (r.age ? '（' + r.age + '）' : '') + '</dd>' +
        '<dt>コース</dt><dd class="num">' + esc(r.course) + '　' + r.min + '分　￥' + yen(r.price) + '</dd>' +
        '<dt>お名前</dt><dd>' + esc(r.name) + visits(r) + '</dd>' +
        '<dt>電話番号</dt><dd class="num">' + (r.tel ? '<a href="tel:' + esc(r.tel) + '">' + esc(r.tel) + '</a>' : '—') + '</dd>' +
        (r.biko ? '<dt>備考</dt><dd>' + esc(r.biko) + '</dd>' : '') + roomHtml(r) + '</dl><div class="rv__act">' + act + '</div></article>';
    }).join('');
  }

  // 来店回数：同じ電話番号の予約（取消を除く）のうち、この予約が何回目か
  function visits(r) {
    if (!r.tel) return '';
    var mine = RES.filter(function (x) { return x.tel === r.tel && x.status !== 'cancelled'; })
      .sort(function (a, b) { return (a.date + hm2(a.time)) < (b.date + hm2(b.time)) ? -1 : 1; });
    var n = mine.indexOf(r) + 1;
    if (r.status === 'cancelled' || n < 1) return mine.length ? '<span class="visit">来店 ' + mine.length + '回</span>' : '';
    return '<span class="visit' + (n === 1 ? ' visit--first' : '') + '">' + (n === 1 ? '初めて' : n + '回目') + '</span>';
  }
  // ルームの割り当て（店舗情報でルームを登録したときだけ出す）
  function roomHtml(r) {
    var rooms = DATA.shop.rooms || [];
    if (!rooms.length && !r.room) return '';
    var opts = [''].concat(rooms);
    if (r.room && rooms.indexOf(r.room) < 0) opts.push(r.room);
    return '<dt>ルーム</dt><dd><select class="room" data-room="' + r.id + '" aria-label="ルーム">' + opts.map(function (x) {
      return '<option value="' + esc(x) + '"' + ((r.room || '') === x ? ' selected' : '') + '>' + (x ? esc(x) : '未定') + '</option>';
    }).join('') + '</select></dd>';
  }
  // 出勤表の並び（予約サイトと同じ）
  function sortShifts(list) {
    list = list.slice();
    if (DATA.shop.shiftOrder === 'list') {
      var rank = {}; DATA.girls.forEach(function (g, i) { rank[g.id] = i; });
      list.sort(function (a, b) { return rank[a.id] - rank[b.id]; });
    }
    return list;
  }

  // 休憩・中抜け（予約サイトではこの時間を選べない）
  function breaksHtml(e) {
    return '<div class="brk">' + (e.breaks || []).map(function (b, i) {
      return '<span class="brk__i num">休憩 ' + lateS(b.from) + '〜' + lateS(b.to) + '<button type="button" data-act="break-del" data-id="' + e.id + '" data-v="' + i + '" aria-label="この休憩を消す">×</button></span>';
    }).join('') + '<button type="button" class="btn btn--line btn--s" data-act="break-add" data-id="' + e.id + '">＋ 休憩・中抜け</button></div>';
  }

  function viewShift() {
    var dates = [];
    for (var i = 0; i < 14; i++) { var t = parse(today); t.setDate(t.getDate() + i); dates.push(iso(t)); }
    var h = '<div class="h"><h1>出勤</h1><p>' + jp(ui.date) + '</p></div><div class="days">' + dates.map(function (s) {
      var d = parse(s), n = (DATA.days[s] || []).length;
      return '<button type="button" class="day" data-act="date" data-v="' + s + '" aria-pressed="' + (s === ui.date) + '"><span>' + WD[d.getDay()] + '</span><b class="num">' + d.getDate() + '</b><em>' + (n ? n + '名' : '') + '</em></button>';
    }).join('') + '<input type="date" id="dateAny" value="' + ui.date + '" aria-label="ほかの日付"></div>';

    var list = sortShifts(DATA.days[ui.date] || []);
    if (!list.length) h += '<p class="empty">この日の出勤はまだ登録されていません。</p>';
    else h += '<p class="lead">並び：' + (DATA.shop.shiftOrder === 'list' ? 'セラピスト一覧の順' : '出勤時間順') + '（「セラピスト」タブで変えられます）</p>';
    h += list.map(function (e) {
      var g = girl(e.id);
      if (g.estama) {   // エステ魂から取り込んだ出勤：ここでは変えられない（次の取り込みで上書きされるため）
        var open = (toMin(e.to) - toMin(e.from)) / 10 - e.booked.length;
        return '<article class="card sf"><img class="sf__img" src="../' + esc(g.img) + '" alt=""><div>' +
          '<p class="sf__name"><span class="tag tag--est">エステ魂</span>' + esc(g.name) + '<small>' + ageTxt(g) + '</small></p>' +
          '<p class="sf__fixed num">' + lateS(e.from) + '～' + lateS(e.to) + (e.full ? '　満員御礼' : '　予約済み ' + e.booked.length * 10 + '分 / 空き ' + Math.max(0, open) * 10 + '分') +
          '<small>時間や空きの変更はエステ魂の管理画面で行ってください。' + (EST && EST.auto ? EST.every + '分ごとに' : '取り込むと') + 'ここに反映されます。休憩はここで入れられます。</small></p>' +
          breaksHtml(e) + '</div></article>';
      }
      return '<article class="card sf"><img class="sf__img" src="../' + esc(g.img) + '" alt=""><div>' +
        '<p class="sf__name">' + esc(g.name) + '<small>' + ageTxt(g) + '</small></p>' +
        '<div class="sf__time"><input type="time" step="600" value="' + hm2(e.from) + '" data-chg="from" data-id="' + e.id + '" aria-label="開始">～<input type="time" step="600" value="' + hm2(e.to) + '" data-chg="to" data-id="' + e.id + '" aria-label="終了">' + (toMin(e.to) >= 1440 ? '<span class="sf__next">翌日</span>' : '') + '</div>' +
        '<div class="sf__row"><label class="sw"><input type="checkbox" data-chg="full" data-id="' + e.id + '"' + (e.full ? ' checked' : '') + '><i></i>満員御礼</label>' +
        '<button type="button" class="btn btn--line btn--s" data-act="slots" data-id="' + e.id + '">予約済みの枠 ' + e.booked.length + '</button>' +
        '<button type="button" class="btn btn--danger btn--s" data-act="shift-del" data-id="' + e.id + '">外す</button></div>' + breaksHtml(e) + '</div></article>';
    }).join('');

    var on = {}; list.forEach(function (e) { on[e.id] = 1; });
    var rest = DATA.girls.filter(function (g) { return !on[g.id] && !g.estama; });
    if (rest.length) {
      h += '<div class="add"><h2>出勤を追加</h2><select id="addGirl" aria-label="セラピスト">' + rest.map(function (g) { return '<option value="' + g.id + '">' + esc(g.name) + (g.age ? '（' + g.age + '）' : '') + '</option>'; }).join('') + '</select>' +
        '<div class="add__t"><input type="time" step="600" id="addFrom" value="12:00" aria-label="開始">～<input type="time" step="600" id="addTo" value="18:00" aria-label="終了"></div><p class="add__n">深夜まで出勤のときは、終了にそのまま 2:00 などを入れてください（翌日の時間になります）。</p>' +
        '<button type="button" class="btn" data-act="shift-add">追加する</button></div>';
    }
    return h;
  }

  function viewGirl() {
    var ord = DATA.shop.shiftOrder === 'list' ? 'list' : 'time', last = DATA.girls.length - 1;
    var news = DATA.girls.filter(function (g) { return g.new; }).length;
    return '<div class="h"><h1>セラピスト</h1><button type="button" class="btn btn--s" data-act="girl-edit" data-id="0">新しく追加</button></div>' +
      '<p class="lead">在籍 ' + DATA.girls.length + '名' + (news ? '（うち新人 ' + news + '名）' : '') + '。▲▼で並び順を変えられます。予約サイトの「在籍セラピスト」はこの順に並びます。</p>' +
      '<div class="ordbox"><p>予約サイトの出勤表の並び</p><div class="seg seg--in">' +
      [['time', '出勤時間順'], ['list', 'この一覧の順']].map(function (o) {
        return '<button type="button" data-act="shift-order" data-v="' + o[0] + '" aria-pressed="' + (ord === o[0]) + '">' + o[1] + '</button>';
      }).join('') + '</div></div>' +
      DATA.girls.map(function (g, i) {
        var next = Object.keys(DATA.days).sort().filter(function (s) { return s >= today && DATA.days[s].some(function (e) { return e.id === g.id; }); })[0];
        return '<article class="card gl"><img class="gl__img" src="../' + esc(g.img) + '" alt="" loading="lazy"><div><p class="gl__name">' + (g.estama ? '<span class="tag tag--est">エステ魂</span>' : '') + (g.new ? '<span class="tag">NEW</span>' : '') + esc(g.name) + '</p>' +
          '<p class="gl__sub">' + (g.age ? g.age + '歳　' : '年齢未登録　') + (next ? '次回 ' + jp(next) : '出勤予定なし') + '</p>' +
          girlNotes(g) + '</div>' +
          '<div class="gl__act"><div class="mv"><button type="button" data-act="girl-up" data-id="' + g.id + '" aria-label="上へ"' + (i ? '' : ' disabled') + '>▲</button>' +
          '<button type="button" data-act="girl-down" data-id="' + g.id + '" aria-label="下へ"' + (i < last ? '' : ' disabled') + '>▼</button></div>' +
          '<button type="button" class="btn btn--line btn--s" data-act="girl-edit" data-id="' + g.id + '">編集</button></div></article>';
      }).join('');
  }

  function girlNotes(g) {
    var a = [];
    if (g.new && g.newUntil) a.push('NEW ' + jp(g.newUntil) + 'まで' + (g.newUntil < today ? '（期限切れ）' : ''));
    if (g.maxMin) a.push(g.maxMin + '分まで');
    if (g.interval) a.push('インターバル ' + g.interval + '分');
    if (g.tier) a.push('ネット予約バッジ ' + ['', '青', '赤', '金'][g.tier]);
    if (g.badges && g.badges.length) a.push(g.badges.join('・'));
    return a.length ? '<p class="gl__note">' + a.map(esc).join('　') + '</p>' : '';
  }

  function viewCourse() {
    return '<div class="h"><h1>コース</h1><button type="button" class="btn btn--s" data-act="course-edit" data-id="0">新しく追加</button></div>' +
      '<p class="lead">予約サイトにはこの並び順で表示されます。</p>' +
      DATA.courses.map(function (c) {
        return '<article class="card cs"><div><b>' + esc(c.name) + '</b><small>' + c.min + '分' + (c.desc ? '　' + esc(c.desc) : '') + '</small></div><strong class="num">￥' + yen(c.price) + '</strong>' +
          '<button type="button" class="btn btn--line btn--s" data-act="course-edit" data-id="' + c.id + '">編集</button></article>';
      }).join('');
  }

  function field(k, label, v, o) {
    o = o || {};
    if (o.type === 'textarea') return '<div class="f"><label for="f_' + k + '">' + label + '</label><textarea id="f_' + k + '" name="' + k + '">' + esc(v) + '</textarea>' + (o.hint ? '<small>' + o.hint + '</small>' : '') + '</div>';
    if (o.type === 'checkbox') return '<div class="f f--check"><label><input type="checkbox" name="' + k + '"' + (v ? ' checked' : '') + '>' + label + '</label></div>';
    return '<div class="f"><label for="f_' + k + '">' + label + '</label><input id="f_' + k + '" name="' + k + '" type="' + (o.type || 'text') + '" value="' + esc(v) + '"' +
      (o.type === 'number' ? ' inputmode="numeric" min="0"' : '') + (o.step ? ' step="' + o.step + '"' : '') + '>' + (o.hint ? '<small>' + o.hint + '</small>' : '') + '</div>';
  }

  function viewShop() {
    var s = DATA.shop, a = s.asOf.split(' ');
    return '<div class="h"><h1>店舗情報</h1><p>最終更新 ' + jp(a[0]) + ' ' + a[1] + '</p></div><form class="form" id="shopForm">' +
      '<h2>店名</h2><p class="lead">サイトの上のバー、ページのタイトル、フッターの店名は、ここから自動で作られます。<br>今の表示：<b>' + esc(fullName(s)) + '</b></p>' +
      '<div class="two">' + field('brand', '屋号', s.brand) + field('kana', 'よみ', s.kana) + '</div>' +
      '<div class="two">' + field('branch', '店舗名', s.branch) + field('en', '英字表記', s.en) + '</div>' +
      '<h2>トップ写真</h2><div class="f f--photo"><img id="heroPrev" src="../' + esc(s.hero) + '" alt=""><div><input type="file" id="heroFile" accept="image/jpeg,image/png,image/webp"><small style="display:block;margin-top:6px;font-size:11.5px;color:var(--ink-3)">選ぶとすぐに差し替わります。縦長の写真がきれいに収まります。</small></div></div>' +
      '<h2>ご案内</h2>' + field('lead', '紹介文', s.lead, { type: 'textarea' }) +
      field('access', 'アクセス', s.access.join('\n'), { type: 'textarea', hint: '1行に1つずつ書いてください' }) +
      field('hours', '営業時間', s.hours) +
      field('pay', 'お支払い方法', s.pay.join('\n'), { type: 'textarea', hint: '1行に1つずつ書いてください' }) +
      field('tel', '電話番号', s.tel, { type: 'tel', hint: 'ハイフンなし。予約サイトの「電話する」ボタンに使われます' }) +
      field('recruit', '求人のひとこと', s.recruit) +
      '<h2>フリー（指名なし）</h2>' + field('freeHours', '表示する受付時間', s.freeHours) +
      '<div class="two">' + field('freeFrom', '選べる時間：開始', s.freeFrom, { hint: '例 10:00' }) + field('freeTo', '選べる時間：終了', s.freeTo, { hint: '翌6時は 30:00 と書きます' }) + '</div>' +
      field('freeNote', 'フリーの説明文', s.freeNote, { type: 'textarea' }) +
      '<h2>ルーム</h2>' + field('rooms', 'ルームの番号・記号', (s.rooms || []).join('\n'), { type: 'textarea', hint: '1行に1つ。例：1、2、3 や A、B、C。部屋番号や住所ではなく、お店で決めた呼び方にしてください。予約ごとに管理画面で割り当てられます（お客様には表示されません）' }) +
      '<h2>予約案内の定型文</h2>' + field('notice', 'お客様向け', s.notice || DEFAULT_NOTICE, { type: 'textarea', hint: '予約の「案内文」ボタンで、この文に予約内容を入れた文章が出ます。送る前に内容を確認・修正できます。' }) +
      field('noticeCast', 'セラピスト向け', s.noticeCast || DEFAULT_NOTICE_CAST, { type: 'textarea', hint: '使える言葉：' + NOTICE_KEYS.map(function (k) { return '{' + k + '}'; }).join(' ') + '　（{電話} はお店の番号、{お客様電話} はお客様の番号）' }) +
      '<h2>バッジ</h2><p class="lead">セラピストに付ける目印です（例：人気No.1、本日オススメ）。ここで作って、「セラピスト」の編集で付けます。</p>' +
      '<div class="bed" id="badgeEd">' + (s.badges || []).concat([{ name: '', color: 'gold' }, { name: '', color: 'red' }]).slice(0, 10).map(badgeRow).join('') + '</div>' +
      '<div class="f f--check"><label><input type="checkbox" name="tierOn"' + (s.tierOn ? ' checked' : '') + '>ネット予約件数で自動バッジ（★金・赤・青）を付ける</label></div>' +
      '<div class="three">' + field('tierGold', '金：30日で', s.tierGold || 20, { type: 'number', hint: '件以上' }) + field('tierRed', '赤：30日で', s.tierRed || 10, { type: 'number', hint: '件以上' }) + field('tierBlue', '青：30日で', s.tierBlue || 5, { type: 'number', hint: '件以上' }) + '</div>' +
      '<p class="lead">予約サイトから入って「確定」した予約だけを数えます。キャンセルや手動で入れた予約は数えません。</p>' +
      '<button type="submit" class="btn" style="height:48px;width:100%">店舗情報を保存する</button></form>';
  }

  function badgeRow(b) {
    return '<div class="bed__r"><input type="text" name="bname" maxlength="12" placeholder="バッジの名前" value="' + esc(b.name) + '"><select name="bcolor">' +
      Object.keys(COLORS).map(function (k) { return '<option value="' + k + '"' + (b.color === k ? ' selected' : '') + '>' + COLORS[k] + '</option>'; }).join('') + '</select></div>';
  }

  function viewEst() {
    var h = '<div class="h"><h1>エステ魂</h1></div><p class="lead">エステ魂の出勤表を読み込んで、この予約サイトの出勤と空き状況に反映します。エステ魂の内容は読むだけで、書き換えません。</p>';
    if (DEMO) return h + '<p class="empty">デモ表示では使えません。<br><small>お店のパソコンで <code>node server.js</code> を起動して開いた管理画面から設定してください。</small></p>';
    if (!EST) return h + '<p class="empty">読み込んでいます…</p>';
    var L = EST.last, st;
    if (EST.running) st = '<p class="est-st">いま取り込み中です…</p>';
    else if (!L) st = '<p class="est-st">まだ取り込んでいません。</p>';
    else {
      var t = new Date(L.at), when = (t.getMonth() + 1) + '/' + t.getDate() + ' ' + t.getHours() + ':' + pad(t.getMinutes()) + '（' + esc(L.reason) + '）';
      st = L.ok
        ? '<p class="est-st"><b class="ok">取り込みました</b>　' + when + '<br>今日から' + L.days + '日分・出勤 ' + L.shifts + '件' +
          (L.added && L.added.length ? '<br>新しく追加したセラピスト：' + L.added.map(esc).join('、') + '（年齢と写真は「セラピスト」で確認してください）' : '') + '</p>'
        : '<p class="est-st"><b class="ng">取り込めませんでした</b>　' + when + '<br>' + esc(L.error) + '</p>';
    }
    return h + '<div class="card">' + st + '</div><form class="form" id="estForm">' +
      '<h2>ログイン情報</h2>' +
      '<div class="f"><label for="f_estMail">メールアドレス</label><input id="f_estMail" name="mail" type="email" autocomplete="off" value="' + esc(EST.mail) + '"></div>' +
      '<div class="f"><label for="f_estPw">パスワード</label><input id="f_estPw" name="password" type="password" autocomplete="new-password" placeholder="' + (EST.hasPassword ? '保存済み（変えるときだけ入力）' : '') + '">' +
      '<small>出勤表の取り込みにだけ使います。ほかの用途には使いません。</small></div>' +
      '<div class="f"><span><label class="sw"><input type="checkbox" name="auto"' + (EST.auto ? ' checked' : '') + '><i></i>' + EST.every + '分ごとに自動で取り込む</label></span></div>' +
      '<div class="est-act"><button type="submit" class="btn"' + (EST.running ? ' disabled' : '') + '>保存して今すぐ取り込む</button>' +
      (EST.hasPassword ? '<button type="button" class="btn btn--line" data-act="est-sync"' + (EST.running ? ' disabled' : '') + '>今すぐ取り込む</button>' +
        '<button type="button" class="btn btn--danger" data-act="est-off">連携をやめる</button>' : '') + '</div></form>' +
      '<p class="note">・エステ魂のセラピストは、名前が同じ人と自動でつなぎます。いない人は新しく追加します。<br>' +
      '・つながったセラピストの出勤は、エステ魂の内容で上書きされます（時間・○×・満員）。エステ魂で ×・TEL の時間は、予約サイトで選べなくなります。<br>' +
      '・このサイトで「確定」にした予約の時間は、取り込んだ後も × のままです。<br>' +
      '・取り込みは自動で行われます。管理画面を閉じていても動きます。</p>';
  }
  function loadEst() {
    if (DEMO) return Promise.resolve();
    return api('GET', '/api/estama').then(function (j) { EST = j; if (ui.tab === 'est') render(); });
  }
  function estSync() {
    EST.running = true; render(); toast('エステ魂から取り込んでいます…');
    return api('POST', '/api/estama/sync').then(function (j) {
      DATA = j.data; toast('エステ魂から出勤を取り込みました');
    }).catch(fail).then(loadEst);
  }

  /* ---------- ダイアログ ---------- */
  var dlgSave = null, dlgDel = null;
  function openDlg(title, bodyHtml, o) {
    $('dlgTitle').textContent = title; $('dlgBody').innerHTML = bodyHtml;
    dlgSave = o.save; dlgDel = o.del || null;
    $('dlgFoot').innerHTML = (o.del ? '<button type="button" class="btn btn--danger" data-act="dlg-del">' + (o.delLabel || '削除') + '</button>' : '') +
      '<button type="submit" class="btn">' + (o.saveLabel || '保存する') + '</button>';
    $('dlg').showModal();
  }
  function closeDlg() { $('dlg').close(); }
  $('dlgForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var r; try { r = dlgSave(new FormData(ev.target)); } catch (e) { return fail(e); }
    Promise.resolve(r).then(function (ok) { if (ok !== false) closeDlg(); }).catch(fail);
  });

  // 写真は縦900pxまでに縮めてJPEGにする
  function shrink(file) {
    return new Promise(function (ok, ng) {
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return ng(new Error('画像は JPEG / PNG / WebP を選んでください'));
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var k = Math.min(1, 900 / img.height, 900 / img.width);
        var c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); ok(c.toDataURL('image/jpeg', 0.86));
      };
      img.onerror = function () { URL.revokeObjectURL(url); ng(new Error('画像を読み込めませんでした')); };
      img.src = url;
    });
  }

  function editGirl(id) {
    var g = id ? girl(id) : { id: 0, name: '', age: '', new: true, img: '' };
    var photo = null;
    openDlg(id ? 'セラピストを編集' : 'セラピストを追加',
      '<div class="f f--photo"><img id="gPrev" src="' + (g.img ? '../' + esc(g.img) : '') + '" alt=""><div><span class="l" style="display:block;font-size:12.5px;font-weight:600;margin-bottom:5px">写真</span><input type="file" id="gFile" accept="image/jpeg,image/png,image/webp"></div></div>' +
      field('name', '名前', g.name) + field('age', '年齢', g.age, { type: 'number' }) +
      '<h3 class="dh">新人</h3>' + field('new', 'NEW（新人）マークを付ける', g.new, { type: 'checkbox' }) +
      '<div class="f"><label for="f_newUntil">NEW を出す最終日</label><input id="f_newUntil" name="newUntil" type="date" value="' + esc(g.newUntil || (id ? '' : addDays(30))) + '">' +
      '<small>この日を過ぎると予約サイトから NEW が自動で消えます。空にすると、外すまでずっと出ます。' + (g.estama ? 'エステ魂で新人のままでも、ここで外せば予約サイトからは消えます（取り込みで付け直されることはありません）。' : '') + '</small></div>' +
      '<h3 class="dh">受けられる予約</h3><div class="two">' +
      '<div class="f"><label for="f_maxMin">コースの上限</label><select id="f_maxMin" name="maxMin"><option value="0">制限なし</option>' +
        DATA.courses.map(function (c) { return c.min; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).sort(function (a, b) { return a - b; })
          .map(function (m) { return '<option value="' + m + '"' + (g.maxMin === m ? ' selected' : '') + '>' + m + '分まで</option>'; }).join('') + '</select></div>' +
      '<div class="f"><label for="f_interval">予約と予約の間</label><select id="f_interval" name="interval">' +
        [0, 5, 10, 15, 20, 25, 30, 40, 45, 50, 60, 90, 120].map(function (m) { return '<option value="' + m + '"' + ((g.interval || 0) === m ? ' selected' : '') + '>' + (m ? m + '分あける' : 'なし') + '</option>'; }).join('') + '</select></div></div>' +
      '<p class="lead" style="margin:-4px 0 12px">上限より長いコースは、予約サイトでこの人を選んだときに表示されません。インターバルの分は、前後の予約の間が空くように予約できる時間が減ります。</p>' +
      ((DATA.shop.badges || []).length ? '<h3 class="dh">バッジ</h3><div class="f bdg">' + DATA.shop.badges.map(function (b) {
        return '<label class="bdg__i"><input type="checkbox" name="badge" value="' + esc(b.name) + '"' + ((g.badges || []).indexOf(b.name) >= 0 ? ' checked' : '') + '><span class="badge badge--' + b.color + '">' + esc(b.name) + '</span></label>';
      }).join('') + '</div>' : '<p class="lead" style="margin:0">バッジは「店舗情報」で作ると、ここで付けられます。</p>'), {
        save: function (fd) {
          var name = String(fd.get('name')).trim(), age = Number(fd.get('age'));
          if (!name) throw new Error('名前を入力してください');
          if (!(age > 0)) throw new Error('年齢を入力してください');
          if (!id && !photo) throw new Error('写真を選んでください');
          var newId = id || Math.max.apply(null, DATA.girls.map(function (x) { return x.id; }).concat([0])) + 1;
          var up = photo ? api('POST', '/api/photo', { id: newId, data: photo }) : Promise.resolve({ img: g.img });
          return up.then(function (r) {
            var rec = { id: newId, name: name, age: age, new: fd.get('new') === 'on', img: r.img };
            if (g.estama) rec.estama = g.estama;   // エステ魂とのつながりを残す
            if (rec.new && fd.get('newUntil')) rec.newUntil = String(fd.get('newUntil'));
            if (Number(fd.get('maxMin'))) rec.maxMin = Number(fd.get('maxMin'));
            if (Number(fd.get('interval'))) rec.interval = Number(fd.get('interval'));
            var bs = fd.getAll('badge').map(String); if (bs.length) rec.badges = bs;
            if (g.tier) rec.tier = g.tier;
            if (id) DATA.girls[DATA.girls.indexOf(g)] = rec; else DATA.girls.push(rec);
            return save(id ? '保存しました' : name + ' さんを追加しました');
          });
        },
        del: id ? function () {
          if (!confirm(g.name + ' さんを削除します。登録済みの出勤も一緒に消えます。よろしいですか？')) return false;
          DATA.girls = DATA.girls.filter(function (x) { return x.id !== id; });
          Object.keys(DATA.days).forEach(function (s) { DATA.days[s] = DATA.days[s].filter(function (e) { return e.id !== id; }); });
          return save('削除しました');
        } : null
      });
    $('gFile').addEventListener('change', function () {
      if (!this.files[0]) return;
      shrink(this.files[0]).then(function (d) { photo = d; $('gPrev').src = d; }).catch(fail);
    });
  }

  function editCourse(id) {
    var c = id ? DATA.courses.filter(function (x) { return x.id === id; })[0] : { id: 0, name: '', min: '', price: '', desc: '' };
    openDlg(id ? 'コースを編集' : 'コースを追加',
      field('name', 'コース名', c.name, { hint: '例 90min、泡100min' }) +
      '<div class="two">' + field('min', '時間（分）', c.min, { type: 'number', step: 10 }) + field('price', '料金（円）', c.price, { type: 'number', step: 100 }) + '</div>' +
      field('desc', '説明', c.desc, { type: 'textarea' }), {
        save: function (fd) {
          var rec = { id: id || Math.max.apply(null, DATA.courses.map(function (x) { return x.id; }).concat([0])) + 1,
            name: String(fd.get('name')).trim(), min: Number(fd.get('min')), price: Number(fd.get('price')), desc: String(fd.get('desc')) };
          if (!rec.name) throw new Error('コース名を入力してください');
          if (!(rec.min > 0)) throw new Error('時間（分）を入力してください');
          if (!(rec.price >= 0) || fd.get('price') === '') throw new Error('料金を入力してください');
          if (id) DATA.courses[DATA.courses.indexOf(c)] = rec; else DATA.courses.push(rec);
          DATA.courses.sort(function (a, b) { return a.min - b.min; });
          return save();
        },
        del: id ? function () {
          if (!confirm('「' + c.name + '」を削除します。よろしいですか？')) return false;
          DATA.courses = DATA.courses.filter(function (x) { return x.id !== id; });
          return save('削除しました');
        } : null
      });
  }

  function editSlots(id) {
    var e = DATA.days[ui.date].filter(function (x) { return x.id === id; })[0], g = girl(id);
    var set = {}; e.booked.forEach(function (t) { set[t] = 1; });
    var h = '<p class="lead" style="margin:0 0 12px">押した時間は予約サイトで選べなくなります（取り消し線の表示）。もう一度押すと元に戻ります。</p><div class="slots" id="slotGrid">';
    for (var m = Math.ceil(toMin(e.from) / 10) * 10; m < toMin(e.to); m += 10) {
      h += '<button type="button" class="num" data-t="' + raw(m) + '" aria-pressed="' + !!set[raw(m)] + '">' + late(m) + '</button>';
    }
    openDlg(g.name + '　' + jp(ui.date), h + '</div>', {
      save: function () {
        e.booked = [].map.call(document.querySelectorAll('#slotGrid [aria-pressed="true"]'), function (b) { return b.dataset.t; });
        return save();
      }
    });
    $('slotGrid').addEventListener('click', function (ev) {
      var b = ev.target.closest('button'); if (b) b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true');
    });
  }

  // 手動予約：電話で受けた予約などを、確定の状態で入れる
  function addRes() {
    var girlsOn = function (date) { var on = {}; (DATA.days[date] || []).forEach(function (e) { on[e.id] = e; }); return on; };
    var on = girlsOn(ui.date);
    var opts = '<option value="0">フリー（指名なし）</option>' + DATA.girls.map(function (g) {
      var e = on[g.id];
      return '<option value="' + g.id + '">' + esc(g.name) + (e ? '（' + jp(ui.date) + ' ' + esc(e.from) + '〜' + esc(e.to) + '）' : '') + '</option>';
    }).join('');
    var rooms = DATA.shop.rooms || [];
    openDlg('手動で予約を入れる',
      '<p class="lead" style="margin:0 0 12px">電話などで受けた予約を登録します。「確定」の状態で入り、その時間は予約サイトで選べなくなります。</p>' +
      '<div class="f"><label for="m_girl">セラピスト</label><select id="m_girl" name="girl_id">' + opts + '</select></div>' +
      '<div class="two"><div class="f"><label for="m_date">日付</label><input id="m_date" name="date" type="date" value="' + ui.date + '"></div>' +
      '<div class="f"><label for="m_time">開始</label><input id="m_time" name="time" type="time" step="300" value="12:00"></div></div>' +
      '<div class="f"><label for="m_course">コース</label><select id="m_course" name="course_id">' + DATA.courses.map(function (c) { return '<option value="' + c.id + '">' + esc(c.name) + '　' + c.min + '分　￥' + yen(c.price) + '</option>'; }).join('') + '</select></div>' +
      '<div class="two">' + field('name', 'お名前', '') + field('tel', '電話番号', '', { type: 'tel', hint: '分かれば。ハイフンなし' }) + '</div>' +
      (rooms.length ? '<div class="f"><label for="m_room">ルーム</label><select id="m_room" name="room"><option value="">未定</option>' + rooms.map(function (x) { return '<option>' + esc(x) + '</option>'; }).join('') + '</select></div>' : '') +
      field('biko', '備考', '', { type: 'textarea' }), {
        saveLabel: '予約を登録する',
        save: function (fd) {
          var body = { girl_id: Number(fd.get('girl_id')), date: String(fd.get('date')), time: String(fd.get('time')), course_id: Number(fd.get('course_id')),
            name: String(fd.get('name')).trim(), tel: String(fd.get('tel')).replace(/\D/g, ''), room: String(fd.get('room') || ''), biko: String(fd.get('biko')) };
          if (!body.date || !body.time) throw new Error('日付と開始時間を入れてください');
          body.time = hm(toMin(body.time));
          var done = function (r) {
            RES = r.reservations; badge(); ui.filter = 'confirmed';
            return api('GET', '/api/data').then(function (d) { DATA = d; render(); toast('予約を登録しました'); });
          };
          return api('POST', '/api/reservations', body).then(done, function (e) {
            if (!confirm(e.message + '\n\nそれでも登録しますか？')) return false;
            body.force = true;
            return api('POST', '/api/reservations', body).then(done);
          });
        }
      });
  }
  // 休憩・中抜け：その時間は予約サイトで選べなくなる
  function addBreak(id) {
    var e = DATA.days[ui.date].filter(function (x) { return x.id === id; })[0], g = girl(id);
    openDlg(g.name + '　' + jp(ui.date) + ' の休憩',
      '<p class="lead" style="margin:0 0 12px">食事休憩や中抜けの時間を入れます。この時間は予約サイトで選べなくなります。出勤 ' + lateS(e.from) + '〜' + lateS(e.to) + '</p>' +
      '<div class="two"><div class="f"><label for="b_from">開始</label><input id="b_from" name="from" type="time" step="300" value="' + hm2(e.from) + '"></div>' +
      '<div class="f"><label for="b_to">終了</label><input id="b_to" name="to" type="time" step="300" value=""></div></div>', {
        saveLabel: '休憩を入れる',
        save: function (fd) {
          var f = String(fd.get('from')), t = String(fd.get('to'));
          if (!f || !t) throw new Error('開始と終了を入れてください');
          var a = toMin(f), b = toMin(t), s0 = toMin(e.from);
          if (a < s0 % 1440 && s0 >= 1440) a += 1440;          // 出勤が深夜をまたぐとき
          else if (a < s0) a += 1440;
          if (b <= a) b += 1440;
          if (a < s0 || b > toMin(e.to)) throw new Error('出勤時間（' + lateS(e.from) + '〜' + lateS(e.to) + '）の中で入れてください');
          var p2 = function (m) { return Math.floor(m / 60) + ':' + pad(m % 60); };
          (e.breaks = e.breaks || []).push({ from: p2(a), to: p2(b) });
          e.breaks.sort(function (x, y) { return toMin(x.from) - toMin(y.from); });
          return save('休憩を入れました');
        }
      });
  }

  // 予約案内：定型文に予約内容を入れて表示。送る前に人が確認して、コピーかSMSで送る（自動では送らない）
  function noticeText(r, who) {
    var s = DATA.shop, end = late(toMin(r.time) + r.min);
    var v = { 'お名前': r.name, '店名': fullName(s), '日付': jp(r.date), '時間': lateS(r.time), '終了': end, 'セラピスト': r.girl,
      'コース': r.course, '料金': yen(r.price), 'ルーム': r.room || '未定', '電話': s.tel, 'お客様電話': r.tel || '', '備考': r.biko || 'なし' };
    var tpl = who === 'cast' ? (s.noticeCast || DEFAULT_NOTICE_CAST) : (s.notice || DEFAULT_NOTICE);
    return tpl.replace(/\{([^{}]+)\}/g, function (m, k) { return v.hasOwnProperty(k) ? v[k] : m; });
  }
  function noticeDlg(r, who) {
    if (!r) return;
    who = who || 'guest';
    openDlg(r.name + ' 様の予約の案内文',
      '<div class="seg seg--in" style="margin-bottom:10px">' + [['guest', 'お客様向け'], ['cast', 'セラピスト向け']].map(function (o) {
        return '<button type="button" data-act="notice-who" data-id="' + esc(r.id) + '" data-v="' + o[0] + '" aria-pressed="' + (who === o[0]) + '">' + o[1] + '</button>';
      }).join('') + '</div>' +
      '<p class="lead" style="margin:0 0 10px">内容を確認して、必要なら書き直してから送ってください。自動では送信されません。</p>' +
      '<textarea id="noticeText" class="notice-ta">' + esc(noticeText(r, who)) + '</textarea>' +
      (who === 'guest' && r.tel ? '<div class="notice-act"><button type="button" class="btn btn--line btn--s" data-act="notice-sms" data-tel="' + esc(r.tel) + '">SMS で開く（スマホ）</button>' +
        '<a class="btn btn--line btn--s" href="tel:' + esc(r.tel) + '">電話する</a></div>' +
        '<p class="note" style="margin-top:10px">送り先：' + esc(r.tel) + '　SMS はスマホで管理画面を開いたときに使えます。パソコンでは「コピーする」で文章をコピーして、普段の方法で送ってください。</p>'
        : '<p class="note" style="margin-top:10px">' + (who === 'cast' ? '「コピーする」でコピーして、LINE などいつもの方法でセラピストに送ってください。' : 'この予約には電話番号がありません。') + '</p>'),
      { saveLabel: 'コピーする', save: function () {
        var txt = $('noticeText').value;
        var done = function () { toast('案内文をコピーしました'); };
        if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(txt).then(done);
        $('noticeText').select(); document.execCommand('copy'); done();
      } });
  }

  /* ---------- 操作 ---------- */
  $('tabs').addEventListener('click', function (ev) {
    var b = ev.target.closest('button'); if (!b) return;
    ui.tab = b.dataset.tab; render(); window.scrollTo(0, 0);
    if (ui.tab === 'res') loadRes().catch(fail);
    if (ui.tab === 'est') loadEst().catch(fail);
    if ((ui.tab === 'shift' || ui.tab === 'girl') && !DEMO) {   // 自動取り込みの結果を見せるため最新を読む
      Promise.all([api('GET', '/api/data'), loadEst()]).then(function (r) { DATA = r[0]; if (!$('dlg').open) render(); }).catch(fail);
    }
  });

  document.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-act]'); if (!b) return;
    var act = b.dataset.act, id = Number(b.dataset.id), v = b.dataset.v;
    if (act === 'filter') { ui.filter = v; render(); }
    else if (act === 'date') { ui.date = v; render(); }
    else if (act === 'dlg-close') closeDlg();
    else if (act === 'notice-sms') location.href = 'sms:' + b.dataset.tel + (/iPhone|iPad|Mac/.test(navigator.userAgent) ? '&' : '?') + 'body=' + encodeURIComponent($('noticeText').value);
    else if (act === 'dlg-del') { Promise.resolve(dlgDel()).then(function (ok) { if (ok !== false) closeDlg(); }).catch(fail); }
    else if (act === 'girl-edit') editGirl(id);
    else if (act === 'est-sync') estSync();
    else if (act === 'est-off') {
      if (!confirm('エステ魂との連携をやめて、保存したメールアドレスとパスワードを消します。取り込み済みの出勤はそのまま残ります。よろしいですか？')) return;
      api('DELETE', '/api/estama').then(function (j) { EST = j; render(); toast('連携をやめました'); }).catch(fail);
    }
    else if (act === 'course-edit') editCourse(id);
    else if (act === 'girl-up' || act === 'girl-down') {
      var gi = DATA.girls.indexOf(girl(id)), to = gi + (act === 'girl-up' ? -1 : 1);
      if (gi < 0 || to < 0 || to >= DATA.girls.length) return;
      DATA.girls.splice(to, 0, DATA.girls.splice(gi, 1)[0]);
      save('並び順を変えました');
    }
    else if (act === 'shift-order') { DATA.shop.shiftOrder = v; save(v === 'list' ? '出勤表をセラピスト一覧の順に並べます' : '出勤表を出勤時間順に並べます'); }
    else if (act === 'res-notice') noticeDlg(RES.filter(function (x) { return x.id === b.dataset.id; })[0]);
    else if (act === 'notice-who') noticeDlg(RES.filter(function (x) { return x.id === b.dataset.id; })[0], v);
    else if (act === 'res-add') addRes();
    else if (act === 'break-add') addBreak(id);
    else if (act === 'break-del') {
      var eb = DATA.days[ui.date].filter(function (x) { return x.id === id; })[0];
      eb.breaks.splice(Number(v), 1); if (!eb.breaks.length) delete eb.breaks;
      save('休憩を消しました');
    }
    else if (act === 'slots') editSlots(id);
    else if (act === 'shift-del') {
      var g = girl(id);
      if (!confirm(jp(ui.date) + ' の ' + g.name + ' さんの出勤を外します。よろしいですか？')) return;
      DATA.days[ui.date] = DATA.days[ui.date].filter(function (e) { return e.id !== id; });
      save('出勤を外しました');
    }
    else if (act === 'shift-add') {
      var from = $('addFrom').value, to = $('addTo').value;
      if (!from || !to) return toast('開始と終了の時間を入れてください', true);
      var sp = span(from, to);
      if (typeof sp === 'string') return toast(sp, true);
      (DATA.days[ui.date] = DATA.days[ui.date] || []).push({ id: Number($('addGirl').value), from: raw2(sp[0]), to: raw2(sp[1]), full: false, booked: [] });
      save(sp[1] >= 1440 ? '出勤を追加しました（' + late(sp[0]) + '～' + late(sp[1]) + '）' : '出勤を追加しました');
    }
    else if (act === 'res-status') {
      api('PATCH', '/api/reservations/' + b.dataset.id, { status: v }).then(function (r) {
        RES = r.reservations; badge();
        return api('GET', '/api/data').then(function (d) { DATA = d; render(); toast(r.note || (v === 'confirmed' ? '確定しました。その時間は予約サイトで選べなくなります' : '更新しました')); });
      }).catch(fail);
    }
    else if (act === 'res-del') {
      if (!confirm('この予約を削除します。元に戻せません。よろしいですか？')) return;
      api('DELETE', '/api/reservations/' + b.dataset.id).then(function (r) {
        RES = r.reservations; badge();
        return api('GET', '/api/data').then(function (d) { DATA = d; render(); toast('削除しました'); });
      }).catch(fail);
    }
  });

  document.addEventListener('change', function (ev) {
    var t = ev.target;
    if (t.dataset.room) {
      api('PATCH', '/api/reservations/' + t.dataset.room, { room: t.value }).then(function (r) {
        RES = r.reservations; render(); toast(r.note || (t.value ? 'ルーム ' + t.value + ' にしました' : 'ルームを未定にしました'), !!r.note);
      }).catch(fail);
      return;
    }
    if (t.id === 'dateAny' && t.value) { ui.date = t.value; render(); return; }
    if (t.id === 'heroFile' && t.files[0]) {
      shrink(t.files[0]).then(function (d) { return api('POST', '/api/photo', { kind: 'shop', data: d }); })
        .then(function (r) { DATA.shop.hero = r.img; return save('トップ写真を差し替えました'); }).catch(fail);
      return;
    }
    if (!t.dataset.chg) return;
    var e = DATA.days[ui.date].filter(function (x) { return x.id === Number(t.dataset.id); })[0];
    if (t.dataset.chg === 'full') { e.full = t.checked; save(t.checked ? '満員御礼にしました' : '受付中に戻しました'); return; }
    if (!t.value) return render();
    var val = t.value, sp = span(t.dataset.chg === 'from' ? val : e.from, t.dataset.chg === 'to' ? val : e.to);
    if (typeof sp === 'string') { toast(sp, true); return render(); }
    e.from = raw2(sp[0]); e.to = raw2(sp[1]);
    e.booked = e.booked.filter(function (b) { return toMin(b) >= sp[0] && toMin(b) < sp[1]; });
    if (e.breaks) e.breaks = e.breaks.filter(function (b) { return toMin(b.from) >= sp[0] && toMin(b.to) <= sp[1]; });
    save(sp[1] >= 1440 ? '出勤時間を変更しました（' + late(sp[0]) + '～' + late(sp[1]) + '）' : '出勤時間を変更しました');
  });

  document.addEventListener('submit', function (ev) {
    if (ev.target.id === 'estForm') {
      ev.preventDefault();
      var ef = new FormData(ev.target);
      var body = { mail: String(ef.get('mail')).trim(), password: String(ef.get('password')), auto: ef.get('auto') === 'on' };
      if (!body.mail) return toast('メールアドレスを入力してください', true);
      if (!body.password && !EST.hasPassword) return toast('パスワードを入力してください', true);
      api('PUT', '/api/estama', body).then(function (j) { EST = j; return estSync(); }).catch(fail);
      return;
    }
    if (ev.target.id !== 'shopForm') return;
    ev.preventDefault();
    var fd = new FormData(ev.target), s = DATA.shop;
    var lines = function (k) { return String(fd.get(k)).split('\n').map(function (x) { return x.trim(); }).filter(Boolean); };
    var ft = String(fd.get('freeFrom')).trim(), tt = String(fd.get('freeTo')).trim();
    if (!/^\d{1,2}:\d{2}$/.test(ft) || !/^\d{1,2}:\d{2}$/.test(tt) || toMin(tt) <= toMin(ft)) return toast('フリーの選べる時間は 10:00 や 30:00 の形で、終了を開始より後にしてください', true);
    if (!/^0\d{9,10}$/.test(String(fd.get('tel')).trim())) return toast('電話番号をハイフンなしで入力してください', true);
    if (!String(fd.get('brand')).trim()) return toast('屋号を入力してください', true);
    var rooms = lines('rooms').filter(function (x, i, a) { return a.indexOf(x) === i; });
    if (rooms.some(function (x) { return x.length > 10; })) return toast('ルームの番号・記号は10文字以内にしてください', true);
    ['brand', 'kana', 'branch', 'en', 'lead', 'hours', 'tel', 'recruit', 'freeHours', 'freeNote'].forEach(function (k) { s[k] = String(fd.get(k)).trim(); });
    s.name = fullName(s);
    s.access = lines('access'); s.pay = lines('pay'); s.freeFrom = ft; s.freeTo = tt;
    s.rooms = rooms;
    var nt = String(fd.get('notice')).replace(/\r/g, '').trim();
    s.notice = nt === DEFAULT_NOTICE ? '' : nt;
    var nc = String(fd.get('noticeCast')).replace(/\r/g, '').trim();
    s.noticeCast = nc === DEFAULT_NOTICE_CAST ? '' : nc;
    var bn = fd.getAll('bname'), bc = fd.getAll('bcolor'), seen = {};
    s.badges = bn.map(function (n, i) { return { name: String(n).trim(), color: String(bc[i]) }; }).filter(function (b) { return b.name && !seen[b.name] && (seen[b.name] = 1); });
    var keep = s.badges.map(function (b) { return b.name; });
    DATA.girls.forEach(function (g) { if (g.badges) { g.badges = g.badges.filter(function (n) { return keep.indexOf(n) >= 0; }); if (!g.badges.length) delete g.badges; } });
    s.tierOn = fd.get('tierOn') === 'on';
    s.tierGold = Number(fd.get('tierGold')) || 20; s.tierRed = Number(fd.get('tierRed')) || 10; s.tierBlue = Number(fd.get('tierBlue')) || 5;
    save('店舗情報を保存しました');
  });

  /* ---------- ログイン・ご契約（有効期限のお知らせ） ---------- */
  var LIC = null, timer = null, WDAY = ['日', '月', '火', '水', '木', '金', '土'];
  var jpDate = function (s) { var p = s.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]); return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日（' + WDAY[d.getDay()] + '）'; };
  function showLogin() {
    clearInterval(timer); timer = null; DATA = null; LIC = null;
    if ($('dlg').open) $('dlg').close();
    if ($('lic').open) $('lic').close();
    if ($('msg').open) $('msg').close();
    $('tabs').hidden = true; $('licBar').hidden = true; $('btnAccount').hidden = true; $('btnLogout').hidden = true; $('btnMsg').hidden = true;
    $('view').innerHTML = '<form class="login" id="loginForm"><p class="login__sys">予約王 メンエス</p><h1>店舗管理画面にログイン</h1><p>発行されたログインIDとパスワードを入力してください。</p>' +
      '<div class="f"><label for="lgId">ログインID</label><input type="text" id="lgId" name="loginId" autocomplete="username" autocapitalize="off" required></div>' +
      '<div class="f"><label for="lgPw">パスワード</label><input type="password" id="lgPw" name="password" autocomplete="current-password" required></div>' +
      '<button type="submit" class="btn">ログイン</button></form>';
  }
  function licText(l) {
    var left = l.daysLeft === 0 ? '本日まで' : 'あと' + l.daysLeft + '日';
    if (!l.expiresAt && l.state !== 'suspended') return { bar: '', title: 'ご契約の内容', lead: 'ご利用期限はありません（無期限）。' };
    if (l.state === 'suspended') return { bar: 'ご利用を停止しています。予約サイトは表示されていません。', title: 'ご利用を停止しています', lead: '現在、このサービスのご利用を停止しています。予約サイトは表示されず、新しいご予約も受け付けていません。再開をご希望の場合は、販売元までご連絡ください。' };
    if (l.state === 'expired') return { bar: 'ご利用期限（' + jpDate(l.expiresAt) + '）を過ぎています。予約サイトは表示されていません。', title: 'ご利用期限が切れています', lead: 'ご利用期限は ' + jpDate(l.expiresAt) + ' まででした。現在、予約サイトは表示されず、新しいご予約も受け付けていません。更新のお手続きが確認でき次第、再開されます。' };
    if (l.state === 'soon') return { bar: 'ご利用期限は ' + jpDate(l.expiresAt) + ' までです（' + left + '）。', title: 'ご利用期限が近づいています', lead: 'ご利用期限は ' + jpDate(l.expiresAt) + ' までです（' + left + '）。期限を過ぎると予約サイトが表示されなくなります。お早めに更新のお手続きをお願いします。' };
    return { bar: '', title: 'ご契約の内容', lead: 'ご利用期限は ' + jpDate(l.expiresAt) + ' までです（' + left + '）。' };
  }
  function openLic(account) {
    var l = LIC, t = licText(l);
    $('licTitle').textContent = account ? 'ご契約とパスワード' : t.title;
    $('licBody').innerHTML = '<p class="lic__lead">' + esc(t.lead) + '</p><dl class="lic__kv">' +
      '<dt>ご利用期限</dt><dd class="num">' + (l.expiresAt ? jpDate(l.expiresAt) : 'なし（無期限）') + '</dd>' +
      (l.fee ? '<dt>月額</dt><dd class="num">￥' + yen(l.fee) + '</dd>' : '') +
      (l.seller ? '<dt>販売元</dt><dd>' + esc(l.seller) + '</dd>' : '') + '</dl>' +
      (l.bank ? '<p class="lic__h">お支払い・お問い合わせ</p><p class="lic__bank">' + esc(l.bank) + '</p>' : '') +
      (account ? '<form id="pwForm" class="lic__pw"><p class="lic__h">パスワードの変更</p><p class="lic__id">ログインID：' + esc(l.loginId) + '</p>' +
        '<div class="f"><label for="pwNow">今のパスワード</label><input type="password" id="pwNow" name="current" autocomplete="current-password" required></div>' +
        '<div class="f"><label for="pwNew">新しいパスワード（8文字以上）</label><input type="password" id="pwNew" name="password" autocomplete="new-password" minlength="8" required></div>' +
        '<button type="submit" class="btn btn--line" style="width:100%;height:44px">パスワードを変更する</button></form>' : '');
    if (!$('lic').open) $('lic').showModal();
  }
  // 契約の状態を読んで、帯とポップアップを出す。期限が近いときのポップアップは1日1回、期限切れ・停止中は開くたびに出す
  function loadLic(popup) {
    return api('GET', '/api/license').then(function (l) {
      LIC = l;
      var t = licText(l), bar = $('licBar');
      bar.hidden = !t.bar; bar.textContent = t.bar; bar.className = 'lic lic--' + l.state;
      if (!popup || l.state === 'active') return;
      var key = 'yoyaku.licSeen.' + location.pathname, stamp = l.state + ':' + today;
      var seen = ''; try { seen = localStorage.getItem(key) || ''; } catch (e) {}
      if (l.state === 'soon' && seen === stamp) return;
      try { localStorage.setItem(key, stamp); } catch (e) {}
      openLic(false);
    });
  }
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-lic]'); if (!b) return;
    var act = b.dataset.lic;
    if (act === 'close') $('lic').close();
    else if (act === 'msg') openMsg();
    else if (act === 'msg-close') $('msg').close();
    else if (act === 'account' || act === 'bar') { if (LIC) openLic(act === 'account'); }
    else if (act === 'logout') fetch('../api/logout', { method: 'POST' }).then(showLogin, showLogin);
  });
  document.addEventListener('submit', function (ev) {
    var f = ev.target;
    if (f.id === 'loginForm') {
      ev.preventDefault();
      var fd = new FormData(f);
      api('POST', '/api/login', { loginId: fd.get('loginId'), password: fd.get('password') }).then(start).catch(fail);
    } else if (f.id === 'msgForm') {
      ev.preventDefault();
      var text = $('msgText').value;
      api('POST', '/api/messages', { text: text }).then(function (j) { $('msgText').value = ''; MSG = j.messages; drawMsg(); }).catch(fail);
    } else if (f.id === 'pwForm') {
      ev.preventDefault();
      var pd = new FormData(f);
      api('POST', '/api/password', { current: pd.get('current'), password: pd.get('password') }).then(function () { $('lic').close(); toast('パスワードを変更しました'); }).catch(fail);
    }
  });

  /* ---------- 販売元へのお問い合わせ（メッセージ） ---------- */
  var MSG = [], msgUnread = 0;
  var msgTime = function (s) { var d = new Date(s), p = function (n) { return (n < 10 ? '0' : '') + n; }; return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + d.getHours() + ':' + p(d.getMinutes()); };
  function drawMsg() {
    var box = $('msgList');
    box.innerHTML = MSG.length ? MSG.map(function (x) {
      var me = x.from === 'shop';
      return '<div class="msg ' + (me ? 'msg--me' : 'msg--them') + '"><p class="msg__text">' + esc(x.text) + '</p><p class="msg__meta">' + (me ? '' : '販売元　') + msgTime(x.at) + (me && x.read ? '　既読' : '') + '</p></div>';
    }).join('') : '<p class="msg__empty">ご不明な点やご要望があれば、こちらからお送りください。<br>販売元からの返信もこの画面に届きます。</p>';
    box.scrollTop = box.scrollHeight;
  }
  function msgBadge(n) { msgUnread = n; $('msgBadge').hidden = !n; $('msgBadge').textContent = n; }
  function readMsg() { return api('POST', '/api/messages/read').then(function (j) { MSG = j.messages; msgBadge(0); }); }
  function loadMsg(quiet) {
    return api('GET', '/api/messages').then(function (j) {
      var more = j.unread > msgUnread;
      MSG = j.messages;
      if ($('msg').open) { drawMsg(); return j.unread ? readMsg() : null; }   // 開いている間に届いた返信は、その場で既読にする
      msgBadge(j.unread);
      if (quiet && more) toast('販売元からメッセージが届きました');
    });
  }
  function openMsg() {
    if (!$('msg').open) $('msg').showModal();
    drawMsg();
    loadMsg().then(function () { drawMsg(); return msgUnread ? readMsg() : null; }).catch(fail);
  }

  /* ---------- 起動 ---------- */
  function start() {
    return Promise.all([api('GET', '/api/data'), api('GET', '/api/reservations')]).then(function (r) {
      DATA = r[0]; RES = r[1]; $('tabs').hidden = false; badge(); render(); showBrand();
      loadEst().catch(function () {});
      if (!DEMO) {
        $('btnAccount').hidden = false; $('btnLogout').hidden = false; $('btnMsg').hidden = false;
        loadMsg().catch(function () {});
        loadLic(true).catch(function () {});
      }
      clearInterval(timer);
      timer = setInterval(function () {
        if (!$('dlg').open) loadRes(true).catch(function () {});
        if (!DEMO) loadMsg(true).catch(function () {});
      }, 30000);
    });
  }
  function startDemo() {
    DEMO = true;
    return new Promise(function (ok, ng) {
      var sc = document.createElement('script'); sc.src = '../js/data.js'; sc.onload = ok; sc.onerror = function () { ng(new Error('データを読み込めませんでした')); };
      document.head.appendChild(sc);
    }).then(function () {
      demoData = clone(window.DATA);
      if (localStorage.getItem(DEMO_KEY) === null) demoRes(sampleRes());   // 初めて開いたときは、見本の予約を入れておく
      var n = document.createElement('p'); n.className = 'demo';
      n.textContent = 'デモ表示です。ここでの変更は保存されず、予約サイトにも反映されません。予約タブには見本の予約と、このブラウザで予約サイトから入れた予約が表示されます。';
      document.body.insertBefore(n, $('tabs'));
      return start();
    });
  }
  // サーバーにつながればログインの確認へ。つながらない場所（GitHub Pages など）ではデモ表示
  fetch('../api/session').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
    .then(function (j) { return !j || typeof j.authed !== 'boolean' ? startDemo() : j.authed ? start() : showLogin(); })
    .catch(function (e) {
      $('view').innerHTML = '<p class="empty">管理画面を開けませんでした。<br><small>' + esc(e.message) + '</small></p>';
    });
})();
