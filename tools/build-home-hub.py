#!/usr/bin/env python3
"""首頁「聚落」區塊產生器（2026-11-04 v2，KK 裁示）。

官網只呈現聚落：不寫任何消費方式（價格、會員方案、低消、場地費），
像商場或遊樂園的官網那樣介紹進駐品牌，把人導到各品牌自己的官網。
日系質感：大量留白、明體、細線、方角；配色照 CIS（紙、墨；黃只當底色、每屏至多一次；
子品牌色只用在品牌標誌與色條，不和母品牌黃並置）。

產出：public/{,en/,ja/}index.html 的 HUB:START 到 HUB:END、頁首 metadata 和 JSON-LD。
改文案改這支再重跑，勿手改 HTML。公開頁只寫品牌不寫樓層（test-brand-copy 鎖定）。
"""
import json, pathlib, re, sys
from html import escape

ROOT = pathlib.Path(__file__).resolve().parent.parent / 'public'
A = '/cis/brands/assets'

# 子品牌固定順序（CIS）：在咖啡、三點水、等等空間、約書旅；start／end 為 0–33 時（27＝翌日 03:00）
BRANDS = [
    dict(id='cafe', slug='at-cafe', host='atcafe.emoji.tw', no='01', color='#984C37', zh='在咖啡', latin='at cafe',
         img='/brand-sites/assets/atcafe/latte-1080.webp', w=1080, h=1350, real=True, start=9, end=17.5),
    dict(id='bar', slug='3am', host='3am.emoji.tw', no='02', color='#6B8FAB', zh='三點水', latin='3AM',
         img='/assets/space/1f-night.jpg', w=1400, h=867, start=18, end=27),
    dict(id='stay', slug='stay-square', host='staysquare.emoji.tw', no='03', color='#2B4064', zh='等等空間', latin='Stay Square',
         img='/assets/space/staysquare-interior.jpg', w=1500, h=1000, real=True, start=9, end=33),   # 店內實拍（12/2 使用者提供 IMG_3028：會議桌＋屏風），不標示意圖
]

