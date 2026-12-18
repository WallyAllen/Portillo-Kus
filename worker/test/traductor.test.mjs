import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import { guardarCambios } from '../guardado.js';
import { ARCHIVO_PENDIENTES } from '../traducciones.js';
import { traducirPendiente } from '../traductor.js';
import { GitHubSimulado } from './github-simulado.mjs';

const raiz = new URL('../../', import.meta.url);
const RUTAS = ['src/content.es.json', 'src/content.en.json', 'src/content.pt.json', 'src/content.ru.json', 'src/content.zh.json',
  'src/equipo.json', 'src/template.html', 'src/privacy-template.html', 'src/404-template.html', ARCHIVO_PENDIENTES];
const iniciales = Object.fromEntries(RUTAS.map((r) => [r, readFileSync(new URL(r, raiz), 'utf8')]));
const ES = 'src/content.es.json';
const editor = { usuario: 'editor', nombre: 'Editor de Prueba', rol: 'editor' };

let github;
let env;

before(async () => {
  github = new GitHubSimulado();
  env = { GITHUB_TOKEN: 'token-de-prueba', GITHUB_REPO: 'prueba/repo', GITHUB_BRANCH: 'main', GITHUB_API_URL: await github.iniciar(), ANTHROPIC_API_KEY: 'clave-de-prueba' };
});
after(() => github.cerrar());

beforeEach(() => {
  const nuevo = new GitHubSimulado(iniciales);
  Object.assign(github, { blobs: nuevo.blobs, arboles: nuevo.arboles, commits: nuevo.commits, head: nuevo.head, pedidos: [], antesDeMover: null });
});

const cambiarSub = async (valor) => {
  const datos = JSON.parse(github.leerEnHead(ES));
  datos.hero.sub = valor;
  await guardarCambios(env, { base: github.head, autor: editor, archivos: [{ ruta: ES, texto: `${JSON.stringify(datos, null, 2)}\n` }] });
};

// Responde como la API de Claude y guarda lo que se le pidió.
function apiSimulada(respuesta, estado = 200) {
  const llamada = {};
  const fetchFn = async (url, opciones) => {
    Object.assign(llamada, { url, headers: opciones.headers, cuerpo: JSON.parse(opciones.body) });
    return new Response(JSON.stringify(respuesta), { status: estado, headers: { 'Content-Type': 'application/json' } });
  };
  return { llamada, fetchFn };
}
const respuestaCon = (textos, stop_reason = 'end_turn') => ({ stop_reason, content: [{ type: 'text', text: JSON.stringify(textos) }] });
const TEXTOS = { en: 'New text', pt: 'Texto novo', ru: 'Новый текст', zh: '新文本' };

test('traduce un pendiente: el español sale de la rama y pide los idiomas pendientes', async () => {
  await cambiarSub('Texto nuevo de la portada');
  const { llamada, fetchFn } = apiSimulada(respuestaCon(TEXTOS));
  const r = await traducirPendiente(env, 'hero.sub', { fetchFn });
  assert.deepEqual(r, { clave: 'hero.sub', textos: TEXTOS });
  assert.equal(llamada.headers['x-api-key'], 'clave-de-prueba');
  assert.equal(llamada.cuerpo.model, 'claude-opus-5-5');
  assert.equal(llamada.cuerpo.fallbacks, 'default');
  assert.deepEqual(llamada.cuerpo.output_config.format.schema.required, ['en', 'pt', 'ru', 'zh']);
  assert.match(llamada.cuerpo.messages[0].content, /Texto nuevo de la portada/);
  assert.match(llamada.cuerpo.system, /NEVER "sponsorship"/, 'lleva el glosario');
});

test('sin la clave configurada no llama a la API', async () => {
  await cambiarSub('Otro texto');
  const { llamada, fetchFn } = apiSimulada(respuestaCon(TEXTOS));
  await assert.rejects(traducirPendiente({ ...env, ANTHROPIC_API_KEY: '' }, 'hero.sub', { fetchFn }), { estado: 503 });
  assert.equal(llamada.url, undefined);
});

test('una clave sin pendientes o inválida no llama a la API', async () => {
  const { llamada, fetchFn } = apiSimulada(respuestaCon(TEXTOS));
  await assert.rejects(traducirPendiente(env, 'hero.sub', { fetchFn }), { estado: 409 });
  await assert.rejects(traducirPendiente(env, '../otra cosa', { fetchFn }), { estado: 400 });
  await assert.rejects(traducirPendiente(env, undefined, { fetchFn }), { estado: 400 });
  assert.equal(llamada.url, undefined);
});

test('rechazo, respuesta incompleta o error de la API dan un mensaje y no textos', async () => {
  await cambiarSub('Texto para fallar');
  const casos = [
    apiSimulada(respuestaCon(TEXTOS, 'refusal')),
    apiSimulada(respuestaCon(TEXTOS, 'max_tokens')),
    apiSimulada(respuestaCon({ en: 'Only English' })),
    apiSimulada(respuestaCon({ ...TEXTOS, zh: '  ' })),
    apiSimulada({ type: 'error', error: { type: 'overloaded_error' } }, 529),
  ];
  for (const { fetchFn } of casos) {
    await assert.rejects(traducirPendiente(env, 'hero.sub', { fetchFn }), { estado: 502 });
  }
  const sinRed = async () => { throw new TypeError('fetch failed'); };
  await assert.rejects(traducirPendiente(env, 'hero.sub', { fetchFn: sinRed }), { estado: 502 });
});
