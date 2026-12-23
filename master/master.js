(function () {
  'use strict';

  var WD = ['日', '月', '火', '水', '木', '金', '土'];
  var ST = { active: '利用中', soon: '期限間近', expired: '期限切れ', suspended: '停止中' };
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  var yen = function (n) { return '￥' + Number(n || 0).toLocaleString('ja-JP'); };
  var parse = function (s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); };
  var iso = function (d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  var jp = function (s) { if (!s) return 'なし（無期限）'; var d = parse(s); return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日（' + WD[d.getDay()] + '）'; };
  var md = function (s) { if (!s) return 'なし'; var d = parse(s); return (d.getMonth() + 1) + '/' + d.getDate(); };
  function addMonths(s, n) {
    var d = parse(s), day = d.getDate(), t = new Date(d.getFullYear(), d.getMonth() + n, 1);
    t.setDate(Math.min(day, new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate()));
    return iso(t);
  }

  var S = null;                                   // { shops, settings, today }
  var ui = { tab: 'shops', month: iso(new Date()).slice(0, 7), filter: 'all' };
  var origin = location.origin;

  /* ---------- 通信 ---------- */
  function api(method, url, body) {
    return fetch('api/' + url, { method: method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (r.status === 401 && url !== 'login') { showLogin(false); throw new Error(j.error || 'ログインしてください'); }
          if (!r.ok) throw new Error(j.error || '通信に失敗しました（' + r.status + '）');
          return j;
        });
      });
  }
  var toastTimer;
  function toast(msg, bad) {
    var t = $('toast'); t.textContent = msg; t.className = 'toast is-on' + (bad ? ' is-bad' : '');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.className = 'toast'; }, bad ? 5000 : 2400);
  }
  function fail(e) { toast(e.message || 'エラーが発生しました', true); }
  function took(j, msg) { S = j; render(); if (msg) toast(j.note ? msg + ' ' + j.note : msg); return j; }
  function shopOf(slug) { return S.shops.filter(function (x) { return x.slug === slug; })[0]; }
  function siteUrl(s) { return origin + '/s/' + s.slug + '/'; }

  /* ---------- 画面 ---------- */
  function leftText(l) {
    if (l.daysLeft === null) return '';
    if (l.daysLeft < 0) return Math.abs(l.daysLeft) + '日超過';
    return l.daysLeft === 0 ? '本日まで' : 'あと' + l.daysLeft + '日';
  }
  function render() {
    $('tabs').hidden = false; $('btnLogout').hidden = false;
    $('topSeller').textContent = 'マスター管理' + (S.settings.seller ? '　' + S.settings.seller : '');
    var n = { active: 0, soon: 0, expired: 0, suspended: 0 };
    S.shops.forEach(function (s) { n[s.license.state]++; });
    var alert = n.soon + n.expired;
    $('badgeShops').hidden = !alert; $('badgeShops').textContent = alert;
    $('badgePay').hidden = true;
    badgeMsg();
    $('view').innerHTML = { shops: viewShops, pay: viewPay, msg: viewMsg, set: viewSet }[ui.tab](n);
    [].forEach.call(document.querySelectorAll('#tabs button'), function (b) { b.setAttribute('aria-current', b.dataset.tab === ui.tab); });
    if (ui.tab === 'set') loadBackups();
  }

  function viewShops(n) {
    var h = '<div class="h"><h1>店舗</h1><button type="button" class="btn" data-act="issue">店舗を発行する</button></div>' +
      '<div class="stats"><div class="stat"><span>利用中</span><b class="num">' + n.active + '<small>店</small></b></div>' +
      '<div class="stat' + (n.soon ? ' is-warn' : '') + '"><span>期限間近（' + S.settings.noticeDays + '日以内）</span><b class="num">' + n.soon + '<small>店</small></b></div>' +
      '<div class="stat' + (n.expired ? ' is-stop' : '') + '"><span>期限切れ</span><b class="num">' + n.expired + '<small>店</small></b></div>' +
      '<div class="stat"><span>停止中</span><b class="num">' + n.suspended + '<small>店</small></b></div></div>';
    if (!S.shops.length) return h + '<p class="empty">まだ店舗がありません。「店舗を発行する」から、予約サイトと店舗管理画面を作成してください。</p>';
    var order = { expired: 0, soon: 1, active: 2, suspended: 3 };
    return h + S.shops.slice().sort(function (a, b) { return order[a.license.state] - order[b.license.state] || ((a.expiresAt || '9999') < (b.expiresAt || '9999') ? -1 : 1); }).map(function (s) {
      var l = s.license, cls = l.state === 'expired' ? ' class="is-stop"' : l.state === 'soon' ? ' class="is-warn"' : '';
      var open = l.open ? '公開中' : l.state === 'expired' ? '非表示（期限切れ）' : '非表示（停止中）';
      return '<article class="card"><div class="sh__top"><p class="sh__name">' + esc(s.name) + '<small>' + esc(s.slug) + '</small></p><span class="st st--' + l.state + '">' + ST[l.state] + '</span></div><dl class="kv">' +
        '<dt>有効期限</dt><dd' + cls + '><span class="num">' + jp(s.expiresAt) + (leftText(l) ? '　' + leftText(l) : '') + '</span></dd>' +
        '<dt>予約サイト</dt><dd><span class="url"><a href="' + esc(siteUrl(s)) + '" target="_blank" rel="noopener">' + esc(siteUrl(s)) + '</a><button type="button" class="copy" data-copy="' + esc(siteUrl(s)) + '">コピー</button><span>' + open + '</span></span></dd>' +
        '<dt>店舗管理画面</dt><dd><span class="url"><a href="' + esc(siteUrl(s)) + 'admin/" target="_blank" rel="noopener">' + esc(siteUrl(s)) + 'admin/</a><button type="button" class="copy" data-copy="' + esc(siteUrl(s)) + 'admin/">コピー</button></span></dd>' +
        '<dt>ログインID</dt><dd>' + esc(s.loginId) + (s.hasPassword ? '' : '　<b style="color:var(--stop)">パスワード未発行</b>') + '</dd>' +
        '<dt>月額</dt><dd class="num">' + yen(s.fee) + '</dd>' +
        (s.contact || s.tel || s.mail ? '<dt>連絡先</dt><dd>' + esc([s.contact, s.tel, s.mail].filter(Boolean).join('　')) + '</dd>' : '') +
        (s.memo ? '<dt>メモ</dt><dd style="white-space:pre-wrap">' + esc(s.memo) + '</dd>' : '') +
        '</dl><div class="act"><button type="button" class="btn btn--s" data-act="pay" data-slug="' + s.slug + '">入金を記録</button>' +
        (s.suspended ? '<button type="button" class="btn btn--go btn--s" data-act="resume" data-slug="' + s.slug + '">再開する</button>'
          : '<button type="button" class="btn btn--danger btn--s" data-act="suspend" data-slug="' + s.slug + '">停止する</button>') +
        '<button type="button" class="btn btn--line btn--s" data-act="thread" data-slug="' + s.slug + '">メッセージ' + (s.msg.unread ? '<i class="n">' + s.msg.unread + '</i>' : '') + '</button>' +
        '<button type="button" class="btn btn--line btn--s" data-act="edit" data-slug="' + s.slug + '">編集</button>' +
        '<button type="button" class="btn btn--line btn--s" data-act="repass" data-slug="' + s.slug + '">パスワード' + (s.hasPassword ? '再発行' : '発行') + '</button></div></article>';
    }).join('');
  }

  function viewPay() {
    var mo = ui.month, d = parse(mo + '-01');
    var rows = S.shops.map(function (s) {
      var got = s.payments.filter(function (p) { return p.date.slice(0, 7) === mo; });
      return { s: s, sum: got.reduce(function (a, p) { return a + p.amount; }, 0), n: got.length };
    });
    var total = rows.reduce(function (a, r) { return a + r.sum; }, 0), unpaid = rows.filter(function (r) { return !r.n && !r.s.suspended; }).length;
    var h = '<div class="h"><h1>入金確認</h1><div class="month"><button type="button" class="btn btn--line btn--s" data-act="month" data-v="-1">前の月</button>' +
      '<input type="month" id="month" value="' + mo + '" aria-label="対象の月"><button type="button" class="btn btn--line btn--s" data-act="month" data-v="1">次の月</button></div></div>' +
      '<div class="stats"><div class="stat"><span>' + d.getFullYear() + '年' + (d.getMonth() + 1) + '月の入金</span><b class="num">' + yen(total) + '</b></div>' +
      '<div class="stat' + (unpaid ? ' is-stop' : '') + '"><span>この月に入金がない店舗</span><b class="num">' + unpaid + '<small>店</small></b></div>' +
      '<div class="stat"><span>月額の合計（停止中を除く）</span><b class="num">' + yen(S.shops.filter(function (s) { return !s.suspended; }).reduce(function (a, s) { return a + s.fee; }, 0)) + '</b></div>' +
      '<div class="stat"><span>店舗数</span><b class="num">' + S.shops.length + '<small>店</small></b></div></div>';
    if (!S.shops.length) return h + '<p class="empty">まだ店舗がありません。</p>';
    h += '<div class="wrap"><table class="tbl"><thead><tr><th>店舗</th><th>状態</th><th>有効期限</th><th class="r">月額</th><th class="r">この月の入金</th><th></th></tr></thead><tbody>' +
      rows.map(function (r) {
        var s = r.s, l = s.license;
        return '<tr><td><b>' + esc(s.name) + '</b><small>' + esc(s.slug) + '</small></td><td><span class="st st--' + l.state + '">' + ST[l.state] + '</span></td>' +
          '<td class="num">' + md(s.expiresAt) + '<small>' + leftText(l) + '</small></td><td class="r num">' + yen(s.fee) + '</td>' +
          '<td class="r num">' + (r.n ? '<span class="paid">入金済</span><small>' + yen(r.sum) + (r.n > 1 ? '（' + r.n + '件）' : '') + '</small>' : s.suspended ? '<small>停止中</small>' : '<span class="unpaid">未入金</span>') + '</td>' +
          '<td class="r"><button type="button" class="btn btn--s" data-act="pay" data-slug="' + s.slug + '">入金を記録</button></td></tr>';
      }).join('') + '</tbody></table></div>';

    var hist = [];
    S.shops.forEach(function (s) { s.payments.forEach(function (p) { if (p.date.slice(0, 7) === mo) hist.push({ s: s, p: p }); }); });
    hist.sort(function (a, b) { return a.p.date < b.p.date ? 1 : a.p.date > b.p.date ? -1 : (a.p.at < b.p.at ? 1 : -1); });
    h += '<h2 class="sub">入金の記録（' + d.getFullYear() + '年' + (d.getMonth() + 1) + '月）</h2>';
    if (!hist.length) return h + '<p class="empty">この月の入金はまだ記録されていません。</p>';
    return h + '<div class="wrap"><table class="tbl"><thead><tr><th>入金日</th><th>店舗</th><th class="r">金額</th><th>方法</th><th>有効期限</th><th></th></tr></thead><tbody>' +
      hist.map(function (x) {
        var p = x.p;
        return '<tr><td class="num">' + md(p.date) + '</td><td><b>' + esc(x.s.name) + '</b>' + (p.memo ? '<small>' + esc(p.memo) + '</small>' : '') + '</td><td class="r num">' + yen(p.amount) + '</td><td>' + esc(p.method) + '</td>' +
          '<td class="num">' + (!p.prevExpiry && !p.newExpiry ? 'なし<small>無期限' : md(p.prevExpiry) + ' → ' + md(p.newExpiry) + '<small>' + (p.months ? p.months + 'か月延長' : '延長なし')) + '</small></td>' +
          '<td class="r"><button type="button" class="btn btn--line btn--s" data-act="pay-del" data-slug="' + x.s.slug + '" data-id="' + p.id + '">取り消し</button></td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  /* メッセージ（店舗からのお問い合わせ） */
  var dt = function (s) { var d = new Date(s); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + d.getHours() + ':' + pad(d.getMinutes()); };
  function badgeMsg() {
    var n = S.shops.reduce(function (a, s) { return a + s.msg.unread; }, 0);
    $('badgeMsg').hidden = !n; $('badgeMsg').textContent = n;
  }
  function viewMsg() {
    var h = '<div class="h"><h1>メッセージ</h1></div><p class="lead">店舗管理画面の「お問い合わせ」から届いたメッセージです。店舗を選ぶと、やり取りの表示と返信ができます。</p>';
    if (!S.shops.length) return h + '<p class="empty">まだ店舗がありません。</p>';
    var list = S.shops.slice().sort(function (a, b) {
      return (b.msg.unread ? 1 : 0) - (a.msg.unread ? 1 : 0) || ((b.msg.last ? b.msg.last.at : '') > (a.msg.last ? a.msg.last.at : '') ? 1 : -1);
    });
    return h + '<div class="ml">' + list.map(function (s) {
      var l = s.msg.last;
      return '<button type="button" class="ml__row' + (s.msg.unread ? ' is-unread' : '') + '" data-act="thread" data-slug="' + s.slug + '">' +
        '<span class="ml__name">' + esc(s.name) + (s.msg.unread ? '<i class="n">' + s.msg.unread + '</i>' : '') + '</span>' +
        '<span class="ml__time num">' + (l ? dt(l.at) : '') + '</span>' +
        '<span class="ml__text">' + (l ? (l.from === 'master' ? '返信済み：' : '') + esc(l.text) : 'まだメッセージはありません') + '</span></button>';
    }).join('') + '</div>';
  }
  function threadHtml(list) {
    return list.length ? list.map(function (x) {
      var me = x.from === 'master';
      return '<div class="msg ' + (me ? 'msg--me' : 'msg--them') + '"><p class="msg__text">' + esc(x.text) + '</p><p class="msg__meta num">' + (me ? '' : '店舗　') + dt(x.at) + (me && x.read ? '　既読' : '') + '</p></div>';
    }).join('') : '<p class="msg__empty">まだメッセージはありません。<br>こちらから店舗へ送ることもできます。</p>';
  }
  var threadSlug = '';
  function drawThread(list) { var box = $('thread'); if (!box) return; box.innerHTML = threadHtml(list); box.scrollTop = box.scrollHeight; }
  function thread(slug) {
    var s = shopOf(slug);
    api('GET', 'shops/' + slug + '/messages').then(function (j) {
      S = j; render(); threadSlug = slug;
      openDlg(s.name + ' とのメッセージ', '<div class="thread" id="thread"></div>' +
        '<div class="f" style="margin:12px 0 0"><textarea id="f_text" name="text" maxlength="2000" placeholder="返信を入力してください" aria-label="返信" style="min-height:76px"></textarea></div>', {
          saveLabel: '送信する',
          save: function (fd) {
            return api('POST', 'shops/' + slug + '/messages', { text: fd.get('text') }).then(function (r) {
              S = r; render(); $('f_text').value = ''; drawThread(r.messages); toast('送信しました');
              return false;
            });
          }
        });
      drawThread(j.messages);
    }).catch(fail);
  }

  function field(k, label, v, o) {
    o = o || {};
    var hint = o.hint ? '<small>' + o.hint + '</small>' : '';
    if (o.type === 'textarea') return '<div class="f"><label for="f_' + k + '">' + label + '</label><textarea id="f_' + k + '" name="' + k + '">' + esc(v) + '</textarea>' + hint + '</div>';
    if (o.type === 'checkbox') return '<div class="f f--check"><label><input type="checkbox" name="' + k + '"' + (v ? ' checked' : '') + '>' + label + '</label>' + hint + '</div>';
    if (o.type === 'select') return '<div class="f"><label for="f_' + k + '">' + label + '</label><select id="f_' + k + '" name="' + k + '">' + o.options.map(function (x) { return '<option' + (x === v ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select>' + hint + '</div>';
    if (o.type === 'expiry') return '<div class="f"><label for="f_' + k + '">' + label + '</label><input id="f_' + k + '" name="' + k + '" type="date" value="' + esc(v || o.dflt) + '"' + (v ? '' : ' disabled') + '>' +
      '<label class="f__sub"><input type="checkbox" name="noExpiry" data-expiry="f_' + k + '"' + (v ? '' : ' checked') + '>有効期限なし（無期限）</label>' + hint + '</div>';
    return '<div class="f"><label for="f_' + k + '">' + label + '</label><input id="f_' + k + '" name="' + k + '" type="' + (o.type || 'text') + '" value="' + esc(v) + '"' +
      (o.type === 'number' ? ' inputmode="numeric" min="0"' : '') + (o.auto ? ' autocomplete="' + o.auto + '"' : ' autocomplete="off"') + (o.ph ? ' placeholder="' + esc(o.ph) + '"' : '') + '>' + hint + '</div>';
  }

  function viewSet() {
    var st = S.settings;
    return '<div class="h"><h1>設定</h1></div><form class="form" id="setForm">' +
      '<h2>契約の初期値</h2>' +
      '<div class="two">' + field('fee', '月額（円）', st.fee, { type: 'number', hint: '新しく発行する店舗の初期値です' }) +
      field('noticeDays', '期限のお知らせ（日前から）', st.noticeDays, { type: 'number', hint: '店舗管理画面にポップアップを出し始める日数' }) + '</div>' +
      '<h2>店舗管理画面に出す案内</h2>' +
      field('seller', '販売元の名前', st.seller, { hint: '例：〇〇合同会社　サポート窓口' }) +
      field('bank', 'お支払い方法・連絡先の案内文', st.bank, { type: 'textarea', hint: '期限のお知らせ・期限切れ・停止中のポップアップに表示されます（振込先、電話番号など）' }) +
      '<button type="submit" class="btn" style="height:46px;width:100%">設定を保存する</button></form>' +
      '<div class="form" style="margin-top:34px"><h2>バックアップ</h2><div id="bk"><p class="lead" style="margin:0">読み込んでいます…</p></div></div>' +
      '<form class="form" id="passForm" style="margin-top:34px"><h2>マスターのパスワード</h2>' +
      (S.envPassword ? '<p class="lead" style="margin:0">パスワードはサーバーの設定（MASTER_PASSWORD）で決められています。</p>'
        : field('current', '今のパスワード', '', { type: 'password', auto: 'current-password' }) + field('password', '新しいパスワード（8文字以上）', '', { type: 'password', auto: 'new-password' }) +
          '<button type="submit" class="btn btn--line" style="height:46px;width:100%">パスワードを変更する</button>') + '</form>';
  }

  /* バックアップ */
  var kb = function (n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; };
  function drawBackups(j) {
    var box = $('bk'); if (!box) return;
    var l = j.backups, last = l[0];
    box.innerHTML = '<p class="lead" style="margin:0 0 12px">店舗・契約・入金・予約・メッセージ・掲載内容を、1日1回自動で控えます（' + j.keep + '日分を保存）。' +
      '控えはサーバーの中に置かれるので、ときどき「ダウンロード」でパソコンにも保存してください。</p>' +
      '<dl class="kv" style="margin:0 0 14px"><dt>最後の控え</dt><dd class="num">' + (last ? dt(last.at) + '（' + kb(last.size) + '）' : 'まだありません') + '</dd>' +
      '<dt>保存中</dt><dd class="num">' + l.length + '日分' + (l.length ? '（' + md(l[l.length - 1].date) + ' 〜 ' + md(l[0].date) + '）' : '') + '</dd></dl>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn" href="api/backups/download">ダウンロード（写真も含む）</a>' +
      '<button type="button" class="btn btn--line" data-act="backup-now">今すぐ控えを作る</button></div>';
  }
  function loadBackups() { return api('GET', 'backups').then(drawBackups).catch(fail); }

  /* ---------- ログイン ---------- */
  function showLogin(setup, canSetup) {
    S = null; $('tabs').hidden = true; $('btnLogout').hidden = true;
    if ($('dlg').open) $('dlg').close();
    if (setup && !canSetup) { $('view').innerHTML = '<p class="empty">最初の設定がまだ終わっていません。<br>サーバーを動かしているパソコンでこの画面を開いて、マスターのパスワードを決めてください。</p>'; return; }
    $('view').innerHTML = '<form class="login" id="loginForm" data-setup="' + (setup ? 1 : 0) + '"><h1>' + (setup ? 'マスターのパスワードを決める' : '予約王 メンエス　マスター管理') + '</h1>' +
      '<p>' + (setup ? '最初の1回だけの設定です。8文字以上で決めてください。忘れると店舗の発行や入金の記録ができなくなります。' : '販売元の方だけが使う画面です。') + '</p>' +
      field('password', 'パスワード', '', { type: 'password', auto: setup ? 'new-password' : 'current-password' }) +
      '<button type="submit" class="btn">' + (setup ? 'この内容で始める' : 'ログイン') + '</button></form>';
    $('f_password').focus();
  }
  function load() { return api('GET', 'shops').then(function (j) { S = j; render(); }); }

  /* ---------- ダイアログ ---------- */
  var dlgSave = null, dlgDel = null;
  function openDlg(title, bodyHtml, o) {
    o = o || {};
    $('dlgTitle').textContent = title; $('dlgBody').innerHTML = bodyHtml;
    dlgSave = o.save || null; dlgDel = o.del || null;
    $('dlgFoot').innerHTML = (o.del ? '<button type="button" class="btn btn--danger" data-act="dlg-del">' + (o.delLabel || '削除') + '</button>' : '') +
      (o.save ? '<button type="submit" class="btn">' + (o.saveLabel || '保存する') + '</button>' : '<button type="button" class="btn" data-act="dlg-close">閉じる</button>');
    $('dlg').showModal();
  }
  function closeDlg() { if ($('dlg').open) $('dlg').close(); }
  $('dlgForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (!dlgSave) return closeDlg();
    var r; try { r = dlgSave(new FormData(ev.target)); } catch (e) { return fail(e); }
    Promise.resolve(r).then(function (ok) { if (ok !== false) closeDlg(); }).catch(fail);
  });

  function showIssued(j, title) {
    var s = shopOf(j.issued.slug);
    var text = '【' + s.name + ' 様】\n予約サイト\n' + siteUrl(s) + '\n\n店舗管理画面\n' + siteUrl(s) + 'admin/\nログインID：' + j.issued.loginId + '\nパスワード：' + j.issued.password + '\n\n有効期限：' + jp(s.expiresAt);
    openDlg(title, '<p class="lead" style="margin:0 0 12px">下の内容を店舗へお渡しください。</p><div class="issued" id="issuedText">' + esc(text) + '</div>' +
      '<p class="note">パスワードはこの画面を閉じると二度と表示されません。必ず控えてください。</p>' +
      '<button type="button" class="btn btn--line" style="width:100%;margin-top:12px" data-copy-el="issuedText">まとめてコピー</button>');
  }

  function issue() {
    openDlg('店舗を発行する', field('name', '店舗名', '', { ph: '例：男蜜 鹿児島店' }) +
      field('slug', 'URL名', '', { ph: '例：danmitsu-kagoshima', hint: '半角の英小文字・数字・ハイフンで 3〜30文字。予約サイトのURLとログインIDになります。あとから変更できません。' }) +
      '<div class="two">' + field('fee', '月額（円）', S.settings.fee, { type: 'number' }) + field('expiresAt', '有効期限', addMonths(S.today, 1), { type: 'expiry', dflt: addMonths(S.today, 1) }) + '</div>' +
      '<div class="two">' + field('contact', '担当者', '') + field('tel', '電話番号', '', { type: 'tel' }) + '</div>' +
      field('mail', 'メールアドレス', '', { type: 'email' }) + field('memo', 'メモ', '', { type: 'textarea' }), {
        saveLabel: '発行する',
        save: function (fd) {
          var b = {}; fd.forEach(function (v, k) { b[k] = String(v).trim(); });
          b.slug = b.slug.toLowerCase();
          if (fd.get('noExpiry') === 'on') b.expiresAt = '';
          delete b.noExpiry;
          return api('POST', 'shops', b).then(function (j) { took(j); setTimeout(function () { showIssued(j, '発行しました'); }, 0); return false; });
        }
      });
  }

  function edit(slug) {
    var s = shopOf(slug);
    openDlg(s.name + ' を編集', field('name', '店舗名', s.name) +
      field('loginId', 'ログインID', s.loginId, { hint: '半角英数字 3〜40文字' }) +
      '<div class="two">' + field('fee', '月額（円）', s.fee, { type: 'number' }) + field('expiresAt', '有効期限', s.expiresAt, { type: 'expiry', dflt: addMonths(S.today, 1), hint: 'この日まで利用できます' }) + '</div>' +
      '<div class="two">' + field('contact', '担当者', s.contact) + field('tel', '電話番号', s.tel, { type: 'tel' }) + '</div>' +
      field('mail', 'メールアドレス', s.mail, { type: 'email' }) + field('memo', 'メモ', s.memo, { type: 'textarea' }), {
        save: function (fd) {
          var b = {}; fd.forEach(function (v, k) { b[k] = String(v).trim(); });
          if (fd.get('noExpiry') === 'on') b.expiresAt = '';
          delete b.noExpiry;
          return api('PATCH', 'shops/' + slug, b).then(function (j) { took(j, '保存しました'); });
        },
        delLabel: '店舗を削除',
        del: function () {
          if (!confirm('「' + s.name + '」を削除します。予約サイトと店舗管理画面は開けなくなります。\n（データはサーバーの data/deleted フォルダに残ります）\nよろしいですか？')) return false;
          return api('DELETE', 'shops/' + slug).then(function (j) { took(j, '削除しました'); });
        }
      });
  }

  function pay(slug) {
    var s = shopOf(slug), base = s.expiresAt >= S.today ? s.expiresAt : S.today;
    var none = !s.expiresAt;
    openDlg(s.name + ' の入金を記録', '<p class="lead" style="margin:0 0 14px">いまの有効期限：<b class="num">' + jp(s.expiresAt) + '</b>' + (none ? '　入金を記録しても、期限なしのままです。' : '（' + leftText(s.license) + '）') + '</p>' +
      '<div class="two">' + field('date', '入金日', S.today, { type: 'date' }) + field('amount', '金額（円）', s.fee, { type: 'number' }) + '</div>' +
      (none ? field('method', '方法', '振込', { type: 'select', options: ['振込', '現金', 'その他'] })
        : '<div class="two">' + field('months', '延長する月数', 1, { type: 'number' }) + field('method', '方法', '振込', { type: 'select', options: ['振込', '現金', 'その他'] }) + '</div>') +
      (none ? '' : field('newExpiry', '新しい有効期限', addMonths(base, 1), { type: 'date', hint: s.expiresAt >= S.today ? 'いまの期限から延長します。日付は直接変更もできます。' : '期限が切れているため、今日から数えます。日付は直接変更もできます。' })) +
      (s.suspended ? field('resume', '停止を解除して再開する', true, { type: 'checkbox' }) : '') +
      field('memo', 'メモ', '', { hint: '例：12月分、振込名義 など' }), {
        saveLabel: '入金を記録する',
        save: function (fd) {
          var b = { date: fd.get('date'), amount: fd.get('amount'), months: none ? 0 : fd.get('months'), method: fd.get('method'), newExpiry: none ? '' : fd.get('newExpiry'), memo: fd.get('memo'), resume: fd.get('resume') === 'on' };
          if (b.amount === '') throw new Error('金額を入力してください');
          return api('POST', 'shops/' + slug + '/payments', b).then(function (j) { S = j; took(j, none ? '入金を記録しました（有効期限なし）' : '入金を記録しました。有効期限は ' + md(shopOf(slug).expiresAt) + ' までです'); });
        }
      });
    if (!none) $('f_months').addEventListener('input', function () {
      var n = Math.round(Number(this.value));
      if (n >= 0 && n <= 36) $('f_newExpiry').value = addMonths(base, n);
    });
  }

  /* ---------- 操作 ---------- */
  function copyText(text, el) {
    var done = function () { toast('コピーしました'); };
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(done, function () { toast('コピーできませんでした。選択してコピーしてください', true); });
    var r = document.createRange(); if (el) { r.selectNodeContents(el); var sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); }
    try { document.execCommand('copy'); done(); } catch (e) { toast('コピーできませんでした', true); }
  }

  $('tabs').addEventListener('click', function (ev) {
    var b = ev.target.closest('button'); if (!b || !S) return;
    ui.tab = b.dataset.tab; window.scrollTo(0, 0);
    load().catch(fail);
  });

  document.addEventListener('click', function (ev) {
    var c = ev.target.closest('[data-copy]');
    if (c) return copyText(c.dataset.copy);
    c = ev.target.closest('[data-copy-el]');
    if (c) return copyText($(c.dataset.copyEl).textContent, $(c.dataset.copyEl));
    var b = ev.target.closest('[data-act]'); if (!b) return;
    var act = b.dataset.act, slug = b.dataset.slug, s = slug && S && shopOf(slug);
    if (act === 'dlg-close') closeDlg();
    else if (act === 'dlg-del') Promise.resolve(dlgDel()).then(function (ok) { if (ok !== false) closeDlg(); }).catch(fail);
    else if (act === 'logout') api('POST', 'logout').then(function () { showLogin(false); }).catch(fail);
    else if (act === 'issue') issue();
    else if (act === 'edit') edit(slug);
    else if (act === 'backup-now') { b.disabled = true; api('POST', 'backups').then(function (j) { drawBackups(j); toast('控えを作りました'); }).catch(function (e) { b.disabled = false; fail(e); }); }
    else if (act === 'thread') thread(slug);
    else if (act === 'pay') pay(slug);
    else if (act === 'suspend') {
      if (!confirm('「' + s.name + '」を停止します。\n予約サイトは表示されなくなり、新しい予約も受け付けません。\n（店舗管理画面は開けますが、停止中のお知らせが出ます）\nよろしいですか？')) return;
      api('PATCH', 'shops/' + slug, { suspended: true }).then(function (j) { took(j, '停止しました。予約サイトは表示されません'); }).catch(fail);
    }
    else if (act === 'resume') {
      api('PATCH', 'shops/' + slug, { suspended: false }).then(function (j) {
        S = j;
        var l = shopOf(slug).license;
        took(j, l.open ? '再開しました。予約サイトが表示されます' : '停止は解除しましたが、有効期限が切れているため予約サイトは表示されません');
      }).catch(fail);
    }
    else if (act === 'repass') {
      if (s.hasPassword && !confirm('「' + s.name + '」のパスワードを作り直します。\nいまのパスワードは使えなくなり、ログイン中の画面もログアウトされます。\nよろしいですか？')) return;
      api('POST', 'shops/' + slug + '/password').then(function (j) { took(j); showIssued(j, 'パスワードを発行しました'); }).catch(fail);
    }
    else if (act === 'pay-del') {
      if (!confirm('この入金の記録を取り消します。\n最後に記録した入金の場合は、有効期限も元に戻ります。\nよろしいですか？')) return;
      api('DELETE', 'shops/' + slug + '/payments/' + b.dataset.id).then(function (j) { took(j, '取り消しました。'); }).catch(fail);
    }
    else if (act === 'month') {
      var d = parse(ui.month + '-01'); d.setMonth(d.getMonth() + Number(b.dataset.v));
      ui.month = iso(d).slice(0, 7); render();
    }
  });

  document.addEventListener('change', function (ev) {
    if (ev.target.dataset && ev.target.dataset.expiry) { $(ev.target.dataset.expiry).disabled = ev.target.checked; return; }
    if (ev.target.id === 'month' && ev.target.value) { ui.month = ev.target.value; render(); }
  });

  document.addEventListener('submit', function (ev) {
    var f = ev.target;
    if (f.id === 'loginForm') {
      ev.preventDefault();
      var setup = f.dataset.setup === '1';
      api('POST', setup ? 'setup' : 'login', { password: new FormData(f).get('password') }).then(load).catch(fail);
    } else if (f.id === 'setForm') {
      ev.preventDefault();
      var fd = new FormData(f);
      api('PUT', 'settings', { fee: fd.get('fee'), noticeDays: fd.get('noticeDays'), seller: fd.get('seller'), bank: fd.get('bank') }).then(function (j) { took(j, '設定を保存しました'); }).catch(fail);
    } else if (f.id === 'passForm') {
      ev.preventDefault();
      var pd = new FormData(f);
      api('POST', 'password', { current: pd.get('current'), password: pd.get('password') }).then(function () { f.reset(); toast('パスワードを変更しました'); }).catch(fail);
    }
  });

  // 1分ごとに新しいメッセージを確認する（入力中の画面は書き換えない）
  setInterval(function () {
    if (!S) return;
    var open = $('dlg').open;
    if (open && threadSlug && $('thread')) {
      return api('GET', 'shops/' + threadSlug + '/messages').then(function (j) { S = j; badgeMsg(); if ($('thread')) drawThread(j.messages); }).catch(function () {});
    }
    api('GET', 'shops').then(function (j) {
      var before = S.shops.reduce(function (a, s) { return a + s.msg.unread; }, 0), now = j.shops.reduce(function (a, s) { return a + s.msg.unread; }, 0);
      S = j;
      if (!open && ui.tab !== 'set') render(); else badgeMsg();
      if (now > before) toast('店舗からメッセージが届きました');
    }).catch(function () {});
  }, 60000);
  $('dlg').addEventListener('close', function () { threadSlug = ''; });

  /* ---------- 起動 ---------- */
  fetch('api/state').then(function (r) { return r.json(); }).then(function (j) {
    if (j.setup) return showLogin(true, j.canSetup);
    if (!j.authed) return showLogin(false);
    return load();
  }).catch(function () {
    $('view').innerHTML = '<p class="empty">マスター管理画面を開けませんでした。サーバー（node server.js）が動いているか確認してください。</p>';
  });
})();