T = {
 'zh': dict(
  site='', hours_label='時間',
  kw='台灣人才聚落,Taiwan Talent Hub,emoji hub,言文字,在咖啡,三點水,等等空間,at cafe,3AM,Stay Square,台北車站,中正區,台北咖啡,日式簡餐,台北深夜食堂,台北深夜餐酒館,共享工作空間,社群活動,數位遊牧,遠端工作,新創,台灣數位遊牧者協會,TDNA',
  title='言文字｜台灣人才聚落 Taiwan Talent Hub — 台北車站旁的品牌聚落',
  desc='言文字｜台灣人才聚落在台北車站 Z10 出口斜對面。在咖啡、三點水、等等空間三個品牌各自經營、比鄰而居：咖啡、深夜食堂、工作與閱讀，還有社群活動與新創支援。',
  og_alt='言文字｜台北車站旁的人才聚落',
  ld_desc='言文字｜台灣人才聚落位於台北車站 Z10 出口斜對面，由在咖啡（at cafe）、三點水（3AM）與等等空間（Stay Square）組成；咖啡、深夜食堂、工作與閱讀各自經營、比鄰而居，並有社群活動與新創支援。',
  brand='<span class="keep">言文字｜台灣人才聚落</span> <span class="keep">Taiwan Talent Hub</span>',
  reserve='選店家預約', station='台北車站 Z10 出口斜對面', photo='在咖啡的吧台與靠牆座位',
  h1='生活，值得<span class="keep"><span class="swash">多寫一頁</span>。</span>',
  lead='台北車站旁的咖啡館、深夜食堂、<span class="keep">工作與閱讀空間</span>，各自獨立經營，聚在同一個街區。一杯咖啡、一場相遇、一段專注的時間。',
  dir_label='聚落案內', dir_sub='Directory',
  note='在城市裡，留一點空白給生活。',
  roles={'cafe': '日式簡餐與工作咖啡', 'bar': '深夜食堂與餐酒館', 'stay': '工作、閱讀與休息'},
  hours={'cafe': '09:00–17:30', 'bar': '18:00–翌日 03:00', 'stay': '24 小時'},
  copy={'cafe': '平日想帶筆電吃早午餐？店內有 Wi-Fi 和插座，每人點一杯飲料，平日不限時。', 'bar': '晚班車抵達後還能吃日式熱食。餐點最後點餐 02:00，飲品 02:30。', 'stay': '三樓開放區 Public Zone 有閣樓、貓咪房和電話亭。購買二樓專屬區 Private Zone 方案，同一時段兩區都能用。單次票 08:00 起至半夜 03:00 前入場，月票全天可進出。'},
  go='前往{name}官網', img_tag='示意圖',
  ten_eye='生活章節', ten_h='台北車站旁，吃飯、工作或等車',
  ten_p='每個品牌都有自己的官網，菜單與營業資訊請到各品牌網站查看；線上訂位只開放在咖啡、三點水。',
  day_eye='聚落的一日', day_h='從早上九點，<span class="keep">到凌晨三點以後。</span>',
  day_p='白天的咖啡、入夜的食堂、整天開著的工作與閱讀空間，輪流點亮這個街區。',
  tz='台北時間',
  idea_eye='聚落理念', idea_h='不只是空間，<span class="keep">是生活的下一頁。</span>',
  steps=[('相遇', '用餐、看書、工作時，坐在旁邊的可能是工程師、設計師、創業者或遠端工作者。'),
         ('合作', '社群小聚、講座與工作坊，讓剛認識的人有理由再聊一次。'),
         ('創業', '需要在台北落腳、找場域驗證或顧問時，聚落是第一站。')],
  more_eye='聚落裡的事', more_h='不只是店家，<span class="keep">也是一個社群。</span>',
  more=[('/events', '活動', 'Events', '講座、工作坊與社群小聚，在聚落裡輪番登場。'),
        ('/startup', '新創支援', 'Startup', '公司落地、場域驗證與顧問輔導，從這裡開始。'),
        ('/about', '關於聚落', 'About', '我們為什麼把不同的事業放在一起。')],
 ),
 'en': dict(
  site='/en', hours_label='Hours',
  kw='Taiwan Talent Hub,emoji hub,at cafe,3AM,Stay Square,Taipei Main Station,cafe Taipei,late-night diner Taipei,coworking Taipei,community events Taipei,digital nomad Taiwan,remote work Taipei,startup community Taipei,TDNA',
  title='emoji — Taiwan Talent Hub | A hub of brands by Taipei Main Station',
  desc='emoji — Taiwan Talent Hub sits across from Exit Z10 of Taipei Main Station. Three independently run brands side by side — at cafe, 3AM and Stay Square — plus community events and startup support.',
  og_alt='emoji — a talent hub by Taipei Main Station',
  ld_desc='emoji — Taiwan Talent Hub sits across from Exit Z10 of Taipei Main Station. It is a hub of three independently run brands — at cafe, 3AM and Stay Square — for coffee, late-night food, work and reading, with community events and startup support.',
  brand='emoji — Taiwan Talent Hub',
  reserve='Choose where to book', station='Taipei Main Station · Exit Z10', photo='The counter and seats inside at cafe',
  h1='Make room for <span class="keep"><span class="swash">everyday stories</span>.</span>',
  lead='A café, a late-night diner, and a work and reading space by Taipei Main Station, each run on its own, gathered on one block. A coffee, a meeting, a stretch of focused time.',
  dir_label='Directory', dir_sub='',
  note='Leave a little blank for living.',
  roles={'cafe': 'Laptop-friendly brunch café', 'bar': 'Late-night diner & bistro', 'stay': 'Work, read and take a break'},
  hours={'cafe': '09:00–17:30', 'bar': '18:00–03:00', 'stay': '24 hours'},
  copy={'cafe': 'Bring a laptop for brunch, Wi-Fi and power outlets. On weekdays, order one drink per person and stay until closing.', 'bar': 'Arriving after midnight? The Japanese kitchen takes orders until 2 am and drinks are available until 2:30 am.', 'stay': 'The 3F Public Zone has a loft, a cat room and phone booths. A 2F Private Zone pass covers both zones for the same period. Day pass entry runs from 8 am until 3 am. Monthly members have 24-hour access.'},
  go='Visit {name}', img_tag='Rendering',
  ten_eye='Chapters', ten_h='Where to eat or work near Taipei Main Station',
  ten_p='Each brand has its own website for menus and opening details. Online table bookings are for at cafe and 3AM only.',
  day_eye='A day at the hub', day_h='From 9 a.m. <span class="keep">to past 3 a.m.</span>',
  day_p='Coffee by day, a diner after dark, and work and reading spaces that stay open take turns lighting up the block.',
  tz='Taipei time',
  idea_eye='Our idea', idea_h='Not only rooms — <span class="keep">the next page of living.</span>',
  steps=[('Meet', 'Over a meal, a book or a laptop, the person next to you may be an engineer, designer, founder or remote worker.'),
         ('Collaborate', 'Meetups, talks and workshops give new acquaintances a reason to talk again.'),
         ('Build', 'Settling in Taipei, testing a product or looking for advice? The hub is your first stop.')],
  more_eye='Around the hub', more_h='More than shops — <span class="keep">a community.</span>',
  more=[('/en/events', 'Events', '', 'Talks, workshops and community meetups take turns at the hub.'),
        ('/en/startup', 'Startup support', '', 'Landing in Taipei, field tests and advice start here.'),
        ('/en/about', 'About the hub', '', 'Why we put different businesses under one idea.')],
 ),
 'ja': dict(
  site='/ja', hours_label='営業',
  kw='台湾タレントハブ,Taiwan Talent Hub,emoji hub,在咖啡,三點水,等等空間,at cafe,3AM,Stay Square,台北駅,台北 カフェ,深夜食堂 台北,台北 コワーキング,コミュニティ 台北,デジタルノマド 台湾,リモートワーク 台北,スタートアップ 台北,TDNA',
  title='言文字｜台湾タレントハブ — 台北駅そばのブランドの集落',
  desc='言文字｜台湾タレントハブは台北駅Z10出口の斜め向かい。在咖啡、三點水、等等空間の3ブランドがそれぞれ独立して営み、隣り合っています。コミュニティイベントやスタートアップ支援も。',
  og_alt='言文字｜台北駅そばの人材の集落',
  ld_desc='言文字｜台湾タレントハブは台北駅Z10出口の斜め向かいにある、在咖啡（at cafe）、三點水（3AM）、等等空間（Stay Square）の3ブランドからなる集落です。コーヒー、深夜食堂、仕事と読書をそれぞれが営み、コミュニティイベントやスタートアップ支援も行っています。',
  brand='言文字｜台湾タレントハブ',
  reserve='店を選んで予約', station='台北駅 Z10 出口の斜め向かい', photo='在咖啡のカウンターとテーブル席',
  h1='生活には、<span class="keep">もう<span class="swash">一ページ</span>を。</span>',
  lead='台北駅そばの喫茶、深夜食堂、仕事と読書の空間。それぞれが独立して営み、ひとつの街区に集まっています。一杯のコーヒー、ひとつの出会い、集中する時間。',
  dir_label='集落案内', dir_sub='Directory',
  note='街のなかに、暮らしの空白を残す。',
  roles={'cafe': '和定食とワーキングコーヒー', 'bar': '深夜食堂・ビストロ', 'stay': '仕事・読書・休憩'},
  hours={'cafe': '09:00〜17:30', 'bar': '18:00〜翌03:00', 'stay': '24時間'},
  copy={'cafe': 'ブランチも楽しめる電源カフェ。Wi-Fi完備。平日はお一人様ドリンク1杯で時間制限なし。', 'bar': '終電の後でも温かい和食を。料理のラストオーダーは翌2時、ドリンクは2時半です。', 'stay': '3階開放エリア Public Zoneにはロフト、猫の部屋、電話ブースがあります。2階専用エリア Private Zoneのプランなら、同じ時間帯に両エリアを利用できます。都度券の初回入場は朝8時から翌3時前まで。月額会員は24時間入退館可能です。'},
  go='{name}の公式サイトへ', img_tag='イメージ',
  ten_eye='生活の章', ten_h='一冊の手帳、<span class="keep">三つの章。</span>',
  ten_p='各ブランドにそれぞれの公式サイトがあります。メニューと営業情報は各サイトでご確認ください。オンライン席予約は在咖啡・三點水のみです。',
  day_eye='集落の一日', day_h='朝九時から、<span class="keep">深夜三時のその先まで。</span>',
  day_p='昼の喫茶、夜の食堂、一日中ひらいている仕事と読書の場所が、かわるがわる街区に灯をともします。',
  tz='台北時間',
  idea_eye='コンセプト', idea_h='空間だけではなく、<span class="keep">生活の次のページ。</span>',
  steps=[('出会う', '食事や読書、仕事の隣にいるのは、エンジニア、デザイナー、起業家、リモートワーカーかもしれません。'),
         ('協働する', '集まり、講座、ワークショップが、出会った人ともう一度話すきっかけになります。'),
         ('起業する', '台北での拠点、実証の場、相談相手を探すなら、ここが最初の一歩です。')],
  more_eye='集落のこと', more_h='お店の集まりであり、<span class="keep">ひとつのコミュニティ。</span>',
  more=[('/ja/events', 'イベント', 'Events', '講座、ワークショップ、コミュニティの集まりが、かわるがわる開かれます。'),
        ('/ja/startup', 'スタートアップ支援', 'Startup', '台北での立ち上げ、実証、相談はここから。'),
        ('/ja/about', '集落について', 'About', '異なる事業をひとつの場所に集めた理由。')],
 ),
}

