// Traducción automática para la pantalla Traducciones: propone los textos y un admin los revisa y
// guarda como siempre. Nada se escribe acá. Sin SDK a propósito: el Worker no tiene dependencias
// (Workers Builds no instala nada al publicar), así que la API de Claude se llama con fetch.
// La clave es el secreto ANTHROPIC_API_KEY del Worker; sin ella el botón no aparece.
import { listarTraducciones } from './guardado.js';
import { ErrorUsuario } from './usuarios.js';

const MODELO = 'claude-opus-5-5';
const API = 'https://api.anthropic.com/v1/messages';
const ESPERA_MAXIMA = 60_000;
const NOMBRES = { en: 'English', pt: 'Brazilian Portuguese', ru: 'Russian', zh: 'Simplified Chinese' };

// Resumen de docs/glosario.md: si cambia una decisión ahí, cambiarla acá también.
const GLOSARIO = `Spanish | English | Brazilian Portuguese | Russian | Simplified Chinese | note
Ciudadanía Argentina (the firm's service) | Argentine Citizenship | Cidadania Argentina | гражданство Аргентины | 阿根廷国籍 | capitalised as a service name in en/pt only; lowercase as a common noun
Carta de ciudadanía | certificate of naturalisation (carta de ciudadanía) | certificado de naturalização (carta de ciudadanía) | свидетельство о натурализации (carta de ciudadanía) | 入籍证明（carta de ciudadanía） | never "passport"
Jura / Juramentación | oath ceremony | juramento | церемония принесения присяги | 宣誓仪式 |
Patrocinio / patrocinio letrado | legal representation | representação jurídica | юридическое представительство | 法律代理 | NEVER "sponsorship" or "patrocínio"
Expediente | case file / case | processo | дело | 案件 / 案卷 |
Residencias Mercosur / Extra Mercosur | residence applications under Mercosur / non-Mercosur rules | pedidos de residência pelas regras do Mercosul / para outras nacionalidades | оформление статуса проживания по правилам Mercosur / для граждан других стран | 适用 Mercosur 规则 / 非 Mercosur 规则的居留申请 | not visas for travelling in the bloc
Radicación | residence application | pedido de residência | заявление на получение статуса проживания | 居留申请 | not "settlement"
Visa | visa | visto | виза | 签证 | pt never "visa"
Dirección Nacional de Migraciones (DNM) | Argentina's National Directorate of Migration (DNM) | Dirección Nacional de Migraciones (DNM), órgão migratório argentino | Dirección Nacional de Migraciones (DNM) | Dirección Nacional de Migraciones（DNM） | keep the Spanish name
Estudio jurídico | law firm | escritório de advocacia | юридическая фирма | 律师事务所 |
Presidente Ejecutivo | Executive President | Presidente Executivo | исполнительный президент | 执行主席 |`;

const SISTEMA = `You translate texts of the public website of Portillo Kus & Asociados, a private law firm in Buenos Aires, Argentina, from Spanish into other languages. Readers are foreigners considering Argentine citizenship, residence or visas.

Rules:
- Translate faithfully: keep every fact, number, date, name and the order of ideas. Do not add claims, promises, requirements or deadlines, and do not drop anything.
- Mirror the source's form: a leading step number ("3. ") stays, a missing final period stays missing, line breaks stay.
- Address the reader as the Spanish does (tú): "you" in English, "você" in Portuguese, formal "вы" in Russian, "您" in Chinese.
- English uses British spelling (favourably, naturalisation). Numbers follow each language: 1,200 (en, zh), 1.200 (pt), 1 200 (ru). Hours: "10:30 am to 6 pm" (en), "10h30 às 18h" (pt), "10:30–18:00" (ru, zh).
- Keep brand and product names as written: Portillo Kus, WhatsApp, Google Meet, WhatsApp Web, Mercosur.
- Follow the glossary below for legal terms. When previous translations of the same text are given, keep their wording wherever the Spanish did not change.
- Return only the translations, with no notes.

Glossary:
${GLOSARIO}`;

const CLAVE = /^[\w:.-]{1,120}$/;

