"""Pruebas del generador, con copias temporales: nunca modifican src/ real."""
import json
import os
import re
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


class BuildTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        shutil.copytree(ROOT / 'src', self.root / 'src')
        (self.root / 'portillo-images').mkdir()
        (self.root / 'portillo-images' / 'fixture.jpg').write_bytes(b'fixture')

    def run_build(self, *args, site_url=None):
        env = {k: v for k, v in os.environ.items() if k != 'SITE_URL'}
        env['PYTHONUTF8'] = '1'
        if site_url is not None:
            env['SITE_URL'] = site_url
        return subprocess.run([sys.executable, str(self.root / 'src/build.py'), *args],
                              capture_output=True, text=True, encoding='utf-8', env=env)

    def change(self, lang, edit):
        path = self.root / 'src' / f'content.{lang}.json'
        data = json.loads(path.read_text(encoding='utf-8'))
        edit(data)
        path.write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')

    def test_home_pages_carry_valid_json_ld(self):
        self.assertEqual(self.run_build().returncode, 0)
        for slug, lang in (('', 'es'), ('en', 'en'), ('pt', 'pt-BR'), ('ru', 'ru'), ('zh', 'zh-Hans')):
            html = (self.root / 'dist' / slug / 'index.html').read_text(encoding='utf-8')
            blocks = re.findall(r'<script type="application/ld\+json">(.*?)</script>', html, re.S)
            self.assertEqual(len(blocks), 1, slug)
            graph = {node['@type']: node for node in json.loads(blocks[0])['@graph']}
            self.assertEqual(graph['WebSite']['url'], 'https://portillokusestudio.com/')
            self.assertEqual(graph['WebSite']['inLanguage'], ['es', 'en', 'pt-BR', 'ru', 'zh-Hans'])
            self.assertEqual(graph['WebPage']['inLanguage'], lang)
            business = graph['LegalService']
            self.assertEqual(business['name'], 'Portillo Kus & Asociados')
            self.assertEqual(business['address']['postalCode'], 'C1035')
            self.assertEqual(len(business['sameAs']), 4)
            self.assertNotIn('aggregateRating', business)
            # Pie y JSON-LD leen la misma config: cada red del JSON-LD está enlazada en el pie.
            footer = html[html.index('<footer'):]
            self.assertTrue(all(f'href="{url}"' in footer for url in business['sameAs']))
            self.assertIn(business['email'], footer)

    def test_header_logo_is_an_image_that_does_not_wait_for_js_or_the_title(self):
        self.assertEqual(self.run_build().returncode, 0)
        for page in ('index.html', 'en/index.html', 'pt/index.html', 'privacidad/index.html'):
            html = (self.root / 'dist' / page).read_text(encoding='utf-8')
            header = re.search(r'<header class="site-header.*?</header>', html, re.S).group(0)
            logo = re.search(r'class="logo"[^>]*><img [^>]*portillo-images/logo\.png[^>]*>', header)
            self.assertIsNotNone(logo, page)
            self.assertIn('alt="Portillo Kus &amp; Asociados"', logo.group(0))
            self.assertIn('loading="eager"', logo.group(0))
            self.assertIn('fetchpriority="low"', logo.group(0))  # el LCP móvil es el título

    def test_normal_output_and_site_url(self):
        result = self.run_build(site_url='https://example.pages.dev')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertNotIn('ADVERTENCIA', result.stdout)
        for slug in ('', 'en', 'pt'):
            html = (self.root / 'dist' / slug / 'index.html').read_text(encoding='utf-8')
            self.assertIn('https://example.pages.dev/portillo-images/og-', html)
            # Una URL que no es la de producción nunca se indexa.
            self.assertIn('<meta name="robots" content="noindex, nofollow">', html)
            # Lo que espera datos del estudio no se genera: la vista previa es lo que se publica.
            self.assertNotIn('[PENDIENTE]', html)
            self.assertNotIn('data-pending=', html)
            self.assertNotIn('pending-flag">', html)
            self.assertNotIn('{{', html)
            self.assertNotIn('vercel.app', html)
        self.assertEqual((self.root / 'dist/portillo-images/fixture.jpg').read_bytes(), b'fixture')
        self.assertFalse((self.root / 'index.html').exists())
        headers = (self.root / 'dist/_headers').read_text(encoding='utf-8')
        self.assertIn('/en/privacy/\n  Cache-Control: public, max-age=0, must-revalidate', headers)
        self.assertIn('/portillo-images/*\n  Cache-Control: public, max-age=31536000, immutable', headers)
        self.assertNotIn('Cache-Control', headers.split('\n\n')[0])
        # A rebuild removes stale output, including obsolete language directories.
        (self.root / 'dist/obsolete.html').write_text('old', encoding='utf-8')
        self.assertEqual(self.run_build().returncode, 0)
        self.assertFalse((self.root / 'dist/obsolete.html').exists())

    def test_missing_headers_preserves_existing_output(self):
        self.assertEqual(self.run_build().returncode, 0)
        before = (self.root / 'dist/index.html').read_bytes()
        (self.root / 'src/_headers').unlink()
        result = self.run_build()
        self.assertEqual(result.returncode, 1)
        self.assertIn('_headers', result.stderr)
        self.assertEqual((self.root / 'dist/index.html').read_bytes(), before)

    def test_missing_and_extra_keys_are_reported_before_writing(self):
        self.change('pt', lambda d: d['nav'].pop('contacto'))
        self.change('en', lambda d: d['nav'].update(unused={}))
        result = self.run_build()
        self.assertEqual(result.returncode, 1)
        self.assertIn('pt: faltan claves: nav.contacto', result.stderr)
        self.assertIn('en: sobran claves: nav.unused', result.stderr)
        self.assertFalse((self.root / 'dist').exists())

    def test_production_reports_visible_pending_in_all_languages_and_preserves_output(self):
        self.assertEqual(self.run_build().returncode, 0)
        before = (self.root / 'dist/index.html').read_bytes()
        # Un pendiente fuera de un bloque condicional llega a la página: bloquea.
        for code in ('es', 'en', 'pt'):
            self.change(code, lambda d: d['hero'].update(sub='[PENDIENTE] ' + d['hero']['sub']))
        result = self.run_build('--produccion')
        self.assertEqual(result.returncode, 1)
        for code in ('es', 'en', 'pt'):
            self.assertIn(f'{code}: hero.sub', result.stderr)
            # Los que esperan datos del estudio están ocultos y no bloquean.
            self.assertNotIn(f'{code}: opiniones.r4_text', result.stderr)
            self.assertNotIn(f'{code}: estudio.team_note', result.stderr)
        self.assertEqual((self.root / 'dist/index.html').read_bytes(), before)
        # Sin --produccion, la vista previa lo muestra con su aclaración.
        self.assertEqual(self.run_build().returncode, 0)
        html = (self.root / 'dist/index.html').read_text(encoding='utf-8')
        self.assertIn('data-pending="hero.sub"', html)
        self.assertIn('<span class="pending-flag">pendiente</span>', html)

    def test_production_hides_blocks_until_the_studio_loads_the_data(self):
        result = self.run_build('--produccion')
        self.assertEqual(result.returncode, 0, result.stderr)
        for slug in ('', 'en', 'pt'):
            html = (self.root / 'dist' / slug / 'index.html').read_text(encoding='utf-8')
            self.assertNotIn('class="review-card', html)
            self.assertNotIn('class="team-role team-matricula', html)
            self.assertNotIn('class="team-note"', html)
            self.assertNotIn('a completar', html.lower())
            self.assertNotIn('to be completed', html)
            self.assertNotIn('417', html)
            self.assertIn('400', html)
        # Cargados los datos, los bloques vuelven sin tocar el molde.
        build = self.root / 'src/build.py'
        source = build.read_text(encoding='utf-8')
        build.write_text(source.replace('"matricula": "",', '"matricula": "T° 1 F° 2",'), encoding='utf-8')
        self.change('es', lambda d: d['opiniones'].update(r1_text='"Texto"', r1_name='Ana'))
        self.change('es', lambda d: d['estudio'].update(team_note='Socios: Dra. Kus'))
        result = self.run_build('--produccion')
        self.assertEqual(result.returncode, 0, result.stderr)
        html = (self.root / 'dist/index.html').read_text(encoding='utf-8')
        self.assertEqual(html.count('class="review-card'), 1)
        self.assertIn('Matrícula CPACF T° 1 F° 2', html)
        self.assertIn('Socios: Dra. Kus', html)

    def test_copyright_year_and_review_floor(self):
        from datetime import date
        self.assertEqual(self.run_build().returncode, 0)
        for slug, reviews in (('', 'más de 400 reseñas'), ('en', 'over 400 Google reviews'),
                              ('pt', 'mais de 400 avaliações'), ('privacidad', None)):
            html = (self.root / 'dist' / slug / 'index.html').read_text(encoding='utf-8')
            self.assertIn(f'© {date.today().year} Portillo Kus', html)
            self.assertNotIn('{year}', html)
            if reviews:
                self.assertIn(reviews, html)

    def test_external_links_open_apart_and_contacts_match_the_page_language(self):
        from html.parser import HTMLParser
        from urllib.parse import parse_qs, urlsplit

        class Links(HTMLParser):
            def __init__(self):
                super().__init__()
                self.links = []

            def handle_starttag(self, tag, attrs):
                if tag == 'a':
                    self.links.append(dict(attrs))
        self.assertEqual(self.run_build().returncode, 0)
        pages = {'': 'Hola', 'privacidad': 'Hola', 'en': 'Hello', 'en/privacy': 'Hello',
                 'pt': 'Olá', 'pt/privacidade': 'Olá'}
        for slug, greeting in pages.items():
            parser = Links()
            parser.feed((self.root / 'dist' / slug / 'index.html').read_text(encoding='utf-8'))
            for link in parser.links:
                href = urlsplit(link.get('href', ''))
                if href.scheme in ('http', 'https') and href.hostname != 'portillokusestudio.com':
                    self.assertEqual(link.get('target'), '_blank', href.geturl())
                    self.assertIn('noopener', link.get('rel', ''), href.geturl())
                if href.hostname == 'wa.me':
                    self.assertEqual(href.path, '/5491127111987')
                    text = parse_qs(href.query)['text'][0]
                    self.assertTrue(text.startswith(greeting), (slug, text))
                if href.scheme == 'tel':
                    self.assertEqual(link['href'], 'tel:+5491127111987')
                if href.scheme == 'mailto':
                    self.assertEqual(link['href'], 'mailto:portillokusyasociados@gmail.com')

    def test_production_head_is_indexable_with_canonical_and_alternates(self):
        result = self.run_build()
        self.assertEqual(result.returncode, 0, result.stderr)
        dist = self.root / 'dist'
        site = 'https://portillokusestudio.com/'
        pages = {'': ('es', 'es_AR', ''), 'en': ('en', 'en_US', 'en/'), 'pt': ('pt-BR', 'pt_BR', 'pt/'),
                 'ru': ('ru', 'ru_RU', 'ru/'), 'zh': ('zh-Hans', 'zh_CN', 'zh/'),
                 'privacidad': ('es', 'es_AR', 'privacidad/'), 'en/privacy': ('en', 'en_US', 'en/privacy/'),
                 'pt/privacidade': ('pt-BR', 'pt_BR', 'pt/privacidade/'),
                 'ru/privacy': ('ru', 'ru_RU', 'ru/privacy/'), 'zh/privacy': ('zh-Hans', 'zh_CN', 'zh/privacy/')}
        titles = set()
        for slug, (html_lang, locale, path) in pages.items():
            html = (dist / slug / 'index.html').read_text(encoding='utf-8')
            self.assertIn(f'<html lang="{html_lang}">', html)
            self.assertNotIn('name="robots"', html)
            self.assertIn(f'<link rel="canonical" href="{site}{path}">', html)
            self.assertIn(f'<meta property="og:url" content="{site}{path}">', html)
            self.assertIn(f'<meta property="og:locale" content="{locale}">', html)
            self.assertEqual(html.count('og:locale:alternate'), 4)
            self.assertIn(f'<meta property="og:image" content="{site}portillo-images/og-{html_lang[:2]}.jpg">', html)
            privacy = slug not in ('', 'en', 'pt', 'ru', 'zh')
            alternates = re.findall(r'<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">', html)
            expected = ({'es': 'privacidad/', 'en': 'en/privacy/', 'pt-BR': 'pt/privacidade/',
                         'ru': 'ru/privacy/', 'zh-Hans': 'zh/privacy/', 'x-default': 'privacidad/'}
                        if privacy else {'es': '', 'en': 'en/', 'pt-BR': 'pt/', 'ru': 'ru/', 'zh-Hans': 'zh/', 'x-default': ''})
            self.assertEqual(dict(alternates), {k: site + v for k, v in expected.items()})
            titles.add(re.search(r'<title>(.*?)</title>', html).group(1))
        self.assertEqual(len(titles), len(pages))
        robots = (dist / 'robots.txt').read_text(encoding='utf-8')
        self.assertIn('Allow: /', robots)
        # Producción sólo cierra el panel: el sitio sigue indexable.
        self.assertEqual(re.findall(r'^Disallow: (.*)$', robots, re.M), ['/panel', '/api/'])
        self.assertIn(f'Sitemap: {site}sitemap.xml', robots)

    def test_edge_files_404_icons_and_redirects(self):
        (self.root / 'portillo-images' / 'notas.md').write_text('interno', encoding='utf-8')
        self.assertEqual(self.run_build().returncode, 0)
        dist = self.root / 'dist'
        page = (dist / '404.html').read_text(encoding='utf-8')
        self.assertIn('<meta name="robots" content="noindex">', page)
        self.assertNotIn('rel="canonical"', page)
        self.assertNotIn('hreflang="x-default"', page)
        self.assertIn('Esta página no existe', page)
        self.assertIn('href="/"', page)  # enlaces absolutos: la 404 se sirve desde cualquier ruta
        self.assertIn('href="https://wa.me/', page)
        for name in ('favicon.ico', 'favicon.svg', 'apple-touch-icon.png', 'site.webmanifest'):
            self.assertTrue((dist / name).is_file(), name)
        for html in ('index.html', 'en/index.html', 'privacidad/index.html', '404.html'):
            head = (dist / html).read_text(encoding='utf-8')
            for rel in ('rel="icon"', 'rel="apple-touch-icon"', 'rel="manifest"'):
                self.assertIn(rel, head)
        manifest = json.loads((dist / 'site.webmanifest').read_text(encoding='utf-8'))
        self.assertEqual(manifest['theme_color'], '#F7F5F1')
        redirects = (dist / '_redirects').read_text(encoding='utf-8')
        for line in ('/index.html / 301', '/contacto /#contacto 301', '/servicios/ /#areas 301'):
            self.assertIn(line, redirects)
        self.assertFalse((dist / 'portillo-images' / 'notas.md').exists())
        sitemap = (dist / 'sitemap.xml').read_text(encoding='utf-8')
        self.assertEqual(sitemap.count('<lastmod>'), 10)
        self.assertEqual((dist / 'robots.txt').read_text(encoding='utf-8'),
                         'User-agent: *\nAllow: /\nDisallow: /panel\nDisallow: /api/\n'
                         'Sitemap: https://portillokusestudio.com/sitemap.xml\n')
        config = (ROOT / 'wrangler.jsonc').read_text(encoding='utf-8')
        self.assertIn('"not_found_handling": "404-page"', config)
        self.assertIn('"directory": "./dist"', config)

    def test_russian_and_chinese_are_published(self):
        # Publicados el 17/12/2026 a pedido del Dr. Portillo: el selector muestra los cinco.
        self.assertEqual(self.run_build().returncode, 0)
        dist = self.root / 'dist'
        sitemap = (dist / 'sitemap.xml').read_text(encoding='utf-8')
        for slug in ('ru', 'zh'):
            self.assertTrue((dist / slug / 'index.html').is_file())
            self.assertIn(f'/{slug}/', sitemap)
        for slug in ('', 'en', 'pt', 'privacidad'):
            html = (dist / slug / 'index.html').read_text(encoding='utf-8')
            for shown in ('hreflang="ru"', 'hreflang="zh-Hans"', 'ru_RU', 'zh_CN'):
                self.assertIn(shown, html)
        # Su contenido sigue en el repo, listo para la etapa 2.
        for code in ('ru', 'zh'):
            self.assertTrue((self.root / 'src' / f'content.{code}.json').exists())

    def test_unknown_template_key_and_invalid_url_fail(self):
        path = self.root / 'src/template.html'
        with path.open('a', encoding='utf-8') as source:
            source.write('{{does.not.exist}}')
        result = self.run_build()
        self.assertEqual(result.returncode, 1)
        self.assertIn('does.not.exist', result.stderr)
        result = self.run_build(site_url='example.com?x=1')
        self.assertEqual(result.returncode, 1)
        self.assertIn('SITE_URL', result.stderr)


if __name__ == '__main__':
    unittest.main()
