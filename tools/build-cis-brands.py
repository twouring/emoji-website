"""Generate the sub-brand CIS pages in 中文 / English / 日本語 (moved from cis.emoji.tw, 2026-11-04).

Run: python3 -I tools/build-cis-brands.py
Writes public/{,en/,ja/}cis/brands/index.html (www.emoji.tw/cis/brands/) and
public/{,en/,ja/}cis/brands/<slug>/index.html. A sub-brand with its own site is served at
https://<host>/cis, /en/cis, /ja/cis (server.js, BRAND_HOSTS); www.emoji.tw/cis/brands/<slug>/ 301s there.
Assets live once in public/cis/brands/assets/<slug>/; all page links are absolute so the same file works on any host.
Copy: a localized field is a dict {"zh":…, "en":…, "ja":…}; shared template strings live in T.
"""
from html import escape
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
PUB = ROOT / "public"
ASSETS = PUB / "cis" / "brands" / "assets"
WWW = "https://www.emoji.tw/"
A = "/cis/brands/assets"  # absolute asset base, valid on www and on every sub-brand host
# Sub-brands with their own site: CIS lives at https://<host>/cis
HOSTS = {"at-cafe": "atcafe.emoji.tw", "3am": "3am.emoji.tw", "stay-square": "staysquare.emoji.tw", "rest-book": "restbook.emoji.tw"}
UPDATED = "2026-12-12"
LANGS = ("zh", "en", "ja")
HTML_LANG = {"zh": "zh-Hant", "en": "en", "ja": "ja"}
OG_LOCALE = {"zh": "zh_TW", "en": "en_US", "ja": "ja_JP"}
PREFIX = {"zh": "", "en": "en/", "ja": "ja/"}  # URL prefix of each language, relative to the site root
SWITCH = (("zh", "中文"), ("en", "English"), ("ja", "日本語"))

