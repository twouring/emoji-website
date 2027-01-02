"""Translate the Chinese transit-pass page without duplicating its layout or price table."""
import html
import re

TRANSLATIONS = {
    '等等出發｜等飛機、等高鐵、等火車、等客運，就來等等空間': ('Transit passes near Taipei Main Station | Stay Square', '台北駅での乗り継ぎプラン｜等等空間 Stay Square'),
    '出示當日交通票券，等等出發方案平日 NT$400／4 小時、NT$800／8 小時；假日 NT$500／4 小時、NT$1,000／8 小時。圖書、淋浴、投影電影與自助吧，讓下一段行程從容開始。': ('Show a same-day travel ticket at Stay Square. Weekdays cost NT$400 for 4 hours or NT$800 for 8 hours. Holiday rates are NT$500 for 4 hours or NT$1,000 for 8 hours.', '当日の交通チケットをご提示ください。平日は4時間NT$400、8時間NT$800、休日は4時間NT$500、8時間NT$1,000。読書やシャワー、映画を楽しめます。'),
    '等等空間 Stay Square': ('Stay Square', '等等空間 Stay Square'),
    '等等出發｜把轉乘空檔，留給自己': ('A break between journeys at Stay Square', '乗り継ぎの合間に、ひと休み'),
    '出示當日交通票券，圖書、淋浴、投影電影與自助吧，讓下一段行程從容開始。': ('Show your ticket for today and take a break with books, showers, movies and refreshments.', '当日の交通チケットを提示して、読書やシャワー、映画、セルフバーをお楽しみください。'),
    '跳至主要內容': ('Skip to main content', '本文へ移動'),
    '主選單': ('Main navigation', 'メインメニュー'),
    '認識等等': ('About', '等等空間について'),
    '空間與設備': ('Spaces', 'スペース'),
    '方案': ('Plans', 'プラン'),
    '等等出發': ('Transit passes', '乗り継ぎプラン'),
    '包場與活動': ('Venue hire', '貸切'),
    '交通與洽詢': ('Visit', 'アクセス'),
    '看方案': ('See rates', '料金を見る'),
    '開啟選單': ('Open menu', 'メニューを開く'),
    '主選單（手機）': ('Mobile navigation', 'モバイルメニュー'),
    '等等出發 · Stay before you go': ('Stay before you go', '出発前のひととき'),
    '下一班車以前，': ('Time to spare?', '次の便まで、'),
    '好好等一次。': ('Take a break.', 'ゆっくりと。'),
    '等飛機、等高鐵、等火車、等客運。出示當日交通票券，把轉乘的空檔留給圖書、淋浴、電影與一杯飲料。': ('Waiting for a flight, train or coach? Show a ticket for travel today and spend the time reading, taking a shower or watching a film with a drink.', '飛行機や台湾高速鉄道、台鉄、長距離バスの待ち時間に。当日のチケットで読書やシャワー、映画、ドリンクを楽しめます。'),
    '看等等出發方案': ('See transit passes', '乗り継ぎプランを見る'),
    '導航到等等空間': ('Get directions', '行き方を見る'),
    '適用當日飛機、高鐵、台鐵或客運票券。': ('Show a flight, Taiwan High Speed Rail, Taiwan Railways or intercity coach ticket for today.', '当日の航空券、台湾高速鉄道、台鉄、長距離バスのいずれかのチケットをご提示ください。'),
    '等等出發的圖書空間實拍，整面書牆與取書梯': ('Bookshelves with a rolling ladder at Stay Square', '本棚と書架用のはしごがある読書スペース'),
    '現場實拍：圖書空間': ('The reading area at Stay Square', '館内の読書スペース'),
    '不是趕路，也不是將就。': ('Set down your bags.', '荷物を置いて、ひと息。'),
    '交通轉乘之間，不一定只能拖著行李找座位。來這裡整理行李、洗個澡、翻幾頁書，或在投影幕前看一段電影；時間到了，再往下一站出發。': ('Repack your luggage, take a shower, read a few pages or catch part of a film before you head out again.', '荷物を整理したり、シャワーを浴びたり、本や映画を楽しんだり。次の出発までくつろいでお過ごしください。'),
    '有地方坐，也有地方放鬆。': ('Find a comfortable spot.', 'くつろげる場所を選ぶ。'),
    '以下照片均為現場實拍。實際可使用的分區與設備，依當日開放狀況而定。': ('These photos show our spaces. Available areas and amenities vary by day.', '写真はすべて館内で撮影したものです。ご利用可能なエリアと設備は当日の状況により異なります。'),
    '書牆內的獨立休憩包廂，鋪有軟墊並掛著布簾': ('A cushioned alcove with a curtain among the bookshelves', '本棚に囲まれた、カーテンとクッション付きの休憩スペース'),
    '獨立休憩包廂': ('Private alcove', '個別休憩スペース'),
    '在有簾幕的安靜角落坐下，等人、等車或收尾一段工作。': ('Draw the curtain for a quiet spot to wait or finish a little work.', 'カーテンのある静かな場所で、人や列車を待ったり、作業を仕上げたりできます。'),
    '包廂內的電視與窗景實拍': ('Screen and window in the movie room', '映像ルームのテレビと窓'),
    '電影室': ('Movie room', '映像ルーム'),
    '100 吋大螢幕＋家庭劇院音響。旅途前後，換一種節奏看完一部片或休息一下。': ('Enjoy a film on a 100-inch screen with home cinema sound.', '100インチの大画面とホームシアターの音響で映画を楽しめます。'),
    '自助吧實拍，含咖啡機與飲品設備': ('Coffee machine and drink dispensers', 'コーヒーマシンとドリンクサーバー'),
    '自助吧': ('Self-service bar', 'セルフバー'),
    '咖啡、茶與零食，讓出發前的等待不必空著肚子。': ('Help yourself to coffee, tea and snacks before you leave.', '出発前にコーヒーやお茶、軽食をどうぞ。'),
    '圖書空間實拍，整面書牆與取書梯': ('A wall of books and a library ladder', '壁一面の本棚とはしご'),
    '圖書空間': ('Reading area', '読書スペース'),
    '走進書牆，挑一本書，讓等待變成一段自己的閱讀時間。': ('Pick a book from the shelves and spend a little time reading.', '本棚から気になる一冊を選び、待ち時間を読書に。'),
    '等等空間的電話亭實拍': ('A phone booth at Stay Square', '館内の電話ブース'),
    '電話亭': ('Phone booths', '電話ブース'),
    '需要通話、視訊或整理下一段行程時，把聲音留在安靜的地方。': ('Make a call, join a video meeting or plan your next stop in peace.', '通話やビデオ会議、旅の予定の確認にご利用ください。'),
    '等等空間的榻榻米區與投影幕實拍': ('Tatami mats and a projection screen', '畳とスクリーンのあるエリア'),
    '榻榻米投影區': ('Tatami screening area', '畳の映写スペース'),
    '脫鞋坐下、看看投影，讓轉乘之間多一段舒展的時間。': ('Take off your shoes and stretch out in front of the screen.', '靴を脱ぎ、畳の上で映像を見ながらゆっくりできます。'),
    '把等候時間，用在自己身上。': ('What your pass includes', 'プランに含まれるもの'),
    '圖書': ('Books', '本'),
    '翻一本書，讓腦袋離開月台與候機室。': ('Spend a few pages away from the platform or gate.', 'ホームや搭乗口を離れて本の世界へ。'),
    '淋浴間': ('Showers', 'シャワー'),
    '出發前或抵達後，先把自己整理好。': ('Freshen up after you arrive or before you leave.', '出発前や到着後にさっぱりと。'),
    '投影電影': ('Movies', '映画'),
    '大螢幕、榻榻米與能安靜坐下來的時間。': ('Watch on the big screen from the tatami mats.', '畳に座って大画面で映画を鑑賞できます。'),
    '咖啡、茶與零食，補上下一段路需要的精神。': ('Coffee, tea and snacks for the trip ahead.', '次の移動に備えてコーヒー、お茶、軽食をどうぞ。'),
    '等等出發方案': ('Transit pass rates', '乗り継ぎプランの料金'),
    '請出示當日交通票券，依使用時數選擇方案。價格含稅。': ('Show your same-day travel ticket and choose a duration. Prices include tax.', '当日の交通チケットを提示し、利用時間をお選びください。料金は税込みです。'),
    '適用票券': ('Accepted tickets', '対象チケット'),
    '飛機・高鐵・台鐵・客運': ('Flight · High-speed rail · Train · Coach', '飛行機・台湾高速鉄道・台鉄・長距離バス'),
    '平日': ('Weekdays', '平日'),
    '4 小時': ('4 hours', '4時間'),
    '8 小時': ('8 hours', '8時間'),
    '假日': ('Holidays', '休日'),
    '帶著當日交通票券來': ('Bring a ticket for today', '当日のチケットを持参'),
    '飛機、高鐵、台鐵或客運皆可。': ('Flight, high-speed rail, train or coach tickets qualify.', '航空券、台湾高速鉄道、台鉄、長距離バスが対象です。'),
    '出示票券': ('Show your ticket', 'チケットを提示'),
    '如需確認適用資格，請聯絡我們。': ('Contact us if you need help confirming eligibility.', '対象かどうかご不明な場合はお問い合わせください。'),
    '選擇 4 或 8 小時': ('Choose 4 or 8 hours', '4時間または8時間を選択'),
    '從容使用空間，時間到了再出發。': ('Enjoy the space until it’s time to leave.', '出発までゆっくりとお過ごしください。'),
    '開啟 Google Maps': ('Open Google Maps', 'Google マップを開く'),
    '詢問方案': ('Ask about passes', 'プランのお問い合わせ'),
    '轉乘之前，先停靠這裡。': ('A short walk from the station', '駅から歩いてすぐ。'),
    '台北車站站前地下街 Z10 出口斜對面，步行約 3–5 分鐘。高鐵、台鐵、捷運與客運轉乘都在步行範圍內。': ('We are a 3–5 minute walk from Exit Z10 of the Taipei Main Station underground mall, across the street. High-speed rail, trains, the MRT and coaches are all within walking distance.', '台北駅前地下街Z10出口の斜め向かい、徒歩約3〜5分。台湾高速鉄道、台鉄、MRT、長距離バスの乗り場はすべて徒歩圏内です。'),
    '查看路線': ('View route', '経路を見る'),
    '地址': ('Address', '住所'),
    '台北市中正區重慶南路一段 11 號': ('No. 11, Sec. 1, Chongqing S. Rd., Zhongzheng District, Taipei', '台北市中正区重慶南路一段11号'),
    '聯絡': ('Contact', 'お問い合わせ'),
    'Stay Square · emoji — Taiwan Talent Hub\u3000© 2026 言文字股份有限公司 統一編號 93537055': ('Stay Square · emoji — Taiwan Talent Hub © 2026 Emoji Co., Ltd. Business registration no. 93537055', 'Stay Square · emoji — Taiwan Talent Hub © 2026 emoji株式会社 統一番号 93537055'),
    '關閉選單': ('Close menu', 'メニューを閉じる'),
    '嗨，我是方方': ('Hi, I’m Fang Fang', 'こんにちは、ファンファンです'),
}

