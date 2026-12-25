// Muestra desde qué temas, botones e idiomas se abre más WhatsApp.
//
//   node scripts/consultas.mjs               últimos 30 días
//   node scripts/consultas.mjs 90            últimos 90 días
//   node scripts/consultas.mjs 30 --local    base local (entorno dev)
import { spawnSync } from 'node:child_process';

const dias = Number(process.argv.slice(2).find((arg) => /^\d+$/.test(arg)) ?? 30);
const destino = process.argv.includes('--local') ? '--local --env dev' : '--remote';
const desde = Date.now() - dias * 24 * 60 * 60 * 1000;
const sql = `SELECT tema, boton, idioma, COUNT(*) AS clics FROM consultas WHERE creado >= ${desde} GROUP BY tema, boton, idioma`;
const r = spawnSync(`npx wrangler d1 execute DB ${destino} --json --command "${sql}"`, { shell: true, encoding: 'utf8' });
if (r.status !== 0) {
  console.error(r.stderr || r.stdout);
  process.exit(1);
}
const filas = JSON.parse(r.stdout.slice(r.stdout.indexOf('[')))[0].results;
console.log(`Clics en WhatsApp, últimos ${dias} días: ${filas.reduce((suma, f) => suma + f.clics, 0)}`);
for (const [titulo, clave] of [['Por tema', (f) => f.tema ?? 'consulta general'], ['Por botón', (f) => f.boton], ['Por idioma', (f) => f.idioma]]) {
  if (!filas.length) break;
  const total = {};
  for (const f of filas) total[clave(f)] = (total[clave(f)] ?? 0) + f.clics;
  console.log(`\n${titulo}`);
  console.table(Object.entries(total).sort((a, b) => b[1] - a[1]).map(([nombre, clics]) => ({ nombre, clics })));
}
