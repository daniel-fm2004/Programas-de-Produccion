// Verifica que dos versiones de los módulos JS tengan exactamente el mismo código (ignora comentarios y espacios).
// Uso: node solo_comentarios.js <carpeta-antes> <carpeta-después>
const fs = require('fs'), path = require('path');
const espree = require(process.env.ESPREE || 'espree');
const [A, B] = process.argv.slice(2);
const lista = d => fs.readdirSync(d, {recursive: true}).filter(f => f.endsWith('.js')).sort();
const tokens = f => espree.tokenize(fs.readFileSync(f, 'utf8'), {ecmaVersion: 2022}).map(t => t.type + ':' + t.value);
let mal = 0;
for (const f of lista(B)) {
  const a = path.join(A, f);
  if (!fs.existsSync(a)) { console.log('NUEVO', f); continue; }
  const x = tokens(a), y = tokens(path.join(B, f));
  if (x.join('\n') !== y.join('\n')) {
    mal++;
    const i = x.findIndex((t, k) => t !== y[k]);
    console.log('CAMBIÓ CÓDIGO', f, '→ token', i, JSON.stringify(x.slice(i - 3, i + 4)), 'vs', JSON.stringify(y.slice(i - 3, i + 4)));
  }
}
console.log(mal ? `${mal} archivo(s) con cambios de código` : 'OK: solo cambiaron comentarios');
process.exit(mal ? 1 : 0);
