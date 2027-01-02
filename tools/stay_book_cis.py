"""等等空間 /book（CIS 版）：以已核准的 CIS 首頁（stay-square-cis.html）與 /venue（stay-square-venue-cis.html）為母版組出預約頁，
頁首、頁尾、登入框、方案卡與包場規則都直接取自這兩頁，文案與價格只維護一份；舊版 bs 版型（stay-square.css）不再用於等等空間。
build-brand-sites.py 的 page_booking('stay-square') 呼叫 build(lang, out_dir)。"""
import re

HOST = 'https://staysquare.emoji.tw'

TXT = {
    'zh': dict(title='線上預約｜等等空間 Stay Square', kicker='Booking ・ 線上預約', h1='線上預約', h1sub='等等空間 Stay&nbsp;Square',
               lead='買個人共享座位方案，或包下區域辦活動。方案線上付款後，可全天到三樓自助機掃會員 QR Code 入場。包場線上查空檔、算好總價，先付 50% 訂金。',
               desc='等等空間線上預約：買單日或月租的個人共享座位方案，或包下大廳、通廊、候車室、天橋辦活動。線上查空檔、看到總價再付款。台北車站旁。',
               plan_btn='買方案', venue_btn='包場預約', meta_plan='方案 <b>NT$250</b>／6 小時起', meta_venue='包場 <b>NT$1,200</b>／3 小時起（含場地佈置與復原）',
               venue_h2='包場：整區租下來辦活動', book='查空檔並預約', zones='看五個區域', img_alt='等等空間實景：長桌與和紙屏風'),
    'en': dict(title='Book online | Stay Square', kicker='Booking ・ Book online', h1='Book online', h1sub='Stay&nbsp;Square',
               lead='Buy a personal shared-seat plan, or hire an area for your event. Pay online and scan your member QR code at the 24-hour self-service kiosk on 3F. For venue hire, check availability, see the total and pay a 50% deposit online.',
               desc='Book Stay Square online: buy a day pass or monthly shared-seat plan, or hire the Concourse, Passage, Waiting Room or Skybridge for events. Check availability and see the total before paying. Near Taipei Main Station.',
               plan_btn='Buy a plan', venue_btn='Book a venue', meta_plan='Plans from <b>NT$250</b> / 6 hours', meta_venue='Venue hire from <b>NT$1,200</b> / 3 hours (including setup and restoration)',
               venue_h2='Venue hire: rent an entire area for events', book='Check availability and book', zones='View the five areas', img_alt='Stay Square interior: long table and paper screens'),
    'ja': dict(title='オンライン予約｜等等空間 Stay Square', kicker='Booking ・ オンライン予約', h1='オンライン予約', h1sub='等等空間 Stay&nbsp;Square',
               lead='個人用の共有席プランの購入、またはエリアを貸切ってイベントを。プランはオンライン決済後、24時間いつでも3階のセルフ端末で会員QRコードをスキャンして入場できます。貸切はオンラインで空き状況と合計金額を確認し、50%の予約金を支払います。',
               desc='等等空間のオンライン予約：1日または月額の共有席プランの購入、コンコース・通路・待合室・スカイブリッジの貸切。空き状況と合計金額を確認してから支払い。台北駅近く。',
               plan_btn='プランを購入', venue_btn='貸切を予約', meta_plan='プラン <b>NT$250</b>／6時間から', meta_venue='貸切 <b>NT$1,200</b>／3時間から（会場設営・原状回復を含む）',
               venue_h2='貸切：エリアごと借りてイベントを', book='空き状況を確認して予約', zones='5つのエリアを見る', img_alt='等等空間実景：長テーブルと和紙屏風'),
}


def _pre(lang):
    return '' if lang == 'zh' else '/' + lang


def _one(pat, s, what):
    m = re.search(pat, s, re.S)
    if not m:
        raise SystemExit(f'stay_book_cis: 母版找不到 {what}')
    return m


