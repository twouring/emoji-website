import pathlib
import runpy
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]

class KoreanBrandPages(unittest.TestCase):
    def test_korean_pages_exist_and_have_localized_navigation(self):
        for name in ('at-cafe.html', 'at-cafe-book.html'):
            page = (ROOT / 'public/brand-sites/ko' / name).read_text()
            self.assertIn('<html lang="ko">', page)
            self.assertIn('https://atcafe.emoji.tw/ko', page)
            self.assertIn('예약', page)
        book = (ROOT / 'public/brand-sites/ko/at-cafe-book.html').read_text()
        self.assertIn('data-venue="CAFE"', book)
        self.assertIn('name="party_size"', book)
        self.assertIn('https://atcafe.emoji.tw/ko/book', book)

    def test_missing_translation_is_collected(self):
        module = runpy.run_path(str(ROOT / 'tools/build-brand-sites.py'))
        translate = module['t']
        scope = translate.__globals__
        scope['L'] = 'ko'
        scope['KO_MISSING'].clear()
        self.assertEqual(translate('未譯測試字串', 'fallback', '未翻訳'), 'fallback')
        self.assertIn('未譯測試字串', scope['KO_MISSING'])

if __name__ == '__main__':
    unittest.main()
