#!/usr/bin/env python3
# 導入店舗向け 設定手順書（manual/店舗向け設定手順書.html）を作る。
# 使い方: python3 manual/build.py  →  HTML を作成。PDF は Chrome で印刷して作る（README 参照）。
import html, os

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '店舗向け設定手順書.html')

def esc(s): return html.escape(s, quote=False)

def fig(name, cap):
    return f'<figure><img src="img/{name}" alt="{esc(cap)}"><figcaption>{esc(cap)}</figcaption></figure>'

def steps(items):
    return '<ol class="steps">' + ''.join(f'<li>{i}</li>' for i in items) + '</ol>'

def note(t, kind=''):
    return f'<p class="note {kind}">{t}</p>'

def sec(no, title, lead, body, figs):
    figs_html = ''.join(fig(n, c) for n, c in figs)
    cls = 'sec two' if len(figs) == 2 else 'sec'
    return (f'<section class="{cls}"><header><span class="no">{no}</span><h2>{esc(title)}</h2></header>'
            f'<div class="cols"><div class="txt"><p class="lead">{lead}</p>{body}</div><div class="figs">{figs_html}</div></div></section>')

S = []

S.append(sec('01', '管理画面にログインする',
  'お店の内容を登録・変更する画面です。スマホでもパソコンでも使えます。',
  steps([
    '販売元から届いた<b>管理画面のアドレス</b>を開きます。<span class="ex">例：https://yoyakuou.com/s/お店のID/admin/</span>',
    '<b>ログインID</b>と<b>パスワード</b>を入力します。',
    '「<b>ログイン</b>」を押します。',
  ]) + note('スマホの場合は、開いた画面を「ホーム画面に追加」しておくと、次からすぐ開けます。')
     + note('パスワードを続けて何度も間違えると、しばらくログインできなくなります。10分ほど待ってからやり直してください。', 'warn'),
  [('01-login.jpg', 'ログイン画面')]))

S.append(sec('02', '最初にパスワードを変更する',
  '届いたパスワードは仮のものです。最初にお店だけが知っているものへ変更してください。',
  steps([
    '画面右上の「<b>ご契約</b>」を押します。',
    '「今のパスワード」に、届いたパスワードを入力します。',
    '「新しいパスワード」に、新しいものを入力します（<b>8文字以上</b>）。',
    '「<b>パスワードを変更する</b>」を押します。',
  ]) + note('この画面では、ご利用期限・月額・お支払い方法の案内も確認できます。')
     + note('パスワードを忘れたときは、販売元へご連絡ください。新しいものを再発行します。'),
  [('13-contract.jpg', '「ご契約」を押すと開く画面')]))

S.append(sec('03', '店舗情報を登録する',
  '予約サイトに表示されるお店の情報です。下のタブ「<b>店舗情報</b>」を開きます。',
  steps([
    '<b>屋号・よみ・店舗名・英字表記</b>を入力します。予約サイトの左上やタイトルに使われます。',
    '<b>トップ写真</b>の「ファイルを選択」から写真を選びます。選ぶとすぐに差し替わります（縦長の写真がきれいに収まります）。',
    '<b>紹介文・アクセス・営業時間・お支払い方法</b>を入力します。アクセスとお支払い方法は、1行に1つずつ書きます。',
    '<b>電話番号</b>をハイフンなしで入力します。予約サイトの「電話する」ボタンに使われます。<span class="ex">例：0991234567</span>',
    '<b>フリー（指名なし）</b>の受付時間を入力します。深夜は24時を超えた数字で書きます。<span class="ex">例：翌6時 → 30:00</span>',
    '<b>ルーム</b>を1行に1つずつ入力します。<span class="ex">例：A、B、C</span>',
    'いちばん下の「<b>店舗情報を保存する</b>」を押します。',
  ]) + note('「予約案内の定型文」は、予約が入ったときにお客様やセラピストへ送る文章のひな形です。あとから書き換えられます。')
     + note('ルームはお店の中で使う呼び方です。お客様には表示されません。'),
  [('02-shop.jpg', '「店舗情報」タブ')]))