ARROW = '<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M7 17 17 7M9 7h8v8"/></svg>'
AXIS = ((0, '09'), (3, '12'), (9, '18'), (13, '22'), (18, '03'), (24, '09'))


def brand_url(b, t):
    return f'https://{b["host"]}{t["site"]}'


def directory(t):
    rows = ''.join(
        f'<li><a href="#brand-{b["id"]}"><span class="vl-dir__no">{b["no"]}</span>'
        f'<b>{b["zh"]}<span lang="en">{b["latin"]}</span></b><small>{t["roles"][b["id"]]}</small>{ARROW}</a></li>'
        for b in BRANDS)
    sub = f'<span lang="en">{t["dir_sub"]}</span>' if t['dir_sub'] else ''
    return (f'<nav class="vl-dir" aria-label="{t["dir_label"]}"><p class="vl-dir__label">{t["dir_label"]}{sub}</p>'
            f'<ol>{rows}</ol></nav>')


def card(b, t, lang):
    n = b['latin'] if lang == 'en' else b['zh']
    url = brand_url(b, t)
    return (f'      <article class="vl-brand reveal" id="brand-{b["id"]}">\n'
            f'        <a class="vl-brand__media" href="{url}" tabindex="-1" aria-hidden="true"><img src="{b["img"]}" alt="" width="{b["w"]}" height="{b["h"]}" loading="lazy" decoding="async">{'' if b.get('real') else f'<span class="vl-brand__tag">{t["img_tag"]}</span>'}</a>\n'
            f'        <div class="vl-brand__body"><img class="vl-brand__logo" src="{A}/{b["slug"]}/preview/logo-01.webp" alt="{b["zh"]} {b["latin"]}" loading="lazy" decoding="async">'
            f'<p class="vl-brand__meta"><span class="vl-brand__no">{b["no"]}</span><span>{t["roles"][b["id"]]}</span></p>'
            f'<h3>{b["zh"]}<span lang="en">{b["latin"]}</span></h3><p class="vl-brand__copy">{t["copy"][b["id"]]}</p>'
            f'<dl><dt>{t["hours_label"]}</dt><dd>{t["hours"][b["id"]]}</dd></dl>'
            f'<a class="vl-brand__go" href="{url}" data-cta="home-brand-{b["id"]}"><span>{t["go"].format(name=n)}<small>{b["host"]}</small></span>{ARROW}</a></div>\n'
            f'      </article>\n')