BRANDS = [
    {
        "slug": "at-cafe", "no": "01", "zh": "在咖啡", "latin": "at cafe", "logo_latin": "at café",
        "nav": {"zh": "在咖啡", "en": "at cafe", "ja": "在咖啡"},
        "role": {"zh": "日式簡餐與工作咖啡", "en": "Japanese set meals and working coffee", "ja": "日本式の定食とワーキングコーヒー"},
        "hours": {"zh": "09:00–17:30", "en": "09:00–17:30", "ja": "09:00–17:30"},
        "who": {"zh": "所有訪客，不需會員", "en": "All visitors, no membership needed", "ja": "どなたでも。会員登録は不要"},
        "site": {"zh": "https://atcafe.emoji.tw/", "en": "https://atcafe.emoji.tw/en", "ja": "https://atcafe.emoji.tw/ja"},
        "lede": {
            "zh": "白天的日式簡餐與工作咖啡。早餐、午餐、下午的咖啡，或約人碰面。",
            "en": "The daytime café for Japanese set meals and working coffee. Breakfast, lunch, an afternoon coffee, or a place to meet.",
            "ja": "昼の日本式の定食とワーキングコーヒー。朝食、ランチ、午後のコーヒー、待ち合わせにも。",
        },
        "mark": {
            "zh": "@ 形圖形標、at café 英文字標與「在咖啡」中文字標。英文字標帶重音 é，屬於標誌造型；內文寫法固定為 at cafe。",
            "en": "An @-shaped symbol, the “at café” English wordmark and the “在咖啡” Chinese wordmark. The accented é belongs to the logo lettering; in running text always write at cafe.",
            "ja": "@ 形のシンボル、at café の英字ロゴタイプ、「在咖啡」の漢字ロゴタイプで構成します。アクセント付きの é はロゴの造形で、本文では常に at cafe と表記します。",
        },
        "color": "#984C37", "rgb": "152 76 55",
        "color_name": {"zh": "磚紅 · Terracotta", "en": "Terracotta", "ja": "テラコッタ · Terracotta"},
        "moji": ("moji-coffee.svg", {
            "zh": ("白日咖啡", "象群在水邊相遇。杯套、餐墊、桌牌。"),
            "en": ("Daytime coffee", "Elephants meeting at the water’s edge. Cup sleeves, placemats, table signs."),
            "ja": ("昼のコーヒー", "水辺で出会う象たち。カップスリーブ、ランチョンマット、卓上サイン。"),
        }),
        "updated": "2026-12-17",
        "primary": 1, "horizontal": 4,
        "logos": {
            "zh": ["圖形標＋英文＋中文 · 直式主標", "圖形標＋英文", "英文＋中文", "圖形標＋英文 · 橫式", "英文主標＋中文"],
            "en": ["Symbol + English + Chinese · vertical primary", "Symbol + English", "English + Chinese", "Symbol + English · horizontal", "English primary + Chinese"],
            "ja": ["シンボル＋英字＋漢字 · 縦型メイン", "シンボル＋英字", "英字＋漢字", "シンボル＋英字 · 横型", "英字メイン＋漢字"],
        },
        "avatars": {
            "zh": ["完整組合", "圖形標＋英文", "中文主標", "英文主標", "橫式"],
            "en": ["Full set", "Symbol + English", "Chinese primary", "English primary", "Horizontal"],
            "ja": ["フルセット", "シンボル＋英字", "漢字メイン", "英字メイン", "横型"],
        },
    },
    {
        "slug": "3am", "no": "02", "zh": "三點水", "latin": "3AM", "logo_latin": "3am… Bistro",
        "nav": {"zh": "三點水", "en": "3AM", "ja": "三點水"},
        "role": {"zh": "深夜食堂與餐酒館", "en": "Late-night diner & bistro", "ja": "深夜食堂・ビストロ"},
        "hours": {"zh": "18:00–27:00", "en": "18:00–03:00 next day", "ja": "18:00–27:00"},
        "who": {"zh": "所有訪客，不需會員", "en": "All visitors, no membership needed", "ja": "どなたでも。会員登録は不要"},
        "site": {"zh": "https://3am.emoji.tw/", "en": "https://3am.emoji.tw/en", "ja": "https://3am.emoji.tw/ja"},
        "lede": {
            "zh": "夜深了，生活才開始。夜間的深夜食堂與餐酒館。晚餐、宵夜、餐食佐酒，有人服務到凌晨三點。",
            "en": "The night flows differently. The late-night diner & bistro for the evening. Dinner, late-night food and meals with drinks, staffed until 3 a.m.",
            "ja": "夜が更けて、暮らしが始まる。夜の深夜食堂・ビストロ。夕食、夜食、お酒に合う料理。深夜3時までスタッフが対応します。",
        },
        "mark": {
            "zh": "手寫斜體 3am… 字標，搭配 Bistro、直排「三點水」與連續圓形圖形標。標誌裡的 3am 小寫是字標造型；內文寫法固定為 3AM。",
            "en": "A handwritten italic “3am…” wordmark with “Bistro”, a vertical “三點水” and a symbol of linked circles. The lowercase 3am is part of the lettering; in running text always write 3AM.",
            "ja": "手書きイタリックの 3am… ロゴタイプに、Bistro、縦組みの「三點水」、連なる円のシンボルを組み合わせます。ロゴの小文字 3am は造形で、本文では常に 3AM と表記します。",
        },
        "color": "#467E9C", "rgb": "70 126 156",
        "color_name": {"zh": "折射水藍 · Liquid Blue", "en": "Liquid Blue", "ja": "リキッドブルー · Liquid Blue"},
        "color_p": {
            "zh": "Midnight Fluid 色票。以深夜墨黑與夜潮藍建立夜間識別，折射水藍做圖形與光影，月光白做正文，琥珀金只當焦點（價格、訂位）。小字不用折射水藍。",
            "en": "Midnight Fluid palette. Midnight ink and deep tide build the night; liquid blue is for graphics and light; moonlight for body text; amber only for focus (price, booking). Do not set small type in liquid blue.",
            "ja": "Midnight Fluid の色。深夜の墨黒と夜潮ブルーで夜を作り、リキッドブルーは図形と光、月光白は本文、琥珀金は価格と予約だけ。小さな文字にリキッドブルーは使いません。",
        },
        "color_note": {
            "zh": "比例：墨黑 45%、夜潮藍 25%、折射水藍 15%、月光白 10%、琥珀金 5%。三色套餐紅／黃／綠是產品系列色，不是標準色。",
            "en": "Mix: ink 45%, deep tide 25%, liquid blue 15%, moonlight 10%, amber 5%. The red / yellow / green set colours are product series, not brand colours.",
            "ja": "配分：墨黒 45%、夜潮ブルー 25%、リキッドブルー 15%、月光白 10%、琥珀金 5%。セットの赤／黄／緑は商品色であり、ブランド色ではありません。",
        },
        "derived": [
            {"hex": "#0C1016", "rgb": "12 16 22",
             "name": {"zh": "深夜墨黑 · Midnight Ink", "en": "Midnight Ink", "ja": "ミッドナイトインク · Midnight Ink"},
             "use": {"zh": "45% 主要背景、招牌、菜單封面", "en": "45% page ground, signage, menu covers", "ja": "45% 主な地、看板、メニュー表紙"}},
            {"hex": "#172B3A", "rgb": "23 43 58",
             "name": {"zh": "夜潮藍 · Deep Tide", "en": "Deep Tide", "ja": "ディープタイド · Deep Tide"},
             "use": {"zh": "25% 次要背景、玻璃後援、空間輔色", "en": "25% secondary ground, glass fallback, interiors", "ja": "25% 副地、ガラスの代替、空間の補助色"}},
            {"hex": "#F1F0E9", "rgb": "241 240 233",
             "name": {"zh": "月光白 · Moonlight", "en": "Moonlight", "ja": "ムーンライト · Moonlight"},
             "use": {"zh": "10% 主要文字、餐具、印刷留白", "en": "10% body text, tableware, print white", "ja": "10% 本文、食器、印刷の白"}},
            {"hex": "#C99A61", "rgb": "201 154 97",
             "name": {"zh": "琥珀金 · Amber Glow", "en": "Amber Glow", "ja": "アンバーグロウ · Amber Glow"},
             "use": {"zh": "5% 價格、重要資訊、預約按鈕", "en": "5% prices, key facts, booking buttons", "ja": "5% 価格、重要情報、予約ボタン"}},
        ],
        "moji": ("moji-night.svg", {
            "zh": ("入夜", "深夜旅人。酒單、杯墊。眼睛半閉，話變少。"),
            "en": ("Nightfall", "The late-night traveler. Drink lists, coasters. Eyes half closed, fewer words."),
            "ja": ("夜更け", "深夜の旅人。ドリンクメニュー、コースター。目は半分閉じて、口数は少なめ。"),
        }),
        "primary": 1, "horizontal": 4,
        "logos": {
            "zh": ["3am＋Bistro · 主標", "Bistro 右上＋三點水下置", "Bistro 右上＋圖形標下置", "三點水＋Bistro 右上", "三點水＋Bistro＋圖形標"],
            "en": ["3am + Bistro · primary", "Bistro top right + 三點水 below", "Bistro top right + symbol below", "三點水 + Bistro top right", "三點水 + Bistro + symbol"],
            "ja": ["3am＋Bistro · メイン", "Bistro 右上＋三點水を下に", "Bistro 右上＋シンボルを下に", "三點水＋Bistro 右上", "三點水＋Bistro＋シンボル"],
        },
        "avatars": {
            "zh": ["3am＋Bistro", "Bistro 右上＋三點水", "Bistro 右上＋圖形標", "三點水＋Bistro", "三點水＋Bistro＋圖形標"],
            "en": ["3am + Bistro", "Bistro top right + 三點水", "Bistro top right + symbol", "三點水 + Bistro", "三點水 + Bistro + symbol"],
            "ja": ["3am＋Bistro", "Bistro 右上＋三點水", "Bistro 右上＋シンボル", "三點水＋Bistro", "三點水＋Bistro＋シンボル"],
        },
        "usage_p": {
            "zh": "三點水依 Midnight Fluid CIS v1.0。標誌仍用正式 3am… Bistro 原始檔。表面 50% Neo-noir、35% Liquid Glass、15% 當代日式。玻璃只給導覽與浮層，不要把所有正文裝進玻璃卡片。見第 07、08 節。",
            "en": "3AM follows Midnight Fluid CIS v1.0. Keep the official 3am… Bistro artwork. The mix is 50% neo-noir, 35% Liquid Glass, 15% contemporary Japanese. Glass is for navigation and overlays — do not put all body copy in glass cards. Sections 07 and 08.",
            "ja": "三點水は Midnight Fluid CIS v1.0 に従います。ロゴは正式な 3am… Bistro 原画のまま。配分は Neo-noir 50%、Liquid Glass 35%、当代の和 15%。ガラスはナビと重ね面だけ。本文をすべてガラスカードに入れない。第 07・08 節。",
        },
        "glass": {
            "zh": {
                "title": "表面 · Liquid Glass（35%）",
                "p": "Liquid Glass 佔識別的 35%：透明、折射、水感。導覽、套餐卡、座位說明、預約卡用同一配方，浮在照片或夜上。整頁底仍是實色墨黑。不要把所有正文都裝進玻璃卡片。不做金屬拉絲，也不做淺色白玻璃。",
                "demo_b": "Liquid Glass",
                "demo_s": "blur 24px · radius 28px · rgba(122,166,191,.12)",
                "token": "rgba(122,166,191,.12) + blur(24px) + radius 28px · border rgba(184,220,238,.24)",
                "rule_b": "Liquid Glass 35%",
                "rule_d": "玻璃給導覽與浮層：導覽、套餐卡、座位說明、燈箱、跳轉列、預約卡。連續圓角 28px、內高光、折射；不支援模糊時改夜潮藍。正文放在實色底上。不做金屬。",
                "rules": [
                    ("只用在浮層", "導覽、套餐卡、照片說明、燈箱、菜單跳轉列、預約卡。整頁底用墨黑或夜潮藍。不要把介紹長文放進玻璃。"),
                    ("圓角與內高光", "卡片 28px，按鈕全圓。上緣一條細高光，像液體表面。"),
                    ("配方固定", "rgba(122,166,191,.12)、blur 24px（範圍 16–32px）、邊框 rgba(184,220,238,.24)。"),
                    ("對比", "玻璃上正文月光白 #F1F0E9、次要 #A9BDCA。不支援 backdrop-filter 或減少透明時，改 rgba(12,16,22,.92)。"),
                    ("不做的", "金屬拉絲、深灰鋼、淺色白玻璃、直角雨窗、雨滴壓在料理照上、壓在主標或 Logo 上。"),
                ],
                "examples": [
                    ("nav", "導覽", "捲動後的頁首"),
                    ("combo", "套餐卡", "照片上的液態玻璃"),
                    ("caption", "座位說明", "疊在店內照下緣"),
                    ("book", "預約卡", "訂位與包場"),
                    ("chip", "語言切換", "膠囊液態玻璃"),
                    ("copy", "首屏文案", "浮在料理照上"),
                ],
            },
            "en": {
                "title": "Surface · Liquid Glass (35%)",
                "p": "Liquid Glass is 35% of the identity: transparency, refraction, water. Navigation, combo cards, seating captions and booking cards share one recipe, floating on photographs or night. Page fills stay solid midnight ink. Do not put all body copy in glass cards. Never brushed metal, never pale white glass.",
                "demo_b": "Liquid Glass",
                "demo_s": "blur 24px · radius 28px · rgba(122,166,191,.12)",
                "token": "rgba(122,166,191,.12) + blur(24px) + radius 28px · border rgba(184,220,238,.24)",
                "rule_b": "Liquid Glass 35%",
                "rule_d": "Glass on navigation and overlays: navigation, combo cards, captions, lightboxes, jump bars, booking cards. Radius 28px, inner highlight, refraction; fall back to deep tide if blur is unavailable. Body copy sits on a solid ground. No metal.",
                "rules": [
                    ("Overlays only", "Navigation, combo cards, photo captions, lightboxes, menu jump bars, booking cards. Page fills stay midnight ink or deep tide. Do not put long copy in glass."),
                    ("Rounding and inner highlight", "Cards 28px, buttons fully round. A thin highlight on the top edge, like a liquid surface."),
                    ("Fixed recipe", "rgba(122,166,191,.12), blur 24px (range 16–32px), border rgba(184,220,238,.24)."),
                    ("Contrast", "Body on glass moonlight #F1F0E9, secondary #A9BDCA. Without backdrop-filter, or with reduced transparency, use rgba(12,16,22,.92)."),
                    ("Do not", "Brushed metal, grey steel, pale white glass, square rain-window, raindrops on food photographs, or covering the wordmark or logo."),
                ],
                "examples": [
                    ("nav", "Navigation", "Header after scroll"),
                    ("combo", "Combo card", "Liquid glass on a photograph"),
                    ("caption", "Seating caption", "Along the foot of an interior shot"),
                    ("book", "Booking cards", "Table and private hire"),
                    ("chip", "Language switch", "Capsule liquid glass"),
                    ("copy", "Hero copy", "Floating on the food photograph"),
                ],
            },
            "ja": {
                "title": "表面 · Liquid Glass（35%）",
                "p": "Liquid Glass は識別の 35%。透明、屈折、水感。ナビ、セットカード、席のキャプション、予約カードも同じレシピで、写真や夜の上に浮かせます。ページ全体の地はベタの墨黒。本文をすべてガラスカードに入れない。金属ヘアラインも、白いガラスもしません。",
                "demo_b": "Liquid Glass",
                "demo_s": "blur 24px · radius 28px · rgba(122,166,191,.12)",
                "token": "rgba(122,166,191,.12) + blur(24px) + radius 28px · border rgba(184,220,238,.24)",
                "rule_b": "Liquid Glass 35%",
                "rule_d": "ガラスはナビと重ね面。ナビ、セットカード、キャプション、ライトボックス、ジャンプ列、予約カード。角丸 28px、内側ハイライト、屈折。ぼかしが使えないときは夜潮ブルー。本文はベタの地。金属は使いません。",
                "rules": [
                    ("重ね面だけ", "ナビ、セットカード、写真キャプション、ライトボックス、メニューのジャンプ列、予約カード。ページ全体の地は墨黒か夜潮ブルー。長い紹介文をガラスに入れない。"),
                    ("角丸と内側ハイライト", "カード 28px、ボタンは全円。上縁に細いハイライト、液体の表面のように。"),
                    ("レシピは固定", "rgba(122,166,191,.12)、blur 24px（範囲 16–32px）、枠 rgba(184,220,238,.24)。"),
                    ("コントラスト", "ガラス上の本文は月光白 #F1F0E9、補助は #A9BDCA。backdrop-filter 非対応、または透明度を下げる設定では rgba(12,16,22,.92)。"),
                    ("しないこと", "金属ヘアライン、グレーの鋼、白いガラス、直角の雨窓、料理写真の上の雨粒、メインロゴの上に重ねること。"),
                ],
                "examples": [
                    ("nav", "ナビ", "スクロール後のヘッダー"),
                    ("combo", "セットカード", "写真の上の液状ガラス"),
                    ("caption", "席のキャプション", "店内写真の下端"),
                    ("book", "予約カード", "席と貸切"),
                    ("chip", "言語切替", "カプセルの液状ガラス"),
                    ("copy", "ヒーロー文", "料理写真の上に浮かせる"),
                ],
            },
        },
        "noir": {
            "zh": {
                "title": "氣氛 · Neo-noir（50%）",
                "p": "Neo-noir 佔識別的 50%，管光、影子與夜：實色墨黑、壓暗的照片、折射水藍當冷光、琥珀金當燈。Liquid Glass 浮在這層夜之上，不要反過來用玻璃當整頁底。另有 15% 當代日式：留白、器皿、天然材質。",
                "demo_b": "Neo-noir",
                "demo_s": "實色墨黑 · 壓暗照片 · 燈是琥珀、冷光是水藍",
                "token": "ink #0C1016 · tide #172B3A · blue #467E9C · moon #F1F0E9 · amber #C99A61 ≤5%",
                "rule_b": "Neo-noir 50%",
                "rule_d": "管光與夜的情緒，不管表面。照片壓暗、實色墨黑當底、琥珀是燈、水藍是冷光。不做賽博龐克彩虹。",
                "rules": [
                    ("底是夜，不是灰", "整頁底實色墨黑或夜潮藍。照片壓暗、對比拉高，像雨後的窗。"),
                    ("燈與冷光", "琥珀金是燈與高光；折射水藍是遠處的冷光。琥珀金只給價格與行動鈕。"),
                    ("影子要夠", "邊緣壓暗、中間留燈。不要把夜拍成白天。"),
                    ("玻璃浮在夜上", "Liquid Glass 是窗，Neo-noir 是窗外的夜。不要用玻璃鋪滿一頁。"),
                    ("不做的", "霓虹彩虹、淺色白夜、金屬拉絲、把三點水做成酒吧霓虹招牌。"),
                ],
            },
            "en": {
                "title": "Mood · Neo-noir (50%)",
                "p": "Neo-noir is 50% of the identity. It owns light, shadow and night: solid midnight ink, crushed photographs, liquid blue as cold light, amber as lamps. Liquid Glass floats on that night — never as a page fill. A further 15% is contemporary Japanese: space, vessels, natural material.",
                "demo_b": "Neo-noir",
                "demo_s": "Solid ink · crushed photos · amber lamps, liquid blue as cold light",
                "token": "ink #0C1016 · tide #172B3A · blue #467E9C · moon #F1F0E9 · amber #C99A61 ≤5%",
                "rule_b": "Neo-noir 50%",
                "rule_d": "Owns light and night, not the surface. Crush photos, solid ink grounds, amber as lamps, liquid blue as cold light. No cyberpunk rainbow.",
                "rules": [
                    ("Night, not grey", "Page fills stay midnight ink or deep tide. Photographs are crushed and contrasty, like a window after rain."),
                    ("Lamps and cold light", "Amber is the lamp. Liquid blue is distant cold light. Amber is only price and the action."),
                    ("Keep the shadow", "Vignette the edges, leave the lamp in the middle. Do not grade night into day."),
                    ("Glass on night", "Liquid Glass is the window; neo-noir is the night outside. Never flood a page with glass."),
                    ("Do not", "Neon rainbows, pale white night, brushed metal, or turning 3AM into a neon bar sign."),
                ],
            },
            "ja": {
                "title": "空気 · Neo-noir（50%）",
                "p": "Neo-noir は識別の 50%。光と影と夜を担当します。ベタの墨黒、落とした写真、冷光のリキッドブルー、灯りの琥珀金。Liquid Glass はその夜の上に浮きます。ページ全体の地にはしません。さらに 15% は当代の和：余白、器、天然の素材。",
                "demo_b": "Neo-noir",
                "demo_s": "ベタの墨黒 · 落とした写真 · 灯りは琥珀、冷光は水藍",
                "token": "ink #0C1016 · tide #172B3A · blue #467E9C · moon #F1F0E9 · amber #C99A61 ≤5%",
                "rule_b": "Neo-noir 50%",
                "rule_d": "光と夜を担当し、表面は担当しません。写真を落とし、地はベタの墨黒。灯りは琥珀、冷光は水藍。サイバーパンクの虹は使いません。",
                "rules": [
                    ("夜であり、灰色ではない", "ページの地はベタの墨黒か夜潮ブルー。写真は落としてコントラストを上げ、雨のあとの窓のように。"),
                    ("灯りと冷光", "琥珀金は灯り。リキッドブルーは遠い冷光。琥珀金は価格と行動ボタンだけ。"),
                    ("影を残す", "端を落とし、中央に灯り。夜を昼に現像しない。"),
                    ("ガラスは夜の上", "Liquid Glass は窓、Neo-noir は窓の外の夜。ガラスでページを埋めない。"),
                    ("しないこと", "ネオンの虹、白い夜、金属ヘアライン、三點水をネオンのバー看板にすること。"),
                ],
            },
        },
    },
    {
        "slug": "stay-square", "no": "03", "zh": "等等空間", "latin": "Stay Square", "logo_latin": "stay square",
        "nav": {"zh": "等等空間", "en": "Stay Square", "ja": "等等空間"},
        "role": {"zh": "會員的共享工作空間", "en": "Members’ coworking space", "ja": "会員向けのコワーキングスペース"},
        "hours": {"zh": "24 小時", "en": "24 hours", "ja": "24時間"},
        "who": {"zh": "持有效方案的會員；活動與包場另行申請", "en": "Members with a valid membership; events and private hire by application",
                "ja": "有効な会員資格をお持ちの会員。イベントと貸切は別途申請"},
        "site": {"zh": "https://staysquare.emoji.tw/", "en": "https://staysquare.emoji.tw/en", "ja": "https://staysquare.emoji.tw/ja"},
        "lede": {
            "zh": "會員的共享工作空間。共享辦公、會議室與電話亭，也是講座與社群活動的場地。",
            "en": "The members’ coworking space. Shared desks, meeting rooms and phone booths — and the venue for talks and community events.",
            "ja": "会員のためのコワーキングスペース。共有デスク、会議室、電話ブース。講座やコミュニティイベントの会場にもなります。",
        },
        "mark": {
            "zh": "圓角方框內兩道斜線的圖形標（等一下的停頓），搭配手寫 stay square 英文字標、雙橫線與「等等空間」中文字標。標誌裡的小寫是字標造型；內文寫法固定為 Stay Square。",
            "en": "A rounded square holding two diagonal strokes — the pause of “just a moment” — with a handwritten “stay square” wordmark, a double rule and the “等等空間” Chinese wordmark. The lowercase is part of the lettering; in running text always write Stay Square.",
            "ja": "角丸の四角に2本の斜線を入れたシンボル（「ちょっと待って」の間）に、手書きの stay square 英字ロゴタイプ、二重線、「等等空間」の漢字ロゴタイプを組み合わせます。ロゴの小文字は造形で、本文では常に Stay Square と表記します。",
        },
        "color": "#2B4064", "rgb": "43 64 100",
        "color_name": {"zh": "深藍 · Navy", "en": "Navy", "ja": "ネイビー · Navy"},
        "moji": ("moji-remote.svg", {
            "zh": ("遠端", "遠端通話中。會議室名、電話亭、專注中門牌。"),
            "en": ("Remote", "On a remote call. Meeting room names, phone booths, “focusing” door signs."),
            "ja": ("リモート", "リモート通話中。会議室名、電話ブース、「集中中」のドアサイン。"),
        }),
        "primary": 1, "horizontal": 5,
        "logos": {
            "zh": ["圖形標＋英文＋中文 · 直式主標", "圖形標＋英文", "英文＋中文", "中文主標＋英文", "圖形標＋英中 · 橫式"],
            "en": ["Symbol + English + Chinese · vertical primary", "Symbol + English", "English + Chinese", "Chinese primary + English", "Symbol + English & Chinese · horizontal"],
            "ja": ["シンボル＋英字＋漢字 · 縦型メイン", "シンボル＋英字", "英字＋漢字", "漢字メイン＋英字", "シンボル＋英字・漢字 · 横型"],
        },
        "avatars": {
            "zh": ["完整組合", "圖形標＋英文", "英文＋中文", "橫式", "中文主標"],
            "en": ["Full set", "Symbol + English", "English + Chinese", "Horizontal", "Chinese primary"],
            "ja": ["フルセット", "シンボル＋英字", "英字＋漢字", "横型", "漢字メイン"],
        },
    },
    {
        "slug": "rest-book", "no": "04", "zh": "約書旅", "latin": "Rest Book", "logo_latin": "Rest Book",
        "nav": {"zh": "約書旅", "en": "Rest Book", "ja": "約書旅"},
        "role": {"zh": "貴賓室與閱讀", "en": "Lounge and reading", "ja": "ラウンジと読書"},
        "hours": {"zh": "24 小時，同一套價目", "en": "24 hours, one price list", "ja": "24時間、同一料金"},
        "who": {"zh": "不需會員；按時段付空間使用費", "en": "No membership needed; a space-use fee by time", "ja": "会員不要。時間ごとのスペース利用料"},
        "site": {"zh": "https://restbook.emoji.tw/", "en": "https://restbook.emoji.tw/en", "ja": "https://restbook.emoji.tw/ja"},
        "lede": {
            "zh": "書頁之間，歇一會。你在台北車站旁的貴賓室：看書、買書、手沖咖啡與零食飲料吧、淋浴、交誼廳，另有個人靜讀室。",
            "en": "A pause between pages. Your lounge by Taipei Main Station: books to read or buy, pour-over coffee and a snack bar, showers and a lounge, with quiet rooms to add.",
            "ja": "ページのあいだで、ひと休み。台北駅のそばの、あなたのラウンジ。本を読む・買う、ハンドドリップとスナックバー、シャワー、ラウンジ、そして静読室。",
        },
        "mark": {
            "zh": "山丘般的書頁包住「～」的圖形標（透空，跟隨背景色），搭配 Rest Book 手寫英文字標與節制斷筆的「約書旅」中文字標，由上而下為圖形 → 英文 → 中文。字標皆為外框定稿，內文寫法固定為 Rest Book（R、B 大寫，中間一個空格）。",
            "en": "A symbol of hill-like pages holding a “～” (open, it takes the background color), with the handwritten Rest Book wordmark and the “約書旅” Chinese wordmark with a few deliberate stroke breaks, stacked symbol → English → Chinese. Both wordmarks are outlined artwork; in running text always write Rest Book (capital R and B, one space).",
            "ja": "山なりのページが「～」を包むシンボル（抜きで背景色に従う）に、手書きの Rest Book 英字ロゴタイプと、控えめな筆の切れを持つ「約書旅」の漢字ロゴタイプを、シンボル → 英字 → 漢字の順に組みます。ロゴタイプはアウトライン化済みで、本文では常に Rest Book（R と B は大文字、間にスペース1つ）と表記します。",
        },
        "color": "#687C70", "rgb": "104 124 112",
        "color_name": {"zh": "霧苔綠 · Mist Moss", "en": "Mist Moss", "ja": "ミストモス · Mist Moss"},
        "moji": ("moji-rest.svg", {
            "zh": ("休憩", "站著也能睡。席位牌、淋浴間標示、安靜區標示。"),
            "en": ("Rest", "Able to nap even standing up. Seat cards, shower signs, quiet-area signs."),
            "ja": ("ひと休み", "立ったままでも眠れる。座席札、シャワー室の表示、静かなエリアの表示。"),
        }),
        "primary": 1, "horizontal": 2,
        "logos": {
            "zh": ["直式主標 · 霧苔綠", "橫式標誌", "圖形＋中文", "單獨圖形", "直式主標 · 暖墨單色"],
            "en": ["Vertical primary · Mist Moss", "Horizontal", "Symbol + Chinese", "Symbol only", "Vertical primary · ink"],
            "ja": ["縦型メイン · ミストモス", "横型", "シンボル＋漢字", "シンボルのみ", "縦型メイン · 墨一色"],
        },
        "avatars": {
            "zh": ["圖形＋中文", "單獨圖形", "直式主標"],
            "en": ["Symbol + Chinese", "Symbol only", "Vertical primary"],
            "ja": ["シンボル＋漢字", "シンボルのみ", "縦型メイン"],
        },
        # Rest Book ships a finished CIS manual, not a preliminary Illustrator file: its own usage/source copy.
        "usage_p": {
            "zh": "約書旅依《約書旅 Rest Book 品牌識別手冊 CIS 1.0》（2026-11-04）。以下為摘要；頁面表面見第 07 節。完整規範見原始檔。",
            "en": "Rest Book follows the Rest Book brand identity manual, CIS 1.0 (2026-11-04). This is a summary; the page surface is in section 07. See the source files for the full rules.",
            "ja": "約書旅は『約書旅 Rest Book ブランドアイデンティティ・マニュアル CIS 1.0』（2026-11-04）に従います。以下は要約で、ページ表面は第 07 節。詳細は元データを参照してください。",
        },
        "rules": {
            "zh": [
                ("維持原比例", "不拉伸、壓扁、傾斜，不加陰影、描邊、漸層或立體效果。"),
                ("三種配色", "霧苔綠、暖墨單色、紙白反白（放在霧苔綠或暖墨實色底）。書頁與「～」的透空區不填白。"),
                ("安全距離", "四周至少保留 x＝「約」字高的 ½；單獨圖形四周至少保留其高度的 ¼。"),
                ("最小尺寸", "直式主標 240 px／40 mm、橫式 320 px／55 mm、圖形＋中文 160 px／28 mm、單獨圖形 32 px／8 mm。再小就換圖形版。"),
                ("不重打字標", "手寫英文與斷筆中文是外框定稿，不補筆、不填斷口、不用字型重打。"),
                ("不借母品牌黃", "不放黃底、不混用其他品牌色，也不跨在嘈雜照片上。"),
            ],
            "en": [
                ("Keep the proportions", "Do not stretch, squash or slant it. No shadows, outlines, gradients or 3D effects."),
                ("Three color versions", "Mist Moss, ink, and paper-white knockout (on solid Mist Moss or ink). Never fill the open areas of the pages and “～”."),
                ("Clear space", "At least x on every side, where x is half the height of “約”. The symbol alone needs ¼ of its height."),
                ("Minimum size", "Vertical 240 px / 40 mm, horizontal 320 px / 55 mm, symbol + Chinese 160 px / 28 mm, symbol only 32 px / 8 mm. Smaller than that, switch to the symbol."),
                ("Never retype the wordmarks", "The handwritten English and the broken-stroke Chinese are outlined artwork. Do not add strokes, close the breaks or retype them in a font."),
                ("No master-brand yellow", "Never on a yellow background, never mixed with other brand colors, never across a busy photo."),
            ],
            "ja": [
                ("比率を変えない", "伸ばす、つぶす、傾けることはしません。影、フチ取り、グラデーション、立体効果も付けません。"),
                ("配色は3種類", "ミストモス、墨一色、紙白の白抜き（ミストモスか墨のベタ地の上）。ページと「～」の抜きは白で埋めません。"),
                ("余白", "周囲に x 以上（x＝「約」の字高の ½）。シンボル単体は高さの ¼ 以上。"),
                ("最小サイズ", "縦型 240 px／40 mm、横型 320 px／55 mm、シンボル＋漢字 160 px／28 mm、シンボルのみ 32 px／8 mm。これより小さいときはシンボル版に。"),
                ("ロゴタイプを打ち直さない", "手書きの英字と筆の切れのある漢字はアウトライン化済み。筆を足す、切れを埋める、フォントで打ち直すことはしません。"),
                ("マスターブランドの黄色を使わない", "黄色の地に置かず、ほかのブランドカラーと混ぜず、騒がしい写真の上にも置きません。"),
            ],
        },
        "color_note": {
            "zh": "HEX／RGB 為螢幕基準；CMYK 約 16 · 0 · 10 · 51 為通用換算參考，未指定 Pantone。霧苔綠對紙白對比 4.27 : 1，用於標誌、圖形與大字，不作小字正文。印刷前請輸出商依紙材打樣。",
            "en": "HEX / RGB are the screen reference; CMYK approx. 16 · 0 · 10 · 51 is a generic conversion, and no Pantone is specified. Mist Moss on paper is 4.27 : 1 — use it for the logo, graphics and large type, not small body text. Proof with the printer on the actual stock before printing.",
            "ja": "HEX／RGB は画面用の基準値です。CMYK 約 16 · 0 · 10 · 51 は一般的な換算の参考値で、Pantone の指定はありません。ミストモスと紙色のコントラストは 4.27 : 1 で、ロゴ、図形、大きな文字に使い、小さな本文には使いません。印刷前に用紙に合わせて色校正してください。",
        },
        "sources": [
            ("約書旅-RestBook-CIS手冊-1.0-20261104.pdf", {"zh": "PDF · 品牌識別手冊 28 頁（MI／BI／VI、規格與製作）", "en": "PDF · 28-page brand identity manual (MI / BI / VI, specs and production)", "ja": "PDF · ブランドアイデンティティ・マニュアル 28ページ（MI／BI／VI、仕様と制作）"}),
            ("約書旅-RestBook-logos-1.0-20261104.zip", {"zh": "ZIP · 六種組合 × 霧苔綠／暖墨／紙白反白，SVG、透明 PNG、向量 PDF", "en": "ZIP · six configurations × Mist Moss / ink / paper knockout as SVG, transparent PNG and vector PDF", "ja": "ZIP · 6種の組み合わせ × ミストモス／墨／紙白抜き。SVG、透過 PNG、ベクター PDF"}),
        ],
        "source_p": {
            "zh": "品牌識別手冊與標誌向量檔。印刷、改尺寸或做新應用，先從 SVG／PDF 開始，不截圖、不重打字標。",
            "en": "The brand identity manual and the logo vector files. For print, resizing or new applications start from the SVG / PDF; never screenshot or retype the wordmarks.",
            "ja": "ブランドアイデンティティ・マニュアルとロゴのベクターデータ。印刷、サイズ変更、新しい用途には SVG／PDF から始め、スクリーンショットやロゴタイプの打ち直しはしません。",
        },
        "dl": {"zh": "下載", "en": "Download", "ja": "ダウンロード"},
        "html_class": "cis-rest-book",
        "color_p": {
            "zh": "主色固定霧苔綠 #687C70。版面衍伸為書頁紙、苔墨與書籤銅，走層疊剪紙：錯位紙層、柔陰影、一條書籤。不用母品牌黃。",
            "en": "The brand color stays Mist Moss #687C70. Derived page colours — page paper, moss ink and ticket brass — follow layered papercraft: offset sheets, soft shadows, one bookmark strip. Never the master-brand yellow.",
            "ja": "ブランドカラーはミストモス #687C70 のまま。派生色（書頁紙、苔墨、しおり銅）はレイヤード・ペーパークラフト：ずれた紙層、やわらかい影、しおり一条。マスターブランドの黄色は使いません。",
        },
        "derived": [
            {"hex": "#F3EED9", "rgb": "243 238 217",
             "name": {"zh": "書頁紙 · Page", "en": "Page paper", "ja": "書頁紙 · Page"},
             "use": {"zh": "版面底色", "en": "Page background", "ja": "ページの地色"}},
            {"hex": "#1A221E", "rgb": "26 34 30",
             "name": {"zh": "苔墨 · Moss ink", "en": "Moss ink", "ja": "苔墨 · Moss ink"},
             "use": {"zh": "內文與紙層陰影", "en": "Body and paper-layer shadows", "ja": "本文と紙層の影"}},
            {"hex": "#C9A55C", "rgb": "201 165 92",
             "name": {"zh": "書籤銅 · Ticket brass", "en": "Ticket brass", "ja": "しおり銅 · Ticket brass"},
             "use": {"zh": "書籤條、票卡、唯一強調", "en": "Bookmark strip, tickets, the one accent", "ja": "しおり、チケット、唯一の強調"}},
        ],
        "paper": {
            "zh": {
                "title": "表面 · 層疊剪紙",
                "p": "約書旅 CIS 頁的表面是層疊剪紙：書頁紙錯位疊合、柔陰影、霧苔綠當一層實體紙、書籤銅只當一條書籤。主色仍是霧苔綠，只改衍伸色。標誌三種配色不變。",
                "demo_b": "紙層",
                "demo_s": "錯位書頁 · 柔陰影 · 一條書籤",
                "token": "#F3EED9 sheets + #687C70 underlay + #C9A55C bookmark + 8/16px offset layers",
                "rule_b": "層疊剪紙表面",
                "rule_d": "卡片、按鈕、色票、下載列都是錯位紙層加柔陰影。主色 #687C70 不變；不用母品牌黃、不做玻璃或漸層、不用新粗野硬框。",
                "rules": [
                    ("主色鎖定", "霧苔綠 #687C70 只用於標誌、頭像底與大面積品牌色。不改 HEX。"),
                    ("衍伸三色", "書頁紙 #F3EED9、苔墨 #1A221E、書籤銅 #C9A55C。正文用苔墨，不用霧苔綠當小字。"),
                    ("紙層", "上層書頁、中層牛皮紙、底層霧苔綠。陰影帶位移與柔邊。書籤銅只出現一次。"),
                    ("不做的", "母品牌黃 #FFDE34、毛玻璃、漸層、金屬拉絲、6px 硬偏移新粗野框。"),
                ],
            },
            "en": {
                "title": "Surface · Layered papercraft",
                "p": "The Rest Book CIS page is layered papercraft: offset page sheets, a soft cast shadow, Mist Moss as a physical under-sheet, ticket brass as one bookmark. The brand colour stays Mist Moss; only derived colours change. The three logo colour versions stay as they are.",
                "demo_b": "Paper layers",
                "demo_s": "Offset sheets · soft shadow · one bookmark",
                "token": "#F3EED9 sheets + #687C70 underlay + #C9A55C bookmark + 8/16px offset layers",
                "rule_b": "Layered papercraft surface",
                "rule_d": "Cards, buttons, swatches and download rows are offset paper sheets with a soft shadow. Brand colour #687C70 does not change. No master-brand yellow, no glass, no gradients, no neo-brutalist hard frame.",
                "rules": [
                    ("Brand colour locked", "Mist Moss #687C70 is for the logo, avatar ground and large brand fields. Do not change the HEX."),
                    ("Three derived colours", "Page paper #F3EED9, moss ink #1A221E, ticket brass #C9A55C. Body text in moss ink, never Mist Moss at small sizes."),
                    ("Layers", "A page sheet, a kraft sheet, a Mist Moss under-sheet. Shadows have offset and blur. Ticket brass appears once."),
                    ("Never", "Master-brand yellow #FFDE34, frosted glass, gradients, brushed metal, or a 6px hard neo-brutalist frame."),
                ],
            },
            "ja": {
                "title": "表面 · レイヤード・ペーパークラフト",
                "p": "約書旅 CIS ページの表面はレイヤード・ペーパークラフトです。ずれた書頁、やわらかい影、ミストモスを一枚の紙、しおり銅は一条だけ。ブランドカラーはミストモスのまま、派生色だけ変えます。ロゴの3配色は変更しません。",
                "demo_b": "紙層",
                "demo_s": "ずれた書頁 · やわらかい影 · しおり一条",
                "token": "#F3EED9 sheets + #687C70 underlay + #C9A55C bookmark + 8/16px offset layers",
                "rule_b": "レイヤード・ペーパークラフトの表面",
                "rule_d": "カード、ボタン、スウォッチ、ダウンロード列はずれた紙層とやわらかい影。主色 #687C70 は変えません。マスターブランドの黄色、ガラス、グラデーション、ネオブルータリズムのハード枠は使いません。",
                "rules": [
                    ("主色は固定", "ミストモス #687C70 はロゴ、アイコン背景、大きな色面だけ。HEX は変えません。"),
                    ("派生3色", "書頁紙 #F3EED9、苔墨 #1A221E、しおり銅 #C9A55C。本文は苔墨。小さな文字にミストモスは使いません。"),
                    ("紙層", "書頁、クラフト、ミストモスの下紙。影はずれとぼかし。しおり銅は一度だけ。"),
                    ("しないこと", "マスターブランドの黄色 #FFDE34、すりガラス、グラデーション、金属ヘアライン、6px のハードなネオブルータリズム枠。"),
                ],
            },
        },
        "cases": {
            "zh": {
                "title": "應用 · 案例",
                "p": "標誌落到約書旅會碰到的物件。紙層疊合，霧苔綠當實體紙，書籤銅只當一條書籤。",
                "items": [
                    ("lg", "sign", "門口招牌", "霧苔綠底、紙白反白標誌。黃不進畫面。"),
                    ("sm", "door", "靜讀室門牌", "一室一牌。寫靜讀室，以品牌與功能稱呼。"),
                    ("md", "og", "分享圖", "OG 1200 × 630。左霧苔綠、右書頁紙。"),
                    ("md", "ticket", "入場票卡", "書頁紙票面、書籤銅點綴。按時段付空間使用費。"),
                    ("sm", "seat", "席位牌", "短句、無驚嘆號。這一席有人正在閱讀。"),
                    ("sm", "mark", "淋浴間標示", "單獨圖形。moji 用墨色線，不換成品牌色。"),
                    ("sm", "ribbon", "書籤", "書籤銅一條。標誌只放紙色面。"),
                    ("sm", "ig", "IG 貼文", "1080 × 1350。@emoji0701。橫式標誌壓在霧苔綠紙層。"),
                    ("sm", "book", "書腰", "霧苔綠腰封。不重打字標、不填斷口。"),
                    ("sm", "door", "桌牌", "書頁紙小卡。空間規範用短句。"),
                    ("md", "way", "方向指標", "貴賓室、靜讀室、交誼廳。不寫樓別。"),
                    ("md", "sign", "手沖菜單頭", "母品牌不進子品牌色面。約書旅只用霧苔綠與紙墨。"),
                ],
            },
            "en": {
                "title": "Applications",
                "p": "The mark on objects Rest Book actually uses. Paper layers; Mist Moss as a sheet; ticket brass as one bookmark.",
                "items": [
                    ("lg", "sign", "Door sign", "Mist Moss ground, paper knockout mark. Yellow stays off the face."),
                    ("sm", "door", "Quiet-room plaque", "One plaque per room. Named by function, never by storey."),
                    ("md", "og", "Share image", "OG 1200 × 630. Mist Moss left, page paper right."),
                    ("md", "ticket", "Entry ticket", "Page-paper stock, a brass tick. A space-use fee by time."),
                    ("sm", "seat", "Seat card", "Short lines, no exclamation. This seat is reading."),
                    ("sm", "mark", "Shower sign", "Symbol only. moji in ink lines, not the brand colour."),
                    ("sm", "ribbon", "Bookmark", "One brass strip. The mark sits on paper, never on brass."),
                    ("sm", "ig", "Instagram post", "1080 × 1350. @emoji0701. Horizontal mark on a Mist Moss sheet."),
                    ("sm", "book", "Belly band", "Mist Moss wrap. Never retype the wordmarks or close the breaks."),
                    ("sm", "door", "Table sign", "A page-paper card. House rules in short lines."),
                    ("md", "way", "Wayfinding", "Lounge, quiet room, sitting room. Named by brand and function."),
                    ("md", "sign", "Pour-over menu head", "The parent yellow never enters this colour field. Rest Book uses Mist Moss, paper and ink."),
                ],
            },
            "ja": {
                "title": "展開 · 事例",
                "p": "約書旅が実際に触れる物の上のマーク。紙層。ミストモスは一枚の紙、しおり銅は一条。",
                "items": [
                    ("lg", "sign", "玄関サイン", "ミストモス地に紙白抜き。黄は面に入れない。"),
                    ("sm", "door", "静読室の札", "一室一枚。機能で呼び、階数では書かない。"),
                    ("md", "og", "シェア画像", "OG 1200 × 630。左ミストモス、右書頁紙。"),
                    ("md", "ticket", "入場チケット", "書頁紙の券面、しおり銅の点。時間ごとのスペース利用料。"),
                    ("sm", "seat", "座席札", "短文、感嘆符なし。この席は読書中。"),
                    ("sm", "mark", "シャワー室の表示", "シンボルのみ。moji は墨の線で、ブランドカラーに置き換えない。"),
                    ("sm", "ribbon", "しおり", "しおり銅一条。マークは紙面に置き、銅の地には置かない。"),
                    ("sm", "ig", "IG 投稿", "1080 × 1350。@emoji0701。横型マークをミストモスの紙層に。"),
                    ("sm", "book", "帯", "ミストモスの帯。ロゴタイプを打ち直さず、切れを埋めない。"),
                    ("sm", "door", "卓上サイン", "書頁紙の小カード。場の約束は短文。"),
                    ("md", "way", "誘導", "ラウンジ、静読室、談話室。ブランドと機能で呼ぶ。"),
                    ("md", "sign", "ハンドドリップの見出し", "マスターブランドの黄はこの色面に入らない。約書旅はミストモスと紙と墨。"),
                ],
            },
        },
    },
]

