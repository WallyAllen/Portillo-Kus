// Contador público de clics en WhatsApp, contra el Worker en workerd.
import { env } from 'cloudflare:workers';
import { beforeEach, expect, it } from 'vitest';
import { MAX_POR_DIA } from '../../consultas.js';
import { pedir } from './ayuda.js';

const enviar = (cuerpo, opciones = {}) => pedir('/api/consulta', { metodo: 'POST', cuerpo, ...opciones });
const filas = async () => (await env.DB.prepare('SELECT boton, tema, idioma FROM consultas ORDER BY id').all()).results;

beforeEach(() => env.DB.batch(['consultas', 'consultas_limite', 'consultas_sal'].map((t) => env.DB.prepare(`DELETE FROM ${t}`))));

it('guarda botón, tema e idioma sin sesión, y nada más de lo que llegue', async () => {
  expect((await enviar({ boton: 'area-laboral', tema: 'laboral', idioma: 'pt', nombre: 'privado' })).status).toBe(200);
  expect((await enviar({ boton: 'portada', tema: null, idioma: 'es' })).status).toBe(200);
  expect(await filas()).toEqual([
    { boton: 'area-laboral', tema: 'laboral', idioma: 'pt' },
    { boton: 'portada', tema: null, idioma: 'es' },
  ]);
});

it('rechaza datos que no son de un botón del sitio y otros orígenes', async () => {
  for (const cuerpo of ['no json', null, {}, { boton: 'x', idioma: 'es' }, { boton: 'portada', idioma: 'fr' }, { boton: 'portada', tema: 'libre', idioma: 'es' }]) {
    expect((await enviar(cuerpo)).status).toBe(400);
  }
  expect((await enviar({ boton: 'portada', idioma: 'es', relleno: 'x'.repeat(2000) })).status).toBe(413);
  expect((await enviar({ boton: 'portada', idioma: 'es' }, { origen: 'https://otro.prueba' })).status).toBe(403);
  expect(await filas()).toEqual([]);
});

it('corta en el tope diario por visitante, sin afectar a otros ni guardar la IP', async () => {
  for (let i = 0; i < MAX_POR_DIA + 3; i++) {
    expect((await enviar({ boton: 'portada', idioma: 'es' }, { ipCliente: '203.0.113.7' })).status).toBe(200);
  }
  expect(await filas()).toHaveLength(MAX_POR_DIA);
  await enviar({ boton: 'portada', idioma: 'es' }, { ipCliente: '203.0.113.8' });
  expect(await filas()).toHaveLength(MAX_POR_DIA + 1);
  expect(JSON.stringify((await env.DB.prepare('SELECT * FROM consultas_limite').all()).results)).not.toContain('203.0.113');
});

it('borra la sal y los topes de días anteriores', async () => {
  await env.DB.prepare("INSERT INTO consultas_sal VALUES ('2020-01-01', 'x')").run();
  await env.DB.prepare("INSERT INTO consultas_limite VALUES ('x', '2020-01-01', 1)").run();
  await enviar({ boton: 'portada', idioma: 'es' });
  for (const tabla of ['consultas_sal', 'consultas_limite']) {
    expect(await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${tabla}`).first('n')).toBe(1);
  }
});