def day(t):
    ticks = ''.join(f'<span style="--h:{h}">{a}</span>' for h, a in AXIS)
    rows = ''.join(
        f'<li style="--brand:{b["color"]};--s:{b["start"] - 9};--e:{b["end"] - 9}"><b>{b["zh"]}<span lang="en">{b["latin"]}</span></b>'
        f'<span class="vl-day__track" aria-hidden="true"><i></i></span><small>{t["hours"][b["id"]]}</small></li>'
        for b in BRANDS)
    return (f'<div class="vl-day reveal"><div class="vl-day__axis" aria-hidden="true">{ticks}</div><ol>{rows}</ol>'
            f'<p class="vl-day__tz">{t["tz"]}</p></div>')


def block(t, lang):
    steps = ''.join(f'<li><b>{a}</b><span>{b}</span></li>' for a, b in t['steps'])
    more = ''.join(f'<a class="vl-more__item" href="{h}">' + (f'<span class="vl-more__en" lang="en">{e}</span>' if e else '')
                   + f'<b>{a}</b><span>{d}</span>{ARROW}</a>' for h, a, e, d in t['more'])
    guides = f'''<section class="vl-more" id="guides">
  <div class="wrap">
    <div class="vl-head"><span class="vl-eye">English guides</span><h2>Plan your stop at Taipei Main Station</h2></div>
    <div class="vl-more__grid">
      <a class="vl-more__item" href="/en/guides/cafes-for-work"><b>Find a laptop seat</b><span>Compare Wi-Fi, outlets and weekday seating near Exit Z10.</span>{ARROW}</a>
      <a class="vl-more__item" href="/en/guides/breakfast"><b>Plan breakfast</b><span>Choose a takeaway or sit down for a brunch set from 09:00.</span>{ARROW}</a>
      <a class="vl-more__item" href="/en/guides/between-trains"><b>Make a connection</b><span>Match the length of your stop to a café, a desk or a late meal.</span>{ARROW}</a>
    </div>
  </div>
</section>

''' if lang == 'en' else ''
    cards = ''.join(card(b, t, lang) for b in BRANDS)
    eye = lambda s: f'<span class="vl-eye">{s}</span>'
    return f'''<!-- HUB:START 由 tools/build-home-hub.py 產生，勿手改 -->
<!-- ===== HERO：聚落 ===== -->
<section class="vl-hero" id="top">
  <div class="wrap vl-hero__grid">
    <div class="vl-hero__copy">
      <p class="vl-hero__brand">{t["brand"]}</p>
      <h1>{t["h1"]}</h1>
      <p class="vl-hero__lead">{t["lead"]}</p>
      <div class="vl-hero__actions">
        <a class="btn btn--solid" href="{t["site"]}/reserve" data-cta="home-reserve">{t["reserve"]}{ARROW}</a>
        <a class="vl-hero__loc" href="{t["site"]}/access"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.8"/></svg>{t["station"]}</a>
      </div>
    </div>
    <figure class="vl-hero__photo">
      <span class="cis-tape cis-tape--grid" aria-hidden="true"></span>
      <img class="vl-hero__image" src="/assets/space/atcafe-interior-2.jpg" alt="{t["photo"]}" width="1500" height="1000" fetchpriority="high">
      <figcaption>{t["note"]}</figcaption>
      <img class="cis-stamp cis-stamp--seal" src="/cis/assets/moji/emoji-stamp.svg" alt="" width="96" height="96">
    </figure>
    {directory(t)}
  </div>
</section>

<!--FEATURED_EVENT-->
<!-- ===== 進駐品牌 ===== -->
<section class="vl-tenants" id="brands">
  <div class="wrap">
    <div class="vl-head reveal">{eye(t["ten_eye"])}<h2>{t["ten_h"]}</h2><p>{t["ten_p"]}</p></div>
    <div class="vl-brands">
{cards}    </div>
  </div>
</section>

<!-- ===== 聚落的一日 ===== -->
<section class="vl-dayband" id="day">
  <div class="wrap">
    <div class="vl-head reveal">{eye(t["day_eye"])}<h2>{t["day_h"]}</h2><p>{t["day_p"]}</p></div>
    {day(t)}
  </div>
</section>

{guides}<!-- ===== 聚落理念 ===== -->
<section class="vl-idea" id="idea">
  <div class="wrap">
    <div class="vl-head reveal">{eye(t["idea_eye"])}<h2>{t["idea_h"]}</h2></div>
    <ol class="vl-idea__steps reveal">{steps}</ol>
  </div>
</section>

<!-- ===== 聚落裡的事 ===== -->
<section class="vl-more" id="community">
  <div class="wrap">
    <div class="vl-head reveal">{eye(t["more_eye"])}<h2>{t["more_h"]}</h2></div>
    <div class="vl-more__grid reveal">{more}</div>
  </div>
</section>
<!-- HUB:END -->

'''


