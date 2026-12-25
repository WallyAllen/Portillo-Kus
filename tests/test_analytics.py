"""Contador de WhatsApp: cobertura de contactos y exclusión de datos personales."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'src'))
from analytics import analytics_fields, validate_analytics


class AnalyticsTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(dir=ROOT)
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        shutil.copytree(ROOT / 'src', self.root / 'src')
        (self.root / 'portillo-images').mkdir()

    def run_build(self):
        env = {key: value for key, value in os.environ.items() if key != 'SITE_URL'}
        env['PYTHONUTF8'] = '1'
        return subprocess.run([sys.executable, str(self.root / 'src/build.py')],
                              capture_output=True, text=True, encoding='utf-8', env=env)

    def test_contact_links_fail_without_complete_valid_attributes(self):
        for contact in ('data-wa href="#"', 'href="https://wa.me/123?text=privado"',
                        'href="//wa.me/123"', 'href="tel:+123"', 'href="mailto:a@example.test"'):
            with self.subTest(contact=contact), self.assertRaises(ValueError):
                validate_analytics(f'<a {contact}>Contactar</a>', 'es')
        good = 'data-event="mail_click" data-button="privacidad" data-lang="pt"'
        validate_analytics(f'<a href="mailto:a@example.test" {good}>Mail</a>', 'pt')
        for bad in (good.replace('mail_click', 'whatsapp_click'),
                    good.replace('privacidad', 'nombre-de-cliente'),
                    good.replace('pt', 'pt-BR'), good + ' data-topic="texto libre"'):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                validate_analytics(f'<a href="mailto:a@example.test" {bad}>Mail</a>', 'pt')

    def test_future_map_events_and_automatic_duplicates(self):
        for event, button in (('mapa_click', 'contacto-mapa'),
                              ('como_llegar_click', 'contacto-como-llegar')):
            validate_analytics(f'<button data-event="{event}" data-button="{button}" '
                               'data-lang="en">Mapa</button>', 'en')
        with self.assertRaisesRegex(ValueError, 'duplica'):
            validate_analytics('<a data-umami-event="whatsapp_click">WA</a>', 'es')

    def test_build_instruments_all_languages_without_external_scripts(self):
        result = self.run_build()
        self.assertEqual(result.returncode, 0, result.stderr)
        for code, slug in (('es', ''), ('en', 'en'), ('pt', 'pt'), ('ru', 'ru'), ('zh', 'zh')):
            markup = (self.root / 'dist' / slug / 'index.html').read_text(encoding='utf-8')
            validate_analytics(markup, code)
            for button in ('portada', 'area-laboral', 'barra-movil'):
                self.assertIn(f'data-button="{button}"', markup)
            self.assertEqual(markup.count("'/api/consulta'"), 1)
            self.assertNotIn('umami', markup.lower())
            self.assertNotIn('<script src=', markup)

    def test_missing_contact_attributes_preserve_existing_output(self):
        self.assertEqual(self.run_build().returncode, 0)
        before = (self.root / 'dist/index.html').read_bytes()
        template = self.root / 'src/template.html'
        with template.open('a', encoding='utf-8') as source:
            source.write('<a href="mailto:future@example.test">Contacto futuro</a>')
        broken_contact = self.run_build()
        self.assertEqual(broken_contact.returncode, 1)
        self.assertIn('data-button', broken_contact.stderr)
        self.assertEqual((self.root / 'dist/index.html').read_bytes(), before)

    def test_listener_sends_one_event_and_only_static_properties(self):
        node = shutil.which('node')
        if not node:
            self.skipTest('Node requerido para verificar ejecución del listener')
        code = analytics_fields('pt')['analytics_listener'].removeprefix('<script>').removesuffix('</script>')
        harness = r'''
const vm = require('node:vm');
const assert = require('node:assert/strict');
const input = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
const calls = [], listeners = {};
const navigator = {sendBeacon(url, blob){calls.push([url, blob]); return true;}};
class Blob { constructor(parts, options){this.text = parts.join(''); this.type = options.type;} }
vm.runInNewContext(input, {navigator, Blob, document: {addEventListener(type, callback){listeners[type] = callback;}}});
assert.deepEqual(Object.keys(listeners).sort(), ['auxclick', 'click']);
const attrs = {
  'data-button':'area-laboral', 'data-lang':'pt', 'data-topic':'laboral',
  'data-email':'persona@example.test', 'href':'https://wa.me/123?text=nombre%20privado'
};
const anchor = {getAttribute(key){return attrs[key] ?? null;}};
const en = (found) => ({closest(selector){assert.equal(selector, '[data-event="whatsapp_click"]'); return found;}});
listeners.click({type:'click', target:en(anchor)});
assert.equal(calls.length, 1);
assert.equal(calls[0][0], '/api/consulta');
assert.equal(calls[0][1].type, 'application/json');
assert.deepEqual(JSON.parse(calls[0][1].text), {boton:'area-laboral', tema:'laboral', idioma:'pt'});
listeners.click({type:'click', target:en(null)});
listeners.auxclick({type:'auxclick', button:2, target:en(anchor)});
assert.equal(calls.length, 1);
listeners.auxclick({type:'auxclick', button:1, target:en(anchor)});
assert.equal(calls.length, 2);
delete attrs['data-topic'];
listeners.click({type:'click', target:en(anchor)});
assert.equal(JSON.parse(calls[2][1].text).tema, null);
navigator.sendBeacon = () => {throw Error('bloqueado');};
listeners.click({type:'click', target:en(anchor)});
'''
        result = subprocess.run([node, '-e', harness], input=json.dumps(code),
                                capture_output=True, text=True, encoding='utf-8')
        self.assertEqual(result.returncode, 0, result.stderr)


if __name__ == '__main__':
    unittest.main()
