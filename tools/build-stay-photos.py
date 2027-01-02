"""等等空間「場地照片」頁 /photos、/en/photos、/ja/photos。

頁首頁尾沿用包場頁 stay-square-venue-cis.html（同語系），只換 <head> 與 <main>。
照片清單在 ZONES；新增照片時把檔名加進對應區域的 photos，重跑：
    python3 -I tools/build-stay-photos.py
"""
import html, pathlib, re

ROOT = pathlib.Path(__file__).resolve().parent.parent
BS = ROOT / 'public' / 'brand-sites'
HOST = 'https://staysquare.emoji.tw'
P = '/brand-sites/assets/stay/photo/'

# 區域順序＝分頁順序。photos：(檔名主幹, zh 說明, en 說明, ja 說明)；主幹需有 -800／-1200.webp
ZONES = [
    ('lobby', '等等大廳', 'Stay Concourse', '等等コンコース', [
        ('long-table', '沿窗長桌、屏風與大投影', 'Window-side long table, screens and large projector', '窓際の長テーブル、屏風と大型プロジェクター'),
        ('hall-stair', '挑高大廳與旋轉梯', 'High-ceilinged hall and spiral stair', '吹き抜けのホールとらせん階段'),
    ]),
    ('passage', '等等通廊', 'Stay Passage', '等等通廊', [
        ('long-hall', '木構屋頂下的長廊', 'Long hall under the timber roof', '木組み屋根の下の長い通路'),
    ]),
    ('waiting', '等等候車室', 'Stay Waiting Room', '等等待合室', [
        ('meeting', '會議桌與投影', 'Meeting table and projector', '会議テーブルとプロジェクター'),
    ]),
    ('skybridge', '等等天橋', 'Stay Skybridge', '等等スカイブリッジ', [
        ('tatami', '閣樓榻榻米與白磚牆投影幕', 'Loft tatami and projection on the white brick wall', 'ロフトの畳と白レンガ壁のスクリーン'),
    ]),
    ('assigned', '二樓專屬區 Private Zone', '2F Private Zone', '2階専用エリア Private Zone', [
        ('assigned-seat', '個人席內部，床墊、枕頭、床頭燈與插座', 'Inside a personal seat with a mattress, pillow, reading light and outlets', '個人席の内部。マット、枕、読書灯、コンセント'),
        ('assigned-row', '書牆下方的個人席與爬梯', 'Personal seats and ladder below the book wall', '本棚の下に並ぶ個人席とはしご'),
    ]),
    ('common', '三樓開放區 Public Zone', '3F Public Zone', '3階開放エリア Public Zone', [
        ('booth', '電話亭', 'Phone booth', '電話ブース'),
        ('bar', '自助吧', 'Self-service bar', 'セルフサービスバー'),
    ]),
    ('av', '視聽室', 'AV room', '視聴覚室', []),
]

T = {
    'zh': dict(lang='zh-Hant', ogl='zh_TW', pre='', nav='場地照片', title='場地照片｜等等空間 Stay Square',
               desc='等等空間各區實景照片：等等大廳、等等通廊、等等候車室、等等天橋、二樓專屬區 Private Zone、三樓開放區 Public Zone、視聽室。台北車站旁。',
               h1='場地照片', sub='依區域查看等等空間實景', lead='點上方分頁切換區域；每一區都有固定網址，可直接分享。照片皆為現場實拍。',
               all='全部', empty='照片整理中，近期補上。', cnt='{n} 張', cta1='查空檔並預約包場', cta2='看方案',
               tabs='依區域篩選照片'),
    'en': dict(lang='en', ogl='en_US', pre='/en', nav='Photos', title='Photos | Stay Square',
               desc='Photos of every area at Stay Square by Taipei Main Station: Concourse, Passage, Waiting Room, Skybridge, 2F Private Zone, 3F Public Zone and AV room.',
               h1='Photos', sub='See Stay Square area by area', lead='Use the tabs to switch areas; each area has its own link you can share. All photos are taken on site.',
               all='All', empty='Photos coming soon.', cnt='{n} photos', cta1='Check availability for venue hire', cta2='See plans',
               tabs='Filter photos by area'),
    'ja': dict(lang='ja', ogl='ja_JP', pre='/ja', nav='写真', title='写真｜等等空間 Stay Square',
               desc='台北駅そばの等等空間、各エリアの写真：コンコース、通廊、待合室、スカイブリッジ、2階専用エリア Private Zone、3階開放エリア Public Zone、視聴覚室。',
               h1='写真', sub='エリアごとに等等空間を見る', lead='上のタブでエリアを切り替えます。エリアごとにリンクがあり、そのまま共有できます。写真はすべて現地で撮影しています。',
               all='すべて', empty='写真は準備中です。', cnt='{n} 枚', cta1='空き状況を確認して貸切予約', cta2='プランを見る',
               tabs='エリアで写真を絞り込む'),
}
NAME = {'zh': 1, 'en': 2, 'ja': 3}
e = html.escape


def head(L):
    t = T[L]
    url = HOST + t['pre'] + '/photos'
    alts = ''.join(f'<link rel="alternate" hreflang="{h}" href="{HOST}{p}/photos">\n' for h, p in (('zh-Hant', ''), ('en', '/en'), ('ja', '/ja'), ('x-default', '')))
    return f'''<!DOCTYPE html>
<html lang="{t['lang']}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<meta name="theme-color" content="#2B4064">
<title>{e(t['title'])}</title>
<meta name="description" content="{e(t['desc'])}">
<link rel="canonical" href="{url}">
{alts}<link rel="icon" href="/brand-sites/assets/stay-square-avatar.webp" type="image/webp">
<link rel="apple-touch-icon" href="/brand-sites/assets/stay-square-avatar.webp">
<meta property="og:url" content="{url}">
<meta property="og:title" content="{e(t['title'])}">
<meta property="og:description" content="{e(t['desc'])}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="等等空間 Stay Square">
<meta property="og:locale" content="{t['ogl']}">
<meta property="og:image" content="{HOST}{P}long-table-1200.webp">
<meta name="twitter:card" content="summary_large_image">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Jost:wght@400;500;700&family=Noto+Sans+TC:wght@400;500;700;900&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/brand-sites/stay-square-cis.css">
<link rel="stylesheet" href="/brand-sites/stay-square-cis-book.css">
<script async src="/pixel.js"></script>
</head>
'''


