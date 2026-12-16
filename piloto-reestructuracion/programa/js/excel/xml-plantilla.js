/**
 * @modulo excel/xml-plantilla.js
 *
 * Escritura directa sobre el XML del Excel base: celdas, referencias (204699.1 se conserva como texto),
 * ubicación de bloques en las hojas.
 *
 * Clase XmlPlantilla — métodos: getTemplate, colName, colIdx, xmlEsc, toSerial, numOrStr, cellXml,
 *         patchSheetXml, estilosXml, ajustarFilasXml, tplLayout, dayIdxOfDate
 *
 * Define: SEED_XLSM, refXl
 * Usa:    archivo/guardar-abrir.js, nucleo/estado.js, nucleo/motor.js, nucleo/utilidades.js
 */
'use strict';
class XmlPlantilla {
  /**
   * Excel base del mes (ArrayBuffer): el incluido en el programa ("seed") o el que se importó y quedó guardado
   * en el navegador.
   */
  static async getTemplate() {
    const b = S.excelBase || {id: 'seed'};
    if (b.id === 'seed') return SEED_XLSM.length > 1000 ? Archivo.b64ToAb(SEED_XLSM) : null;
    const t = await IDB.get('tpl:' + b.id);
    return t ? t.buf : null;
  }

  /** Número de columna (desde 0) → letras de Excel: 0 → "A", 26 → "AA". */
  static colName(n) {
    let s = '';
    n++;
    while (n > 0) {
      const m = (n - 1) % 26;
      s = String.fromCharCode(65 + m) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  /** Letras de Excel → número de columna (desde 0): "A" → 0, "AA" → 26. */
  static colIdx(s) {
    let n = 0;
    for (const ch of s) n = n * 26 + ch.charCodeAt(0) - 64;
    return n - 1;
  }

  /** Escapa texto para escribirlo dentro del XML del Excel. */
  static xmlEsc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /** Fecha local → número de serie de Excel (días desde el 30/12/1899, con la hora como fracción). */
  static toSerial(d) {
    return (
      (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()) -
        Date.UTC(1899, 11, 30)) /
      864e5
    );
  }

  /**
   * Valor para escribir en Excel: solo los números ENTEROS van como número; todo lo demás como texto. Así
   * "204699.1" no se convierte en 204699,1 y "0012" conserva su forma.
   */
  static numOrStr(v) {
    const t = String(v ?? '').trim();
    return /^\d+$/.test(t) ? +t : t;
  }

  // mismo criterio para las referencias (204699.1 se conserva como texto)

  /**
   * XML de una celda: vacía, número (15 cifras significativas), fórmula ({f: "SUMA(...)"}) o texto en línea.
   */
  static cellXml(ref, s, v) {
    const sa = s ? ` s="${s}"` : '';
    if (v == null || v === '') return `<c r="${ref}"${sa}/>`;
    if (typeof v === 'number')
      return isFinite(v) ? `<c r="${ref}"${sa}><v>${+v.toPrecision(15)}</v></c>` : `<c r="${ref}"${sa}/>`;
    if (typeof v === 'object' && v.f) return `<c r="${ref}"${sa}><f>${XmlPlantilla.xmlEsc(v.f)}</f></c>`;
    if (typeof v === 'object') return `<c r="${ref}"${sa}/>`;
    return `<c r="${ref}"${sa} t="inlineStr"><is><t xml:space="preserve">${XmlPlantilla.xmlEsc(v)}</t></is></c>`;
  }

  /**
   * Escribe celdas directamente en el XML de una hoja, sin abrir el libro con una librería (así se conservan
   * formatos, fórmulas, macros y tablas dinámicas):
   *   - agrupa los cambios por fila;
   *   - recorre solo hasta la última fila con cambios (hojas como BD pueden tener un millón de filas);
   *   - reemplaza o inserta cada celda en su posición de columna, conservando su estilo;
   *   - quita el atributo "spans" de las filas tocadas.
   * @param patches Map "A1" → valor
   */
  static patchSheetXml(xml, patches) {
    if (!patches.size) return xml;
    const byRow = new Map();
    for (const [ref, v] of patches) {
      const m = /^([A-Z]+)(\d+)$/.exec(ref);
      const r = +m[2];
      if (!byRow.has(r)) byRow.set(r, []);
      byRow.get(r).push({ref, ci: XmlPlantilla.colIdx(m[1]), v});
    }
    const removedSi = new Set();
    let sdStart = xml.indexOf('<sheetData');
    const openEnd = xml.indexOf('>', sdStart) + 1;
    if (xml[openEnd - 2] === '/') xml = xml.slice(0, openEnd - 2) + '></sheetData>' + xml.slice(openEnd);
    const bStart = xml.indexOf('>', sdStart) + 1,
      sdEnd = xml.indexOf('</sheetData>');
    // solo se procesa hasta la última fila con cambios (hojas como BD pueden tener un millón de filas)
    const maxRow = Math.max(...byRow.keys());
    let cut = -1;
    for (let k = maxRow + 1; k < maxRow + 60 && cut < 0; k++) {
      const i = xml.indexOf(`<row r="${k}"`, bStart);
      if (i >= 0 && i < sdEnd) cut = i;
    }
    const bodyEnd = cut >= 0 ? cut : sdEnd;
    const body = xml.slice(bStart, bodyEnd);
    const patchRow = (rowXml, list) => {
      let open, inner;
      if (/\/>$/.test(rowXml) && !/<\/row>$/.test(rowXml)) {
        open = rowXml.slice(0, -2) + '>';
        inner = '';
      } else {
        const i = rowXml.indexOf('>') + 1;
        open = rowXml.slice(0, i);
        inner = rowXml.slice(i, -6);
      }
      open = open.replace(/\sspans="[^"]*"/, '');
      const cells = [];
      const cre = /<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g;
      let m;
      while ((m = cre.exec(inner))) {
        const rr = /\br="([A-Z]+)\d+"/.exec(m[0]);
        cells.push({ci: XmlPlantilla.colIdx(rr[1]), xml: m[0]});
      }
      for (const p of list) {
        const ex = cells.find(c => c.ci === p.ci);
        let st = '';
        if (ex) {
          const sm = /^<c\b[^>]*\bs="(\d+)"/.exec(ex.xml);
          st = sm ? sm[1] : '';
          const fm = /<f\b([^>]*)>/.exec(ex.xml) || /<f\b([^>]*)\/>/.exec(ex.xml);
          if (fm && /t="shared"/.test(fm[1]) && /\bref="/.test(fm[1])) {
            if (p.v && typeof p.v === 'object' && p.v.soloSiNoComparte) continue; // no se rompe una fórmula compartida
            const si = /\bsi="(\d+)"/.exec(fm[1]);
            if (si) removedSi.add(si[1]);
          }
          ex.xml = XmlPlantilla.cellXml(p.ref, st, p.v);
        } else cells.push({ci: p.ci, xml: XmlPlantilla.cellXml(p.ref, '', p.v)});
      }
      cells.sort((a, b) => a.ci - b.ci);
      return open + cells.map(c => c.xml).join('') + '</row>';
    };
    const rowRe = /<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g;
    const pending = [...byRow.keys()].sort((a, b) => a - b);
    let pi = 0;
    const out = [];
    let last = 0,
      m;
    while ((m = rowRe.exec(body))) {
      const rnum = +/\br="(\d+)"/.exec(m[0])[1];
      while (pi < pending.length && pending[pi] < rnum) {
        out.push(body.slice(last, m.index));
        last = m.index;
        out.push(patchRow(`<row r="${pending[pi]}"/>`, byRow.get(pending[pi])));
        pi++;
      }
      if (pi < pending.length && pending[pi] === rnum) {
        out.push(body.slice(last, m.index));
        out.push(patchRow(m[0], byRow.get(rnum)));
        last = m.index + m[0].length;
        pi++;
      }
    }
    out.push(body.slice(last));
    for (; pi < pending.length; pi++) out.push(patchRow(`<row r="${pending[pi]}"/>`, byRow.get(pending[pi])));
    let res = xml.slice(0, bStart) + out.join('') + xml.slice(bodyEnd);
    for (const si of removedSi)
      res = res
        .replace(new RegExp(`<f\\b[^>]*\\bt="shared"[^>]*\\bsi="${si}"[^>]*/>`, 'g'), '')
        .replace(new RegExp(`<f\\b[^>]*\\bsi="${si}"[^>]*\\bt="shared"[^>]*/>`, 'g'), '');
    return res;
  }

  /**
   * Estilos del libro (xl/styles.xml) para crear variantes de un estilo de celda. sinRelleno(s) devuelve el
   * índice de un estilo igual a s pero sin color de fondo (lo crea una sola vez); xml() da el styles.xml final.
   */
  static estilosXml(xml) {
    const m = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml);
    if (!m) return {sinRelleno: s => s, xml: () => xml};
    const xfs = m[1].match(/<xf\b[^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g) || [];
    const nuevos = [],
      cache = {};
    return {
      sinRelleno(s) {
        const i = +s;
        if (!xfs[i] || !/\bfillId="(?!0")\d+"/.test(xfs[i])) return s; // ya no tiene relleno
        if (cache[i] == null) {
          nuevos.push(xfs[i].replace(/\bfillId="\d+"/, 'fillId="0"').replace(/\sapplyFill="[^"]*"/, ''));
          cache[i] = xfs.length + nuevos.length - 1;
        }
        return String(cache[i]);
      },
      xml() {
        if (!nuevos.length) return xml;
        const tot = xfs.length + nuevos.length;
        return xml.replace(
          /(<cellXfs\b[^>]*>)([\s\S]*?)(<\/cellXfs>)/,
          (a, o, body, c) => o.replace(/\scount="\d+"/, ` count="${tot}"`) + body + nuevos.join('') + c
        );
      }
    };
  }

  /**
   * Ajusta filas completas en el XML de una hoja (después de patchSheetXml):
   *   - ocultar: Map fila → true/false (atributo hidden de la fila);
   *   - copiar:  [{src, dst, sinRelleno}] copia el estilo de cada celda de la fila src a la fila dst (crea las que
   *              falten); con sinRelleno usa la variante del estilo sin color de fondo (estilos = estilosXml);
   *   - vaciar:  [{row, cols}] deja vacías esas celdas conservando su estilo (si una celda es la principal de una
   *              fórmula compartida, se deja igual para no romper las demás).
   * Las filas se numeran como en Excel (base 1); las columnas, desde 0.
   */
  static ajustarFilasXml(xml, {ocultar = new Map(), copiar = [], vaciar = []}, estilos = null) {
    const rowRe = /<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g;
    const filas = new Map(); // número → {i, xml}
    const quiero = new Set([...ocultar.keys(), ...copiar.flatMap(x => [x.src, x.dst]), ...vaciar.map(x => x.row)]);
    if (!quiero.size) return xml;
    let m;
    while ((m = rowRe.exec(xml))) {
      const n = +/\br="(\d+)"/.exec(m[0])[1];
      if (quiero.has(n)) filas.set(n, {i: m.index, len: m[0].length, xml: m[0]});
    }
    const celdas = rx => {
      const out = [];
      const cre = /<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g;
      let c;
      while ((c = cre.exec(rx))) out.push({ci: XmlPlantilla.colIdx(/\br="([A-Z]+)\d+"/.exec(c[0])[1]), xml: c[0]});
      return out;
    };
    const estilo = cx => (/^<c\b[^>]*\bs="(\d+)"/.exec(cx) || [])[1] || '';
    const conEstilo = (cx, s) =>
      /^<c\b[^>]*\bs="\d+"/.test(cx)
        ? cx.replace(/^(<c\b[^>]*?)\bs="\d+"/, `$1s="${s}"`)
        : cx.replace(/^<c\b/, `<c s="${s}"`);
    const armar = (rx, cells) => {
      const open =
        rx.endsWith('/>') && !rx.endsWith('</row>') ? rx.slice(0, -2) + '>' : rx.slice(0, rx.indexOf('>') + 1);
      cells.sort((a, b) => a.ci - b.ci);
      return open.replace(/\sspans="[^"]*"/, '') + cells.map(c => c.xml).join('') + '</row>';
    };
    const nuevo = new Map([...filas].map(([n, f]) => [n, f.xml]));
    const fuente = new Map(copiar.map(x => [x.src, filas.get(x.src) ? celdas(filas.get(x.src).xml) : []]));
    for (const {src, dst, sinRelleno} of copiar) {
      if (!nuevo.has(dst)) continue;
      const cells = celdas(nuevo.get(dst));
      for (const s of fuente.get(src) || []) {
        let st = estilo(s.xml);
        if (st && sinRelleno && estilos) st = estilos.sinRelleno(st);
        if (!st) continue;
        const ex = cells.find(c => c.ci === s.ci);
        if (ex) ex.xml = conEstilo(ex.xml, st);
        else cells.push({ci: s.ci, xml: `<c r="${XmlPlantilla.colName(s.ci)}${dst}" s="${st}"/>`});
      }
      nuevo.set(dst, armar(nuevo.get(dst), cells));
    }
    for (const {row, cols} of vaciar) {
      if (!nuevo.has(row)) continue;
      const cells = celdas(nuevo.get(row));
      for (const c of cells)
        if (
          cols.includes(c.ci) &&
          !/<f\b[^>]*t="shared"[^>]*\bref="/.test(c.xml) &&
          !/<f\b[^>]*\bref="[^"]*"[^>]*t="shared"/.test(c.xml)
        ) {
          const st = estilo(c.xml);
          c.xml = `<c r="${XmlPlantilla.colName(c.ci)}${row}"${st ? ` s="${st}"` : ''}/>`;
        }
      nuevo.set(row, armar(nuevo.get(row), cells));
    }
    for (const [n, h] of ocultar) {
      if (!nuevo.has(n)) continue;
      nuevo.set(
        n,
        nuevo
          .get(n)
          .replace(/^<row\b[^>]*?(?=\/?>)/, op => op.replace(/\shidden="[^"]*"/, '') + (h ? ' hidden="1"' : ''))
      );
    }
    // se reescriben de atrás hacia adelante para no mover las posiciones
    for (const [n, f] of [...filas].sort((a, b) => b[1].i - a[1].i))
      xml = xml.slice(0, f.i) + nuevo.get(n) + xml.slice(f.i + f.len);
    return xml;
  }

  /**
   * Ubica en el Excel base dónde está cada bloque (filas de cada máquina en MOVIMIENTOS y GANTT, columnas de
   * fechas, tabla de OP…) para saber en qué celdas escribir.
   */
  static tplLayout(wb) {
    const sh = n => {
      const k = wb.SheetNames.find(x => x.trim().toUpperCase() === n.toUpperCase());
      return k ? wb.Sheets[k] : null;
    };
    const val = (ws, r, c) => {
      const x = ws[XLSX.utils.encode_cell({r, c})];
      return x ? x.v : null;
    };
    const str = v => (v == null ? '' : String(v).trim());
    const mId = nm => {
      nm = str(nm).toUpperCase();
      const m = /KOALA\s*(\d+)/.exec(nm);
      return m ? 'K' + m[1] : nm;
    };
    const L = {mov: {}, gantt: {}, sem: [], fin: null};
    const MV = sh('MOVIMIENTOS'),
      G = sh('GANTT'),
      P = sh('Presupuesto O.P'),
      V = sh('Variaciones'),
      D = sh('DATOS');
    if (!MV || !G) throw new Error('el Excel base no tiene las hojas MOVIMIENTOS y GANTT');
    const RM = XLSX.utils.decode_range(MV['!ref']);
    for (let r = 0; r <= RM.e.r; r++) {
      const e = str(val(MV, r, 4)).toUpperCase(),
        f = str(val(MV, r, 5)).toUpperCase();
      const lb = str(val(MV, r, 1)).toUpperCase();
      if (L.fin == null) {
        if (/^INICIO SEMANA \d/.test(lb)) L.sem.push(r);
        else if (lb === 'FIN MES') L.fin = r;
      }
      if (f !== 'REFERENCIA' || !e || L.mov[e]) continue;
      const rows = [];
      let rr = r + 1;
      for (; rr <= RM.e.r && str(val(MV, rr, 4)).toUpperCase() !== 'TOTAL'; rr++) rows.push(rr);
      const cal = [];
      for (let k = r; k <= rr; k++) {
        const dv = val(MV, k, 18);
        if (typeof dv === 'number' && dv > 40000) cal.push({row: k, date: Util.serialToDate(dv)});
      }
      L.mov[e] = {rows, cal};
    }
    const RG = XLSX.utils.decode_range(G['!ref']);
    for (let r = 0; r <= RG.e.r; r++) {
      const id = mId(val(G, r, 1));
      if (!/^K\d+$/.test(id) || L.gantt[id] || str(val(G, r + 1, 1)).toUpperCase() !== 'OP') continue;
      let dayCol = -1,
        nd = 0;
      for (let c = 0; c <= RG.e.c; c++) {
        const v = val(G, r + 1, c);
        if (typeof v === 'number' && v > 40000) {
          if (dayCol < 0) dayCol = c;
          nd++;
        }
      }
      let tot = r + 2;
      while (tot <= RG.e.r && str(val(G, tot, 1)).toUpperCase() !== 'TOTAL') tot++;
      L.gantt[id] = {
        first: r + 2,
        n: Math.floor((tot - (r + 2)) / 2),
        dayCol,
        day0: dayCol >= 0 ? Util.serialToDate(val(G, r + 1, dayCol)) : null,
        nd
      };
    }
    if (P) {
      const R = XLSX.utils.decode_range(P['!ref']);
      let used = 0,
        fr = 0;
      for (let r = 1; r <= R.e.r; r++) {
        if (val(P, r, 0) != null && val(P, r, 0) !== '') used = r;
        if (P[XLSX.utils.encode_cell({r, c: 5})]) fr = r;
      }
      L.pres = {used, fr};
    }
    if (V) {
      const R = XLSX.utils.decode_range(V['!ref']);
      let used = 0;
      for (let r = 1; r <= R.e.r; r++) if (val(V, r, 3) != null && val(V, r, 3) !== '') used = r;
      // columnas de comentarios de planta y planner (si no existen, van después de la última columna con título)
      const tit = c => Util.normName(str(val(V, 0, c))).replace(/[^A-Z]/g, '');
      let cPlanta = -1,
        cPlanner = -1,
        ult = 0;
      for (let c = 0; c <= R.e.c; c++) {
        if (tit(c)) ult = c;
        if (tit(c).startsWith('COMENTARIOSPLANTA')) cPlanta = c;
        if (tit(c).startsWith('COMENTARIOSPLANNER')) cPlanner = c;
      }
      const hayCom = cPlanta >= 0 && cPlanner >= 0;
      if (!hayCom) {
        cPlanta = ult + 1;
        cPlanner = ult + 2;
      }
      L.var = {used, cPlanta, cPlanner, hayCom};
    }
    if (D) {
      const R = XLSX.utils.decode_range(D['!ref']);
      let hr = -1,
        hc = -1;
      for (let r = 0; r <= Math.min(R.e.r, 10) && hr < 0; r++)
        for (let c = 0; c <= R.e.c; c++)
          if (str(val(D, r, c)).toUpperCase() === 'REFERENCIA') {
            hr = r;
            hc = c;
            break;
          }
      const rows = {};
      let last = hr;
      if (hr >= 0)
        for (let r = hr + 1; r <= R.e.r; r++) {
          const ref = str(val(D, r, hc));
          if (!ref) continue;
          last = r;
          rows[mId(val(D, r, hc + 2)) + '|' + ref] = {
            r,
            me: val(D, r, hc + 3),
            vel: val(D, r, hc + 4),
            cnt: val(D, r, hc + 5)
          };
        }
      const xc = {};
      if (hr >= 0)
        for (let c = hc + 6; c <= R.e.c; c++) {
          const h = Util.normName(str(val(D, hr, c)));
          const lbl = (S.datosCols || []).find(l => Util.normName(l) === h);
          if (lbl && !(lbl in xc)) xc[lbl] = c;
        }
      L.datos = {hc, rows, last, xc};
    }
    return L;
  }

  /** Índice de día del programa para una fecha (por día calendario, sin hora). */
  static dayIdxOfDate(date) {
    const b = Motor.startDate();
    return Math.round(
      (new Date(date.getFullYear(), date.getMonth(), date.getDate()) -
        new Date(b.getFullYear(), b.getMonth(), b.getDate())) /
        864e5
    );
  }
}

/** Excel base de Tampones en base64 (lo inserta la construcción; vacío en las otras líneas). */
const SEED_XLSM = '/*__XLSM__*/';

/** Referencias para Excel: mismo criterio que numOrStr (204699.1 se conserva como texto). */
const refXl = XmlPlantilla.numOrStr;