S.append(sec('04', 'コースを登録する',
  'お客様が予約のときに選ぶコースです。下のタブ「<b>コース</b>」を開きます。',
  steps([
    '右上の「<b>新しく追加</b>」を押します。',
    '<b>コース名</b>を入力します。<span class="ex">例：90分コース</span>',
    '<b>時間（分）</b>と<b>料金（円）</b>を数字で入力します。<span class="ex">例：90 と 14000</span>',
    '必要なら<b>説明</b>を入力します。',
    '「<b>保存する</b>」を押します。',
  ]) + note('直したいときは、コースの右にある「編集」を押します。予約サイトには、この画面と同じ順番で並びます。'),
  [('03-course-add.jpg', '「新しく追加」を押した画面')]))

S.append(sec('05', 'セラピストを登録する',
  '在籍しているセラピストを登録します。下のタブ「<b>セラピスト</b>」を開きます。',
  steps([
    '右上の「<b>新しく追加</b>」を押します。',
    '<b>写真</b>を選び、<b>名前</b>と<b>年齢</b>を入力します。',
    '新人の場合は「<b>NEW（新人）マークを付ける</b>」にチェックを入れます。最終日を入れると、その日を過ぎたら自動で消えます。',
    '必要なら「<b>コースの上限</b>」と「<b>予約と予約の間</b>」を選びます。<span class="ex">例：90分まで／15分あける</span>',
    '「<b>保存する</b>」を押します。',
  ]) + note('一覧の ▲▼ で並び順を変えられます。予約サイトの「在籍セラピスト」は、この順に並びます。')
     + note('写真は JPEG・PNG・WebP が使えます。'),
  [('04-therapists.jpg', '「セラピスト」タブ'), ('05-therapist-edit.jpg', '追加・編集の画面')]))

S.append(sec('06', '出勤を登録する',
  '出勤を入れた日だけ、そのセラピストが予約サイトに表示されます。下のタブ「<b>出勤</b>」を開きます。',
  steps([
    '上に並んだ<b>日付</b>から、登録したい日を押します。',
    '画面の下にある「<b>出勤を追加</b>」で、セラピストと時間を選びます。<span class="ex">例：あおい　12:00〜20:00</span>',
    '「<b>追加する</b>」を押します。',
    '時間を直したいときは、一覧の時間をそのまま変更します（自動で保存されます）。',
  ]) + note('<b>満員御礼</b>：その日は予約を受け付けません。<br><b>＋ 休憩・中抜け</b>：その時間だけ選べなくなります。<br><b>外す</b>：その日の出勤を取り消します。')
     + note('深夜まで出勤のときは、終了にそのまま 2:00 などを入れます（例：20:00 ～ 2:00）。翌日の時間として登録され、終了の横に「翌日」と出ます。'),
  [('06-shift.jpg', '「出勤」タブ'), ('06-shift-add.jpg', '下にある「出勤を追加」')]))

S.append(sec('07', '予約サイトを確認する',
  '登録が終わったら、お客様に見える画面を確認します。',
  steps([
    '管理画面の右上「<b>予約サイトを見る</b>」を押します。',
    '店名・写真・営業時間・電話番号が正しいか確認します。',
    '「本日の出勤」に、出勤を入れたセラピストが出ているか確認します。',
    'セラピストを押して、日にち・開始時間・コースが選べるか確認します。',
  ]) + note('問題がなければ、<b>予約サイトのアドレス</b>をホームページやSNSに貼ってご案内ください。<span class="ex">例：https://yoyakuou.com/s/お店のID/</span>'),
  [('15-site-list.jpg', '予約サイト（出勤の一覧）'), ('16-site-reserve.jpg', 'セラピストを押した画面')]))