def head_meta(s, t):
    def sub(pattern, value):
        nonlocal s
        s, n = re.subn(pattern, lambda m: m.group(1) + escape(value, quote=True) + m.group(2), s, count=1)
        assert n == 1, pattern
    sub(r'(<title>)[^<]*(</title>)', t['title'])
    sub(r'(<meta name="keywords" content=")[^"]*(")', t['kw'])
    sub(r'(<meta name="description" content=")[^"]*(")', t['desc'])
    sub(r'(<meta property="og:title" content=")[^"]*(")', t['title'])
    sub(r'(<meta property="og:description" content=")[^"]*(")', t['desc'])
    sub(r'(<meta property="og:image:alt" content=")[^"]*(")', t['og_alt'])
    sub(r'(<meta name="twitter:title" content=")[^"]*(")', t['title'])
    sub(r'(<meta name="twitter:description" content=")[^"]*(")', t['desc'])
    return s


def time_of_day(hour):
    minutes = round(hour * 60) % (24 * 60)
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


def json_ld(s, t):
    m = re.search(r'(<script type="application/ld\+json">)(.*?)(</script>)', s, flags=re.S)
    data = json.loads(m.group(2))
    graph = []
    for node in data['@graph']:
        if node.get('@type') == 'FAQPage':
            continue  # 舊 FAQ 含價格與會籍；官網不再寫消費方式
        for k in ('makesOffer', 'priceRange', 'currenciesAccepted'):
            node.pop(k, None)
        if 'description' in node:
            node['description'] = t['ld_desc']
        if 'Organization' in (node.get('@type') or []):
            node['subOrganization'] = [{'@type': 'LocalBusiness', 'name': f'{b["zh"]} {b["latin"]}', 'url': brand_url(b, t)} for b in BRANDS]
        for hours in node.get('openingHoursSpecification', []):
            if hours.get('name') == '在咖啡（at cafe）':
                cafe = BRANDS[0]
                hours.update(opens=time_of_day(cafe['start']), closes=time_of_day(cafe['end']))
        if 'dateModified' in node:
            node['dateModified'] = '2026-12-17'
        graph.append(node)
    data['@graph'] = graph
    return s[:m.start(2)] + '\n' + json.dumps(data, ensure_ascii=False, indent=2) + '\n' + s[m.end(2):]