MASTER = {"zh": "言文字｜台灣人才聚落", "en": "emoji — Taiwan Talent Hub", "ja": "言文字｜台湾タレントハブ"}

# Template strings. {zh}/{latin} etc. are filled with str.format.
T = {
    "zh": {
        "site": "言文字 CIS", "brands": "子品牌", "nav_label": "子品牌", "logo_alt": "言文字",
        "foot": "子品牌識別 · 更新", "master_cis": "母品牌 CIS",
        "title": "{zh} {latin} · 子品牌識別 · 言文字 CIS",
        "desc": "{zh}（{latin}）品牌識別：名稱寫法、標誌、品牌色、社群頭像、使用原則與 Illustrator 原始檔。言文字｜台灣人才聚落子品牌。",
        "facts": ("業態", "時段", "對象"), "links": ("官網介紹頁", "標誌", "原始檔"), "primary_alt": "{zh} 主標誌",
        "s_name": "名稱 · Naming", "s_name_p": "對內對外寫法固定。中英並置用全形括號或間隔點。",
        "n_zh": "中文", "n_zh_p": "不加引號、不加「店」等字尾。",
        "n_en": "English", "n_en_p": "內文寫法固定。標誌上的「{logo_latin}」是字標造型，不用來排內文。",
        "n_pair": "並置", "n_pair_b": "{zh}（{latin}）", "n_pair_p": "標題或卡片也可寫「{zh} {latin}」。",
        "n_master": "與母品牌", "n_master_b": "{zh} · {master}",
        "n_master_p": "子品牌不取代母品牌。對外文件、名片、招牌與官網，母品牌名稱或標誌至少出現一次；兩個標誌並列時以 1px 線或余白分開，不得組成新的 lockup。",
        "s_logo": "標誌 · Logo", "primary": "主標誌", "primary_p": "版面允許時優先使用 LOGO 0{n}。",
        "narrow": "窄幅版面", "narrow_p": "橫幅、招牌、頁首等扁長空間使用 LOGO 0{n}。",
        "dl_png": "下載 PNG", "logo_note": "預覽為壓縮圖；「下載 PNG」為原始透明底檔，寬約 4500 px。",
        "s_color": "色彩 · Color",
        "s_color_p": "每個子品牌只有一個品牌色，搭配母品牌的紙與墨。言文字的黃（#FFDE34）屬於母品牌，不用在子品牌標誌與品牌色面上。",
        "c_brand": "品牌色：標誌、頭像底色、小面積色塊", "paper": "紙 · Paper", "paper_p": "版面底色", "ink": "墨 · Ink", "ink_p": "內文與標題",
        "color_note": "品牌色由設計方輸出的 PNG 取樣，用於螢幕。原始檔未附 CMYK 與 Pantone，印刷前請以 AI 原始檔打樣確認。",
        "s_avatar": "社群頭像 · Avatar", "s_avatar_p": "品牌色底反白，正方形 4500 px。Instagram、Facebook、LINE 與 Google 商家的圓形裁切都放得下。",
        "s_usage": "使用原則 · Usage", "s_usage_p": "子品牌標誌目前是設計方的初步可用版本（2026-10-12）。以下規則先比照母品牌 CIS，正式版定案後更新。",
        "rules": [
            ("維持原比例", "不拉寬、壓扁、傾斜，不加描邊、陰影或漸層。"),
            ("不改色", "只用品牌色、白色反白與墨色三種。其他配色要先定案。"),
            ("留白", "標誌四周至少保留字標高度 ¼ 的空白。"),
            ("安靜的底", "放在紙色、白色或品牌色底上；照片上只放在乾淨、低對比的區域。"),
            ("不自行重組", "不拆開圖形標與字標重排，也不用字型重打字標。需要新的組合請找設計方。"),
            ("頭像用正方形檔", "社群頭像一律用 04 的正方形檔，不把透明底標誌自行疊上色塊。"),
        ],
        "moji_label": "角色 moji · {state}", "moji_p": "{zh}的店內物件可以用 moji 的這個狀態；moji 用墨色線，不換成品牌色。",
        "s_source": "原始檔 · Source", "s_source_p": "Adobe Illustrator，10 個 1080 × 1080 pt 畫板（PDF 相容，可用 Acrobat 預覽）。印刷、改尺寸或輸出其他格式從這份開始。",
        "source_meta": "Illustrator · 透明底標誌 5 款＋正方形頭像 5 款", "dl_ai": "下載 AI", "others": "其他子品牌",
        # index
        "i_title": "子品牌 · 在咖啡、三點水、等等空間、約書旅 · 言文字 CIS",
        "i_desc": "言文字｜台灣人才聚落的四個子品牌：在咖啡（at cafe）、三點水（3AM）、等等空間（Stay Square）、約書旅（Rest Book）。名稱、標誌、品牌色、社群頭像與原始檔。",
        "i_eyebrow": "Brand architecture · 子品牌", "i_h1": "一個聚落，四個子品牌",
        "i_lede": "言文字｜台灣人才聚落是母品牌。在咖啡、三點水、等等空間與約書旅是在聚落裡營運的子品牌，各有自己的標誌與品牌色，共用母品牌的紙、墨與余白。",
        "i_master_label": "母品牌 · Master brand", "i_master_sub": "emoji — Taiwan Talent Hub · 余白、名稱、標誌、色彩、字體與角色 moji",
        "i_brand_alt": "{zh} 標誌", "i_common": "共同規則", "i_common_p": "子品牌一起出現時，照這張表寫，照這個順序排。",
        "i_th": ("子品牌", "內文寫法", "標誌字標", "品牌色", "業態"),
        "i_rules": [
            ("排序固定", "在咖啡、三點水、等等空間、約書旅。標誌並列時同高、等距，不分大小。"),
            ("母品牌在上", "和言文字標誌一起出現時，言文字在上或在左，子品牌在下或在右。"),
            ("黃屬於母品牌", "#FFDE34 只出現在言文字的版面；子品牌各用自己的品牌色。"),
            ("用品牌，不用位置", "對外介紹以品牌與功能稱呼，不以所在位置稱呼。"),
        ],
    },
    "en": {
        "site": "emoji CIS", "brands": "Sub-brands", "nav_label": "Sub-brands", "logo_alt": "emoji",
        "foot": "Sub-brand identity · Updated", "master_cis": "Master brand CIS",
        "title": "{latin} ({zh}) · Sub-brand identity · emoji CIS",
        "desc": "Brand identity for {latin} ({zh}): naming, logo, brand color, social avatars, usage rules and the Illustrator source file. A sub-brand of emoji — Taiwan Talent Hub.",
        "facts": ("Concept", "Hours", "Who"), "links": ("Official page", "Logo", "Source file"), "primary_alt": "{latin} primary logo",
        "s_name": "Naming", "s_name_p": "Write the name the same way everywhere. When pairing Chinese and English, use parentheses or a middle dot.",
        "n_zh": "Chinese", "n_zh_p": "No quotation marks and no suffix such as “store”.",
        "n_en": "English", "n_en_p": "Fixed spelling for running text. The “{logo_latin}” on the logo is lettering, not a way to set text.",
        "n_pair": "Paired", "n_pair_b": "{zh} ({latin})", "n_pair_p": "Titles and cards may also use “{zh} {latin}”.",
        "n_master": "With the master brand", "n_master_b": "{latin} · {master}",
        "n_master_p": "A sub-brand never replaces the master brand. Documents, business cards, signage and the website show the master brand name or logo at least once. When the two logos sit side by side, separate them with a 1px rule or white space; never merge them into a new lockup.",
        "s_logo": "Logo", "primary": "Primary logo", "primary_p": "Use LOGO 0{n} whenever the layout allows.",
        "narrow": "Wide, short layouts", "narrow_p": "Use LOGO 0{n} for banners, signs, page headers and other long, low spaces.",
        "dl_png": "Download PNG", "logo_note": "Previews are compressed. “Download PNG” gives the original transparent file, about 4500 px wide.",
        "s_color": "Color",
        "s_color_p": "Each sub-brand has exactly one brand color, paired with the master brand’s paper and ink. The emoji yellow (#FFDE34) belongs to the master brand and is never used in sub-brand logos or brand color fields.",
        "c_brand": "Brand color: logo, avatar background, small color blocks", "paper": "Paper", "paper_p": "Page background", "ink": "Ink", "ink_p": "Body text and headings",
        "color_note": "Brand colors are sampled from the designer’s PNG exports and are for screens. The source files include no CMYK or Pantone values; proof from the AI source before printing.",
        "s_avatar": "Social avatar", "s_avatar_p": "White on the brand color, 4500 px square. Fits the circular crop on Instagram, Facebook, LINE and Google Business Profile.",
        "s_usage": "Usage", "s_usage_p": "The sub-brand logos are the designer’s preliminary working version (2026-10-12). Until the final version is approved, these rules follow the master brand CIS.",
        "rules": [
            ("Keep the proportions", "Do not stretch, squash or slant it. No outlines, shadows or gradients."),
            ("Keep the colors", "Only the brand color, white knockout and ink. Any other color scheme needs approval first."),
            ("Clear space", "Leave at least ¼ of the wordmark height clear on every side."),
            ("A quiet background", "Place it on paper, white or the brand color. On photos, only over clean, low-contrast areas."),
            ("No rearranging", "Do not split the symbol from the wordmark, and do not retype the wordmark in a font. Ask the designer for new combinations."),
            ("Square files for avatars", "Always use the square files in 04 for social avatars; do not drop the transparent logo onto a color block yourself."),
        ],
        "moji_label": "Character moji · {state}", "moji_p": "In-store items at {latin} can use this moji pose. moji is always drawn in ink, never in the brand color.",
        "s_source": "Source file", "s_source_p": "Adobe Illustrator, 10 artboards at 1080 × 1080 pt (PDF-compatible, previews in Acrobat). Start here for print, resizing or other formats.",
        "source_meta": "Illustrator · 5 transparent logos + 5 square avatars", "dl_ai": "Download AI", "others": "Other sub-brands",
        "i_title": "Sub-brands · at cafe, 3AM, Stay Square, Rest Book · emoji CIS",
        "i_desc": "The four sub-brands of emoji — Taiwan Talent Hub: at cafe (在咖啡), 3AM (三點水), Stay Square (等等空間) and Rest Book (約書旅). Naming, logos, brand colors, social avatars and source files.",
        "i_eyebrow": "Brand architecture", "i_h1": "One hub, four sub-brands",
        "i_lede": "emoji — Taiwan Talent Hub is the master brand. at cafe, 3AM, Stay Square and Rest Book are the sub-brands that run inside the hub. Each has its own logo and brand color, and all share the master brand’s paper, ink and white space.",
        "i_master_label": "Master brand", "i_master_sub": "言文字｜台灣人才聚落 · white space, naming, logo, color, type and the moji character",
        "i_brand_alt": "{latin} logo", "i_common": "Shared rules", "i_common_p": "When the sub-brands appear together, write them as in this table and keep this order.",
        "i_th": ("Sub-brand", "In running text", "Logo lettering", "Brand color", "Concept"),
        "i_rules": [
            ("Fixed order", "at cafe, 3AM, Stay Square, Rest Book. Side by side, the logos share one height and equal spacing — none is bigger."),
            ("Master brand first", "With the emoji logo, emoji goes on top or on the left; the sub-brand goes below or on the right."),
            ("Yellow is the master brand’s", "#FFDE34 appears only in emoji layouts. Each sub-brand uses its own brand color."),
            ("Brands, not locations", "Describe each place by its brand and function, never by its position in the building."),
        ],
    },
    "ja": {
        "site": "言文字 CIS", "brands": "サブブランド", "nav_label": "サブブランド", "logo_alt": "言文字",
        "foot": "サブブランド・アイデンティティ · 更新", "master_cis": "マスターブランド CIS",
        "title": "{zh} {latin} · サブブランド・アイデンティティ · 言文字 CIS",
        "desc": "{zh}（{latin}）のブランドアイデンティティ：名称表記、ロゴ、ブランドカラー、SNS アイコン、使用ルール、Illustrator 元データ。言文字｜台湾タレントハブのサブブランドです。",
        "facts": ("業態", "時間", "対象"), "links": ("公式紹介ページ", "ロゴ", "元データ"), "primary_alt": "{zh} メインロゴ",
        "s_name": "名称 · Naming", "s_name_p": "表記は社内外で統一します。漢字と英字を並べるときは全角括弧か中黒を使います。",
        "n_zh": "中国語", "n_zh_p": "かぎ括弧で囲まず、「店」などの語尾も付けません。",
        "n_en": "English", "n_en_p": "本文の表記はこれで固定です。ロゴ上の「{logo_latin}」はロゴタイプの造形で、本文には使いません。",
        "n_pair": "併記", "n_pair_b": "{zh}（{latin}）", "n_pair_p": "見出しやカードでは「{zh} {latin}」とも書けます。",
        "n_master": "マスターブランドとの関係", "n_master_b": "{zh} · {master}",
        "n_master_p": "サブブランドはマスターブランドに代わるものではありません。対外文書、名刺、看板、公式サイトには、マスターブランドの名称かロゴを少なくとも一度入れます。2つのロゴを並べるときは 1px の線か余白で区切り、新しいロックアップは作りません。",
        "s_logo": "ロゴ · Logo", "primary": "メインロゴ", "primary_p": "レイアウトが許す限り LOGO 0{n} を優先します。",
        "narrow": "横長のレイアウト", "narrow_p": "バナー、看板、ページヘッダーなど横長のスペースには LOGO 0{n} を使います。",
        "dl_png": "PNG をダウンロード", "logo_note": "プレビューは圧縮画像です。「PNG をダウンロード」は透過背景の元データで、幅は約 4500 px です。",
        "s_color": "カラー · Color",
        "s_color_p": "サブブランドのブランドカラーは各1色で、マスターブランドの紙色と墨色と組み合わせます。言文字の黄色（#FFDE34）はマスターブランド専用で、サブブランドのロゴやカラー面には使いません。",
        "c_brand": "ブランドカラー：ロゴ、アイコン背景、小面積の色面", "paper": "紙 · Paper", "paper_p": "背景色", "ink": "墨 · Ink", "ink_p": "本文と見出し",
        "color_note": "ブランドカラーはデザイナー書き出しの PNG から取った画面用の値です。元データに CMYK と Pantone の指定はないため、印刷前に AI 元データで色校正してください。",
        "s_avatar": "SNS アイコン · Avatar", "s_avatar_p": "ブランドカラー地に白抜き、4500 px の正方形。Instagram、Facebook、LINE、Google ビジネスプロフィールの円形トリミングにも収まります。",
        "s_usage": "使用ルール · Usage", "s_usage_p": "サブブランドのロゴは、現在デザイナーによる暫定版（2026-10-12）です。正式版が決まるまで、以下のルールはマスターブランドの CIS に準じます。",
        "rules": [
            ("比率を変えない", "横に伸ばす、つぶす、傾けることはしません。フチ取り、影、グラデーションも付けません。"),
            ("色を変えない", "使うのはブランドカラー、白抜き、墨色の3つだけ。ほかの配色は事前に決定が必要です。"),
            ("余白", "ロゴの周囲には、ロゴタイプの高さの ¼ 以上の余白を確保します。"),
            ("静かな背景", "紙色、白、ブランドカラーの上に置きます。写真の上では、すっきりした低コントラストの部分にだけ置きます。"),
            ("組み替えない", "シンボルとロゴタイプを分けて並べ替えたり、フォントで打ち直したりしません。新しい組み合わせはデザイナーに依頼します。"),
            ("アイコンは正方形データで", "SNS アイコンには必ず 04 の正方形データを使い、透過ロゴを色面に自分で重ねません。"),
        ],
        "moji_label": "キャラクター moji · {state}", "moji_p": "{zh}の店内アイテムには、moji のこのポーズを使えます。moji は墨色の線で描き、ブランドカラーには変えません。",
        "s_source": "元データ · Source", "s_source_p": "Adobe Illustrator、1080 × 1080 pt のアートボード10枚（PDF 互換で Acrobat でもプレビュー可）。印刷、サイズ変更、ほかの形式への書き出しはこのデータから。",
        "source_meta": "Illustrator · 透過ロゴ5種＋正方形アイコン5種", "dl_ai": "AI をダウンロード", "others": "ほかのサブブランド",
        "i_title": "サブブランド · 在咖啡、三點水、等等空間、約書旅 · 言文字 CIS",
        "i_desc": "言文字｜台湾タレントハブの4つのサブブランド、在咖啡（at cafe）、三點水（3AM）、等等空間（Stay Square）、約書旅（Rest Book）。名称、ロゴ、ブランドカラー、SNS アイコン、元データ。",
        "i_eyebrow": "Brand architecture · サブブランド", "i_h1": "ひとつのハブに、4つのサブブランド",
        "i_lede": "言文字｜台湾タレントハブがマスターブランドです。在咖啡、三點水、等等空間、約書旅はハブの中で運営するサブブランドで、それぞれ独自のロゴとブランドカラーを持ち、マスターブランドの紙色、墨色、余白を共有します。",
        "i_master_label": "マスターブランド · Master brand", "i_master_sub": "emoji — Taiwan Talent Hub · 余白、名称、ロゴ、カラー、書体、キャラクター moji",
        "i_brand_alt": "{zh} ロゴ", "i_common": "共通ルール", "i_common_p": "サブブランドを一緒に出すときは、この表のとおりに書き、この順番で並べます。",
        "i_th": ("サブブランド", "本文の表記", "ロゴの文字", "ブランドカラー", "業態"),
        "i_rules": [
            ("順番は固定", "在咖啡、三點水、等等空間、約書旅の順。ロゴを並べるときは同じ高さ・等間隔にし、大小をつけません。"),
            ("マスターブランドが先", "言文字のロゴと一緒に出すときは、言文字を上か左、サブブランドを下か右に置きます。"),
            ("黄色はマスターブランドのもの", "#FFDE34 は言文字の紙面にだけ使います。サブブランドはそれぞれのブランドカラーを使います。"),
            ("場所ではなくブランドで", "対外的な紹介はブランド名と機能で呼び、建物内の位置は書きません。"),
        ],
    },
}