S.append(sec('08', '予約が入ったら',
  '予約サイトから予約が入ると、下のタブ「<b>予約</b>」に数字が付きます。画面は30秒ごとに自動で新しくなります。',
  steps([
    'タブ「<b>予約</b>」を開き、「<b>新規</b>」の予約を確認します。',
    '受ける場合は「<b>確定する</b>」を押します。その時間は、予約サイトで選べなくなります。',
    '受けられない場合は「<b>キャンセルにする</b>」を押します。',
    '必要なら<b>ルーム</b>を選びます。',
    '「<b>案内文</b>」を押すと、予約内容の入った文章が出ます。「コピーする」または「SMS で開く」で、お客様やセラピストへ送ります。',
  ]) + note('案内文は自動では送信されません。内容を確認してから、お店で送ってください。', 'warn')
     + note('電話番号を押すと、そのまま電話をかけられます（スマホの場合）。'),
  [('08-reservations.jpg', '「予約」タブ'), ('09-guide-text.jpg', '「案内文」を押した画面')]))

S.append(sec('09', '電話で受けた予約を入れる',
  '電話やLINEで受けた予約も登録しておくと、その時間が予約サイトで選べなくなり、重なりを防げます。',
  steps([
    'タブ「<b>予約</b>」の右上「<b>手動で予約を入れる</b>」を押します。',
    '<b>セラピスト・日付・開始・コース</b>を選びます。',
    '<b>お名前</b>を入力します。電話番号は分かるときだけで大丈夫です。',
    '「<b>予約を登録する</b>」を押します。',
  ]) + note('手動で入れた予約は、はじめから「確定」の状態で入ります。'),
  [('10-manual-reserve.jpg', '「手動で予約を入れる」画面')]))

S.append(sec('10', 'エステ魂と連携する（使うお店だけ）',
  'エステ魂の出勤表を読み込んで、予約サイトの出勤と空き状況に反映できます。使わないお店は、この設定は不要です。',
  steps([
    '下のタブ「<b>エステ魂</b>」を開きます。',
    'エステ魂の<b>メールアドレス</b>と<b>パスワード</b>を入力します。',
    '「<b>10分ごとに自動で取り込む</b>」がオンになっていることを確認します。',
    '「<b>保存して今すぐ取り込む</b>」を押します。',
  ]) + note('エステ魂の内容は読むだけで、書き換えません。')
     + note('名前が同じセラピストは自動でつながります。つながったセラピストの出勤は、エステ魂の内容で上書きされます。', 'warn'),
  [('17-estama.jpg', '「エステ魂」タブ')]))

S.append(sec('11', '販売元に問い合わせる',
  '使い方が分からないときや、ご要望があるときは、管理画面からメッセージを送れます。',
  steps([
    '画面右上の「<b>お問い合わせ</b>」を押します。',
    '下の欄に内容を入力します。',
    '「<b>送信</b>」を押します。',
  ]) + note('返信が届くと、「お問い合わせ」の横に赤い数字が付きます。押すと返信を読めます。'),
  [('11-inquiry.jpg', '「お問い合わせ」を押した画面')]))

S.append(sec('12', 'ご利用期限と更新',
  'ご利用期限が近づくと、管理画面を開いたときにお知らせが出ます。',
  steps([
    'お知らせに書かれた<b>ご利用期限</b>と<b>お支払い方法</b>を確認します。',
    '期限までにお支払いをお願いします。',
    '販売元で入金を確認すると、ご利用期限が延長されます。',
  ]) + note('期限を過ぎると、予約サイトは「ただいまご利用いただけません」という表示になり、予約を受けられなくなります。管理画面にはログインできます。', 'warn')
     + note('入金の確認後、予約サイトは元どおり表示されます。登録した内容は消えません。'),
  [('12-expiry-popup.jpg', '期限が近づいたときのお知らせ')]))

