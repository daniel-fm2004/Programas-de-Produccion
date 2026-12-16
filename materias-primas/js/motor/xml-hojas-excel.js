/**
 * @modulo motor/xml-hojas-excel.js
 *
 * Lectura de celdas del XML de las hojas, traducción de fórmulas compartidas y escritura de celdas.
 *
 * Define: sheetPaths, sharedStrings, CELL_RE, readCells, cv, translateFormula, cellXml, unshare, patchSheet
 * Usa:    interfaz/utilidades.js, motor/fechas-y-utilidades.js
 */
'use strict';

/** Ruta del XML de cada hoja visible, por nombre (lee workbook.xml y sus relaciones). */
async function sheetPaths(z) {
  const wb = await z.text('xl/workbook.xml'),
    rels = await z.text('xl/_rels/workbook.xml.rels');
  const rid = {};
  for (const m of rels.matchAll(/<Relationship\b([^>]*?)\/?>/g)) {
    const a = {};
    for (const x of m[1].matchAll(/(\w+)="([^"]*)"/g)) a[x[1]] = x[2];
    if (a.Id && a.Target) rid[a.Id] = a.Target.startsWith('/') ? a.Target.slice(1) : 'xl/' + a.Target;
  }
  const out = {},
    visible = [];
  for (const m of wb.matchAll(/<sheet\b([^>]*?)\/>/g)) {
    const name = unescapeXml(/name="([^"]*)"/.exec(m[1])[1]);
    const r = /r:id="([^"]*)"/.exec(m[1])[1];
    out[name] = rid[r];
    const st = /state="([^"]*)"/.exec(m[1]);
    if (!st || st[1] === 'visible') visible.push(name);
  }
  out.__visible = visible;
  return out;
}

/** Textos compartidos del libro (las celdas de texto guardan solo su posición en esta lista). */
async function sharedStrings(z) {
  if (!z.has('xl/sharedStrings.xml')) return [];
  const xml = await z.text('xl/sharedStrings.xml');
  const out = [];
  for (const si of xml.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
    let t = '';
    for (const m of si[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) t += m[1];
    if (/<rPh/.test(si[1])) {
      t = '';
      for (const m of si[1].replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) t += m[1];
    }
    out.push(unescapeXml(t));
  }
  return out;
}

/** Expresión para leer cada celda <c> del XML (referencia, atributos y contenido). */
const CELL_RE = /<c r="([A-Z]+)(\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
/** {"COL:FILA": [valor, tieneFormula]} para las columnas pedidas */
function readCells(xml, cols, sst, rowMin = 0, rowMax = 1e9) {
  const out = new Map();
  CELL_RE.lastIndex = 0;
  let m;
  while ((m = CELL_RE.exec(xml))) {
    const col = m[1];
    if (!cols.has(col)) continue;
    const row = +m[2];
    if (row < rowMin || row > rowMax) continue;
    const attrs = m[3],
      body = m[4] || '';
    const hasF = body.includes('<f');
    const v = /<v>([\s\S]*?)<\/v>/.exec(body);
    const t = (/\bt="(\w+)"/.exec(attrs) || [, 'n'])[1];
    let val = null;
    if (t === 's' && v) val = sst[+v[1]];
    else if (t === 'inlineStr') {
      val = '';
      for (const x of body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)) val += x[1];
      val = unescapeXml(val);
    } else if ((t === 'str' || t === 'e') && v) val = unescapeXml(v[1]);
    else if (t === 'b' && v) val = v[1] === '1';
    else if (v) {
      const f = parseFloat(v[1]);
      val = isNaN(f) ? v[1] : f;
    }
    out.set(col + ':' + row, [val, hasF]);
  }
  return out;
}

/** Valor de una celda ya leída (columna, fila). */
const cv = (cells, col, row) => {
  const x = cells.get(col + ':' + row);
  return x ? x[0] : null;
};