FONT_FAMILIES = {
    "zh": "family=Cormorant+Garamond:ital,wght@0,500;0,600;1,500&family=Noto+Sans+TC:wght@300;400;500;700&family=Noto+Serif+TC:wght@500;700",
    "en": "family=Cormorant+Garamond:ital,wght@0,500;0,600;1,500&family=Noto+Sans+TC:wght@300;400;500;700&family=Noto+Serif+TC:wght@500;700",
    "ja": "family=Cormorant+Garamond:ital,wght@0,500;0,600;1,500&family=Noto+Sans+JP:wght@300;400;500;700&family=Noto+Serif+JP:wght@500;700",
}


def fonts(lang):
    return ('<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>'
            f'<link href="https://fonts.googleapis.com/css2?{FONT_FAMILIES[lang]}&display=swap" rel="stylesheet">')


def u(path):
    return quote(path, safe="/.-_")


def files(slug, kind):
    return sorted(p.name for p in (ASSETS / slug / kind).iterdir() if not p.name.startswith("."))


def name(b, lang):
    """How a brand is called in body copy: Chinese name on zh/ja pages, the English name on en pages."""
    return b["latin"] if lang == "en" else b["zh"]


def master_url(lang):
    return f"{WWW}{PREFIX[lang]}cis/"