function pedido(item) {
  const anteriores = item.idiomas
    .filter((i) => i.actual)
    .map((i) => `${i.codigo}: ${i.actual}`);
  const partes = [
    `Text: "${item.titulo}" (key ${item.clave})`,
    `New Spanish:\n${item.nuevo}`,
  ];
  const viejo = item.idiomas.find((i) => i.viejo)?.viejo;
  if (viejo && anteriores.length) {
    partes.push(`Previous Spanish:\n${viejo}`, `Previous translations of the previous Spanish:\n${anteriores.join('\n')}`);
  }
  partes.push(`Translate the new Spanish into: ${item.idiomas.map((i) => `${i.codigo} (${NOMBRES[i.codigo] ?? i.codigo})`).join(', ')}.`);
  return partes.join('\n\n');
}

function esquema(codigos) {
  return {
    type: 'object',
    properties: Object.fromEntries(codigos.map((c) => [c, { type: 'string' }])),
    required: codigos,
    additionalProperties: false,
  };
}

// Devuelve { idioma: texto } o lanza ErrorUsuario con un mensaje para la pantalla.
export async function pedirTraduccion(clave, codigos, contenido, { apiKey, url = API, fetchFn = fetch }) {
  let respuesta;
  try {
    respuesta = await fetchFn(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2026-10-21',
        'anthropic-beta': 'server-side-fallback-2026-07-01',
      },
      body: JSON.stringify({
        model: MODELO,
        max_tokens: 8000,
        fallbacks: 'default',
        system: SISTEMA,
        output_config: { effort: 'low', format: { type: 'json_schema', schema: esquema(codigos) } },
        messages: [{ role: 'user', content: contenido }],
      }),
      signal: AbortSignal.timeout(ESPERA_MAXIMA),
    });
  } catch {
    throw new ErrorUsuario('La traducción automática no respondió. Probá de nuevo o escribí la traducción.', 502);
  }
  const datos = await respuesta.json().catch(() => null);
  if (!respuesta.ok) {
    // Nunca el cuerpo del pedido: sólo el estado y el tipo de error.
    console.error(`traducir ${clave}: API ${respuesta.status} ${datos?.error?.type ?? ''}`);
    throw new ErrorUsuario('La traducción automática no está disponible ahora. Probá de nuevo o escribí la traducción.', 502);
  }
  if (datos?.stop_reason !== 'end_turn') {
    console.error(`traducir ${clave}: stop_reason ${datos?.stop_reason}`);
    throw new ErrorUsuario('No se pudo traducir este texto automáticamente. Escribí la traducción.', 502);
  }
  let traducciones;
  try {
    traducciones = JSON.parse(datos.content.find((b) => b.type === 'text')?.text ?? '');
  } catch {
    traducciones = null;
  }
  if (!traducciones || !codigos.every((c) => typeof traducciones[c] === 'string' && traducciones[c].trim())) {
    throw new ErrorUsuario('La traducción automática vino incompleta. Probá de nuevo o escribí la traducción.', 502);
  }
  return Object.fromEntries(codigos.map((c) => [c, traducciones[c].trim()]));
}

// POST /api/traducir { clave }. El español y las traducciones previas se leen de la rama: el
// pedido sólo elige qué pendiente traducir.
export async function traducirPendiente(env, clave, opciones = {}) {
  if (!env.ANTHROPIC_API_KEY) throw new ErrorUsuario('La traducción automática no está configurada.', 503);
  if (typeof clave !== 'string' || !CLAVE.test(clave)) throw new ErrorUsuario('Pedido inválido.', 400);
  const { pendientes } = await listarTraducciones(env);
  const item = pendientes.find((p) => p.clave === clave);
  if (!item) throw new ErrorUsuario('Ese texto ya no tiene traducciones pendientes. Recargá la pantalla.', 409);
  if (!item.nuevo.trim() || item.nuevo.startsWith('[PENDIENTE]')) {
    throw new ErrorUsuario('El español todavía no tiene un texto para traducir.', 422);
  }
  const codigos = item.idiomas.map((i) => i.codigo);
  // ANTHROPIC_API_URL sólo para probar en local con una API simulada, como GITHUB_API_URL.
  const url = env.ANTHROPIC_API_URL || API;
  const textos = await pedirTraduccion(clave, codigos, pedido(item), { apiKey: env.ANTHROPIC_API_KEY, url, ...opciones });
  return { clave, textos };
}