def build(lang, out_dir):
    d = out_dir if lang == 'zh' else out_dir / lang
    home_src = (d / 'stay-square-cis.html').read_text(encoding='utf-8')
    venue_src = (d / 'stay-square-venue-cis.html').read_text(encoding='utf-8')
    x, pre = TXT[lang], _pre(lang)
    home = pre or '/'
    venue = pre + '/venue'
    url = HOST + pre + '/book'
    urls = {'zh-Hant': HOST + '/book', 'en': HOST + '/en/book', 'ja': HOST + '/ja/book', 'x-default': HOST + '/book'}

    # ---- <head>：沿用首頁，換成本頁的 title／description／canonical／hreflang／og，加載包場樣式（.ss-tips／.ss-ask）
    head = _one(r'^.*?</head>', home_src, 'head').group(0)
    head = re.sub(r'<title>.*?</title>', f'<title>{x["title"]}</title>', head)
    for k in ('name="description"', 'property="og:description"'):
        head = re.sub(rf'<meta {k} content="[^"]*">', f'<meta {k} content="{x["desc"]}">', head)
    head = re.sub(r'<meta property="og:title" content="[^"]*">', f'<meta property="og:title" content="{x["title"]}">', head)
    head = re.sub(r'<link rel="canonical" href="[^"]*">', f'<link rel="canonical" href="{url}">', head)
    head = re.sub(r'<meta property="og:url" content="[^"]*">', f'<meta property="og:url" content="{url}">', head)
    for hl, u in urls.items():
        head = re.sub(rf'<link rel="alternate" hreflang="{hl}" href="[^"]*">', f'<link rel="alternate" hreflang="{hl}" href="{u}">', head)
    head = head.replace('<link rel="stylesheet" href="/brand-sites/stay-square-cis.css">',
                        '<link rel="stylesheet" href="/brand-sites/stay-square-cis.css">\n<link rel="stylesheet" href="/brand-sites/stay-square-cis-book.css">', 1)

    # ---- body 開頭（吉祥物 symbol、skip link）＋頁首
    body_top = _one(r'<body class="ss">.*?</header>', home_src, 'header').group(0)
    body_top = body_top.replace('<body class="ss">', '<body class="ss ss-bookpage">', 1)

    def relink(s):
        s = re.sub(r'href="#(about|spaces|membership|access)"', lambda m: f'href="{home}#{m.group(1)}"' if pre else f'href="/#{m.group(1)}"', s)
        s = re.sub(r'href="#venue"', f'href="{venue}"', s)
        s = re.sub(r'href="/venue(#[\w-]+)?"', lambda m: f'href="{venue}{m.group(1) or ""}"', s)
        for hl, u in (('', HOST + '/'), ('/en', HOST + '/en'), ('/ja', HOST + '/ja')):
            s = s.replace(f'href="{u}"', f'href="{HOST}{hl}/book"')
        return s

    body_top = relink(body_top)
    body_top = body_top.replace(f'<a href="{pre}/book">', f'<a href="{pre}/book" aria-current="page">')
    body_top = re.sub(r'(<a class="ss-btn ss-btn--primary ss-btn--sm" href=")[^"]*(">)[^<]*', rf'\g<1>#plan\g<2>{x["plan_btn"]}', body_top)

    # ---- 方案：直接取首頁 #membership（方案卡、購買鈕、登入狀態，stay-square-shop.js 依 data-plan／data-sq-* 運作）
    plan = _one(r'<section class="ss-section" id="membership">.*?</section>', home_src, '#membership').group(0)
    plan = plan.replace('id="membership"', 'id="plan"', 1).replace('<span class="ss-note" style="margin:0">', '<span class="ss-note">')
    plan = relink(plan)

    # ---- 包場：首頁摘要文案＋區域，/venue 的規則（訂金、超時、場勘、取消）與聯絡框
    vsec = _one(r'<section class="ss-section ss-section--tint" id="venue">.*?</section>', home_src, '#venue').group(0)
    vlead = _one(r'<p style="color:var\(--ink-soft\)">(.*?)</p>', vsec, '包場摘要').group(1)
    areas = relink(_one(r'<div class="ss-venue__areas">.*?</div>', vsec, '區域').group(0))
    tips = _one(r'<ul class="ss-tips">.*?</ul>', venue_src, '包場規則').group(0)
    ask = _one(r'<aside class="ss-ask">.*?</aside>', venue_src, '聯絡框').group(0)
    venue_html = (f'<section class="ss-section ss-section--tint" id="venue">\n  <div class="ss-wrap">\n'
                  f'    <div class="ss-section__head"><div><span class="ss-chip ss-chip--plan">Venue</span><h2>{x["venue_h2"]}</h2><p>{vlead}</p></div></div>\n'
                  f'    {areas}\n'
                  f'    <div class="ss-hero__acts"><a class="ss-btn ss-btn--primary" href="{venue}#book">{x["book"]}</a><a class="ss-btn ss-btn--outline" href="{venue}#zones">{x["zones"]}</a></div>\n'
                  f'    {tips}\n  </div>\n</section>\n')

    hero = (f'<section class="ss-wrap ss-hero ss-vhero">\n  <div>\n'
            f'    <span class="ss-kicker">{x["kicker"]}</span>\n'
            f'    <h1>{x["h1"]}<br><small class="ss-h1sub">{x["h1sub"]}</small></h1>\n'
            f'    <p>{x["lead"]}</p>\n'
            f'    <div class="ss-hero__acts"><a class="ss-btn ss-btn--primary" href="#plan">{x["plan_btn"]}</a><a class="ss-btn ss-btn--outline" href="#venue">{x["venue_btn"]}</a></div>\n'
            f'    <div class="ss-hero__meta"><span>{x["meta_plan"]}</span><span>{x["meta_venue"]}</span></div>\n'
            f'  </div>\n'
            f'  <figure class="ss-frame"><img src="/brand-sites/assets/stay/real-shoji.webp" srcset="/brand-sites/assets/stay/real-shoji-800.webp 800w, /brand-sites/assets/stay/real-shoji.webp 1448w" sizes="(max-width: 900px) 100vw, 50vw" alt="{x["img_alt"]}" width="1448" height="1086" fetchpriority="high"></figure>\n'
            f'</section>\n')

    main = (f'\n<main id="content">\n{hero}{plan}\n{venue_html}'
            f'<section class="ss-section">\n  <div class="ss-wrap">\n    {ask}\n  </div>\n</section>\n</main>\n')

    # ---- 頁尾、登入框、腳本：沿用首頁；拿掉首頁專用的 #book 轉址
    tail = _one(r'<footer class="ss-footer">.*$', home_src, 'footer').group(0)
    tail = re.sub(r'<script>\(function\(\)\{var h=location\.hash;if\(h==="#book".*?</script>\n', '', tail)
    tail = relink(tail)
    tail = re.sub(r'\n[ \t]*<div><h2>EMOJI</h2>.*?</div>', '', tail, count=1)  # 預約頁不連其他子品牌（KK 12/8 預約頁規則）
    tail = re.sub(r'(<nav class="ss-lang"[^>]*>)<a href="([^"]*)" aria-current="page">', r'\1<a href="\2" aria-current="page">', tail)

    return head + '\n' + body_top + main + '\n' + tail