FLOW = [('01', 'ログイン'), ('02', 'パスワード変更'), ('03', '店舗情報'), ('04', 'コース'), ('05', 'セラピスト'), ('06', '出勤'), ('07', '予約サイトを確認')]

FAQ = [
  ('ログインできません', 'ログインIDとパスワードに、余分な空白や全角文字が入っていないか確認してください。何度も間違えたあとは、10分ほど待ってからやり直してください。分からないときは販売元へご連絡ください。'),
  ('予約サイトにセラピストが出てきません', 'タブ「出勤」で、その日に出勤が入っているか確認してください。出勤のない日は表示されません。'),
  ('予約サイトで時間が選べません', 'すでに確定した予約がある時間、休憩・中抜けの時間、「満員御礼」の日は選べません。'),
  ('予約サイトが「ただいまご利用いただけません」と表示されます', 'ご利用期限が過ぎているか、一時停止中です。管理画面の「ご契約」で期限を確認し、販売元へご連絡ください。'),
  ('写真を変えたのに変わりません', '画面を再読み込みしてください。スマホの場合は、いちど画面を閉じて開き直してください。'),
  ('間違えて予約を確定・キャンセルしました', 'タブ「予約」の上にある「確定」「キャンセル」を押すと、その予約が出てきます。「新規に戻す」「確定する」「キャンセルにする」のボタンで直せます。'),
]