def main_html(L):
    t, i = T[L], NAME[L]
    total = sum(len(z[4]) for z in ZONES)
    tabs = [f'<a class="ss-ptab" href="#all" data-zone="all" aria-current="true">{e(t["all"])}<span>{total}</span></a>']
    groups = []
    for zid, *names, photos in ZONES:
        name = names[i - 1]
        tabs.append(f'<a class="ss-ptab" href="#{zid}" data-zone="{zid}">{e(name)}<span>{len(photos)}</span></a>')
        if photos:
            figs = ''.join(
                f'<figure class="ss-photo"><img src="{P}{s}-800.webp" srcset="{P}{s}-800.webp 800w, {P}{s}-1200.webp 1200w" '
                f'sizes="(max-width: 700px) 100vw, (max-width: 1100px) 50vw, 33vw" alt="{e(name)}：{e(c[i - 1])}" width="1200" height="900" loading="lazy">'
                f'<figcaption>{e(c[i - 1])}</figcaption></figure>' for s, *c in photos)
            body = f'<div class="ss-photos__grid">{figs}</div>'
        else:
            body = f'<p class="ss-photos__empty">{e(t["empty"])}</p>'
        groups.append(f'<section class="ss-photos__zone" id="{zid}" data-zone="{zid}" aria-labelledby="{zid}-h">'
                      f'<div class="ss-photos__zhead"><h2 id="{zid}-h">{e(name)}</h2><span>{e(t["cnt"].format(n=len(photos)))}</span></div>{body}</section>')
    pre = t['pre']
    return f'''<main id="content">
<section class="ss-wrap ss-photos__hero">
  <span class="ss-chip ss-chip--plan">Photos</span>
  <h1>{e(t['h1'])}<small class="ss-h1sub">{e(t['sub'])}</small></h1>
  <p>{e(t['lead'])}</p>
</section>
<section class="ss-section ss-section--tint ss-photos" id="photos">
  <div class="ss-wrap">
    <nav class="ss-ptabs" aria-label="{e(t['tabs'])}">{''.join(tabs)}</nav>
    {''.join(groups)}
    <div class="ss-hero__acts ss-photos__acts"><a class="ss-btn ss-btn--primary" href="{pre}/venue#book">{e(t['cta1'])}</a><a class="ss-btn ss-btn--outline" href="{pre or ''}/#membership">{e(t['cta2'])}</a></div>
  </div>
</section>
</main>
<script>(function(){{
var tabs=[].slice.call(document.querySelectorAll('.ss-ptab')),zones=[].slice.call(document.querySelectorAll('.ss-photos__zone'));
function show(z){{if(!zones.some(function(s){{return s.dataset.zone===z}}))z='all';
 zones.forEach(function(s){{s.hidden=!(z==='all'||s.dataset.zone===z)}});
 tabs.forEach(function(a){{if(a.dataset.zone===z)a.setAttribute('aria-current','true');else a.removeAttribute('aria-current')}});}}
tabs.forEach(function(a){{a.addEventListener('click',function(ev){{ev.preventDefault();var z=a.dataset.zone;history.replaceState(null,'',z==='all'?location.pathname:'#'+z);show(z);
 document.getElementById('photos').scrollIntoView({{block:'start'}})}})}});
addEventListener('hashchange',function(){{show(location.hash.slice(1))}});
show(location.hash.slice(1));
}})()</script>
'''


def build(L):
    t = T[L]
    sub = '' if L == 'zh' else L + '/'
    venue = (BS / sub / 'stay-square-venue-cis.html').read_text(encoding='utf-8')
    m = re.search(r'(<body[^>]*>.*?</header>\n)<main id="content">.*?</main>\n(.*)$', venue, re.S)
    top, tail = m.group(1), m.group(2)
    swap = lambda s: (s.replace(f'{HOST}/venue"', f'{HOST}/photos"').replace(f'{HOST}/en/venue"', f'{HOST}/en/photos"')
                       .replace(f'{HOST}/ja/venue"', f'{HOST}/ja/photos"'))
    top, tail = swap(top), swap(tail)
    top = top.replace(' aria-current="page">', '>').replace('<nav class="ss-lang"', '<nav class="ss-lang"')
    # 語言切換仍標示目前語系
    top = re.sub(rf'(<a href="{re.escape(HOST + t["pre"])}/photos"[^>]*?)>', r'\1 aria-current="page">', top)
    tail = re.sub(rf'(<a href="{re.escape(HOST + t["pre"])}/photos"[^>]*?)>', r'\1 aria-current="page">', tail)
    top = top.replace(f'<a href="{t["pre"]}/photos">', f'<a href="{t["pre"]}/photos" aria-current="page">')
    top = top.replace('href="#book">', f'href="{t["pre"]}/venue#book">')
    page = head(L) + top + main_html(L) + tail
    out = BS / sub / 'stay-square-photos-cis.html'
    out.write_text(page, encoding='utf-8')
    print('wrote', out.relative_to(ROOT))


if __name__ == '__main__':
    for L in T:
        build(L)