def index_url(lang):
    return f"{WWW}{PREFIX[lang]}cis/brands/"


def brand_url(slug, lang):
    if slug in HOSTS:
        return f"https://{HOSTS[slug]}/{PREFIX[lang]}cis"
    return f"{WWW}{PREFIX[lang]}cis/brands/{slug}/"


def lang_switch(lang, urls):
    links = "".join(f'<a href="{urls[l]}" hreflang="{HTML_LANG[l]}" lang="{HTML_LANG[l]}"{" aria-current=\"page\"" if l == lang else ""}>{label}</a>'
                    for l, label in SWITCH)
    return f'<nav class="lang-switch" aria-label="Language">{links}</nav>'


def head(lang, title, desc, urls, extra="", html_class=""):
    canonical = urls[lang]
    alts = "".join(f'<link rel="alternate" hreflang="{HTML_LANG[l]}" href="{urls[l]}">' for l in LANGS)
    alts += f'<link rel="alternate" hreflang="x-default" href="{urls["zh"]}">'
    cls = f' class="{escape(html_class)}"' if html_class else ""
    return (f'<!doctype html><html lang="{HTML_LANG[lang]}"{cls}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
            f'<title>{escape(title)}</title><meta name="description" content="{escape(desc)}"><link rel="canonical" href="{canonical}">{alts}'
            f'<meta property="og:type" content="website"><meta property="og:url" content="{canonical}"><meta property="og:locale" content="{OG_LOCALE[lang]}">'
            f'<meta property="og:title" content="{escape(title)}"><meta property="og:description" content="{escape(desc)}">'
            f'<link rel="icon" href="/cis/logo/favicon.svg" type="image/svg+xml">{fonts(lang)}<link rel="stylesheet" href="/cis/brands/styles.css">{extra}</head>')