def main():
    for lang, rel in (('zh', 'index.html'), ('en', 'en/index.html'), ('ja', 'ja/index.html')):
        p = ROOT / rel
        s = p.read_text(encoding='utf-8')
        t = T[lang]
        a = s.index('<!-- HUB:START')
        b = s.index('<!-- HUB:END -->', a) + len('<!-- HUB:END -->')
        # 近期活動（#news，伺服器端渲染）移到首屏之後、品牌介紹之前：限時活動不能埋在第 7 屏（2026-12-27 人設模擬審查）
        nm = re.search(r'\n*(<!-- =+ [^\n]*-->\n)?<section id="news"[\s\S]*?</section>\n*', s)
        assert nm, rel
        # 緊接 hero，CIS「黃每屏至多一次」：近況標題不再用 swash（h1 已用）
        news = re.sub(r'<span class="swash">([^<]*)</span>', r'\1', nm.group(0).strip())
        s = s[:nm.start()] + '\n\n' + s[nm.end():]
        a = s.index('<!-- HUB:START')
        b = s.index('<!-- HUB:END -->', a) + len('<!-- HUB:END -->')
        hub = block(t, lang).rstrip().replace('<!--FEATURED_EVENT-->', '<!--FEATURED_EVENT-->\n' + news, 1)
        s = s[:a] + hub + s[b:]
        s = head_meta(s, t)
        s = json_ld(s, t)
        if '/hub.css' not in s:
            s = s.replace('<link rel="stylesheet" href="/nav.css">', '<link rel="stylesheet" href="/nav.css">\n<link rel="stylesheet" href="/hub.css">', 1)
        p.write_text(s, encoding='utf-8')
        print('ok', rel)


if __name__ == '__main__':
    sys.exit(main())