CSS = r'''
@page { size: A4; margin: 14mm 14mm 15mm; }
* { box-sizing: border-box; margin: 0; padding: 0; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font-family: "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Noto Sans JP", sans-serif; color: #2a2326; font-size: 10.2pt; line-height: 1.75; background: #fff; }
.page { max-width: 182mm; margin: 0 auto; }
b { font-weight: 700; }
.cover { height: 266mm; display: flex; flex-direction: column; break-after: page; }
.cover__top { border-top: 3px solid #c93f73; padding-top: 9mm; }
.cover__brand { font-size: 11pt; letter-spacing: .14em; color: #c93f73; font-weight: 700; }
.cover h1 { font-family: "Hiragino Mincho ProN", "Yu Mincho", serif; font-weight: 600; font-size: 31pt; line-height: 1.35; margin-top: 30mm; letter-spacing: .04em; }
.cover__sub { margin-top: 5mm; font-size: 12pt; color: #6d6166; }
.cover__box { margin-top: auto; border: 1px solid #e3d3d9; border-radius: 8px; padding: 6mm 7mm 5mm; }
.cover__box h3 { font-size: 10.5pt; margin-bottom: 3mm; }
.cover__box table { width: 100%; border-collapse: collapse; }
.cover__box th { width: 34mm; text-align: left; font-weight: 400; color: #6d6166; font-size: 9.2pt; padding: 3.2mm 0; border-bottom: 1px solid #eee3e7; vertical-align: bottom; }
.cover__box td { border-bottom: 1px solid #eee3e7; padding: 3.2mm 0; font-size: 9.6pt; color: #9a8d92; }
.cover__box p { margin-top: 3.5mm; font-size: 8.6pt; color: #8a7d82; }
.cover__foot { margin-top: 7mm; font-size: 8.6pt; color: #8a7d82; display: flex; justify-content: space-between; }
.intro { }
h2.big { font-family: "Hiragino Mincho ProN", "Yu Mincho", serif; font-weight: 600; font-size: 17pt; letter-spacing: .05em; margin-bottom: 4mm; padding-bottom: 2.5mm; border-bottom: 1px solid #e3d3d9; }
.intro p { margin-bottom: 3mm; }
.kv { margin: 4mm 0 7mm; border: 1px solid #e3d3d9; border-radius: 8px; overflow: hidden; }
.kv div { display: grid; grid-template-columns: 54mm 1fr; border-bottom: 1px solid #eee3e7; }
.kv div:last-child { border-bottom: 0; }
.kv dt { background: #fbf3f6; padding: 3mm 4mm; font-weight: 700; font-size: 9.6pt; }
.kv dd { padding: 3mm 4mm; font-size: 9.6pt; }
.kv small { display: block; color: #8a7d82; font-size: 8.6pt; }
.flow { display: flex; flex-wrap: wrap; gap: 2.2mm; margin: 4mm 0 7mm; list-style: none; }
.flow li { display: flex; align-items: center; gap: 2mm; border: 1px solid #e3d3d9; border-radius: 99px; padding: 1.6mm 4mm 1.6mm 1.8mm; font-size: 9.4pt; font-weight: 700; }
.flow i { font-style: normal; display: inline-flex; width: 6.4mm; height: 6.4mm; border-radius: 50%; background: #c93f73; color: #fff; font-size: 8pt; align-items: center; justify-content: center; }
.toc { columns: 2; column-gap: 10mm; list-style: none; margin-top: 3mm; }
.toc li { display: flex; gap: 3mm; padding: 1.7mm 0; border-bottom: 1px dotted #dccdd3; break-inside: avoid; font-size: 9.8pt; }
.toc span { color: #c93f73; font-weight: 700; font-variant-numeric: tabular-nums; }
.part { font-size: 9pt; letter-spacing: .12em; color: #c93f73; font-weight: 700; margin: 0 0 0; break-before: page; }
.sec { break-inside: avoid; padding: 5mm 0 5mm; border-bottom: 1px solid #eee3e7; }
.sec header { display: flex; align-items: baseline; gap: 4mm; margin-bottom: 3mm; }
.sec .no { font-family: "Hiragino Mincho ProN", serif; font-size: 20pt; color: #c93f73; line-height: 1; font-variant-numeric: tabular-nums; }
.sec h2 { font-size: 14pt; font-weight: 700; letter-spacing: .02em; }
.cols { display: grid; grid-template-columns: 1fr 49mm; gap: 8mm; align-items: start; }
.sec.two .cols { grid-template-columns: 1fr 92mm; gap: 6mm; }
.figs { display: flex; gap: 4mm; }
figure { flex: 1; min-width: 0; }
figure img { display: block; width: 100%; border: 1px solid #d9cbd1; border-radius: 10px; }
.sec.two figure img { border-radius: 8px; }
figcaption { margin-top: 1.6mm; font-size: 8pt; color: #8a7d82; text-align: center; line-height: 1.4; }
.lead { color: #5b5055; margin-bottom: 3mm; }
.steps { list-style: none; counter-reset: s; margin-bottom: 3mm; }
.steps li { counter-increment: s; position: relative; padding: 0 0 2.3mm 9mm; }
.steps li::before { content: counter(s); position: absolute; left: 0; top: .6mm; width: 6mm; height: 6mm; border-radius: 50%; background: #2a2326; color: #fff; font-size: 8.4pt; font-weight: 700; display: flex; align-items: center; justify-content: center; line-height: 1; }
.ex { display: block; color: #8a7d82; font-size: 8.8pt; }
.note { font-size: 9pt; line-height: 1.65; padding: 2mm 3.2mm; background: #fbf3f6; border-radius: 5px; margin-top: 1.8mm; color: #4d4247; }
.note.warn { background: #fdf5df; color: #5d4a12; }
.faq { break-before: page; }
.faq dl { margin-top: 2mm; }
.faq div { break-inside: avoid; padding: 3.6mm 0; border-bottom: 1px solid #eee3e7; }
.faq dt { font-weight: 700; padding-left: 8mm; position: relative; }
.faq dt::before { content: "Q"; position: absolute; left: 0; color: #c93f73; font-family: "Hiragino Mincho ProN", serif; font-size: 12pt; top: -.5mm; }
.faq dd { padding-left: 8mm; color: #4d4247; margin-top: .8mm; }
.end { margin-top: 8mm; font-size: 9pt; color: #8a7d82; }
@media screen { body { background: #f3eef0; } .page { background: #fff; padding: 14mm; margin: 8mm auto; box-shadow: 0 1px 6px rgba(0,0,0,.08); max-width: 210mm; } .cover { height: auto; min-height: 240mm; } }
'''