def topbar(lang, urls, current):
    """Index page lists every sub-brand. A sub-brand page lives on that brand's own site, so it links only to
    itself and back to the CIS on www, never to sister brands (KK 2026-11-03: each brand site introduces only itself)."""
    t = T[lang]
    links = [("brands", index_url(lang), t["brands"])]
    links += [(b["slug"], brand_url(b["slug"], lang), b["nav"][lang]) for b in BRANDS if current == "brands" or b["slug"] == current]
    nav = "".join(f'<a href="{h}"{" aria-current=\"page\"" if k == current else ""}>{x}</a>' for k, h, x in links)
    return (f'<header class="top"><div class="wrap"><a class="home" href="{master_url(lang)}"><img src="/cis/logo/emoji-mark.svg" alt="" width="22" height="22">{t["site"]}</a>'
            f'<nav class="nav" aria-label="{t["nav_label"]}">{nav}</nav>{lang_switch(lang, urls)}</div></header>')


EMAIL = {'at-cafe': 'contact+atcafe@emoji.tw', '3am': 'contact+3am@emoji.tw',
         'stay-square': 'contact+staysquare@emoji.tw', 'rest-book': 'contact+restbook@emoji.tw'}


def footer(lang, slug=None, updated=UPDATED):
    t = T[lang]
    return (f'<footer class="foot"><div class="wrap"><span>{MASTER[lang]} · {t["foot"]} {updated}</span>'
            f'<span><a href="{master_url(lang)}">{t["master_cis"]}</a> · <a href="{index_url(lang)}">{t["brands"]}</a> · {EMAIL.get(slug, 'contact@emoji.tw')}</span></div></footer>')


def asset_card(lang, slug, kind, i, src, label, solid):
    preview = f"{A}/{slug}/preview/{kind}-0{i}.webp"
    orig = f"{A}/{slug}/{kind}/{u(src)}"
    cls = "card__art card__art--solid" if solid else "card__art card__art--check"
    return (f'<figure class="card"><div class="{cls}"><img src="{preview}" alt="{escape(label)}" loading="lazy"></div>'
            f'<figcaption><span><i>{kind.upper()} 0{i}</i><b>{escape(label)}</b></span><a class="dl" href="{orig}" download>{T[lang]["dl_png"]}</a></figcaption></figure>')