# Translate complete text nodes and labels, failing the build on new untranslated copy.
TRANSLATIONS.update({'語言': ('Language', '言語'), '中': ('中', '中'), '日': ('日', '日')})
FIELD = re.compile(r'(?<=>)[^<]*[\u4e00-\u9fff][^<]*(?=<)|(?<=")[^"<>]*[\u4e00-\u9fff][^"<>]*(?=")')


def build(lang, out_dir):
    index = ('en', 'ja').index(lang)
    prefix = '/' + lang
    locale = ('en_US', 'ja_JP')[index]
    src = (out_dir / 'stay-square-departure.html').read_text(encoding='utf-8')
    page, marker, scripts = src.partition('<script>(function()')
    page = FIELD.sub(lambda m: html.escape(TRANSLATIONS[m[0]][index]), page)
    for label in ('開啟選單', '關閉選單', '嗨，我是方方'):
        scripts = scripts.replace(label, TRANSLATIONS[label][index])
    page = page.replace('lang="zh-Hant"', f'lang="{lang}"', 1)
    base = 'https://staysquare.emoji.tw'
    page = page.replace('content="zh_TW"', f'content="{locale}"')
    if lang == 'ja':
        page = page.replace('family=Noto+Sans+TC:', 'family=Noto+Sans+JP:')
    page = page.replace(f'content="{base}/departure"', f'content="{base}{prefix}/departure"')
    page = page.replace(f'rel="canonical" href="{base}/', f'rel="canonical" href="{base}{prefix}/')
    page = page.replace(f'href="{base}/departure" aria-current="page"', f'href="{base}/departure"')
    page = page.replace(f'<a href="{base}{prefix}/departure">', f'<a href="{base}{prefix}/departure" aria-current="page">')
    page = re.sub(r'href="/(?=[#"])', f'href="{prefix}', page)
    page = re.sub(r'href="/(?=venue"|departure")', f'href="{prefix}/', page)
    return page + marker + scripts