def build():
    setup = ''.join(S[:7]); daily = ''.join(S[7:])
    flow = ''.join(f'<li><i>{n}</i>{esc(t)}</li>' for n, t in FLOW)
    titles = ['管理画面にログインする', '最初にパスワードを変更する', '店舗情報を登録する', 'コースを登録する', 'セラピストを登録する', '出勤を登録する', '予約サイトを確認する',
              '予約が入ったら', '電話で受けた予約を入れる', 'エステ魂と連携する（使うお店だけ）', '販売元に問い合わせる', 'ご利用期限と更新']
    toc = ''.join(f'<li><span>{i+1:02d}</span>{esc(t)}</li>' for i, t in enumerate(titles)) + '<li><span>Q&amp;A</span>困ったときは</li>'
    faq = ''.join(f'<div><dt>{esc(q)}</dt><dd>{esc(a)}</dd></div>' for q, a in FAQ)
    doc = f'''<!DOCTYPE html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>予約王 メンエス｜導入店舗向け 設定手順書</title><style>{CSS}</style></head><body><div class="page">

<div class="cover">
  <div class="cover__top"><p class="cover__brand">予約王 メンエス</p></div>
  <h1>導入店舗向け<br>設定手順書</h1>
  <p class="cover__sub">ログインから予約の受付まで、画面の順にご案内します。</p>
  <div class="cover__box">
    <h3>お店のご利用情報</h3>
    <table>
      <tr><th>店舗名</th><td></td></tr>
      <tr><th>予約サイト</th><td>https://yoyakuou.com/s/　　　　　　　　/</td></tr>
      <tr><th>管理画面</th><td>https://yoyakuou.com/s/　　　　　　　　/admin/</td></tr>
      <tr><th>ログインID</th><td></td></tr>
    </table>
    <p>パスワードは、この手順書には書かずに別でお知らせします。はじめてログインしたあと、必ず変更してください。</p>
  </div>
  <div class="cover__foot"><span>この手順書の画面は見本です。お店の名前や内容に置き換わって表示されます。</span><span>2026年12月版</span></div>
</div>

<div class="intro">
  <h2 class="big">はじめに</h2>
  <p>「予約王 メンエス」は、お店専用の<b>予約サイト</b>と、その内容を登録・変更する<b>管理画面</b>のセットです。お客様は予約サイトから、セラピスト・日にち・時間・コースを選んで予約できます。</p>
  <dl class="kv">
    <div><dt>予約サイト</dt><dd>お客様が見る画面です。<small>ホームページやSNSに貼ってご案内するアドレスです。</small></dd></div>
    <div><dt>管理画面</dt><dd>お店の方だけが使う画面です。<small>予約サイトのアドレスの最後に admin/ を付けたものです。ログインが必要です。</small></dd></div>
    <div><dt>ログインID・パスワード</dt><dd>管理画面に入るときに使います。<small>販売元からお知らせします。</small></dd></div>
  </dl>
  <h2 class="big">最初の設定の流れ</h2>
  <p>次の順に進めると、予約を受けられる状態になります。目安は30分ほどです。</p>
  <ol class="flow">{flow}</ol>
  <h2 class="big">もくじ</h2>
  <ol class="toc">{toc}</ol>
</div>

<p class="part">最初の設定</p>
{setup}
<p class="part">毎日の使い方</p>
{daily}

<div class="faq">
  <h2 class="big">困ったときは</h2>
  <dl>{faq}</dl>
  <p class="end">解決しないときは、管理画面右上の「お問い合わせ」から販売元へご連絡ください。</p>
</div>

</div></body></html>'''
    open(OUT, 'w', encoding='utf-8').write(doc)
    print('wrote', OUT)

if __name__ == '__main__':
    build()
