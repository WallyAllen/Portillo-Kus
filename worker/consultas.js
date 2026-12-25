// Clics en los botones de WhatsApp del sitio: botón, tema e idioma. Sin IP, mensaje ni datos de la persona.
import reglas from './reglas.json' with { type: 'json' };

// Argentina no tiene horario de verano: el día local empieza a las 03:00 UTC.
const DESFASE_AR = 3 * 60 * 60 * 1000;
export const MAX_POR_DIA = 30;

async function sha256(texto) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// false si los datos no son de un botón del sitio. Pasado el tope diario no guarda, pero no avisa.
export async function registrarConsulta(db, ip, datos) {
  const boton = datos?.boton;
  const tema = datos?.tema ?? null;
  const idioma = datos?.idioma;
  if (!reglas.botonesMedicion.includes(boton) || !reglas.idiomasTodos.includes(idioma)) return false;
  if (tema !== null && !reglas.temasMedicion.includes(tema)) return false;

  const ahora = Date.now();
  const dia = new Date(ahora - DESFASE_AR).toISOString().slice(0, 10);
  const [, , , sal] = await db.batch([
    db.prepare('DELETE FROM consultas_limite WHERE dia < ?').bind(dia),
    db.prepare('DELETE FROM consultas_sal WHERE dia < ?').bind(dia),
    db.prepare('INSERT OR IGNORE INTO consultas_sal (dia, valor) VALUES (?, lower(hex(randomblob(16))))').bind(dia),
    db.prepare('SELECT valor FROM consultas_sal WHERE dia = ?').bind(dia),
  ]);
  const clave = await sha256(`${sal.results[0].valor}|${ip}`);
  const limite = await db.prepare(`INSERT INTO consultas_limite (clave, dia, cuenta) VALUES (?, ?, 1)
    ON CONFLICT (clave) DO UPDATE SET cuenta = cuenta + 1 WHERE cuenta < ?`).bind(clave, dia, MAX_POR_DIA).run();
  if (limite.meta.changes) {
    await db.prepare('INSERT INTO consultas (creado, boton, tema, idioma) VALUES (?, ?, ?, ?)')
      .bind(ahora, boton, tema, idioma).run();
  }
  return true;
}
