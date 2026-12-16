/**
 * construir_pdfs.js — genera las guías en PDF a partir de su fuente HTML (docs/fuente/*.html).
 *
 *   node herramientas/construir_pdfs.js            → las dos guías
 *   node herramientas/construir_pdfs.js codigo     → solo la Guía técnica del código
 *   node herramientas/construir_pdfs.js usuario    → solo el Manual de usuario
 *
 * Pasos por guía:
 *   1. Numera los capítulos (h1) y secciones (h2) y arma el índice.
 *   2. Imprime una primera versión y busca en qué página quedó cada título (pdfplumber).
 *   3. Escribe esas páginas en el índice, imprime la versión final con marcadores (outline) y le pone
 *      la portada sin encabezado ni pie de página (pypdf).
 * Requiere: Playwright (Chromium) y Python con pdfplumber y pypdf.
 */
'use strict';
const {chromium} = require('playwright');
const {execFileSync} = require('child_process');
const fs = require('fs');
const path = require('path');

const RAIZ = path.resolve(__dirname, '..');
const DOCS = path.join(RAIZ, 'docs');
const GUIAS = {
  codigo: {
    fuente: 'guia-codigo.html',
    salida: 'Guia_tecnica_del_codigo.pdf',
    titulo: 'Guía técnica del código',
    pie: 'Practicante Almacén · Planta Cauca'
  },
  usuario: {
    fuente: 'manual-usuario.html',
    salida: 'Manual_de_usuario.pdf',
    titulo: 'Manual de usuario',
    pie: 'Practicante Almacén · Planta Cauca'
  }
};

// Encabezado y pie de página (Chromium exige estilos en línea)
const enc =
  t => `<div style="width:100%;font-family:'Times New Roman','Liberation Serif',serif;font-size:8.5pt;color:#5b6072;
  padding:0 2.1cm;display:flex;justify-content:space-between;border:0"><span>Programas de producción · Essity</span><span>${t}</span></div>`;
const pie =
  t => `<div style="width:100%;font-family:'Times New Roman','Liberation Serif',serif;font-size:8.5pt;color:#5b6072;
  padding:0 2.1cm;display:flex;justify-content:space-between"><span>${t}</span>
  <span>Página <span class="pageNumber"></span> de <span class="totalPages"></span></span></div>`;

/**
 * Catálogo de módulos generado del código: ruta, líneas, descripción y funciones (de la ficha @modulo).
 * Se inserta donde la guía tenga <div data-incluir="catalogo-programa"> o "catalogo-materias-primas", así
 * el catálogo siempre coincide con el código actual.
 */