def brand_page(b, lang):
    if b["slug"] == "at-cafe":
        return at_cafe_page(b, lang)
    t, s = T[lang], b["slug"]
    urls = {l: brand_url(s, l) for l in LANGS}
    logos, avatars = files(s, "logo"), files(s, "avatar")
    f = dict(zh=b["zh"], latin=b["latin"], logo_latin=b["logo_latin"], master=MASTER[lang], name=name(b, lang))
    html_cls = b.get("html_class") or ("cis-3am" if s == "3am" else "")
    p = [head(lang, t["title"].format(**f), t["desc"].format(**f), urls, f'<style>:root{{--brand:{b["color"]}}}</style>', html_cls),
         "<body>", topbar(lang, urls, s), "<main>"]
    facts = "".join(f'<div><dt>{k}</dt><dd>{v}</dd></div>' for k, v in zip(t["facts"], (b["role"][lang], b["hours"][lang], b["who"][lang])))
    l1, l2, l3 = t["links"]
    if s == "3am":
        p.append(
            f'<section class="hero hero--noir"><div class="hero--noir__photo" aria-hidden="true">'
            f'<img src="/brand-sites/assets/3am/spread-1440.webp" alt="" width="1440" height="810"></div>'
            f'<div class="wrap hero__grid"><div class="lg-pane lg-pane--copy">'
            f'<p class="eyebrow">Sub-brand {b["no"]} · {MASTER[lang]}</p>'
            f'<h1>{b["zh"]}<span class="latin">{b["latin"]}</span></h1><p class="lede">{b["lede"][lang]}</p>'
            f'<dl class="facts">{facts}</dl>'
            f'<p class="hero__links"><a href="{b["site"][lang]}">{l1}</a><a href="#glass">Liquid Glass</a><a href="#noir">Neo-noir</a></p></div>'
            f'<div class="hero__art"><img src="{A}/{s}/preview/logo-0{b["primary"]}.webp" alt="{escape(t["primary_alt"].format(**f))}"></div></div></section>')
    else:
        p.append(
            f'<section class="hero"><div class="wrap hero__grid"><div>'
            f'<p class="eyebrow">Sub-brand {b["no"]} · {MASTER[lang]}</p>'
            f'<h1>{b["zh"]}<span class="latin">{b["latin"]}</span></h1><p class="lede">{b["lede"][lang]}</p>'
            f'<dl class="facts">{facts}</dl>'
            f'<p class="hero__links"><a href="{b["site"][lang]}">{l1}</a><a href="#logo">{l2}</a><a href="#source">{l3}</a></p></div>'
            f'<div class="hero__art"><img src="{A}/{s}/preview/logo-0{b["primary"]}.webp" alt="{escape(t["primary_alt"].format(**f))}"></div></div></section>')
    # 01 名稱
    p.append(
        f'<section class="sec" id="name"><div class="wrap"><header class="sec__head"><span class="num">01</span><h2>{t["s_name"]}</h2>'
        f'<p>{t["s_name_p"]}</p></header><div class="names">'
        f'<div class="name"><span class="label">{t["n_zh"]}</span><b>{b["zh"]}</b><p>{t["n_zh_p"]}</p></div>'
        f'<div class="name"><span class="label">{t["n_en"]}</span><b class="latin">{b["latin"]}</b><p>{t["n_en_p"].format(**f)}</p></div>'
        f'<div class="name"><span class="label">{t["n_pair"]}</span><b>{t["n_pair_b"].format(**f)}</b><p>{t["n_pair_p"].format(**f)}</p></div>'
        f'<div class="name name--wide"><span class="label">{t["n_master"]}</span><b>{t["n_master_b"].format(**f)}</b>'
        f'<p>{t["n_master_p"]}</p></div>'
        f'</div></div></section>')
    # 02 標誌
    cards = "".join(asset_card(lang, s, "logo", i, fn, lab, False) for i, (fn, lab) in enumerate(zip(logos, b["logos"][lang]), 1))
    p.append(
        f'<section class="sec" id="logo"><div class="wrap"><header class="sec__head"><span class="num">02</span><h2>{t["s_logo"]}</h2>'
        f'<p>{b["mark"][lang]}</p></header>'
        f'<div class="pair"><div class="pair__item"><span class="label">{t["primary"]}</span><p>{t["primary_p"].format(n=b["primary"])}</p></div>'
        f'<div class="pair__item"><span class="label">{t["narrow"]}</span><p>{t["narrow_p"].format(n=b["horizontal"])}</p></div></div>'
        f'<div class="grid grid--logo">{cards}</div><p class="note">{t["logo_note"]}</p></div></section>')
    # 03 色彩
    color_p = b["color_p"][lang] if "color_p" in b else t["s_color_p"]
    brand_sw = (f'<div class="sw sw--brand"><div class="sw__chip"></div><div class="sw__meta"><b>{b["color_name"][lang]}</b>'
                f'<code>{b["color"]}</code><span>RGB {b["rgb"]}</span><span>{t["c_brand"]}</span></div></div>')
    if "derived" in b:
        extra_sw = "".join(
            f'<div class="sw"><div class="sw__chip" style="background:{d["hex"]}"></div><div class="sw__meta"><b>{d["name"][lang]}</b>'
            f'<code>{d["hex"]}</code><span>RGB {d["rgb"]}</span><span>{d["use"][lang]}</span></div></div>'
            for d in b["derived"]
        )
    else:
        extra_sw = (
            f'<div class="sw"><div class="sw__chip" style="background:#FBFAF6;border-bottom:1px solid var(--line)"></div><div class="sw__meta"><b>{t["paper"]}</b><code>#FBFAF6</code><span>RGB 251 250 246</span><span>{t["paper_p"]}</span></div></div>'
            f'<div class="sw"><div class="sw__chip" style="background:#1B1A17"></div><div class="sw__meta"><b>{t["ink"]}</b><code>#1B1A17</code><span>RGB 27 26 23</span><span>{t["ink_p"]}</span></div></div>'
        )
    p.append(
        f'<section class="sec" id="color"><div class="wrap"><header class="sec__head"><span class="num">03</span><h2>{t["s_color"]}</h2>'
        f'<p>{color_p}</p></header>'
        f'<div class="swatches">{brand_sw}{extra_sw}</div>'
        f'<p class="note">{b["color_note"][lang] if "color_note" in b else t["color_note"]}</p></div></section>')
    # 04 頭像
    cards = "".join(asset_card(lang, s, "avatar", i, fn, lab, True) for i, (fn, lab) in enumerate(zip(avatars, b["avatars"][lang]), 1))
    p.append(
        f'<section class="sec" id="avatar"><div class="wrap"><header class="sec__head"><span class="num">04</span><h2>{t["s_avatar"]}</h2>'
        f'<p>{t["s_avatar_p"]}</p></header>'
        f'<div class="grid grid--3" style="--cols:{len(avatars)}">{cards}</div></div></section>')
    # 05 使用原則
    svg, mj = b["moji"][0], b["moji"][1][lang]
    usage_rules = list(b["rules"][lang] if "rules" in b else t["rules"])
    if "glass" in b:
        usage_rules.append((b["glass"][lang]["rule_b"], b["glass"][lang]["rule_d"]))
    if "noir" in b:
        usage_rules.append((b["noir"][lang]["rule_b"], b["noir"][lang]["rule_d"]))
    if "paper" in b:
        usage_rules.append((b["paper"][lang]["rule_b"], b["paper"][lang]["rule_d"]))
    rr = "".join(f'<div class="rule"><b>{x}</b><p>{d}</p></div>' for x, d in usage_rules)
    p.append(
        f'<section class="sec" id="usage"><div class="wrap"><header class="sec__head"><span class="num">05</span><h2>{t["s_usage"]}</h2>'
        f'<p>{b["usage_p"][lang] if "usage_p" in b else t["s_usage_p"]}</p></header>'
        f'<div class="rules">{rr}</div>'
        f'<div class="moji"><img src="/cis/moji/assets/{svg}" alt="moji · {mj[0]}" width="120" height="120"><div><span class="label">{t["moji_label"].format(state=mj[0])}</span>'
        f'<p>{mj[1]}{" " if lang == "en" else ""}{t["moji_p"].format(**f)}</p></div></div></div></section>')
    # 06 原始檔
    if "sources" in b:
        srcs = [(fn, meta[lang], b["dl"][lang]) for fn, meta in b["sources"]]
    else:
        srcs = [(files(s, "source")[0], t["source_meta"], t["dl_ai"])]
    links = "".join(f'<a class="source" href="{A}/{s}/source/{u(fn)}" download><span><b>{escape(fn)}</b><span>{meta}</span></span><em>{dl}</em></a>' for fn, meta, dl in srcs)
    p.append(
        f'<section class="sec" id="source"><div class="wrap"><header class="sec__head"><span class="num">06</span><h2>{t["s_source"]}</h2>'
        f'<p>{b["source_p"][lang] if "source_p" in b else t["s_source_p"]}</p></header>'
        f'{links}</div></section>')
    if "glass" in b:
        g = b["glass"][lang]
        specs = "".join(f'<div class="rule"><b>{x}</b><p>{d}</p></div>' for x, d in g["rules"])
        examples = ""
        if g.get("examples"):
            TAM = "/brand-sites/assets/3am/"
            photos = {
                "combo": TAM + "bite-karaage-720.webp",
                "caption": TAM + "seat-vinyl-540.webp",
                "copy": TAM + "spread-1440.webp",
                "book": TAM + "bite-beer-720.webp",
            }
            bits = []
            for kind, title, sub in g["examples"]:
                photo = photos.get(kind)
                inner = f'<b>{escape(title)}</b><span>{escape(sub)}</span>'
                if kind == "nav":
                    bits.append(f'<article class="lg-ex lg-ex--nav"><div class="lg-nav">{inner}</div></article>')
                elif kind == "chip":
                    bits.append(f'<article class="lg-ex lg-ex--chip"><div class="lg-chip">{inner}</div></article>')
                elif photo:
                    bits.append(
                        f'<article class="lg-ex lg-ex--{kind}"><div class="lg-ex__photo"><img src="{photo}" alt="" loading="lazy">'
                        f'<div class="lg-pane">{inner}</div></div></article>')
                else:
                    bits.append(f'<article class="lg-ex"><div class="lg-pane">{inner}</div></article>')
            examples = f'<div class="lg-gallery">{"".join(bits)}</div>'
        p.append(
            f'<section class="sec" id="glass"><div class="wrap"><header class="sec__head"><span class="num">07</span><h2>{g["title"]}</h2>'
            f'<p>{g["p"]}</p></header>'
            f'<div class="glass-demo" aria-hidden="true"><div class="glass-demo__pane"><b>{g["demo_b"]}</b><span>{g["demo_s"]}</span></div></div>'
            f'{examples}'
            f'<div class="rules">{specs}</div><p class="note"><code>{g["token"]}</code></p></div></section>')
    if "noir" in b:
        g = b["noir"][lang]
        specs = "".join(f'<div class="rule"><b>{x}</b><p>{d}</p></div>' for x, d in g["rules"])
        TAM = "/brand-sites/assets/3am/"
        p.append(
            f'<section class="sec" id="noir"><div class="wrap"><header class="sec__head"><span class="num">08</span><h2>{g["title"]}</h2>'
            f'<p>{g["p"]}</p></header>'
            f'<div class="noir-demo" aria-hidden="true"><div class="noir-demo__pane"><b>{g["demo_b"]}</b><span>{g["demo_s"]}</span></div></div>'
            f'<div class="noir-shots">'
            f'<figure class="noir-shot"><img src="{TAM}bite-karaage-720.webp" alt="" loading="lazy"><figcaption>{g["rules"][0][0]}</figcaption></figure>'
            f'<figure class="noir-shot"><img src="{TAM}seat-vinyl-540.webp" alt="" loading="lazy"><figcaption>{g["rules"][1][0]}</figcaption></figure>'
            f'<figure class="noir-shot"><img src="{TAM}bite-beer-720.webp" alt="" loading="lazy"><figcaption>{g["rules"][2][0]}</figcaption></figure>'
            f'</div>'
            f'<div class="rules">{specs}</div><p class="note"><code>{g["token"]}</code></p></div></section>')
    if "paper" in b:
        g = b["paper"][lang]
        specs = "".join(f'<div class="rule"><b>{x}</b><p>{d}</p></div>' for x, d in g["rules"])
        p.append(
            f'<section class="sec" id="paper"><div class="wrap"><header class="sec__head"><span class="num">07</span><h2>{g["title"]}</h2>'
            f'<p>{g["p"]}</p></header>'
            f'<div class="paper-demo" aria-hidden="true"><div class="paper-demo__pane"><b>{g["demo_b"]}</b><span>{g["demo_s"]}</span></div></div>'
            f'<div class="rules">{specs}</div><p class="note"><code>{g["token"]}</code></p></div></section>')
    if "cases" in b:
        c = b["cases"][lang]
        logo = f'{A}/{s}/preview/logo-01.webp'
        hz = f'{A}/{s}/preview/logo-02.webp'
        mark = f'{A}/{s}/preview/logo-04.webp'
        moji = "/cis/moji/assets/moji-rest.svg"
        way = {"zh": ("貴賓室", "靜讀室"), "en": ("Lounge", "Quiet room"), "ja": ("ラウンジ", "静読室")}[lang]
        seat = {"zh": "這一席，有人正在閱讀。", "en": "This seat is reading.", "ja": "この席は読書中。"}[lang]
        stage = {
            "sign": f'<div class="rb-sign"><img src="{hz}" alt=""><p>{escape(b["zh"] if lang != "en" else b["latin"])}</p></div>',
            "door": f'<div class="rb-door"><img src="{mark}" alt=""><p>{escape(c["items"][1][2])}</p></div>',
            "og": (
                f'<div class="rb-og"><div class="rb-og__mark"><img src="{logo}" alt=""></div>'
                f'<div class="rb-og__copy"><strong>{escape(b["zh"])}</strong>'
                f'<span class="latin">{escape(b["latin"])}</span></div></div>'
            ),
            "ticket": f'<div class="rb-ticket"><img src="{hz}" alt=""><em>REST BOOK</em></div>',
            "seat": f'<div class="rb-seat"><img src="{moji}" alt=""><p>{escape(seat)}</p></div>',
            "mark": f'<div class="rb-mark"><img src="{mark}" alt=""></div>',
            "ribbon": f'<div class="rb-ribbon"><img src="{mark}" alt=""></div>',
            "ig": f'<div class="rb-ig"><div class="rb-ig__head"><img src="{hz}" alt=""></div><div class="rb-ig__body">{escape(b["zh"])}</div></div>',
            "book": f'<div class="rb-book"><img src="{mark}" alt=""><i></i></div>',
            "way": f'<div class="rb-way"><b>{escape(way[0])}</b><b>{escape(way[1])}</b></div>',
        }
        figs = []
        for size, kind, title, desc in c["items"]:
            inner = stage.get(kind, stage["mark"])
            figs.append(
                f'<figure class="rb-case rb-case--{size}"><div class="rb-case__stage" aria-hidden="true">{inner}</div>'
                f'<figcaption><b>{escape(title)}</b><span>{escape(desc)}</span></figcaption></figure>'
            )
        p.append(
            f'<section class="sec" id="cases"><div class="wrap"><header class="sec__head"><span class="num">08</span><h2>{c["title"]}</h2>'
            f'<p>{c["p"]}</p></header><div class="rb-cases">{"".join(figs)}</div></div></section>')
    p += ["</main>", footer(lang, s), "</body></html>"]
    return "".join(p)