// ---------------------------------------------------------- traducción de fórmulas compartidas
function translateFormula(f, fromRef, toRef) {
  const a = /([A-Z]+)(\d+)/.exec(fromRef),
    b = /([A-Z]+)(\d+)/.exec(toRef);
  const dc = colIdx(b[1]) - colIdx(a[1]),
    dr = +b[2] - +a[2];
  return f
    .split(/("(?:[^"]|"")*")/)
    .map((seg, i) =>
      i % 2
        ? seg
        : seg.replace(
            /(^|[^A-Za-z0-9_.])(\$?)([A-Z]{1,3})(\$?)(\d+)(?![A-Za-z0-9_(])/g,
            (m, pre, dcol, col, drow, row) =>
              pre + dcol + (dcol ? col : colLetter(colIdx(col) + dc)) + drow + (drow ? row : +row + dr)
          )
    )
    .join('');
}

// ---------------------------------------------------------- escribir celdas
function cellXml(ref, style, value) {
  const s = style ? ` s="${style}"` : '';
  if (Array.isArray(value) && value[0] === 'f') return `<c r="${ref}"${s}><f>${escapeXml(value[1])}</f></c>`;
  if (value instanceof Date) value = toSerial(value);
  if (value === null || value === undefined || value === '') return `<c r="${ref}"${s}/>`;
  if (typeof value === 'boolean') value = value ? 1 : 0;
  if (typeof value === 'number') return `<c r="${ref}"${s}><v>${String(value)}</v></c>`;
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
}

/**
 * Convierte una fórmula compartida en fórmulas normales en cada celda, para poder escribir encima de una sin
 * dañar las demás.
 */
function unshare(xml, si) {
  const mre = new RegExp(`<c r="([A-Z]+\\d+)"[^>]*?>\\s*<f t="shared"([^>]*?)\\bsi="${si}"([^>/]*)>([^<]*)</f>`);
  const master = mre.exec(xml);
  if (!master) return xml;
  const mref = master[1],
    ftext = unescapeXml(master[4]);
  const pat = new RegExp(
    `(<c r="([A-Z]+\\d+)"[^>]*?>\\s*)(<f t="shared"[^>]*?\\bsi="${si}"[^>/]*?(?:/>|>[^<]*</f>))`,
    'g'
  );
  return xml.replace(
    pat,
    (m, pre, ref) => pre + `<f>${escapeXml(ref === mref ? ftext : translateFormula(ftext, mref, ref))}</f>`
  );
}
/** Aplica {"COL:FILA": valor} al XML de una hoja. Devuelve [xml, seBorroFormula]. */
function patchSheet(xml, changes) {
  let removed = false;
  for (const k of changes.keys()) {
    const [col, row] = k.split(':');
    const m = new RegExp(`<c r="${col}${row}"[^>]*>\\s*<f t="shared"[^>]*\\bsi="(\\d+)"`).exec(xml);
    if (m && /<f t="shared"[^>]*\bref="/.test(m[0])) xml = unshare(xml, m[1]);
  }
  const byRow = new Map();
  for (const [k, v] of changes) {
    const [col, row] = k.split(':');
    if (!byRow.has(+row)) byRow.set(+row, []);
    byRow.get(+row).push([col, v]);
  }
  const rowsSorted = [...byRow.keys()].sort((a, b) => a - b);
  // índice de posiciones de filas (búsqueda secuencial)
  let out = '',
    pos = 0;
  for (const row of rowsSorted) {
    const re = new RegExp(`<row r="${row}"[^>]*?(?:/>|>[\\s\\S]*?</row>)`, 'g');
    re.lastIndex = pos;
    const rm = re.exec(xml);
    if (!rm) throw new Error(`La fila ${row} no existe en la hoja; no se puede escribir de forma segura`);
    let rx = rm[0];
    if (rx.endsWith('/>')) rx = rx.slice(0, -2) + '></row>';
    for (const [col, v] of byRow.get(row)) {
      const ref = col + row;
      const cm = new RegExp(`<c r="${ref}"([^>]*?)(?:/>|>([\\s\\S]*?)</c>)`).exec(rx);
      if (cm) {
        const st = /\bs="(\d+)"/.exec(cm[1]);
        if (cm[2] && cm[2].includes('<f')) removed = true;
        rx = rx.slice(0, cm.index) + cellXml(ref, st && st[1], v) + rx.slice(cm.index + cm[0].length);
      } else {
        const target = colIdx(col);
        let at = -1;
        for (const c of rx.matchAll(/<c r="([A-Z]+)\d+"/g))
          if (colIdx(c[1]) > target) {
            at = c.index;
            break;
          }
        if (at < 0) at = rx.lastIndexOf('</row>');
        rx = rx.slice(0, at) + cellXml(ref, null, v) + rx.slice(at);
      }
    }
    out += xml.slice(pos, rm.index) + rx;
    pos = rm.index + rm[0].length;
  }
  return [out + xml.slice(pos), removed];
}