function catalogo(app) {
  const base = path.join(RAIZ, app, 'js');
  const lista = [];
  const recorrer = d =>
    fs
      .readdirSync(d, {withFileTypes: true})
      .sort((a, b) => a.name.localeCompare(b.name))
      .forEach(e =>
        e.isDirectory() ? recorrer(path.join(d, e.name)) : e.name.endsWith('.js') && lista.push(path.join(d, e.name))
      );
  recorrer(base);
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  let grupo = null,
    h = '';
  for (const f of lista) {
    const rel = path.relative(base, f).replace(/\\/g, '/');
    const g = rel.includes('/') ? rel.split('/').slice(0, -1).join('/') + '/' : '(raíz)';
    const t = fs.readFileSync(f, 'utf8');
    const ficha = (/\/\*\*([\s\S]*?)\*\//.exec(t) || ['', ''])[1].replace(/\n\s*\* ?/g, '\n');
    const desc = ficha
      .split(/\n\s*\n/)
      .filter(p => !/@modulo|Define:|Usa:/.test(p))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    const def = ((/Define:\s*([\s\S]*?)(?:\n\s*Usa:|$)/.exec(ficha) || ['', ''])[1] || '').replace(/\s+/g, ' ').trim();
    if (g !== grupo) {
      h += `<tr><td colspan="3" style="background:#e8eafc;font-weight:bold;color:#00005a">${esc(g)}</td></tr>`;
      grupo = g;
    }
    h += `<tr><td><code>${esc(rel.split('/').pop())}</code><br><span style="color:#5b6072;font-size:8.5pt">${t.split('\n').length} líneas</span></td><td>${esc(desc)}</td><td style="font-size:8pt;color:#2b2f6b">${esc(def).replace(/, /g, ', ​')}</td></tr>`;
  }
  return `<table class="compacta"><thead><tr><th style="width:22%">Módulo</th><th>Responsabilidad</th><th style="width:30%">Funciones y constantes que define</th></tr></thead><tbody>${h}</tbody></table>`;
}

/** Numera títulos, deja una marca invisible en cada uno y arma el índice. */
function preparar() {
  let c1 = 0,
    c2 = 0;
  const items = [];
  document.querySelectorAll('main h1, main h2').forEach(h => {
    if (h.closest('.indice') || h.dataset.sinNumero != null) return;
    let n;
    if (h.tagName === 'H1') {
      c1++;
      c2 = 0;
      n = String(c1);
    } else {
      c2++;
      n = c1 + '.' + c2;
    }
    const id = 'sec' + n.replace('.', '_');
    h.id = id;
    h.insertAdjacentHTML('afterbegin', `<span class="num">${n}</span>`);
    h.insertAdjacentHTML('beforeend', `<span class="marca">§${id}§</span>`);
    items.push({id, n, t: h.textContent.replace(/§.*§/, '').replace(n, '').trim(), nivel: h.tagName === 'H1' ? 1 : 2});
  });
  const ol = document.querySelector('.indice ol');
  ol.innerHTML = items
    .map(
      x =>
        `<li class="n${x.nivel}"><span class="t">${x.n}&nbsp;&nbsp;${x.t}</span><span class="p"></span><span class="n" data-ref="${x.id}">00</span></li>`
    )
    .join('');
  return items.length;
}

async function pdf(page, archivo, titulo, pieTxt) {
  await page.pdf({
    path: archivo,
    format: 'Letter',
    printBackground: true,
    displayHeaderFooter: true,
    headerTemplate: enc(titulo),
    footerTemplate: pie(pieTxt),
    margin: {top: '2.3cm', bottom: '2.2cm', left: '2.1cm', right: '2.1cm'},
    outline: true,
    tagged: true
  });
}

async function construir(nav, clave) {
  const G = GUIAS[clave];
  const page = await nav.newPage();
  await page.goto('file://' + path.join(DOCS, 'fuente', G.fuente));
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    C =>
      document.querySelectorAll('[data-incluir]').forEach(d => {
        d.outerHTML = C[d.dataset.incluir] || '';
      }),
    {'catalogo-programa': catalogo('programa'), 'catalogo-materias-primas': catalogo('materias-primas')}
  );
  await page.waitForTimeout(500);
  const n = await page.evaluate(preparar);
  // portada sola
  await page.evaluate(() => {
    document.querySelector('main').style.display = 'none';
  });
  const tPortada = `/tmp/${clave}_portada.pdf`;
  await page.pdf({
    path: tPortada,
    format: 'Letter',
    printBackground: true,
    margin: {top: 0, bottom: 0, left: 0, right: 0}
  });
  // contenido: primera pasada para conocer las páginas
  await page.evaluate(() => {
    document.querySelector('main').style.display = '';
    document.querySelector('.portada').style.display = 'none';
  });
  const t1 = `/tmp/${clave}_p1.pdf`;
  await pdf(page, t1, G.titulo, G.pie);
  const pags = JSON.parse(
    execFileSync('python3', [
      '-c',
      `import pdfplumber,json,re,sys
d={}
with pdfplumber.open(sys.argv[1]) as p:
    for i,pg in enumerate(p.pages):
        for m in re.findall(r'§(sec[0-9_]+)§',(pg.extract_text() or '').replace(' ','')):
            d.setdefault(m,i+1)
print(json.dumps(d))`,
      t1
    ]).toString()
  );
  await page.evaluate(P => {
    document.querySelectorAll('.indice [data-ref]').forEach(s => (s.textContent = P[s.dataset.ref] || '–'));
  }, pags);
  const t2 = `/tmp/${clave}_p2.pdf`;
  await pdf(page, t2, G.titulo, G.pie);
  const final = path.join(DOCS, G.salida);
  execFileSync('python3', [
    '-c',
    `import sys
from pypdf import PdfReader, PdfWriter
w=PdfWriter()
w.append(PdfReader(sys.argv[1]))
w.append(PdfReader(sys.argv[2]))
w.add_metadata({'/Title':sys.argv[4],'/Author':'Planeación · Essity','/Subject':'Programas de producción'})
w.write(sys.argv[3])`,
    tPortada,
    t2,
    final,
    G.titulo
  ]);
  const paginas = execFileSync('python3', [
    '-c',
    'import sys;from pypdf import PdfReader;print(len(PdfReader(sys.argv[1]).pages))',
    final
  ])
    .toString()
    .trim();
  console.log(`${G.salida}: ${n} títulos, ${paginas} páginas`);
  await page.close();
}

(async () => {
  const pedir = process.argv[2];
  const nav = await chromium.launch();
  for (const k of Object.keys(GUIAS)) if (!pedir || pedir === k) await construir(nav, k);
  await nav.close();
})();