# ---------------------------------------------------------------------------
# 在咖啡 at cafe：/cis 依《在咖啡 CIS 品牌手冊 v0.1》（2026-12，01–09 章）呈現。
# 手冊內文抽成 tools/at_cafe_cis/body.html（{{key}} 佔位）＋ strings.json（zh 為手冊原文；en/ja 為翻譯），
# 樣式 public/brand-sites/at-cafe-cis-manual.css 全部限定在 html.cis-at-cafe，互動 public/brand-sites/at-cafe-cis-manual.js。
# 原有的名稱、標誌 5 款、頭像 5 款、AI 原始檔與母品牌關係保留在 #name #logo #avatar #source；
# 舊版三色與使用原則改以手冊第 02、03、09 章為準，不再另列。
# ---------------------------------------------------------------------------
import json
import re

ATC_DIR = ROOT / "tools" / "at_cafe_cis"
ATC_FONTS = ('<link href="https://fonts.googleapis.com/css2?family=Press+Start+2P&family=VT323&display=swap" rel="stylesheet">')
ATC_KIT_NUM = ("A", "B", "C", "D")


def _atc_text(v, lang):
    """zh strings are copied from the manual's HTML verbatim (already escaped); translations are plain text."""
    if lang == "zh":
        return v
    v = re.sub(r"&(?!(?:[a-zA-Z]+|#\d+|#x[0-9a-fA-F]+);)", "&amp;", v)
    return v.replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")


def at_cafe_page(b, lang):
    t, s = T[lang], b["slug"]
    data = json.loads((ATC_DIR / "strings.json").read_text(encoding="utf-8"))
    zh = data["zh"]
    loc = data.get(lang, zh) if lang != "zh" else zh
    strings = dict(zh["strings"]); strings.update(loc["strings"])
    missing = [k for k in zh["strings"] if k not in loc["strings"]]
    if lang != "zh" and missing:
        raise SystemExit(f"at-cafe CIS {lang}: missing {len(missing)} strings, e.g. {missing[:5]}")
    body = (ATC_DIR / "body.html").read_text(encoding="utf-8")
    body = re.sub(r"\{\{(\w+)\}\}", lambda m: _atc_text(strings[m.group(1)], lang), body)
    body = body.replace("https://atcafe.emoji.tw/brand-sites/", "/brand-sites/")
    assert "{{" not in body
    urls = {l: brand_url(s, l) for l in LANGS}
    logos, avatars = files(s, "logo"), files(s, "avatar")
    f = dict(zh=b["zh"], latin=b["latin"], logo_latin=b["logo_latin"], master=MASTER[lang], name=name(b, lang))
    extra = (f'<style>:root{{--brand:{b["color"]}}}</style>{ATC_FONTS}'
             '<link rel="stylesheet" href="/brand-sites/at-cafe-cis-manual.css">')
    p = [head(lang, t["title"].format(**f), t["desc"].format(**f), urls, extra, "cis-at-cafe"), "<body>", topbar(lang, urls, s)]
    # manual top menu + title screen
    i = body.index('<main class="pwrap atc-main">')
    p.append(body[:i])
    p.append('<main class="pwrap atc-main"><div class="atc-kit">')
    # A 名稱（含與母品牌的關係）
    p.append(
        f'<section class="sec" id="name"><header class="sec__head"><span class="num">{ATC_KIT_NUM[0]}</span><h2>{t["s_name"]}</h2>'
        f'<p>{t["s_name_p"]}</p></header><div class="names">'
        f'<div class="name"><span class="label">{t["n_zh"]}</span><b>{b["zh"]}</b><p>{t["n_zh_p"]}</p></div>'
        f'<div class="name"><span class="label">{t["n_en"]}</span><b class="latin">{b["latin"]}</b><p>{t["n_en_p"].format(**f)}</p></div>'
        f'<div class="name"><span class="label">{t["n_pair"]}</span><b>{t["n_pair_b"].format(**f)}</b><p>{t["n_pair_p"].format(**f)}</p></div>'
        f'<div class="name name--wide"><span class="label">{t["n_master"]}</span><b>{t["n_master_b"].format(**f)}</b>'
        f'<p>{t["n_master_p"]}</p></div></div></section>')
    # B 標誌 5 款下載
    cards = "".join(asset_card(lang, s, "logo", i, fn, lab, False) for i, (fn, lab) in enumerate(zip(logos, b["logos"][lang]), 1))
    p.append(
        f'<section class="sec" id="logo"><header class="sec__head"><span class="num">{ATC_KIT_NUM[1]}</span><h2>{t["s_logo"]}</h2>'
        f'<p>{b["mark"][lang]}</p></header>'
        f'<div class="pair"><div class="pair__item"><span class="label">{t["primary"]}</span><p>{t["primary_p"].format(n=b["primary"])}</p></div>'
        f'<div class="pair__item"><span class="label">{t["narrow"]}</span><p>{t["narrow_p"].format(n=b["horizontal"])}</p></div></div>'
        f'<div class="grid grid--logo">{cards}</div><p class="note">{t["logo_note"]}</p></section>')
    # C 頭像 5 款下載
    cards = "".join(asset_card(lang, s, "avatar", i, fn, lab, True) for i, (fn, lab) in enumerate(zip(avatars, b["avatars"][lang]), 1))
    p.append(
        f'<section class="sec" id="avatar"><header class="sec__head"><span class="num">{ATC_KIT_NUM[2]}</span><h2>{t["s_avatar"]}</h2>'
        f'<p>{t["s_avatar_p"]}</p></header><div class="grid grid--3">{cards}</div></section>')
    # D AI 原始檔
    src = files(s, "source")[0]
    p.append(
        f'<section class="sec" id="source"><header class="sec__head"><span class="num">{ATC_KIT_NUM[3]}</span><h2>{t["s_source"]}</h2>'
        f'<p>{t["s_source_p"]}</p></header>'
        f'<a class="source" href="{A}/{s}/source/{u(src)}" download><span><b>{escape(src)}</b><span>{t["source_meta"]}</span></span><em>{t["dl_ai"]}</em></a></section>')
    p.append('</div>')
    p.append(body[i + len('<main class="pwrap atc-main">'):])
    js = dict(loc["js"]) if lang != "zh" else zh["js"]
    payload = json.dumps(js, ensure_ascii=False).replace("</", "<\\/")
    p.append(f'<script type="application/json" id="atc-cis-data">{payload}</script>'
             '<script src="/brand-sites/at-cafe-cis-manual.js" defer></script>')
    p += [footer(lang, s, b.get("updated", UPDATED)), "</body></html>"]
    return "".join(p)


def index_page(lang):
    t = T[lang]
    urls = {l: index_url(l) for l in LANGS}
    p = [head(lang, t["i_title"], t["i_desc"], urls), "<body>", topbar(lang, urls, "brands"), "<main>"]
    p.append(f'<section class="hero hero--index"><div class="wrap"><p class="eyebrow">{t["i_eyebrow"]}</p>'
             f'<h1>{t["i_h1"]}</h1><p class="lede">{t["i_lede"]}</p></div></section>')
    master_logo = "emoji-en.svg" if lang == "en" else "emoji-h.svg"
    p.append(f'<section class="sec sec--tight"><div class="wrap"><a class="parent" href="{master_url(lang)}"><img src="/cis/logo/{master_logo}" alt="{MASTER[lang]}"><span><span class="label">{t["i_master_label"]}</span>'
             f'<b>{MASTER[lang]}</b><span>{t["i_master_sub"]}</span></span><em>{t["master_cis"]}</em></a>'
             f'<div class="tree" aria-hidden="true">{"<i></i>" * len(BRANDS)}</div><div class="brands">')
    for b in BRANDS:
        f = dict(zh=b["zh"], latin=b["latin"])
        p.append(f'<a class="brand" href="{brand_url(b["slug"], lang)}" style="--brand:{b["color"]}"><div class="brand__art"><img src="{A}/{b["slug"]}/preview/logo-0{b["primary"]}.webp" alt="{escape(t["i_brand_alt"].format(**f))}"></div>'
                 f'<div class="brand__copy"><span class="label">Sub-brand {b["no"]}</span><h2>{b["zh"]} <span class="latin">{b["latin"]}</span></h2>'
                 f'<p>{b["role"][lang]} · {b["hours"][lang]}</p><span class="brand__color"><i></i>{b["color"]}</span></div></a>')
    p.append('</div></div></section>')
    pair = "{zh}（{latin}）" if lang != "en" else "{latin} ({zh})"
    rows = "".join(f'<tr><th>{b["nav"][lang]}</th><td>{pair.format(zh=b["zh"], latin=b["latin"])}</td><td class="latin">{b["logo_latin"]}</td><td><i style="background:{b["color"]}"></i>{b["color"]}</td><td>{b["role"][lang]}</td></tr>' for b in BRANDS)
    th = "".join(f"<th>{x}</th>" for x in t["i_th"])
    rr = "".join(f'<div class="rule"><b>{x}</b><p>{d}</p></div>' for x, d in t["i_rules"])
    p.append(f'<section class="sec"><div class="wrap"><header class="sec__head"><span class="num">—</span><h2>{t["i_common"]}</h2>'
             f'<p>{t["i_common_p"]}</p></header>'
             f'<div class="table"><table><thead><tr>{th}</tr></thead><tbody>{rows}</tbody></table></div>'
             f'<div class="rules rules--2">{rr}</div></div></section>')
    p += ["</main>", footer(lang), "</body></html>"]
    return "".join(p)


if __name__ == "__main__":
    n = 0
    for lang in LANGS:
        out = PUB / PREFIX[lang] / "cis" / "brands"
        out.mkdir(parents=True, exist_ok=True)
        (out / "index.html").write_text(index_page(lang), encoding="utf-8"); n += 1
        for b in BRANDS:
            d = out / b["slug"]
            d.mkdir(exist_ok=True)
            (d / "index.html").write_text(brand_page(b, lang), encoding="utf-8"); n += 1
    print("wrote", n, "pages (zh-Hant / en / ja)")
